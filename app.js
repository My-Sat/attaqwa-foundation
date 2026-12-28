require('dotenv').config();
const createError = require('http-errors');
const express = require('express');
const path = require('path');
const cookieParser = require('cookie-parser');
const logger = require('morgan');
const session = require('express-session');
const MongoStore = require('connect-mongo'); // Persistent session store
const mongoose = require('mongoose');
const flash = require('express-flash'); // Import express-flash
const Message = require('./models/messages');
const { startAccessExpiryReminderWorker } = require('./services/accessExpiryReminder');
const { startSessionReminderWorker } = require('./services/sessionStartReminder');
const { startOfflineLessonNotificationWorker } = require('./services/offlineLessonNotifications');
const { getMessageRecipient } = require('./utils/messageRecipient');

const attaqwaRouter = require("./routes/attaqwa_foundation");
const usersRouter = require('./routes/users');

const app = express();

mongoose.set('strictQuery', false);
const mongoDB = process.env.MONGODB_URI;
let sessionMiddleware;

app.initialize = async () => {
  if (!mongoDB) throw new Error('MONGODB_URI is required.');
  try {
    await mongoose.connect(mongoDB, { serverSelectionTimeoutMS: 15000 });

    // Reuse the Mongoose client so the session store cannot start a second, failing connection.
    const store = MongoStore.create({
      client: mongoose.connection.getClient(),
      collectionName: 'sessions',
    });
    await store.collectionP;
    sessionMiddleware = session({
      secret: process.env.SESSION_SECRET || 'your-default-secret',
      resave: false,
      saveUninitialized: false,
      store,
      cookie: {
        secure: false,
        httpOnly: true,
        maxAge: 24 * 60 * 60 * 1000,
      },
    });

    console.log('MongoDB connected');
    if (process.env.ACCESS_EXPIRY_REMINDERS_IN_WEB !== 'false') startAccessExpiryReminderWorker();
    if (process.env.SESSION_REMINDERS_IN_WEB !== 'false') startSessionReminderWorker();
    if (process.env.OFFLINE_LESSON_NOTIFICATIONS_IN_WEB !== 'false') startOfflineLessonNotificationWorker();
  } catch (error) {
    await mongoose.disconnect().catch(() => {});
    throw error;
  }
};

// View engine setup
app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'pug');

// Middleware
app.use(logger('dev'));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use('/', express.static(path.join(__dirname, 'public')));

app.use((req, res, next) => {
  if (!sessionMiddleware) return next(new Error('Database initialization is incomplete.'));
  return sessionMiddleware(req, res, next);
});

// Initialize flash middleware
app.use(flash());

// Middleware to set local variables for dynamic navigation layout (excluding req.flash here)
app.use(async (req, res, next) => {
  const forwardedProto = (req.headers['x-forwarded-proto'] || '').toString().split(',')[0].trim();
  const protocol = forwardedProto || req.protocol || 'https';
  const host = req.get('host') || '';
  const envSiteUrl = (process.env.SITE_URL || '').trim().replace(/\/+$/, '');
  const siteUrl = envSiteUrl || `${protocol}://${host}`;
  const currentUrl = `${siteUrl}${req.originalUrl || req.url || ''}`;
  const canonicalUrl = `${siteUrl}${req.path || ''}`;

  res.locals.isLoggedIn = req.session.isLoggedIn || false;
  res.locals.admin = req.session.admin || null;
  res.locals.user = req.session.user || null;
  res.locals.siteUrl = siteUrl;
  res.locals.currentUrl = currentUrl;
  res.locals.canonicalUrl = canonicalUrl;

  const noindexPaths = [
    '/dashboard',
    '/signin',
    '/forgot_password',
    '/signup/admin',
    '/register',
    '/my_class_sessions',
    '/user_messages',
    '/settings',
    '/admin/settings',
    '/registrations/pending',
    '/live_class/admin',
    '/api/',
  ];
  const requestPath = (req.path || '').toLowerCase();
  const shouldNoindex = noindexPaths.some((prefix) => requestPath.startsWith(prefix));
  res.locals.seo = {
    description: 'At-Taqwa Foundation: live teachings, Islamic Q&A, videos, and articles.',
    robots: shouldNoindex ? 'noindex,nofollow' : 'index,follow',
    ogType: 'website',
    image: '/images/attaqwa.jpg',
    twitterCard: 'summary_large_image',
    jsonLd: [],
  };

  // Check for unread messages if the user is logged in
  const recipient = getMessageRecipient(req.session);
  if (recipient) {
    try {
      const [unreadCount, navMessages] = await Promise.all([
        Message.countDocuments({ ...recipient, isRead: false }),
        Message.find(recipient)
          .sort({ createdAt: -1 })
          .limit(6)
          .select('question answer kind isRead createdAt'),
      ]);
      res.locals.unreadMessages = unreadCount; // Attach the unread messages count to the view
      res.locals.navMessages = navMessages.map((item) => ({
        id: String(item._id),
        subject: item.question || '',
        preview: item.answer || '',
        kind: item.kind || 'qa',
        isRead: Boolean(item.isRead),
        createdAt: item.createdAt || null,
      }));
    } catch (err) {
      console.error('Error fetching unread messages:', err);
      res.locals.unreadMessages = 0; // Fail gracefully
      res.locals.navMessages = [];
    }
  } else {
    res.locals.unreadMessages = 0; // No messages for guests
    res.locals.navMessages = [];
  }

  next();
});

// Routes
app.use('/', attaqwaRouter);
app.use('/users', usersRouter);

// Error handling
app.use((req, res, next) => {
  next(createError(404));
});

app.use((err, req, res, next) => {
  res.locals.message = err.message;
  res.locals.error = req.app.get('env') === 'development' ? err : {};

  res.status(err.status || 500);
  res.render('error');
});

module.exports = app;
