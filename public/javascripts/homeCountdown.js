(function () {
  const FALLBACK_ROTATION_INTERVAL_MS = 10 * 60 * 1000;

  function initHomeCountdown() {
    const countdownElement = document.getElementById('liveStreamCountdown');
    const noteElement = document.getElementById('liveStreamNote');
    const liveStreamFrame = document.getElementById('liveStreamFrame');
    const playerElement = document.getElementById('liveStreamPlayer');
    const posterElement = document.getElementById('fallbackVideoPoster');
    const shadeElement = document.getElementById('fallbackVideoShade');
    const titleElement = document.getElementById('fallbackVideoTitle');
    const playButton = document.getElementById('fallbackVideoPlay');
    const backButton = document.getElementById('fallbackVideoBack');
    const modeBadge = document.getElementById('liveVideoMode');

    if (!countdownElement || !playerElement || !liveStreamFrame) {
      return;
    }

    const startAtRaw = (countdownElement.dataset.startAt || '').trim();
    const parsedDate = startAtRaw ? new Date(startAtRaw) : null;
    const targetDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;
    const note = noteElement ? (noteElement.dataset.note || '').trim() : '';
    let fallbackVideos = [];
    try {
      fallbackVideos = JSON.parse(playerElement.dataset.fallbackVideos || '[]');
    } catch (error) {
      fallbackVideos = [];
    }

    let fallbackIndex = 0;
    let fallbackPlaying = false;
    let isLiveNow = countdownElement.dataset.isLive === 'true';
    let statusUnavailable = countdownElement.dataset.statusAvailable === 'false';
    let livePollingTimer = null;
    let isRefreshingLiveStream = false;
    let isRefreshingFallbacks = false;
    let hasTriggeredAutoplay = false;
    let lastFallbackRefreshAt = Date.now();

    function updateNote() {
      if (noteElement) {
        noteElement.textContent = targetDate && note
          ? `${isLiveNow ? 'Live video' : 'Incoming live video'}: ${note}`
          : '';
      }
    }

    function updateFallbackPreview() {
      const video = fallbackVideos[fallbackIndex];
      if (!video) {
        return;
      }
      if (posterElement) {
        posterElement.src = video.thumbnailUrl;
      }
      if (titleElement) {
        titleElement.textContent = video.title;
      }
    }

    function setMode(isLive) {
      if (!modeBadge) {
        return;
      }
      modeBadge.textContent = isLive ? 'Live now' : 'Recorded video';
      modeBadge.classList.toggle('is-live', isLive);
    }

    function showFallback() {
      isLiveNow = false;
      fallbackPlaying = false;
      hasTriggeredAutoplay = false;
      liveStreamFrame.removeAttribute('src');
      liveStreamFrame.title = 'Recorded video player';
      liveStreamFrame.classList.add('d-none');
      if (posterElement) {
        posterElement.classList.remove('d-none');
      }
      if (shadeElement) {
        shadeElement.classList.remove('d-none');
      }
      if (backButton) {
        backButton.classList.add('d-none');
      }
      setMode(false);
      updateNote();
      updateFallbackPreview();
    }

    function showLive(source) {
      isLiveNow = true;
      fallbackPlaying = false;
      if (posterElement) {
        posterElement.classList.add('d-none');
      }
      if (shadeElement) {
        shadeElement.classList.add('d-none');
      }
      if (backButton) {
        backButton.classList.add('d-none');
      }
      liveStreamFrame.classList.remove('d-none');
      liveStreamFrame.title = 'Live stream player';
      setMode(true);
      updateNote();

      const url = new URL(source, window.location.origin);
      url.searchParams.set('autoplay', '1');
      url.searchParams.set('mute', '1');
      url.searchParams.set('playsinline', '1');
      const autoplayUrl = url.toString();
      if (liveStreamFrame.src !== autoplayUrl || !hasTriggeredAutoplay) {
        liveStreamFrame.src = autoplayUrl;
      }
      hasTriggeredAutoplay = true;
    }

    function playFallback() {
      const video = fallbackVideos[fallbackIndex];
      if (!video || isLiveNow) {
        return;
      }
      fallbackPlaying = true;
      if (posterElement) {
        posterElement.classList.add('d-none');
      }
      if (shadeElement) {
        shadeElement.classList.add('d-none');
      }
      if (backButton) {
        backButton.classList.remove('d-none');
      }
      liveStreamFrame.classList.remove('d-none');
      liveStreamFrame.title = 'Recorded video player';
      const url = new URL(video.embedUrl, window.location.origin);
      url.searchParams.set('autoplay', '1');
      url.searchParams.set('playsinline', '1');
      liveStreamFrame.src = url.toString();
    }

    async function refreshFallbackLibrary() {
      if (isRefreshingFallbacks) {
        return;
      }
      isRefreshingFallbacks = true;
      lastFallbackRefreshAt = Date.now();
      try {
        const response = await fetch('/api/home-fallback-videos', {
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
          return;
        }
        const payload = await response.json();
        if (!payload || !Array.isArray(payload.videos) || !payload.videos.length) {
          return;
        }
        fallbackVideos = payload.videos;
        fallbackIndex = 0;
        if (!isLiveNow && !fallbackPlaying) {
          updateFallbackPreview();
        }
      } catch (error) {
        // Keep the current recordings if the library refresh fails.
      } finally {
        isRefreshingFallbacks = false;
      }
    }

    function rotateFallback() {
      if (isLiveNow || fallbackPlaying || !fallbackVideos.length) {
        return;
      }
      if (fallbackVideos.length > 1) {
        fallbackIndex = (fallbackIndex + 1) % fallbackVideos.length;
        updateFallbackPreview();
      }
      const reachedEnd = fallbackVideos.length === 1 || fallbackIndex === 0;
      if (reachedEnd && Date.now() - lastFallbackRefreshAt >= 5 * 60 * 1000) {
        refreshFallbackLibrary();
      }
    }

    if (playButton) {
      playButton.addEventListener('click', playFallback);
    }
    if (backButton) {
      backButton.addEventListener('click', showFallback);
    }
    function stopLiveRefreshPolling() {
      if (livePollingTimer) {
        window.clearInterval(livePollingTimer);
        livePollingTimer = null;
      }
    }

    async function refreshLiveStreamSource() {
      if (isRefreshingLiveStream) {
        return;
      }
      isRefreshingLiveStream = true;
      try {
        const response = await fetch('/api/live-stream/current', {
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) {
          return;
        }
        const payload = await response.json();
        if (payload && payload.statusAvailable === false) {
          statusUnavailable = true;
          renderCountdown();
          return;
        }
        statusUnavailable = false;
        if (payload && payload.isLive && payload.liveVideoUrl) {
          showLive(String(payload.liveVideoUrl));
        } else if (isLiveNow) {
          showFallback();
        }
        renderCountdown();
        if (!isLiveNow && (!targetDate || targetDate.getTime() > Date.now())) {
          stopLiveRefreshPolling();
        }
      } catch (error) {
        // Keep the last known video when the status check fails.
      } finally {
        isRefreshingLiveStream = false;
      }
    }

    function startLiveRefreshPolling() {
      if (livePollingTimer) {
        return;
      }
      refreshLiveStreamSource();
      livePollingTimer = window.setInterval(refreshLiveStreamSource, 10000);
    }

    function renderCountdown() {
      if (isLiveNow) {
        countdownElement.textContent = 'Live video is now streaming.';
        return;
      }
      if (!targetDate) {
        countdownElement.textContent = statusUnavailable
          ? 'Live status temporarily unavailable. Showing a recorded video.'
          : 'No incoming live video for the moment';
        return;
      }
      const diff = targetDate.getTime() - Date.now();
      if (diff <= 0) {
        countdownElement.textContent = statusUnavailable
          ? 'Could not confirm live status. Showing a recorded video.'
          : 'The scheduled live video has not started yet. Watch a recording while you wait.';
        startLiveRefreshPolling();
        return;
      }
      const totalSeconds = Math.floor(diff / 1000);
      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;
      const timeLeft = `${hours}h ${minutes}m ${seconds}s`;
      countdownElement.textContent = days > 0 ? `Starts in ${days}d ${timeLeft}` : `Starts in ${timeLeft}`;
    }

    updateNote();
    updateFallbackPreview();
    renderCountdown();
    if (isLiveNow || statusUnavailable) {
      startLiveRefreshPolling();
    }
    window.setInterval(rotateFallback, FALLBACK_ROTATION_INTERVAL_MS);
    if (targetDate) {
      window.setInterval(renderCountdown, 1000);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHomeCountdown);
  } else {
    initHomeCountdown();
  }
})();
