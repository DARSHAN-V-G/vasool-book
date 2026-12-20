import cors from 'cors';
import express from 'express';
import { requireAuthSession } from './middleware/auth.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createBackupRouter } from './routes/backupRoutes.js';
import { createDailyUsersRouter } from './routes/dailyUsersRoutes.js';
import { createSyncRouter } from './routes/syncRoutes.js';
import { renderDailyAdminHtml } from './views/dailyAdminPage.js';

export function createApp({
  repository,
  syncRepository = null,
  allowlistRepository = null,
  googleClientId = process.env.GOOGLE_CLIENT_ID || '',
  tokenSecret = process.env.AUTH_TOKEN_SECRET || '',
  adminApiKey = process.env.ADMIN_API_KEY || '',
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
    createAuthRouter({
      googleClientId,
      tokenSecret,
      verifyGoogleToken,
      allowlistRepository,
    })
  );

  app.use(
    '/api/backup',
    requireAuthSession(tokenSecret),
    createBackupRouter(repository, allowlistRepository)
  );

  if (syncRepository) {
    app.use(
      '/api/sync',
      requireAuthSession(tokenSecret),
      createSyncRouter(syncRepository, allowlistRepository)
    );
  }

  if (allowlistRepository) {
    app.use(
      '/api/daily-users',
      createDailyUsersRouter({ allowlistRepository, adminApiKey })
    );
  }

  app.get(['/admin', '/daily-admin'], (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(renderDailyAdminHtml());
  });

  app.use((err, req, res, _next) => {
    console.error('[Server Error]', err);
    res.status(500).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}
