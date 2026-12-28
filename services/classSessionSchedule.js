const ClassSession = require('../models/class_session');
const ScheduleGuard = require('../models/session_schedule_guard');
const OfflineLesson = require('../models/offline_lesson');
const LiveClassState = require('../models/live_class_state');
const Registration = require('../models/class_registration');
const { checkSessionSchedule } = require('../utils/sessionConflicts');
const { getNormalizedSchedule } = require('../utils/sessionSchedule');

const GUARD_ID = 'class-session-timetable';

class ScheduleSaveError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.payload = { error: message, code, ...details };
  }
}

function scheduleChanged(before, after) {
  const normalized = value => {
    const schedule = getNormalizedSchedule(value);
    return JSON.stringify({ startDate: schedule.startDate?.getTime() || null, startTime: schedule.startTime,
      durationMinutes: schedule.durationMinutes, frequency: schedule.frequency, weekDays: schedule.weekDays,
      dayTimes: schedule.dayTimes });
  };
  return normalized(before) !== normalized(after);
}

async function initializeGuard() {
  try {
    await ScheduleGuard.updateOne(
      { _id: GUARD_ID },
      { $setOnInsert: { revision: 0 } },
      { upsert: true }
    );
  } catch (error) {
    // Two application instances may initialize the same guard simultaneously.
    if (error.code !== 11000) throw error;
  }
}

async function saveClassSession(data, id) {
  await initializeGuard();

  try {
    const saved = await ClassSession.db.transaction(async session => {
      // A shared write serializes timetable changes across all app instances.
      // A read/check/write transaction alone would still allow write skew.
      await ScheduleGuard.updateOne({ _id: GUARD_ID }, { $inc: { revision: 1 } }, { session });
      const current = id ? await ClassSession.findById(id).session(session) : new ClassSession();
      if (!current) {
        throw new ScheduleSaveError(404, 'SESSION_NOT_FOUND', 'Class session not found.');
      }
      if (current.archivedAt) {
        throw new ScheduleSaveError(409, 'SESSION_ARCHIVED', 'Archived sessions cannot be edited.');
      }
      if (id && scheduleChanged(current, data) && await OfflineLesson.exists({
        classSessionId: id, startsAt: { $gt: new Date() },
      }).session(session)) {
        throw new ScheduleSaveError(409, 'OFFLINE_LESSONS_SCHEDULED',
          'This session has upcoming offline lessons. Cancel scheduled releases and remove future drafts before changing its timetable.');
      }
      const others = await ClassSession.find(id ? { _id: { $ne: id }, archivedAt: null } : { archivedAt: null })
        .select('title schedule').session(session).lean();
      const result = checkSessionSchedule(data.schedule, others);
      if (result.conflicts.length) {
        throw new ScheduleSaveError(
          409,
          'SESSION_SCHEDULE_CONFLICT',
          'This schedule overlaps another session. Choose a different time or day.',
          result
        );
      }
      current.set(data);
      await current.save({ session });
      return current;
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    saved.$session(null);
    return saved;
  } catch (error) {
    if (error.code === 20 || error.code === 303) {
      throw new ScheduleSaveError(
        503,
        'SCHEDULE_TRANSACTIONS_REQUIRED',
        'Session scheduling is unavailable: MongoDB transactions must be enabled. Contact the site administrator.'
      );
    }
    throw error;
  }
}

async function archiveClassSession(id, adminId) {
  await initializeGuard();
  try {
    const archived = await ClassSession.db.transaction(async session => {
      await ScheduleGuard.updateOne({ _id: GUARD_ID }, { $inc: { revision: 1 } }, { session });
      const current = await ClassSession.findById(id).session(session);
      if (!current) throw new ScheduleSaveError(404, 'SESSION_NOT_FOUND', 'Class session not found.');
      if (current.archivedAt) throw new ScheduleSaveError(409, 'SESSION_ARCHIVED', 'This session is already archived.');
      if (await LiveClassState.exists({ isLive: true, activeSessionId: id }).session(session)) {
        throw new ScheduleSaveError(409, 'SESSION_LIVE', 'End the live class before archiving this session.');
      }
      if (await Registration.exists({ classSessionId: id, approved: false }).session(session)) {
        throw new ScheduleSaveError(409, 'PENDING_REGISTRATIONS',
          'Resolve pending registrations before archiving this session. Contact applicants about any payments.');
      }
      if (await OfflineLesson.exists({ classSessionId: id, $or: [
        { status: 'draft' }, { status: 'published', availableAt: { $gt: new Date() } },
      ] }).session(session)) {
        throw new ScheduleSaveError(409, 'OFFLINE_LESSONS_PENDING',
          'Finish or remove drafts and resolve scheduled offline releases before archiving this session.');
      }
      current.archivedAt = new Date();
      current.archivedBy = adminId;
      await current.save({ session });
      return current;
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
    archived.$session(null);
    return archived;
  } catch (error) {
    if (error.code === 20 || error.code === 303) {
      throw new ScheduleSaveError(503, 'SCHEDULE_TRANSACTIONS_REQUIRED',
        'Session scheduling is unavailable: MongoDB transactions must be enabled. Contact the site administrator.');
    }
    throw error;
  }
}

module.exports = { saveClassSession, archiveClassSession, ScheduleSaveError };
