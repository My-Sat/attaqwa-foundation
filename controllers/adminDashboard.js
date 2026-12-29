const asyncHandler = require('express-async-handler');
const Admin = require('../models/admin');
const Video = require('../models/addVideo');
const VideoCategory = require('../models/videoCategory');
const Question = require('../models/question');
const Article = require('../models/article');
const ClassSession = require('../models/class_session');
const Registration = require('../models/class_registration');
const LiveClassState = require('../models/live_class_state');
const { randomUUID } = require('node:crypto');
const {
  RealtimeKitError,
  getLiveClassProvider,
  createMeeting,
  deactivateMeeting,
} = require('../services/realtimeKit');
const LiveStreamSchedule = require('../models/live_stream_schedule');
const Message = require('../models/messages');
const sanitizeHtml = require('sanitize-html');
const { saveClassSession, archiveClassSession, ScheduleSaveError } = require('../services/classSessionSchedule');
const { listOptions, pageInfo, readPage } = require('../utils/adminPagination');
const {
  normalizeWeekDays,
  normalizeStartDate,
  normalizeStartTime,
  normalizeDurationMinutes,
  normalizeFrequency,
  getNormalizedSchedule,
  getScheduleSummary,
} = require('../utils/sessionSchedule');

function getEmbedUrl(youtubeUrl) {
  if (!youtubeUrl) {
    return null;
  }

  const value = youtubeUrl.trim();

  const embedMatch = value.match(/youtube\.com\/embed\/([^?&/]+)/);
  if (embedMatch) {
    return `https://www.youtube.com/embed/${embedMatch[1]}`;
  }

  const watchMatch = value.match(/[?&]v=([^&]+)/);
  if (watchMatch) {
    return `https://www.youtube.com/embed/${watchMatch[1]}`;
  }

  const shortMatch = value.match(/youtu\.be\/([^?&/]+)/);
  if (shortMatch) {
    return `https://www.youtube.com/embed/${shortMatch[1]}`;
  }

  return null;
}

function sanitizeArticleBody(content) {
  return sanitizeHtml(content, {
    allowedTags: sanitizeHtml.defaults.allowedTags.concat(['h1', 'h2', 'h3', 'p', 'strong', 'em', 'ul', 'li']),
    allowedAttributes: false,
  });
}

function buildLiveRoomName(session) {
  const base = String(session.title || 'live-class')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const suffix = String(session._id).slice(-8);
  return `attaqwa-${base || 'live'}-${suffix}`;
}

async function getOrCreateLiveState() {
  let liveState = await LiveClassState.findOne({});
  if (!liveState) {
    liveState = await LiveClassState.create({
      isLive: false,
    });
  }
  return liveState;
}

async function getOrCreateLiveStreamSchedule() {
  let schedule = await LiveStreamSchedule.findOne({});
  if (!schedule) {
    schedule = await LiveStreamSchedule.create({
      startsAt: null,
      note: '',
      updatedByName: '',
    });
  }
  return schedule;
}

function getSessionPrice(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return Math.round(parsed * 100) / 100;
}

