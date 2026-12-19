import express from 'express';
import {
  requireAuthSession,
  signSessionToken,
  verifyGoogleIdToken,
} from '../middleware/auth.js';

export function createAuthRouter({
  googleClientId = '',
  tokenSecret = '',
  verifyGoogleToken = null,
  allowlistRepository = null,
}) {
  const router = express.Router();

  const checkDailyAccess = async (email) => {
    if (!allowlistRepository) {
      return false;
    }
    return allowlistRepository.isEmailAllowed(email);
  };

  router.post('/google', async (req, res, next) => {
    try {
      const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
      if (!idToken) {
        return res.status(400).json({ error: 'idToken is required.' });
      }
      const appType =
        typeof req.body?.appType === 'string' &&
        req.body.appType.trim().toLowerCase() === 'daily'
          ? 'daily'
          : 'weekly';

      let verifiedUser;
      try {
        verifiedUser = verifyGoogleToken
          ? await verifyGoogleToken(idToken, googleClientId)
          : await verifyGoogleIdToken(idToken, googleClientId);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Invalid Google token.';
        const status = message.includes('GOOGLE_CLIENT_ID') ? 500 : 401;
        return res.status(status).json({ error: message });
      }

      if (!verifiedUser || !verifiedUser.email) {
        return res.status(401).json({ error: 'Google account email missing.' });
      }

      const normalizedUser = {
        ...verifiedUser,
        email: String(verifiedUser.email).trim().toLowerCase(),
      };

      if (appType === 'daily') {
        const allowed = await checkDailyAccess(normalizedUser.email);
        if (!allowed) {
          return res.status(403).json({
            code: 'EMAIL_NOT_ALLOWED',
            error:
              'Access denied: this Google email is not authorized for Daily Vasool Book.',
          });
        }
      }

      const token = signSessionToken(normalizedUser, tokenSecret);
      return res.json({
        token,
        user: {
          email: normalizedUser.email,
          name: normalizedUser.name || '',
          picture: normalizedUser.picture || '',
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  router.get('/me', requireAuthSession(tokenSecret), async (req, res, next) => {
    try {
      const appType =
        typeof req.query?.appType === 'string' &&
        req.query.appType.trim().toLowerCase() === 'daily'
          ? 'daily'
          : 'weekly';

      if (appType === 'daily') {
        const allowed = await checkDailyAccess(req.auth.email);
        if (!allowed) {
          return res.status(403).json({
            code: 'EMAIL_NOT_ALLOWED',
            error:
              'Access revoked: this Google email is no longer authorized for Daily Vasool Book.',
          });
        }
      }

      return res.json({
        ok: true,
        user: {
          email: req.auth.email,
          name: req.auth.name || '',
          picture: req.auth.picture || '',
        },
      });
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
