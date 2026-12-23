const { getNormalizedSchedule } = require('./sessionSchedule');

const DAY_MINUTES = 24 * 60;
const WEEK_MINUTES = 7 * DAY_MINUTES;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function timeToMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(minutes) {
  const value = ((minutes % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

function formatTime(minutes) {
  const [hours, remainder] = minutesToTime(minutes).split(':').map(Number);
  return `${hours % 12 || 12}:${String(remainder).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

function describeSchedule(schedule) {
  const start = timeToMinutes(schedule.startTime);
  const end = start + schedule.durationMinutes;
  const days = schedule.frequency === 'daily'
    ? 'Every day'
    : schedule.weekDays.map(day => DAY_NAMES[day]).join(', ');
  return `${days}, ${formatTime(start)} - ${formatTime(end)}${end >= DAY_MINUTES ? ' (next day)' : ''}`;
}

function weeklyIntervals(schedule) {
  const days = schedule.frequency === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : schedule.weekDays;
  const startTime = timeToMinutes(schedule.startTime);
  return days.flatMap(day => {
    const start = day * DAY_MINUTES + startTime;
    const end = start + schedule.durationMinutes;
    // Split Saturday overnight sessions across the week boundary.
    return end > WEEK_MINUTES
      ? [[start, WEEK_MINUTES], [0, end - WEEK_MINUTES]]
      : [[start, end]];
  });
}

function intervalsOverlap(first, second) {
  return first.some(([start, end]) => second.some(([otherStart, otherEnd]) => (
    start < otherEnd && otherStart < end
  )));
}

function checkSessionSchedule(schedule, sessions, excludeId) {
  const normalized = getNormalizedSchedule({ schedule });
  const entries = sessions
    .filter(session => !excludeId || String(session._id) !== String(excludeId))
    .map(session => {
      const otherSchedule = getNormalizedSchedule(session);
      return { session, schedule: otherSchedule, intervals: weeklyIntervals(otherSchedule) };
    });
  const requested = weeklyIntervals(normalized);
  // There is no recurrence end date. Even different first dates eventually
  // share a week, so comparing the complete recurring week is intentional.
  const conflicts = entries.filter(entry => intervalsOverlap(requested, entry.intervals))
    .map(({ session, schedule: otherSchedule }) => ({
      _id: String(session._id),
      title: session.title,
      schedule: otherSchedule,
      scheduleLabel: describeSchedule(otherSchedule),
    }));

  const suggestions = [];
  if (conflicts.length) {
    const occupied = entries.flatMap(entry => entry.intervals);
    const originalStart = timeToMinutes(normalized.startTime);
    // Search the whole day, including minute-specific gaps. Space suggestions
    // apart so the UI offers useful alternatives rather than adjacent minutes.
    for (let offset = 1; offset < DAY_MINUTES && suggestions.length < 3; offset += 1) {
      const startTime = minutesToTime(originalStart + offset);
      const alternative = { ...normalized, startTime };
      if (!intervalsOverlap(weeklyIntervals(alternative), occupied)) {
        suggestions.push({ startTime, label: describeSchedule(alternative) });
        offset += 14;
      }
    }
  }
  return { conflicts, suggestions };
}

module.exports = { checkSessionSchedule, describeSchedule };
