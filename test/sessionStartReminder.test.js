const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createSessionReminderProcessor, isDue, reminderKey, buildReminderText } = require('../services/sessionStartReminder');
const { getNextSessionStart } = require('../utils/sessionSchedule');

const date = (hours, minutes = 0, day = 28) => new Date(2026, 11, day, hours, minutes);
const session = (overrides = {}) => ({
  _id: 'session', title: 'Quran Studies', instructorIds: ['teacher'], registrationAlertAdminId: 'approver',
  schedule: { startDate: date(0), startTime: '09:00', frequency: 'daily', durationMinutes: 60, weekDays: [] },
  ...overrides,
});

function matches(row, filter) {
  return Object.entries(filter).every(([key, value]) => {
    if (key === '$or') return value.some(item => matches(row, item));
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      return Object.entries(value).every(([op, operand]) => {
        if (op === '$gt') return row[key] > operand;
        if (op === '$lte') return row[key] <= operand;
        throw new Error(`Unsupported filter ${op}`);
      });
    }
    return String(row[key]) === String(value);
  });
}

function query(read) {
  return {
    select() { return this; }, lean() { return this; }, sort() { return this; },
    then(resolve, reject) { return Promise.resolve(read()).then(resolve, reject); },
    async *cursor() { for (const value of read()) yield { ...value }; },
  };
}

function fixture() {
  let now = date(8);
  const sessions = new Map([['session', session()]]);
  const registrations = [{ userId: 'student', classSessionId: 'session', approved: true, accessExpiresAt: date(10) }];
  const users = new Map([['student', { phoneNumber: '+2348012345678' }]]);
  const admins = new Map([['teacher', { phoneNumber: '+233241234567' }], ['approver', { phoneNumber: '+233241234568' }]]);
  const jobs = new Map();
  const messages = new Map();
  const sends = [];
  const logs = [];
  const control = { smsError: null, inboxFails: false, resultWriteFails: false, beforeSend: null };
  const offlineStarts = new Set();
  const apply = (row, update) => {
    Object.assign(row, update.$set);
    for (const [key, value] of Object.entries(update.$inc || {})) row[key] = (row[key] || 0) + value;
  };
  const reminders = {
    async updateOne(filter, update, options) {
      assert.equal(options.writeConcern.w, 'majority');
      let row = jobs.get(filter._id);
      if (update.$setOnInsert && !row) {
        row = { _id: filter._id, inboxStatus: 'pending', smsStatus: 'pending', inboxLeaseUntil: new Date(0),
          smsNextAttemptAt: new Date(0), smsAttempts: 0, ...update.$setOnInsert };
        jobs.set(row._id, row);
      }
      if (row && matches(row, filter)) {
        if (control.resultWriteFails && update.$set?.smsStatus === 'accepted') throw new Error('Database unavailable');
        apply(row, update);
      }
    },
    async updateMany(filter, update) {
      let modifiedCount = 0;
      for (const row of jobs.values()) if (matches(row, filter)) { apply(row, update); modifiedCount += 1; }
      return { modifiedCount };
    },
    async findOneAndUpdate(filter, update, options) {
      assert.equal(options.writeConcern.w, 'majority');
      const row = jobs.get(filter._id);
      if (!row || !matches(row, filter)) return null;
      apply(row, update);
      return { ...row };
    },
    find(filter) { return query(() => [...jobs.values()].filter(row => matches(row, filter))); },
  };
  const process = createSessionReminderProcessor({
    ClassSession: { find: filter => query(() => [...sessions.values()].filter(row =>
      !Object.hasOwn(filter, 'archivedAt') || !row.archivedAt)),
      findById: id => query(() => sessions.get(id)) },
    Registration: {
      find: filter => query(() => registrations.filter(row => matches(row, filter))),
      exists: async filter => registrations.some(row => matches(row, filter)),
    },
    User: { findById: id => query(() => users.get(id)) },
    Admin: { findById: id => query(() => admins.get(id)) },
    SessionReminder: reminders,
    OfflineLesson: { exists: async filter => offlineStarts.has(`${filter.classSessionId}:${filter.startsAt.toISOString()}`) },
    Message: { async updateOne(filter, update) {
      const id = String(filter._id);
      if (!messages.has(id)) messages.set(id, update.$setOnInsert);
      if (control.inboxFails) throw new Error('Response lost after insert');
    } },
    now: () => new Date(now),
    siteUrl: 'https://example.test/',
    logger: { error: message => logs.push(message) },
    sendSMS: async (phone, body) => {
      sends.push({ phone, body });
      if (control.beforeSend) await control.beforeSend();
      if (control.smsError) throw control.smsError;
      return { messageId: `hubtel-${sends.length}` };
    },
  });
  return { process, sessions, registrations, users, admins, jobs, messages, sends, control, logs, offlineStarts, setNow: value => { now = value; } };
}