function parseClassSessionPayload(body) {
  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const registrationAlertAdminId = (body.registrationAlertAdminId || '').toString().trim();
  const rawInstructors = Array.isArray(body.instructorIds) ? body.instructorIds : [body.instructorIds];
  if (!rawInstructors.length || rawInstructors.some(id => typeof id !== 'string' || !/^[a-f\d]{24}$/i.test(id))) {
    return { error: 'Select at least one valid instructor for class reminders.' };
  }
  const instructorIds = [...new Set(rawInstructors.map(id => id.toLowerCase()))];
  const rawStartDate = (body.scheduleStartDate || '').toString().trim();
  const rawStartTime = (body.scheduleStartTime || '').toString().trim();
  const price = getSessionPrice(body.price);
  const rawAccessDurationDays = Number(body.accessDurationDays);
  const submittedDayTimes = body.dayTimes;
  const durationMinutes = normalizeDurationMinutes(body.durationMinutes);
  const frequency = normalizeFrequency(body.frequency);
  const startDate = normalizeStartDate(rawStartDate);
  const rawWeekDays = body.weekDays;
  const weekDays = frequency === 'daily'
    ? []
    : normalizeWeekDays(Array.isArray(rawWeekDays) ? rawWeekDays : [rawWeekDays]);

  if (!title) {
    return { error: 'Session title is required.' };
  }

  if (!registrationAlertAdminId) {
    return { error: 'Select an admin to receive registration approval alerts.' };
  }

  if (!/^[a-f\d]{24}$/i.test(registrationAlertAdminId)) {
    return { error: 'Selected alert admin is invalid.' };
  }

  if (price === null) {
    return { error: 'Session price must be a valid number (0 or higher).' };
  }

  if (!Number.isInteger(rawAccessDurationDays) || rawAccessDurationDays < 1 || rawAccessDurationDays > 3650) {
    return { error: 'Access duration must be between 1 and 3650 days.' };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawStartDate) || !startDate) {
    return { error: 'Enter a valid session start date.' };
  }

  const rawDuration = Number(body.durationMinutes);
  if (!Number.isInteger(rawDuration) || rawDuration < 15 || rawDuration > 720) {
    return { error: 'Duration must be a whole number between 15 and 720 minutes.' };
  }

  if (!['daily', 'weekly'].includes(body.frequency)) {
    return { error: 'Select daily or weekly frequency.' };
  }

  const submittedDays = Array.isArray(rawWeekDays) ? rawWeekDays : [rawWeekDays];
  if (frequency === 'weekly' && submittedDays.some(day => !/^[0-6]$/.test(String(day)))) {
    return { error: 'Select valid weekdays for weekly sessions.' };
  }

  if (frequency === 'weekly' && !weekDays.length) {
    return { error: 'Select at least one weekday for weekly sessions.' };
  }

  const validTime = value => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  if ((frequency === 'daily' || submittedDayTimes === undefined) && !validTime(rawStartTime)) {
    return { error: 'Enter a valid session start time (00:00 to 23:59).' };
  }
  let dayTimes = [];
  if (frequency === 'weekly') {
    if (submittedDayTimes === undefined) {
      dayTimes = weekDays.map(day => ({ day, time: rawStartTime }));
    } else {
      if (!Array.isArray(submittedDayTimes) || submittedDayTimes.length !== weekDays.length) {
        return { error: 'Set a time for every selected weekday.' };
      }
      const seen = new Set();
      for (const item of submittedDayTimes) {
        const day = item && /^[0-6]$/.test(String(item.day)) ? Number(item.day) : NaN;
        const time = item && typeof item.time === 'string' ? item.time.trim() : '';
        if (!Number.isInteger(day) || !weekDays.includes(day) || seen.has(day) || !validTime(time)) {
          return { error: 'Each selected weekday needs one valid time (00:00 to 23:59).' };
        }
        seen.add(day);
        dayTimes.push({ day, time });
      }
      dayTimes.sort((a, b) => a.day - b.day);
    }
  }
  if (frequency === 'daily' && Array.isArray(submittedDayTimes) && submittedDayTimes.length) {
    return { error: 'Daily sessions use one start time, not weekday times.' };
  }
  const startTime = frequency === 'daily' ? normalizeStartTime(rawStartTime) : dayTimes[0].time;

  return {
    title,
    registrationAlertAdminId,
    instructorIds,
    price,
    accessDurationDays: Math.round(rawAccessDurationDays),
    schedule: {
      startDate,
      startTime,
      durationMinutes,
      frequency,
      weekDays,
      dayTimes: submittedDayTimes === undefined ? [] : dayTimes,
    },
  };
}

