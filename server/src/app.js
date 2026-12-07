import cors from 'cors';
import express from 'express';
import { requireAuthSession } from './middleware/auth.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createBackupRouter } from './routes/backupRoutes.js';

export function createApp({
  repository,
  googleClientId = process.env.GOOGLE_CLIENT_ID || '',
  tokenSecret = process.env.AUTH_TOKEN_SECRET || '',
  verifyGoogleToken = null,
  getDbStatus = () => 'connected',
}) {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      service: 'financier-backup-server',
      database: getDbStatus(),
      googleAuthConfigured: Boolean(String(googleClientId || '').trim()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    '/api/auth',
    createAuthRouter({ googleClientId, tokenSecret, verifyGoogleToken })
  );

  app.use(
    '/api/backup',
    requireAuthSession(tokenSecret),
    createBackupRouter(repository)
  );

  app.use((err, req, res, _next) => {
    console.error('[Server Error]', err);
    res.status(500).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}
