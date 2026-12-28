const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const mongoose = require('mongoose');
const pug = require('pug');
const { JSDOM } = require('jsdom');
const Registration = require('../models/class_registration');
const ClassSession = require('../models/class_session');
const Lesson = require('../models/offline_lesson');
const LessonArchive = require('../models/offline_lesson_archive');
const Notification = require('../models/offline_lesson_notification');
const Progress = require('../models/offline_material_progress');
const media = require('../services/offlineMedia');
const sameOrigin = require('../middleware/sameOrigin');
const controller = require('../controllers/offlineLessons');
const { processOfflineLessonNotifications } = require('../services/offlineLessonNotifications');
const { getOccurrenceChoices, occurrenceKind, releasedQuery } = require('../utils/offlineLessonSchedule');

const sessionId = new mongoose.Types.ObjectId();
const lessonId = new mongoose.Types.ObjectId();
const materialId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();

function response() {
  return {
    statusCode: 200, headers: {},
    status(code) { this.statusCode = code; return this; },
    set(key, value) { this.headers[key] = value; return this; },
    json(body) { this.body = body; return this; },
  };
}

function request() {
  return { params: { sessionId: String(sessionId), lessonId: String(lessonId), materialId: String(materialId) },
    session: { user: { id: String(userId) } } };
}

test('private storage URLs require an approved, unexpired subscription', async () => {
  const oldRegistration = Registration.findOne;
  const oldLesson = Lesson.findOne;
  const oldSign = media.getFileUrl;
  let signed = 0;
  let lessonQueried = 0;
  try {
    Registration.findOne = () => ({ sort: () => ({ lean: async () => null }) });
    Lesson.findOne = () => { lessonQueried += 1; throw new Error('Should not query lesson'); };
    media.getFileUrl = async () => { signed += 1; return 'https://private.example'; };
    const res = response();
    await controller.accessMaterial(request(), res, error => { throw error; });
    assert.equal(res.statusCode, 403);
    assert.equal(signed, 0);
    assert.equal(lessonQueried, 0);
  } finally {
    Registration.findOne = oldRegistration;
    Lesson.findOne = oldLesson;
    media.getFileUrl = oldSign;
  }
});

test('approved subscribers can open published materials and record progress', async () => {
  const oldRegistration = Registration.findOne;
  const oldLesson = Lesson.findOne;
  const oldProgress = Progress.updateOne;
  const oldSign = media.getFileUrl;
  const expiry = new Date(Date.now() + 3600000);
  let progressWritten = false;
  try {
    Registration.findOne = () => ({ sort: () => ({ lean: async () => ({ accessExpiresAt: expiry }) }) });
    Lesson.findOne = () => ({ lean: async () => ({ materials: [{ _id: materialId, kind: 'pdf', status: 'ready', storageId: 'private/file.pdf' }] }) });
    media.getFileUrl = async (key, accessExpiry) => {
      assert.equal(key, 'private/file.pdf');
      assert.equal(accessExpiry, expiry);
      return 'https://private.example/file.pdf';
    };
    Progress.updateOne = async () => { progressWritten = true; };
    const res = response();
    await controller.accessMaterial(request(), res, error => { throw error; });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers['Cache-Control'], 'no-store');
    assert.equal(res.body.kind, 'pdf');
    assert.equal(res.body.url, 'https://private.example/file.pdf');
    assert.equal(progressWritten, true);
  } finally {
    Registration.findOne = oldRegistration;
    Lesson.findOne = oldLesson;
    Progress.updateOne = oldProgress;
    media.getFileUrl = oldSign;
  }
});

test('an archived material cannot issue a new access URL before or after correction', async () => {
  const oldRegistration = Registration.findOne;
  const oldLesson = Lesson.findOne;
  const oldSign = media.getFileUrl;
  let signed = false;
  let activeLesson = null;
  try {
    Registration.findOne = () => ({ sort: () => ({ lean: async () => ({ accessExpiresAt: new Date(Date.now() + 3600000) }) }) });
    Lesson.findOne = () => ({ lean: async () => activeLesson });
    media.getFileUrl = async () => { signed = true; };
    const duringDraft = response();
    await controller.accessMaterial(request(), duringDraft, error => { throw error; });
    assert.equal(duringDraft.statusCode, 404);
    activeLesson = { materials: [{ _id: new mongoose.Types.ObjectId(), kind: 'pdf', status: 'ready', storageId: 'corrected-file' }] };
    const afterPublishing = response();
    await controller.accessMaterial(request(), afterPublishing, error => { throw error; });
    assert.equal(afterPublishing.statusCode, 404);
    assert.equal(signed, false);
  } finally {
    Registration.findOne = oldRegistration;
    Lesson.findOne = oldLesson;
    media.getFileUrl = oldSign;
  }
});

test('invalid material type and size are rejected before storage calls', () => {
  assert.equal(media.validateFile('pdf', 'application/pdf', 1024), 1024);
  assert.throws(() => media.validateFile('pdf', 'text/html', 1024), /Unsupported/);
  assert.throws(() => media.validateFile('video', 'video/mp4', 0), /Unsupported/);
  assert.throws(() => media.validateFile('audio', 'audio/mpeg', 400 * 1024 * 1024), /Unsupported/);
});