function buildClassSessionResponse(session, registrationCount, activeSessionId) {
  const schedule = getNormalizedSchedule(session);
  return {
    _id: session._id,
    title: session.title,
    archivedAt: session.archivedAt || null,
    price: Number.isFinite(Number(session.price)) ? Number(session.price) : 0,
    accessDurationDays: Number.isFinite(Number(session.accessDurationDays)) ? Number(session.accessDurationDays) : 30,
    registrationAlertAdmin: session.registrationAlertAdminId
      ? {
        _id: session.registrationAlertAdminId._id,
        username: session.registrationAlertAdminId.username,
      }
      : null,
    registrationCount,
    instructors: (session.instructorIds || []).map(admin => ({
      _id: admin._id || admin,
      username: admin.username || '',
    })),
    schedule: {
      startDate: schedule.startDate,
      startTime: schedule.startTime,
      durationMinutes: schedule.durationMinutes,
      frequency: schedule.frequency,
      weekDays: schedule.weekDays,
      dayTimes: schedule.dayTimes,
    },
    scheduleSummary: getScheduleSummary(session),
    isLiveActive: activeSessionId && String(session._id) === activeSessionId,
  };
}

exports.getVideoCategories = asyncHandler(async (req, res) => {
  const options = listOptions(req.query);
  const filter = options.regex ? { title: options.regex } : {};
  const pagination = options.enabled ? pageInfo(await VideoCategory.countDocuments(filter), options) : undefined;
  const categories = await VideoCategory.aggregate([
    { $match: filter },
    { $sort: { title: 1, _id: 1 } },
    ...(pagination ? [{ $skip: (pagination.page - 1) * pagination.limit }, { $limit: pagination.limit }] : []),
    {
      $lookup: {
        from: 'videos',
        localField: '_id',
        foreignField: 'category',
        as: 'videos',
      },
    },
    {
      $project: {
        title: 1,
        videoCount: { $size: '$videos' },
      },
    },
    { $sort: { title: 1, _id: 1 } },
  ]);

  res.json({ categories, pagination });
});

exports.createVideoCategory = asyncHandler(async (req, res) => {
  const title = (req.body.title || '').trim();

  if (!title) {
    return res.status(400).json({ error: 'Category title is required.' });
  }

  const existingCategory = await VideoCategory.findOne({ title });
  if (existingCategory) {
    return res.status(409).json({ error: 'Category already exists.' });
  }

  const category = await VideoCategory.create({ title });
  return res.status(201).json({
    category: {
      _id: category._id,
      title: category.title,
      videoCount: 0,
    },
  });
});

exports.updateVideoCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const title = (req.body.title || '').trim();

  if (!title) {
    return res.status(400).json({ error: 'Category title is required.' });
  }

  const existingCategory = await VideoCategory.findOne({ title, _id: { $ne: id } });
  if (existingCategory) {
    return res.status(409).json({ error: 'Category already exists.' });
  }

  const updatedCategory = await VideoCategory.findByIdAndUpdate(
    id,
    { title },
    { new: true }
  );

  if (!updatedCategory) {
    return res.status(404).json({ error: 'Category not found.' });
  }

  const videoCount = await Video.countDocuments({ category: id });

  return res.json({
    category: {
      _id: updatedCategory._id,
      title: updatedCategory.title,
      videoCount,
    },
  });
});

exports.deleteVideoCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const category = await VideoCategory.findById(id);

  if (!category) {
    return res.status(404).json({ error: 'Category not found.' });
  }

  await Promise.all([
    Video.deleteMany({ category: id }),
    VideoCategory.findByIdAndDelete(id),
  ]);

  return res.json({ success: true });
});

exports.getVideos = asyncHandler(async (req, res) => {
  const filter = {};
  const options = listOptions(req.query);
  if (options.regex) filter.title = options.regex;
  const categoryId = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  if (req.query.category && typeof req.query.category !== 'string') {
    return res.status(400).json({ error: 'Invalid category.' });
  }

  if (categoryId) {
    if (!/^[a-f\d]{24}$/i.test(categoryId)) return res.status(400).json({ error: 'Invalid category.' });
    filter.category = categoryId;
  }

  const { rows: videos, pagination } = await readPage(Video, Video.find(filter)
    .populate('category', 'title')
    .sort({ createdAt: -1, _id: -1 }), filter, options);

  res.json({
    pagination,
    videos: videos.map((video) => ({
      _id: video._id,
      title: video.title,
      youtubeUrl: video.youtubeUrl,
      category: video.category
        ? { _id: video.category._id, title: video.category.title }
        : null,
    })),
  });
});

