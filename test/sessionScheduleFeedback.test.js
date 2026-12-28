const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const pug = require('pug');
const { dashboardLocals } = require('../utils/dashboardSections');
const fs = require('node:fs');
const createFeedback = require('../public/javascripts/sessionScheduleFeedback');

function fixture(t) {
  const dom = new JSDOM(`<div id="modal"><form>
    <input name="title" value="Unsaved title"><input name="price" value="50">
    <input id="time" type="time" value="09:00">
    <select id="frequency"><option value="weekly">Weekly</option><option value="daily">Daily</option></select>
    <input id="day" type="checkbox" value="1" checked>
    <input id="day3" type="checkbox" value="3">
    <input id="time1" type="time" data-day-time="1" value="09:00">
    <input id="time3" type="time" data-day-time="3" value="14:00">
    <p id="feedback" class="d-none"></p>
    <div id="panel" class="d-none" role="alert" tabindex="-1"></div>
    <button type="submit">Save Session</button>
  </form></div>`);
  t.after(() => dom.window.close());
  const document = dom.window.document;
  const form = document.querySelector('form');
  const panel = document.getElementById('panel');
  const timeInput = document.getElementById('time');
  const modal = document.getElementById('modal');
  const feedback = document.getElementById('feedback');
  const api = createFeedback({ form, panel, timeInput, modal, feedback,
    frequencyInput: document.getElementById('frequency'),
    weekDayInputs: [document.getElementById('day'), document.getElementById('day3')],
    dayTimeInputs: [document.getElementById('time1'), document.getElementById('time3')] });
  const error = { payload: {
    code: 'SESSION_SCHEDULE_CONFLICT',
    conflicts: [{ title: '<img src=x onerror=alert(1)>', scheduleLabel: 'Mon, 9:00 AM - 10:00 AM' }],
    suggestions: [{ startTime: '10:00', label: 'Mon, 10:00 AM - 11:00 AM' }],
  } };
  return { dom, document, form, panel, timeInput, feedback, modal, api, error };
}

test('conflict feedback is accessible, escapes titles, and preserves the form', t => {
  const { api, error, panel, form, document } = fixture(t);
  assert.equal(api.show(error), true);
  assert.equal(panel.classList.contains('d-none'), false);
  assert.equal(panel.querySelector('img'), null);
  assert.match(panel.textContent, /<img src=x/);
  assert.equal(document.activeElement, panel);
  assert.equal(form.elements.title.value, 'Unsaved title');
  assert.equal(form.elements.price.value, '50');
  assert.equal(panel.querySelector('button').type, 'button');
  assert.equal(panel.querySelector('button').hasAttribute('data-no-loading'), true);
});

test('choosing a suggestion changes only time and never auto-submits', t => {
  const { api, error, panel, form, timeInput, feedback } = fixture(t);
  let submissions = 0;
  form.addEventListener('submit', event => { event.preventDefault(); submissions += 1; });
  api.show(error);
  panel.querySelector('button').click();
  assert.equal(timeInput.value, '10:00');
  assert.equal(form.elements.title.value, 'Unsaved title');
  assert.equal(submissions, 0);
  assert.equal(panel.classList.contains('d-none'), true);
  assert.match(feedback.textContent, /availability will be rechecked/);
});

test('a per-day suggestion changes the conflicting weekday without changing the other time', t => {
  const { api, error, panel, document } = fixture(t);
  document.getElementById('day3').checked = true;
  error.payload.suggestions = [{ dayTimes: [{ day: 1, time: '10:00' }, { day: 3, time: '14:00' }],
    label: 'Mon 10:00; Wed 14:00' }];
  api.show(error);
  panel.querySelector('button').click();
  assert.equal(document.getElementById('time1').value, '10:00');
  assert.equal(document.getElementById('time3').value, '14:00');
  assert.equal(panel.classList.contains('d-none'), true);
});

test('schedule edits, form reset, and modal close clear stale choices', t => {
  const { api, error, panel, form, modal, dom } = fixture(t);
  for (const [target, event] of [[form, 'input'], [form, 'change'], [form, 'reset'], [modal, 'hidden.bs.modal'], [modal, 'show.bs.modal']]) {
    api.show(error);
    target.dispatchEvent(new dom.window.Event(event));
    assert.equal(panel.classList.contains('d-none'), true);
    assert.equal(panel.children.length, 0);
  }
});

test('a full timetable still offers manual time/day changes', t => {
  const { api, error, panel, document } = fixture(t);
  error.payload.suggestions = [];
  api.show(error);
  assert.match(panel.textContent, /No alternative start time/);
  const buttons = panel.querySelectorAll('button');
  assert.equal(buttons.length, 2);
  buttons[1].click();
  assert.equal(document.activeElement.id, 'day');
  document.getElementById('frequency').value = 'daily';
  buttons[1].click();
  assert.equal(document.activeElement.id, 'frequency');
});