test('private R2 upload URL is scoped to one key and does not reveal the secret', async () => {
  const names = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_STREAM_API_TOKEN', 'R2_BUCKET_NAME', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_ENDPOINT'];
  const original = Object.fromEntries(names.map(name => [name, process.env[name]]));
  try {
    Object.assign(process.env, {
      CLOUDFLARE_ACCOUNT_ID: 'example-account', CLOUDFLARE_STREAM_API_TOKEN: 'test-token',
      R2_BUCKET_NAME: 'private-bucket', R2_ACCESS_KEY_ID: 'test-access-key',
      R2_SECRET_ACCESS_KEY: 'test-secret-not-public', R2_ENDPOINT: 'https://r2.example.test',
    });
    const url = await media.createFileUpload('session/lesson/file.pdf', 'application/pdf');
    assert.match(url, /private-bucket\/session\/lesson\/file\.pdf/);
    assert.match(url, /X-Amz-Signature=/);
    assert.doesNotMatch(url, /test-secret-not-public/);
  } finally {
    for (const name of names) {
      if (original[name] === undefined) delete process.env[name];
      else process.env[name] = original[name];
    }
  }
});

test('new upload endpoints reject requests from another origin', () => {
  const req = { get: name => ({ host: 'at-taqwafoundation.org', origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })[name] };
  const res = response();
  let called = false;
  sameOrigin(req, res, () => { called = true; });
  assert.equal(res.statusCode, 403);
  assert.equal(called, false);
});

test('archived sessions keep released materials accessible but reject new instructor drafts', async () => {
  const oldSession = ClassSession.findById;
  const oldRegistration = Registration.findOne;
  const oldLesson = Lesson.findOne;
  const oldCreate = Lesson.create;
  const oldSign = media.getFileUrl;
  const oldProgress = Progress.updateOne;
  let created = false;
  try {
    ClassSession.findById = () => ({ lean: async () => ({ _id: sessionId, archivedAt: new Date(), instructorIds: [] }) });
    Lesson.create = async () => { created = true; };
    const req = { ...request(), session: { admin: { id: String(userId) } }, body: { startsAt: new Date().toISOString() } };
    const denied = response();
    await controller.createDraft(req, denied, error => { throw error; });
    assert.equal(denied.statusCode, 409);
    assert.equal(created, false);

    Registration.findOne = () => ({ sort: () => ({ lean: async () => ({ accessExpiresAt: new Date(Date.now() + 3600000) }) }) });
    Lesson.findOne = () => ({ lean: async () => ({ materials: [{ _id: materialId, kind: 'pdf', status: 'ready', storageId: 'old-lesson' }] }) });
    media.getFileUrl = async () => 'https://private.example/old-lesson';
    Progress.updateOne = async () => ({ modifiedCount: 1 });
    const access = response();
    await controller.accessMaterial(request(), access, error => { throw error; });
    assert.equal(access.statusCode, 200);
    assert.equal(access.body.url, 'https://private.example/old-lesson');
  } finally {
    ClassSession.findById = oldSession;
    Registration.findOne = oldRegistration;
    Lesson.findOne = oldLesson;
    Lesson.create = oldCreate;
    media.getFileUrl = oldSign;
    Progress.updateOne = oldProgress;
  }
});

test('publication requires an assigned instructor and ready materials', async () => {
  const oldSession = ClassSession.findById;
  const oldLesson = Lesson.findOne;
  const oldUpdate = Lesson.updateOne;
  const adminId = new mongoose.Types.ObjectId();
  const classSession = { _id: sessionId, instructorIds: [adminId], schedule: {
    startDate: new Date(Date.now() - 2 * 86400000), startTime: '09:00', frequency: 'daily', durationMinutes: 60,
  } };
  const startsAt = getOccurrenceChoices(classSession).upcoming[0];
  let written = false;
  try {
    ClassSession.findById = () => ({ lean: async () => classSession });
    Lesson.findOne = () => ({ then: resolve => Promise.resolve({
      _id: lessonId, classSessionId: sessionId, startsAt, status: 'draft',
      materials: [{ _id: materialId, kind: 'pdf', status: 'ready' }],
    }).then(resolve) });
    Lesson.updateOne = async (filter, update) => {
      assert.equal(filter.status, 'draft');
      assert.deepEqual(filter.materials.$not.$elemMatch.status, { $ne: 'ready' });
      assert.equal(update.$set.status, 'published');
      assert.equal(update.$set.mode, 'scheduled');
      assert.equal(+update.$set.availableAt, +startsAt);
      written = true;
      return { modifiedCount: 1 };
    };
    const denied = response();
    const deniedReq = request();
    deniedReq.session.admin = { id: String(userId) };
    await controller.publish(deniedReq, denied, error => { throw error; });
    assert.equal(denied.statusCode, 403);
    assert.equal(written, false);

    const allowed = response();
    const allowedReq = request();
    allowedReq.session.admin = { id: String(adminId) };
    await controller.publish(allowedReq, allowed, error => { throw error; });
    assert.deepEqual(allowed.body, { published: true, availableAt: startsAt });
    assert.equal(written, true);
  } finally {
    ClassSession.findById = oldSession;
    Lesson.findOne = oldLesson;
    Lesson.updateOne = oldUpdate;
  }
});

