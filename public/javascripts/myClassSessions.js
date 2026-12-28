(function () {
  function initMyClassSessionCountdown() {
    const countdownElements = Array.from(document.querySelectorAll('[data-countdown-target]'));
    if (!countdownElements.length) {
      return;
    }

    function formatRemaining(ms) {
      if (ms <= 0) {
        return 'Starting soon';
      }

      const totalSeconds = Math.floor(ms / 1000);
      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;

      const units = [];
      if (days > 0) {
        units.push(`${days}d`);
      }
      units.push(`${String(hours).padStart(2, '0')}h`);
      units.push(`${String(minutes).padStart(2, '0')}m`);
      units.push(`${String(seconds).padStart(2, '0')}s`);
      return units.join(' ');
    }

    function parseWeekDays(rawValue) {
      return String(rawValue || '')
        .split(',')
        .map((item) => Number(item.trim()))
        .filter((item) => Number.isInteger(item) && item >= 0 && item <= 6);
    }

    function parseDayTimes(rawValue) {
      try {
        const items = JSON.parse(rawValue || '[]');
        return new Map((Array.isArray(items) ? items : [])
          .filter(item => item && Number.isInteger(item.day) && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.time))
          .map(item => [item.day, item.time]));
      } catch (_) { return new Map(); }
    }

    function buildDateWithTime(baseDate, timeValue) {
      const parts = String(timeValue || '').split(':');
      const hour = Number(parts[0]);
      const minute = Number(parts[1]);
      // Class times are configured in Africa/Accra (UTC year-round), not the viewer's timezone.
      return new Date(Date.UTC(
        baseDate.getUTCFullYear(),
        baseDate.getUTCMonth(),
        baseDate.getUTCDate(),
        Number.isFinite(hour) ? hour : 0,
        Number.isFinite(minute) ? minute : 0,
        0,
        0
      ));
    }

    function getNextOccurrence(element, nowDate) {
      const frequency = String(element.getAttribute('data-schedule-frequency') || 'weekly').toLowerCase();
      const startTime = element.getAttribute('data-schedule-start-time') || '18:00';
      const startDateRaw = element.getAttribute('data-schedule-start-date') || '';
      const startDate = startDateRaw ? new Date(startDateRaw) : null;
      const normalizedStartDate = startDate && !Number.isNaN(startDate.getTime())
        ? new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()))
        : new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate()));
      const anchorDateTime = buildDateWithTime(normalizedStartDate, startTime);

      if (frequency === 'daily') {
        let candidate = buildDateWithTime(new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate())), startTime);
        if (candidate < anchorDateTime) {
          candidate = new Date(anchorDateTime.getTime());
        }
        while (candidate <= nowDate) {
          candidate = buildDateWithTime(new Date(Date.UTC(candidate.getUTCFullYear(), candidate.getUTCMonth(), candidate.getUTCDate() + 1)), startTime);
        }
        return candidate;
      }

      const weekDays = parseWeekDays(element.getAttribute('data-schedule-week-days'));
      const dayTimes = parseDayTimes(element.getAttribute('data-schedule-day-times'));
      const selectedWeekDays = weekDays.length ? weekDays : [normalizedStartDate.getUTCDay()];
      for (let offset = 0; offset <= 21; offset += 1) {
        const dayCandidate = new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate() + offset));
        if (!selectedWeekDays.includes(dayCandidate.getUTCDay())) {
          continue;
        }
        const candidate = buildDateWithTime(dayCandidate, dayTimes.get(dayCandidate.getUTCDay()) || startTime);
        if (dayCandidate < normalizedStartDate) {
          continue;
        }
        if (candidate <= nowDate) {
          continue;
        }
        return candidate;
      }

      return null;
    }

    function updateAll() {
      const nowDate = new Date();
      const now = nowDate.getTime();
      countdownElements.forEach((element) => {
        const computedNext = getNextOccurrence(element, nowDate);
        const fallbackTarget = new Date(element.getAttribute('data-countdown-target') || '').getTime();
        const target = computedNext ? computedNext.getTime() : fallbackTarget;
        if (Number.isNaN(target)) {
          element.textContent = 'Invalid schedule';
          return;
        }

        const delta = target - now;
        element.textContent = formatRemaining(delta);
      });
    }

    updateAll();
    window.setInterval(updateAll, 1000);
  }

  if (document.readyState === 'complete') {
    initMyClassSessionCountdown();
  } else {
    window.addEventListener('load', initMyClassSessionCountdown, { once: true });
  }
})();