test('published offline occurrence suppresses live-class reminders', async () => {
  const fx = fixture();
  fx.offlineStarts.add(`session:${date(9).toISOString()}`);
  await fx.process();
  assert.equal(fx.jobs.size, 0);
  assert.equal(fx.sends.length, 0);
});

test('reminder window includes exactly one hour, excludes early and already-started sessions', () => {
  assert.equal(isDue(session(), date(7, 59)), null);
  assert.equal(isDue(session(), date(8)).getTime(), date(9).getTime());
  assert.equal(isDue(session(), date(8, 59)).getTime(), date(9).getTime());
  assert.equal(isDue(session(), date(9)), null);
  assert.equal(isDue({ schedule: null }, date(8)), null);
  assert.equal(isDue(null, date(8)), null);
});

test('weekly recurrence respects weekdays, first date, midnight and future dates beyond three weeks', () => {
  const future = session({ schedule: { startDate: new Date(2027, 2, 1), startTime: '00:30', frequency: 'weekly', weekDays: [1] } });
  assert.equal(getNextSessionStart(future, date(8)).getTime(), new Date(2027, 2, 1, 0, 30).getTime());
  assert.equal(isDue(future, new Date(2027, 1, 28, 23, 30)).getTime(), new Date(2027, 2, 1, 0, 30).getTime());
  assert.equal(isDue(future, new Date(2027, 2, 2, 23, 30)), null);
});

test('one-hour reminders follow the selected weekday time rather than the legacy shared time', () => {
  const mixed = session({ schedule: { startDate: date(0), startTime: '09:00', frequency: 'weekly',
    durationMinutes: 60, weekDays: [1, 3], dayTimes: [{ day: 1, time: '09:00' }, { day: 3, time: '14:30' }] } });
  assert.equal(isDue(mixed, date(13, 30, 30)).getTime(), date(14, 30, 30).getTime());
  assert.equal(isDue(mixed, date(8, 0, 30)), null);
});

test('daily recurrence keeps the local clock time across daylight-saving transitions', () => {
  const output = execFileSync(process.execPath, ['-e', `
    const { getNextSessionStart } = require('./utils/sessionSchedule');
    const schedule = { schedule: { startTime: '09:00', frequency: 'daily' } };
    const dates = [new Date(2026, 2, 7, 10), new Date(2026, 9, 31, 10)];
    console.log(JSON.stringify(dates.map(date => getNextSessionStart(schedule, date).getHours())));
  `], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), [9, 9]);
});

