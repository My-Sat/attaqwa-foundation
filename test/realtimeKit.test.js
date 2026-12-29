const test = require('node:test');
const assert = require('node:assert/strict');
const pug = require('pug');
const realtimeKit = require('../services/realtimeKit');
const liveClassController = require('../controllers/live_class');
const adminController = require('../controllers/adminDashboard');
const Registration = require('../models/class_registration');
const ClassSession = require('../models/class_session');
const LiveClassState = require('../models/live_class_state');
const router = require('../routes/attaqwa_foundation');
const isAnySessionAuthenticated = require('../middleware/anySessionAuth');

const sessionId = '222222222222222222222222';
const userId = '111111111111111111111111';
const meetingId = '497f6eca-6276-4993-bfeb-53cbbbba6f08';
const envKeys = [
  'CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_REALTIMEKIT_APP_ID',
  'CLOUDFLARE_REALTIMEKIT_API_TOKEN', 'CLOUDFLARE_REALTIMEKIT_ADMIN_PRESET',
  'CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET',
];

function configure(t) {
  const old = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  Object.assign(process.env, {
    CLOUDFLARE_ACCOUNT_ID: 'account-id',
    CLOUDFLARE_REALTIMEKIT_APP_ID: 'app-id',
    CLOUDFLARE_REALTIMEKIT_API_TOKEN: 'private-api-token',
    CLOUDFLARE_REALTIMEKIT_ADMIN_PRESET: 'teacher',
    CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET: 'student',
  });
  t.after(() => envKeys.forEach(key => {
    if (old[key] === undefined) delete process.env[key]; else process.env[key] = old[key];
  }));
}

function stub(t, object, key, value) {
  const old = object[key];
  object[key] = value;
  t.after(() => { object[key] = old; });
}

function response() {
  return {
    code: 200, headers: {},
    status(code) { this.code = code; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(body) { this.body = body; return this; },
    render(view, locals) { this.view = view; this.locals = locals; return this; },
    redirect(path) { this.redirectTo = path; return this; },
    send(body) { this.body = body; return this; },
    locals: { seo: {} },
  };
}

test('RealtimeKit creates a meeting with server-only credentials and deactivates it on end', async t => {
  configure(t);
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ success: true, data: { id: meetingId } }) };
  };
  assert.equal(await realtimeKit.createMeeting('Quran Class', fetchImpl), meetingId);
  await realtimeKit.deactivateMeeting(meetingId, fetchImpl);
  assert.match(calls[0].url, /\/accounts\/account-id\/realtime\/kit\/app-id\/meetings$/);
  assert.equal(calls[0].options.headers.Authorization, 'Bearer private-api-token');
  assert.deepEqual(JSON.parse(calls[0].options.body), { title: 'Quran Class' });
  assert.equal(calls[1].options.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[1].options.body), { status: 'INACTIVE' });
});

test('participant tokens use explicit role presets and do not outlive registration access', async t => {
  configure(t);
  const calls = [];
  const fetchImpl = async (_, options) => {
    calls.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ success: true, data: { token: 'join-token' } }) };
  };
  const accessExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const token = await realtimeKit.addParticipant(meetingId, {
    customId: 'user-1', name: 'Student', isAdmin: false, accessExpiresAt,
  }, fetchImpl);
  assert.equal(token, 'join-token');
  assert.equal(calls[0].preset_name, 'student');
  assert.equal(calls[0].token.expires_on, accessExpiresAt.toISOString());
  await realtimeKit.addParticipant(meetingId, { customId: 'admin-1', name: 'Teacher', isAdmin: true }, fetchImpl);
  assert.equal(calls[1].preset_name, 'teacher');
  assert.ok(new Date(calls[1].token.expires_on).getTime() < Date.now() + 15 * 60 * 60 * 1000);
});