exports.createVideo = asyncHandler(async (req, res) => {
  const title = (req.body.title || '').trim();
  const category = (req.body.category || '').trim();
  const youtubeUrl = (req.body.youtubeUrl || '').trim();

  if (!title || !category || !youtubeUrl) {
    return res.status(400).json({ error: 'Title, category, and YouTube URL are required.' });
  }

  const existingCategory = await VideoCategory.findById(category);
  if (!existingCategory) {
    return res.status(404).json({ error: 'Selected category does not exist.' });
  }

  const embedUrl = getEmbedUrl(youtubeUrl);
  if (!embedUrl) {
    return res.status(400).json({ error: 'Invalid YouTube URL.' });
  }

  const video = await Video.create({
    title,
    category: existingCategory._id,
    youtubeUrl: embedUrl,
  });

  return res.status(201).json({
    video: {
      _id: video._id,
      title: video.title,
      youtubeUrl: video.youtubeUrl,
      category: { _id: existingCategory._id, title: existingCategory.title },
    },
  });
});

exports.deleteVideo = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const video = await Video.findByIdAndDelete(id);

  if (!video) {
    return res.status(404).json({ error: 'Video not found.' });
  }

  return res.json({ success: true });
});

exports.getAdmins = asyncHandler(async (req, res) => {
  const options = listOptions(req.query);
  const filter = options.regex ? { username: options.regex } : {};
  const { rows: admins, pagination } = await readPage(Admin, Admin.find(filter, 'username').sort({ username: 1, _id: 1 }), filter, options);

  res.json({
    pagination,
    admins: admins.map((admin) => ({
      _id: admin._id,
      username: admin.username,
    })),
  });
});

exports.deleteAdmin = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const admin = await Admin.findById(id);

  if (!admin) {
    return res.status(404).json({ error: 'Admin not found.' });
  }

  const currentAdminId = req.session?.admin?.id ? String(req.session.admin.id) : '';
  if (currentAdminId && currentAdminId === String(id)) {
    return res.status(400).json({ error: 'You cannot delete your own account while logged in.' });
  }

  const currentAdminUsername = req.session?.admin?.username || '';
  if (!currentAdminId && currentAdminUsername && currentAdminUsername === admin.username) {
    return res.status(400).json({ error: 'You cannot delete your own account while logged in.' });
  }

  await Admin.findByIdAndDelete(id);
  return res.json({ success: true });
});

exports.getQuestions = asyncHandler(async (req, res) => {
  const options = listOptions(req.query);
  const filter = options.regex ? { question: options.regex } : {};
  if (req.query.status === 'unanswered') filter.isAnswered = { $ne: true };
  if (req.query.status === 'answered') filter.isAnswered = true;
  const { rows: questions, pagination } = await readPage(Question, Question.find(filter)
    .populate('userId', 'username')
    .sort({ createdAt: -1, _id: -1 }), filter, options);

  res.json({
    pagination,
    questions: questions.map((question) => ({
      _id: question._id,
      question: question.question,
      answer: question.answer || '',
      isAnswered: question.isAnswered,
      username: question.userId ? question.userId.username : 'Unknown',
      answeredByName: question.answeredByName || '',
      answeredAt: question.answeredAt || null,
      updatedByName: question.updatedByName || '',
      updatedAt: question.updatedAt || null,
      createdAt: question.createdAt,
    })),
  });
});

exports.updateQuestionAnswer = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const answer = (req.body.answer || '').trim();
  const adminName = req.session?.admin?.username || 'Admin';

  if (!answer) {
    return res.status(400).json({ error: 'Answer is required.' });
  }

  const question = await Question.findById(id);
  if (!question) {
    return res.status(404).json({ error: 'Question not found.' });
  }

  const previousAnswer = question.answer || '';
  question.answer = answer;
  question.isAnswered = true;

  if (!question.answeredByName) {
    question.answeredByName = adminName;
    question.answeredAt = new Date();
  }

  if (previousAnswer && previousAnswer !== answer) {
    question.updatedByName = adminName;
    question.updatedAt = new Date();
  }

  await question.save();

  if (question.userId && previousAnswer !== answer) {
    await Message.create({
      userId: question.userId,
      question: question.question,
      answer,
    });
  }

  return res.json({
    question: {
      _id: question._id,
      question: question.question,
      answer: question.answer,
      isAnswered: question.isAnswered,
      answeredByName: question.answeredByName || '',
      answeredAt: question.answeredAt || null,
      updatedByName: question.updatedByName || '',
      updatedAt: question.updatedAt || null,
    },
  });
});

