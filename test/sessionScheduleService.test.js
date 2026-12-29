const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ClassSessionSchema = require('../models/class_session');
const { checkSessionSchedule } = require('../utils/sessionConflicts');
const scheduleUtils = require('../utils/sessionSchedule');
const asyncHandler = require('express-async-handler');

function loadModule(file, dependencies) {
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), {
    module, exports: module.exports,
    require(name) {
      if (!(name in dependencies)) throw new Error(`Unexpected dependency: ${name}`);
      return dependencies[name];
    },
  }, { filename: file });
  return module.exports;
}

function fixture() {
  const records = new Map();
  const operations = [];
  const futureOfflineLessons = new Set();
  const pendingOfflineLessons = new Set();
  const token = {};
  let nextId = 1;
  const state = { adminExists: true, instructorCount: 1, transactionError: null, initializationError: null,
    liveSessionId: null, pendingRegistrations: new Set() };
  class SessionModel {
    constructor(data) {
      this._id = String(nextId++).padStart(24, '0');
      Object.assign(this, data);
    }
    set(data) { Object.assign(this, data); }
    async save({ session }) {
      assert.equal(session, token);
      const error = new ClassSessionSchema(this).validateSync();
      if (error) throw error;
      operations.push('save');
      records.set(this._id, structuredClone({ ...this }));
    }
    $session(session) {
      assert.equal(session, null);
      operations.push('detach');
    }
    async populate(path) {
      if (path === 'registrationAlertAdminId') this.registrationAlertAdminId = { _id: '111111111111111111111111', username: 'Test Admin' };
      if (path === 'instructorIds') this.instructorIds = this.instructorIds.map(id => ({ _id: id, username: 'Teacher' }));
    }
    static findById(id) {
      return { async session(session) {
        assert.equal(session, token);
        operations.push('read-current');
        return records.has(id) ? new SessionModel(structuredClone(records.get(id))) : null;
      } };
    }
    static find(filter) {
      return { select() { return this; }, session(session) {
        assert.equal(session, token);
        return this;
      }, async lean() {
        operations.push('read-timetable');
        return [...records.values()].filter(row => row._id !== filter._id?.$ne &&
          (!Object.hasOwn(filter, 'archivedAt') || !row.archivedAt))
          .map(row => structuredClone(row));
      } };
    }
  }
  SessionModel.db = { async transaction(callback, options) {
    assert.equal(options.readConcern.level, 'snapshot');
    assert.equal(options.writeConcern.w, 'majority');
    if (state.transactionError) throw state.transactionError;
    const snapshot = structuredClone([...records.entries()]);
    try {
      const result = await callback(token);
      operations.push('commit');
      return result;
    } catch (error) {
      records.clear();
      snapshot.forEach(([key, value]) => records.set(key, value));
      operations.push('abort');
      throw error;
    }
  } };
  const Guard = { async updateOne(filter, update, options) {
    assert.equal(filter._id, 'class-session-timetable');
    if (options.upsert) {
      operations.push('initialize');
      if (state.initializationError) throw state.initializationError;
    } else {
      assert.equal(options.session, token);
      assert.equal(update.$inc.revision, 1);
      operations.push('guard-write');
    }
  } };
  const service = loadModule('services/classSessionSchedule.js', {
    '../models/class_session': SessionModel,
    '../models/session_schedule_guard': Guard,
    '../models/offline_lesson': { exists: filter => ({ async session(session) {
      assert.equal(session, token);
      operations.push('read-offline');
      return (filter.$or ? pendingOfflineLessons : futureOfflineLessons).has(String(filter.classSessionId));
    } }) },
    '../models/live_class_state': { exists: filter => ({ async session(session) {
      assert.equal(session, token);
      operations.push('read-live');
      return state.liveSessionId === filter.activeSessionId;
    } }) },
    '../models/class_registration': { exists: filter => ({ async session(session) {
      assert.equal(session, token);
      operations.push('read-pending');
      return state.pendingRegistrations.has(String(filter.classSessionId));
    } }) },
    '../utils/sessionConflicts': { checkSessionSchedule },
    '../utils/sessionSchedule': scheduleUtils,
  });
  const dependencies = {
    'express-async-handler': asyncHandler,
    'sanitize-html': {},
    '../services/classSessionSchedule': service,
    '../utils/sessionSchedule': scheduleUtils,
    '../utils/adminPagination': require('../utils/adminPagination'),
    'node:crypto': { randomUUID: () => 'fixture-claim' },
    '../services/realtimeKit': {
      RealtimeKitError: class RealtimeKitError extends Error {},
      getLiveClassProvider: () => 'jitsi',
      createMeeting: async () => '',
      deactivateMeeting: async () => {},
    },
    '../models/class_session': SessionModel,
    '../models/admin': { exists: async () => state.adminExists, countDocuments: async () => state.instructorCount },
    '../models/class_registration': { countDocuments: async () => 0 },
  };
  for (const name of ['addVideo', 'videoCategory', 'question', 'article', 'live_class_state', 'live_stream_schedule', 'messages']) {
    dependencies[`../models/${name}`] = {};
  }
  const controller = loadModule('controllers/adminDashboard.js', dependencies);
  const body = overrides => ({
    title: 'Monday class', price: 50, accessDurationDays: 30,
    registrationAlertAdminId: '111111111111111111111111', scheduleStartDate: '2026-12-28',
    instructorIds: ['111111111111111111111111'],
    scheduleStartTime: '09:00', durationMinutes: 60, frequency: 'weekly', weekDays: [1], ...overrides,
  });
  async function save(overrides = {}, id) {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = JSON.parse(JSON.stringify(payload)); return this; },
    };
    await controller[id ? 'updateClassSession' : 'createClassSession'](
      { body: body(overrides), params: { id } }, response, error => { throw error; }
    );
    return response;
  }
  async function archive(id) {
    const response = {
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(payload) { this.body = JSON.parse(JSON.stringify(payload)); return this; },
    };
    await controller.archiveClassSession({ params: { id }, session: { admin: { id: '111111111111111111111111' } } },
      response, error => { throw error; });
    return response;
  }
  return { records, operations, state, save, archive, futureOfflineLessons, pendingOfflineLessons };
}