test('provider errors never echo the API token and missing presets fail closed', async t => {
  configure(t);
  await assert.rejects(
    realtimeKit.createMeeting('Class', async () => ({ ok: false, text: async () => 'private-api-token' })),
    error => error instanceof realtimeKit.RealtimeKitError && !error.message.includes('private-api-token')
  );
  delete process.env.CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET;
  await assert.rejects(
    realtimeKit.addParticipant(meetingId, { customId: 'user-1', isAdmin: false }),
    error => error.status === 503
  );
  await assert.rejects(
    realtimeKit.createMeeting('Class', async () => { throw new Error('Cloudflare should not be called'); }),
    error => error.status === 503
  );
});

test('missing Render configuration logs variable names without exposing values', async t => {
  configure(t);
  const messages = [];
  stub(t, console, 'error', message => messages.push(message));
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_REALTIMEKIT_API_TOKEN;
  await assert.rejects(
    realtimeKit.createMeeting('Class', async () => { throw new Error('Cloudflare should not be called'); }),
    error => error.status === 503 && !error.message.includes('CLOUDFLARE_')
  );
  assert.equal(messages.length, 1);
  assert.match(messages[0], /CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_REALTIMEKIT_API_TOKEN/);
  assert.doesNotMatch(messages[0], /private-api-token/);
});

test('shared live-class status accepts either signed-in role', () => {
  const route = router.stack.find(layer => layer.route?.path === '/api/live-class/status');
  assert.equal(route.route.stack[0].handle, isAnySessionAuthenticated);
});

test('students without an active registration do not receive a join token', async t => {
  configure(t);
  const state = { isLive: true, activeSessionId: { _id: sessionId, title: 'Quran' }, meetingId };
  stub(t, LiveClassState, 'findOne', () => ({ populate: async () => state }));
  stub(t, Registration, 'findOne', () => ({ populate() { return this; }, sort: async () => null }));
  stub(t, global, 'fetch', async () => { throw new Error('Cloudflare should not be called'); });
  const res = response();
  await liveClassController.getLiveClass({ session: { user: { id: userId } } }, res, error => { throw error; });
  assert.equal(res.redirectTo, '/register?liveClassNotice=no_access');
});

test('approved students get a token and the join page is not cached', async t => {
  configure(t);
  const state = { isLive: true, activeSessionId: { _id: sessionId, title: 'Quran' }, meetingId };
  stub(t, LiveClassState, 'findOne', () => ({ populate: async () => state }));
  stub(t, Registration, 'findOne', () => ({ populate() { return this; }, sort: async () => ({
    classSessionId: state.activeSessionId, accessExpiresAt: new Date(Date.now() + 600000),
  }) }));
  stub(t, global, 'fetch', async () => ({ ok: true, json: async () => ({ success: true, data: { token: 'student-token' } }) }));
  const res = response();
  const seo = res.locals.seo;
  await liveClassController.getLiveClass({ session: { user: { id: userId, username: 'Student' } } }, res, error => { throw error; });
  assert.equal(res.view, 'live_class');
  assert.equal(res.locals.participantToken, 'student-token');
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.equal(seo.robots, 'noindex,nofollow');
});

test('admin start always creates a RealtimeKit meeting and end makes it inactive before clearing state', async t => {
  configure(t);
  const oldProvider = process.env.LIVE_CLASS_PROVIDER;
  process.env.LIVE_CLASS_PROVIDER = 'jitsi';
  t.after(() => {
    if (oldProvider === undefined) delete process.env.LIVE_CLASS_PROVIDER;
    else process.env.LIVE_CLASS_PROVIDER = oldProvider;
  });
  const classSession = { _id: sessionId, title: 'Quran', archivedAt: null };
  const state = { _id: '333333333333333333333333', isLive: false, activeSessionId: null };
  stub(t, ClassSession, 'findById', async () => classSession);
  stub(t, LiveClassState, 'findOne', async () => state);
  let updateCount = 0;
  stub(t, LiveClassState, 'findOneAndUpdate', async (_, update) => {
    updateCount += 1;
    Object.assign(state, update.$set);
    return state;
  });
  const requests = [];
  stub(t, global, 'fetch', async (_, options) => {
    requests.push(options);
    return { ok: true, json: async () => ({ success: true, data: { id: meetingId } }) };
  });
  const req = { body: { sessionId }, session: { admin: { id: userId, username: 'Teacher' } } };
  const startRes = response();
  await adminController.startLiveClass(req, startRes, error => { throw error; });
  assert.equal(startRes.body.success, true);
  assert.equal(updateCount, 2);
  assert.equal(state.meetingId, meetingId);
  state.save = async () => state;
  const endRes = response();
  await adminController.endLiveClass(req, endRes, error => { throw error; });
  assert.equal(endRes.body.success, true);
  assert.deepEqual(JSON.parse(requests[1].body), { status: 'INACTIVE' });
  assert.equal(state.isLive, false);
  assert.equal(state.meetingId, '');
});

