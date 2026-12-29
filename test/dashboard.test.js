const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pug = require('pug');
const { JSDOM, VirtualConsole } = require('jsdom');
const { dashboardLocals, dashboardSections } = require('../utils/dashboardSections');
const { listOptions, pageInfo, readPage } = require('../utils/adminPagination');
const pages = require('../controllers/dashboard');
const controller = require('../controllers/adminDashboard');
const registrationController = require('../controllers/class_session');
const Admin = require('../models/admin');
const Article = require('../models/article');
const Question = require('../models/question');
const Registration = require('../models/class_registration');
const ClassSession = require('../models/class_session');
const User = require('../models/users');
const VideoCategory = require('../models/videoCategory');
const LiveClassState = require('../models/live_class_state');
const LiveStreamSchedule = require('../models/live_stream_schedule');
const express = require('express');
const router = require('../routes/attaqwa_foundation');

const settle = () => new Promise(resolve => setImmediate(resolve));
const adminId = '111111111111111111111111';
const sessionId = '222222222222222222222222';
const rowId = '333333333333333333333333';
const pagination = { total: 1, page: 1, pages: 1, limit: 20 };
const response = () => ({
  code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; },
  render(view, locals) { this.view = view; this.locals = locals; }, redirect(path) { this.redirectTo = path; },
});

function dataFor(path) {
  const payload = {
    '/api/admin/admins': { admins: [{ _id: adminId, username: 'Teacher' }] },
    '/api/admin/questions': { questions: [{ _id: rowId, question: 'A question', username: 'Student', isAnswered: false }] },
    '/api/admin/articles': { articles: [{ _id: rowId, title: 'An article', status: 'draft' }] },
    '/api/admin/class-sessions': { classSessions: [{ _id: sessionId, title: 'Quran Studies', instructors: [], schedule: {} }], timeZone: 'Africa/Accra' },
    '/api/admin/video-categories': { categories: [{ _id: rowId, title: 'Teachings', videoCount: 2 }] },
    '/api/admin/videos': { videos: [{ _id: rowId, title: 'Recorded class', youtubeUrl: 'https://www.youtube.com/embed/test' }] },
    '/api/admin/live-class/status': { isLive: false },
    '/api/admin/live-stream-schedule': { schedule: {} },
    '/api/admin/dashboard/badges': { pendingRegistrations: 2, unansweredQuestions: 7 },
    '/api/admin/dashboard/overview': { sessionCount: 3, draftArticles: 2, upcoming: [] },
  };
  return { ...payload[path], pagination };
}

async function browser(t, panel, handler, query = '') {
  const section = panel === 'categories' ? 'videos' : panel;
  const html = pug.renderFile('views/admin_dashboard.pug', {
    ...dashboardLocals(section), dashboardPanel: panel,
    isLoggedIn: true, admin: { id: adminId, username: 'Teacher' }, unreadMessages: 0, navMessages: [],
  });
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: `https://example.test${dashboardLocals(section).dashboardCurrent.href}${query}`, virtualConsole });
  t.after(() => dom.window.close());
  const { window } = dom;
  const calls = [];
  window.fetch = async (url, options = {}) => {
    const call = { url: new URL(url, window.location.href), options };
    calls.push(call);
    const custom = handler && await handler(call);
    return custom || { ok: true, json: async () => dataFor(call.url.pathname) };
  };
  window.bootstrap = { Modal: { getOrCreateInstance: element => ({
    show() { element.classList.add('show'); element.dispatchEvent(new window.Event('show.bs.modal')); },
    hide() {
      element.dispatchEvent(new window.Event('hide.bs.modal'));
      element.classList.remove('show');
      element.setAttribute('aria-hidden', 'true');
      element.dispatchEvent(new window.Event('hidden.bs.modal'));
    },
  }) } };
  if (window.document.readyState !== 'complete') await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
  for (const file of ['dashboardShell', ...(panel === 'overview' ? ['dashboardOverview'] : ['dashboardCollection', 'sessionScheduleFeedback', 'adminDashboard'])]) {
    window.eval(fs.readFileSync(`public/javascripts/${file}.js`, 'utf8'));
  }
  await settle();
  return { window, document: window.document, calls, errors };
}