test('completed occurrences require explicit missed-class confirmation and publish immediately', async () => {
  const oldSession = ClassSession.findById;
  const oldLesson = Lesson.findOne;
  const oldUpdate = Lesson.updateOne;
  const adminId = new mongoose.Types.ObjectId();
  const classSession = { _id: sessionId, instructorIds: [adminId], schedule: {
    startDate: new Date(Date.now() - 5 * 86400000), startTime: '09:00', frequency: 'daily', durationMinutes: 60,
  } };
  const startsAt = getOccurrenceChoices(classSession).past[0];
  let update;
  try {
    ClassSession.findById = () => ({ lean: async () => classSession });
    Lesson.findOne = () => ({ then: resolve => Promise.resolve({ _id: lessonId, classSessionId: sessionId,
      startsAt, status: 'draft', materials: [{ _id: materialId, kind: 'pdf', status: 'ready' }] }).then(resolve) });
    Lesson.updateOne = async (_filter, changes) => { update = changes; return { modifiedCount: 1 }; };
    const req = { ...request(), session: { admin: { id: String(adminId) } }, body: {} };
    const denied = response();
    await controller.publish(req, denied, error => { throw error; });
    assert.equal(denied.statusCode, 400);
    assert.equal(update, undefined);
    req.body.confirmMissed = true;
    const allowed = response();
    await controller.publish(req, allowed, error => { throw error; });
    assert.equal(allowed.statusCode, 200);
    assert.equal(update.$set.mode, 'replacement');
    assert.ok(Math.abs(Date.now() - update.$set.availableAt) < 3000);
  } finally {
    ClassSession.findById = oldSession;
    Lesson.findOne = oldLesson;
    Lesson.updateOne = oldUpdate;
  }
});

test('creating a missed-class draft requires confirmation and cannot create duplicate dates', async () => {
  const oldSession = ClassSession.findById;
  const oldCreate = Lesson.create;
  const adminId = new mongoose.Types.ObjectId();
  const classSession = { _id: sessionId, instructorIds: [adminId], schedule: {
    startDate: new Date(Date.now() - 5 * 86400000), startTime: '09:00', frequency: 'daily', durationMinutes: 60,
  } };
  const startsAt = getOccurrenceChoices(classSession).past[0];
  let created = false;
  try {
    ClassSession.findById = () => ({ lean: async () => classSession });
    Lesson.create = async data => { created = data; return { _id: lessonId }; };
    const req = { ...request(), session: { admin: { id: String(adminId) } }, body: { startsAt: startsAt.toISOString() } };
    const denied = response();
    await controller.createDraft(req, denied, error => { throw error; });
    assert.equal(denied.statusCode, 400);
    assert.equal(created, false);
    req.body.confirmMissed = true;
    const allowed = response();
    await controller.createDraft(req, allowed, error => { throw error; });
    assert.equal(allowed.statusCode, 201);
    assert.equal(+created.startsAt, +startsAt);
    assert.equal(Object.hasOwn(created, 'note'), false);
    Lesson.create = async () => { const error = new Error('duplicate'); error.code = 11000; throw error; };
    const duplicate = response();
    await controller.createDraft(req, duplicate, error => { throw error; });
    assert.equal(duplicate.statusCode, 409);
  } finally {
    ClassSession.findById = oldSession;
    Lesson.create = oldCreate;
  }
});

test('scheduled lessons can return to draft only before release and fan-out', async () => {
  const oldSession = ClassSession.findById;
  const oldUpdate = Lesson.updateOne;
  const adminId = new mongoose.Types.ObjectId();
  try {
    ClassSession.findById = () => ({ lean: async () => ({ _id: sessionId, instructorIds: [adminId] }) });
    const req = { ...request(), session: { admin: { id: String(adminId) } } };
    Lesson.updateOne = async filter => {
      assert.equal(filter.status, 'published');
      assert.equal(filter.notificationsQueuedAt, null);
      assert.equal(filter.notificationQueueStartedAt, null);
      assert.ok(filter.availableAt.$gt instanceof Date);
      return { modifiedCount: 1 };
    };
    const allowed = response();
    await controller.cancelScheduled(req, allowed, error => { throw error; });
    assert.equal(allowed.body.cancelled, true);
    Lesson.updateOne = async () => ({ modifiedCount: 0 });
    const denied = response();
    await controller.cancelScheduled(req, denied, error => { throw error; });
    assert.equal(denied.statusCode, 409);
  } finally {
    ClassSession.findById = oldSession;
    Lesson.updateOne = oldUpdate;
  }
});

test('archiving a released lesson atomically preserves the original and opens a correction draft', async () => {
  const old = { session: ClassSession.findById, find: Lesson.findOne, update: Lesson.updateOne,
    archive: LessonArchive.create, transaction: Lesson.db.transaction };
  const adminId = new mongoose.Types.ObjectId();
  const startsAt = new Date(Date.now() - 3 * 86400000);
  const original = { _id: lessonId, classSessionId: sessionId, startsAt, status: 'published',
    availableAt: startsAt, materials: [{ _id: materialId, title: 'Original recording', storageId: 'private-video' }] };
  const order = [];
  let replacement;
  let archived;
  try {
    ClassSession.findById = () => ({ lean: async () => ({ _id: sessionId, instructorIds: [adminId],
      schedule: { durationMinutes: 60 } }) });
    Lesson.db.transaction = async work => work('transaction');
    Lesson.findOne = filter => ({ session: tx => ({ lean: async () => {
      assert.equal(tx, 'transaction');
      assert.equal(filter.status, 'published');
      return original;
    } }) });
    LessonArchive.create = async ([record], options) => {
      order.push('archive');
      assert.equal(options.session, 'transaction');
      assert.equal(record.original.materials[0]._id, materialId);
      assert.equal(record.archivedBy.toString(), adminId.toString());
      archived = record;
      return [record];
    };
    Lesson.updateOne = (_filter, changes) => ({ session: async tx => {
      assert.equal(tx, 'transaction');
      order.push('draft');
      replacement = changes.$set;
      return { modifiedCount: 1 };
    } });
    const denied = response();
    await controller.archiveAndReplace({ ...request(), session: { admin: { id: String(userId) } } }, denied,
      error => { throw error; });
    assert.equal(denied.statusCode, 403);
    assert.deepEqual(order, []);
    const res = response();
    await controller.archiveAndReplace({ ...request(), session: { admin: { id: String(adminId) } } }, res, error => { throw error; });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(order, ['archive', 'draft']);
    assert.equal(String(archived.sourceLessonId), String(lessonId));
    assert.equal(String(replacement.replacesLessonId), String(archived._id));
    assert.equal(replacement.revision, 2);
    assert.equal(replacement.status, 'draft');
    assert.deepEqual(replacement.materials, []);
    assert.equal(String(res.body.replacementId), String(lessonId));
  } finally {
    ClassSession.findById = old.session;
    Lesson.findOne = old.find;
    Lesson.updateOne = old.update;
    LessonArchive.create = old.archive;
    Lesson.db.transaction = old.transaction;
  }
});