exports.deleteQuestion = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deletedQuestion = await Question.findByIdAndDelete(id);

  if (!deletedQuestion) {
    return res.status(404).json({ error: 'Question not found.' });
  }

  return res.json({ success: true });
});

exports.getArticles = asyncHandler(async (req, res) => {
  const options = listOptions(req.query);
  const filter = options.regex ? { title: options.regex } : {};
  if (req.query.status === 'draft') filter.status = 'draft';
  if (req.query.status === 'published') filter.status = { $ne: 'draft' };
  const { rows: articles, pagination } = await readPage(Article,
    Article.find(filter, 'title createdAt updatedAt status publishedAt').sort({ updatedAt: -1, _id: -1 }), filter, options);

  res.json({
    pagination,
    articles: articles.map((article) => ({
      _id: article._id,
      title: article.title,
      status: article.status || 'published',
      publishedAt: article.publishedAt || null,
      createdAt: article.createdAt,
      updatedAt: article.updatedAt,
    })),
  });
});

exports.getArticleById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const article = await Article.findById(id);

  if (!article) {
    return res.status(404).json({ error: 'Article not found.' });
  }

  return res.json({
    article: {
      _id: article._id,
      title: article.title,
      content: article.content,
      status: article.status || 'published',
      publishedAt: article.publishedAt || null,
    },
  });
});

exports.updateArticle = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const title = sanitizeHtml((req.body.title || '').trim(), { allowedTags: [], allowedAttributes: {} });
  const content = (req.body.content || '').trim();
  const requestedStatus = (req.body.status || '').trim().toLowerCase();
  const status = requestedStatus === 'published' ? 'published' : 'draft';
  const plainContent = sanitizeHtml(content, { allowedTags: [], allowedAttributes: {} }).trim();

  if (!title) {
    return res.status(400).json({ error: 'Title is required.' });
  }

  if (status === 'published' && !plainContent) {
    return res.status(400).json({ error: 'Content is required before publishing.' });
  }

  const existingArticle = await Article.findById(id);
  if (!existingArticle) {
    return res.status(404).json({ error: 'Article not found.' });
  }

  const sanitizedContent = sanitizeArticleBody(content);

  const updatePayload = {
    title,
    content: sanitizedContent,
    status,
  };

  if (status === 'published') {
    updatePayload.publishedAt = existingArticle.publishedAt || new Date();
  } else {
    updatePayload.publishedAt = null;
  }

  const updatedArticle = await Article.findByIdAndUpdate(
    id,
    updatePayload,
    { new: true }
  );

  if (!updatedArticle) {
    return res.status(404).json({ error: 'Article not found.' });
  }

  return res.json({
    article: {
      _id: updatedArticle._id,
      title: updatedArticle.title,
      content: updatedArticle.content,
      status: updatedArticle.status || 'published',
      publishedAt: updatedArticle.publishedAt || null,
    },
  });
});

exports.deleteArticle = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const deletedArticle = await Article.findByIdAndDelete(id);

  if (!deletedArticle) {
    return res.status(404).json({ error: 'Article not found.' });
  }

  return res.json({ success: true });
});

