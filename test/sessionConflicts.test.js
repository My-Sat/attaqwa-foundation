const test = require('node:test');
const assert = require('node:assert/strict');
const { checkSessionSchedule, describeSchedule } = require('../utils/sessionConflicts');
const { normalizeStartDate, normalizeStartTime } = require('../utils/sessionSchedule');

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