test('an empty correction draft cannot be deleted and lose its archived history', async () => {
  const old = { session: ClassSession.findById, find: Lesson.findOne, remove: Lesson.deleteOne };
  const adminId = new mongoose.Types.ObjectId();
  try {
    ClassSession.findById = () => ({ lean: async () => ({ _id: sessionId, instructorIds: [adminId] }) });
    Lesson.findOne = () => ({ then: resolve => Promise.resolve({ _id: lessonId, classSessionId: sessionId,
      status: 'draft', replacesLessonId: new mongoose.Types.ObjectId(), materials: [] }).then(resolve) });
    Lesson.deleteOne = async () => { throw new Error('Correction should not be deleted'); };
    const res = response();
    await controller.deleteDraft({ ...request(), session: { admin: { id: String(adminId) } } }, res,
      error => { throw error; });
    assert.equal(res.statusCode, 409);
    assert.match(res.body.error, /correction draft/);
  } finally {
    ClassSession.findById = old.session;
    Lesson.findOne = old.find;
    Lesson.deleteOne = old.remove;
  }
});

test('archive rejects classes still in progress and does not create a correction', async () => {
  const old = { session: ClassSession.findById, find: Lesson.findOne, transaction: Lesson.db.transaction,
    archive: LessonArchive.create };
  const adminId = new mongoose.Types.ObjectId();
  let created = false;
  try {
    ClassSession.findById = () => ({ lean: async () => ({ _id: sessionId, instructorIds: [adminId],
      schedule: { durationMinutes: 60 } }) });
    Lesson.db.transaction = async work => work('transaction');
    Lesson.findOne = () => ({ session: () => ({ lean: async () => ({ _id: lessonId,
      classSessionId: sessionId, startsAt: new Date(Date.now() - 30000), status: 'published' }) }) });
    LessonArchive.create = async () => { created = true; };
    const res = response();
    await controller.archiveAndReplace({ ...request(), session: { admin: { id: String(adminId) } } }, res, error => { throw error; });
    assert.equal(res.statusCode, 409);
    assert.equal(created, false);
  } finally {
    ClassSession.findById = old.session;
    Lesson.findOne = old.find;
    Lesson.db.transaction = old.transaction;
    LessonArchive.create = old.archive;
  }
});

test('correction publishes immediately without a missed-class confirmation', async () => {
  const old = { session: ClassSession.findById, find: Lesson.findOne,
    archive: LessonArchive.findOne, update: Lesson.updateOne };
  const adminId = new mongoose.Types.ObjectId();
  const archivedId = new mongoose.Types.ObjectId();
  const startsAt = new Date(Date.now() - 120 * 86400000);
  try {
    ClassSession.findById = () => ({ lean: async () => ({ _id: sessionId, instructorIds: [adminId] }) });
    Lesson.findOne = () => ({ then: resolve => Promise.resolve({ _id: lessonId,
      classSessionId: sessionId, startsAt, status: 'draft', replacesLessonId: archivedId,
      materials: [{ _id: materialId, kind: 'pdf', status: 'ready' }] }).then(resolve) });
    LessonArchive.findOne = filter => ({ lean: async () => {
      assert.equal(String(filter._id), String(archivedId));
      assert.equal(+filter.startsAt, +startsAt);
      return { _id: archivedId };
    } });
    Lesson.updateOne = async (_filter, changes) => {
      assert.equal(changes.$set.mode, 'correction');
      assert.ok(Math.abs(Date.now() - changes.$set.availableAt) < 3000);
      return { modifiedCount: 1 };
    };
    const res = response();
    await controller.publish({ ...request(), session: { admin: { id: String(adminId) } }, body: {} }, res,
      error => { throw error; });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.published, true);
  } finally {
    ClassSession.findById = old.session;
    Lesson.findOne = old.find;
    LessonArchive.findOne = old.archive;
    Lesson.updateOne = old.update;
  }
});

