/**
 * Optional shared-secret middleware for sync endpoints.
 * If SYNC_SECRET env var is empty, requests are allowed without a key.
 */
export function requireSyncSecret(syncSecret) {
  return (req, res, next) => {
    const expected = (syncSecret ?? process.env.SYNC_SECRET ?? '').trim();
    if (!expected) {
      return next();
    }
    const provided = String(req.headers['x-sync-key'] || '').trim();
    if (provided !== expected) {
      return res.status(401).json({
        error: 'Unauthorized: invalid or missing x-sync-key header.',
      });
    }
    return next();
  };
}