exports.getClassSessions = asyncHandler(async (req, res) => {
  const options = listOptions(req.query);
  const filter = { archivedAt: req.query.status === 'archived' ? { $ne: null } : null };
  if (options.regex) filter.title = options.regex;
  const liveState = await LiveClassState.findOne({}, 'isLive activeSessionId');
  const activeSessionId = liveState && liveState.isLive && liveState.activeSessionId
    ? String(liveState.activeSessionId)
    : '';
  const { rows: sessions, pagination } = await readPage(ClassSession, ClassSession.find(filter)
      .populate('registrationAlertAdminId', 'username')
      .populate('instructorIds', 'username')
      .sort({ title: 1, _id: 1 }), filter, options);
  const registrationCounts = await Registration.aggregate([
      { $match: { classSessionId: { $in: sessions.map(session => session._id) } } },
      {
        $group: {
          _id: '$classSessionId',
          registrationCount: { $sum: 1 },
        },
      },
    ]);

  const registrationCountMap = new Map(
    registrationCounts.map((item) => [String(item._id), item.registrationCount || 0])
  );

  res.json({
    pagination,
    classSessions: sessions.map((session) => buildClassSessionResponse(
      session,
      registrationCountMap.get(String(session._id)) || 0,
      activeSessionId
    )),
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
});

exports.getPendingRegistrationsCount = asyncHandler(async (req, res) => {
  const pendingCount = await Registration.countDocuments({ approved: false });
  return res.json({ pendingCount });
});

exports.createClassSession = asyncHandler(async (req, res) => {
  const parsed = parseClassSessionPayload(req.body || {});
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const alertAdminExists = await Admin.exists({ _id: parsed.registrationAlertAdminId });
  if (!alertAdminExists) {
    return res.status(400).json({ error: 'Selected alert admin does not exist.' });
  }
  if (await Admin.countDocuments({ _id: { $in: parsed.instructorIds } }) !== parsed.instructorIds.length) {
    return res.status(400).json({ error: 'One or more selected instructors no longer exist. Refresh and select again.' });
  }

  let classSession;
  try {
    classSession = await saveClassSession(parsed);
  } catch (error) {
    if (error instanceof ScheduleSaveError) return res.status(error.status).json(error.payload);
    throw error;
  }

  await classSession.populate('registrationAlertAdminId', 'username');
  await classSession.populate('instructorIds', 'username');

  return res.status(201).json({
    classSession: buildClassSessionResponse(classSession, 0, ''),
  });
});

exports.updateClassSession = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) {
    return res.status(400).json({ error: 'Invalid class session id.' });
  }
  const parsed = parseClassSessionPayload(req.body || {});
  if (parsed.error) {
    return res.status(400).json({ error: parsed.error });
  }

  const alertAdminExists = await Admin.exists({ _id: parsed.registrationAlertAdminId });
  if (!alertAdminExists) {
    return res.status(400).json({ error: 'Selected alert admin does not exist.' });
  }
  if (await Admin.countDocuments({ _id: { $in: parsed.instructorIds } }) !== parsed.instructorIds.length) {
    return res.status(400).json({ error: 'One or more selected instructors no longer exist. Refresh and select again.' });
  }

  let updatedSession;
  try {
    updatedSession = await saveClassSession(parsed, id);
  } catch (error) {
    if (error instanceof ScheduleSaveError) return res.status(error.status).json(error.payload);
    throw error;
  }

  const registrationCount = await Registration.countDocuments({ classSessionId: id });
  await updatedSession.populate('registrationAlertAdminId', 'username');
  await updatedSession.populate('instructorIds', 'username');

  return res.json({
    classSession: buildClassSessionResponse(updatedSession, registrationCount, ''),
  });
});

exports.getClassSessionUsers = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) {
    return res.status(400).json({ error: 'Invalid class session id.' });
  }
  const classSession = await ClassSession.findById(id);

  if (!classSession) {
    return res.status(404).json({ error: 'Class session not found.' });
  }

  const registrations = await Registration.find({
    classSessionId: id,
    approved: true,
    accessExpiresAt: { $gt: new Date() },
  })
    .populate('userId', 'username phoneNumber')
    .sort({ _id: -1 });

  return res.json({
    classSession: {
      _id: classSession._id,
      title: classSession.title,
    },
    users: registrations.filter((registration) => registration.userId).map((registration) => ({
      registrationId: registration._id,
      username: registration.userId.username,
      phoneNumber: registration.userId.phoneNumber || '',
      paymentMethod: registration.paymentMethod || 'Other',
      paymentReference: registration.paymentReference || '',
      approved: Boolean(registration.approved),
      approvedAt: registration.approvedAt || null,
      accessExpiresAt: registration.accessExpiresAt || null,
      createdAt: registration.createdAt || null,
    })),
  });
});

