const dashboardSections = [
  { id: 'overview', label: 'Overview', icon: 'bi-grid-1x2', description: 'A clear view of what needs your attention.' },
  { id: 'sessions', label: 'Classes & Sessions', icon: 'bi-camera-video', description: 'Manage your timetable, instructors, subscribers, and live classes.' },
  { id: 'registrations', label: 'Registrations', icon: 'bi-person-check', badge: 'pendingRegistrations', description: 'Review payment proofs and manage access approvals.' },
  { id: 'live-video', label: 'Home Live Video', icon: 'bi-broadcast', description: 'Schedule the public homepage video and its countdown.' },
  { id: 'questions', label: 'Questions', icon: 'bi-chat-square-text', badge: 'unansweredQuestions', description: 'Respond to your community and maintain published answers.' },
  { id: 'articles', label: 'Articles', icon: 'bi-journal-richtext', description: 'Continue your drafts and manage published articles.' },
  { id: 'videos', label: 'Video Library', icon: 'bi-collection-play', description: 'Organize recorded videos and their categories.' },
  { id: 'admins', label: 'Administrators', icon: 'bi-people', description: 'Manage the people who keep the foundation running.' },
].map(section => ({ ...section, href: section.id === 'overview' ? '/dashboard' : `/dashboard/${section.id}` }));

function dashboardLocals(id = 'overview') {
  const current = dashboardSections.find(section => section.id === id);
  return current ? { dashboardSections, dashboardSection: id, dashboardCurrent: current, title: `${current.label} | Admin Dashboard` } : null;
}

module.exports = { dashboardSections, dashboardLocals };
