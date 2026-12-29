const asyncHandler = require('express-async-handler');
const { randomUUID } = require('node:crypto');
const Registration = require('../models/class_registration');
const LiveClassState = require('../models/live_class_state');
const { RealtimeKitError, addParticipant } = require('../services/realtimeKit');

async function getCurrentLiveState() {
  return LiveClassState.findOne({}).populate('activeSessionId');
}

async function renderLiveClass(req, res, liveState, { classSession, accessExpiresAt, attendeeName, isAdminViewer }) {
  const provider = liveState.provider || 'jitsi';
  let participantToken = null;
  if (provider === 'realtimekit') {
    if (!liveState.meetingId) {
      return res.status(503).send('This live class is unavailable. Please contact an administrator.');
    }
    try {
      participantToken = await addParticipant(liveState.meetingId, {
        customId: `${isAdminViewer ? 'admin' : 'user'}-${isAdminViewer ? req.session.admin.id : req.session.user.id}-${randomUUID()}`,
        name: attendeeName,
        isAdmin: isAdminViewer,
        accessExpiresAt,
      });
    } catch (error) {
      if (error instanceof RealtimeKitError) {
        return res.status(error.status).send(error.message);
      }
      throw error;
    }
  }

  res.set('Cache-Control', 'no-store');
  if (res.locals.seo) res.locals.seo.robots = 'noindex,nofollow';
  return res.render('live_class', {
    title: 'Live Class',
    classSession,
    accessExpiresAt,
    roomName: liveState.roomName,
    meetingId: liveState.meetingId,
    provider,
    participantToken,
    liveStartedAt: liveState.startedAt,
    attendeeName,
    isAdminViewer,
  });
}

exports.getLiveClass = asyncHandler(async (req, res) => {
  const userId = req.session.user.id;
  const liveState = await getCurrentLiveState();

  if (!liveState || !liveState.isLive || !liveState.activeSessionId) {
    return res.redirect('/?liveClassNotice=not_started');
  }

  const activeSessionId = liveState.activeSessionId._id;
  const registration = await Registration.findOne({
    userId,
    classSessionId: activeSessionId,
    approved: true,
    accessExpiresAt: { $gt: new Date() },
  })
    .populate('classSessionId')
    .sort({ accessExpiresAt: -1, createdAt: -1 });

  if (!registration) {
    return res.redirect('/register?liveClassNotice=no_access');
  }

  return renderLiveClass(req, res, liveState, {
    classSession: registration.classSessionId,
    accessExpiresAt: registration.accessExpiresAt,
    attendeeName: req.session.user.username || 'User',
    isAdminViewer: false,
  });
});

exports.getAdminLiveClass = asyncHandler(async (req, res) => {
  const liveState = await getCurrentLiveState();

  if (!liveState || !liveState.isLive || !liveState.activeSessionId) {
    return res.status(400).send('No live class is currently active.');
  }

  return renderLiveClass(req, res, liveState, {
    classSession: liveState.activeSessionId,
    accessExpiresAt: null,
    attendeeName: req.session?.admin?.username || 'Admin',
    isAdminViewer: true,
  });
});

exports.getLiveClassStatus = asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const liveState = await getCurrentLiveState();

  if (!liveState || !liveState.isLive || !liveState.activeSessionId) {
    return res.json({
      isLive: false,
      activeSessionId: null,
    });
  }

  if (req.session.user) {
    const hasAccess = await Registration.exists({
      userId: req.session.user.id,
      classSessionId: liveState.activeSessionId._id,
      approved: true,
      accessExpiresAt: { $gt: new Date() },
    });
    if (!hasAccess) {
      return res.status(403).json({ error: 'Class access has expired or been revoked.' });
    }
  }

  return res.json({
    isLive: true,
    activeSessionId: String(liveState.activeSessionId._id),
    roomName: liveState.roomName,
    meetingId: liveState.meetingId || '',
    provider: liveState.provider || 'jitsi',
    startedAt: liveState.startedAt || null,
  });
});
