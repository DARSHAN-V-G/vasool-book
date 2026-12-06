import cors from 'cors';
import express from 'express';
import { requireSyncSecret } from './middleware/auth.js';
import { createBackupRouter } from './routes/backupRoutes.js';

export function createApp({ repository, syncSecret = '', getDbStatus = () => 'connected' }) {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      service: 'financier-backup-server',
      database: getDbStatus(),
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/backup', requireSyncSecret(syncSecret), createBackupRouter(repository));

  app.use((err, req, res, _next) => {
    console.error('[Server Error]', err);
    res.status(500).json({
      error: err.message || 'Internal server error',
    });
  });

  return app;
}
