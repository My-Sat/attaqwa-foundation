const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const pug = require('pug');
const { dashboardLocals } = require('../utils/dashboardSections');
const { JSDOM } = require('jsdom');
const ClassSession = require('../models/class_session');
const Registration = require('../models/class_registration');
const { getClassSessionUsers } = require('../controllers/adminDashboard');

const sessionId = '111111111111111111111111';

async function viewSession(id = sessionId) {
  const response = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await getClassSessionUsers({ params: { id } }, response, error => { throw error; });
  return response;
}

test('session View queries only approved, unexpired subscriptions for the selected session', async t => {
  t.mock.method(ClassSession, 'findById', async id => {
    assert.equal(id, sessionId);
    return { _id: id, title: 'Selected session' };
  });
  t.mock.method(Registration, 'find', filter => {
    assert.equal(filter.classSessionId, sessionId);
    assert.equal(filter.approved, true);
    assert.ok(filter.accessExpiresAt.$gt instanceof Date);
    const now = filter.accessExpiresAt.$gt.getTime();
    const record = (id, overrides = {}) => ({
      _id: id, classSessionId: sessionId, approved: true,
      accessExpiresAt: new Date(now + 60000), userId: { username: id, phoneNumber: '+233000000000' },
      paymentMethod: 'Bank', paymentReference: 'reference', ...overrides,
    });
    const records = [
      record('active'), record('pending', { approved: false }),
      record('expired', { accessExpiresAt: new Date(now - 1) }),
      record('expires-now', { accessExpiresAt: new Date(now) }),
      record('missing-expiry', { accessExpiresAt: undefined }),
      record('null-expiry', { accessExpiresAt: null }),
      record('other-session', { classSessionId: '222222222222222222222222' }),
      record('deleted-account', { userId: null }),
    ];
    return {
      populate(path, fields) {
        assert.equal(path, 'userId');
        assert.equal(fields, 'username phoneNumber');
        return this;
      },
      async sort() {
        return records.filter(item => item.classSessionId === filter.classSessionId
          && item.approved === filter.approved && item.accessExpiresAt > filter.accessExpiresAt.$gt);
      },
    };
  });
  const response = await viewSession();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.users.map(user => user.username), ['active']);
  assert.equal(response.body.users[0].paymentReference, 'reference');
  assert.equal(response.body.users[0].approved, true);
});

test('session View returns an empty list when nobody has active access', async t => {
  t.mock.method(ClassSession, 'findById', async () => ({ _id: sessionId, title: 'Empty session' }));
  t.mock.method(Registration, 'find', () => ({ populate() { return this; }, sort: async () => [] }));
  assert.deepEqual((await viewSession()).body.users, []);
});

test('missing or invalid sessions do not query subscribers', async t => {
  const find = t.mock.method(ClassSession, 'findById', async () => null);
  const registrations = t.mock.method(Registration, 'find', () => { throw new Error('Unexpected query'); });
  assert.equal((await viewSession('invalid')).statusCode, 400);
  assert.equal(find.mock.callCount(), 0);
  assert.equal((await viewSession()).statusCode, 404);
  assert.equal(registrations.mock.callCount(), 0);
});

for (const hasSubscribers of [true, false]) {
  test(`dashboard View displays the active-subscriber ${hasSubscribers ? 'list' : 'empty state'}`, async t => {
    const html = pug.renderFile('views/admin_dashboard.pug', {
      ...dashboardLocals('sessions'), dashboardPanel: 'sessions',
      title: 'Dashboard', seo: {}, siteUrl: 'https://example.test', canonicalUrl: '', currentUrl: '',
      isLoggedIn: true, admin: { username: 'Admin' }, user: null, unreadMessages: 0, navMessages: [],
    });
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard' });
    t.after(() => dom.window.close());
    const { window } = dom;
    const { document } = window;
    let resolveSubscribers;
    const selected = { _id: sessionId, title: 'Selected session', registrationCount: 4 };
    window.fetch = async url => {
      if (url.endsWith('/users')) {
        assert.equal(url, `/api/admin/class-sessions/${sessionId}/users`);
        return new Promise(resolve => { resolveSubscribers = resolve; });
      }
      return { ok: true, json: async () => url.startsWith('/api/admin/class-sessions') ? { classSessions: [selected] } : {} };
    };
    window.bootstrap = { Modal: { getOrCreateInstance: element => ({
      show() { element.dispatchEvent(new window.Event('show.bs.modal')); },
      hide() { element.dispatchEvent(new window.Event('hidden.bs.modal')); },
    }) } };
    if (document.readyState !== 'complete') {
      await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
    }
    window.eval(fs.readFileSync('public/javascripts/dashboardCollection.js', 'utf8'));
    window.eval(fs.readFileSync('public/javascripts/sessionScheduleFeedback.js', 'utf8'));
    window.eval(fs.readFileSync('public/javascripts/adminDashboard.js', 'utf8'));
    await new Promise(resolve => setImmediate(resolve));
    document.querySelector('[data-action="view-class-session"]').click();
    const list = document.getElementById('classSessionUsersList');
    assert.match(list.textContent, /Loading active subscribers/);
    resolveSubscribers({ ok: true, json: async () => ({
      classSession: selected,
      users: hasSubscribers ? [{
        username: 'Active member', approved: true,
        accessExpiresAt: new Date(Date.now() + 60000).toISOString(),
      }] : [],
    }) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(document.getElementById('classSessionUsersModalLabel').textContent, 'Active Subscribers');
    assert.equal(document.getElementById('classSessionUsersTitle').textContent, selected.title);
    if (hasSubscribers) {
      assert.match(list.textContent, /Active member/);
      assert.match(list.textContent, /Active \(expires/);
      assert.doesNotMatch(list.textContent, /Pending Approval/);
    } else {
      assert.match(list.textContent, /No active subscribers for this session/);
    }
  });
}
