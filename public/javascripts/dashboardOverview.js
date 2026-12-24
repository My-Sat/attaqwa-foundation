(function () {
  async function load() {
    const upcoming = document.getElementById('overviewUpcoming');
    if (!upcoming) return;
    try {
      const response = await fetch('/api/admin/dashboard/overview', { headers: { Accept: 'application/json' } });
      if (!response.ok || response.redirected) throw new Error('Unable to load the overview. Please sign in again or refresh to retry.');
      const data = await response.json();
      document.getElementById('dashboardLoadError').classList.add('d-none');
      document.getElementById('overviewSessionCount').textContent = data.sessionCount;
      document.getElementById('overviewDraftCount').textContent = data.draftArticles;
      document.getElementById('overviewLiveClass').textContent = data.liveClass ? `${data.liveClass.title} is live now.` : 'No class is currently live.';
      document.getElementById('overviewLiveVideo').textContent = data.liveVideo
        ? `${new Date(data.liveVideo.startsAt).toLocaleString()}${data.liveVideo.note ? ': ' + data.liveVideo.note : ''}`
        : 'No incoming live video for the moment.';
      upcoming.replaceChildren();
      (data.upcoming || []).forEach(session => {
        const row = document.createElement('li');
        const title = document.createElement('strong');
        title.textContent = session.title;
        const time = document.createElement('time');
        time.dateTime = session.startsAt;
        time.textContent = new Date(session.startsAt).toLocaleString();
        const teachers = document.createElement('small');
        teachers.textContent = session.instructors ? `Instructors: ${session.instructors}` : 'Assign instructors in Classes & Sessions to enable their reminders.';
        row.append(title, time, teachers);
        upcoming.append(row);
      });
      if (!upcoming.children.length) {
        const row = document.createElement('li');
        row.textContent = 'No upcoming classes. Add a session to build your timetable.';
        upcoming.append(row);
      }
    } catch (error) {
      const target = document.getElementById('dashboardLoadError');
      target.textContent = error.message;
      target.classList.remove('d-none');
      upcoming.textContent = 'Timetable unavailable.';
      ['overviewSessionCount', 'overviewDraftCount', 'overviewLiveClass', 'overviewLiveVideo'].forEach(id => {
        document.getElementById(id).textContent = 'Unavailable';
      });
    }
  }
  if (document.readyState === 'complete') load(); else window.addEventListener('load', load, { once: true });
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
})();
