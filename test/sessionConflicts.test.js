const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const { execFileSync } = require('node:child_process');
const { checkSessionSchedule, describeSchedule } = require('../utils/sessionConflicts');
const { normalizeStartDate, normalizeStartTime, getNextSessionStart, getScheduleSummary } = require('../utils/sessionSchedule');

const schedule = (overrides = {}) => ({
  startDate: new Date('2026-12-28T00:00:00'),
  startTime: '09:00', durationMinutes: 60, frequency: 'weekly', weekDays: [1], ...overrides,
});
const existing = (overrides = {}, id = 'existing') => ({
  _id: id, title: 'Existing class', schedule: schedule(overrides),
});

for (const [name, proposed, occupied, expected] of [
  ['identical slots', {}, {}, true],
  ['partial overlaps', { startTime: '09:30' }, {}, true],
  ['a class contained inside another', { startTime: '09:15', durationMinutes: 15 }, {}, true],
  ['a class surrounding another', { startTime: '08:00', durationMinutes: 180 }, {}, true],
  ['back-to-back after', { startTime: '10:00' }, {}, false],
  ['back-to-back before', { startTime: '08:00' }, {}, false],
  ['different weekdays', { weekDays: [2] }, {}, false],
  ['one shared weekday', { weekDays: [1, 3] }, { weekDays: [3, 5] }, true],
  ['daily against weekly', { frequency: 'daily', weekDays: [] }, {}, true],
  ['weekly against daily', { weekDays: [6] }, { frequency: 'daily', weekDays: [] }, true],
  ['daily against daily', { frequency: 'daily' }, { frequency: 'daily' }, true],
  ['overnight into next weekday', { weekDays: [2], startTime: '00:15' }, { startTime: '23:30', durationMinutes: 120 }, true],
  ['overnight requested class', { startTime: '23:30', durationMinutes: 120 }, { weekDays: [2], startTime: '00:15' }, true],
  ['Saturday into Sunday', { weekDays: [0], startTime: '00:15' }, { weekDays: [6], startTime: '23:30', durationMinutes: 120 }, true],
  ['Sunday into Monday', { startTime: '00:15' }, { weekDays: [0], startTime: '23:30', durationMinutes: 120 }, true],
  ['overnight boundary touching', { weekDays: [0], startTime: '01:30' }, { weekDays: [6], startTime: '23:30', durationMinutes: 120 }, false],
  ['midnight boundary touching', { weekDays: [0], startTime: '00:00' }, { weekDays: [6], startTime: '23:00' }, false],
  ['recurrence starting far in future', { startDate: new Date('2028-01-01T00:00:00') }, {}, true],
]) {
  test(name, () => {
    const result = checkSessionSchedule(schedule(proposed), [existing(occupied)]);
    assert.equal(result.conflicts.length > 0, expected);
    for (const suggestion of result.suggestions) {
      const rechecked = checkSessionSchedule(schedule({ ...proposed, startTime: suggestion.startTime }), [existing(occupied)]);
      assert.equal(rechecked.conflicts.length, 0, `Suggested ${suggestion.startTime} must actually be free`);
    }
  });
}

test('editing can exclude only its own session', () => {
  assert.equal(checkSessionSchedule(schedule(), [existing()], 'existing').conflicts.length, 0);
  assert.equal(checkSessionSchedule(schedule(), [existing(), existing({}, 'other')], 'existing').conflicts.length, 1);
});

test('reports all conflicts and suggests times free on every selected day', () => {
  const sessions = [existing(), existing({ weekDays: [3], durationMinutes: 120 }, 'second')];
  const candidate = schedule({ weekDays: [1, 3] });
  const result = checkSessionSchedule(candidate, sessions);
  assert.equal(result.conflicts.length, 2);
  assert.equal(result.suggestions[0].startTime, '11:00');
  for (const suggestion of result.suggestions) {
    assert.equal(checkSessionSchedule({ ...candidate, startTime: suggestion.startTime }, sessions).conflicts.length, 0);
  }
});

test('a fully occupied timetable has no misleading suggestions', () => {
  const sessions = [
    existing({ frequency: 'daily', startTime: '00:00', durationMinutes: 720 }),
    existing({ frequency: 'daily', startTime: '12:00', durationMinutes: 720 }, 'second'),
  ];
  assert.deepEqual(checkSessionSchedule(schedule(), sessions).suggestions, []);
});

test('finds minute-specific gaps instead of relying on a 15-minute grid', () => {
  const result = checkSessionSchedule(schedule({ durationMinutes: 15 }), [
    existing({ frequency: 'daily', startTime: '00:00', durationMinutes: 607 }),
    existing({ frequency: 'daily', startTime: '10:22', durationMinutes: 720 }, 'second'),
    existing({ frequency: 'daily', startTime: '22:22', durationMinutes: 98 }, 'third'),
  ]);
  assert.equal(result.suggestions[0].startTime, '10:07');
  assert.equal(result.suggestions.length, 1);
});

test('uses the existing defaults for legacy sessions without schedules', () => {
  const result = checkSessionSchedule(schedule({ startTime: '18:00' }), [{ _id: 'legacy', title: 'Legacy' }]);
  assert.equal(result.conflicts.length, 1);
});

test('descriptions identify recurrence and next-day endings', () => {
  assert.equal(describeSchedule(schedule({ startTime: '23:30', durationMinutes: 120 })), 'Mon, 11:30 PM - 1:30 AM (next day)');
});