test('save acquires the shared guard before reading and writing in the same transaction', async () => {
  const { operations, save } = fixture();
  assert.equal((await save()).statusCode, 201);
  assert.deepEqual(operations, ['initialize', 'guard-write', 'read-timetable', 'save', 'commit', 'detach']);
});

test('instructor assignment is validated, deduplicated and kept separate from the alert admin', async () => {
  const { save, records, state } = fixture();
  assert.equal((await save({ instructorIds: [] })).statusCode, 400);
  assert.equal((await save({ instructorIds: ['invalid'] })).statusCode, 400);
  state.instructorCount = 0;
  assert.equal((await save()).statusCode, 400);
  assert.equal(records.size, 0);
  state.instructorCount = 1;
  const teacherId = '222222222222222222222222';
  const created = await save({ instructorIds: [teacherId, teacherId] });
  assert.equal(created.statusCode, 201);
  assert.deepEqual(created.body.classSession.instructors, [{ _id: teacherId, username: 'Teacher' }]);
  assert.equal(created.body.classSession.registrationAlertAdmin._id, '111111111111111111111111');
  assert.deepEqual(records.get(created.body.classSession._id).instructorIds, [teacherId]);
});

test('create returns 409 with conflicts and verified alternatives without inserting', async () => {
  const { save, records, operations } = fixture();
  await save();
  operations.length = 0;
  const conflict = await save({ scheduleStartTime: '09:30' });
  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.body.code, 'SESSION_SCHEDULE_CONFLICT');
  assert.equal(conflict.body.conflicts.length, 1);
  assert.equal(conflict.body.suggestions[0].startTime, '10:00');
  assert.equal(records.size, 1);
  assert.deepEqual(operations, ['initialize', 'guard-write', 'read-timetable', 'abort']);
});

