const axios = require('axios');

function normalizePhoneNumber(phoneNumberInput) {
  const raw = String(phoneNumberInput || '').trim();
  if (!raw) {
    return '';
  }

  const digitsOnly = raw.replace(/\D/g, '');

  if (digitsOnly.startsWith('233') && digitsOnly.length === 12) {
    return `+${digitsOnly}`;
  }

  if (digitsOnly.startsWith('0') && digitsOnly.length === 10) {
    return `+233${digitsOnly.slice(1)}`;
  }

  if (raw.startsWith('+')) {
    return `+${digitsOnly}`;
  }

  if (digitsOnly.length >= 10) {
    return `+${digitsOnly}`;
  }

  return raw;
}

async function sendHubtelSMS(phoneNumberInput, smsMessage) {
  const endpoint = process.env.HUBTEL_SMS_ENDPOINT || 'https://smsc.hubtel.com/v1/messages/send';
  const clientId = process.env.HUBTEL_CLIENT_ID || '';
  const clientSecret = process.env.HUBTEL_CLIENT_SECRET || '';
  const senderId = process.env.HUBTEL_SENDER_ID || '';
  const phoneNumber = normalizePhoneNumber(phoneNumberInput);

  if (!clientId || !clientSecret || !senderId) {
    throw new Error('Hubtel SMS settings are missing.');
  }

  if (!phoneNumber) {
    throw new Error('Recipient phone number is missing.');
  }

  const requestPayload = {
    clientid: clientId,
    clientsecret: clientSecret,
    from: senderId,
    to: phoneNumber,
    content: smsMessage,
  };

  try {
    await axios.get(endpoint, {
      params: requestPayload,
      timeout: 15000,
    });
  } catch (getError) {
    await axios.post(endpoint, requestPayload, {
      timeout: 15000,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

function reminderSMSError(code, options = {}) {
  return Object.assign(new Error(code), { code, retryable: false, ambiguous: false }, options);
}

// Reminder retries are managed by the durable worker, not by switching HTTP methods.
async function sendHubtelReminderSMS(phoneNumberInput, smsMessage) {
  const endpoint = process.env.HUBTEL_SMS_ENDPOINT || 'https://smsc.hubtel.com/v1/messages/send';
  const clientId = process.env.HUBTEL_CLIENT_ID;
  const clientSecret = process.env.HUBTEL_CLIENT_SECRET;
  const senderId = process.env.HUBTEL_SENDER_ID;
  if (!clientId || !clientSecret || !senderId) {
    throw reminderSMSError('HUBTEL_CONFIGURATION_MISSING', { retryable: true });
  }
  const phoneNumber = normalizePhoneNumber(phoneNumberInput);
  if (!/^\+[1-9]\d{6,14}$/.test(phoneNumber)) throw reminderSMSError('INVALID_RECIPIENT_PHONE');

  let response;
  try {
    response = await axios.get(endpoint, {
      params: { clientid: clientId, clientsecret: clientSecret, from: senderId, to: phoneNumber, content: smsMessage },
      timeout: 15000,
      maxRedirects: 0,
    });
  } catch (error) {
    const status = error.response && error.response.status;
    if (status === 429) throw reminderSMSError('HUBTEL_RATE_LIMITED', { retryable: true });
    if (status >= 400 && status < 500 && status !== 408) throw reminderSMSError(`HUBTEL_HTTP_${status}`);
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(error.code)) {
      throw reminderSMSError('HUBTEL_CONNECTION_UNAVAILABLE', { retryable: true });
    }
    throw reminderSMSError('HUBTEL_SEND_OUTCOME_UNKNOWN', { ambiguous: true });
  }
  const body = response.data || {};
  const status = body.status ?? body.Status;
  if (status !== 0 && status !== '0') {
    if (typeof status === 'number' || (typeof status === 'string' && /^\d+$/.test(status))) {
      throw reminderSMSError(`HUBTEL_REJECTED_${status}`, { retryable: Number(status) === 12 });
    }
    throw reminderSMSError('HUBTEL_RESPONSE_UNKNOWN', { ambiguous: true });
  }
  return { messageId: String(body.messageId || body.MessageId || '') };
}

module.exports = {
  normalizePhoneNumber,
  sendHubtelSMS,
  sendHubtelReminderSMS,
};