const sectionRequests = {
  overview: ['dashboard/overview'], sessions: ['admins', 'live-class/status', 'class-sessions'],
  questions: ['questions'], articles: ['articles'], admins: ['admins'], categories: ['video-categories'],
  videos: ['video-categories', 'videos'], 'live-video': ['live-stream-schedule'],
};
for (const [section, endpoints] of Object.entries(sectionRequests)) test(`${section} renders an isolated workspace and fetches only its required datasets`, async t => {
  const { calls, document, errors } = await browser(t, section);
  const fetched = [...new Set(calls.map(call => call.url.pathname).filter(path => !path.endsWith('/badges')))];
  assert.deepEqual(fetched.sort(), endpoints.map(path => `/api/admin/${path}`).sort());
  assert.deepEqual(errors, []);
  assert.equal(document.querySelectorAll('.dashboard-nav a[aria-current="page"]').length, 1);
  assert.equal(document.querySelectorAll('.dashboard-records').length, ['overview', 'live-video'].includes(section) ? 0 : 1);
  assert.equal(document.getElementById('dashboardLoadError').classList.contains('d-none'), true);
  assert.ok(document.querySelector('[aria-controls="dashboardSidebar"]'));
  assert.equal(document.querySelector('[data-dashboard-badge="unansweredQuestions"]').textContent, '7');
  assert.equal(document.querySelector('.navbar .nav-link[aria-current="page"]').textContent, 'Dashboard');
  if (section === 'sessions') assert.equal(document.getElementById('approveRegistrationsCount').textContent, '2');
  if (section !== 'sessions') assert.equal(document.getElementById('classSessionModal'), null);
  if (section !== 'videos') assert.equal(document.getElementById('videoModal'), null);
});

test('search, status, page navigation and browser Back preserve bookmarkable URLs', async t => {
  const { window, document, calls } = await browser(t, 'articles', call => ({ ok: true, json: async () => ({
    articles: [{ _id: rowId, title: 'Result', status: 'draft' }],
    pagination: { total: 41, pages: 3, page: Number(call.url.searchParams.get('page') || 1), limit: 20 },
  }) }));
  const search = document.getElementById('dashboardSearch');
  search.value = 'Quran';
  document.getElementById('dashboardStatusFilter').value = 'draft';
  document.getElementById('dashboardFilterForm').dispatchEvent(new window.Event('submit', { cancelable: true }));
  await settle();
  assert.equal(new URL(window.location.href).searchParams.get('q'), 'Quran');
  assert.equal(calls.at(-2)?.url.searchParams.get('status') || calls.at(-1).url.searchParams.get('status'), 'draft');
  document.getElementById('dashboardNext').click();
  await settle();
  assert.equal(new URL(window.location.href).searchParams.get('page'), '2');
  assert.match(document.getElementById('dashboardResultCount').textContent, /21-40 of 41/);
  const back = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }));
  window.history.back();
  await back; await settle();
  assert.equal(new URL(window.location.href).searchParams.get('page'), null);
  assert.equal(search.value, 'Quran');
  assert.match(document.getElementById('dashboardPageLabel').textContent, /Page 1/);
});

test('late search responses cannot replace results for a newer search', async t => {
  const pending = {};
  const { window, document } = await browser(t, 'articles', call => {
    const q = call.url.searchParams.get('q');
    if (q) return new Promise(resolve => { pending[q] = resolve; });
  });
  for (const value of ['old', 'new']) {
    document.getElementById('dashboardSearch').value = value;
    document.getElementById('dashboardFilterForm').dispatchEvent(new window.Event('submit', { cancelable: true }));
  }
  pending.new({ ok: true, json: async () => ({ articles: [{ _id: rowId, title: 'New result' }], pagination }) });
  await settle();
  pending.old({ ok: true, json: async () => ({ articles: [{ _id: rowId, title: 'Old result' }], pagination }) });
  await settle();
  assert.match(document.getElementById('articleList').textContent, /New result/);
  assert.doesNotMatch(document.getElementById('articleList').textContent, /Old result/);
});

