const crypto = require('crypto');
const mongoose = require('mongoose');
const asyncHandler = require('express-async-handler');
const ClassSession = require('../models/class_session');
const Admin = require('../models/admin');
const Registration = require('../models/class_registration');
const OfflineLesson = require('../models/offline_lesson');
const OfflineLessonArchive = require('../models/offline_lesson_archive');
const Progress = require('../models/offline_material_progress');
const media = require('../services/offlineMedia');
const { getNormalizedSchedule } = require('../utils/sessionSchedule');
const { getOccurrenceChoices, occurrenceKind, releasedQuery, isReleased } = require('../utils/offlineLessonSchedule');
const { dashboardLocals } = require('../utils/dashboardSections');

const idOk = value => mongoose.isValidObjectId(value);
const fail = (res, status, error) => res.status(status).json({ error });
const formatStart = value => new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Accra', dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(value));

async function instructorSession(req, res, writable = false) {
  if (!idOk(req.params.sessionId)) { fail(res, 400, 'Invalid session.'); return null; }
  const session = await ClassSession.findById(req.params.sessionId).lean();
  if (!session) { fail(res, 404, 'Session not found.'); return null; }
  if (writable && session.archivedAt) {
    fail(res, 409, 'This session is archived. Its lessons are read-only.'); return null;
  }
  const assigned = session.instructorIds || [];
  if (assigned.length && !assigned.some(id => String(id) === String(req.session.admin.id))) {
    fail(res, 403, 'Only an assigned instructor can manage this session.'); return null;
  }
  return session;
}

async function subscriber(req, res, page = false) {
  const deny = (status, error) => {
    if (page) res.status(status).render('offline_access_denied', {
      title: 'Class Materials Unavailable', reason: error, seo: { robots: 'noindex,nofollow' },
    });
    else fail(res, status, error);
  };
  if (!idOk(req.params.sessionId)) { deny(400, 'Invalid session.'); return null; }
  const registration = await Registration.findOne({
    userId: req.session.user.id, classSessionId: req.params.sessionId,
    approved: true, accessExpiresAt: { $gt: new Date() },
  }).sort({ accessExpiresAt: -1 }).lean();
  if (!registration) { deny(403, 'An approved, active subscription is required to open these materials.'); return null; }
  return registration;
}

exports.instructorPage = asyncHandler(async (req, res) => {
  const session = await instructorSession(req, res);
  if (!session) return;
  const lessons = await OfflineLesson.find({ classSessionId: session._id }).sort({ startsAt: -1 }).lean();
  const archives = await OfflineLessonArchive.find({ classSessionId: session._id }).sort({ archivedAt: -1 })
    .populate({ path: 'archivedBy', model: Admin, select: 'firstName surname username' }).lean();
  const now = new Date();
  const durationMinutes = getNormalizedSchedule(session).durationMinutes;
  const choices = session.archivedAt ? { upcoming: [], past: [] } : getOccurrenceChoices(session, now);
  const usedDates = new Set(lessons.map(lesson => +new Date(lesson.startsAt)));
  res.render('admin_offline_lessons', {
    ...dashboardLocals('sessions'), title: 'Offline Lessons', session,
    durationMinutes,
    openDraftId: idOk(req.query?.draft) ? String(req.query.draft) : null,
    lessons: lessons.map(lesson => ({ ...lesson, startsAtLabel: formatStart(lesson.startsAt),
      availabilityLabel: lesson.status === 'draft' ? lesson.replacesLessonId ? 'Correction draft' : 'Draft' : lesson.availableAt && lesson.availableAt > now
        ? `Scheduled for ${formatStart(lesson.availableAt)}` : 'Available now',
      canCancel: lesson.status === 'published' && lesson.availableAt && lesson.availableAt > now,
      canArchive: isReleased(lesson, now) && new Date(lesson.startsAt).getTime() + durationMinutes * 60000 <= now.getTime() })),
    archives: archives.map(archive => ({ ...archive, startsAtLabel: formatStart(archive.startsAt),
      archivedAtLabel: formatStart(archive.archivedAt),
      archivedByName: archive.archivedBy?.firstName
        ? `${archive.archivedBy.firstName} ${archive.archivedBy.surname || ''}`.trim()
        : archive.archivedBy?.username || 'Unknown admin' })),
    upcoming: choices.upcoming.filter(date => !usedDates.has(+date)).map(date => ({ value: date.toISOString(), label: formatStart(date) })),
    past: choices.past.filter(date => !usedDates.has(+date)).map(date => ({ value: date.toISOString(), label: formatStart(date) })),
    seo: { robots: 'noindex,nofollow' },
  });
});