test('failed Cloudflare end keeps the class live so an admin can retry', async t => {
  configure(t);
  const state = {
    _id: '333333333333333333333333', isLive: true,
    activeSessionId: sessionId, meetingId,
    save: async () => { throw new Error('Class state must not be saved'); },
  };
  stub(t, LiveClassState, 'findOne', async () => state);
  stub(t, global, 'fetch', async () => ({ ok: false }));
  const res = response();
  await adminController.endLiveClass({}, res, error => { throw error; });
  assert.equal(res.code, 502);
  assert.equal(state.isLive, true);
  assert.equal(state.meetingId, meetingId);
});

test('a simultaneous class start is rejected before creating a second meeting', async t => {
  configure(t);
  stub(t, ClassSession, 'findById', async () => ({ _id: sessionId, title: 'Quran' }));
  stub(t, LiveClassState, 'findOne', async () => ({ _id: '333333333333333333333333', isLive: false }));
  stub(t, LiveClassState, 'findOneAndUpdate', async () => null);
  stub(t, global, 'fetch', async () => { throw new Error('Cloudflare should not be called'); });
  const res = response();
  await adminController.startLiveClass({ body: { sessionId }, session: { admin: { username: 'Teacher' } } }, res, error => { throw error; });
  assert.equal(res.code, 409);
  assert.match(res.body.error, /already starting/);
});

test('active class without a meeting ID cannot issue a token but can be cleared by admin', async t => {
  configure(t);
  const state = {
    _id: '333333333333333333333333', isLive: true,
    activeSessionId: { _id: sessionId, title: 'Quran' }, meetingId: '',
    save: async () => state,
  };
  stub(t, LiveClassState, 'findOne', () => ({ populate: async () => state }));
  stub(t, Registration, 'findOne', () => ({ populate() { return this; }, sort: async () => ({
    classSessionId: state.activeSessionId, accessExpiresAt: new Date(Date.now() + 600000),
  }) }));
  stub(t, global, 'fetch', async () => { throw new Error('Cloudflare should not be called'); });
  const studentRes = response();
  await liveClassController.getLiveClass({ session: { user: { id: userId } } }, studentRes, error => { throw error; });
  assert.equal(studentRes.code, 503);
  assert.equal(studentRes.view, undefined);
  LiveClassState.findOne = async () => state;
  const adminRes = response();
  await adminController.endLiveClass({}, adminRes, error => { throw error; });
  assert.equal(adminRes.body.success, true);
  assert.equal(state.isLive, false);
});

test('Pug renders only RealtimeKit with the flex video stage', () => {
  const locals = {
    classSession: { title: 'Quran' }, meetingId,
    participantToken: 'join-token', liveStartedAt: null, accessExpiresAt: null,
    attendeeName: 'Student', isAdminViewer: false, isLoggedIn: false,
  };
  const realtimeHtml = pug.renderFile('views/live_class.pug', locals);
  assert.match(realtimeHtml, /rtk-meeting/);
  assert.match(realtimeHtml, /#realtimekitMeeting \{ display: flex; flex-direction: column;/);
  assert.match(realtimeHtml, /join-token/);
  assert.doesNotMatch(realtimeHtml, /8x8\.vc/);
});