exports.deleteClassSession = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) return res.status(400).json({ error: 'Invalid class session id.' });
  const classSession = await ClassSession.findById(id);

  if (!classSession) {
    return res.status(404).json({ error: 'Class session not found.' });
  }
  if (classSession.archivedAt) {
    return res.status(409).json({ error: 'Archived sessions are retained for history and cannot be deleted.' });
  }

  const OfflineLesson = require('../models/offline_lesson');
  const OfflineLessonArchive = require('../models/offline_lesson_archive');
  if (await OfflineLesson.exists({ classSessionId: id }) || await OfflineLessonArchive.exists({ classSessionId: id })) {
    return res.status(409).json({ error: 'This session has offline lessons or lesson history. Archive it instead of deleting it.' });
  }
  if (await Registration.exists({ classSessionId: id })) {
    return res.status(409).json({ error: 'This session has registration history. Archive it instead of deleting it.' });
  }

  const liveState = await LiveClassState.findOne({});
  if (liveState && liveState.isLive && liveState.activeSessionId && String(liveState.activeSessionId) === String(id)) {
    return res.status(400).json({ error: 'Cannot delete an active live session. End class first.' });
  }

  await ClassSession.findByIdAndDelete(id);

  return res.json({ success: true });
});

exports.archiveClassSession = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!/^[a-f\d]{24}$/i.test(id)) return res.status(400).json({ error: 'Invalid class session id.' });
  let archived;
  try {
    archived = await archiveClassSession(id, req.session.admin.id);
  } catch (error) {
    if (error instanceof ScheduleSaveError) return res.status(error.status).json(error.payload);
    throw error;
  }
  return res.json({ success: true, archivedAt: archived.archivedAt });
});

exports.getLiveClassStatus = asyncHandler(async (req, res) => {
  const liveState = await LiveClassState.findOne({}).populate('activeSessionId', 'title');

  if (!liveState || !liveState.isLive || !liveState.activeSessionId) {
    return res.json({
      isLive: false,
      activeSession: null,
      startedAt: null,
      roomName: '',
      startedByName: '',
    });
  }

  return res.json({
    isLive: true,
    activeSession: {
      _id: liveState.activeSessionId._id,
      title: liveState.activeSessionId.title,
    },
    startedAt: liveState.startedAt || null,
    roomName: liveState.roomName || '',
    provider: liveState.provider || 'jitsi',
    startedByName: liveState.startedByName || '',
  });
});

exports.startLiveClass = asyncHandler(async (req, res) => {
  const sessionId = (req.body.sessionId || '').trim();
  if (!sessionId) {
    return res.status(400).json({ error: 'Session is required to start class.' });
  }

  const selectedSession = await ClassSession.findById(sessionId);
  if (!selectedSession) {
    return res.status(404).json({ error: 'Class session not found.' });
  }
  if (selectedSession.archivedAt) {
    return res.status(409).json({ error: 'This session is archived and cannot start a live class.' });
  }

  const adminName = req.session?.admin?.username || 'Admin';
  const liveState = await getOrCreateLiveState();

  if (liveState.isLive && liveState.activeSessionId) {
    if (String(liveState.activeSessionId) === String(selectedSession._id)) {
      return res.status(400).json({ error: 'This session is already live.' });
    }

    return res.status(400).json({ error: 'A live class is already running. End it before starting another session.' });
  }

  let provider;
  try {
    provider = getLiveClassProvider();
  } catch (error) {
    if (error instanceof RealtimeKitError) return res.status(error.status).json({ error: error.message });
    throw error;
  }

  const claimId = randomUUID();
  const claimed = await LiveClassState.findOneAndUpdate({
    _id: liveState._id,
    isLive: false,
    $or: [{ startingAt: null }, { startingAt: { $lt: new Date(Date.now() - 120000) } }],
  }, { $set: { startClaimId: claimId, startingAt: new Date() } }, { new: true });
  if (!claimed) {
    return res.status(409).json({ error: 'A live class is already starting. Please refresh and try again.' });
  }

  let meetingId = '';
  let updated;
  try {
    if (provider === 'realtimekit') meetingId = await createMeeting(selectedSession.title || 'Live Class');
    updated = await LiveClassState.findOneAndUpdate({
      _id: liveState._id, startClaimId: claimId, isLive: false,
    }, {
      $set: {
        isLive: true,
        activeSessionId: selectedSession._id,
        roomName: provider === 'jitsi' ? buildLiveRoomName(selectedSession) : '',
        provider,
        meetingId,
        startedAt: new Date(),
        endedAt: null,
        startedByName: adminName,
        startingAt: null,
        startClaimId: '',
      },
    }, { new: true });
    if (!updated) throw new Error('Live class start was interrupted. Please try again.');
  } catch (error) {
    if (meetingId) await deactivateMeeting(meetingId).catch(() => {});
    await LiveClassState.updateOne({ _id: liveState._id, startClaimId: claimId }, {
      $set: { startingAt: null, startClaimId: '' },
    });
    if (error instanceof RealtimeKitError) return res.status(error.status).json({ error: error.message });
    throw error;
  }

  return res.json({
    success: true,
    liveClass: {
      isLive: true,
      activeSession: {
        _id: selectedSession._id,
        title: selectedSession.title,
      },
      startedAt: updated.startedAt,
      roomName: updated.roomName,
      provider: updated.provider,
      startedByName: updated.startedByName,
    },
  });
});

