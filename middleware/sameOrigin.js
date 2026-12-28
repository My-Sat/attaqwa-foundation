module.exports = (req, res, next) => {
  if (req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'Cross-site requests are not allowed.' });
  }
  const origin = req.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.host !== req.get('host')) {
        return res.status(403).json({ error: 'Cross-site requests are not allowed.' });
      }
    } catch (_) {
      return res.status(403).json({ error: 'Invalid request origin.' });
    }
  }
  return next();
};
