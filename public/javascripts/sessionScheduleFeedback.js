(function (root) {
  function createSessionScheduleFeedback(options) {
    const { form, panel, feedback, timeInput, frequencyInput, weekDayInputs, dayTimeInputs = [], modal } = options;
    if (!form || !panel) return { clear() {}, revision() { return 0; }, show() { return false; } };
    const document = panel.ownerDocument;
    let revision = 0;

    function clear() {
      revision += 1;
      panel.classList.add('d-none');
      panel.replaceChildren();
    }

    function addText(tag, text, className) {
      const element = document.createElement(tag);
      element.textContent = text;
      if (className) element.className = className;
      panel.appendChild(element);
      return element;
    }

    function addButton(container, label, action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-sm btn-outline-secondary';
      button.setAttribute('data-no-loading', '');
      button.textContent = label;
      button.addEventListener('click', action);
      container.appendChild(button);
    }

    function show(error, requestRevision) {
      const payload = error.payload;
      if (!payload || payload.code !== 'SESSION_SCHEDULE_CONFLICT') return false;
      // Ignore late responses after the form changed or its modal was closed.
      if (requestRevision !== undefined && requestRevision !== revision) return true;
      clear();
      feedback.textContent = '';
      feedback.classList.add('d-none');
      addText('h6', 'This time is already reserved', 'fw-bold mb-2');
      addText('p', 'Your changes have not been saved. These recurring sessions overlap:', 'mb-2');
      const list = addText('ul', '', 'session-conflict-list');
      (payload.conflicts || []).forEach(conflict => {
        const item = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = conflict.title;
        const schedule = document.createElement('span');
        schedule.className = 'd-block';
        schedule.textContent = conflict.scheduleLabel;
        item.append(title, schedule);
        list.appendChild(item);
      });
      const suggestions = payload.suggestions || [];
      addText('p', suggestions.length
        ? 'Available alternatives for the same days and duration. Choose one, then save again:'
        : 'No alternative start time is available for these days and duration. Change the days, frequency, or duration.', 'mb-2');
      const choices = addText('div', '', 'session-conflict-actions');
      suggestions.forEach(suggestion => {
        addButton(choices, `Use ${suggestion.label}`, () => {
          if (Array.isArray(suggestion.dayTimes)) {
            suggestion.dayTimes.forEach(({ day, time }) => {
              const input = dayTimeInputs.find(item => Number(item.dataset.dayTime) === day);
              if (input) input.value = time;
            });
            const first = dayTimeInputs.find(item => Number(item.dataset.dayTime) === suggestion.dayTimes[0]?.day);
            if (first) first.dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
          } else {
            timeInput.value = suggestion.startTime;
            const weeklyInputs = frequencyInput.value === 'weekly'
              ? dayTimeInputs.filter(item => weekDayInputs.some(day => day.checked && day.value === item.dataset.dayTime)) : [];
            weeklyInputs.forEach(item => { item.value = suggestion.startTime; });
            (weeklyInputs[0] || timeInput).dispatchEvent(new document.defaultView.Event('change', { bubbles: true }));
          }
          clear();
          feedback.classList.remove('d-none', 'text-danger');
          feedback.classList.add('text-success');
          feedback.textContent = `Time changed to ${suggestion.label}. Review and save again; availability will be rechecked.`;
          if (Array.isArray(suggestion.dayTimes)) {
            dayTimeInputs.find(item => Number(item.dataset.dayTime) === suggestion.dayTimes[0]?.day)?.focus();
          } else (frequencyInput.value === 'weekly' ? dayTimeInputs.find(item => !item.disabled) : timeInput)?.focus();
        });
      });
      const actions = addText('div', '', 'session-conflict-actions mt-3');
      addButton(actions, 'Choose another time', () =>
        (frequencyInput.value === 'weekly' ? dayTimeInputs.find(item => !item.disabled) : timeInput)?.focus());
      addButton(actions, 'Change days / frequency', () => {
        const target = frequencyInput.value === 'weekly' && weekDayInputs.length
          ? weekDayInputs[0]
          : frequencyInput;
        target.focus();
      });
      panel.classList.remove('d-none');
      panel.focus();
      return true;
    }

    form.addEventListener('input', clear);
    form.addEventListener('change', clear);
    form.addEventListener('reset', clear);
    if (modal) {
      modal.addEventListener('show.bs.modal', clear);
      modal.addEventListener('hidden.bs.modal', clear);
    }
    return { clear, show, revision: () => revision };
  }

  if (typeof module === 'object' && module.exports) {
    module.exports = createSessionScheduleFeedback;
  } else {
    root.createSessionScheduleFeedback = createSessionScheduleFeedback;
  }
})(typeof window === 'undefined' ? globalThis : window);
