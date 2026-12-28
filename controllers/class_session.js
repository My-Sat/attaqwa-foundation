const Registration = require('../models/class_registration');
const ClassSession = require('../models/class_session');
const Message = require('../models/messages');
const User = require('../models/users');
const asyncHandler = require('express-async-handler');
const { getNextSessionStart, getScheduleSummary, getNormalizedSchedule } = require('../utils/sessionSchedule');
const { sendHubtelSMS } = require('../utils/hubtelSms');
const { dashboardLocals } = require('../utils/dashboardSections');
const { listOptions, readPage } = require('../utils/adminPagination');
const donationDetails = require('../utils/donationDetails');

// GET: Display registration form
exports.getClassSessionRegistration = asyncHandler(async (req, res) => {
  const noticeType = (req.query.liveClassNotice || '').trim();
  const liveClassNotice = noticeType === 'no_access'
    ? 'You currently do not have access to the active live class. Register and wait for admin approval.'
    : '';
  const success = req.flash('success');
  const error = req.flash('error');
  const classSessions = await ClassSession.find({ archivedAt: null }).sort({ title: 1 });
  const sessionOptions = classSessions.map((session) => ({
    _id: session._id,
    title: session.title,
    price: Number.isFinite(Number(session.price)) ? Number(session.price) : 0,
    accessDurationDays: Number.isFinite(Number(session.accessDurationDays)) ? Number(session.accessDurationDays) : 30,
    scheduleSummary: getScheduleSummary(session),
  }));

  res.render('session_registration', {
    title: 'Register for Class Session',
    donationDetails,
    classSessions: sessionOptions,
    success,
    error,
    liveClassNotice,
    formData: {
      sessionId: '',
      paymentMethod: 'MoMo',
      paymentReference: '',
    },
  });
});

// POST: Handle registration form submission
exports.postClassSessionRegistration = asyncHandler(async (req, res) => {
  const sessionId = (req.body.sessionId || '').trim();
  const paymentMethod = (req.body.paymentMethod || 'Other').trim();
  const paymentReference = (req.body.paymentReference || '').trim();
  const userId = req.session.user.id;

  if (!sessionId || !paymentReference) {
    req.flash('error', 'Session and payment proof are required.');
    return res.redirect('/register');
  }

  const selectedSession = await ClassSession.findById(sessionId)
    .populate('registrationAlertAdminId', 'username phoneNumber');
  if (!selectedSession) {
    req.flash('error', 'Selected session does not exist.');
    return res.redirect('/register');
  }
  if (selectedSession.archivedAt) {
    req.flash('error', 'This session is no longer accepting registrations. Choose another available session.');
    return res.redirect('/register');
  }

  const pendingRegistration = await Registration.findOne({
    userId,
    classSessionId: sessionId,
    approved: false,
  });
  if (pendingRegistration) {
    req.flash('error', 'You already have a pending request for this session.');
    return res.redirect('/register');
  }

  const approvedRegistration = await Registration.findOne({
    userId,
    classSessionId: sessionId,
    approved: true,
    accessExpiresAt: { $gt: new Date() },
  });
  if (approvedRegistration) {
    req.flash('success', `You already have active access for this session until ${approvedRegistration.accessExpiresAt.toLocaleString()}.`);
    return res.redirect('/register');
  }

  try {
    await Registration.create({
      userId,
      classSessionId: sessionId,
      paymentMethod: paymentMethod || 'Other',
      paymentReference,
      sessionPrice: Number.isFinite(Number(selectedSession.price)) ? Number(selectedSession.price) : 0,
      approved: false,
    });

    const requestedDurationDays = Number.isFinite(Number(selectedSession.accessDurationDays))
      ? Number(selectedSession.accessDurationDays)
      : 30;

    try {
      const alertAdmin = selectedSession.registrationAlertAdminId;
      if (alertAdmin && alertAdmin.phoneNumber) {
        const user = await User.findById(userId, 'username');
        const applicantName = user && user.username ? user.username : 'A user';
        const smsText = `As-salaam alaikum. New class registration needs approval. User: ${applicantName}. Session: ${selectedSession.title}. Payment method: ${paymentMethod || 'Other'}. Reference: ${paymentReference}. Please review pending registrations.`;
        await sendHubtelSMS(alertAdmin.phoneNumber, smsText);
      }
    } catch (alertSmsError) {
      console.error('Session registration alert SMS error:', alertSmsError.message);
    }

    req.flash('success', `Registration submitted. Wait for admin approval to get ${requestedDurationDays} day(s) access.`);
    res.redirect('/register');
  } catch (err) {
    console.error('Registration error:', err);
    req.flash('error', 'Registration failed. Please try again later.');
    res.redirect('/register');
  }
});