test('non-conflict errors fall through to the normal error feedback', t => {
  const { api } = fixture(t);
  assert.equal(api.show(new Error('Network error')), false);
});

test('late conflict responses cannot reopen choices after a form edit or modal close', t => {
  const { api, error, panel, timeInput, modal, dom } = fixture(t);
  const requestRevision = api.revision();
  timeInput.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  assert.equal(api.show(error, requestRevision), true);
  assert.equal(panel.classList.contains('d-none'), true);
  const nextRevision = api.revision();
  modal.dispatchEvent(new dom.window.Event('hidden.bs.modal'));
  api.show(error, nextRevision);
  assert.equal(panel.classList.contains('d-none'), true);
});

test('dashboard template renders both panels and loads the helper before the dashboard', () => {
  const html = pug.renderFile('views/admin_dashboard.pug', {
      ...dashboardLocals('sessions'), dashboardPanel: 'sessions',
    title: 'Dashboard', seo: {}, siteUrl: 'https://example.test', canonicalUrl: '', currentUrl: '',
    isLoggedIn: true, admin: { username: 'Admin' }, user: null, unreadMessages: 0, navMessages: [],
  });
  assert.match(html, /id="classSessionConflicts"/);
  assert.match(html, /id="classSessionEditConflicts"/);
  assert.ok(html.indexOf('/javascripts/sessionScheduleFeedback.js') < html.indexOf('/javascripts/adminDashboard.js'));
});

for (const mode of ['create', 'edit']) {
  test(`complete dashboard ${mode} flow displays conflicts, resets loading and resubmits the suggested time`, async t => {
    const html = pug.renderFile('views/admin_dashboard.pug', {
      ...dashboardLocals('sessions'), dashboardPanel: 'sessions',
      title: 'Dashboard', seo: {}, siteUrl: 'https://example.test', canonicalUrl: '', currentUrl: '',
      isLoggedIn: true, admin: { username: 'Admin' }, user: null, unreadMessages: 0, navMessages: [],
    });
    const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard' });
    t.after(() => dom.window.close());
    const window = dom.window;
    const document = window.document;
    const requests = [];
    let resolveRequest;
    const adminId = '111111111111111111111111';
    window.fetch = async (url, options = {}) => {
      if (options.method === 'POST' || options.method === 'PUT') {
        requests.push({ url, method: options.method, body: JSON.parse(options.body) });
        return new Promise(resolve => { resolveRequest = resolve; });
      }
      return { ok: true, json: async () => url === '/api/admin/admins'
        ? { admins: [{ _id: adminId, username: 'Admin' }] }
        : {} };
    };
    window.bootstrap = { Modal: { getOrCreateInstance: element => ({
      show() { element.dispatchEvent(new window.Event('show.bs.modal')); },
      hide() { element.dispatchEvent(new window.Event('hidden.bs.modal')); },
    }) } };
    if (document.readyState !== 'complete') {
      await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
    }
    window.eval(fs.readFileSync('public/javascripts/dashboardCollection.js', 'utf8'));
    window.eval(fs.readFileSync('public/javascripts/sessionScheduleFeedback.js', 'utf8'));
    window.eval(fs.readFileSync('public/javascripts/adminDashboard.js', 'utf8'));
    await new Promise(resolve => setImmediate(resolve));
    const prefix = mode === 'edit' ? 'classSessionEdit' : 'classSession';
    const form = document.getElementById(`${prefix}Form`);
    const fields = { Title: 'My unsaved title', Price: '50', AccessDurationDays: '30',
      AlertAdmin: adminId, StartDate: '2026-12-28', StartTime: '09:00', DurationMinutes: '60', Frequency: 'weekly' };
    for (const [suffix, value] of Object.entries(fields)) document.getElementById(prefix + suffix).value = value;
    document.querySelector(`#${prefix}Instructors input`).checked = true;
    document.getElementById(`${prefix}WeekDay1`).checked = true;
    if (mode === 'edit') document.getElementById('classSessionEditId').value = '222222222222222222222222';
    const button = form.querySelector('button[type="submit"]');
    const originalLabel = button.textContent;
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(button.disabled, true);
    assert.equal(button.getAttribute('aria-busy'), 'true');
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(requests.length, 1, 'Repeated submission must not cause a second request');
    resolveRequest({ ok: false, status: 409, json: async () => ({
      error: 'Schedule conflict', code: 'SESSION_SCHEDULE_CONFLICT',
      conflicts: [{ title: 'Reserved class', scheduleLabel: 'Mon, 9:00 AM - 10:00 AM' }],
      suggestions: [{ startTime: '10:00', label: 'Mon, 10:00 AM - 11:00 AM' }],
    }) });
    await new Promise(resolve => setImmediate(resolve));
    const panel = document.getElementById(`${prefix}Conflicts`);
    assert.equal(panel.classList.contains('d-none'), false);
    assert.match(panel.textContent, /Reserved class/);
    assert.equal(document.getElementById(`${prefix}Title`).value, 'My unsaved title');
    assert.equal(button.disabled, false);
    assert.equal(button.classList.contains('is-loading'), false);
    assert.equal(button.textContent, originalLabel);
    panel.querySelector('button').click();
    assert.equal(document.getElementById(`${prefix}StartTime`).value, '10:00');
    form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
    assert.equal(requests.length, 2);
    assert.equal(requests[1].body.scheduleStartTime, '10:00');
    assert.deepEqual(requests[1].body.instructorIds, [adminId]);
    assert.equal(requests[1].method, mode === 'edit' ? 'PUT' : 'POST');
    resolveRequest({ ok: true, status: mode === 'edit' ? 200 : 201, json: async () => ({}) });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(button.disabled, false);
    assert.equal(panel.classList.contains('d-none'), true);
    assert.match(document.getElementById('classFeedback').textContent, /successfully/);
  });
}