exports.createDraft = asyncHandler(async (req, res) => {
  const session = await instructorSession(req, res, true);
  if (!session) return;
  const startsAt = new Date(req.body.startsAt);
  const kind = Number.isFinite(startsAt.getTime()) ? occurrenceKind(session, startsAt) : null;
  if (!kind) return fail(res, 400, 'Choose an upcoming or completed class date from the list. An ongoing class cannot be replaced yet.');
  if (kind === 'replacement' && req.body.confirmMissed !== true) {
    return fail(res, 400, 'Confirm that no live lesson was delivered for this completed class date.');
  }
  try {
    const lesson = await OfflineLesson.create({ classSessionId: session._id, startsAt, createdBy: req.session.admin.id });
    res.status(201).json({ lessonId: lesson._id });
  } catch (error) {
    if (error.code === 11000) return fail(res, 409, 'A lesson already exists for this date. Refresh the page to manage it.');
    throw error;
  }
});

async function editableLesson(req, res) {
  const session = await instructorSession(req, res, true);
  if (!session) return null;
  if (!idOk(req.params.lessonId)) { fail(res, 400, 'Invalid lesson.'); return null; }
  const lesson = await OfflineLesson.findOne({ _id: req.params.lessonId, classSessionId: session._id });
  if (!lesson) { fail(res, 404, 'Lesson not found.'); return null; }
  if (lesson.status !== 'draft') { fail(res, 409, 'Published lessons cannot be changed.'); return null; }
  return lesson;
}

exports.deleteDraft = asyncHandler(async (req, res) => {
  const lesson = await editableLesson(req, res);
  if (!lesson) return;
  if (lesson.replacesLessonId) return fail(res, 409, 'This correction draft preserves an archived lesson. Publish the correction instead of deleting the draft.');
  if (lesson.materials.length) return fail(res, 409, 'Remove all materials before deleting this draft.');
  const result = await OfflineLesson.deleteOne({ _id: lesson._id, status: 'draft', 'materials.0': { $exists: false } });
  if (!result.deletedCount) return fail(res, 409, 'Lesson changed. Refresh and try again.');
  res.json({ removed: true });
});

exports.beginUpload = asyncHandler(async (req, res) => {
  const lesson = await editableLesson(req, res);
  if (!lesson) return;
  const kind = String(req.body.kind || '');
  const mimeType = String(req.body.mimeType || '').split(';')[0].toLowerCase();
  const sizeBytes = media.validateFile(kind, mimeType, req.body.sizeBytes);
  const maxDurationMinutes = Number(req.body.maxDurationMinutes);
  if (kind === 'video' && (!Number.isInteger(maxDurationMinutes) || maxDurationMinutes < 1 || maxDurationMinutes > 240)) {
    return fail(res, 400, 'Enter a video duration limit from 1 to 240 minutes.');
  }
  const title = String(req.body.title || '').trim();
  if (!title || title.length > 120) return fail(res, 400, 'Add a material title of up to 120 characters.');
  if (lesson.materials.length >= 20) return fail(res, 400, 'A lesson can contain at most 20 materials.');
  const materialId = new mongoose.Types.ObjectId();
  const storageId = kind === 'video' ? null : `${lesson.classSessionId}/${lesson._id}/${materialId}/${crypto.randomUUID()}`;
  const upload = kind === 'video'
    ? await media.createVideoUpload({ fileName: title, mimeType, sizeBytes, maxDurationSeconds: maxDurationMinutes * 60 })
    : { uploadUrl: await media.createFileUpload(storageId, mimeType) };
  const material = {
    _id: materialId, title, kind, mimeType, sizeBytes,
    storageId: kind === 'video' ? upload.uid : storageId,
    status: 'uploading',
  };
  const result = await OfflineLesson.updateOne({ _id: lesson._id, status: 'draft', 'materials.19': { $exists: false } }, { $push: { materials: material } });
  if (!result.modifiedCount) return fail(res, 409, 'Lesson changed. Refresh and try again.');
  res.set('Cache-Control', 'no-store');
  res.status(201).json({ materialId, uploadUrl: upload.uploadUrl, kind });
});

