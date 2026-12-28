const mongoose = require('mongoose');
const ClassSession = require('../models/class_session');
const Registration = require('../models/class_registration');
const User = require('../models/users');
const Admin = require('../models/admin');
const Message = require('../models/messages');
const SessionReminder = require('../models/session_reminder');
const OfflineLesson = require('../models/offline_lesson');
const { getNextSessionStart, getNormalizedSchedule } = require('../utils/sessionSchedule');
const { sendHubtelReminderSMS } = require('../utils/hubtelSms');

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const LEASE = 2 * MINUTE;
const WRITE = { writeConcern: { w: 'majority' } };

function reminderKey(sessionId, startsAt, role, recipientId) {
  return `${sessionId}:${startsAt.toISOString()}:${role}:${recipientId}`;
}

function isDue(session, now) {
  const schedule = session && session.schedule;
  if (!schedule || !['daily', 'weekly'].includes(schedule.frequency)) return null;
  const normalized = getNormalizedSchedule(session);
  if (schedule.frequency === 'daily' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.startTime)) return null;
  if (schedule.frequency === 'weekly' && !normalized.dayTimes.length) return null;
  const next = getNextSessionStart(session, now);
  return next && next > now && next.getTime() <= now.getTime() + HOUR ? next : null;
}

function buildReminderText(session, startsAt, role, now, siteUrl) {
  const minutes = Math.max(1, Math.ceil((startsAt - now) / MINUTE));
  const when = minutes >= 59 ? 'about 1 hour' : `about ${minutes} minutes`;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const time = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone,
  }).format(startsAt);
  const title = String(session.title || 'Class session').replace(/\s+/g, ' ').slice(0, 100);
  const duration = getNormalizedSchedule(session).durationMinutes;
  const action = role === 'admin'
    ? `You are an instructor. Start the class from your dashboard: ${siteUrl}/dashboard`
    : `Join when your teacher starts the class: ${siteUrl}/my_class_sessions`;
  return `At-Taqwa reminder: ${title} is scheduled to start in ${when}, ${time} (${timeZone}), for ${duration} min. ${action}`;
}