test('occurrence choices exclude a class in progress and release query gates future lessons', () => {
  const now = new Date(2026, 11, 28, 9, 30);
  const session = { schedule: { startDate: new Date(2026, 11, 26), startTime: '09:00',
    frequency: 'daily', durationMinutes: 60 } };
  const choices = getOccurrenceChoices(session, now);
  assert.equal(+choices.past[0], +new Date(2026, 11, 27, 9));
  assert.equal(+choices.upcoming[0], +new Date(2026, 11, 29, 9));
  assert.equal(occurrenceKind(session, new Date(2026, 11, 28, 9), now), null);
  assert.equal(occurrenceKind(session, choices.past[0], now), 'replacement');
  assert.deepEqual(releasedQuery(now).$or, [{ availableAt: { $lte: now } }, { availableAt: null }]);
});

test('private material access includes the release-time gate', async () => {
  const oldRegistration = Registration.findOne;
  const oldLesson = Lesson.findOne;
  const oldSign = media.getFileUrl;
  let signed = false;
  try {
    Registration.findOne = () => ({ sort: () => ({ lean: async () => ({ accessExpiresAt: new Date(Date.now() + 3600000) }) }) });
    Lesson.findOne = filter => {
      assert.equal(filter.status, 'published');
      assert.ok(filter.$or.some(part => part.availableAt?.$lte instanceof Date));
      return { lean: async () => null };
    };
    media.getFileUrl = async () => { signed = true; };
    const res = response();
    await controller.accessMaterial(request(), res, error => { throw error; });
    assert.equal(res.statusCode, 404);
    assert.equal(signed, false);
  } finally {
    Registration.findOne = oldRegistration;
    Lesson.findOne = oldLesson;
    media.getFileUrl = oldSign;
  }
});

test('notification worker queues a scheduled lesson only after its release time', async () => {
  const old = { find: Lesson.find, claim: Lesson.findOneAndUpdate, update: Lesson.updateOne, registrationFind: Registration.find,
    notificationUpdate: Notification.updateOne, notificationUpdateMany: Notification.updateMany,
    notificationFind: Notification.find };
  const lesson = { _id: lessonId, classSessionId: sessionId, status: 'published',
    availableAt: new Date(Date.now() + 600000), notificationsQueuedAt: null };
  const queued = [];
  let marked = 0;
  const cursor = rows => ({ select() { return this; }, lean() { return this; },
    async *cursor() { yield* rows; } });
  try {
    Lesson.find = filter => {
      assert.equal(filter.status, 'published');
      assert.equal(filter.notificationsQueuedAt, null);
      return cursor(lesson.availableAt <= filter.$or[0].availableAt.$lte ? [lesson] : []);
    };
    Lesson.findOneAndUpdate = filter => ({ lean: async () => lesson.availableAt <= filter.$or[0].availableAt.$lte ? lesson : null });
    Registration.find = () => cursor([{ userId }]);
    Notification.updateOne = async filter => { queued.push(filter._id); return { modifiedCount: 1 }; };
    Lesson.updateOne = async () => { marked += 1; return { modifiedCount: 1 }; };
    Notification.updateMany = async () => ({ modifiedCount: 0 });
    Notification.find = () => cursor([]);
    await processOfflineLessonNotifications();
    assert.equal(queued.length, 0);
    lesson.availableAt = new Date(Date.now() - 1000);
    await processOfflineLessonNotifications();
    assert.deepEqual(queued, [`${lessonId}:${userId}`]);
    assert.equal(marked, 1);
  } finally {
    Lesson.find = old.find;
    Lesson.findOneAndUpdate = old.claim;
    Lesson.updateOne = old.update;
    Registration.find = old.registrationFind;
    Notification.updateOne = old.notificationUpdate;
    Notification.updateMany = old.notificationUpdateMany;
    Notification.find = old.notificationFind;
  }
});

test('correction notifications use a new revision key and old queued jobs are skipped', async () => {
  const old = { find: Lesson.find, claim: Lesson.findOneAndUpdate, update: Lesson.updateOne,
    byId: Lesson.findById, registrationFind: Registration.find, registrationExists: Registration.exists,
    notificationUpdate: Notification.updateOne, notificationUpdateMany: Notification.updateMany,
    notificationFind: Notification.find };
  const lesson = { _id: lessonId, classSessionId: sessionId, status: 'published', revision: 2,
    availableAt: new Date(Date.now() - 60000), notificationsQueuedAt: null };
  const queued = [];
  const skipped = [];
  const cursor = rows => ({ select() { return this; }, lean() { return this; },
    async *cursor() { yield* rows; } });
  try {
    Lesson.find = () => cursor([lesson]);
    Lesson.findOneAndUpdate = filter => ({ lean: async () => {
      assert.equal(filter.revision, 2);
      return lesson;
    } });
    Lesson.updateOne = async filter => {
      assert.equal(filter.revision, 2);
      return { modifiedCount: 1 };
    };
    Registration.find = () => cursor([{ userId }]);
    Notification.updateOne = async (filter, change) => {
      if (change.$setOnInsert) queued.push({ id: filter._id, revision: change.$setOnInsert.revision });
      if (change.$set?.inboxStatus || change.$set?.smsStatus) skipped.push(change.$set);
      return { modifiedCount: 1 };
    };
    Notification.updateMany = async () => ({ modifiedCount: 0 });
    Notification.find = () => cursor([]);
    await processOfflineLessonNotifications();
    assert.deepEqual(queued, [{ id: `${lessonId}:v2:${userId}`, revision: 2 }]);

    Lesson.find = () => cursor([]);
    Lesson.findById = () => ({ select: () => ({ lean: async () => lesson }) });
    Registration.exists = async () => { throw new Error('Old notification must not reach a subscriber'); };
    Notification.find = () => cursor([{ _id: `${lessonId}:${userId}`, lessonId, userId,
      revision: 1, inboxStatus: 'pending', smsStatus: 'pending' }]);
    await processOfflineLessonNotifications();
    assert.deepEqual(skipped, [{ inboxStatus: 'skipped' }, { smsStatus: 'skipped' }]);
  } finally {
    Lesson.find = old.find;
    Lesson.findOneAndUpdate = old.claim;
    Lesson.updateOne = old.update;
    Lesson.findById = old.byId;
    Registration.find = old.registrationFind;
    Registration.exists = old.registrationExists;
    Notification.updateOne = old.notificationUpdate;
    Notification.updateMany = old.notificationUpdateMany;
    Notification.find = old.notificationFind;
  }
});

