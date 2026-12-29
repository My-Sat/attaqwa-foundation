const API_ROOT = 'https://api.cloudflare.com/client/v4/accounts';
const TOKEN_LIFETIME_MS = 14 * 60 * 60 * 1000;

class RealtimeKitError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'RealtimeKitError';
    this.status = status;
  }
}

function getLiveClassProvider() {
  const provider = (process.env.LIVE_CLASS_PROVIDER || 'jitsi').trim().toLowerCase();
  if (!['jitsi', 'realtimekit'].includes(provider)) {
    throw new RealtimeKitError('LIVE_CLASS_PROVIDER must be jitsi or realtimekit.', 503);
  }
  return provider;
}

function getConfig() {
  const required = [
    'CLOUDFLARE_ACCOUNT_ID',
    'CLOUDFLARE_REALTIMEKIT_APP_ID',
    'CLOUDFLARE_REALTIMEKIT_API_TOKEN',
  ];
  const missing = required.filter(key => !(process.env[key] || '').trim());
  if (missing.length) {
    console.error(`RealtimeKit configuration missing environment variables: ${missing.join(', ')}`);
    throw new RealtimeKitError('Live classes are not configured. Contact an administrator.', 503);
  }
  return {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID.trim(),
    appId: process.env.CLOUDFLARE_REALTIMEKIT_APP_ID.trim(),
    apiToken: process.env.CLOUDFLARE_REALTIMEKIT_API_TOKEN.trim(),
  };
}

async function request(method, suffix, body, fetchImpl = fetch) {
  const { accountId, appId, apiToken } = getConfig();
  let response;
  try {
    response = await fetchImpl(`${API_ROOT}/${encodeURIComponent(accountId)}/realtime/kit/${encodeURIComponent(appId)}${suffix}`, {
      method,
      headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(15000),
    });
  } catch (_) {
    throw new RealtimeKitError('Could not reach the live-class provider. Please try again.');
  }
  if (!response.ok) {
    throw new RealtimeKitError('The live-class provider could not complete this request. Please try again.');
  }
  let payload;
  try {
    payload = await response.json();
  } catch (_) {
    throw new RealtimeKitError('The live-class provider returned an invalid response.');
  }
  if (payload.success !== true || !payload.data) {
    throw new RealtimeKitError('The live-class provider rejected this request. Check the RealtimeKit app and presets.');
  }
  return payload.data;
}

async function createMeeting(title, fetchImpl) {
  if (!(process.env.CLOUDFLARE_REALTIMEKIT_ADMIN_PRESET || '').trim() ||
      !(process.env.CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET || '').trim()) {
    throw new RealtimeKitError('The live-class participant roles are not configured.', 503);
  }
  const data = await request('POST', '/meetings', { title }, fetchImpl);
  if (!data.id) throw new RealtimeKitError('The live-class provider did not return a meeting ID.');
  return data.id;
}

async function addParticipant(meetingId, { customId, name, isAdmin, accessExpiresAt }, fetchImpl) {
  const presetName = ((isAdmin
    ? process.env.CLOUDFLARE_REALTIMEKIT_ADMIN_PRESET
    : process.env.CLOUDFLARE_REALTIMEKIT_STUDENT_PRESET) || '').trim();
  if (!presetName) {
    throw new RealtimeKitError('The live-class participant roles are not configured.', 503);
  }
  const expiresAt = Math.min(
    Date.now() + TOKEN_LIFETIME_MS,
    accessExpiresAt ? new Date(accessExpiresAt).getTime() : Infinity
  );
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now() + 30000) {
    throw new RealtimeKitError('Class access has expired. Please renew your registration.', 403);
  }
  const data = await request('POST', `/meetings/${encodeURIComponent(meetingId)}/participants`, {
    custom_participant_id: customId,
    name,
    preset_name: presetName,
    token: { expires_on: new Date(expiresAt).toISOString() },
  }, fetchImpl);
  if (!data.token) throw new RealtimeKitError('The live-class provider did not return a join token.');
  return data.token;
}

async function deactivateMeeting(meetingId, fetchImpl) {
  await request('PATCH', `/meetings/${encodeURIComponent(meetingId)}`, { status: 'INACTIVE' }, fetchImpl);
}

module.exports = {
  RealtimeKitError,
  getLiveClassProvider,
  createMeeting,
  addParticipant,
  deactivateMeeting,
};