test('edit excludes itself and rolls back a conflicting change', async () => {
  const { save, records } = fixture();
  const first = await save();
  const later = await save({ scheduleStartTime: '12:00', title: 'Later class' });
  const id = later.body.classSession._id;
  assert.equal((await save({ price: 70 }, first.body.classSession._id)).statusCode, 200);
  assert.equal((await save({}, id)).statusCode, 409);
  assert.equal(records.get(id).schedule.startTime, '12:00');
  assert.equal(records.get(id).title, 'Later class');
});

test('upcoming offline lessons block timetable edits but not unrelated session details', async () => {
  const { save, records, futureOfflineLessons } = fixture();
  const created = await save();
  const id = created.body.classSession._id;
  futureOfflineLessons.add(id);
  const blocked = await save({ scheduleStartTime: '10:00' }, id);
  assert.equal(blocked.statusCode, 409);
  assert.equal(blocked.body.code, 'OFFLINE_LESSONS_SCHEDULED');
  assert.equal(records.get(id).schedule.startTime, '09:00');
  const renamed = await save({ title: 'Renamed class' }, id);
  assert.equal(renamed.statusCode, 200);
  assert.equal(records.get(id).title, 'Renamed class');
});

test('daily and overnight conflicts reach the backend rejection path', async () => {
  const { save } = fixture();
  await save({ weekDays: [6], scheduleStartTime: '23:30', durationMinutes: 120 });
  assert.equal((await save({ weekDays: [0], scheduleStartTime: '00:30' })).statusCode, 409);
  assert.equal((await save({ frequency: 'daily', weekDays: [], scheduleStartTime: '00:30' })).statusCode, 409);
  assert.equal((await save({ weekDays: [0], scheduleStartTime: '01:30' })).statusCode, 201);
});

test('per-weekday times are saved, validated and checked independently', async () => {
  const { save, records } = fixture();
  const plan = { weekDays: [1, 3], dayTimes: [{ day: 1, time: '09:00' }, { day: 3, time: '14:00' }] };
  const created = await save(plan);
  assert.equal(created.statusCode, 201);
  assert.deepEqual(created.body.classSession.schedule.dayTimes, plan.dayTimes);
  const id = created.body.classSession._id;
  assert.deepEqual(records.get(id).schedule.dayTimes, plan.dayTimes);
  assert.equal((await save({ weekDays: [3], dayTimes: [{ day: 3, time: '09:00' }] })).statusCode, 201);
  const conflict = await save({ weekDays: [3], dayTimes: [{ day: 3, time: '14:30' }] });
  assert.equal(conflict.statusCode, 409);
  assert.deepEqual(conflict.body.suggestions[0].dayTimes, [{ day: 3, time: '15:00' }]);
  for (const dayTimes of [[], [{ day: 1, time: '09:00' }],
    [{ day: 1, time: '09:00' }, { day: 1, time: '14:00' }],
    [{ day: 1, time: '25:00' }, { day: 3, time: '14:00' }],
    [{ day: 1, time: '09:00' }, { day: 5, time: '14:00' }]]) {
    assert.equal((await save({ ...plan, dayTimes })).statusCode, 400, JSON.stringify(dayTimes));
  }
  assert.equal((await save({ frequency: 'daily', weekDays: [], dayTimes: plan.dayTimes })).statusCode, 400);
});

test('changing one weekday time is a timetable edit and is blocked by future offline lessons', async () => {
  const { save, futureOfflineLessons, records } = fixture();
  const plan = { weekDays: [1, 3], dayTimes: [{ day: 1, time: '09:00' }, { day: 3, time: '14:00' }] };
  const id = (await save(plan)).body.classSession._id;
  futureOfflineLessons.add(id);
  const changed = await save({ ...plan, dayTimes: [{ day: 1, time: '09:00' }, { day: 3, time: '15:00' }] }, id);
  assert.equal(changed.body.code, 'OFFLINE_LESSONS_SCHEDULED');
  assert.equal(records.get(id).schedule.dayTimes[1].time, '14:00');
  assert.equal((await save({ ...plan, title: 'New title' }, id)).statusCode, 200);
});

