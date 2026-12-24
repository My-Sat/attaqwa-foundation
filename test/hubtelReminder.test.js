const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { sendHubtelReminderSMS } = require('../utils/hubtelSms');

function configure(t) {
  const values = { HUBTEL_CLIENT_ID: 'test-id', HUBTEL_CLIENT_SECRET: 'test-secret',
    HUBTEL_SENDER_ID: 'TEST', HUBTEL_SMS_ENDPOINT: 'https://smsc.hubtel.com/v1/messages/send' };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    Object.entries(previous).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    });
  });
  t.mock.method(axios, 'post', () => { throw new Error('No POST fallback is allowed'); });
}

test('accepts Hubtel status zero and preserves international phone numbers', async t => {
  configure(t);
  const call = t.mock.method(axios, 'get', async (endpoint, options) => {
    assert.equal(options.params.to, '+2348012345678');
    assert.equal(options.maxRedirects, 0);
    return { data: { status: 0, messageId: 'message-1' } };
  });
  assert.deepEqual(await sendHubtelReminderSMS('+2348012345678', 'Test'), { messageId: 'message-1' });
  assert.equal(call.mock.callCount(), 1);
});

test('supports legacy capitalized Hubtel response fields', async t => {
  configure(t);
  t.mock.method(axios, 'get', async () => ({ data: { Status: 0, MessageId: 'legacy-id' } }));
  assert.equal((await sendHubtelReminderSMS('+447700900123', 'Test')).messageId, 'legacy-id');
});

test('does not mistake HTTP success with nonzero SMS status for acceptance', async t => {
  configure(t);
  t.mock.method(axios, 'get', async () => ({ data: { status: 1 } }));
  await assert.rejects(sendHubtelReminderSMS('+233241234567', 'Test'), error =>
    error.code === 'HUBTEL_REJECTED_1' && !error.retryable && !error.ambiguous);
});

for (const [name, failure, retryable, ambiguous] of [
  ['rate limit', { response: { status: 429 } }, true, false],
  ['authentication error', { response: { status: 401 } }, false, false],
  ['DNS failure', { code: 'ENOTFOUND' }, true, false],
  ['timeout', { code: 'ECONNABORTED' }, false, true],
  ['connection reset', { code: 'ECONNRESET' }, false, true],
  ['server error', { response: { status: 500 } }, false, true],
]) test(`classifies ${name} without resending or leaking provider credentials`, async t => {
  configure(t);
  const call = t.mock.method(axios, 'get', async () => { throw Object.assign(new Error('Secret provider request'), failure); });
  await assert.rejects(sendHubtelReminderSMS('+233241234567', 'Test'), error => {
    assert.equal(error.retryable, retryable);
    assert.equal(error.ambiguous, ambiguous);
    assert.ok(!error.message.includes('Secret'));
    assert.equal(error.config, undefined);
    return true;
  });
  assert.equal(call.mock.callCount(), 1);
});

test('unknown response formats require reconciliation instead of a blind retry', async t => {
  configure(t);
  t.mock.method(axios, 'get', async () => ({ data: '<html>Gateway error</html>' }));
  await assert.rejects(sendHubtelReminderSMS('+233241234567', 'Test'), error => error.ambiguous);
});

test('missing settings and invalid phone numbers never make external calls', async t => {
  configure(t);
  const call = t.mock.method(axios, 'get', async () => { throw new Error('Unexpected network call'); });
  await assert.rejects(sendHubtelReminderSMS('', 'Test'), { code: 'INVALID_RECIPIENT_PHONE' });
  delete process.env.HUBTEL_CLIENT_ID;
  await assert.rejects(sendHubtelReminderSMS('+233241234567', 'Test'), { code: 'HUBTEL_CONFIGURATION_MISSING' });
  assert.equal(call.mock.callCount(), 0);
});