test('Answer Questions still fetches every unanswered question, independently of the visible page', async t => {
  const extraId = '444444444444444444444444';
  const { document } = await browser(t, 'questions', call => {
    if (call.url.searchParams.get('status') === 'unanswered' && !call.url.searchParams.has('page')) {
      return { ok: true, json: async () => ({ questions: [dataFor('/api/admin/questions').questions[0], { _id: extraId, question: 'Beyond page one', isAnswered: false }] }) };
    }
  });
  document.getElementById('answerQuestionsBtn').click();
  await settle();
  assert.equal(document.getElementById('questionAnswerSelect').options.length, 2);
  assert.match(document.getElementById('questionAnswerSelect').textContent, /Beyond page one/);
  assert.equal(document.getElementById('answerQuestionsBtn').disabled, false);
});

test('deleting a last-page row refreshes only that section and accepts the clamped page', async t => {
  let deleted = false;
  const { document, window, calls } = await browser(t, 'articles', call => {
    if (call.options.method === 'DELETE') { deleted = true; return { ok: true, json: async () => ({ success: true }) }; }
    if (call.url.pathname === '/api/admin/articles') return { ok: true, json: async () => ({
      articles: deleted ? [] : [{ _id: rowId, title: 'Delete me' }],
      pagination: deleted ? { total: 20, pages: 1, page: 1, limit: 20 } : { total: 21, pages: 2, page: 2, limit: 20 },
    }) };
  }, '?page=2');
  document.querySelector('[data-action="delete-article"]').click();
  document.getElementById('deleteConfirmButton').click();
  await settle();
  assert.equal(deleted, true);
  assert.doesNotMatch(document.getElementById('articleList').textContent, /Delete me/);
  assert.equal(new URL(window.location.href).searchParams.get('page'), null);
  assert.ok(calls.every(call => call.url.pathname.startsWith('/api/admin/articles') || call.url.pathname.endsWith('/badges')));
});

test('session archive uses a confirmation and the archived filter is read-only', async t => {
  let archived = false;
  const { document, calls } = await browser(t, 'sessions', call => {
    if (call.url.pathname.endsWith('/archive')) {
      assert.equal(call.options.method, 'POST');
      archived = true;
      return { ok: true, json: async () => ({ success: true }) };
    }
    if (call.url.pathname === '/api/admin/class-sessions') return { ok: true, json: async () => ({
      classSessions: !archived && !call.url.searchParams.has('status') ? [{ _id: sessionId, title: 'Quran Studies',
        registrationCount: 2, instructors: [], schedule: {} }] :
        call.url.searchParams.get('status') === 'archived' ? [{ _id: sessionId, title: 'Quran Studies',
          archivedAt: new Date().toISOString(), registrationCount: 2, instructors: [], schedule: {} }] : [],
      pagination: { total: 1, pages: 1, page: 1, limit: 20 },
    }) };
  });
  document.querySelector('[data-action="archive-class-session"]').click();
  await settle();
  assert.equal(archived, false);
  assert.equal(document.getElementById('deleteConfirmButton').textContent, 'Archive');
  document.getElementById('deleteConfirmButton').click();
  await settle();
  assert.equal(archived, true);
  const feedback = document.getElementById('classFeedback');
  assert.equal(feedback.classList.contains('dashboard-floating-feedback'), true);
  assert.equal(feedback.dataset.feedbackType, 'success');
  assert.ok(feedback.querySelector('[aria-label="Dismiss message"]'));
  assert.equal(document.querySelector('[data-action="archive-class-session"]'), null);
  document.getElementById('dashboardStatusFilter').value = 'archived';
  document.getElementById('dashboardFilterForm').dispatchEvent(new document.defaultView.Event('submit', { cancelable: true }));
  await settle();
  assert.match(document.getElementById('classList').textContent, /Archived/);
  assert.equal(document.querySelector('[data-action="delete-class-session"]'), null);
  assert.equal(document.querySelector('[data-action="start-class-session"]'), null);
  assert.ok(calls.some(call => call.url.searchParams.get('status') === 'archived'));
  feedback.querySelector('[aria-label="Dismiss message"]').click();
  assert.equal(feedback.classList.contains('d-none'), true);
});