exports.endLiveClass = asyncHandler(async (req, res) => {
  const liveState = await getOrCreateLiveState();

  if (!liveState.isLive) {
    return res.status(400).json({ error: 'No live class is currently active.' });
  }

  if (liveState.provider === 'realtimekit' && liveState.meetingId) {
    try {
      await deactivateMeeting(liveState.meetingId);
    } catch (error) {
      if (error instanceof RealtimeKitError) return res.status(error.status).json({ error: error.message });
      throw error;
    }
  }

  liveState.isLive = false;
  liveState.activeSessionId = null;
  liveState.roomName = '';
  liveState.meetingId = '';
  liveState.endedAt = new Date();
  await liveState.save();

  return res.json({ success: true });
});

exports.getLiveStreamSchedule = asyncHandler(async (req, res) => {
  const schedule = await getOrCreateLiveStreamSchedule();
  return res.json({
    schedule: {
      startsAt: schedule.startsAt || null,
      note: schedule.note || '',
      updatedByName: schedule.updatedByName || '',
      updatedAt: schedule.updatedAt || null,
      isSet: Boolean(schedule.startsAt),
    },
  });
});

exports.upsertLiveStreamSchedule = asyncHandler(async (req, res) => {
  const startsAtInput = (req.body.startsAt || '').trim();
  const noteInput = (req.body.note || '').trim();
  const updatedByName = req.session?.admin?.username || 'Admin';

  if (!startsAtInput) {
    return res.status(400).json({ error: 'Start date/time is required.' });
  }

  const parsedDate = new Date(startsAtInput);
  if (Number.isNaN(parsedDate.getTime())) {
    return res.status(400).json({ error: 'Invalid start date/time.' });
  }

  if (noteInput.length > 220) {
    return res.status(400).json({ error: 'Note must not exceed 220 characters.' });
  }

  const schedule = await getOrCreateLiveStreamSchedule();
  schedule.startsAt = parsedDate;
  schedule.note = noteInput;
  schedule.updatedByName = updatedByName;
  await schedule.save();

  return res.json({
    schedule: {
      startsAt: schedule.startsAt,
      note: schedule.note || '',
      updatedByName: schedule.updatedByName || '',
      updatedAt: schedule.updatedAt || null,
      isSet: true,
    },
  });
});

exports.clearLiveStreamSchedule = asyncHandler(async (req, res) => {
  const schedule = await getOrCreateLiveStreamSchedule();
  schedule.startsAt = null;
  schedule.note = '';
  schedule.updatedByName = req.session?.admin?.username || 'Admin';
  await schedule.save();

  return res.json({ success: true });
});
