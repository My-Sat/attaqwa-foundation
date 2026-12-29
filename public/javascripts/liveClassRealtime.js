const config = document.getElementById('liveClassConfig');
const element = document.getElementById('realtimekitMeeting');
const message = document.getElementById('liveClassMessage');
const exit = document.getElementById('exitLiveClass');
const destination = config.dataset.exitUrl;
let meeting;
let leaving = false;

function showError(text) {
  message.textContent = text;
  message.classList.remove('text-muted');
  message.classList.add('text-danger');
}

async function leaveAndGo(text) {
  if (leaving) return;
  leaving = true;
  if (text) alert(text);
  try {
    if (meeting) await meeting.leave();
  } catch (_) {
    // Navigation must still work if the media connection has already closed.
  }
  window.location.assign(destination);
}

exit.addEventListener('click', event => {
  event.preventDefault();
  leaveAndGo();
});

async function checkLiveStatus() {
  try {
    const response = await fetch('/api/live-class/status', { credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 403) {
      await leaveAndGo('Your access to this class has expired or been revoked.');
      return;
    }
    if (!response.ok) return;
    const payload = await response.json();
    if (!payload.isLive || payload.provider !== 'realtimekit' || payload.meetingId !== config.dataset.meetingId) {
      await leaveAndGo('Class has ended by admin.');
    }
  } catch (_) {
    // A transient status failure should not interrupt an ongoing class.
  }
}

try {
  const { defineCustomElements } = await import('https://cdn.jsdelivr.net/npm/@cloudflare/realtimekit-ui@2.2.0/loader/index.es2017.js');
  defineCustomElements();
  await customElements.whenDefined('rtk-meeting');
  if (!window.RealtimeKitClient) throw new Error('The live-class player did not load.');
  meeting = await window.RealtimeKitClient.init({ authToken: element.dataset.authToken });
  delete element.dataset.authToken;
  meeting.self.on('roomLeft', async ({ state }) => {
    if (leaving) return;
    leaving = true;
    if (state === 'ended' && config.dataset.isAdmin === 'true') {
      try {
        await fetch('/api/admin/live-class/end', {
          method: 'POST', credentials: 'same-origin', keepalive: true,
          signal: AbortSignal.timeout(5000),
        });
      } catch (_) {
        // The admin can retry ending the class from the dashboard.
      }
    }
    if (state === 'ended' && config.dataset.isAdmin !== 'true') {
      alert('Class has ended by admin.');
    }
    window.location.assign(destination);
  });
  element.meeting = meeting;
  message.textContent = 'Choose your microphone and camera, then join the class.';
  await checkLiveStatus();
  window.setInterval(checkLiveStatus, 20000);
} catch (_) {
  showError('Could not connect to the live class. Check your connection and reload this page.');
}