test('confirmation restores focus before the modal is hidden or cancelled', async t => {
  const { document, window } = await browser(t, 'sessions');
  const trigger = document.querySelector('[data-action="start-class-session"]');
  const modal = document.getElementById('deleteConfirmModal');
  const confirm = document.getElementById('deleteConfirmButton');
  trigger.focus();
  trigger.click();
  confirm.focus();
  modal.dispatchEvent(new window.Event('hide.bs.modal'));
  modal.dispatchEvent(new window.Event('hidden.bs.modal'));
  assert.equal(document.activeElement, trigger);

  trigger.focus();
  trigger.click();
  confirm.focus();
  let focusAtHide;
  modal.addEventListener('hide.bs.modal', () => { focusAtHide = document.activeElement; });
  confirm.click();
  assert.equal(focusAtHide, trigger);
  assert.equal(document.activeElement, trigger);
  await settle();
});

test('weekly session form submits an independent time for each selected day', async t => {
  const { document, window, calls } = await browser(t, 'sessions');
  const monday = document.querySelector('#classSessionWeekDaysGroup [data-day-time="1"]');
  const wednesday = document.querySelector('#classSessionWeekDaysGroup [data-day-time="3"]');
  assert.equal(monday.disabled, false);
  assert.equal(wednesday.disabled, true);
  document.getElementById('classSessionWeekDay3').checked = true;
  document.getElementById('classSessionWeekDay3').dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(wednesday.disabled, false);
  monday.value = '09:00';
  wednesday.value = '14:30';
  for (const [id, value] of Object.entries({ classSessionTitle: 'Mixed-time class', classSessionPrice: '50',
    classSessionAccessDurationDays: '30', classSessionAlertAdmin: adminId, classSessionStartDate: '2026-12-28',
    classSessionDurationMinutes: '60' })) document.getElementById(id).value = value;
  document.querySelector('#classSessionInstructors input').checked = true;
  document.getElementById('classSessionForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await settle();
  const save = calls.find(call => call.url.pathname === '/api/admin/class-sessions' && call.options.method === 'POST');
  assert.deepEqual(JSON.parse(save.options.body).dayTimes, [{ day: 1, time: '09:00' }, { day: 3, time: '14:30' }]);
});

test('a failed session action remains visible in the viewport and can be dismissed', async t => {
  const { document } = await browser(t, 'sessions', call => call.url.pathname.endsWith('/archive')
    ? { ok: false, status: 409, json: async () => ({ error: 'Resolve pending registrations first.' }) } : undefined);
  document.querySelector('[data-action="archive-class-session"]').click();
  document.getElementById('deleteConfirmButton').click();
  await settle();
  const feedback = document.getElementById('classFeedback');
  assert.equal(feedback.dataset.feedbackType, 'error');
  assert.equal(feedback.getAttribute('role'), 'alert');
  assert.match(feedback.textContent, /Resolve pending registrations/);
  feedback.querySelector('[aria-label="Dismiss message"]').click();
  assert.equal(feedback.classList.contains('d-none'), true);
});

test('list failures and expired authentication show an error instead of empty success', async t => {
  const { document } = await browser(t, 'admins', call => call.url.pathname === '/api/admin/admins'
    ? { ok: true, redirected: true, json: async () => ({}) } : undefined);
  assert.match(document.getElementById('dashboardLoadError').textContent, /session has expired/);
  assert.equal(document.getElementById('dashboardLoadError').classList.contains('d-none'), false);
});

test('pagination bounds invalid input and treats search text literally', async () => {
  const options = listOptions({ page: '99999999', limit: '900', q: '.*[title]' });
  assert.equal(options.page, 100000);
  assert.equal(options.limit, 100);
  assert.equal(options.regex.test('A random title'), false);
  assert.equal(options.regex.test('prefix .*\u005btitle] suffix'), true);
  assert.equal(listOptions({ page: '-3', limit: 'invalid' }).page, 1);
  assert.deepEqual(pageInfo(0, options), { total: 0, page: 1, pages: 1, limit: 100 });
  const operations = [];
  const query = { skip(value) { operations.push(['skip', value]); return this; }, limit(value) { operations.push(['limit', value]); return ['result']; } };
  const result = await readPage({ countDocuments: async () => 23 }, query, {}, { enabled: true, page: 9, limit: 20 });
  assert.equal(result.pagination.page, 2);
  assert.deepEqual(operations, [['skip', 20], ['limit', 20]]);
});

test('dashboard controller rejects unknown sections and resolves library tabs', () => {
  const res = response();
  let next = 0;
  pages.getPage({ params: { section: 'unknown' }, query: {} }, res, () => { next++; });
  assert.equal(next, 1);
  pages.getPage({ params: { section: 'videos' }, query: { tab: 'categories' } }, res, () => {});
  assert.equal(res.locals.dashboardPanel, 'categories');
  assert.equal(res.locals.dashboardSection, 'videos');
  assert.equal(dashboardSections.length, 8);
});

test('overview returns ordered upcoming sessions, totals and live status', async t => {
  const sessions = Array.from({ length: 7 }, (_, index) => ({
    _id: String(index), title: `Session ${index}`, instructorIds: [{ username: 'Teacher' }],
    schedule: { startDate: new Date(Date.now() + (index + 2) * 86400000), startTime: '12:00',
      frequency: 'daily', durationMinutes: 60, weekDays: [] },
  })).reverse();
  const liveVideo = { startsAt: new Date(Date.now() + 3600000), note: 'Public teaching' };
  t.mock.method(ClassSession, 'find', () => ({ select() { return this; }, populate() { return this; }, lean: async () => sessions }));
  t.mock.method(Article, 'countDocuments', async filter => { assert.deepEqual(filter, { status: 'draft' }); return 4; });
  t.mock.method(LiveClassState, 'findOne', () => ({ populate() { return this; }, lean: async () => ({ isLive: true, activeSessionId: { title: 'Current class' } }) }));
  t.mock.method(LiveStreamSchedule, 'findOne', () => ({ select() { return this; }, lean: async () => liveVideo }));
  const res = response();
  await pages.getOverview({}, res, error => { throw error; });
  assert.equal(res.body.sessionCount, 7);
  assert.equal(res.body.draftArticles, 4);
  assert.deepEqual(res.body.upcoming.map(session => session.title), ['Session 0', 'Session 1', 'Session 2', 'Session 3', 'Session 4']);
  assert.equal(res.body.upcoming[0].instructors, 'Teacher');
  assert.deepEqual(res.body.liveClass, { title: 'Current class' });
  assert.equal(res.body.liveVideo, liveVideo);
});

test('overview clears stale error feedback after a successful history restore', async t => {
  let failed = true;
  const { window, document } = await browser(t, 'overview', call => call.url.pathname.endsWith('/overview') && failed
    ? { ok: false } : undefined);
  assert.equal(document.getElementById('dashboardLoadError').classList.contains('d-none'), false);
  failed = false;
  window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
  await settle();
  assert.equal(document.getElementById('dashboardLoadError').classList.contains('d-none'), true);
  assert.equal(document.getElementById('overviewSessionCount').textContent, '3');
});

test('malformed category filters and registration IDs are handled without throwing', async () => {
  const res = response();
  await controller.getVideos({ query: { category: ['one', 'two'] } }, res, error => { throw error; });
  assert.equal(res.code, 400);
  const approval = response();
  await registrationController.postPendingRegistrations({ body: { registrationId: [rowId] }, flash: () => [] }, approval, error => { throw error; });
  assert.equal(approval.redirectTo, '/dashboard/registrations');
});

test('admin list endpoint pages the query and does not return sensitive account fields', async t => {
  let captured;
  const query = { sort() { return this; }, skip(value) { assert.equal(value, 20); return this; }, limit(value) { assert.equal(value, 20); return [{ _id: adminId, username: 'Teacher', password: 'not-for-output' }]; } };
  t.mock.method(Admin, 'find', (filter, fields) => { captured = filter; assert.equal(fields, 'username'); return query; });
  t.mock.method(Admin, 'countDocuments', async () => 21);
  const res = response();
  await controller.getAdmins({ query: { page: '2', q: 'Teacher' } }, res, error => { throw error; });
  assert.ok(captured.username.test('Teacher'));
  assert.equal(res.body.pagination.total, 21);
  assert.equal(res.body.admins[0].password, undefined);
});

test('question and article status filters are applied server-side', async t => {
  for (const [Model, method, status, expected] of [[Question, 'getQuestions', 'unanswered', { $ne: true }], [Article, 'getArticles', 'published', { $ne: 'draft' }]]) {
    t.mock.method(Model, 'find', filter => {
      assert.deepEqual(filter[Model === Question ? 'isAnswered' : 'status'], expected);
      return { populate() { return this; }, sort: async () => [] };
    });
    const res = response();
    await controller[method]({ query: { status } }, res, error => { throw error; });
  }
});

test('session list filters active and archived records at the database', async t => {
  const captured = [];
  t.mock.method(ClassSession, 'find', filter => {
    captured.push(filter);
    return { populate() { return this; }, sort: async () => [] };
  });
  t.mock.method(LiveClassState, 'findOne', async () => null);
  t.mock.method(Registration, 'aggregate', async () => []);
  for (const status of ['', 'archived']) {
    await controller.getClassSessions({ query: { status } }, response(), error => { throw error; });
  }
  assert.deepEqual(captured, [{ archivedAt: null }, { archivedAt: { $ne: null } }]);
});

test('archived sessions reject new registrations and cannot be hard-deleted', async t => {
  const flashes = [];
  t.mock.method(ClassSession, 'findById', () => ({ populate: async () => ({ _id: sessionId, archivedAt: new Date() }) }));
  const req = { body: { sessionId, paymentReference: 'payment-123' }, session: { user: { id: adminId } },
    flash: (...args) => { flashes.push(args); return []; } };
  const registration = response();
  await registrationController.postClassSessionRegistration(req, registration, error => { throw error; });
  assert.equal(registration.redirectTo, '/register');
  assert.match(flashes.at(-1)[1], /no longer accepting registrations/);
});

test('hard delete refuses sessions with registration history without deleting anything', async t => {
  let deleted = false;
  t.mock.method(ClassSession, 'findById', async () => ({ _id: sessionId }));
  t.mock.method(ClassSession, 'findByIdAndDelete', async () => { deleted = true; });
  const OfflineLesson = require('../models/offline_lesson');
  const OfflineLessonArchive = require('../models/offline_lesson_archive');
  t.mock.method(OfflineLesson, 'exists', async () => null);
  t.mock.method(OfflineLessonArchive, 'exists', async () => null);
  t.mock.method(Registration, 'exists', async () => ({ _id: rowId }));
  const res = response();
  await controller.deleteClassSession({ params: { id: sessionId } }, res, error => { throw error; });
  assert.equal(res.code, 409);
  assert.match(res.body.error, /Archive it instead/);
  assert.equal(deleted, false);
});

test('category aggregation limits the page before looking up videos', async t => {
  t.mock.method(VideoCategory, 'countDocuments', async () => 50);
  t.mock.method(VideoCategory, 'aggregate', async pipeline => {
    assert.ok(pipeline.findIndex(stage => stage.$limit) < pipeline.findIndex(stage => stage.$lookup));
    assert.equal(pipeline.find(stage => stage.$skip).$skip, 20);
    return [];
  });
  await controller.getVideoCategories({ query: { page: '2' } }, response(), error => { throw error; });
});

test('registration workspace filters, paginates and preserves safe return URLs', async t => {
  const q = { populate() { return this; }, sort() { return this; }, skip() { return this; }, limit: async () => [] };
  t.mock.method(Registration, 'find', filter => { assert.equal(filter.approved, false); return q; });
  t.mock.method(Registration, 'countDocuments', async () => 21);
  const res = response();
  await registrationController.getPendingRegistrations({ query: { page: '2' }, flash: () => [] }, res, error => { throw error; });
  assert.equal(res.locals.dashboardSection, 'registrations');
  assert.equal(res.locals.pagination.page, 2);
  assert.match(res.locals.returnTo, /^\/dashboard\/registrations\?/);
  assert.doesNotThrow(() => pug.renderFile('views/admin_session_reg.pug', {
    ...res.locals, isLoggedIn: true, admin: { username: 'Admin' }, unreadMessages: 0, navMessages: [],
  }));
  const invalid = response();
  await registrationController.postPendingRegistrations({ body: { registrationId: 'invalid', returnTo: 'https://malicious.invalid/' }, flash: () => [] }, invalid, error => { throw error; });
  assert.equal(invalid.redirectTo, '/dashboard/registrations');
});

test('registration approval flashes render as dismissible viewport notifications', () => {
  const html = pug.renderFile('views/admin_session_reg.pug', {
    ...dashboardLocals('registrations'), registrations: [], pagination: { total: 0, page: 1, pages: 1 },
    filters: { status: 'pending', q: '' }, previousUrl: '', nextUrl: '', returnTo: '/dashboard/registrations',
    success: ['Registration approved.'], error: ['An SMS could not be delivered.'],
    isLoggedIn: true, admin: { username: 'Admin' }, unreadMessages: 0, navMessages: [],
  });
  const dom = new JSDOM(html);
  try {
    assert.ok(dom.window.document.querySelector('.dashboard-flash-stack'));
    assert.equal(dom.window.document.querySelectorAll('.dashboard-flash-stack .btn-close').length, 2);
    assert.match(dom.window.document.querySelector('.dashboard-flash-stack').textContent, /Registration approved/);
  } finally { dom.window.close(); }
});

test('real page routes require an admin, resolve sections, reject unknown pages and retain legacy redirects', async t => {
  const query = { populate() { return this; }, sort() { return this; }, skip() { return this; }, limit: async () => [] };
  t.mock.method(Registration, 'find', () => query);
  t.mock.method(Registration, 'countDocuments', async () => 0);
  const app = express();
  app.set('views', 'views');
  app.set('view engine', 'pug');
  app.use(express.urlencoded({ extended: false }));
  app.use((req, res, next) => {
    const role = req.get('x-test-role');
    req.session = role ? { isLoggedIn: true, [role]: { id: adminId, username: 'Test' } } : {};
    req.flash = () => [];
    Object.assign(res.locals, { isLoggedIn: Boolean(role), admin: req.session.admin, user: req.session.user, unreadMessages: 0, navMessages: [] });
    next();
  });
  app.use(router);
  const server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  for (const role of ['', 'user']) {
    for (const path of ['/dashboard', '/dashboard/sessions', '/dashboard/registrations', '/api/admin/dashboard/overview', '/api/admin/dashboard/badges']) {
      const result = await fetch(base + path, { headers: { 'x-test-role': role }, redirect: 'manual' });
      assert.equal(result.status, 302, `${role || 'guest'}: ${path}`);
      assert.equal(result.headers.get('location'), '/signin');
    }
  }
  for (const item of dashboardSections) {
    const result = await fetch(base + item.href, { headers: { 'x-test-role': 'admin' } });
    assert.equal(result.status, 200, item.href);
    assert.match(await result.text(), new RegExp(`data-dashboard-section="${item.id}"`));
  }
  assert.equal((await fetch(base + '/dashboard/not-a-section', { headers: { 'x-test-role': 'admin' } })).status, 404);
  for (const [path, target] of [['/registrations/pending', '/dashboard/registrations'], ['/all_class_sessions', '/dashboard/sessions'], ['/manage_questions', '/dashboard/questions']]) {
    const result = await fetch(base + path, { headers: { 'x-test-role': 'admin' }, redirect: 'manual' });
    assert.equal(result.status, 302);
    assert.equal(result.headers.get('location'), target);
  }
  const result = await fetch(base + '/dashboard/registrations', {
    method: 'POST', headers: { 'x-test-role': 'admin', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'registrationId=invalid', redirect: 'manual',
  });
  assert.equal(result.headers.get('location'), '/dashboard/registrations');
});
