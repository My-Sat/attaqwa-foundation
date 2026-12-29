const container = document.getElementById('jaas-container');
const roomName = container.dataset.roomName;
const api = new JitsiMeetExternalAPI('8x8.vc', {
  roomName: `vpaas-magic-cookie-7614453dbd0f4854940c861ddc93636a/${roomName}`,
  parentNode: container,
  userInfo: { displayName: container.dataset.attendeeName },
  configOverwrite: { prejoinConfig: { enabled: false }, disableModeratorIndicator: true },
});

document.getElementById('exitLiveClass').addEventListener('click', () => api.dispose());

async function checkLiveStatus() {
  try {
    const response = await fetch('/api/live-class/status', { credentials: 'same-origin', cache: 'no-store' });
    if (response.status === 403) {
      alert('Your access to this class has expired or been revoked.');
      api.dispose();
      window.location.href = '/';
      return;
    }
    if (!response.ok) return;
    const payload = await response.json();
    if (!payload.isLive || payload.provider !== 'jitsi' || payload.roomName !== roomName) {
      alert('Class has ended by admin.');
      api.dispose();
      window.location.href = '/';
    }
  } catch (_) {
    // Keep the class open when one status request fails.
  }
}

window.setInterval(checkLiveStatus, 20000);
