const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server-core');
const ClassSession = require('../models/class_session');
const ScheduleGuard = require('../models/session_schedule_guard');
const Admin = require('../models/admin');
const Registration = require('../models/class_registration');
const controller = require('../controllers/adminDashboard');
const isAdmin = require('../middleware/adminSessionAuth');
const { checkSessionSchedule } = require('../utils/sessionConflicts');
const User = require('../models/users');
const Message = require('../models/messages');
const SessionReminder = require('../models/session_reminder');
const OfflineLesson = require('../models/offline_lesson');
const OfflineLessonArchive = require('../models/offline_lesson_archive');
const offlineLessons = require('../controllers/offlineLessons');
const { createSessionReminderProcessor } = require('../services/sessionStartReminder');

let replicaSet;
let server;
let baseUrl;
const adminId = new mongoose.Types.ObjectId();
const payload = (overrides = {}) => ({
  title: 'Monday class', price: 50, accessDurationDays: 30,
  registrationAlertAdminId: String(adminId), scheduleStartDate: '2026-12-28',
  instructorIds: [String(adminId)],
  scheduleStartTime: '09:00', durationMinutes: 60, frequency: 'weekly', weekDays: [1], ...overrides,
});

before(async () => {
  // Never load app.js, .env, or MONGODB_URI: these tests use only a disposable local database.
  replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replicaSet.getUri('session_schedule_tests'));
  await ClassSession.createCollection();
  await Registration.createCollection();
  await ScheduleGuard.createCollection();
  await SessionReminder.createCollection();
  await OfflineLesson.init();
  await OfflineLessonArchive.init();
  await Message.createCollection();
  await Admin.collection.insertOne({ _id: adminId, username: 'test-admin' });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.session = req.get('x-test-admin') === 'yes'
      ? { isLoggedIn: true, admin: { username: 'test-admin' } }
      : {};
    next();
  });
  app.post('/api/admin/class-sessions', isAdmin, controller.createClassSession);
  app.put('/api/admin/class-sessions/:id', isAdmin, controller.updateClassSession);
  app.use((err, req, res, next) => res.status(500).json({ error: err.message }));
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}/api/admin/class-sessions`;
}, { timeout: 240000 });

beforeEach(async () => {
  await ClassSession.deleteMany({});
  await ScheduleGuard.deleteMany({});
  await Registration.deleteMany({});
  await SessionReminder.deleteMany({});
  await OfflineLesson.deleteMany({});
  await OfflineLessonArchive.deleteMany({});
  await Message.deleteMany({});
  await User.deleteMany({});
});

after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  if (replicaSet) await replicaSet.stop();
});

async function save(body = {}, id) {
  const response = await fetch(id ? `${baseUrl}/${id}` : baseUrl, {
    method: id ? 'PUT' : 'POST',
    headers: { 'Content-Type': 'application/json', 'x-test-admin': 'yes' },
    body: JSON.stringify(payload(body)),
  });
  return { status: response.status, body: await response.json() };
}

test('real database reminder claims deduplicate overlapping workers and preserve separate recipient channels', async () => {
  const now = new Date(2026, 11, 28, 8);
  const startsAt = new Date(2026, 11, 28, 9);
  const studentId = new mongoose.Types.ObjectId();
  await Admin.updateOne({ _id: adminId }, { $set: { phoneNumber: '+233241234567' } });
  await User.collection.insertOne({ _id: studentId, username: 'student', phoneNumber: '+2348012345678' });
  const classSession = await ClassSession.create({
    title: 'Reminder test', instructorIds: [adminId],
    schedule: { startDate: new Date(2026, 11, 28), startTime: '09:00', frequency: 'daily' },
  });
  const registration = {
    userId: studentId, classSessionId: classSession._id, approved: true,
    paymentReference: 'test-only', accessExpiresAt: new Date(2026, 11, 29),
  };
  await Registration.create([registration, registration]);
  let sends = 0;
  const processor = createSessionReminderProcessor({
    now: () => now, siteUrl: 'https://example.test',
    sendSMS: async () => { sends += 1; return { messageId: 'mock-provider-id' }; },
  });
  await Promise.all([processor(), processor(), processor()]);
  await processor();
  assert.equal(sends, 2);
  assert.equal(await SessionReminder.countDocuments({ startsAt, smsStatus: 'accepted', inboxStatus: 'sent' }), 2);
  assert.equal(await Message.countDocuments({ userId: studentId, adminId: null }), 1);
  assert.equal(await Message.countDocuments({ adminId, userId: null }), 1);
});

test('creates a valid session and rejects another at the same time with useful choices', async () => {
  const first = await save();
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const second = await save({ title: 'Conflicting class' });
  assert.equal(second.status, 409);
  assert.equal(second.body.code, 'SESSION_SCHEDULE_CONFLICT');
  assert.equal(second.body.conflicts[0]._id, first.body.classSession._id);
  assert.match(second.body.conflicts[0].scheduleLabel, /9:00 AM - 10:00 AM/);
  assert.equal(second.body.suggestions[0].startTime, '10:00');
  assert.equal(await ClassSession.countDocuments(), 1);
});

test('partial overlaps and daily/weekly overlaps return 409', async () => {
  assert.equal((await save()).status, 201);
  assert.equal((await save({ scheduleStartTime: '09:30' })).status, 409);
  assert.equal((await save({ frequency: 'daily', weekDays: [] })).status, 409);
  assert.equal(await ClassSession.countDocuments(), 1);
});

test('overnight conflicts across the week boundary are blocked', async () => {
  assert.equal((await save({ weekDays: [6], scheduleStartTime: '23:30', durationMinutes: 120 })).status, 201);
  assert.equal((await save({ weekDays: [0], scheduleStartTime: '00:30' })).status, 409);
  assert.equal((await save({ weekDays: [0], scheduleStartTime: '01:30' })).status, 201);
});

test('different weekday times persist and conflict only at the corresponding day and time', async () => {
  const dayTimes = [{ day: 1, time: '09:00' }, { day: 3, time: '14:30' }];
  const created = await save({ weekDays: [1, 3], dayTimes });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body.classSession.schedule.dayTimes, dayTimes);
  const stored = await ClassSession.findById(created.body.classSession._id).lean();
  assert.deepEqual(stored.schedule.dayTimes.map(({ day, time }) => ({ day, time })), dayTimes);
  assert.equal((await save({ weekDays: [3], scheduleStartTime: '09:00' })).status, 201);
  const overlap = await save({ weekDays: [3], scheduleStartTime: '14:45' });
  assert.equal(overlap.status, 409);
  assert.equal(overlap.body.suggestions[0].startTime, '15:30');
});

test('different days and back-to-back classes remain allowed', async () => {
  assert.equal((await save()).status, 201);
  assert.equal((await save({ scheduleStartTime: '10:00' })).status, 201);
  assert.equal((await save({ weekDays: [2] })).status, 201);
});

test('editing excludes itself, but rejects moving into another session without changing stored data', async () => {
  const first = await save();
  const second = await save({ title: 'Later class', scheduleStartTime: '12:00' });
  const firstId = first.body.classSession._id;
  const secondId = second.body.classSession._id;
  assert.equal((await save({ price: 70 }, firstId)).status, 200);
  const conflict = await save({ title: 'Attempted change' }, secondId);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.conflicts[0]._id, firstId);
  const unchanged = await ClassSession.findById(secondId);
  assert.equal(unchanged.title, 'Later class');
  assert.equal(unchanged.schedule.startTime, '12:00');
});

test('returned suggestions are checked again at save time', async () => {
  await save();
  const conflict = await save();
  const proposedTime = conflict.body.suggestions[0].startTime;
  assert.equal((await save({ title: 'Another admin took it', scheduleStartTime: proposedTime })).status, 201);
  assert.equal((await save({ scheduleStartTime: proposedTime })).status, 409);
  const retry = await save({ scheduleStartTime: '11:00' });
  assert.equal(retry.status, 201);
});

test('simultaneous conflicting creates commit only one session, even on first guard initialization', async () => {
  const results = await Promise.all(Array.from({ length: 4 }, (_, index) => save({ title: `Concurrent ${index}` })));
  assert.deepEqual(results.map(result => result.status).sort(), [201, 409, 409, 409]);
  assert.equal(await ClassSession.countDocuments(), 1);
});

test('simultaneous edits cannot move two classes into the same slot', async () => {
  const first = await save({ scheduleStartTime: '12:00' });
  const second = await save({ scheduleStartTime: '14:00' });
  const results = await Promise.all([
    save({}, first.body.classSession._id),
    save({}, second.body.classSession._id),
  ]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const sessions = await ClassSession.find().lean();
  for (const session of sessions) {
    assert.equal(checkSessionSchedule(session.schedule, sessions, session._id).conflicts.length, 0);
  }
});

test('simultaneous create and edit are also serialized', async () => {
  const first = await save({ scheduleStartTime: '12:00' });
  const results = await Promise.all([save(), save({}, first.body.classSession._id)]);
  assert.equal(results.filter(result => result.status === 409).length, 1);
  assert.equal(results.filter(result => result.status === 200 || result.status === 201).length, 1);
});

test('invalid schedules are rejected instead of normalized into hidden conflicts', async () => {
  for (const invalid of [
    { scheduleStartTime: '24:00' }, { scheduleStartTime: '09:75' },
    { scheduleStartDate: '2027-02-29' }, { scheduleStartDate: '2026-04-31' },
    { durationMinutes: 0 }, { durationMinutes: 721 }, { durationMinutes: 60.5 },
    { frequency: 'monthly' }, { weekDays: [] }, { weekDays: [1, 9] }, { weekDays: [null] },
  ]) {
    const result = await save(invalid);
    assert.equal(result.status, 400, JSON.stringify(invalid));
  }
  assert.equal(await ClassSession.countDocuments(), 0);
});

test('invalid IDs and missing sessions return structured errors', async () => {
  assert.equal((await save({}, 'invalid')).status, 400);
  assert.equal((await save({}, String(new mongoose.Types.ObjectId()))).status, 404);
});

test('legacy sessions also occupy their normalized timetable slots', async () => {
  await ClassSession.collection.insertOne({ title: 'Legacy Monday evening class' });
  const result = await save({ scheduleStartTime: '18:00' });
  assert.equal(result.status, 409);
  assert.equal(result.body.conflicts[0].title, 'Legacy Monday evening class');
});

test('session endpoints still reject unauthenticated requests', async () => {
  const response = await fetch(baseUrl, {
    method: 'POST', redirect: 'manual',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()),
  });
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'), '/signin');
  assert.equal(await ClassSession.countDocuments(), 0);
});

test('real transaction archives a released lesson and publishes a correction for the same class date', async () => {
  const startsAt = new Date(Date.now() - 3 * 86400000);
  const classSession = await ClassSession.create({
    title: 'Offline correction test', instructorIds: [adminId],
    schedule: { startDate: startsAt, startTime: '09:00', frequency: 'daily', durationMinutes: 60 },
  });
  const oldMaterialId = new mongoose.Types.ObjectId();
  const lesson = await OfflineLesson.create({ classSessionId: classSession._id, startsAt,
    createdBy: adminId, status: 'published', mode: 'scheduled', availableAt: startsAt,
    materials: [{ _id: oldMaterialId, title: 'Original PDF', kind: 'pdf', status: 'ready',
      storageId: 'old-private-key', mimeType: 'application/pdf', sizeBytes: 10 }] });
  const req = { params: { sessionId: String(classSession._id), lessonId: String(lesson._id) },
    session: { admin: { id: String(adminId) } }, body: {} };
  const res = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; } });
  const archived = res();
  await offlineLessons.archiveAndReplace(req, archived, error => { throw error; });
  assert.equal(archived.statusCode, 200);
  const correction = await OfflineLesson.findById(lesson._id).lean();
  assert.equal(correction.status, 'draft');
  assert.equal(correction.revision, 2);
  assert.deepEqual(correction.materials, []);
  const snapshot = await OfflineLessonArchive.findOne({ sourceLessonId: lesson._id }).lean();
  assert.equal(String(snapshot.original.materials[0]._id), String(oldMaterialId));
  assert.equal(String(correction.replacesLessonId), String(snapshot._id));
  assert.equal(await OfflineLesson.countDocuments({ classSessionId: classSession._id, startsAt }), 1);

  const newMaterialId = new mongoose.Types.ObjectId();
  await OfflineLesson.updateOne({ _id: lesson._id }, { $push: { materials: {
    _id: newMaterialId, title: 'Corrected PDF', kind: 'pdf', status: 'ready',
    storageId: 'new-private-key', mimeType: 'application/pdf', sizeBytes: 12,
  } } });
  const published = res();
  await offlineLessons.publish(req, published, error => { throw error; });
  assert.equal(published.statusCode, 200);
  const current = await OfflineLesson.findById(lesson._id).lean();
  assert.equal(current.mode, 'correction');
  assert.equal(current.materials.length, 1);
  assert.equal(String(current.materials[0]._id), String(newMaterialId));
  assert.equal(await OfflineLessonArchive.countDocuments({ sourceLessonId: lesson._id }), 1);
});