exports.finishUpload = asyncHandler(async (req, res) => {
  const lesson = await editableLesson(req, res);
  if (!lesson) return;
  const material = lesson.materials.id(req.params.materialId);
  if (!material) return fail(res, 404, 'Material not found.');
  if (material.kind === 'video') {
    const video = await media.getVideo(material.storageId);
    if (!video || video.requireSignedURLs !== true) return fail(res, 409, 'Video privacy is not enabled. Contact an administrator.');
    material.status = video.status?.state === 'error' ? 'failed' : video.readyToStream ? 'ready' : 'processing';
    material.durationSeconds = video.duration || null;
  } else {
    const object = await media.getFileMetadata(material.storageId).catch(error => {
      if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) return null;
      throw error;
    });
    if (!object || Number(object.ContentLength) !== material.sizeBytes || object.ContentType !== material.mimeType) {
      return fail(res, 409, 'Upload is missing or its file details do not match.');
    }
    material.status = 'ready';
  }
  const changed = await OfflineLesson.updateOne({ _id: lesson._id, status: 'draft', materials: {
    $elemMatch: { _id: material._id, status: { $in: ['uploading', 'processing', 'failed'] } },
  } }, {
    $set: { 'materials.$.status': material.status, 'materials.$.durationSeconds': material.durationSeconds },
  });
  if (!changed.matchedCount) return fail(res, 409, 'Material changed. Refresh and try again.');
  res.json({ status: material.status });
});

exports.removeMaterial = asyncHandler(async (req, res) => {
  const lesson = await editableLesson(req, res);
  if (!lesson) return;
  const material = lesson.materials.id(req.params.materialId);
  if (!material) return fail(res, 404, 'Material not found.');
  const claimed = await OfflineLesson.updateOne({ _id: lesson._id, status: 'draft', 'materials._id': material._id }, {
    $set: { 'materials.$.status': 'deleting' },
  });
  if (!claimed.matchedCount) return fail(res, 409, 'Lesson changed. Refresh and try again.');
  try {
    if (material.kind === 'video') await media.deleteVideo(material.storageId);
    else await media.deleteFile(material.storageId);
  } catch (error) {
    if (error.response?.status !== 404 && error.$metadata?.httpStatusCode !== 404) {
      await OfflineLesson.updateOne({ _id: lesson._id, status: 'draft', 'materials._id': material._id }, {
        $set: { 'materials.$.status': 'failed' },
      });
      return fail(res, 502, 'Storage deletion failed. Retry removing this material.');
    }
  }
  await OfflineLesson.updateOne({ _id: lesson._id, status: 'draft' }, { $pull: { materials: { _id: material._id } } });
  res.json({ removed: true });
});

exports.publish = asyncHandler(async (req, res) => {
  const lesson = await editableLesson(req, res);
  if (!lesson) return;
  const session = await ClassSession.findById(lesson.classSessionId).lean();
  if (!session) return fail(res, 404, 'Session not found.');
  const now = new Date();
  let kind;
  if (lesson.replacesLessonId) {
    const original = await OfflineLessonArchive.findOne({ _id: lesson.replacesLessonId,
      classSessionId: lesson.classSessionId, startsAt: lesson.startsAt }).lean();
    if (!original) return fail(res, 409, 'The archived lesson for this correction is missing. Contact an administrator.');
    kind = 'correction';
  } else {
    kind = occurrenceKind(session, lesson.startsAt, now);
  }
  if (!kind) {
    const endsAt = new Date(lesson.startsAt).getTime() + getNormalizedSchedule(session).durationMinutes * 60000;
    if (new Date(lesson.startsAt) <= now && now.getTime() < endsAt) {
      return fail(res, 409, 'This class is still in progress. Wait until it ends, then confirm it was missed and publish the replacement.');
    }
    return fail(res, 409, 'This occurrence is outside the supported range or its schedule changed. Remove the materials and create a new draft.');
  }
  if (kind === 'replacement' && req.body.confirmMissed !== true) {
    return fail(res, 400, 'Confirm that this completed class was missed before publishing a replacement.');
  }
  if (!lesson.materials.length) return fail(res, 400, 'Upload at least one material before publishing.');
  for (const material of lesson.materials) {
    if (material.kind === 'video' && material.status !== 'ready') {
      const video = await media.getVideo(material.storageId);
      if (video?.status?.state === 'error') {
        return fail(res, 409, 'A video failed processing. Remove it and upload again with a suitable duration limit.');
      }
      if (!video || video.requireSignedURLs !== true || !video.readyToStream) {
        return fail(res, 409, 'A video is still processing or is not private. Try again later.');
      }
      material.status = 'ready';
      await OfflineLesson.updateOne({ _id: lesson._id, status: 'draft', materials: {
        $elemMatch: { _id: material._id, status: { $in: ['uploading', 'processing', 'failed'] } },
      } }, { $set: { 'materials.$.status': 'ready' } });
    }
    if (material.status !== 'ready') return fail(res, 409, 'Finish every upload before publishing.');
  }
  const updated = await OfflineLesson.updateOne({ _id: lesson._id, status: 'draft',
    'materials.0': { $exists: true }, materials: { $not: { $elemMatch: { status: { $ne: 'ready' } } } },
  }, {
    $set: { status: 'published', mode: kind, availableAt: kind === 'scheduled' ? lesson.startsAt : now,
      publishedAt: now, notificationQueueStartedAt: null, notificationsQueuedAt: null },
  });
  if (!updated.modifiedCount) return fail(res, 409, 'Lesson changed or a material is not ready. Refresh and try again.');
  res.json({ published: true, availableAt: kind === 'scheduled' ? lesson.startsAt : now });
});

