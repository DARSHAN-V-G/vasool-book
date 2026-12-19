import express from 'express';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function normalizeAppType(value) {
  return typeof value === 'string' && value.trim().toLowerCase() === 'daily'
    ? 'daily'
    : 'weekly';
}

function validateBackupPayload(body, authEmail) {
  if (!body || typeof body !== 'object') {
    return 'Request body must be a JSON object.';
  }
  const email = normalizeEmail(authEmail || body.email);
  if (!email || !EMAIL_REGEX.test(email)) {
    return 'A valid Google email address is required.';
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
  if (!email || !EMAIL_REGEX.test(email)) {
    return { error: 'A valid email query parameter is required.' };
  }
  const appType = normalizeAppType(query?.appType);
  return { email, appType };
}

function canAccessSnapshot(snapshot, authEmail, requestedAppType = null) {
  if (!snapshot) return false;
  if (authEmail && (!snapshot.email || snapshot.email !== authEmail)) {
    return false;
  }
  if (requestedAppType && normalizeAppType(snapshot.appType) !== requestedAppType) {
    return false;
  }
  return true;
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

export function createBackupRouter(repository, allowlistRepository = null) {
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
        code: 'EMAIL_NOT_ALLOWED',
        error:
          'Access denied: this Google email is not authorized for Daily Vasool Book.',
      });
      return false;
    }
    return true;
  };

  router.post('/', async (req, res, next) => {
    try {
      const authEmail = normalizeEmail(req.auth?.email);
      const validationError = validateBackupPayload(req.body, authEmail);
      if (validationError) {
        return res.status(400).json({ error: validationError });
      }

      const email = authEmail || normalizeEmail(req.body.email);
      const userName = String(req.auth?.name || req.body.userName || '').trim();
      const appType = normalizeAppType(req.body.appType);
      if (!(await checkDailyAccessIfNeeded(appType, email, res))) {
        return;
      }
      const stats = computeStats(req.body.data);
      const snapshot = await repository.createSnapshot({
        email,
        userName,
        appType,
        appVersion: String(req.body.appVersion || '1.0.0'),
        schemaVersion: Number(req.body.schemaVersion || 1),
        clientTimestamp: String(req.body.clientTimestamp || new Date().toISOString()),
        note: String(req.body.note || ''),
        stats,
        data: {
          settings: req.body.data.settings || {},
          categories: Array.isArray(req.body.data.categories) ? req.body.data.categories : [],
          borrowers: req.body.data.borrowers,
          loans: req.body.data.loans,
          transactions: req.body.data.transactions,
          trashItems: Array.isArray(req.body.data.trashItems) ? req.body.data.trashItems : [],
          auditLogs: Array.isArray(req.body.data.auditLogs) ? req.body.data.auditLogs : [],
        },
      });

      return res.status(201).json({
        message: 'Backup saved to MongoDB.',
        snapshot: {
          id: snapshot._id,
          email: snapshot.email || '',
          userName: snapshot.userName || '',
          appType: snapshot.appType || 'weekly',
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
      const owner = parseOwnerQuery(req.query, req.auth?.email);
      if (owner.error) {
        return res.status(400).json({ error: owner.error });
      }
      if (!(await checkDailyAccessIfNeeded(owner.appType, owner.email, res))) {
        return;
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
      if (!(await checkDailyAccessIfNeeded(owner.appType, owner.email, res))) {
        return;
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
      const requestedAppType = req.query?.appType
        ? normalizeAppType(req.query.appType)
        : null;
      if (!canAccessSnapshot(snapshot, authEmail, requestedAppType)) {
        return res.status(403).json({ error: 'Forbidden: snapshot belongs to another account or app.' });
      }
      if (
        !(await checkDailyAccessIfNeeded(
          requestedAppType || snapshot.appType,
          authEmail,
          res
        ))
      ) {
        return;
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
      const requestedAppType = req.query?.appType
        ? normalizeAppType(req.query.appType)
        : null;
      if (!canAccessSnapshot(existing, authEmail, requestedAppType)) {
        return res.status(403).json({ error: 'Forbidden: snapshot belongs to another account or app.' });
      }
      if (
        !(await checkDailyAccessIfNeeded(
          requestedAppType || existing.appType,
          authEmail,
          res
        ))
      ) {
        return;
      }
      await repository.deleteSnapshotById(req.params.id);
      return res.json({ message: 'Snapshot deleted.', id: req.params.id });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
