const mongoose = require('mongoose');
const OfflineLesson = require('../models/offline_lesson');
const Notification = require('../models/offline_lesson_notification');
const Registration = require('../models/class_registration');
const ClassSession = require('../models/class_session');
const User = require('../models/users');
const Message = require('../models/messages');
const { sendHubtelReminderSMS } = require('../utils/hubtelSms');
const { isReleased, releasedQuery } = require('../utils/offlineLessonSchedule');

const MINUTE = 60000;
const LEASE = 2 * MINUTE;
let worker;
const revisionFilter = lesson => ({ revision: lesson.revision == null ? { $exists: false } : lesson.revision });

async function queueNotifications() {
  for await (const lesson of OfflineLesson.find({ ...releasedQuery(), notificationsQueuedAt: null }).lean().cursor()) {
    // Claiming before fan-out makes cancellation and release mutually exclusive.
    // A crash leaves notificationsQueuedAt null, so the next run resumes idempotently.
    const claimed = await OfflineLesson.findOneAndUpdate({ _id: lesson._id, ...releasedQuery(),
      ...revisionFilter(lesson), notificationsQueuedAt: null }, { $set: { notificationQueueStartedAt: new Date() } }, { new: true }).lean();
    if (!claimed) continue;
    for await (const registration of Registration.find({
      classSessionId: claimed.classSessionId, approved: true, accessExpiresAt: { $gt: new Date() },
    }).select('userId').lean().cursor()) {
      if (!registration.userId) continue;
      const revision = claimed.revision || 1;
      const id = revision === 1 ? `${claimed._id}:${registration.userId}`
        : `${claimed._id}:v${revision}:${registration.userId}`;
      try {
        await Notification.updateOne({ _id: id }, { $setOnInsert: {
          lessonId: claimed._id, revision, userId: registration.userId, messageId: new mongoose.Types.ObjectId(),
        } }, { upsert: true });
      } catch (error) { if (error.code !== 11000) throw error; }
    }
    await OfflineLesson.updateOne({ _id: claimed._id, status: 'published', ...revisionFilter(claimed), notificationsQueuedAt: null },
      { $set: { notificationsQueuedAt: new Date() } });
  }
}

async function recipient(job) {
  const lesson = await OfflineLesson.findById(job.lessonId).select('classSessionId status startsAt availableAt mode revision').lean();
  if (!lesson || !isReleased(lesson) || (lesson.revision || 1) !== (job.revision || 1)) return null;
  const access = await Registration.exists({ userId: job.userId, classSessionId: lesson.classSessionId,
    approved: true, accessExpiresAt: { $gt: new Date() } });
  if (!access) return null;
  const [session, user] = await Promise.all([
    ClassSession.findById(lesson.classSessionId).select('title').lean(),
    User.findById(job.userId).select('phoneNumber').lean(),
  ]);
  return session && user ? { lesson, session, user } : null;
}

async function deliverInbox(job) {
  const target = await recipient(job);
  if (!target) {
    await Notification.updateOne({ _id: job._id, inboxStatus: 'pending' }, { $set: { inboxStatus: 'skipped' } });
    return;
  }
  const when = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra', dateStyle: 'medium', timeStyle: 'short',
  }).format(target.lesson.startsAt);
  const corrected = target.lesson.mode === 'correction';
  await Message.updateOne({ _id: job.messageId }, { $setOnInsert: {
    userId: job.userId, kind: 'session', question: corrected ? 'Corrected Offline Lesson' : 'New Offline Lesson',
    answer: `A ${corrected ? 'corrected' : 'new'} offline lesson is ready for ${target.session.title} (${when}). Open your class materials to watch, listen, or read.`,
    linkType: 'offline-lesson', linkSessionId: target.session._id,
  } }, { upsert: true });
  await Notification.updateOne({ _id: job._id, inboxStatus: 'pending' }, { $set: { inboxStatus: 'sent' } });
}

async function deliverSMS(job) {
  const target = await recipient(job);
  if (!target) {
    await Notification.updateOne({ _id: job._id, smsStatus: 'pending' }, { $set: { smsStatus: 'skipped' } });
    return;
  }
  const now = new Date();
  const claimed = await Notification.findOneAndUpdate({ _id: job._id, smsStatus: 'pending', smsNextAttemptAt: { $lte: now } }, {
    $set: { smsStatus: 'sending', smsClaimedAt: now }, $inc: { smsAttempts: 1 },
  }, { new: true });
  if (!claimed) return;
  let outcome;
  try {
    const text = `At-Taqwa: A ${target.lesson.mode === 'correction' ? 'corrected' : 'new'} offline lesson for ${target.session.title} is ready. Open ${process.env.SITE_URL || 'https://at-taqwafoundation.org'}/class_materials/${target.session._id} to access it while your subscription is active.`;
    const result = await sendHubtelReminderSMS(target.user.phoneNumber, text);
    outcome = { smsStatus: 'accepted', smsMessageId: result.messageId, smsError: '' };
  } catch (error) {
    const retry = error.retryable && claimed.smsAttempts < 5;
    outcome = {
      smsStatus: error.ambiguous ? 'unknown' : retry ? 'pending' : 'failed',
      smsError: error.code || 'SMS_SEND_FAILED',
      smsNextAttemptAt: new Date(Date.now() + Math.min(15, 2 ** claimed.smsAttempts) * MINUTE),
    };
    console.error(`Offline lesson SMS ${outcome.smsStatus} (${job._id}): ${outcome.smsError}`);
  }
  await Notification.updateOne({ _id: job._id, smsStatus: 'sending', smsClaimedAt: claimed.smsClaimedAt }, { $set: outcome });
}

async function processOfflineLessonNotifications() {
  await queueNotifications();
  const now = new Date();
  await Notification.updateMany({ smsStatus: 'sending', smsClaimedAt: { $lte: new Date(now - LEASE) } }, {
    $set: { smsStatus: 'unknown', smsError: 'INTERRUPTED_SEND_CHECK_HUBTEL' },
  });
  for await (const job of Notification.find({
    $or: [{ inboxStatus: 'pending' }, { smsStatus: 'pending', smsNextAttemptAt: { $lte: now } }],
  }).lean().cursor()) {
    if (job.inboxStatus === 'pending') {
      try { await deliverInbox(job); } catch (error) { console.error(`Offline lesson inbox delivery failed (${job._id}).`); }
    }
    if (job.smsStatus === 'pending') {
      try { await deliverSMS(job); } catch (error) { console.error(`Offline lesson SMS delivery failed (${job._id}).`); }
    }
  }
}

function startOfflineLessonNotificationWorker() {
  if (worker) return worker;
  let timer;
  let stopped = false;
  let currentRun;
  const run = () => {
    currentRun = processOfflineLessonNotifications().catch(() => console.error('Offline lesson notification run failed.'))
      .finally(() => { if (!stopped) timer = setTimeout(run, MINUTE); });
  };
  worker = { async stop() { stopped = true; clearTimeout(timer); await currentRun; worker = null; } };
  run();
  return worker;
}

module.exports = { processOfflineLessonNotifications, startOfflineLessonNotificationWorker };
