function getMessageRecipient(session) {
  if (!session || !session.isLoggedIn) return null;
  // Keep the two account collections isolated, even if their IDs happen to match.
  if (session.admin && session.admin.id) return { adminId: session.admin.id, userId: null };
  if (session.user && session.user.id) return { userId: session.user.id, adminId: null };
  return null;
}

module.exports = { getMessageRecipient };