test('stale suggestions are rejected when another save takes the proposed time', async () => {
  const { save } = fixture();
  await save();
  const conflict = await save();
  const scheduleStartTime = conflict.body.suggestions[0].startTime;
  assert.equal((await save({ scheduleStartTime })).statusCode, 201);
  assert.equal((await save({ scheduleStartTime })).statusCode, 409);
});

test('strict request validation rejects invalid times, dates, frequencies, and durations', async () => {
  const { save, records, operations } = fixture();
  for (const invalid of [
    { scheduleStartTime: '24:00' }, { scheduleStartTime: '09:75' },
    { scheduleStartDate: '2027-02-29' }, { scheduleStartDate: '2026-04-31' },
    { durationMinutes: 0 }, { durationMinutes: 721 }, { durationMinutes: 60.5 },
    { frequency: 'monthly' }, { weekDays: [] }, { weekDays: [1, 9] }, { weekDays: [null] },
    { title: {} }, { accessDurationDays: 2.5 },
  ]) {
    assert.equal((await save(invalid)).statusCode, 400, JSON.stringify(invalid));
  }
  assert.equal(records.size, 0);
  assert.equal(operations.length, 0);
});

test('unknown admin is rejected before attempting any timetable write', async () => {
  const { save, state, operations } = fixture();
  state.adminExists = false;
  assert.equal((await save()).statusCode, 400);
  assert.equal(operations.length, 0);
});

test('invalid and missing session IDs return 400 and 404', async () => {
  const { save } = fixture();
  assert.equal((await save({}, 'invalid')).statusCode, 400);
  assert.equal((await save({}, '999999999999999999999999')).statusCode, 404);
});

test('unsupported transactions fail closed rather than performing an unsafe save', async () => {
  const { save, state, records } = fixture();
  state.transactionError = Object.assign(new Error('Transactions unsupported'), { code: 20 });
  const result = await save();
  assert.equal(result.statusCode, 503);
  assert.equal(result.body.code, 'SCHEDULE_TRANSACTIONS_REQUIRED');
  assert.equal(records.size, 0);
});

test('a duplicate guard initialization is safe, but unexpected DB errors propagate', async () => {
  const { save, state } = fixture();
  state.initializationError = Object.assign(new Error('Duplicate key'), { code: 11000 });
  assert.equal((await save()).statusCode, 201);
  state.initializationError = new Error('Database unavailable');
  await assert.rejects(save(), /Database unavailable/);
});

test('archiving preserves the session, frees its timetable slot and makes edits unavailable', async () => {
  const { save, archive, records, operations } = fixture();
  const created = await save();
  const id = created.body.classSession._id;
  operations.length = 0;
  const archived = await archive(id);
  assert.equal(archived.statusCode, 200);
  assert.ok(archived.body.archivedAt);
  assert.equal(records.get(id).archivedBy, '111111111111111111111111');
  assert.deepEqual(operations, ['initialize', 'guard-write', 'read-current', 'read-live', 'read-pending', 'read-offline', 'save', 'commit', 'detach']);
  assert.equal((await save({}, id)).body.code, 'SESSION_ARCHIVED');
  assert.equal((await save({ title: 'Replacement' })).statusCode, 201);
  assert.equal(records.size, 2);
});

test('archiving refuses live sessions, draft lessons and future releases without changing the session', async () => {
  const { save, archive, records, state, pendingOfflineLessons } = fixture();
  const id = (await save()).body.classSession._id;
  state.liveSessionId = id;
  assert.equal((await archive(id)).body.code, 'SESSION_LIVE');
  state.liveSessionId = null;
  state.pendingRegistrations.add(id);
  assert.equal((await archive(id)).body.code, 'PENDING_REGISTRATIONS');
  state.pendingRegistrations.delete(id);
  pendingOfflineLessons.add(id);
  assert.equal((await archive(id)).body.code, 'OFFLINE_LESSONS_PENDING');
  assert.equal(records.get(id).archivedAt, undefined);
  pendingOfflineLessons.delete(id);
  assert.equal((await archive(id)).statusCode, 200);
  assert.equal((await archive(id)).body.code, 'SESSION_ARCHIVED');
});