test('instructor and student templates render without public media URLs', () => {
  const common = { session: { _id: sessionId, title: 'Class' }, lessons: [], isLoggedIn: true,
    admin: { id: String(userId) }, user: { id: String(userId) } };
  const student = pug.renderFile('views/offline_lessons.pug', common);
  const instructor = pug.renderFile('views/admin_offline_lessons.pug', {
    ...common, dashboardSections: [], dashboardSection: 'sessions',
    dashboardCurrent: { label: 'Sessions', description: '' }, upcoming: [], past: [],
  });
  const denied = pug.renderFile('views/offline_access_denied.pug', {
    title: 'Unavailable', reason: 'Access expired', isLoggedIn: true, user: { id: String(userId) },
  });
  assert.match(student, /No released lessons yet/);
  assert.match(instructor, /Create offline lesson/);
  assert.match(denied, /Access expired/);
  assert.doesNotMatch(student, /r2\.cloudflarestorage\.com/);
});

function instructorHtml(lessons, archives = []) {
  return pug.renderFile('views/admin_offline_lessons.pug', {
    dashboardSections: [], dashboardSection: 'sessions', dashboardCurrent: { label: 'Sessions', description: '' },
    session: { _id: sessionId, title: 'Class', schedule: { durationMinutes: 60 } },
    durationMinutes: 60,
    lessons, archives,
    upcoming: [], past: [], isLoggedIn: true, admin: { id: String(userId) },
  });
}

test('instructor sees archive history and correction controls, while students see a pending correction notice', () => {
  const startsAt = new Date(Date.now() - 2 * 86400000);
  const correctionHtml = instructorHtml([{ _id: lessonId, startsAt, startsAtLabel: 'Past class',
    availabilityLabel: 'Correction draft', status: 'draft', replacesLessonId: new mongoose.Types.ObjectId(), materials: [] }],
  [{ _id: new mongoose.Types.ObjectId(), revision: 1, startsAt, startsAtLabel: 'Past class',
    archivedAtLabel: 'Today', archivedByName: 'Test Instructor',
    original: { materials: [{ title: 'Original recording' }] } }]);
  assert.match(correctionHtml, /Correction draft/);
  assert.match(correctionHtml, /data-correction="true"/);
  assert.match(correctionHtml, /Original recording/);
  assert.match(correctionHtml, /Archived versions/);
  assert.match(correctionHtml, /Archived by Test Instructor/);
  assert.doesNotMatch(correctionHtml, /Delete empty draft/);

  const releasedHtml = instructorHtml([{ _id: lessonId, startsAt, startsAtLabel: 'Past class',
    availabilityLabel: 'Available now', status: 'published', canArchive: true, materials: [] }]);
  assert.match(releasedHtml, /Archive and replace/);

  const student = pug.renderFile('views/offline_lessons.pug', {
    session: { _id: sessionId, title: 'Class' }, lessons: [], pendingCorrection: true,
    isLoggedIn: true, user: { id: String(userId) },
  });
  assert.match(student, /correcting a previously released lesson/);
});

test('offline lesson errors use a dismissible viewport notice rather than an offscreen message', () => {
  const startsAt = new Date(Date.now() - 30 * 60000);
  const html = instructorHtml([{ _id: lessonId, startsAt, startsAtLabel: 'Ongoing class',
    availabilityLabel: 'Draft', status: 'draft', materials: [{ _id: materialId, title: 'Recording', kind: 'video', status: 'ready' }] }]);
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard/sessions' });
  try {
    dom.window.eval(fs.readFileSync('public/javascripts/adminOfflineLessons.js', 'utf8'));
    dom.window.document.querySelector('[data-publish-lesson]').click();
    const feedback = dom.window.document.getElementById('offlineFeedback');
    assert.equal(feedback.classList.contains('dashboard-floating-feedback'), true);
    assert.equal(feedback.dataset.feedbackType, 'error');
    assert.equal(feedback.getAttribute('role'), 'alert');
    assert.match(feedback.textContent, /still in progress/);
    feedback.querySelector('[aria-label="Dismiss message"]').click();
    assert.equal(feedback.classList.contains('d-none'), true);
  } finally { dom.window.close(); }
});

test('archived session instructor page keeps lesson history but removes editing controls', () => {
  const html = pug.renderFile('views/admin_offline_lessons.pug', {
    dashboardSections: [], dashboardSection: 'sessions', dashboardCurrent: { label: 'Sessions', description: '' },
    session: { _id: sessionId, title: 'Retired class', archivedAt: new Date(), schedule: { durationMinutes: 60 } },
    durationMinutes: 60, lessons: [{ _id: lessonId, startsAt: new Date(Date.now() - 86400000),
      startsAtLabel: 'Yesterday', availabilityLabel: 'Available now', status: 'published',
      canArchive: true, materials: [{ _id: materialId, title: 'Lesson PDF', kind: 'pdf', status: 'ready' }] }],
    archives: [], upcoming: [], past: [], isLoggedIn: true, admin: { id: String(userId) },
  });
  assert.match(html, /Retired class/);
  assert.match(html, /Lesson PDF/);
  assert.doesNotMatch(html, /Create offline lesson|Archive and replace|data-publish-lesson|data-remove-material/);
});

