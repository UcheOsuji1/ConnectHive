export function requireTrustedOrigin(req, res, next) {
  const configured = [process.env.CLIENT_URL ?? 'http://localhost:5173', ...(process.env.EXTRA_CLIENT_ORIGINS ?? '').split(',')];
  const origin = req.get('origin');
  if (!origin || !configured.some(value => value?.trim().replace(/\/$/, '') === origin)) {
    return res.status(403).json({ error: 'Open TrueHive in your browser and try again.' });
  }
  next();
}
