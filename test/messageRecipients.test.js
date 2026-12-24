const test = require('node:test');
const assert = require('node:assert/strict');
const pug = require('pug');
const { JSDOM } = require('jsdom');
const Message = require('../models/messages');
const { getMessageRecipient } = require('../utils/messageRecipient');
const controller = require('../controllers/userAccount');
const authenticate = require('../middleware/anySessionAuth');

const id = '111111111111111111111111';
const messageId = '222222222222222222222222';

function response() {
  return {
    locals: { navMessages: [{ isRead: false }] },
    redirect(path) { this.path = path; },
    render(view, locals) { this.view = view; this.data = locals; },
  };
}

test('message model accepts student and instructor recipients but rejects missing recipients', () => {
  const body = { question: 'Reminder', answer: 'Details', kind: 'session' };
  assert.equal(new Message({ ...body, userId: id }).validateSync(), undefined);
  assert.equal(new Message({ ...body, adminId: id }).validateSync(), undefined);
  assert.ok(new Message(body).validateSync());
});

test('anonymous sessions cannot select an inbox', () => {
  assert.equal(getMessageRecipient({}), null);
  assert.equal(getMessageRecipient({ admin: { id } }), null);
  const res = response();
  authenticate({ session: {}, originalUrl: '/user_messages' }, res, () => { throw new Error('Unexpected access'); });
  assert.equal(res.path, '/signin');
});

for (const role of ['user', 'admin']) {
  test(`${role} inbox scopes reads and read-status changes to that account and clears the badge`, async t => {
    const session = { isLoggedIn: true, [role]: { id } };
    const filter = role === 'admin' ? { adminId: id, userId: null } : { userId: id, adminId: null };
    t.mock.method(Message, 'updateMany', async (actual, update) => {
      assert.deepEqual(actual, { ...filter, isRead: false });
      assert.deepEqual(update, { isRead: true });
    });
    t.mock.method(Message, 'find', actual => {
      assert.deepEqual(actual, filter);
      return { sort: async () => [{ answer: 'Upcoming class' }] };
    });
    const res = response();
    await controller.getUserMessages({ session }, res, error => { throw error; });
    assert.equal(res.view, 'userMessages');
    assert.equal(res.locals.unreadMessages, 0);
    assert.equal(res.locals.navMessages[0].isRead, true);
  });

  test(`${role} cannot open someone else's message, even across roles`, async t => {
    const session = { isLoggedIn: true, [role]: { id } };
    const call = t.mock.method(Message, 'findOne', async filter => {
      assert.deepEqual(filter, { _id: messageId, ...getMessageRecipient(session) });
      return null;
    });
    const res = response();
    await controller.openUserMessage({ session, params: { id: messageId } }, res, error => { throw error; });
    assert.equal(call.mock.callCount(), 1);
    assert.equal(res.path, '/user_messages');
  });

  test(`${role} sees one message dropdown with subject and inbox link`, t => {
    const html = pug.renderFile('views/userMessages.pug', {
      title: 'Messages', isLoggedIn: true, [role]: { id, username: 'Test account' },
      unreadMessages: 1, navMessages: [{ id: messageId, subject: 'Upcoming Class Reminder', preview: 'Starts soon' }], messages: [],
    });
    const dom = new JSDOM(html);
    t.after(() => dom.window.close());
    assert.equal(dom.window.document.querySelectorAll('.messages-link').length, 1);
    assert.match(dom.window.document.querySelector('.messages-dropdown').textContent, /Upcoming Class Reminder/);
    assert.ok(dom.window.document.querySelector('.messages-dropdown a[href="/user_messages"]'));
  });
}

test('invalid message IDs redirect without database queries', async t => {
  const call = t.mock.method(Message, 'findOne', () => { throw new Error('Unexpected DB call'); });
  const res = response();
  await controller.openUserMessage({ session: { isLoggedIn: true, admin: { id } }, params: { id: 'invalid' } }, res, error => { throw error; });
  assert.equal(call.mock.callCount(), 0);
  assert.equal(res.path, '/user_messages');
});
