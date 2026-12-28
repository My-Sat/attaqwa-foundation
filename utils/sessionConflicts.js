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
  const normalized = getNormalizedSchedule({ schedule });
  const range = (day, time) => {
    const start = timeToMinutes(time);
    const end = start + normalized.durationMinutes;
    return `${day}, ${formatTime(start)} - ${formatTime(end)}${end >= DAY_MINUTES ? ' (next day)' : ''}`;
  };
  return normalized.frequency === 'daily'
    ? range('Every day', normalized.startTime)
    : normalized.dayTimes.map(({ day, time }) => range(DAY_NAMES[day], time)).join('; ');
}

function dayIntervals(day, time, durationMinutes) {
  const start = day * DAY_MINUTES + timeToMinutes(time);
  const end = start + durationMinutes;
  // Split Saturday overnight sessions across the week boundary.
  return end > WEEK_MINUTES
    ? [[start, WEEK_MINUTES], [0, end - WEEK_MINUTES]]
    : [[start, end]];
}

function weeklyIntervals(schedule) {
  const times = schedule.frequency === 'daily'
    ? [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, time: schedule.startTime }))
    : schedule.dayTimes;
  return times.flatMap(({ day, time }) => dayIntervals(day, time, schedule.durationMinutes));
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
  if (normalized.frequency === 'weekly' && normalized.dayTimes.some((item, index) =>
    normalized.dayTimes.slice(index + 1).some(other => intervalsOverlap(
      dayIntervals(item.day, item.time, normalized.durationMinutes),
      dayIntervals(other.day, other.time, normalized.durationMinutes))))) {
    conflicts.push({ _id: 'self', title: 'Selected days within this session', schedule: normalized,
      scheduleLabel: describeSchedule(normalized) });
  }

  const suggestions = [];
  if (conflicts.length) {
    const occupied = entries.flatMap(entry => entry.intervals);
    if (normalized.frequency === 'weekly' && Array.isArray(schedule.dayTimes) && schedule.dayTimes.length) {
      for (const seed of [1, 16, 31]) {
        const selected = [];
        const dayTimes = [];
        for (const item of normalized.dayTimes) {
          let time = item.time;
          if (intervalsOverlap(dayIntervals(item.day, time, normalized.durationMinutes), [...occupied, ...selected])) {
            time = null;
            for (let offset = seed; offset < DAY_MINUTES; offset += 1) {
              const option = minutesToTime(timeToMinutes(item.time) + offset);
              const intervals = dayIntervals(item.day, option, normalized.durationMinutes);
              if (!intervalsOverlap(intervals, [...occupied, ...selected])) { time = option; break; }
            }
          }
          if (!time) break;
          dayTimes.push({ day: item.day, time });
          selected.push(...dayIntervals(item.day, time, normalized.durationMinutes));
        }
        if (dayTimes.length !== normalized.dayTimes.length) continue;
        const changed = dayTimes.filter((item, index) => item.time !== normalized.dayTimes[index].time);
        const alternative = { ...normalized, dayTimes };
        if (changed.length && !intervalsOverlap(weeklyIntervals(alternative), occupied)
          && !suggestions.some(item => JSON.stringify(item.dayTimes) === JSON.stringify(dayTimes))) {
          suggestions.push({ dayTimes, label: describeSchedule(alternative) });
        }
      }
      return { conflicts, suggestions };
    }
    const originalStart = timeToMinutes(normalized.startTime);
    // Search the whole day, including minute-specific gaps. Space suggestions
    // apart so the UI offers useful alternatives rather than adjacent minutes.
    for (let offset = 1; offset < DAY_MINUTES && suggestions.length < 3; offset += 1) {
      const startTime = minutesToTime(originalStart + offset);
      const alternative = { ...normalized, startTime,
        dayTimes: normalized.dayTimes.map(item => ({ day: item.day, time: startTime })) };
      if (!intervalsOverlap(weeklyIntervals(alternative), occupied)) {
        suggestions.push({ startTime, label: describeSchedule(alternative) });
        offset += 14;
      }
    }
  }
  return { conflicts, suggestions };
}

module.exports = { checkSessionSchedule, describeSchedule };
