const { getNextSessionStart, getNormalizedSchedule } = require('./sessionSchedule');

const DAY = 24 * 60 * 60 * 1000;
const LOOKBACK_DAYS = 90;
const FUTURE_COUNT = 30;

function getOccurrenceChoices(session, now = new Date()) {
  const duration = getNormalizedSchedule(session).durationMinutes * 60000;
  const past = [];
  const upcoming = [];
  let cursor = new Date(now.getTime() - LOOKBACK_DAYS * DAY - 1);
  // Daily schedules have at most 90 past occurrences in this window.
  for (let i = 0; i < LOOKBACK_DAYS + FUTURE_COUNT + 2; i += 1) {
    const start = getNextSessionStart(session, cursor);
    if (!start || start.getTime() <= cursor.getTime()) break;
    if (start > now) {
      upcoming.push(start);
      if (upcoming.length >= FUTURE_COUNT) break;
    } else if (start.getTime() + duration <= now.getTime()) {
      past.push(start);
    }
    cursor = start;
  }
  return { upcoming, past: past.reverse() };
}

function occurrenceKind(session, startsAt, now = new Date()) {
  const choices = getOccurrenceChoices(session, now);
  if (choices.upcoming.some(start => +start === +startsAt)) return 'scheduled';
  if (choices.past.some(start => +start === +startsAt)) return 'replacement';
  return null;
}

// Old published records predate availableAt and were immediately accessible.
function releasedQuery(now = new Date()) {
  return { status: 'published', $or: [{ availableAt: { $lte: now } }, { availableAt: null }] };
}

function isReleased(lesson, now = new Date()) {
  return lesson.status === 'published' && (!lesson.availableAt || lesson.availableAt <= now);
}

module.exports = { getOccurrenceChoices, occurrenceKind, releasedQuery, isReleased };