test('a nonexistent DST clock time does not shift following daily occurrences', () => {
  const output = execFileSync(process.execPath, ['-e', `
    const { getNextSessionStart } = require('./utils/sessionSchedule');
    const next = getNextSessionStart({ schedule: { startTime: '02:30', frequency: 'daily' } }, new Date(2026, 2, 8, 4));
    console.log(JSON.stringify([next.getDate(), next.getHours(), next.getMinutes()]));
  `], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
  assert.deepEqual(JSON.parse(output), [9, 2, 30]);
});

test('new approvals during the reminder window are discovered on the next run', async () => {
  const f = fixture();
  f.registrations[0].approved = false;
  await f.process();
  assert.equal(f.sends.length, 1);
  f.registrations[0].approved = true;
  f.setNow(date(8, 10));
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.match(f.sends[1].body, /about 50 minutes/);
});

test('notifies active-at-start students and assigned instructors, not merely approval admins', async () => {
  const f = fixture();
  f.registrations.push(
    { ...f.registrations[0], userId: 'pending', approved: false },
    { ...f.registrations[0], userId: 'expired', accessExpiresAt: date(7) },
    { ...f.registrations[0], userId: 'expires-before', accessExpiresAt: date(8, 30) },
    { ...f.registrations[0], userId: 'expires-at', accessExpiresAt: date(9) },
    { ...f.registrations[0], userId: 'missing-expiry', accessExpiresAt: null },
    { ...f.registrations[0], userId: 'other-class', classSessionId: 'other' },
    { ...f.registrations[0], userId: 'deleted-user' },
    { ...f.registrations[0] },
  );
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.equal(f.messages.size, 2);
  assert.match(f.sends[0].body, /instructor.*\/dashboard/);
  assert.match(f.sends[1].body, /teacher starts.*\/my_class_sessions/);
  assert.deepEqual([...f.messages.values()].map(item => item.adminId || item.userId).sort(), ['student', 'teacher']);
});

test('repeated and overlapping workers cannot duplicate an occurrence or its inbox message', async () => {
  const f = fixture();
  await Promise.all([f.process(), f.process(), f.process()]);
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.equal(f.messages.size, 2);
  assert.equal(f.jobs.size, 2);
  assert.ok([...f.jobs.values()].every(job => job.smsStatus === 'accepted' && job.inboxStatus === 'sent'));
});

test('subsequent occurrences receive new reminders; subscriptions are checked again', async () => {
  const f = fixture();
  await f.process();
  f.setNow(date(8, 0, 29));
  await f.process();
  assert.equal(f.sends.length, 3, 'The teacher is reminded again, but the student expired yesterday');
  assert.equal(f.messages.size, 3);
});

test('multiple assigned teachers receive reminders without student registrations', async () => {
  const f = fixture();
  f.sessions.get('session').instructorIds = ['teacher', 'approver', 'deleted-admin', 'teacher'];
  f.registrations.length = 0;
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.equal(f.messages.size, 2);
});

test('legacy sessions without teachers still notify active students', async () => {
  const f = fixture();
  delete f.sessions.get('session').instructorIds;
  await f.process();
  assert.equal(f.sends.length, 1);
  assert.equal([...f.messages.values()][0].userId, 'student');
});

test('SMS retries do not duplicate successful inbox messages', async () => {
  const f = fixture();
  f.control.smsError = Object.assign(new Error('rate limit'), { retryable: true, code: 'HUBTEL_RATE_LIMITED' });
  await f.process();
  assert.equal(f.messages.size, 2);
  await f.process();
  assert.equal(f.sends.length, 2, 'Backoff must be respected');
  f.setNow(date(8, 2));
  f.control.smsError = null;
  await f.process();
  assert.equal(f.sends.length, 4);
  assert.equal(f.messages.size, 2);
});

test('inbox crash recovery is idempotent and does not resend accepted SMS', async () => {
  const f = fixture();
  f.control.inboxFails = true;
  await f.process();
  assert.equal(f.messages.size, 2);
  assert.equal(f.sends.length, 2);
  f.setNow(date(8, 3));
  f.control.inboxFails = false;
  await f.process();
  assert.equal(f.messages.size, 2);
  assert.equal(f.sends.length, 2);
  assert.ok([...f.jobs.values()].every(job => job.inboxStatus === 'sent'));
});

test('bounded retries stop after five attempts and never run after class start', async () => {
  const f = fixture();
  f.control.smsError = Object.assign(new Error('retry'), { retryable: true });
  for (const minutes of [0, 2, 6, 14, 29, 45]) {
    f.setNow(date(8, minutes));
    await f.process();
  }
  assert.equal(f.sends.length, 10);
  assert.ok([...f.jobs.values()].every(job => job.smsStatus === 'failed' && job.smsAttempts === 5));
  f.setNow(date(9));
  await f.process();
  assert.equal(f.sends.length, 10);
});

test('one failed recipient does not block other recipients', async () => {
  const f = fixture();
  let first = true;
  f.control.beforeSend = async () => {
    if (first) { first = false; throw Object.assign(new Error('invalid recipient'), { code: 'INVALID_RECIPIENT_PHONE' }); }
  };
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.equal([...f.jobs.values()].filter(job => job.smsStatus === 'accepted').length, 1);
  assert.equal(f.messages.size, 2);
});

test('uncertain delivery is not blindly retried', async () => {
  const f = fixture();
  f.control.smsError = Object.assign(new Error('timeout'), { ambiguous: true });
  await f.process();
  f.setNow(date(8, 5));
  f.control.smsError = null;
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.ok([...f.jobs.values()].every(job => job.smsStatus === 'unknown'));
});

test('crash after provider acceptance is recorded as unknown, never sent again automatically', async () => {
  const f = fixture();
  f.control.resultWriteFails = true;
  assert.equal((await f.process()).errors, 2);
  f.setNow(date(8, 3));
  f.control.resultWriteFails = false;
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.ok([...f.jobs.values()].every(job => job.smsStatus === 'unknown'));
  assert.ok(f.logs.some(line => /need review/.test(line)));
});

test('revoked access and removed instructors cancel pending retries', async () => {
  const f = fixture();
  f.control.smsError = Object.assign(new Error('retry'), { retryable: true });
  await f.process();
  f.registrations[0].approved = false;
  f.sessions.get('session').instructorIds = [];
  f.setNow(date(8, 3));
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.ok([...f.jobs.values()].every(job => job.smsStatus === 'skipped'));
});

for (const kind of ['deleted', 'rescheduled', 'archived']) test(`${kind} sessions cancel pending retries`, async () => {
  const f = fixture();
  f.control.smsError = Object.assign(new Error('retry'), { retryable: true });
  await f.process();
  if (kind === 'deleted') f.sessions.clear();
  else if (kind === 'archived') f.sessions.get('session').archivedAt = new Date();
  else f.sessions.get('session').schedule.startTime = '15:00';
  f.setNow(date(8, 3));
  await f.process();
  assert.equal(f.sends.length, 2);
  assert.ok([...f.jobs.values()].every(job => job.smsStatus === 'skipped'));
});

test('archived sessions do not enqueue new reminders', async () => {
  const f = fixture();
  f.sessions.get('session').archivedAt = new Date();
  await f.process();
  assert.equal(f.jobs.size, 0);
  assert.equal(f.sends.length, 0);
});

test('downtime catch-up uses the actual remaining time and never sends after class start', async () => {
  const f = fixture();
  f.setNow(date(8, 45));
  await f.process();
  assert.match(f.sends[0].body, /about 15 minutes/);
  f.setNow(date(9));
  await f.process();
  assert.equal(f.sends.length, 2);
});

test('student and admin accounts with the same ID have distinct reminder keys', () => {
  assert.notEqual(reminderKey('session', date(9), 'user', 'same'), reminderKey('session', date(9), 'admin', 'same'));
  const text = buildReminderText(session(), date(9), 'admin', date(8), 'https://example.test');
  assert.match(text, /scheduled to start.*about 1 hour.*60 min/);
  assert.ok(text.includes(Intl.DateTimeFormat().resolvedOptions().timeZone));
});
