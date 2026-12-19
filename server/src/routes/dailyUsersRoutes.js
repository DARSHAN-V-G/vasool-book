import crypto from 'node:crypto';
import express from 'express';
import { normalizeAllowedEmail } from '../services/allowlistRepository.js';

function constantTimeMatch(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractAdminKey(req) {
  const headerKey = String(req.headers['x-admin-key'] || '').trim();
  if (headerKey) return headerKey;
  const auth = String(req.headers.authorization || '').trim();
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  return match ? match[1].trim() : '';
}

export function requireAdminKey(adminApiKey) {
  return (req, res, next) => {
    const expected = typeof adminApiKey === 'string' ? adminApiKey.trim() : '';
    if (!expected) {
      return res.status(503).json({
        error: 'ADMIN_API_KEY is not configured on the server.',
      });
    }
    const supplied = extractAdminKey(req);
    if (!constantTimeMatch(supplied, expected)) {
      return res.status(401).json({
        error: 'Unauthorized: invalid or missing x-admin-key.',
      });
    }
    return next();
  };
}

export function createDailyUsersRouter({ allowlistRepository, adminApiKey = '' }) {
  const router = express.Router();
  router.use(requireAdminKey(adminApiKey));

  router.get('/', async (req, res, next) => {
    try {
      const users = await allowlistRepository.listAllowedEmails();
      return res.json({ count: users.length, users });
    } catch (err) {
      return next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const body = req.body || {};
      const note = typeof body.note === 'string' ? body.note.trim() : '';
      const rawList = Array.isArray(body.emails)
        ? body.emails
        : body.email !== undefined
          ? [body.email]
          : [];

      if (rawList.length === 0) {
        return res.status(400).json({
          error: 'Provide "email" (string) or "emails" (array of strings).',
        });
      }

      const validEmails = [];
      const invalidEmails = [];
      for (const item of rawList) {
        const normalized = normalizeAllowedEmail(item);
        if (normalized) {
          validEmails.push(normalized);
        } else {
          invalidEmails.push(String(item || ''));
        }
      }

      if (invalidEmails.length > 0) {
        return res.status(400).json({
          error: `Invalid email address(es): ${invalidEmails.join(', ')}`,
        });
      }

      const uniqueEmails = Array.from(new Set(validEmails));
      const added = [];
      for (const email of uniqueEmails) {
        const doc = await allowlistRepository.addAllowedEmail(email, note);
        added.push(doc);
      }

      return res.status(201).json({
        message: `Added ${added.length} authorized Daily Vasool Book user(s).`,
        added,
      });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/', async (req, res, next) => {
    try {
      const normalized = normalizeAllowedEmail(req.body?.email || req.query?.email);
      if (!normalized) {
        return res.status(400).json({ error: 'Valid email is required.' });
      }
      const deleted = await allowlistRepository.removeAllowedEmail(normalized);
      if (!deleted) {
        return res.status(404).json({ error: 'Email not found in allowlist.' });
      }
      return res.json({ deleted: true, email: normalized });
    } catch (err) {
      return next(err);
    }
  });

  router.delete('/:email', async (req, res, next) => {
    try {
      const normalized = normalizeAllowedEmail(decodeURIComponent(req.params.email || ''));
      if (!normalized) {
        return res.status(400).json({ error: 'Valid email is required.' });
      }
      const deleted = await allowlistRepository.removeAllowedEmail(normalized);
      if (!deleted) {
        return res.status(404).json({ error: 'Email not found in allowlist.' });
      }
      return res.json({ deleted: true, email: normalized });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