// GET: Display all registrations for approval
exports.getPendingRegistrations = asyncHandler(async (req, res) => {
  const success = req.flash('success');
  const error = req.flash('error');
  const options = listOptions({ ...req.query, page: req.query.page || '1' });
  const status = ['pending', 'active', 'expired', 'all'].includes(req.query.status) ? req.query.status : 'pending';
  const now = new Date();
  const filter = status === 'pending' ? { approved: false }
    : status === 'active' ? { approved: true, accessExpiresAt: { $gt: now } }
    : status === 'expired' ? { approved: true, $or: [{ accessExpiresAt: { $lte: now } }, { accessExpiresAt: null }] } : {};
  if (options.regex) {
    const [users, sessions] = await Promise.all([
      User.find({ $or: [{ username: options.regex }, { firstName: options.regex }, { surname: options.regex }] }).select('_id').lean(),
      ClassSession.find({ title: options.regex }).select('_id').lean(),
    ]);
    filter.$and = [{ $or: [{ userId: { $in: users.map(user => user._id) } },
      { classSessionId: { $in: sessions.map(session => session._id) } }, { paymentReference: options.regex }] }];
  }
  const { rows: registrations, pagination } = await readPage(Registration, Registration.find(filter)
    .populate('userId', 'username')
    .populate('classSessionId', 'title price accessDurationDays')
    .sort({ createdAt: -1, _id: -1 }), filter, options);
  const pageUrl = page => `/dashboard/registrations?${new URLSearchParams({ status, q: options.q, page: String(page) })}`;

  res.render('admin_session_reg', {
    ...dashboardLocals('registrations'),
    registrations,
    pagination,
    filters: { status, q: options.q },
    previousUrl: pageUrl(Math.max(1, pagination.page - 1)),
    nextUrl: pageUrl(pagination.page + 1),
    returnTo: pageUrl(pagination.page),
    success,
    error,
  });
});

// POST: Approve registration and grant session-configured access duration
exports.postPendingRegistrations = asyncHandler(async (req, res) => {
  const requestedReturn = typeof req.body.returnTo === 'string' ? req.body.returnTo : '';
  const returnTo = /^\/dashboard\/registrations(?:\?[^\r\n]*)?$/.test(requestedReturn) ? requestedReturn : '/dashboard/registrations';
  const registrationId = typeof req.body.registrationId === 'string' ? req.body.registrationId.trim() : '';
  if (!/^[a-f\d]{24}$/i.test(registrationId)) {
    req.flash('error', 'Registration id is required.');
    return res.redirect(returnTo);
  }

  try {
    const registration = await Registration.findById(registrationId)
      .populate('userId', 'username phoneNumber')
      .populate('classSessionId', 'title accessDurationDays archivedAt');
    if (!registration) {
      req.flash('error', 'Registration not found.');
      return res.redirect(returnTo);
    }
    if (!registration.userId || !registration.classSessionId) {
      req.flash('error', 'This registration belongs to a deleted user or session and cannot be approved.');
      return res.redirect(returnTo);
    }
    if (registration.classSessionId.archivedAt) {
      req.flash('error', 'This session is archived and cannot be approved. Contact the applicant about their pending payment.');
      return res.redirect(returnTo);
    }

    if (registration.approved && registration.accessExpiresAt && registration.accessExpiresAt > new Date()) {
      req.flash('success', `${registration.userId.username} already has active access until ${registration.accessExpiresAt.toLocaleString()}.`);
      return res.redirect(returnTo);
    }

    const now = new Date();
    const accessDurationDays = Number.isFinite(Number(registration.classSessionId && registration.classSessionId.accessDurationDays))
      ? Number(registration.classSessionId.accessDurationDays)
      : 30;
    registration.approved = true;
    registration.approvedAt = now;
    registration.accessExpiresAt = new Date(now.getTime() + accessDurationDays * 24 * 60 * 60 * 1000);
    registration.accessExpiryReminder24hSentAt = null;
    await registration.save();

    const approvedAtText = registration.approvedAt ? registration.approvedAt.toLocaleString() : 'now';
    const expiresAtText = registration.accessExpiresAt ? registration.accessExpiresAt.toLocaleString() : 'N/A';
    const smsText = `As-salaam alaikum. Your class registration is approved. Session: ${registration.classSessionId.title}. Access duration: ${accessDurationDays} day(s). Approved: ${approvedAtText}. Access valid until: ${expiresAtText}.`;
    const inboxMessage = `Your class registration has been approved.\nSession: ${registration.classSessionId.title}\nAccess duration: ${accessDurationDays} day(s)\nApproved: ${approvedAtText}\nAccess valid until: ${expiresAtText}`;

    try {
      await Message.create({
        userId: registration.userId._id,
        question: 'Session Approval',
        answer: inboxMessage,
        kind: 'session',
      });
    } catch (messageError) {
      console.error('Session approval inbox message error:', messageError.message);
    }

    let smsDeliveryFailed = false;
    try {
      await sendHubtelSMS(registration.userId && registration.userId.phoneNumber ? registration.userId.phoneNumber : '', smsText);
    } catch (smsError) {
      smsDeliveryFailed = true;
      console.error('Session approval SMS error:', smsError.message);
    }

    req.flash('success', `Approved ${registration.userId.username} for ${registration.classSessionId.title}. Access is active for ${accessDurationDays} day(s).`);
    if (smsDeliveryFailed) {
      req.flash('error', `Approval succeeded, but SMS alert could not be sent to ${registration.userId.username}.`);
    }
    res.redirect(returnTo);
  } catch (err) {
    console.error('Approval error:', err);
    req.flash('error', 'Failed to approve registration. Please try again later.');
    res.redirect(returnTo);
  }
});

