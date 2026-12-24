(function () {
  window.createDashboardCollection = function (reload) {
    const form = document.getElementById('dashboardFilterForm');
    if (!form) return null;
    const previous = document.getElementById('dashboardPrevious');
    const next = document.getElementById('dashboardNext');
    const status = document.getElementById('dashboardResultCount');
    const label = document.getElementById('dashboardPageLabel');
    const error = document.getElementById('dashboardLoadError');
    let revision = 0;
    let pages = 1;
    let filters;

    function readLocation() {
      const params = new URLSearchParams(window.location.search);
      filters = { page: Math.max(1, Math.min(100000, parseInt(params.get('page'), 10) || 1)),
        q: (params.get('q') || '').slice(0, 100), status: params.get('status') || '', category: params.get('category') || '' };
      for (const key of ['q', 'status', 'category']) if (form.elements[key]) form.elements[key].value = filters[key];
    }

    function writeLocation(push) {
      const url = new URL(window.location.href);
      for (const [key, value] of Object.entries(filters)) {
        if (!value || (key === 'page' && value === 1)) url.searchParams.delete(key);
        else url.searchParams.set(key, String(value));
      }
      window.history[push ? 'pushState' : 'replaceState']({}, '', url);
    }

    async function refresh() {
      const current = ++revision;
      error.classList.add('d-none');
      status.textContent = 'Loading records...';
      previous.disabled = true;
      next.disabled = true;
      const list = document.querySelector('.dashboard-records');
      if (list) list.setAttribute('aria-busy', 'true');
      try { await reload(); } catch (failure) {
        if (current !== revision) return;
        error.textContent = failure.message || 'Unable to load records. Please try again.';
        error.classList.remove('d-none');
        status.textContent = 'Records unavailable. Apply the filters again to retry.';
        if (list) list.replaceChildren();
      } finally {
        if (current === revision && list) list.removeAttribute('aria-busy');
      }
    }

    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = new FormData(form);
      filters = { page: 1, q: String(values.get('q') || '').trim().slice(0, 100),
        status: String(values.get('status') || ''), category: String(values.get('category') || '') };
      writeLocation(true);
      refresh();
    });
    document.getElementById('dashboardReset').addEventListener('click', () => {
      filters = { page: 1, q: '', status: '', category: '' };
      form.reset();
      writeLocation(true);
      refresh();
    });
    function changePage(delta) {
      filters.page = Math.min(pages, Math.max(1, filters.page + delta));
      writeLocation(true);
      refresh();
    }
    previous.addEventListener('click', () => changePage(-1));
    next.addEventListener('click', () => changePage(1));
    window.addEventListener('popstate', () => { readLocation(); refresh(); });
    window.addEventListener('pageshow', event => { if (event.persisted) { readLocation(); refresh(); } });
    readLocation();
    return {
      refresh,
      revision: () => revision,
      filters: () => ({ ...filters }),
      url(base) {
        const params = new URLSearchParams({ page: String(filters.page), limit: '20' });
        for (const key of ['q', 'status', 'category']) if (filters[key]) params.set(key, filters[key]);
        return `${base}?${params}`;
      },
      update(pagination) {
        if (!pagination) { status.textContent = ''; return; }
        pages = pagination.pages;
        filters.page = pagination.page;
        writeLocation(false);
        previous.disabled = filters.page <= 1;
        next.disabled = filters.page >= pages;
        label.textContent = `Page ${filters.page} of ${pages}`;
        const from = pagination.total ? (filters.page - 1) * pagination.limit + 1 : 0;
        status.textContent = `${from}-${Math.min(filters.page * pagination.limit, pagination.total)} of ${pagination.total} records`;
      },
    };
  };
})();
