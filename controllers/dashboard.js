const asyncHandler = require('express-async-handler');
const { dashboardLocals } = require('../utils/dashboardSections');
const Registration = require('../models/class_registration');
const Question = require('../models/question');
const ClassSession = require('../models/class_session');
const Article = require('../models/article');
const LiveClassState = require('../models/live_class_state');
const LiveStreamSchedule = require('../models/live_stream_schedule');
const { getNextSessionStart, getScheduleSummary } = require('../utils/sessionSchedule');

exports.getPage = (req, res, next) => {
  const locals = dashboardLocals(req.params.section || 'overview');
  if (!locals || locals.dashboardSection === 'registrations') return next();
  return res.render('admin_dashboard', {
    ...locals,
    dashboardPanel: locals.dashboardSection === 'videos' && req.query.tab === 'categories' ? 'categories' : locals.dashboardSection,
  });
};

exports.getBadges = asyncHandler(async (req, res) => {
  const [pendingRegistrations, unansweredQuestions] = await Promise.all([
    Registration.countDocuments({ approved: false }),
    Question.countDocuments({ isAnswered: { $ne: true } }),
  ]);
  res.json({ pendingRegistrations, unansweredQuestions });
});

exports.getOverview = asyncHandler(async (req, res) => {
  const [sessions, draftArticles, liveClass, liveVideo] = await Promise.all([
    ClassSession.find({ archivedAt: null }).select('title schedule instructorIds').populate('instructorIds', 'username').lean(),
    Article.countDocuments({ status: 'draft' }),
    LiveClassState.findOne({}).populate('activeSessionId', 'title').lean(),
    LiveStreamSchedule.findOne({}).select('startsAt note').lean(),
  ]);
  const now = new Date();
  const upcoming = sessions.map(session => ({
    id: session._id, title: session.title, startsAt: getNextSessionStart(session, now),
    schedule: getScheduleSummary(session),
    instructors: (session.instructorIds || []).map(admin => admin.username).join(', '),
  })).filter(session => session.startsAt).sort((a, b) => a.startsAt - b.startsAt).slice(0, 5);
  res.json({
    sessionCount: sessions.length, draftArticles, upcoming,
    liveClass: liveClass && liveClass.isLive && liveClass.activeSessionId ? { title: liveClass.activeSessionId.title } : null,
    liveVideo: liveVideo && liveVideo.startsAt ? liveVideo : null,
  });
});