exports.archiveAndReplace = asyncHandler(async (req, res) => {
  const classSession = await instructorSession(req, res, true);
  if (!classSession) return;
  if (!idOk(req.params.lessonId)) return fail(res, 400, 'Invalid lesson.');
  const now = new Date();
  const duration = getNormalizedSchedule(classSession).durationMinutes * 60000;
  const archiveId = new mongoose.Types.ObjectId();
  let replacementRevision;
  try {
    await OfflineLesson.db.transaction(async session => {
      const original = await OfflineLesson.findOne({ _id: req.params.lessonId,
        classSessionId: classSession._id, ...releasedQuery(now) }).session(session).lean();
      if (!original || new Date(original.startsAt).getTime() + duration > now.getTime()) {
        throw Object.assign(new Error('Only a released lesson whose class has ended can be archived.'), { status: 409 });
      }
      replacementRevision = (original.revision || 1) + 1;
      await OfflineLessonArchive.create([{ _id: archiveId, sourceLessonId: original._id,
        revision: original.revision || 1, classSessionId: original.classSessionId,
        startsAt: original.startsAt, archivedAt: now, archivedBy: req.session.admin.id,
        replacedByLessonId: original._id, replacedByRevision: replacementRevision, original }], { session });
      const updated = await OfflineLesson.updateOne({ _id: original._id, classSessionId: classSession._id,
        ...releasedQuery(now) }, { $set: { status: 'draft', revision: replacementRevision,
        replacesLessonId: archiveId, materials: [], mode: null, availableAt: null, publishedAt: null,
        notificationQueueStartedAt: null, notificationsQueuedAt: null, createdBy: req.session.admin.id } }).session(session);
      if (!updated.modifiedCount) throw Object.assign(new Error('The lesson changed. Refresh and try again.'), { status: 409 });
    }, { readPreference: 'primary', readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } });
  } catch (error) {
    if (error.status) return fail(res, error.status, error.message);
    if (error.code === 11000 || error.code === 112) return fail(res, 409, 'The lesson changed. Refresh and try again.');
    if (error.code === 20 || error.code === 303) {
      return fail(res, 503, 'Archiving requires MongoDB transactions. Contact the site administrator.');
    }
    throw error;
  }
  res.json({ archived: true, replacementId: req.params.lessonId, revision: replacementRevision });
});

exports.cancelScheduled = asyncHandler(async (req, res) => {
  const session = await instructorSession(req, res, true);
  if (!session) return;
  if (!idOk(req.params.lessonId)) return fail(res, 400, 'Invalid lesson.');
  const now = new Date();
  const result = await OfflineLesson.updateOne({ _id: req.params.lessonId, classSessionId: session._id,
    status: 'published', availableAt: { $gt: now }, notificationQueueStartedAt: null,
    notificationsQueuedAt: null }, {
    $set: { status: 'draft', mode: null, availableAt: null, publishedAt: null },
  });
  if (!result.modifiedCount) return fail(res, 409, 'This lesson is already available or notifications have started. Refresh and try again.');
  res.json({ cancelled: true });
});