test('weekly schedules use each selected weekday time for display and the next class', () => {
  const plan = { schedule: schedule({ weekDays: [1, 3], dayTimes: [
    { day: 1, time: '09:00' }, { day: 3, time: '14:30' },
  ] }) };
  assert.match(getScheduleSummary(plan), /Mon 09:00, Wed 14:30/);
  assert.equal(getNextSessionStart(plan, new Date(2026, 11, 28, 9, 1)).getTime(),
    new Date(2026, 11, 30, 14, 30).getTime());
  assert.equal(getNextSessionStart(plan, new Date(2026, 11, 30, 14, 31)).getTime(),
    new Date(2027, 0, 4, 9).getTime());
  assert.match(describeSchedule(plan.schedule), /Mon, 9:00 AM.*Wed, 2:30 PM/);
});

test('student countdown rolls from one weekday time to the next without a refresh', () => {
  const startDate = new Date(2026, 11, 28).toISOString();
  const dom = new JSDOM(`<span data-countdown-target="${new Date(2026, 11, 28, 9).toISOString()}"
    data-schedule-start-date="${startDate}" data-schedule-start-time="09:00"
    data-schedule-frequency="weekly" data-schedule-week-days="1,3"
    data-schedule-day-times='[{"day":1,"time":"09:00"},{"day":3,"time":"14:30"}]'></span>`,
  { runScripts: 'outside-only' });
  try {
    let now = new Date(2026, 11, 28, 9, 0, 1);
    let tick;
    const OriginalDate = dom.window.Date;
    dom.window.Date = class extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
      static now() { return now.getTime(); }
    };
    dom.window.setInterval = callback => { tick = callback; return 1; };
    dom.window.eval(fs.readFileSync('public/javascripts/myClassSessions.js', 'utf8'));
    dom.window.dispatchEvent(new dom.window.Event('load'));
    const countdown = dom.window.document.querySelector('[data-countdown-target]');
    assert.match(countdown.textContent, /2d 05h 29m/);
    now = new Date(2026, 11, 30, 14, 30, 1);
    tick();
    assert.match(countdown.textContent, /4d 18h 29m/);
  } finally { dom.window.close(); }
});

test('student countdown uses Ghana class time when the browser is in another timezone', () => {
  const script = `
    const fs = require('node:fs');
    const { JSDOM } = require('jsdom');
    const dom = new JSDOM('<span data-countdown-target="2026-12-28T09:00:00.000Z" data-schedule-start-date="2026-12-28T00:00:00.000Z" data-schedule-start-time="09:00" data-schedule-frequency="weekly" data-schedule-week-days="1,3" data-schedule-day-times="[{&quot;day&quot;:1,&quot;time&quot;:&quot;09:00&quot;},{&quot;day&quot;:3,&quot;time&quot;:&quot;14:30&quot;}]"></span>', { runScripts: 'outside-only' });
    const OriginalDate = dom.window.Date;
    dom.window.Date = class extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : ['2026-12-28T09:00:01.000Z'])); }
      static now() { return Date.parse('2026-12-28T09:00:01.000Z'); }
    };
    dom.window.setInterval = () => 1;
    dom.window.eval(fs.readFileSync('public/javascripts/myClassSessions.js', 'utf8'));
    dom.window.dispatchEvent(new dom.window.Event('load'));
    process.stdout.write(dom.window.document.querySelector('span').textContent);
    dom.window.close();
  `;
  const output = execFileSync(process.execPath, ['-e', script], {
    cwd: process.cwd(), env: { ...process.env, TZ: 'America/Los_Angeles' }, encoding: 'utf8',
  });
  assert.match(output, /2d 05h 29m/);
});

test('a shared weekday clashes only at its own time and suggestions retain other day times', () => {
  const proposed = schedule({ weekDays: [1, 3], dayTimes: [
    { day: 1, time: '09:30' }, { day: 3, time: '14:00' },
  ] });
  const occupied = [existing({ weekDays: [1], startTime: '09:00' })];
  const result = checkSessionSchedule(proposed, occupied);
  assert.equal(result.conflicts.length, 1);
  assert.equal(result.suggestions[0].dayTimes[1].time, '14:00');
  assert.equal(result.suggestions[0].dayTimes[0].time, '10:00');
  assert.equal(checkSessionSchedule({ ...proposed, dayTimes: result.suggestions[0].dayTimes }, occupied).conflicts.length, 0);
  assert.equal(checkSessionSchedule({ ...proposed, dayTimes: [
    { day: 1, time: '10:00' }, { day: 3, time: '14:00' },
  ] }, occupied).conflicts.length, 0);
});

test('per-day schedules detect overnight conflicts and overlap between their own days', () => {
  const late = schedule({ weekDays: [6], dayTimes: [{ day: 6, time: '23:30' }], durationMinutes: 120 });
  const sunday = schedule({ weekDays: [0, 3], dayTimes: [{ day: 0, time: '00:30' }, { day: 3, time: '18:00' }] });
  assert.equal(checkSessionSchedule(sunday, [existing(late)]).conflicts.length, 1);
  const own = schedule({ weekDays: [0, 6], dayTimes: [{ day: 0, time: '00:30' }, { day: 6, time: '23:30' }], durationMinutes: 120 });
  assert.equal(checkSessionSchedule(own, []).conflicts[0].title, 'Selected days within this session');
});

test('date-only parsing rejects calendar overflow and retains the entered local day', () => {
  assert.equal(normalizeStartDate('2027-02-29'), null);
  assert.equal(normalizeStartDate('2026-04-31'), null);
  const date = normalizeStartDate('2028-02-29');
  assert.equal(date.getFullYear(), 2028);
  assert.equal(date.getMonth(), 1);
  assert.equal(date.getDate(), 29);
  assert.equal(date.getHours(), 0);
});

test('invalid legacy times cannot roll into another day', () => {
  assert.equal(normalizeStartTime('24:00'), '18:00');
  assert.equal(normalizeStartTime('09:99'), '18:00');
  assert.equal(normalizeStartTime('23:59'), '23:59');
});
