import express from 'express';

function validateBackupPayload(body) {
  if (!body || typeof body !== 'object') {
    return 'Request body must be a JSON object.';
  }
  if (!body.deviceId || typeof body.deviceId !== 'string' || !body.deviceId.trim()) {
    return 'deviceId is required.';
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
      const validationError = validateBackupPayload(req.body);
      if (validationError) {
        return res.status(400).json({ error: validationError });
      }

      const deviceId = req.body.deviceId.trim();
      const stats = computeStats(req.body.data);
      const snapshot = await repository.createSnapshot({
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

      return res.status(201).json({
        message: 'Backup saved to MongoDB.',
        snapshot: {
          id: snapshot._id,
          deviceId: snapshot.deviceId,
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

  router.get('/latest', async (req, res, next) => {
    try {
      const deviceId = String(req.query.deviceId || '').trim();
      if (!deviceId) {
        return res.status(400).json({ error: 'deviceId query parameter is required.' });
      }
      const snapshot = await repository.getLatestSnapshot(deviceId);
      if (!snapshot) {
        return res.status(404).json({ error: 'No backup found for this deviceId.' });
      }
      return res.json({ snapshot });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/history', async (req, res, next) => {
    try {
      const deviceId = String(req.query.deviceId || '').trim();
      if (!deviceId) {
        return res.status(400).json({ error: 'deviceId query parameter is required.' });
      }
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
      const history = await repository.listSnapshots(deviceId, limit);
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
      return res.json({ snapshot });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:id', async (req, res, next) => {
    try {
      const deleted = await repository.deleteSnapshotById(req.params.id);
      if (!deleted) {
        return res.status(404).json({ error: 'Snapshot not found.' });
      }
      return res.json({ message: 'Snapshot deleted.', id: req.params.id });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
