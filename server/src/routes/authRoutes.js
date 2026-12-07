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
}) {
  const router = express.Router();

  router.post('/google', async (req, res, next) => {
    try {
      const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
      if (!idToken) {
        return res.status(400).json({ error: 'idToken is required.' });
      }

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

  router.get('/me', requireAuthSession(tokenSecret), (req, res) => {
    return res.json({
      ok: true,
      user: {
        email: req.auth.email,
        name: req.auth.name || '',
      },
    });
  });

  return router;
}
