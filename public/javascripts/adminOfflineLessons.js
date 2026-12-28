(() => {
  const form = document.querySelector('#offlineDraftForm');
  if (!form) return;
  const sessionId = form.dataset.sessionId;
  const feedback = document.querySelector('#offlineFeedback');
  const endpoint = `/api/admin/sessions/${encodeURIComponent(sessionId)}/offline`;
  const occurrence = form.querySelector('[name=startsAt]');
  const confirmation = form.querySelector('#offlineConfirmMissed');
  const confirmationRow = form.querySelector('#offlineMissedConfirmation');
  const timingHint = form.querySelector('#offlineTimingHint');

  function selectedKind() { return occurrence.selectedOptions[0]?.dataset.kind || ''; }
  function updateTiming() {
    const missed = selectedKind() === 'replacement';
    confirmationRow.hidden = !missed;
    confirmation.required = missed;
    if (!missed) confirmation.checked = false;
    timingHint.textContent = missed
      ? 'This class time has passed. Once you publish, active subscribers can access the replacement immediately.'
      : selectedKind() === 'scheduled'
        ? 'Publish in advance. Active subscribers can access materials only when this class starts.'
        : 'Choose an occurrence to see when students can access its materials.';
  }
  occurrence.addEventListener('change', updateTiming);
  updateTiming();

  function notice(message, error = false) {
    feedback.classList.remove('d-none', 'alert-danger', 'alert-success');
    feedback.classList.add(error ? 'alert-danger' : 'alert-success');
    feedback.dataset.feedbackType = error ? 'error' : 'success';
    feedback.setAttribute('role', error ? 'alert' : 'status');
    feedback.textContent = message;
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'btn-close';
    dismiss.setAttribute('aria-label', 'Dismiss message');
    dismiss.addEventListener('click', () => {
      feedback.classList.add('d-none');
      feedback.textContent = '';
    });
    feedback.append(dismiss);
  }
  async function request(url, body) {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    if (response.redirected || !response.headers.get('Content-Type')?.includes('application/json')) {
      throw new Error('Your session may have expired. Sign in again and retry.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  }
  async function busy(button, work) {
    const text = button.textContent;
    button.disabled = true;
    button.textContent = 'Working...';
    try { return await work(); } finally { button.disabled = false; button.textContent = text; }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('[type=submit]');
    try {
      await busy(button, () => request(endpoint, {
        startsAt: form.querySelector('[name=startsAt]').value,
        confirmMissed: selectedKind() === 'replacement' && confirmation.checked,
      }));
      location.reload();
    } catch (error) { notice(error.message, true); }
  });

  const lessonPanels = [...document.querySelectorAll('.offline-lesson-details')];
  lessonPanels.forEach(panel => panel.addEventListener('toggle', () => {
    if (panel.open) lessonPanels.forEach(other => { if (other !== panel) other.open = false; });
  }));

  document.querySelectorAll('.offline-lesson').forEach(lesson => {
    const lessonUrl = `${endpoint}/${encodeURIComponent(lesson.dataset.lessonId)}`;
    const uploadForm = lesson.querySelector('.offlineUploadForm');
    const status = lesson.querySelector('.offline-upload-status');
    const materialRows = [...lesson.querySelectorAll('.offline-material-row')];
    const publish = lesson.querySelector('[data-publish-lesson]');
    const publishHelp = lesson.querySelector('[data-publish-help]');
    const checkMaterials = lesson.querySelector('[data-check-lesson-materials]');
    const panel = lesson.querySelector('.offline-lesson-details');
    let checkingMaterials = false;
    let statusCheckError = '';
    let pollTimer;

    function updatePublishState() {
      if (!publish) return;
      const ready = materialRows.filter(row => row.dataset.materialStatus === 'ready').length;
      const processing = materialRows.some(row => row.dataset.materialStatus === 'processing');
      const uploading = materialRows.some(row => row.dataset.materialStatus === 'uploading');
      const failed = materialRows.some(row => ['failed', 'deleting'].includes(row.dataset.materialStatus));
      publish.disabled = ready !== materialRows.length || materialRows.length === 0;
      checkMaterials.hidden = !processing && !uploading;
      publishHelp.textContent = failed
        ? 'Remove failed materials before publishing this lesson.'
        : processing
          ? `${ready} of ${materialRows.length} materials ready. Video processing is checked automatically while this draft is open.`
          : uploading
            ? `${ready} of ${materialRows.length} materials ready. Check the remaining upload or remove it and try again.`
            : `All ${ready} materials are ready. Publish now or add another material first.`;
      if (statusCheckError) publishHelp.textContent += ` Status check failed: ${statusCheckError}`;
      if (processing && !pollTimer) {
        pollTimer = window.setInterval(() => checkPendingMaterials(false), 15000);
      } else if (!processing && pollTimer) {
        window.clearInterval(pollTimer);
        pollTimer = undefined;
      }
    }

    async function refreshMaterial(row) {
      const result = await request(`${lessonUrl}/materials/${encodeURIComponent(row.dataset.materialId)}/finish`);
      row.dataset.materialStatus = result.status;
      row.querySelector('.offline-material-state').textContent = result.status;
      if (result.status === 'ready' || result.status === 'failed') {
        const checkButton = row.querySelector('[data-finish-material]');
        if (checkButton) checkButton.hidden = true;
      }
      statusCheckError = '';
      updatePublishState();
      return result;
    }

    async function checkPendingMaterials(includeUploading) {
      if (!panel.isConnected || checkingMaterials || !panel.open || (!includeUploading && document.hidden)) return;
      const pending = materialRows.filter(row => row.dataset.materialStatus === 'processing'
        || (includeUploading && row.dataset.materialStatus === 'uploading'));
      if (!pending.length) return;
      checkingMaterials = true;
      let firstError;
      try {
        for (const row of pending) {
          try { await refreshMaterial(row); } catch (error) { firstError ||= error; }
        }
        statusCheckError = firstError?.message || '';
        updatePublishState();
      } finally { checkingMaterials = false; }
    }

    if (publish) {
      updatePublishState();
      if (panel.open) window.setTimeout(() => checkPendingMaterials(false), 1000);
      panel.addEventListener('toggle', () => { if (panel.open) checkPendingMaterials(false); });
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && panel.open) checkPendingMaterials(false);
      });
      checkMaterials.addEventListener('click', async () => {
        await busy(checkMaterials, () => checkPendingMaterials(true));
      });
    }
    if (uploadForm) {
      const titleInput = uploadForm.querySelector('[name=title]');
      const typeInput = uploadForm.querySelector('[name=kind]');
      const fileInput = uploadForm.querySelector('[name=file]');
      const durationInput = uploadForm.querySelector('[name=maxDurationMinutes]');
      const uploadButton = uploadForm.querySelector('[type=submit]');
      const typeStep = uploadForm.querySelector('[data-type-step]');
      const fileStep = uploadForm.querySelector('[data-file-step]');
      const durationStep = uploadForm.querySelector('[data-duration-step]');
      const uploadStep = uploadForm.querySelector('[data-upload-step]');
      const fileLabel = uploadForm.querySelector('.offline-file-label');
      const fileHelp = uploadForm.querySelector('.offline-file-help');
      const fileFeedback = uploadForm.querySelector('.offline-file-feedback');
      let uploading = false;
      const allowedTypes = {
        video: ['video/mp4', 'video/quicktime', 'video/webm'],
        audio: ['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/webm'],
        pdf: ['application/pdf'],
      };
      const typeLabel = { video: 'video', audio: 'audio', pdf: 'PDF' };
      const maxBytes = { video: 5 * 1024 * 1024 * 1024, audio: 300 * 1024 * 1024, pdf: 30 * 1024 * 1024 };
      function clearFileFeedback() {
        fileFeedback.textContent = '';
        fileFeedback.classList.add('d-none');
      }
      function showFileFeedback(message) {
        fileFeedback.textContent = message;
        fileFeedback.classList.remove('d-none');
      }
      function validFile() {
        const kind = typeInput.value;
        const file = fileInput.files[0];
        return Boolean(file && allowedTypes[kind]?.includes(file.type) && file.size > 0 && file.size <= maxBytes[kind]);
      }
      function validDuration() {
        const value = Number(durationInput.value);
        return durationInput.value !== '' && Number.isInteger(value) && value >= 1 && value <= 240;
      }
      function syncSteps() {
        const hasTitle = titleInput.value.trim().length > 0 && titleInput.value.trim().length <= 120;
        const hasType = hasTitle && Boolean(allowedTypes[typeInput.value]);
        const hasFile = hasType && validFile();
        const needsDuration = hasFile && typeInput.value === 'video';
        const canUpload = hasFile && (!needsDuration || validDuration());
        typeStep.hidden = !hasTitle;
        typeInput.disabled = !hasTitle || uploading;
        fileStep.hidden = !hasType;
        fileInput.disabled = !hasType || uploading;
        durationStep.hidden = !needsDuration;
        durationInput.disabled = !needsDuration || uploading;
        uploadStep.hidden = !canUpload;
        uploadButton.disabled = !canUpload || uploading;
        titleInput.disabled = uploading;
      }
      titleInput.addEventListener('input', syncSteps);
      typeInput.addEventListener('change', () => {
        const kind = typeInput.value;
        fileInput.value = '';
        fileInput.accept = allowedTypes[kind]?.join(',') || '';
        fileLabel.textContent = kind ? `${typeLabel[kind]} file` : 'File';
        fileHelp.textContent = kind
          ? `Choose a ${typeLabel[kind]} file from your device. Selecting the type above does not select a file.`
          : 'Choose a file from your device.';
        clearFileFeedback();
        syncSteps();
      });
      fileInput.addEventListener('change', () => {
        clearFileFeedback();
        const file = fileInput.files[0];
        const kind = typeInput.value;
        if (file && !allowedTypes[kind]?.includes(file.type)) {
          showFileFeedback(`This file is not a supported ${typeLabel[kind]} format. Choose another file.`);
        } else if (file && (file.size < 1 || file.size > maxBytes[kind])) {
          showFileFeedback(`The ${typeLabel[kind]} file is empty or exceeds the allowed size. Choose another file.`);
        }
        syncSteps();
      });
      durationInput.addEventListener('input', syncSteps);
      syncSteps();
      uploadForm.addEventListener('submit', async event => {
        event.preventDefault();
        const file = fileInput.files[0];
        const title = titleInput.value.trim();
        const kind = typeInput.value;
        const button = uploadButton;
        if (!title || !allowedTypes[kind]) {
          status.textContent = 'Enter a material title, then choose a type.';
          titleInput.focus();
          return;
        }
        if (!file) {
          showFileFeedback(`Choose a ${typeLabel[kind]} file from your device before uploading.`);
          fileInput.focus();
          return;
        }
        if (!validFile()) {
          showFileFeedback(`This ${typeLabel[kind]} file has an unsupported type or size. Choose another file.`);
          fileInput.focus();
          return;
        }
        if (kind === 'video' && !validDuration()) {
          status.textContent = 'Enter a maximum video length from 1 to 240 minutes.';
          durationInput.focus();
          return;
        }
        clearFileFeedback();
        try {
          uploading = true;
          syncSteps();
          await busy(button, async () => {
            status.classList.remove('text-danger');
            status.textContent = 'Preparing private upload...';
            const upload = await request(`${lessonUrl}/materials`, {
              kind, title, mimeType: file.type, sizeBytes: file.size,
              maxDurationMinutes: uploadForm.querySelector('[name=maxDurationMinutes]').value,
            });
            if (kind === 'video') {
              const chunkSize = 5 * 1024 * 1024;
              let offset = 0;
              let failures = 0;
              while (offset < file.size) {
                const end = Math.min(offset + chunkSize, file.size);
                try {
                  const response = await fetch(upload.uploadUrl, {
                    method: 'PATCH',
                    headers: { 'Tus-Resumable': '1.0.0', 'Upload-Offset': String(offset), 'Content-Type': 'application/offset+octet-stream' },
                    body: file.slice(offset, end),
                  });
                  if (!response.ok) throw new Error(`Video upload returned ${response.status}.`);
                  const serverOffset = Number(response.headers.get('Upload-Offset'));
                  offset = Number.isSafeInteger(serverOffset) && serverOffset >= end ? serverOffset : end;
                  failures = 0;
                } catch (error) {
                  if (++failures > 3) throw new Error('Video upload interrupted. Remove this material and try again.');
                  status.textContent = `Connection interrupted. Retrying (${failures}/3)...`;
                  await new Promise(resolve => setTimeout(resolve, failures * 1000));
                  const head = await fetch(upload.uploadUrl, { method: 'HEAD', headers: { 'Tus-Resumable': '1.0.0' } });
                  if (!head.ok) throw new Error('Upload cannot resume. Remove this material and try again.');
                  const rawOffset = head.headers.get('Upload-Offset');
                  const serverOffset = Number(rawOffset);
                  if (rawOffset === null || !Number.isSafeInteger(serverOffset) || serverOffset < 0 || serverOffset > file.size) {
                    throw new Error('Upload offset unavailable. Remove this material and try again.');
                  }
                  offset = serverOffset;
                }
                status.textContent = `Uploading video: ${Math.round(100 * offset / file.size)}%`;
              }
            } else {
              const response = await fetch(upload.uploadUrl, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
              if (!response.ok) throw new Error('File upload failed. Check your R2 CORS settings and retry.');
            }
            const result = await request(`${lessonUrl}/materials/${upload.materialId}/finish`);
            status.textContent = result.status === 'processing' ? 'Video is processing. Its status will update automatically while this draft is open.'
              : result.status === 'failed' ? 'Video processing failed. Remove it and retry with a suitable duration limit.'
                : 'Upload complete.';
          });
          location.reload();
        } catch (error) { status.textContent = error.message; status.classList.add('text-danger'); }
        finally { uploading = false; syncSteps(); }
      });
    }
    lesson.querySelectorAll('[data-finish-material]').forEach(button => button.addEventListener('click', async () => {
      try {
        const row = button.closest('.offline-material-row');
        await busy(button, () => refreshMaterial(row));
      } catch (error) { notice(error.message, true); }
    }));
    lesson.querySelectorAll('[data-remove-material]').forEach(button => button.addEventListener('click', async () => {
      if (!window.confirm('Remove this material from the draft?')) return;
      try {
        await busy(button, async () => {
          const response = await fetch(`${lessonUrl}/materials/${encodeURIComponent(button.dataset.removeMaterial)}`, { method: 'DELETE' });
          if (response.redirected) throw new Error('Your session expired. Sign in again.');
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error || 'Unable to remove material.');
        });
        location.reload();
      } catch (error) { notice(error.message, true); }
    }));
    const deleteDraft = lesson.querySelector('[data-delete-draft]');
    if (deleteDraft) deleteDraft.addEventListener('click', async () => {
      if (!window.confirm('Delete this empty draft?')) return;
      try {
        await busy(deleteDraft, async () => {
          const response = await fetch(lessonUrl, { method: 'DELETE' });
          if (response.redirected) throw new Error('Your session expired. Sign in again.');
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw new Error(data.error || 'Unable to delete draft.');
        });
        location.reload();
      } catch (error) { notice(error.message, true); }
    });
    if (publish) publish.addEventListener('click', async () => {
      const now = Date.now();
      if (new Date(lesson.dataset.startsAt).getTime() <= now && now < new Date(lesson.dataset.endsAt).getTime()) {
        notice('This class is still in progress. Wait until it ends before publishing a missed-class replacement.', true);
        return;
      }
      const correction = lesson.dataset.correction === 'true';
      const missed = now >= new Date(lesson.dataset.endsAt).getTime();
      const unsavedMaterial = uploadForm && (uploadForm.querySelector('[name=title]').value.trim()
        || uploadForm.querySelector('[name=file]').files.length);
      const prompt = (correction
        ? 'Publish this correction now and notify active subscribers? The archived version remains unavailable.'
        : missed
        ? 'Confirm this class was missed. Publish its replacement now and notify active subscribers?'
        : 'Schedule this lesson? Students will get access and notifications when class starts.')
        + (unsavedMaterial ? ' The material currently entered has not been uploaded and will not be included.' : '');
      if (!window.confirm(prompt)) return;
      try {
        await busy(publish, () => request(`${lessonUrl}/publish`, { confirmMissed: missed && !correction }));
        location.reload();
      } catch (error) { notice(error.message, true); }
    });
    const cancel = lesson.querySelector('[data-cancel-lesson]');
    if (cancel) cancel.addEventListener('click', async () => {
      if (!window.confirm('Cancel this scheduled release and return it to draft?')) return;
      try {
        await busy(cancel, () => request(`${lessonUrl}/cancel`));
        location.reload();
      } catch (error) { notice(error.message, true); }
    });
    const archive = lesson.querySelector('[data-archive-lesson]');
    if (archive) archive.addEventListener('click', async () => {
      if (!window.confirm('Archive this released lesson and start a correction draft? The old materials will disappear from the app. Previously issued temporary media links may work until they expire. Student progress and the original record will be retained.')) return;
      try {
        const result = await busy(archive, () => request(`${lessonUrl}/archive-and-replace`));
        location.assign(`${location.pathname}?draft=${encodeURIComponent(result.replacementId)}#offline-lesson-${encodeURIComponent(result.replacementId)}`);
      } catch (error) { notice(error.message, true); }
    });
  });
})();
