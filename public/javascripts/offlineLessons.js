(() => {
  const root = document.querySelector('.offline-student-shell');
  if (root?.dataset.nextReleaseAt) {
    const untilRelease = new Date(root.dataset.nextReleaseAt).getTime() - Date.now();
    if (Number.isFinite(untilRelease) && untilRelease > 0) {
      setTimeout(() => location.reload(), Math.min(untilRelease + 1000, 2147483647));
    }
  }
  if (!root) return;
  const feedback = document.querySelector('#offlineStudentFeedback');
  const sessionId = root.dataset.sessionId;
  async function request(url, method, body) {
    const response = await fetch(url, {
      method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    });
    if (response.redirected || !response.headers.get('Content-Type')?.includes('application/json')) {
      throw new Error('Your session may have expired. Sign in again to continue.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Unable to open material.');
    return data;
  }
  function error(message) {
    feedback.className = 'alert alert-danger';
    feedback.textContent = message;
  }
  document.querySelectorAll('.offline-student-material').forEach(card => {
    const api = `/api/class-materials/${encodeURIComponent(sessionId)}/lessons/${encodeURIComponent(card.dataset.lessonId)}/materials/${encodeURIComponent(card.dataset.materialId)}`;
    const open = card.querySelector('[data-open-material]');
    const complete = card.querySelector('[data-complete-material]');
    const label = card.querySelector('.offline-progress-label');
    const player = card.querySelector('.offline-player');
    open.addEventListener('click', async () => {
      const pdfTab = card.dataset.kind === 'pdf' ? window.open('about:blank', '_blank') : null;
      if (pdfTab) pdfTab.opener = null;
      open.disabled = true;
      const oldText = open.textContent;
      open.textContent = 'Opening...';
      try {
        const { url, kind } = await request(`${api}/access`, 'POST');
        if (kind === 'pdf') {
          if (pdfTab) pdfTab.location.replace(url);
          else {
            const link = document.createElement('a');
            link.href = url; link.target = '_blank'; link.rel = 'noopener noreferrer';
            link.textContent = 'Open PDF in a new tab';
            player.replaceChildren(link);
          }
        } else {
          player.replaceChildren();
          if (kind === 'video') {
            const frame = document.createElement('iframe');
            frame.src = url;
            frame.title = 'Private class video';
            frame.allow = 'autoplay; encrypted-media; picture-in-picture';
            frame.allowFullscreen = true;
            player.append(frame);
          } else {
            const audio = document.createElement('audio');
            audio.src = url;
            audio.controls = true;
            audio.addEventListener('pause', () => {
              request(`${api}/progress`, 'PUT', { positionSeconds: audio.currentTime }).catch(() => {});
            });
            audio.addEventListener('ended', () => {
              request(`${api}/progress`, 'PUT', { positionSeconds: audio.currentTime, completed: true }).then(() => {
                label.textContent = 'Completed'; complete.disabled = true; complete.textContent = 'Completed';
              }).catch(() => {});
            });
            player.append(audio);
          }
        }
        if (label.textContent.trim() === 'New') label.textContent = 'In progress';
      } catch (err) { if (pdfTab) pdfTab.close(); error(err.message); }
      finally { open.disabled = false; open.textContent = oldText; }
    });
    complete.addEventListener('click', async () => {
      complete.disabled = true;
      try {
        await request(`${api}/progress`, 'PUT', { positionSeconds: 0, completed: true });
        label.textContent = 'Completed';
        complete.textContent = 'Completed';
      } catch (err) { complete.disabled = false; error(err.message); }
    });
  });
})();