exports.studentPage = asyncHandler(async (req, res) => {
  const access = await subscriber(req, res, true);
  if (!access) return;
  const session = await ClassSession.findById(req.params.sessionId).select('title').lean();
  if (!session) return fail(res, 404, 'Session not found.');
  const lessons = await OfflineLesson.find({ classSessionId: session._id, ...releasedQuery() })
    .sort({ availableAt: -1, startsAt: -1 }).lean();
  const nextRelease = await OfflineLesson.findOne({ classSessionId: session._id,
    status: 'published', availableAt: { $gt: new Date() } }).sort({ availableAt: 1 }).select('availableAt').lean();
  const pendingCorrection = await OfflineLesson.exists({ classSessionId: session._id,
    status: 'draft', replacesLessonId: { $ne: null } });
  const ids = lessons.flatMap(lesson => lesson.materials.map(material => material._id));
  const progress = await Progress.find({ userId: req.session.user.id, materialId: { $in: ids } }).lean();
  const byId = new Map(progress.map(item => [String(item.materialId), item]));
  res.set('Cache-Control', 'no-store');
  res.render('offline_lessons', {
    title: `${session.title} Materials`, session, pendingCorrection: Boolean(pendingCorrection), nextReleaseAt: nextRelease?.availableAt || null,
    nextReleaseLabel: nextRelease?.availableAt ? formatStart(nextRelease.availableAt) : null,
    lessons: lessons.map(lesson => ({ ...lesson, startsAtLabel: formatStart(lesson.startsAt), materials: lesson.materials.map(material => ({
      ...material, progress: byId.get(String(material._id)) || null,
    })) })),
    seo: { robots: 'noindex,nofollow' },
  });
});

exports.accessMaterial = asyncHandler(async (req, res) => {
  const access = await subscriber(req, res);
  if (!access) return;
  if (!idOk(req.params.lessonId) || !idOk(req.params.materialId)) return fail(res, 400, 'Invalid material.');
  const lesson = await OfflineLesson.findOne({ _id: req.params.lessonId, classSessionId: req.params.sessionId, ...releasedQuery() }).lean();
  const material = lesson?.materials.find(item => String(item._id) === req.params.materialId);
  if (!material || material.status !== 'ready') return fail(res, 404, 'Material not available.');
  let url;
  if (material.kind === 'video') {
    const customerCode = process.env.CLOUDFLARE_STREAM_CUSTOMER_CODE;
    if (!customerCode || !/^[a-zA-Z0-9-]+$/.test(customerCode)) return fail(res, 503, 'Video playback is not configured.');
    const token = await media.getVideoToken(material.storageId, access.accessExpiresAt);
    url = `https://customer-${customerCode}.cloudflarestream.com/${token}/iframe`;
  } else {
    url = await media.getFileUrl(material.storageId, access.accessExpiresAt);
  }
  await Progress.updateOne({ userId: req.session.user.id, materialId: material._id }, {
    $set: { lastOpenedAt: new Date() }, $setOnInsert: { startedAt: new Date() },
  }, { upsert: true });
  res.set('Cache-Control', 'no-store');
  res.json({ url, kind: material.kind });
});

exports.saveProgress = asyncHandler(async (req, res) => {
  const access = await subscriber(req, res);
  if (!access) return;
  if (!idOk(req.params.lessonId) || !idOk(req.params.materialId)) return fail(res, 400, 'Invalid material.');
  const lesson = await OfflineLesson.findOne({ _id: req.params.lessonId, classSessionId: req.params.sessionId, ...releasedQuery() }).lean();
  const material = lesson?.materials.find(item => String(item._id) === req.params.materialId);
  if (!material) return fail(res, 404, 'Material not found.');
  const position = Number(req.body.positionSeconds);
  if (!Number.isFinite(position) || position < 0 || position > 24 * 60 * 60) return fail(res, 400, 'Invalid progress.');
  const fields = { lastOpenedAt: new Date(), positionSeconds: Math.floor(position) };
  if (req.body.completed === true) fields.completedAt = new Date();
  await Progress.updateOne({ userId: req.session.user.id, materialId: material._id }, {
    $set: fields, $setOnInsert: { startedAt: new Date() },
  }, { upsert: true });
  res.json({ saved: true });
});
