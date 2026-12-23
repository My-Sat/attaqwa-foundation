const ClassSession = require('../models/class_session');
const ScheduleGuard = require('../models/session_schedule_guard');
const { checkSessionSchedule } = require('../utils/sessionConflicts');

const GUARD_ID = 'class-session-timetable';

class ScheduleSaveError extends Error {
  constructor(status, code, message, details = {}) {
    super(message);
    this.status = status;
    this.payload = { error: message, code, ...details };
  }
}

async function saveClassSession(data, id) {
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

  try {
    const saved = await ClassSession.db.transaction(async session => {
      // A shared write serializes timetable changes across all app instances.
      // A read/check/write transaction alone would still allow write skew.
      await ScheduleGuard.updateOne({ _id: GUARD_ID }, { $inc: { revision: 1 } }, { session });
      const current = id ? await ClassSession.findById(id).session(session) : new ClassSession();
      if (!current) {
        throw new ScheduleSaveError(404, 'SESSION_NOT_FOUND', 'Class session not found.');
      }
      const others = await ClassSession.find(id ? { _id: { $ne: id } } : {})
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

module.exports = { saveClassSession, ScheduleSaveError };
