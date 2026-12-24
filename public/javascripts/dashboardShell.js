(function () {
  async function refreshBadges() {
    try {
      const response = await fetch('/api/admin/dashboard/badges', { headers: { Accept: 'application/json' } });
      if (!response.ok || response.redirected) throw new Error('Unable to load notification counts.');
      const counts = await response.json();
      for (const key of ['pendingRegistrations', 'unansweredQuestions']) {
        const count = Number(counts[key]);
        if (!Number.isFinite(count)) continue;
        document.querySelectorAll(`[data-dashboard-badge="${key}"]`).forEach(element => {
          element.textContent = String(count);
          element.classList.toggle('d-none', count === 0);
        });
        document.querySelectorAll(`[data-dashboard-metric="${key}"]`).forEach(element => { element.textContent = String(count); });
      }
    } catch (error) {
      // A badge failure must not prevent working in the selected section.
      document.querySelectorAll('[data-dashboard-metric]').forEach(element => { element.textContent = 'Unavailable'; });
    }
  }
  window.DashboardShell = { refreshBadges };
  function init() {
    if (!document.querySelector('[data-dashboard-section]')) return;
    refreshBadges();
    window.addEventListener('pageshow', event => { if (event.persisted) refreshBadges(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshBadges(); });
  }
  if (document.readyState === 'complete') init();
  else window.addEventListener('load', init, { once: true });
})();
