const config = document.getElementById('liveClassConfig');
const element = document.getElementById('realtimekitMeeting');
const message = document.getElementById('liveClassMessage');
const exit = document.getElementById('exitLiveClass');
const destination = config.dataset.exitUrl;
let meeting;
let leaving = false;
let mediaError = '';

function showError(text) {
  message.textContent = text;
  message.classList.remove('text-muted');
  message.classList.add('text-danger');
}

function showStatus(text) {
  message.textContent = text;
  message.classList.remove('text-danger');
  message.classList.add('text-muted');
}

function updateMediaStatus() {
  if (!meeting?.self?.roomJoined) return;
  if (mediaError) {
    showError(mediaError);
  } else if (!meeting.self.videoEnabled) {
    showStatus('You joined the class. Your camera is off; use the camera button to turn it on.');
  } else if (meeting.self.videoTrack?.readyState !== 'live') {
    showError('You joined the class, but no camera feed is available. Check your browser permission and selected camera.');
  } else {
    showStatus('You joined the class. Your camera is on. Other participants appear when they join and enable video.');
  }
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
  meeting.self.on('roomJoined', updateMediaStatus);
  meeting.self.on('videoUpdate', ({ videoEnabled }) => {
    if (videoEnabled) mediaError = '';
    updateMediaStatus();
  });
  meeting.self.on('mediaPermissionError', ({ kind, message: reason }) => {
    if (kind !== 'video') return;
    mediaError = reason === 'COULD_NOT_START'
      ? 'The camera could not start. Close other apps using it, select another camera, and try again.'
      : 'Camera access was blocked. Allow camera access for this site in your browser settings, then try again.';
    showError(mediaError);
  });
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
  showStatus('Choose your microphone and camera, then join the class.');
  updateMediaStatus();
  await checkLiveStatus();
  window.setInterval(checkLiveStatus, 20000);
} catch (_) {
  showError('Could not connect to the live class. Check your connection and reload this page.');
}