test('offline lesson occurrence choices use the time configured for each weekday', () => {
  const monday = new Date(2026, 11, 28, 9);
  const wednesday = new Date(2026, 11, 30, 14, 30);
  const classSession = { schedule: { startDate: new Date(2026, 11, 28), startTime: '09:00',
    durationMinutes: 60, frequency: 'weekly', weekDays: [1, 3],
    dayTimes: [{ day: 1, time: '09:00' }, { day: 3, time: '14:30' }] } };
  const choices = getOccurrenceChoices(classSession, new Date(2026, 11, 28, 8));
  assert.equal(choices.upcoming[0].getTime(), monday.getTime());
  assert.equal(choices.upcoming[1].getTime(), wednesday.getTime());
});

test('publishing a correction asks for correction confirmation, not missed-class confirmation', () => {
  const startsAt = new Date(Date.now() - 2 * 86400000);
  const html = instructorHtml([{ _id: lessonId, startsAt, startsAtLabel: 'Past class',
    availabilityLabel: 'Correction draft', status: 'draft', replacesLessonId: new mongoose.Types.ObjectId(),
    materials: [{ _id: materialId, title: 'Corrected PDF', kind: 'pdf', status: 'ready' }] }]);
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard/sessions' });
  try {
    let prompt = '';
    dom.window.confirm = message => { prompt = message; return false; };
    dom.window.eval(fs.readFileSync('public/javascripts/adminOfflineLessons.js', 'utf8'));
    assert.equal(dom.window.document.querySelector('.offline-lesson').dataset.correction, 'true');
    dom.window.document.querySelector('[data-publish-lesson]').click();
    assert.match(prompt, /Publish this correction now/);
    assert.doesNotMatch(prompt, /class was missed/);
  } finally { dom.window.close(); }
});

test('upload form reveals title, type, file, video duration and upload in order', () => {
  const html = instructorHtml([{ _id: lessonId, startsAt: new Date(), startsAtLabel: '28 Dec 2026',
    availabilityLabel: 'Draft', status: 'draft', materials: [] }]);
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard/sessions' });
  try {
    dom.window.eval(fs.readFileSync('public/javascripts/adminOfflineLessons.js', 'utf8'));
    const form = dom.window.document.querySelector('.offlineUploadForm');
    assert.equal(form.closest('details.offline-workflow').open, true);
    assert.equal(dom.window.document.querySelector('[name=note]'), null);
    const title = form.querySelector('[name=title]');
    const file = form.querySelector('[name=file]');
    const type = form.querySelector('[name=kind]');
    const duration = form.querySelector('[name=maxDurationMinutes]');
    const upload = form.querySelector('[type=submit]');
    assert.equal(type.value, '');
    assert.equal(type.disabled, true);
    assert.equal(form.querySelector('[data-type-step]').hidden, true);
    assert.equal(form.querySelector('[data-file-step]').hidden, true);
    assert.equal(form.querySelector('[data-upload-step]').hidden, true);
    assert.equal(dom.window.document.querySelector('[data-publish-lesson]'), null);
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    assert.match(form.querySelector('.offline-upload-status').textContent, /Enter a material title/);
    assert.equal(file.required, false);

    title.value = 'Introductory lesson';
    title.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(type.disabled, false);
    assert.equal(form.querySelector('[data-type-step]').hidden, false);
    assert.equal(file.disabled, true);

    type.value = 'video';
    type.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(file.disabled, false);
    assert.equal(file.accept, 'video/mp4,video/quicktime,video/webm');
    assert.equal(form.querySelector('[data-duration-step]').hidden, true);
    assert.equal(upload.disabled, true);
    const video = new dom.window.File(['video'], 'lesson.mp4', { type: 'video/mp4' });
    Object.defineProperty(file, 'files', { configurable: true, value: [video] });
    file.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(form.querySelector('[data-duration-step]').hidden, false);
    assert.equal(upload.disabled, false);
    duration.value = '0';
    duration.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(upload.disabled, true);
    assert.equal(form.querySelector('[data-upload-step]').hidden, true);
    duration.value = '60';
    duration.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    assert.equal(upload.disabled, false);

    type.value = 'pdf';
    type.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(file.accept, 'application/pdf');
    assert.match(form.querySelector('.offline-file-label').textContent, /PDF file/);
    assert.equal(form.querySelector('[data-duration-step]').hidden, true);
    Object.defineProperty(file, 'files', { configurable: true, value: [new dom.window.File(['pdf'], 'note.pdf', { type: 'application/pdf' })] });
    file.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(upload.disabled, false);
    Object.defineProperty(file, 'files', { configurable: true, value: [new dom.window.File(['bad'], 'note.txt', { type: 'text/plain' })] });
    file.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    assert.equal(upload.disabled, true);
    assert.match(form.querySelector('.offline-file-feedback').textContent, /not a supported PDF/);
  } finally { dom.window.close(); }
});

