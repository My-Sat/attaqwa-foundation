(function () {
  function initAdminDashboard() {
    const categoryList = document.getElementById('categoryList');
    const videoList = document.getElementById('videoList');
    const adminList = document.getElementById('adminList');
    const questionList = document.getElementById('questionList');
    const answerQuestionsBtn = document.getElementById('answerQuestionsBtn');
    const articleList = document.getElementById('articleList');
    const classList = document.getElementById('classList');
    const liveClassStatusElement = document.getElementById('liveClassStatus');
    const endLiveClassBtn = document.getElementById('endLiveClassBtn');
    const joinLiveClassBtn = document.getElementById('joinLiveClassBtn');
    const liveStreamScheduleStatusElement = document.getElementById('liveStreamScheduleStatus');
    const clearLiveStreamScheduleBtn = document.getElementById('clearLiveStreamScheduleBtn');

    const root = document.querySelector('[data-dashboard-panel]');
    if (!root) return;
    const section = root.dataset.dashboardPanel;

    const categoryFilter = document.getElementById('videoCategoryFilter');
    const categorySelect = document.getElementById('videoCategory');
    const categoryForm = document.getElementById('categoryForm');
    const categoryEditForm = document.getElementById('categoryEditForm');
    const categoryEditId = document.getElementById('categoryEditId');
    const categoryEditTitle = document.getElementById('categoryEditTitle');
    const videoForm = document.getElementById('videoForm');
    const classSessionForm = document.getElementById('classSessionForm');
    const classSessionTitle = document.getElementById('classSessionTitle');
    const classSessionPrice = document.getElementById('classSessionPrice');
    const classSessionAccessDurationDays = document.getElementById('classSessionAccessDurationDays');
    const classSessionAlertAdmin = document.getElementById('classSessionAlertAdmin');
    const classSessionInstructors = document.getElementById('classSessionInstructors');
    const classSessionStartDate = document.getElementById('classSessionStartDate');
    const classSessionStartTime = document.getElementById('classSessionStartTime');
    const classSessionDurationMinutes = document.getElementById('classSessionDurationMinutes');
    const classSessionFrequency = document.getElementById('classSessionFrequency');
    const classSessionDailyTimeGroup = document.getElementById('classSessionDailyTimeGroup');
    const classSessionWeekDaysGroup = document.getElementById('classSessionWeekDaysGroup');
    const classSessionWeekDayInputs = classSessionWeekDaysGroup
      ? Array.from(classSessionWeekDaysGroup.querySelectorAll('input[name="weekDays"]'))
      : [];
    const classSessionDayTimeInputs = classSessionWeekDaysGroup
      ? Array.from(classSessionWeekDaysGroup.querySelectorAll('[data-day-time]')) : [];
    const classSessionEditForm = document.getElementById('classSessionEditForm');
    const classSessionEditId = document.getElementById('classSessionEditId');
    const classSessionEditTitle = document.getElementById('classSessionEditTitle');
    const classSessionEditPrice = document.getElementById('classSessionEditPrice');
    const classSessionEditAccessDurationDays = document.getElementById('classSessionEditAccessDurationDays');
    const classSessionEditAlertAdmin = document.getElementById('classSessionEditAlertAdmin');
    const classSessionEditInstructors = document.getElementById('classSessionEditInstructors');
    const classSessionEditStartDate = document.getElementById('classSessionEditStartDate');
    const classSessionEditStartTime = document.getElementById('classSessionEditStartTime');
    const classSessionEditDurationMinutes = document.getElementById('classSessionEditDurationMinutes');
    const classSessionEditFrequency = document.getElementById('classSessionEditFrequency');
    const classSessionEditDailyTimeGroup = document.getElementById('classSessionEditDailyTimeGroup');
    const classSessionEditWeekDaysGroup = document.getElementById('classSessionEditWeekDaysGroup');
    const classSessionEditWeekDayInputs = classSessionEditWeekDaysGroup
      ? Array.from(classSessionEditWeekDaysGroup.querySelectorAll('input[name="weekDays"]'))
      : [];
    const classSessionEditDayTimeInputs = classSessionEditWeekDaysGroup
      ? Array.from(classSessionEditWeekDaysGroup.querySelectorAll('[data-day-time]')) : [];
    const liveStreamScheduleForm = document.getElementById('liveStreamScheduleForm');
    const liveStreamStartsAt = document.getElementById('liveStreamStartsAt');
    const liveStreamNote = document.getElementById('liveStreamNote');
    const classSessionUsersTitle = document.getElementById('classSessionUsersTitle');
    const classSessionUsersList = document.getElementById('classSessionUsersList');
    const videoPreviewFrame = document.getElementById('videoPreviewFrame');
    const videoPreviewTitle = document.getElementById('videoPreviewTitle');
    const questionAnswerForm = document.getElementById('questionAnswerForm');
    const questionAnswerId = document.getElementById('questionAnswerId');
    const questionAnswerSelect = document.getElementById('questionAnswerSelect');
    const questionAnswerSelectHint = document.getElementById('questionAnswerSelectHint');
    const questionAnswerText = document.getElementById('questionAnswerText');
    const questionAnswerInput = document.getElementById('questionAnswerInput');

    const adminFeedback = document.getElementById('adminFeedback');
    const questionFeedback = document.getElementById('questionFeedback');
    const articleFeedback = document.getElementById('articleFeedback');
    const classFeedback = document.getElementById('classFeedback');
    const categoryFeedback = document.getElementById('categoryFeedback');
    const videoFeedback = document.getElementById('videoFeedback');

    const categoryModalFeedback = document.getElementById('categoryModalFeedback');
    const categoryEditModalFeedback = document.getElementById('categoryEditModalFeedback');
    const videoModalFeedback = document.getElementById('videoModalFeedback');
    const classSessionModalFeedback = document.getElementById('classSessionModalFeedback');
    const classSessionEditModalFeedback = document.getElementById('classSessionEditModalFeedback');
    const liveStreamScheduleModalFeedback = document.getElementById('liveStreamScheduleModalFeedback');
    const questionAnswerModalFeedback = document.getElementById('questionAnswerModalFeedback');
    const deleteConfirmModalLabel = document.getElementById('deleteConfirmModalLabel');
    const deleteConfirmMessage = document.getElementById('deleteConfirmMessage');
    const deleteConfirmButton = document.getElementById('deleteConfirmButton');
    const categoryModalElement = document.getElementById('categoryModal');
    const categoryEditModalElement = document.getElementById('categoryEditModal');
    const videoModalElement = document.getElementById('videoModal');
    const classSessionModalElement = document.getElementById('classSessionModal');
    const classSessionEditModalElement = document.getElementById('classSessionEditModal');
    const liveStreamScheduleModalElement = document.getElementById('liveStreamScheduleModal');
    const classSessionUsersModalElement = document.getElementById('classSessionUsersModal');
    const videoPreviewModalElement = document.getElementById('videoPreviewModal');
    const questionAnswerModalElement = document.getElementById('questionAnswerModal');
    const deleteConfirmModalElement = document.getElementById('deleteConfirmModal');

    const sessionCreateFeedback = window.createSessionScheduleFeedback({
      form: classSessionForm,
      panel: document.getElementById('classSessionConflicts'),
      feedback: classSessionModalFeedback,
      timeInput: classSessionStartTime,
      frequencyInput: classSessionFrequency,
      weekDayInputs: classSessionWeekDayInputs,
      dayTimeInputs: classSessionDayTimeInputs,
      modal: classSessionModalElement,
    });
    const sessionEditFeedback = window.createSessionScheduleFeedback({
      form: classSessionEditForm,
      panel: document.getElementById('classSessionEditConflicts'),
      feedback: classSessionEditModalFeedback,
      timeInput: classSessionEditStartTime,
      frequencyInput: classSessionEditFrequency,
      weekDayInputs: classSessionEditWeekDayInputs,
      dayTimeInputs: classSessionEditDayTimeInputs,
      modal: classSessionEditModalElement,
    });

    const hasBootstrapModal = Boolean(window.bootstrap && window.bootstrap.Modal);
    const categoryModal = hasBootstrapModal && categoryModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(categoryModalElement)
      : null;
    const categoryEditModal = hasBootstrapModal && categoryEditModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(categoryEditModalElement)
      : null;
    const videoModal = hasBootstrapModal && videoModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(videoModalElement)
      : null;
    const classSessionModal = hasBootstrapModal && classSessionModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(classSessionModalElement)
      : null;
    const classSessionEditModal = hasBootstrapModal && classSessionEditModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(classSessionEditModalElement)
      : null;
    const liveStreamScheduleModal = hasBootstrapModal && liveStreamScheduleModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(liveStreamScheduleModalElement)
      : null;
    const classSessionUsersModal = hasBootstrapModal && classSessionUsersModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(classSessionUsersModalElement)
      : null;
    const videoPreviewModal = hasBootstrapModal && videoPreviewModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(videoPreviewModalElement)
      : null;
    const questionAnswerModal = hasBootstrapModal && questionAnswerModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(questionAnswerModalElement)
      : null;
    const deleteConfirmModal = hasBootstrapModal && deleteConfirmModalElement
      ? window.bootstrap.Modal.getOrCreateInstance(deleteConfirmModalElement)
      : null;

    const state = {
      categories: [],
      videos: [],
      admins: [],
      questions: [],
      answerQueue: [],
      articles: [],
      classSessions: [],
      liveClassStatus: {
        isLive: false,
        activeSession: null,
        startedAt: null,
      },
      liveStreamSchedule: {
        startsAt: null,
        note: '',
        updatedAt: null,
      },
      activeCategory: '',
    };

    const collection = window.createDashboardCollection ? window.createDashboardCollection(refreshSection) : null;

    async function collectionRequest(url, list) {
      const current = collection && collection.revision();
      const payload = await request(list && collection ? collection.url(url) : url);
      if (list && collection) {
        if (current !== collection.revision()) return null;
        collection.update(payload.pagination);
      }
      return payload;
    }

    function refreshBadges() {
      if (window.DashboardShell) return window.DashboardShell.refreshBadges();
    }

    function escapeHtml(value) {
      return String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function formatDateTime(value) {
      if (!value) {
        return 'N/A';
      }

      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        return 'N/A';
      }

      return date.toLocaleString();
    }

    function showFeedback(target, message, type) {
      if (!target) {
        return;
      }

      target.classList.remove('d-none', 'text-success', 'text-danger');
      target.classList.add(type === 'error' ? 'text-danger' : 'text-success');
      target.textContent = message;
      if (target.classList.contains('dashboard-floating-feedback')) {
        target.dataset.feedbackType = type;
        target.setAttribute('role', type === 'error' ? 'alert' : 'status');
        const dismiss = document.createElement('button');
        dismiss.type = 'button';
        dismiss.className = 'btn-close';
        dismiss.setAttribute('aria-label', 'Dismiss message');
        dismiss.addEventListener('click', () => clearFeedback(target));
        target.append(dismiss);
      }
    }

    function formatMoney(value) {
      const amount = Number(value);
      if (!Number.isFinite(amount)) {
        return 'GHC 0.00';
      }
      return `GHC ${amount.toFixed(2)}`;
    }

    function toDateInputValue(value) {
      if (!value) {
        return '';
      }

      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        return '';
      }

      const yyyy = date.getFullYear();
      const mm = String(date.getMonth() + 1).padStart(2, '0');
      const dd = String(date.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    }

    function normalizeWeekDays(values) {
      const source = Array.isArray(values) ? values : [values];
      const parsed = source
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item >= 0 && item <= 6);
      return Array.from(new Set(parsed)).sort((a, b) => a - b);
    }

    function setWeekDayInputs(inputs, days) {
      const selected = new Set(normalizeWeekDays(days));
      inputs.forEach((input) => {
        input.checked = selected.has(Number(input.value));
      });
    }

    function toggleWeekDaysGroup(groupElement, frequencyValue) {
      if (!groupElement) {
        return;
      }
      const isWeekly = String(frequencyValue || '').trim().toLowerCase() !== 'daily';
      if (isWeekly) {
        groupElement.classList.remove('d-none');
      } else {
        groupElement.classList.add('d-none');
      }
    }

    function syncScheduleInputs(mode) {
      const edit = mode === 'edit';
      const frequency = edit ? classSessionEditFrequency : classSessionFrequency;
      const dailyGroup = edit ? classSessionEditDailyTimeGroup : classSessionDailyTimeGroup;
      const dailyTime = edit ? classSessionEditStartTime : classSessionStartTime;
      const weekGroup = edit ? classSessionEditWeekDaysGroup : classSessionWeekDaysGroup;
      const dayInputs = edit ? classSessionEditDayTimeInputs : classSessionDayTimeInputs;
      const days = edit ? classSessionEditWeekDayInputs : classSessionWeekDayInputs;
      const weekly = frequency && frequency.value !== 'daily';
      toggleWeekDaysGroup(weekGroup, frequency?.value);
      if (dailyGroup) dailyGroup.hidden = weekly;
      if (dailyTime) { dailyTime.disabled = weekly; dailyTime.required = !weekly; }
      dayInputs.forEach(input => {
        const checked = days.find(day => day.value === input.dataset.dayTime)?.checked;
        input.disabled = !weekly || !checked;
        input.required = Boolean(weekly && checked);
      });
    }

    function getSelectedWeekDays(inputs) {
      return inputs
        .filter((input) => input.checked)
        .map((input) => Number(input.value));
    }

    function clearFeedback(target) {
      if (!target) {
        return;
      }

      target.classList.add('d-none');
      target.textContent = '';
      if (target.classList.contains('dashboard-floating-feedback')) {
        delete target.dataset.feedbackType;
        target.setAttribute('role', 'status');
      }
    }

    function setButtonLoadingState(button, loadingText) {
      if (!button || button.classList.contains('is-loading')) {
        return;
      }

      const label = loadingText || button.getAttribute('data-loading-text') || 'Loading...';
      const isInputSubmit = button.matches('input[type="submit"]');
      const originalContent = isInputSubmit ? button.value : button.innerHTML;

      if (!button.dataset.loadingOriginalContent) {
        button.dataset.loadingOriginalContent = originalContent || '';
      }

      button.classList.add('is-loading');
      button.setAttribute('aria-busy', 'true');
      button.disabled = true;

      if (isInputSubmit) {
        button.value = label;
      } else {
        button.innerHTML = `<span class="btn-loading-content"><span class="btn-loading-spinner" aria-hidden="true"></span><span>${label}</span></span>`;
      }
    }

    function resetButtonLoadingState(button) {
      if (!button || !button.classList.contains('is-loading')) {
        return;
      }

      const isInputSubmit = button.matches('input[type="submit"]');
      const originalContent = button.dataset.loadingOriginalContent || '';
      button.classList.remove('is-loading');
      button.removeAttribute('aria-busy');
      button.disabled = false;

      if (isInputSubmit) {
        button.value = originalContent;
      } else {
        button.innerHTML = originalContent;
      }

      delete button.dataset.loadingOriginalContent;
    }

    function hideModal(modalInstance, modalElement) {
      if (modalInstance) {
        modalInstance.hide();
        return;
      }

      if (!modalElement) {
        return;
      }

      modalElement.classList.remove('show');
      modalElement.setAttribute('aria-hidden', 'true');
      modalElement.style.display = 'none';
      document.body.classList.remove('modal-open');
      document.querySelectorAll('.modal-backdrop').forEach((backdrop) => backdrop.remove());
    }

    function showModal(modalInstance, modalElement) {
      if (modalInstance) {
        modalInstance.show();
        return;
      }

      if (!modalElement) {
        return;
      }

      modalElement.classList.add('show');
      modalElement.setAttribute('aria-modal', 'true');
      modalElement.setAttribute('role', 'dialog');
      modalElement.style.display = 'block';
      document.body.classList.add('modal-open');
    }

    function confirmDelete(message, options) {
      const confirmText = options && options.confirmText ? options.confirmText : 'Delete';
      const confirmVariant = options && options.confirmVariant ? options.confirmVariant : 'danger';
      const confirmTitle = options && options.confirmTitle ? options.confirmTitle : 'Confirm Delete';
      if (!deleteConfirmModalElement || !deleteConfirmButton || !deleteConfirmMessage) {
        return Promise.resolve(window.confirm(message));
      }

      return new Promise((resolve) => {
        let isResolved = false;
        const trigger = document.activeElement;

        const restoreFocus = () => {
          if (!deleteConfirmModalElement.contains(document.activeElement)) return;
          if (trigger && trigger.isConnected && !deleteConfirmModalElement.contains(trigger) && trigger !== document.body) {
            trigger.focus({ preventScroll: true });
          } else {
            document.activeElement.blur();
          }
        };

        const cleanup = () => {
          deleteConfirmButton.removeEventListener('click', onConfirm);
          deleteConfirmModalElement.removeEventListener('hide.bs.modal', restoreFocus);
          deleteConfirmModalElement.removeEventListener('hidden.bs.modal', onHidden);
        };

        const onConfirm = () => {
          if (isResolved) {
            return;
          }

          isResolved = true;
          restoreFocus();
          cleanup();
          hideModal(deleteConfirmModal, deleteConfirmModalElement);
          resolve(true);
        };

        const onHidden = () => {
          restoreFocus();
          if (isResolved) {
            return;
          }

          isResolved = true;
          cleanup();
          resolve(false);
        };

        deleteConfirmMessage.textContent = message;
        if (deleteConfirmModalLabel) {
          deleteConfirmModalLabel.textContent = confirmTitle;
        }
        deleteConfirmButton.textContent = confirmText;
        deleteConfirmButton.classList.remove('btn-danger', 'btn-primary', 'btn-warning', 'btn-success', 'btn-secondary');
        deleteConfirmButton.classList.add(`btn-${confirmVariant}`);
        deleteConfirmButton.addEventListener('click', onConfirm);
        deleteConfirmModalElement.addEventListener('hide.bs.modal', restoreFocus);
        deleteConfirmModalElement.addEventListener('hidden.bs.modal', onHidden);
        showModal(deleteConfirmModal, deleteConfirmModalElement);
      });
    }

    async function request(url, options) {
      const response = await fetch(url, {
        headers: { 'Content-Type': 'application/json' },
        ...options,
      });
      if (response.redirected) throw new Error('Your session has expired. Sign in again to continue.');
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        const error = new Error(payload.error || 'Request failed.');
        error.status = response.status;
        error.payload = payload;
        throw error;
      }

      return payload;
    }

    function renderCategoryOptions() {
      const options = state.categories
        .map((category) => `<option value="${category._id}">${escapeHtml(category.title)}</option>`)
        .join('');

      if (categoryFilter) categoryFilter.innerHTML = `<option value="">All categories</option>${options}`;
      if (categorySelect) categorySelect.innerHTML = `<option value="">Select category</option>${options}`;

      if (categoryFilter && collection) {
        state.activeCategory = collection.filters().category;
      }
      if (categoryFilter && state.activeCategory) {
        categoryFilter.value = state.activeCategory;
      }
    }

    function renderClassSessionAlertAdminOptions() {
      const options = state.admins
        .map((admin) => `<option value="${admin._id}">${escapeHtml(admin.username)}</option>`)
        .join('');

      if (classSessionAlertAdmin) {
        const selectedValue = classSessionAlertAdmin.value;
        classSessionAlertAdmin.innerHTML = `<option value="">Select admin</option>${options}`;
        if (selectedValue && state.admins.some((admin) => String(admin._id) === String(selectedValue))) {
          classSessionAlertAdmin.value = selectedValue;
        } else if (state.admins.length) {
          classSessionAlertAdmin.value = String(state.admins[0]._id);
        }
      }

      if (classSessionEditAlertAdmin) {
        const selectedValue = classSessionEditAlertAdmin.value;
        classSessionEditAlertAdmin.innerHTML = `<option value="">Select admin</option>${options}`;
        if (selectedValue && state.admins.some((admin) => String(admin._id) === String(selectedValue))) {
          classSessionEditAlertAdmin.value = selectedValue;
        }
      }
      [classSessionInstructors, classSessionEditInstructors].forEach(container => {
        if (!container) return;
        const selected = getInstructorIds(container);
        container.replaceChildren();
        state.admins.forEach(admin => {
          const row = document.createElement('div');
          row.className = 'form-check';
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.name = 'instructorIds';
          input.value = String(admin._id);
          input.id = `${container.id}-${admin._id}`;
          input.className = 'form-check-input';
          input.checked = selected.includes(String(admin._id));
          const label = document.createElement('label');
          label.className = 'form-check-label';
          label.htmlFor = input.id;
          label.textContent = admin.username;
          row.append(input, label);
          container.append(row);
        });
        if (!state.admins.length) container.textContent = 'No admins available.';
        updateInstructorSummary(container);
      });
    }

    function getInstructorIds(container) {
      return container ? Array.from(container.querySelectorAll('input:checked'), input => input.value) : [];
    }

    function updateInstructorSummary(container) {
      if (!container) return;
      const count = getInstructorIds(container).length;
      container.parentElement.querySelector('summary').textContent = count
        ? `${count} instructor${count === 1 ? '' : 's'} selected` : 'Select instructors';
    }

    [classSessionInstructors, classSessionEditInstructors].forEach(container => {
      if (container) container.addEventListener('change', () => updateInstructorSummary(container));
    });

    function renderCategories() {
      if (!categoryList) return;
      if (!state.categories.length) {
        categoryList.innerHTML = '<li class="text-muted">No categories added yet.</li>';
        return;
      }

      categoryList.innerHTML = state.categories
        .map(
          (category) => `
            <li class="admin-item">
              <div>
                <p class="admin-item-title">${escapeHtml(category.title)}</p>
                <small class="text-muted">${category.videoCount} video(s)</small>
              </div>
              <div class="dropdown">
                <button class="btn btn-sm btn-outline-secondary" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Category actions">
                  <i class="bi bi-three-dots-vertical"></i>
                </button>
                <ul class="dropdown-menu dropdown-menu-end">
                  <li>
                    <button class="dropdown-item" data-action="edit-category" data-id="${category._id}">
                      Edit
                    </button>
                  </li>
                  <li><hr class="dropdown-divider"></li>
                  <li>
                    <button class="dropdown-item text-danger" data-action="delete-category" data-id="${category._id}">
                      Delete
                    </button>
                  </li>
                </ul>
              </div>
            </li>
          `
        )
        .join('');
    }

    function renderVideos() {
      if (!videoList) return;
      if (!state.videos.length) {
        videoList.innerHTML = '<li class="text-muted">No videos found for this selection.</li>';
        return;
      }

      videoList.innerHTML = state.videos
        .map(
          (video) => `
            <li class="admin-item">
              <div>
                <p class="admin-item-title">${escapeHtml(video.title)}</p>
                <small class="text-muted">${escapeHtml(video.category ? video.category.title : 'No category')}</small>
              </div>
              <div class="dropdown">
                <button class="btn btn-sm btn-outline-secondary" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Video actions">
                  <i class="bi bi-three-dots-vertical"></i>
                </button>
                <ul class="dropdown-menu dropdown-menu-end">
                  <li>
                    <button class="dropdown-item" data-action="preview-video" data-id="${video._id}">
                      Preview
                    </button>
                  </li>
                  <li><hr class="dropdown-divider"></li>
                  <li>
                    <button class="dropdown-item text-danger" data-action="delete-video" data-id="${video._id}">
                      Delete
                    </button>
                  </li>
                </ul>
              </div>
            </li>
          `
        )
        .join('');
    }

    function renderAdmins() {
      if (!adminList) return;
      if (!state.admins.length) {
        adminList.innerHTML = '<li class="text-muted">No admins found.</li>';
        return;
      }

      adminList.innerHTML = state.admins
        .map(
          (admin) => `
            <li class="admin-item">
              <div>
                <p class="admin-item-title">${escapeHtml(admin.username)}</p>
              </div>
              <button class="btn btn-sm btn-outline-danger" data-action="delete-admin" data-id="${admin._id}">
                Delete
              </button>
            </li>
          `
        )
        .join('');
    }

    function renderQuestions() {
      if (!questionList) return;
      if (!state.questions.length) {
        questionList.innerHTML = '<li class="text-muted">No questions found.</li>';
        return;
      }

      questionList.innerHTML = state.questions
        .map(
          (question) => `
            <li class="admin-item">
              <div>
                <p class="admin-item-title">${escapeHtml(question.question)}</p>
                <small class="text-muted">${escapeHtml(question.username)} | ${question.isAnswered ? 'Answered' : 'Pending'}</small>
                <small class="d-block text-muted">Answered by: ${escapeHtml(question.answeredByName || 'N/A')} at ${escapeHtml(formatDateTime(question.answeredAt))}</small>
                ${question.updatedByName || question.updatedAt
                  ? `<small class="d-block text-muted">Updated by: ${escapeHtml(question.updatedByName || 'N/A')} at ${escapeHtml(formatDateTime(question.updatedAt))}</small>`
                  : ''}
              </div>
              <div class="dropdown">
                <button class="btn btn-sm btn-outline-secondary" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Question actions">
                  <i class="bi bi-three-dots-vertical"></i>
                </button>
                <ul class="dropdown-menu dropdown-menu-end">
                  <li>
                    <button class="dropdown-item" data-action="edit-answer" data-id="${question._id}">
                      Edit
                    </button>
                  </li>
                  <li><hr class="dropdown-divider"></li>
                  <li>
                    <button class="dropdown-item text-danger" data-action="delete-question" data-id="${question._id}">
                      Delete
                    </button>
                  </li>
                </ul>
              </div>
            </li>
          `
        )
        .join('');
    }

    function renderArticles() {
      if (!articleList) return;
      if (!state.articles.length) {
        articleList.innerHTML = '<li class="text-muted">No articles found.</li>';
        return;
      }

      articleList.innerHTML = state.articles
        .map(
          (article) => `
            <li class="admin-item">
              <div>
                <p class="admin-item-title">${escapeHtml(article.title)}</p>
                <small class="text-muted">${article.status === 'draft' ? 'Draft (private)' : 'Published'}</small>
              </div>
              <div class="dropdown">
                <button class="btn btn-sm btn-outline-secondary" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Article actions">
                  <i class="bi bi-three-dots-vertical"></i>
                </button>
                <ul class="dropdown-menu dropdown-menu-end">
                  <li>
                    <a class="dropdown-item" href="/create_article/${article._id}">
                      Edit
                    </a>
                  </li>
                  <li><hr class="dropdown-divider"></li>
                  <li>
                    <button class="dropdown-item text-danger" data-action="delete-article" data-id="${article._id}">
                      Delete
                    </button>
                  </li>
                </ul>
              </div>
            </li>
          `
        )
        .join('');
    }

    function renderClassSessions() {
      if (!classList) return;
      if (!state.classSessions.length) {
        classList.innerHTML = '<li class="text-muted">No class sessions found.</li>';
        return;
      }
      const isAnyLive = Boolean(state.liveClassStatus && state.liveClassStatus.isLive);

      classList.innerHTML = state.classSessions
        .map(
          (session) => `
            <li class="admin-item">
              <div>
                <p class="admin-item-title">${escapeHtml(session.title)} ${session.archivedAt ? '<span class="badge text-bg-secondary">Archived</span>' : ''}</p>
                <small class="text-muted">${session.registrationCount} registration(s) | ${escapeHtml(formatMoney(session.price))}</small>
                <small class="d-block text-muted">Access: ${escapeHtml(String(session.accessDurationDays || 30))} day(s)</small>
                <small class="d-block text-muted">Approval alert admin: ${escapeHtml(session.registrationAlertAdmin && session.registrationAlertAdmin.username ? session.registrationAlertAdmin.username : 'Not set')}</small>
                <small class="d-block text-muted">Instructors: ${escapeHtml((session.instructors || []).map(admin => admin.username).join(', ') || 'Not assigned - edit to enable instructor reminders')}</small>
                <small class="d-block text-muted">${escapeHtml(session.scheduleSummary || 'Schedule not configured')}</small>
                <small class="d-block text-muted">Duration: ${escapeHtml(String(session.schedule && session.schedule.durationMinutes ? session.schedule.durationMinutes : 60))} min</small>
                ${session.isLiveActive ? '<small class="d-block text-success fw-bold">Live now</small>' : ''}
                ${session.archivedAt ? `<small class="d-block text-muted">Archived ${escapeHtml(formatDateTime(session.archivedAt))}. Registration and live classes are closed; existing materials remain available to active subscribers.</small>` : ''}
              </div>
              <div class="dropdown">
                <button
                  class="btn btn-sm btn-outline-secondary"
                  type="button"
                  data-bs-toggle="dropdown"
                  aria-expanded="false"
                  aria-label="Class actions"
                >
                  <i class="bi bi-three-dots-vertical"></i>
                </button>
                <ul class="dropdown-menu dropdown-menu-end">
                  ${session.archivedAt ? '' : `<li>
                    <button class="dropdown-item ${session.isLiveActive ? 'text-success' : ''}" data-action="start-class-session" data-id="${session._id}" ${(isAnyLive || session.isLiveActive) ? 'disabled' : ''}>
                      ${session.isLiveActive ? 'Active' : 'Start'}
                    </button>
                  </li>`}
                  <li>
                    <button class="dropdown-item" data-action="view-class-session" data-id="${session._id}">
                      View
                    </button>
                  </li>
                  <li><a class="dropdown-item" href="/dashboard/sessions/${encodeURIComponent(session._id)}/offline">Offline materials</a></li>
                  ${session.archivedAt ? '' : `<li>
                    <button class="dropdown-item" data-action="edit-class-session" data-id="${session._id}">
                      Edit
                    </button>
                  </li>
                  <li><hr class="dropdown-divider"></li>
                  <li><button class="dropdown-item" data-action="archive-class-session" data-id="${session._id}">Archive</button></li>
                  <li>
                    <button class="dropdown-item text-danger" data-action="delete-class-session" data-id="${session._id}">
                      Delete
                    </button>
                  </li>`}
                </ul>
              </div>
            </li>
          `
        )
        .join('');
    }

    function renderLiveClassStatus() {
      if (!liveClassStatusElement) {
        return;
      }

      const status = state.liveClassStatus || { isLive: false, activeSession: null };
      if (!status.isLive || !status.activeSession) {
        liveClassStatusElement.textContent = 'Live class is currently not active.';
        if (endLiveClassBtn) {
          endLiveClassBtn.setAttribute('disabled', 'disabled');
        }
        if (joinLiveClassBtn) {
          joinLiveClassBtn.setAttribute('disabled', 'disabled');
        }
        return;
      }

      liveClassStatusElement.textContent = `Live now: ${status.activeSession.title} (started ${formatDateTime(status.startedAt)})`;
      if (endLiveClassBtn) {
        endLiveClassBtn.removeAttribute('disabled');
      }
      if (joinLiveClassBtn) {
        joinLiveClassBtn.removeAttribute('disabled');
      }
    }

    function toDatetimeLocalValue(value) {
      if (!value) {
        return '';
      }

      const date = new Date(value);
      if (Number.isNaN(date.getTime())) {
        return '';
      }

      const timezoneOffset = date.getTimezoneOffset() * 60000;
      return new Date(date.getTime() - timezoneOffset).toISOString().slice(0, 16);
    }

    function renderLiveStreamScheduleStatus() {
      if (!liveStreamScheduleStatusElement) {
        return;
      }

      const schedule = state.liveStreamSchedule || {};
      if (!schedule.startsAt) {
        liveStreamScheduleStatusElement.textContent = 'No incoming live video for the moment.';
        if (clearLiveStreamScheduleBtn) {
          clearLiveStreamScheduleBtn.setAttribute('disabled', 'disabled');
        }
        if (liveStreamStartsAt) {
          liveStreamStartsAt.value = '';
        }
        if (liveStreamNote) {
          liveStreamNote.value = '';
        }
        return;
      }

      const startsAtText = formatDateTime(schedule.startsAt);
      const noteText = schedule.note ? ` | Note: ${schedule.note}` : '';
      liveStreamScheduleStatusElement.textContent = `Incoming live video at ${startsAtText}${noteText}`;
      if (clearLiveStreamScheduleBtn) {
        clearLiveStreamScheduleBtn.removeAttribute('disabled');
      }
      if (liveStreamStartsAt) {
        liveStreamStartsAt.value = toDatetimeLocalValue(schedule.startsAt);
      }
      if (liveStreamNote) {
        liveStreamNote.value = schedule.note || '';
      }
    }

    async function loadCategories() {
      if (!categoryList && !categorySelect) return;
      const payload = await collectionRequest('/api/admin/video-categories', categoryList);
      if (!payload) return;
      state.categories = payload.categories || [];
      renderCategories();
      renderCategoryOptions();
    }

    async function loadVideos() {
      if (!videoList) return;
      const payload = await collectionRequest('/api/admin/videos', videoList);
      if (!payload) return;
      state.videos = payload.videos || [];
      renderVideos();
    }

    async function loadAdmins() {
      if (!adminList && !classSessionAlertAdmin) return;
      const payload = await collectionRequest('/api/admin/admins', adminList);
      if (!payload) return;
      state.admins = payload.admins || [];
      renderAdmins();
      renderClassSessionAlertAdminOptions();
    }

    async function loadQuestions() {
      const payload = await collectionRequest('/api/admin/questions', questionList);
      if (!payload) return;
      state.questions = payload.questions || [];
      renderQuestions();
    }

    function getQuestionById(id) {
      return state.questions.concat(state.answerQueue).find((item) => String(item._id) === String(id));
    }

    function syncQuestionAnswerFormById(id) {
      const question = getQuestionById(id);
      if (!question || !questionAnswerId || !questionAnswerText || !questionAnswerInput) {
        return false;
      }

      questionAnswerId.value = question._id;
      questionAnswerText.value = question.question || '';
      questionAnswerInput.value = question.answer || '';
      return true;
    }

    function populateQuestionSelector(options) {
      const includeOnlyUnanswered = Boolean(options && options.includeOnlyUnanswered);
      const selectedId = options && options.selectedId ? options.selectedId : '';
      const sourceList = includeOnlyUnanswered
        ? state.answerQueue.filter((item) => !item.isAnswered)
        : state.questions.slice();

      if (!questionAnswerSelect || !sourceList.length) {
        return null;
      }

      questionAnswerSelect.innerHTML = sourceList
        .map((question) => {
          const shortQuestion = (question.question || '').trim();
          const label = shortQuestion.length > 85 ? `${shortQuestion.slice(0, 82)}...` : shortQuestion;
          return `<option value="${question._id}">${escapeHtml(label)}</option>`;
        })
        .join('');

      if (selectedId && sourceList.some((item) => String(item._id) === String(selectedId))) {
        questionAnswerSelect.value = selectedId;
      }

      const resolvedId = questionAnswerSelect.value || sourceList[0]._id;
      questionAnswerSelect.value = resolvedId;

      if (questionAnswerSelectHint) {
        questionAnswerSelectHint.textContent = includeOnlyUnanswered
          ? `${sourceList.length} unanswered question(s) pending.`
          : `${sourceList.length} question(s) available.`;
      }

      return resolvedId;
    }

    function openQuestionAnswerEditor(options) {
      if (!questionAnswerForm || !questionAnswerId || !questionAnswerText || !questionAnswerInput) {
        showFeedback(questionFeedback, 'Unable to load question answer editor.', 'error');
        return;
      }

      const resolvedId = populateQuestionSelector(options);
      if (!resolvedId) {
        showFeedback(questionFeedback, 'No questions available to answer.', 'error');
        return;
      }

      if (!syncQuestionAnswerFormById(resolvedId)) {
        showFeedback(questionFeedback, 'Unable to load selected question.', 'error');
        return;
      }

      clearFeedback(questionAnswerModalFeedback);
      showModal(questionAnswerModal, questionAnswerModalElement);
    }

    async function loadArticles() {
      const payload = await collectionRequest('/api/admin/articles', articleList);
      if (!payload) return;
      state.articles = payload.articles || [];
      renderArticles();
    }

    async function loadClassSessions() {
      const payload = await collectionRequest('/api/admin/class-sessions', classList);
      if (!payload) return;
      if (payload.timeZone) document.querySelectorAll('[data-session-timezone]').forEach(element => {
        element.textContent = `All session times: ${payload.timeZone}`;
      });
      state.classSessions = payload.classSessions || [];
      renderClassSessions();
    }

    async function loadLiveClassStatus() {
      const payload = await request('/api/admin/live-class/status');
      state.liveClassStatus = {
        isLive: Boolean(payload.isLive),
        activeSession: payload.activeSession || null,
        startedAt: payload.startedAt || null,
      };
      renderLiveClassStatus();
      renderClassSessions();
    }

    async function loadLiveStreamSchedule() {
      const payload = await request('/api/admin/live-stream-schedule');
      const schedule = payload && payload.schedule ? payload.schedule : {};
      state.liveStreamSchedule = {
        startsAt: schedule.startsAt || null,
        note: schedule.note || '',
        updatedAt: schedule.updatedAt || null,
      };
      renderLiveStreamScheduleStatus();
    }

    async function refreshSection() {
      const loaders = {
        admins: [loadAdmins],
        questions: [loadQuestions],
        articles: [loadArticles],
        sessions: [loadAdmins, loadLiveClassStatus, loadClassSessions],
        categories: [loadCategories],
        videos: [loadCategories, loadVideos],
        'live-video': [loadLiveStreamSchedule],
      };
      await Promise.all((loaders[section] || []).map(load => load()));
      await refreshBadges();
    }

    categoryForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearFeedback(categoryModalFeedback);
      clearFeedback(categoryFeedback);
      const submitButton = event.submitter || categoryForm.querySelector('button[type="submit"], input[type="submit"]');

      const formData = new FormData(categoryForm);
      const title = (formData.get('title') || '').toString().trim();

      if (!title) {
        showFeedback(categoryModalFeedback, 'Category title is required.', 'error');
        return;
      }
      setButtonLoadingState(submitButton, 'Saving...');

      try {
        await request('/api/admin/video-categories', {
          method: 'POST',
          body: JSON.stringify({ title }),
        });

        categoryForm.reset();
        hideModal(categoryModal, categoryModalElement);

        await loadCategories();
        await loadVideos();
        showFeedback(categoryFeedback, 'Category added successfully.', 'success');
      } catch (error) {
        showFeedback(categoryModalFeedback, error.message, 'error');
      } finally {
        resetButtonLoadingState(submitButton);
      }
    });

    if (categoryEditForm) {
      categoryEditForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFeedback(categoryEditModalFeedback);
        clearFeedback(categoryFeedback);
        const submitButton = event.submitter || categoryEditForm.querySelector('button[type="submit"], input[type="submit"]');

        const categoryId = (categoryEditId.value || '').trim();
        const title = (categoryEditTitle.value || '').trim();

        if (!categoryId || !title) {
          showFeedback(categoryEditModalFeedback, 'Category title is required.', 'error');
          return;
        }
        setButtonLoadingState(submitButton, 'Saving...');

        try {
          await request(`/api/admin/video-categories/${categoryId}`, {
            method: 'PUT',
            body: JSON.stringify({ title }),
          });

          categoryEditForm.reset();
          hideModal(categoryEditModal, categoryEditModalElement);
          await loadCategories();
          await loadVideos();
          showFeedback(categoryFeedback, 'Category updated successfully.', 'success');
        } catch (error) {
          showFeedback(categoryEditModalFeedback, error.message, 'error');
        } finally {
          resetButtonLoadingState(submitButton);
        }
      });
    }

    videoForm?.addEventListener('submit', async (event) => {
      event.preventDefault();
      clearFeedback(videoModalFeedback);
      clearFeedback(videoFeedback);
      const submitButton = event.submitter || videoForm.querySelector('button[type="submit"], input[type="submit"]');

      const formData = new FormData(videoForm);
      const payload = {
        title: (formData.get('title') || '').toString().trim(),
        category: (formData.get('category') || '').toString(),
        youtubeUrl: (formData.get('youtubeUrl') || '').toString().trim(),
      };

      if (!payload.title || !payload.category || !payload.youtubeUrl) {
        showFeedback(videoModalFeedback, 'All fields are required.', 'error');
        return;
      }
      setButtonLoadingState(submitButton, 'Saving...');

      try {
        await request('/api/admin/videos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

        videoForm.reset();
        hideModal(videoModal, videoModalElement);

        await loadCategories();
        await loadVideos();
        showFeedback(videoFeedback, 'Video added successfully.', 'success');
      } catch (error) {
        showFeedback(videoModalFeedback, error.message, 'error');
      } finally {
        resetButtonLoadingState(submitButton);
      }
    });

    function collectClassSessionPayload(options) {
      const mode = options && options.mode === 'edit' ? 'edit' : 'create';
      const titleInput = mode === 'edit' ? classSessionEditTitle : classSessionTitle;
      const priceInput = mode === 'edit' ? classSessionEditPrice : classSessionPrice;
      const accessDurationInput = mode === 'edit' ? classSessionEditAccessDurationDays : classSessionAccessDurationDays;
      const startDateInput = mode === 'edit' ? classSessionEditStartDate : classSessionStartDate;
      const startTimeInput = mode === 'edit' ? classSessionEditStartTime : classSessionStartTime;
      const durationInput = mode === 'edit' ? classSessionEditDurationMinutes : classSessionDurationMinutes;
      const frequencyInput = mode === 'edit' ? classSessionEditFrequency : classSessionFrequency;
      const alertAdminInput = mode === 'edit' ? classSessionEditAlertAdmin : classSessionAlertAdmin;
      const weekDayInputs = mode === 'edit' ? classSessionEditWeekDayInputs : classSessionWeekDayInputs;
      const dayTimeInputs = mode === 'edit' ? classSessionEditDayTimeInputs : classSessionDayTimeInputs;

      const title = (titleInput && titleInput.value ? titleInput.value : '').trim();
      const price = priceInput && priceInput.value ? Number(priceInput.value) : NaN;
      const accessDurationDays = accessDurationInput && accessDurationInput.value ? Number(accessDurationInput.value) : NaN;
      const scheduleStartDate = (startDateInput && startDateInput.value ? startDateInput.value : '').trim();
      const scheduleStartTime = (startTimeInput && startTimeInput.value ? startTimeInput.value : '').trim();
      const durationMinutes = durationInput && durationInput.value ? Number(durationInput.value) : NaN;
      const registrationAlertAdminId = (alertAdminInput && alertAdminInput.value ? alertAdminInput.value : '').trim();
      const instructorIds = getInstructorIds(mode === 'edit' ? classSessionEditInstructors : classSessionInstructors);
      const frequency = (frequencyInput && frequencyInput.value ? frequencyInput.value : 'weekly').trim().toLowerCase() === 'daily'
        ? 'daily'
        : 'weekly';
      const weekDays = normalizeWeekDays(getSelectedWeekDays(weekDayInputs));
      const dayTimes = frequency === 'weekly' ? weekDays.map(day => ({ day,
        time: (dayTimeInputs.find(input => Number(input.dataset.dayTime) === day)?.value || '').trim(),
      })) : [];

      if (!title) {
        return { error: 'Session title is required.' };
      }
      if (!Number.isFinite(price) || price < 0) {
        return { error: 'Session price must be a valid number (0 or higher).' };
      }
      if (!Number.isInteger(accessDurationDays) || accessDurationDays < 1 || accessDurationDays > 3650) {
        return { error: 'Access duration must be between 1 and 3650 days.' };
      }
      if (!registrationAlertAdminId) {
        return { error: 'Select an admin to receive registration approval alerts.' };
      }
      if (!instructorIds.length) {
        return { error: 'Select at least one instructor for class reminders.' };
      }
      if (!scheduleStartDate) {
        return { error: 'Session start date is required.' };
      }
      if (frequency === 'daily' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(scheduleStartTime)) {
        return { error: 'Enter a valid session start time (00:00 to 23:59).' };
      }
      if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 720) {
        return { error: 'Duration must be a whole number between 15 and 720 minutes.' };
      }
      if (frequency === 'weekly' && !weekDays.length) {
        return { error: 'Select at least one weekday for weekly sessions.' };
      }
      if (frequency === 'weekly' && dayTimes.some(item => !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time))) {
        return { error: 'Set a valid time for every selected weekday.' };
      }

      return {
        payload: {
          title,
          price,
          accessDurationDays: Math.round(accessDurationDays),
          registrationAlertAdminId,
          instructorIds,
          scheduleStartDate,
          scheduleStartTime: frequency === 'daily' ? scheduleStartTime : dayTimes[0].time,
          durationMinutes: Math.round(durationMinutes),
          frequency,
          weekDays,
          dayTimes,
        },
      };
    }

    if (classSessionFrequency) {
      classSessionFrequency.addEventListener('change', () => syncScheduleInputs('create'));
      classSessionWeekDayInputs.forEach(input => input.addEventListener('change', () => syncScheduleInputs('create')));
      syncScheduleInputs('create');
    }

    if (classSessionEditFrequency) {
      classSessionEditFrequency.addEventListener('change', () => syncScheduleInputs('edit'));
      classSessionEditWeekDayInputs.forEach(input => input.addEventListener('change', () => syncScheduleInputs('edit')));
      syncScheduleInputs('edit');
    }

    if (classSessionStartDate && !classSessionStartDate.value) {
      classSessionStartDate.value = toDateInputValue(new Date());
    }
    if (classSessionStartTime && !classSessionStartTime.value) {
      classSessionStartTime.value = '18:00';
    }
    if (classSessionDurationMinutes && !classSessionDurationMinutes.value) {
      classSessionDurationMinutes.value = '60';
    }
    if (classSessionPrice && !classSessionPrice.value) {
      classSessionPrice.value = '0.00';
    }
    if (classSessionAccessDurationDays && !classSessionAccessDurationDays.value) {
      classSessionAccessDurationDays.value = '30';
    }

    if (classSessionForm) {
      classSessionForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (classSessionForm.dataset.saving === 'true') return;
        sessionCreateFeedback.clear();
        const feedbackRevision = sessionCreateFeedback.revision();
        clearFeedback(classSessionModalFeedback);
        clearFeedback(classFeedback);
        const submitButton = event.submitter || classSessionForm.querySelector('button[type="submit"], input[type="submit"]');
        const parsed = collectClassSessionPayload({ mode: 'create' });
        if (parsed.error) {
          showFeedback(classSessionModalFeedback, parsed.error, 'error');
          return;
        }
        classSessionForm.dataset.saving = 'true';
        setButtonLoadingState(submitButton, 'Checking and saving...');

        try {
          await request('/api/admin/class-sessions', {
            method: 'POST',
            body: JSON.stringify(parsed.payload),
          });

          classSessionForm.reset();
          updateInstructorSummary(classSessionInstructors);
          if (classSessionFrequency) {
            classSessionFrequency.value = 'weekly';
            syncScheduleInputs('create');
          }
          setWeekDayInputs(classSessionWeekDayInputs, [1]);
          syncScheduleInputs('create');
          if (classSessionStartDate) {
            classSessionStartDate.value = toDateInputValue(new Date());
          }
          if (classSessionStartTime) {
            classSessionStartTime.value = '18:00';
          }
          if (classSessionDurationMinutes) {
            classSessionDurationMinutes.value = '60';
          }
          if (classSessionPrice) {
            classSessionPrice.value = '0.00';
          }
          if (classSessionAccessDurationDays) {
            classSessionAccessDurationDays.value = '30';
          }
          if (classSessionAlertAdmin && state.admins.length) {
            classSessionAlertAdmin.value = String(state.admins[0]._id);
          }
          hideModal(classSessionModal, classSessionModalElement);
          await loadLiveClassStatus();
          await loadClassSessions();
          showFeedback(classFeedback, 'Session added successfully.', 'success');
        } catch (error) {
          if (!sessionCreateFeedback.show(error, feedbackRevision)) {
            showFeedback(classSessionModalFeedback, error.message, 'error');
          }
        } finally {
          delete classSessionForm.dataset.saving;
          resetButtonLoadingState(submitButton);
        }
      });
    }

    if (classSessionEditForm) {
      classSessionEditForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if (classSessionEditForm.dataset.saving === 'true') return;
        sessionEditFeedback.clear();
        const feedbackRevision = sessionEditFeedback.revision();
        clearFeedback(classSessionEditModalFeedback);
        clearFeedback(classFeedback);
        const submitButton = event.submitter || classSessionEditForm.querySelector('button[type="submit"], input[type="submit"]');

        const sessionId = (classSessionEditId.value || '').trim();
        const parsed = collectClassSessionPayload({ mode: 'edit' });
        if (!sessionId) {
          showFeedback(classSessionEditModalFeedback, 'Session id is required.', 'error');
          return;
        }
        if (parsed.error) {
          showFeedback(classSessionEditModalFeedback, parsed.error, 'error');
          return;
        }
        classSessionEditForm.dataset.saving = 'true';
        setButtonLoadingState(submitButton, 'Checking and saving...');

        try {
          await request(`/api/admin/class-sessions/${sessionId}`, {
            method: 'PUT',
            body: JSON.stringify(parsed.payload),
          });

          classSessionEditForm.reset();
          updateInstructorSummary(classSessionEditInstructors);
          hideModal(classSessionEditModal, classSessionEditModalElement);
          await loadLiveClassStatus();
          await loadClassSessions();
          showFeedback(classFeedback, 'Session updated successfully.', 'success');
        } catch (error) {
          if (!sessionEditFeedback.show(error, feedbackRevision)) {
            showFeedback(classSessionEditModalFeedback, error.message, 'error');
          }
        } finally {
          delete classSessionEditForm.dataset.saving;
          resetButtonLoadingState(submitButton);
        }
      });
    }

    if (liveStreamScheduleForm) {
      liveStreamScheduleForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFeedback(liveStreamScheduleModalFeedback);
        clearFeedback(classFeedback);
        const submitButton = event.submitter || liveStreamScheduleForm.querySelector('button[type="submit"], input[type="submit"]');

        const startsAt = (liveStreamStartsAt && liveStreamStartsAt.value ? liveStreamStartsAt.value : '').trim();
        const note = (liveStreamNote && liveStreamNote.value ? liveStreamNote.value : '').trim();

        if (!startsAt) {
          showFeedback(liveStreamScheduleModalFeedback, 'Start date/time is required.', 'error');
          return;
        }
        setButtonLoadingState(submitButton, 'Saving...');

        try {
          await request('/api/admin/live-stream-schedule', {
            method: 'PUT',
            body: JSON.stringify({ startsAt, note }),
          });

          hideModal(liveStreamScheduleModal, liveStreamScheduleModalElement);
          await loadLiveStreamSchedule();
          showFeedback(classFeedback, 'Live stream countdown updated successfully.', 'success');
        } catch (error) {
          showFeedback(liveStreamScheduleModalFeedback, error.message, 'error');
        } finally {
          resetButtonLoadingState(submitButton);
        }
      });
    }

    if (questionAnswerForm) {
      questionAnswerForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        clearFeedback(questionAnswerModalFeedback);
        clearFeedback(questionFeedback);
        const submitButton = event.submitter || questionAnswerForm.querySelector('button[type="submit"], input[type="submit"]');

        const questionId = (questionAnswerId.value || '').trim();
        const answer = (questionAnswerInput.value || '').trim();

        if (!questionId || !answer) {
          showFeedback(questionAnswerModalFeedback, 'Answer is required.', 'error');
          return;
        }
        setButtonLoadingState(submitButton, 'Saving...');

        try {
          await request(`/api/admin/questions/${questionId}/answer`, {
            method: 'PUT',
            body: JSON.stringify({ answer }),
          });

          questionAnswerForm.reset();
          hideModal(questionAnswerModal, questionAnswerModalElement);
          state.answerQueue = [];
          await loadQuestions();
          await refreshBadges();
          showFeedback(questionFeedback, 'Answer updated successfully.', 'success');
        } catch (error) {
          showFeedback(questionAnswerModalFeedback, error.message, 'error');
        } finally {
          resetButtonLoadingState(submitButton);
        }
      });
    }

    if (questionAnswerSelect) {
      questionAnswerSelect.addEventListener('change', (event) => {
        const selectedId = event.target.value;
        syncQuestionAnswerFormById(selectedId);
      });
    }

    if (answerQuestionsBtn) {
      answerQuestionsBtn.addEventListener('click', async () => {
        setButtonLoadingState(answerQuestionsBtn, 'Loading questions...');
        try {
          const payload = await request('/api/admin/questions?status=unanswered');
          state.answerQueue = payload.questions || [];
          if (!state.answerQueue.length) {
            showFeedback(questionFeedback, 'No questions available to answer.', 'success');
            await refreshBadges();
            return;
          }
          openQuestionAnswerEditor({ includeOnlyUnanswered: true, selectedId: state.answerQueue[0]._id });
        } catch (error) {
          showFeedback(questionFeedback, error.message, 'error');
        } finally {
          resetButtonLoadingState(answerQuestionsBtn);
        }
      });
    }

    adminList?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-action="delete-admin"]');
      if (!button) {
        return;
      }

      const { id } = button.dataset;
      if (!id || !(await confirmDelete('Delete this admin account?'))) {
        return;
      }

      try {
        await request(`/api/admin/admins/${id}`, { method: 'DELETE' });
        await refreshSection();
        showFeedback(adminFeedback, 'Admin deleted successfully.', 'success');
      } catch (error) {
        showFeedback(adminFeedback, error.message, 'error');
      }
    });

    questionList?.addEventListener('click', async (event) => {
      const editButton = event.target.closest('[data-action="edit-answer"]');
      if (editButton) {
        const { id } = editButton.dataset;
        openQuestionAnswerEditor({
          includeOnlyUnanswered: false,
          selectedId: id,
        });
        return;
      }

      const button = event.target.closest('[data-action="delete-question"]');
      if (!button) {
        return;
      }

      const { id } = button.dataset;
      if (!id || !(await confirmDelete('Delete this question?'))) {
        return;
      }

      try {
        await request(`/api/admin/questions/${id}`, { method: 'DELETE' });
        await refreshSection();
        showFeedback(questionFeedback, 'Question deleted successfully.', 'success');
      } catch (error) {
        showFeedback(questionFeedback, error.message, 'error');
      }
    });

    articleList?.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-action="delete-article"]');
      if (!button) {
        return;
      }

      const { id } = button.dataset;
      if (!id || !(await confirmDelete('Delete this article?'))) {
        return;
      }

      try {
        await request(`/api/admin/articles/${id}`, { method: 'DELETE' });
        await refreshSection();
        showFeedback(articleFeedback, 'Article deleted successfully.', 'success');
      } catch (error) {
        showFeedback(articleFeedback, error.message, 'error');
      }
    });

    classList?.addEventListener('click', async (event) => {
      const startButton = event.target.closest('[data-action="start-class-session"]');
      if (startButton) {
        const { id } = startButton.dataset;
        if (!id || !(await confirmDelete('Start live class with this session? This will set the current active session.', {
          confirmTitle: 'Confirm Start',
          confirmText: 'Start',
          confirmVariant: 'success',
        }))) {
          return;
        }

        try {
          await request('/api/admin/live-class/start', {
            method: 'POST',
            body: JSON.stringify({ sessionId: id }),
          });
          await loadLiveClassStatus();
          await loadClassSessions();
          showFeedback(classFeedback, 'Live class started successfully.', 'success');
        } catch (error) {
          showFeedback(classFeedback, error.message, 'error');
        }
        return;
      }

      const viewButton = event.target.closest('[data-action="view-class-session"]');
      if (viewButton) {
        const { id } = viewButton.dataset;
        if (!id || !classSessionUsersList || !classSessionUsersTitle) {
          return;
        }

        classSessionUsersTitle.textContent = 'Active Subscribers';
        classSessionUsersList.innerHTML = '<li class="text-muted">Loading active subscribers...</li>';
        showModal(classSessionUsersModal, classSessionUsersModalElement);

        try {
          const payload = await request(`/api/admin/class-sessions/${id}/users`);
          classSessionUsersTitle.textContent = payload.classSession.title;

          if (!payload.users || !payload.users.length) {
            classSessionUsersList.innerHTML = '<li class="text-muted">No active subscribers for this session.</li>';
            return;
          }

          classSessionUsersList.innerHTML = payload.users
            .map(
              (user) => `
                <li class="admin-item">
                  <div>
                    <p class="admin-item-title">${escapeHtml(user.username)}</p>
                    <small class="text-muted">Phone: ${escapeHtml(user.phoneNumber || 'N/A')} | Payment: ${escapeHtml(user.paymentMethod || 'N/A')} - ${escapeHtml(user.paymentReference || 'N/A')}</small>
                    <small class="d-block text-muted">Registered: ${escapeHtml(formatDateTime(user.createdAt))}</small>
                  </div>
                  <span class="badge text-bg-success">
                    Active (expires ${escapeHtml(formatDateTime(user.accessExpiresAt))})
                  </span>
                </li>
              `
            )
            .join('');
        } catch (error) {
          classSessionUsersList.innerHTML = `<li class="text-danger">${escapeHtml(error.message)}</li>`;
        }

        return;
      }

      const editButton = event.target.closest('[data-action="edit-class-session"]');
      if (editButton) {
        const { id } = editButton.dataset;
        const session = state.classSessions.find((item) => String(item._id) === String(id));

        if (!session || !classSessionEditId || !classSessionEditTitle) {
          showFeedback(classFeedback, 'Unable to load session for editing.', 'error');
          return;
        }

        clearFeedback(classSessionEditModalFeedback);
        classSessionEditId.value = session._id;
        classSessionEditTitle.value = session.title || '';
        if (classSessionEditInstructors) {
          const ids = (session.instructors || []).map(admin => String(admin._id));
          classSessionEditInstructors.querySelectorAll('input').forEach(input => { input.checked = ids.includes(input.value); });
          updateInstructorSummary(classSessionEditInstructors);
        }
        if (classSessionEditPrice) {
          classSessionEditPrice.value = Number.isFinite(Number(session.price)) ? Number(session.price).toFixed(2) : '0.00';
        }
        if (classSessionEditAccessDurationDays) {
          classSessionEditAccessDurationDays.value = Number.isFinite(Number(session.accessDurationDays))
            ? String(session.accessDurationDays)
            : '30';
        }
        if (classSessionEditAlertAdmin) {
          classSessionEditAlertAdmin.value = session.registrationAlertAdmin && session.registrationAlertAdmin._id
            ? String(session.registrationAlertAdmin._id)
            : '';
        }
        if (classSessionEditStartDate) {
          classSessionEditStartDate.value = toDateInputValue(session.schedule && session.schedule.startDate ? session.schedule.startDate : '');
        }
        if (classSessionEditStartTime) {
          classSessionEditStartTime.value = session.schedule && session.schedule.startTime
            ? session.schedule.startTime
            : '18:00';
        }
        if (classSessionEditDurationMinutes) {
          classSessionEditDurationMinutes.value = session.schedule && session.schedule.durationMinutes
            ? session.schedule.durationMinutes
            : 60;
        }
        if (classSessionEditFrequency) {
          classSessionEditFrequency.value = session.schedule && session.schedule.frequency === 'daily'
            ? 'daily'
            : 'weekly';
          syncScheduleInputs('edit');
        }
        setWeekDayInputs(
          classSessionEditWeekDayInputs,
          session.schedule && Array.isArray(session.schedule.weekDays) ? session.schedule.weekDays : []
        );
        const editTimes = new Map((session.schedule?.dayTimes || []).map(item => [Number(item.day), item.time]));
        classSessionEditDayTimeInputs.forEach(input => {
          input.value = editTimes.get(Number(input.dataset.dayTime)) || session.schedule?.startTime || '18:00';
        });
        syncScheduleInputs('edit');
        showModal(classSessionEditModal, classSessionEditModalElement);
        return;
      }

      const archiveButton = event.target.closest('[data-action="archive-class-session"]');
      if (archiveButton) {
        const { id } = archiveButton.dataset;
        if (!id || !(await confirmDelete('Archive this session? New registrations and classes will stop. Existing subscribers keep access to released materials until their access expires.', {
          confirmTitle: 'Archive Session', confirmText: 'Archive', confirmVariant: 'warning',
        }))) return;
        try {
          await request(`/api/admin/class-sessions/${id}/archive`, { method: 'POST' });
          await refreshSection();
          showFeedback(classFeedback, 'Session archived. It is available under Archived sessions.', 'success');
        } catch (error) {
          showFeedback(classFeedback, error.message, 'error');
        }
        return;
      }

      const button = event.target.closest('[data-action="delete-class-session"]');
      if (!button) {
        return;
      }

      const { id } = button.dataset;
      if (!id || !(await confirmDelete('Permanently delete this empty class session? Sessions with registrations or offline lessons must be archived instead.'))) {
        return;
      }

      try {
        await request(`/api/admin/class-sessions/${id}`, { method: 'DELETE' });
        await refreshSection();
        showFeedback(classFeedback, 'Class session deleted successfully.', 'success');
      } catch (error) {
        showFeedback(classFeedback, error.message, 'error');
      }
    });

    if (endLiveClassBtn) {
      endLiveClassBtn.addEventListener('click', async () => {
        clearFeedback(classFeedback);

        if (!(await confirmDelete('End the current live class?', {
          confirmTitle: 'Confirm End',
          confirmText: 'End',
          confirmVariant: 'warning',
        }))) {
          return;
        }

        try {
          await request('/api/admin/live-class/end', { method: 'POST' });
          await loadLiveClassStatus();
          await loadClassSessions();
          showFeedback(classFeedback, 'Live class ended successfully.', 'success');
        } catch (error) {
          showFeedback(classFeedback, error.message, 'error');
        }
      });
    }

    if (clearLiveStreamScheduleBtn) {
      clearLiveStreamScheduleBtn.addEventListener('click', async () => {
        clearFeedback(classFeedback);
        if (!(await confirmDelete('Clear incoming live video countdown from home page?', {
          confirmTitle: 'Clear Countdown',
          confirmText: 'Clear',
          confirmVariant: 'secondary',
        }))) {
          return;
        }

        try {
          await request('/api/admin/live-stream-schedule', { method: 'DELETE' });
          await loadLiveStreamSchedule();
          showFeedback(classFeedback, 'Live stream countdown cleared.', 'success');
        } catch (error) {
          showFeedback(classFeedback, error.message, 'error');
        }
      });
    }

    if (joinLiveClassBtn) {
      joinLiveClassBtn.addEventListener('click', () => {
        if (joinLiveClassBtn.hasAttribute('disabled')) {
          return;
        }
        window.location.href = '/live_class/admin';
      });
    }

    categoryList?.addEventListener('click', async (event) => {
      const editButton = event.target.closest('[data-action="edit-category"]');
      if (editButton) {
        const { id } = editButton.dataset;
        const category = state.categories.find((item) => String(item._id) === String(id));

        if (!category || !categoryEditForm || !categoryEditId || !categoryEditTitle) {
          showFeedback(categoryFeedback, 'Unable to load category editor.', 'error');
          return;
        }

        clearFeedback(categoryEditModalFeedback);
        categoryEditId.value = category._id;
        categoryEditTitle.value = category.title || '';
        showModal(categoryEditModal, categoryEditModalElement);
        return;
      }

      const button = event.target.closest('[data-action="delete-category"]');
      if (!button) {
        return;
      }

      const { id } = button.dataset;
      if (!id || !(await confirmDelete('Delete this category and all videos inside it?'))) {
        return;
      }

      try {
        await request(`/api/admin/video-categories/${id}`, { method: 'DELETE' });
        if (state.activeCategory === id) {
          state.activeCategory = '';
        }
        await refreshSection();
        showFeedback(categoryFeedback, 'Category deleted successfully.', 'success');
      } catch (error) {
        showFeedback(categoryFeedback, error.message, 'error');
      }
    });

    videoList?.addEventListener('click', async (event) => {
      const previewButton = event.target.closest('[data-action="preview-video"]');
      if (previewButton) {
        const { id } = previewButton.dataset;
        const video = state.videos.find((item) => String(item._id) === String(id));

        if (!video || !videoPreviewFrame || !videoPreviewTitle) {
          showFeedback(videoFeedback, 'Unable to preview this video.', 'error');
          return;
        }

        videoPreviewTitle.textContent = video.title || 'Video Preview';
        videoPreviewFrame.src = video.youtubeUrl;
        showModal(videoPreviewModal, videoPreviewModalElement);
        return;
      }

      const button = event.target.closest('[data-action="delete-video"]');
      if (!button) {
        return;
      }

      const { id } = button.dataset;
      if (!id || !(await confirmDelete('Delete this video?'))) {
        return;
      }

      try {
        await request(`/api/admin/videos/${id}`, { method: 'DELETE' });
        await refreshSection();
        showFeedback(videoFeedback, 'Video deleted successfully.', 'success');
      } catch (error) {
        showFeedback(videoFeedback, error.message, 'error');
      }
    });

    if (videoPreviewModalElement && videoPreviewFrame) {
      videoPreviewModalElement.addEventListener('hidden.bs.modal', () => {
        videoPreviewFrame.src = '';
      });
    }

    if (collection) collection.refresh();
    else refreshSection().catch(error => {
      const target = document.getElementById('dashboardLoadError');
      if (target) { target.textContent = error.message; target.classList.remove('d-none'); }
    });
  }

  if (document.readyState === 'complete') {
    initAdminDashboard();
  } else {
    window.addEventListener('load', initAdminDashboard, { once: true });
  }
})();
