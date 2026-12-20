import express from 'express';

const VALID_ENTITY_TYPES = new Set([
  'CATEGORY',
  'BORROWER',
  'LOAN',
  'TRANSACTION',
]);

function normalizeAppType(value) {
  return typeof value === 'string' && value.trim().toLowerCase() === 'daily'
    ? 'daily'
    : 'weekly';
}

export function createSyncRouter(syncRepository, allowlistRepository = null) {
  const router = express.Router();

  const checkDailyAccessIfNeeded = async (appType, authEmail, res) => {
    if (normalizeAppType(appType) !== 'daily') {
      return true;
    }
    if (!allowlistRepository) {
      return false;
    }
    const allowed = await allowlistRepository.isEmailAllowed(authEmail);
    if (!allowed) {
      res.status(403).json({
        error: 'This Google email is not authorized for Daily Vasool Book.',
        code: 'DAILY_ACCESS_DENIED',
      });
      return false;
    }
    return true;
  };

  router.post('/', async (req, res, next) => {
    try {
      if (!syncRepository) {
        return res.status(503).json({ error: 'Sync repository is unavailable.' });
      }
      const authEmail = req.auth?.email;
      const appType = normalizeAppType(req.body?.appType);
      if (!(await checkDailyAccessIfNeeded(appType, authEmail, res))) {
        return;
      }

      const rawMutations = Array.isArray(req.body?.mutations)
        ? req.body.mutations
        : [];
      for (const m of rawMutations) {
        if (
          !m ||
          !m.mutationId ||
          !VALID_ENTITY_TYPES.has(m.entityType) ||
          !m.entityId ||
          (m.action !== 'UPSERT' && m.action !== 'DELETE')
        ) {
          return res.status(400).json({ error: 'Invalid mutation item in sync payload.' });
        }
      }

      const result = await syncRepository.pushAndPull({
        email: authEmail,
        appType,
        deviceId: String(req.body?.deviceId || ''),
        deviceName: String(req.body?.deviceName || ''),
        clientEpoch: Number(req.body?.syncEpoch) || 1,
        sinceSeq: Math.max(0, Number(req.body?.sinceSeq) || 0),
        mutations: rawMutations,
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.post('/reset-epoch', async (req, res, next) => {
    try {
      if (!syncRepository) {
        return res.status(503).json({ error: 'Sync repository is unavailable.' });
      }
      const authEmail = req.auth?.email;
      const appType = normalizeAppType(req.body?.appType);
      if (!(await checkDailyAccessIfNeeded(appType, authEmail, res))) {
        return;
      }

      const data = req.body?.data;
      if (!data || typeof data !== 'object') {
        return res.status(400).json({ error: 'data object is required.' });
      }

      const result = await syncRepository.resetEpochFromSnapshot({
        email: authEmail,
        appType,
        deviceId: String(req.body?.deviceId || ''),
        deviceName: String(req.body?.deviceName || ''),
        data,
      });

      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