test('only one draft is expanded and publishing depends on saved material readiness', () => {
  const readyId = new mongoose.Types.ObjectId();
  const processingId = new mongoose.Types.ObjectId();
  const future = new Date(Date.now() + 86400000);
  const html = instructorHtml([
    { _id: readyId, startsAt: future, startsAtLabel: 'First', availabilityLabel: 'Draft', status: 'draft',
      materials: [{ _id: materialId, title: 'Handout', kind: 'pdf', status: 'ready' }] },
    { _id: processingId, startsAt: future, startsAtLabel: 'Second', availabilityLabel: 'Draft', status: 'draft',
      materials: [{ _id: new mongoose.Types.ObjectId(), title: 'Recording', kind: 'video', status: 'processing' }] },
    { _id: lessonId, startsAt: future, startsAtLabel: 'Third', availabilityLabel: 'Draft', status: 'draft', materials: [] },
  ]);
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard/sessions' });
  try {
    dom.window.eval(fs.readFileSync('public/javascripts/adminOfflineLessons.js', 'utf8'));
    const cards = [...dom.window.document.querySelectorAll('.offline-lesson')];
    assert.equal(cards[0].querySelector('details').open, true);
    assert.equal(cards[1].querySelector('details').open, false);
    assert.equal(cards[2].querySelector('details').open, false);
    assert.equal(cards[0].querySelector('[data-publish-lesson]').disabled, false);
    assert.equal(cards[1].querySelector('[data-publish-lesson]').disabled, true);
    assert.equal(cards[2].querySelector('[data-publish-lesson]'), null);
    const savedWorkflow = cards[0].querySelector('details.offline-workflow');
    const emptyWorkflow = cards[2].querySelector('details.offline-workflow');
    assert.equal(savedWorkflow.open, false);
    assert.match(savedWorkflow.querySelector('summary').textContent, /Add another material/);
    assert.equal(emptyWorkflow.open, true);
    assert.equal(Boolean(cards[0].querySelector('.offline-publish-step').compareDocumentPosition(savedWorkflow)
      & dom.window.Node.DOCUMENT_POSITION_FOLLOWING), true);
    savedWorkflow.open = true;
    assert.equal(savedWorkflow.open, true);
    assert.ok(cards[1].querySelector('[data-finish-material]'));
    let publishPrompt = '';
    dom.window.confirm = message => { publishPrompt = message; return false; };
    cards[0].querySelector('[name=title]').value = 'Not uploaded';
    cards[0].querySelector('[data-publish-lesson]').click();
    assert.match(publishPrompt, /has not been uploaded/);
    cards[1].querySelector('details').open = true;
    cards[1].querySelector('details').dispatchEvent(new dom.window.Event('toggle'));
    assert.equal(cards[0].querySelector('details').open, false);
  } finally { dom.window.close(); }
});

test('checking a processed video enables publish without reloading the draft', async () => {
  const videoId = new mongoose.Types.ObjectId();
  const html = instructorHtml([{ _id: lessonId, startsAt: new Date(Date.now() + 86400000),
    startsAtLabel: 'Next class', availabilityLabel: 'Draft', status: 'draft',
    materials: [{ _id: videoId, title: 'Recording', kind: 'video', status: 'processing' }] }]);
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard/sessions' });
  try {
    let checkedUrl = '';
    dom.window.fetch = async url => {
      checkedUrl = url;
      return { ok: true, redirected: false, headers: { get: () => 'application/json' }, json: async () => ({ status: 'ready' }) };
    };
    dom.window.eval(fs.readFileSync('public/javascripts/adminOfflineLessons.js', 'utf8'));
    const publish = dom.window.document.querySelector('[data-publish-lesson]');
    const check = dom.window.document.querySelector('[data-check-lesson-materials]');
    assert.equal(publish.disabled, true);
    assert.equal(check.hidden, false);
    check.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.match(checkedUrl, new RegExp(`/materials/${videoId}/finish$`));
    assert.equal(dom.window.document.querySelector('.offline-material-row').dataset.materialStatus, 'ready');
    assert.equal(dom.window.document.querySelector('.offline-material-state').textContent, 'ready');
    assert.equal(publish.disabled, false);
    assert.equal(check.hidden, true);
    assert.match(dom.window.document.querySelector('[data-publish-help]').textContent, /All 1 materials are ready/);
  } finally { dom.window.close(); }
});

test('opening a draft refreshes processing video status automatically', async () => {
  const videoId = new mongoose.Types.ObjectId();
  const html = instructorHtml([{ _id: lessonId, startsAt: new Date(Date.now() + 86400000),
    startsAtLabel: 'Next class', availabilityLabel: 'Draft', status: 'draft',
    materials: [{ _id: videoId, title: 'Recording', kind: 'video', status: 'processing' }] }]);
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard/sessions' });
  try {
    Object.defineProperty(dom.window.document, 'hidden', { value: false });
    let checks = 0;
    dom.window.fetch = async () => {
      checks += 1;
      return { ok: true, redirected: false, headers: { get: () => 'application/json' }, json: async () => ({ status: 'ready' }) };
    };
    dom.window.eval(fs.readFileSync('public/javascripts/adminOfflineLessons.js', 'utf8'));
    dom.window.document.querySelector('details.offline-lesson-details')
      .dispatchEvent(new dom.window.Event('toggle'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(checks, 1);
    assert.equal(dom.window.document.querySelector('[data-publish-lesson]').disabled, false);
  } finally { dom.window.close(); }
});