function createSessionReminderProcessor(dependencies = {}) {
  const Sessions = dependencies.ClassSession || ClassSession;
  const Registrations = dependencies.Registration || Registration;
  const Users = dependencies.User || User;
  const Admins = dependencies.Admin || Admin;
  const Messages = dependencies.Message || Message;
  const Reminders = dependencies.SessionReminder || SessionReminder;
  const Lessons = dependencies.OfflineLesson || OfflineLesson;
  const sendSMS = dependencies.sendSMS || sendHubtelReminderSMS;
  const clock = dependencies.now || (() => new Date());
  const logger = dependencies.logger || console;
  const siteUrl = (dependencies.siteUrl || process.env.SITE_URL || 'https://at-taqwafoundation.org').replace(/\/+$/, '');

  async function enqueue(session, startsAt, role, recipientId) {
    if (!recipientId) return;
    const id = reminderKey(session._id, startsAt, role, recipientId);
    try {
      await Reminders.updateOne({ _id: id }, { $setOnInsert: {
        classSessionId: session._id, startsAt, recipientRole: role, recipientId,
        messageId: new mongoose.Types.ObjectId(),
      } }, { upsert: true, ...WRITE });
    } catch (error) {
      // Concurrent discovery can race on the same primary key; the other job wins.
      if (error.code !== 11000) throw error;
    }
  }

  async function discover() {
    for await (const session of Sessions.find({ archivedAt: null }).select('title schedule instructorIds').lean().cursor()) {
      const startsAt = isDue(session, clock());
      if (!startsAt) continue;
      if (await Lessons.exists({ classSessionId: session._id, startsAt, status: 'published' })) continue;
      for (const adminId of session.instructorIds || []) await enqueue(session, startsAt, 'admin', adminId);
      for await (const registration of Registrations.find({
        classSessionId: session._id, approved: true, accessExpiresAt: { $gt: startsAt },
      }).select('userId').lean().cursor()) {
        await enqueue(session, startsAt, 'user', registration.userId);
      }
    }
  }

  async function recipientFor(job) {
    const now = clock();
    if (job.startsAt <= now) return null;
    const session = await Sessions.findById(job.classSessionId).lean();
    const next = isDue(session, now);
    if (session?.archivedAt || !next || next.getTime() !== job.startsAt.getTime()) return null;
    if (await Lessons.exists({ classSessionId: job.classSessionId, startsAt: job.startsAt, status: 'published' })) return null;
    let account;
    if (job.recipientRole === 'admin') {
      if (!(session.instructorIds || []).some(id => String(id) === String(job.recipientId))) return null;
      account = await Admins.findById(job.recipientId).select('phoneNumber').lean();
    } else {
      if (!await Registrations.exists({
        userId: job.recipientId, classSessionId: job.classSessionId,
        approved: true, accessExpiresAt: { $gt: job.startsAt },
      })) return null;
      account = await Users.findById(job.recipientId).select('phoneNumber').lean();
    }
    return account ? { account, session } : null;
  }

  async function deliverInbox(job) {
    const now = clock();
    const token = String(new mongoose.Types.ObjectId());
    const claim = await Reminders.findOneAndUpdate({
      _id: job._id, inboxStatus: 'pending', inboxLeaseUntil: { $lte: now }, startsAt: { $gt: now },
    }, { $set: { inboxLeaseUntil: new Date(now.getTime() + LEASE), inboxToken: token } }, { new: true, ...WRITE });
    if (!claim) return;
    const owner = { _id: job._id, inboxToken: token };
    const recipient = await recipientFor(job);
    if (!recipient) {
      await Reminders.updateOne(owner, { $set: { inboxStatus: 'skipped' } }, WRITE);
      return;
    }
    const message = {
      [job.recipientRole === 'admin' ? 'adminId' : 'userId']: job.recipientId,
      question: 'Upcoming Class Reminder', kind: 'session',
      answer: buildReminderText(recipient.session, job.startsAt, job.recipientRole, clock(), siteUrl),
    };
    try {
      // Reusing this ID makes a retry safe after a crash between the two writes.
      await Messages.updateOne({ _id: job.messageId }, { $setOnInsert: message }, { upsert: true, ...WRITE });
      await Reminders.updateOne(owner, { $set: { inboxStatus: 'sent', inboxSentAt: clock() } }, WRITE);
    } catch (error) {
      logger.error(`Session reminder inbox failed (${job._id}); it will retry.`);
    }
  }

  async function deliverSMS(job) {
    // Recheck entitlement and assignments immediately before claiming an external send.
    const recipient = await recipientFor(job);
    if (!recipient) {
      await Reminders.updateOne({ _id: job._id, smsStatus: 'pending' }, { $set: { smsStatus: 'skipped' } }, WRITE);
      return;
    }
    const now = clock();
    const claim = await Reminders.findOneAndUpdate({
      _id: job._id, smsStatus: 'pending', smsNextAttemptAt: { $lte: now }, startsAt: { $gt: now },
    }, { $set: { smsStatus: 'sending', smsClaimedAt: now }, $inc: { smsAttempts: 1 } }, { new: true, ...WRITE });
    if (!claim) return;
    let outcome;
    try {
      const result = await sendSMS(recipient.account.phoneNumber,
        buildReminderText(recipient.session, job.startsAt, job.recipientRole, clock(), siteUrl));
      outcome = { smsStatus: 'accepted', smsAcceptedAt: clock(), smsMessageId: result.messageId, smsError: '' };
    } catch (error) {
      const retry = error.retryable && claim.smsAttempts < 5;
      outcome = {
        smsStatus: error.ambiguous ? 'unknown' : retry ? 'pending' : 'failed',
        smsError: error.code || 'SMS_SEND_FAILED',
        smsNextAttemptAt: new Date(clock().getTime() + Math.min(15, 2 ** claim.smsAttempts) * MINUTE),
      };
      // Never log Axios request objects: they contain credentials and phone numbers.
      logger.error(`Session reminder SMS ${outcome.smsStatus} (${job._id}): ${outcome.smsError}`);
    }
    // A failed result write must not be mistaken for a provider rejection and retried.
    await Reminders.updateOne({ _id: job._id, smsStatus: 'sending', smsClaimedAt: claim.smsClaimedAt }, { $set: outcome }, WRITE);
  }

  return async function processSessionStartReminders() {
    await discover();
    const now = clock();
    // An interrupted external send has an unknown outcome; replaying it risks duplicate SMS.
    const abandoned = await Reminders.updateMany({ smsStatus: 'sending', smsClaimedAt: { $lte: new Date(now - LEASE) } }, {
      $set: { smsStatus: 'unknown', smsError: 'INTERRUPTED_SEND_CHECK_HUBTEL' },
    }, WRITE);
    if (abandoned.modifiedCount) logger.error(`${abandoned.modifiedCount} interrupted session SMS sends need review in Hubtel.`);
    await Reminders.updateMany({ startsAt: { $lte: now }, inboxStatus: 'pending' }, { $set: { inboxStatus: 'skipped' } }, WRITE);
    await Reminders.updateMany({ startsAt: { $lte: now }, smsStatus: 'pending' }, { $set: { smsStatus: 'skipped' } }, WRITE);
    let processed = 0;
    let errors = 0;
    for await (const job of Reminders.find({
      startsAt: { $gt: now, $lte: new Date(now.getTime() + HOUR) },
      $or: [{ inboxStatus: 'pending', inboxLeaseUntil: { $lte: now } }, { smsStatus: 'pending', smsNextAttemptAt: { $lte: now } }],
    }).sort({ startsAt: 1 }).lean().cursor()) {
      try { await deliverInbox(job); } catch (error) {
        errors += 1;
        logger.error(`Unable to process session reminder inbox (${job._id}).`);
      }
      try { await deliverSMS(job); } catch (error) {
        errors += 1;
        logger.error(`Unable to process session reminder SMS (${job._id}).`);
      }
      processed += 1;
    }
    return { processed, errors };
  };
}

const processSessionStartReminders = createSessionReminderProcessor();
let worker = null;

function startSessionReminderWorker() {
  if (worker) return worker;
  let timer;
  let stopped = false;
  let currentRun;
  const run = () => {
    currentRun = processSessionStartReminders()
      .catch(() => console.error('Session start reminder run failed. Check database connectivity.'))
      .finally(() => {
        if (!stopped) timer = setTimeout(run, MINUTE);
      });
  };
  worker = { async stop() {
    stopped = true;
    clearTimeout(timer);
    await currentRun;
    worker = null;
  } };
  run();
  return worker;
}

module.exports = { createSessionReminderProcessor, processSessionStartReminders, startSessionReminderWorker, reminderKey, isDue, buildReminderText };
