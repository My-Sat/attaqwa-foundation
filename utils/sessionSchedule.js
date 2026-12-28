function normalizeWeekDays(input) {
  const source = Array.isArray(input) ? input : [input];
  const values = source
    .map((item) => Number(item))
    .filter((item) => Number.isInteger(item) && item >= 0 && item <= 6);
  return Array.from(new Set(values)).sort((a, b) => a - b);
}

function normalizeStartTime(value) {
  const raw = String(value || '').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(raw)) {
    return '18:00';
  }
  return raw;
}

function normalizeDurationMinutes(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 60;
  }
  const rounded = Math.round(parsed);
  if (rounded < 15) {
    return 15;
  }
  if (rounded > 720) {
    return 720;
  }
  return rounded;
}

function normalizeFrequency(value) {
  return String(value || '').trim().toLowerCase() === 'daily' ? 'daily' : 'weekly';
}

function normalizeStartDate(value) {
  if (!value) {
    return null;
  }

  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      ? date
      : null;
  }

  const candidate = value instanceof Date ? new Date(value.getTime()) : new Date(String(value));
  if (Number.isNaN(candidate.getTime())) {
    return null;
  }

  return new Date(candidate.getFullYear(), candidate.getMonth(), candidate.getDate());
}

function getNormalizedSchedule(session) {
  const rawSchedule = session && session.schedule ? session.schedule : {};
  const frequency = normalizeFrequency(rawSchedule.frequency);
  const normalizedWeekDays = normalizeWeekDays(rawSchedule.weekDays);
  const startTime = normalizeStartTime(rawSchedule.startTime);
  const times = new Map((Array.isArray(rawSchedule.dayTimes) ? rawSchedule.dayTimes : [])
    .filter(item => item && Number.isInteger(Number(item.day)) && Number(item.day) >= 0 && Number(item.day) <= 6)
    .map(item => [Number(item.day), normalizeStartTime(item.time)]));
  const weekDays = frequency === 'daily' ? [] : (normalizedWeekDays.length ? normalizedWeekDays : [1]);

  return {
    startDate: normalizeStartDate(rawSchedule.startDate),
    startTime,
    durationMinutes: normalizeDurationMinutes(rawSchedule.durationMinutes),
    frequency,
    weekDays,
    dayTimes: frequency === 'daily' ? [] : weekDays.map(day => ({ day, time: times.get(day) || startTime })),
  };
}

function buildDateWithTime(baseDate, timeValue) {
  const [hoursRaw, minutesRaw] = normalizeStartTime(timeValue).split(':');
  const hours = Number(hoursRaw);
  const minutes = Number(minutesRaw);
  return new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate(),
    Number.isFinite(hours) ? hours : 0,
    Number.isFinite(minutes) ? minutes : 0,
    0,
    0
  );
}

function getNextSessionStart(session, fromDateInput) {
  const fromDate = fromDateInput ? new Date(fromDateInput) : new Date();
  if (Number.isNaN(fromDate.getTime())) {
    return null;
  }

  const schedule = getNormalizedSchedule(session);
  const anchorDate = schedule.startDate || new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
  const frequency = schedule.frequency;

  if (frequency === 'daily') {
    const anchorDateTime = buildDateWithTime(anchorDate, schedule.startTime);
    let candidate = buildDateWithTime(new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate()), schedule.startTime);
    if (candidate < anchorDateTime) {
      candidate = new Date(anchorDateTime.getTime());
    }
    while (candidate <= fromDate) {
      candidate = buildDateWithTime(new Date(candidate.getFullYear(), candidate.getMonth(), candidate.getDate() + 1), schedule.startTime);
    }
    return candidate;
  }

  const selectedWeekDays = schedule.weekDays.length ? schedule.weekDays : [anchorDate.getDay()];
  const searchFrom = anchorDate > fromDate ? anchorDate : fromDate;
  const timeByDay = new Map(schedule.dayTimes.map(item => [item.day, item.time]));
  for (let dayOffset = 0; dayOffset <= 7; dayOffset += 1) {
    const dayCandidate = new Date(searchFrom.getFullYear(), searchFrom.getMonth(), searchFrom.getDate() + dayOffset);
    const dayOfWeek = dayCandidate.getDay();
    if (!selectedWeekDays.includes(dayOfWeek)) {
      continue;
    }

    const candidate = buildDateWithTime(dayCandidate, timeByDay.get(dayOfWeek) || schedule.startTime);
    if (dayCandidate < anchorDate) {
      continue;
    }
    if (candidate <= fromDate) {
      continue;
    }
    return candidate;
  }

  return null;
}

function getWeekDayLabel(day) {
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][day] || 'N/A';
}

function getScheduleSummary(session) {
  const schedule = getNormalizedSchedule(session);
  const startDateText = schedule.startDate ? ` from ${schedule.startDate.toLocaleDateString()}` : '';
  if (schedule.frequency === 'daily') return `Every day at ${schedule.startTime}${startDateText}`;
  return `Weekly: ${schedule.dayTimes.map(({ day, time }) => `${getWeekDayLabel(day)} ${time}`).join(', ')}${startDateText}`;
}

module.exports = {
  normalizeWeekDays,
  normalizeStartDate,
  normalizeStartTime,
  normalizeDurationMinutes,
  normalizeFrequency,
  getNormalizedSchedule,
  getNextSessionStart,
  getScheduleSummary,
};