test('dashboard Edit restores assigned teachers separately from the approval admin and submits multiple instructors', async t => {
  const approvalAdmin = '111111111111111111111111';
  const teacher = '222222222222222222222222';
  const classId = '333333333333333333333333';
  const html = pug.renderFile('views/admin_dashboard.pug', {
      ...dashboardLocals('sessions'), dashboardPanel: 'sessions',
    title: 'Dashboard', isLoggedIn: true, admin: { username: 'Admin' }, unreadMessages: 0, navMessages: [],
  });
  const dom = new JSDOM(html, { runScripts: 'outside-only', url: 'https://example.test/dashboard' });
  t.after(() => dom.window.close());
  const { window } = dom;
  const { document } = window;
  let submitted;
  window.fetch = async (url, options = {}) => {
    if (options.method === 'PUT') submitted = JSON.parse(options.body);
    const data = url === '/api/admin/admins'
      ? { admins: [{ _id: approvalAdmin, username: 'Approver' }, { _id: teacher, username: 'Teacher <script>' }] }
      : url.startsWith('/api/admin/class-sessions') ? {
        timeZone: 'Africa/Accra',
        classSessions: [{ _id: classId, title: 'Quran Studies', price: 50, accessDurationDays: 30,
          registrationAlertAdmin: { _id: approvalAdmin, username: 'Approver' },
          instructors: [{ _id: teacher, username: 'Teacher <script>' }],
          schedule: { startDate: new Date(2026, 11, 28), startTime: '09:00', frequency: 'weekly', durationMinutes: 60,
            weekDays: [1, 3], dayTimes: [{ day: 1, time: '09:00' }, { day: 3, time: '14:30' }] } }],
      } : {};
    return { ok: true, json: async () => data };
  };
  window.bootstrap = { Modal: { getOrCreateInstance: element => ({
    show() { element.dispatchEvent(new window.Event('show.bs.modal')); },
    hide() { element.dispatchEvent(new window.Event('hidden.bs.modal')); },
  }) } };
  if (document.readyState !== 'complete') await new Promise(resolve => window.addEventListener('load', resolve, { once: true }));
  window.eval(fs.readFileSync('public/javascripts/dashboardCollection.js', 'utf8'));
    window.eval(fs.readFileSync('public/javascripts/sessionScheduleFeedback.js', 'utf8'));
  window.eval(fs.readFileSync('public/javascripts/adminDashboard.js', 'utf8'));
  await new Promise(resolve => setImmediate(resolve));
  document.querySelector('[data-action="edit-class-session"]').click();
  const container = document.getElementById('classSessionEditInstructors');
  assert.equal(container.querySelector(`input[value="${teacher}"]`).checked, true);
  assert.equal(container.querySelector(`input[value="${approvalAdmin}"]`).checked, false);
  assert.equal(container.querySelectorAll('script').length, 0);
  assert.equal(container.parentElement.querySelector('summary').textContent, '1 instructor selected');
  assert.equal(document.getElementById('classSessionEditAlertAdmin').value, approvalAdmin);
  assert.equal(document.querySelector('#classSessionEditWeekDaysGroup [data-day-time="1"]').value, '09:00');
  assert.equal(document.querySelector('#classSessionEditWeekDaysGroup [data-day-time="3"]').value, '14:30');
  assert.equal(document.querySelector('#classSessionEditWeekDaysGroup [data-day-time="3"]').disabled, false);
  assert.match(document.querySelector('[data-session-timezone]').textContent, /Africa\/Accra/);
  container.querySelector(`input[value="${approvalAdmin}"]`).click();
  assert.equal(container.parentElement.querySelector('summary').textContent, '2 instructors selected');
  document.getElementById('classSessionEditForm').dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(submitted.instructorIds, [approvalAdmin, teacher]);
  assert.equal(submitted.registrationAlertAdminId, approvalAdmin);
  assert.deepEqual(submitted.dayTimes, [{ day: 1, time: '09:00' }, { day: 3, time: '14:30' }]);
});