// Backward compatibility route
exports.getLiveClassAuth = asyncHandler(async (req, res) => {
  res.redirect('/live_class');
});

// Backward compatibility route
exports.postLiveClassAuth = asyncHandler(async (req, res) => {
  res.redirect('/live_class');
});

// GET: Display logged-in user's class session records
exports.getMyClassSessions = asyncHandler(async (req, res) => {
  const userId = req.session.user.id;
  const now = new Date();

  const registrations = await Registration.find({ userId })
    .populate('classSessionId', 'title price accessDurationDays schedule archivedAt')
    .sort({ createdAt: -1 });

  const records = registrations.map((registration) => {
    let status = 'Pending Approval';
    if (registration.approved) {
      status = registration.accessExpiresAt && registration.accessExpiresAt > now
        ? 'Approved'
        : 'Expired';
    }

    const sessionData = registration.classSessionId;
    const normalizedSchedule = sessionData ? getNormalizedSchedule(sessionData) : null;
    const nextSessionStartAt = sessionData && !sessionData.archivedAt && status === 'Approved'
      ? getNextSessionStart(sessionData)
      : null;

    return {
      sessionId: sessionData ? sessionData._id : null,
      sessionTitle: sessionData ? sessionData.title : 'Unknown Session',
      isArchived: Boolean(sessionData?.archivedAt),
      sessionPrice: Number.isFinite(Number(registration.sessionPrice))
        ? Number(registration.sessionPrice)
        : (sessionData && Number.isFinite(Number(sessionData.price)) ? Number(sessionData.price) : 0),
      paymentMethod: registration.paymentMethod || 'Other',
      paymentReference: registration.paymentReference || 'N/A',
      scheduleSummary: sessionData ? getScheduleSummary(sessionData) : 'N/A',
      accessDurationDays: sessionData && Number.isFinite(Number(sessionData.accessDurationDays))
        ? Number(sessionData.accessDurationDays)
        : 30,
      durationMinutes: normalizedSchedule ? normalizedSchedule.durationMinutes : null,
      nextSessionStartAt: nextSessionStartAt || null,
      scheduleStartDate: normalizedSchedule && normalizedSchedule.startDate ? normalizedSchedule.startDate : null,
      scheduleStartTime: normalizedSchedule ? normalizedSchedule.startTime : null,
      scheduleFrequency: normalizedSchedule ? normalizedSchedule.frequency : null,
      scheduleWeekDays: normalizedSchedule ? normalizedSchedule.weekDays : [],
      scheduleDayTimes: normalizedSchedule ? normalizedSchedule.dayTimes : [],
      status,
      registeredAt: registration.createdAt || null,
      approvedAt: registration.approvedAt || null,
      accessExpiresAt: registration.accessExpiresAt || null,
    };
  });

  res.render('my_class_sessions', {
    title: 'My Class Sessions',
    records,
  });
});
