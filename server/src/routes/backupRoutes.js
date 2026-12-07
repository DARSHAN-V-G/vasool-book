import express from 'express';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function normalizeDeviceId(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validateBackupPayload(body, authEmail) {
  if (!body || typeof body !== 'object') {
    return 'Request body must be a JSON object.';
  }
  const email = normalizeEmail(authEmail || body.email);
  const deviceId = normalizeDeviceId(body.deviceId || body.legacyDeviceId);
  if (email && !EMAIL_REGEX.test(email)) {
    return 'A valid email address is required.';
  }
  if (!email && !deviceId) {
    return 'email is required.';
  }
  if (!body.data || typeof body.data !== 'object') {
    return 'data object is required.';
  }
  const { borrowers, loans, transactions } = body.data;
  if (!Array.isArray(borrowers) || !Array.isArray(loans) || !Array.isArray(transactions)) {
    return 'data.borrowers, data.loans, and data.transactions must be arrays.';
  }
  return null;
}

function parseOwnerQuery(query, authEmail) {
  const email = normalizeEmail(authEmail || query?.email);
  const deviceId = normalizeDeviceId(query?.deviceId);
  if (email && !EMAIL_REGEX.test(email)) {
    return { error: 'A valid email query parameter is required.' };
  }
  if (!email && !deviceId) {
    return { error: 'email query parameter is required.' };
  }
  return { email, deviceId };
}

function canAccessSnapshot(snapshot, authEmail, fallbackDeviceId = '') {
  if (!snapshot) return false;
  if (!authEmail) return true;
  if (snapshot.email && snapshot.email === authEmail) {
    return true;
  }
  if (!snapshot.email && fallbackDeviceId && snapshot.deviceId === fallbackDeviceId) {
    return true;
  }
  return false;
}

/**
 * Compute authoritative snapshot summary stats from backup arrays.
 */
function computeStats(data) {
  const borrowers = data.borrowers || [];
  const loans = data.loans || [];
  const transactions = data.transactions || [];

  let activeLoanCount = 0;
  let totalOutstanding = 0;

  for (const loan of loans) {
    if (loan.status === 'ACTIVE') {
      activeLoanCount += 1;
      const loanType = loan.loanType ?? loan.loan_type ?? 'WEEKLY';
      if (loanType === 'MONTHLY_INTEREST') {
        const principalRem = Number(
          loan.principalRemaining ?? loan.principal_remaining ?? loan.requestedAmount ?? 0
        );
        totalOutstanding += Math.max(0, principalRem);
      } else {
        const payable = Number(loan.totalPayable ?? loan.total_payable ?? 0);
        const paid = Number(loan.totalPaid ?? loan.total_paid ?? 0);
        totalOutstanding += Math.max(0, payable - paid);
      }
    }
  }

  return {
    borrowerCount: borrowers.length,
    activeLoanCount,
    totalLoanCount: loans.length,
    transactionCount: transactions.length,
    totalOutstanding: Math.round(totalOutstanding * 100) / 100,
  };
}

export function createBackupRouter(repository) {
  const router = express.Router();

  router.post('/', async (req, res, next) => {
    try {
      const authEmail = normalizeEmail(req.auth?.email);
      const validationError = validateBackupPayload(req.body, authEmail);
      if (validationError) {
        return res.status(400).json({ error: validationError });
      }

      const email = authEmail || normalizeEmail(req.body.email);
      const deviceId = normalizeDeviceId(req.body.legacyDeviceId || req.body.deviceId);
      const stats = computeStats(req.body.data);
      const snapshot = await repository.createSnapshot({
        email,
        deviceId,
        appVersion: String(req.body.appVersion || '1.0.0'),
        schemaVersion: Number(req.body.schemaVersion || 1),
        clientTimestamp: String(req.body.clientTimestamp || new Date().toISOString()),
        note: String(req.body.note || ''),
        stats,
        data: {
          settings: req.body.data.settings || {},
          borrowers: req.body.data.borrowers,
          loans: req.body.data.loans,
          transactions: req.body.data.transactions,
        },
      });

      let claimedLegacyCount = 0;
      if (email && deviceId && typeof repository.claimLegacySnapshots === 'function') {
        const claimResult = await repository.claimLegacySnapshots({ email, deviceId });
        claimedLegacyCount = claimResult?.modifiedCount ?? 0;
      }

      return res.status(201).json({
        message: 'Backup saved to MongoDB.',
        claimedLegacyCount,
        snapshot: {
          id: snapshot._id,
          email: snapshot.email || '',
          deviceId: snapshot.deviceId || '',
          createdAt: snapshot.createdAt,
          clientTimestamp: snapshot.clientTimestamp,
          stats: snapshot.stats,
          note: snapshot.note,
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/claim-legacy', async (req, res, next) => {
    try {
      const email = normalizeEmail(req.auth?.email || req.body?.email);
      const deviceId = normalizeDeviceId(req.body?.deviceId);
      if (!email || !EMAIL_REGEX.test(email)) {
        return res.status(400).json({ error: 'A valid email address is required.' });
      }
      if (!deviceId) {
        return res.status(400).json({ error: 'deviceId is required.' });
      }
      if (typeof repository.claimLegacySnapshots !== 'function') {
        return res.status(501).json({ error: 'Legacy migration is not supported by this repository.' });
      }

      const result = await repository.claimLegacySnapshots({ email, deviceId });
      return res.json({
        ok: true,
        email,
        deviceId,
        matchedCount: result.matchedCount ?? 0,
        modifiedCount: result.modifiedCount ?? 0,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/latest', async (req, res, next) => {
    try {
      const owner = parseOwnerQuery(req.query, req.auth?.email);
      if (owner.error) {
        return res.status(400).json({ error: owner.error });
      }
      const snapshot = await repository.getLatestSnapshot(owner);
      if (!snapshot) {
        return res.status(404).json({ error: 'No backup found for this account.' });
      }
      return res.json({ snapshot });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/history', async (req, res, next) => {
    try {
      const owner = parseOwnerQuery(req.query, req.auth?.email);
      if (owner.error) {
        return res.status(400).json({ error: owner.error });
      }
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
      const history = await repository.listSnapshots(owner, limit);
      return res.json({ history });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/:id', async (req, res, next) => {
    try {
      const snapshot = await repository.getSnapshotById(req.params.id);
      if (!snapshot) {
        return res.status(404).json({ error: 'Snapshot not found.' });
      }
      const authEmail = normalizeEmail(req.auth?.email);
      const fallbackDeviceId = normalizeDeviceId(req.query?.deviceId);
      if (!canAccessSnapshot(snapshot, authEmail, fallbackDeviceId)) {
        return res.status(403).json({ error: 'Forbidden: snapshot belongs to another account.' });
      }
      return res.json({ snapshot });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const existing = await repository.getSnapshotById(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Snapshot not found.' });
      }
      const authEmail = normalizeEmail(req.auth?.email);
      const fallbackDeviceId = normalizeDeviceId(req.query?.deviceId);
      if (!canAccessSnapshot(existing, authEmail, fallbackDeviceId)) {
        return res.status(403).json({ error: 'Forbidden: snapshot belongs to another account.' });
      }
      await repository.deleteSnapshotById(req.params.id);
      return res.json({ message: 'Snapshot deleted.', id: req.params.id });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
