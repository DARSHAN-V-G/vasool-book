import 'dotenv/config';
import crypto from 'node:crypto';
import os from 'node:os';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { createMongoAllowlistRepository } from './services/allowlistRepository.js';
import { createMongoBackupRepository } from './services/backupRepository.js';
import { createMongoSyncRepository } from './services/syncRepository.js';

const PORT = Number(process.env.PORT || 4000);
const MONGODB_URI = process.env.MONGODB_URI;
const GOOGLE_CLIENT_ID = (process.env.GOOGLE_CLIENT_ID || '').trim();
const RAW_TOKEN_SECRET = (process.env.AUTH_TOKEN_SECRET || '').trim();
const ADMIN_API_KEY = (
  process.env.ADMIN_API_KEY ||
  process.env.MASTER_PASSWORD ||
  ''
).trim();
const DAILY_ALLOWED_EMAILS = (process.env.DAILY_ALLOWED_EMAILS || '').trim();
const MAX_SNAPSHOTS_PER_DEVICE = Number(process.env.MAX_SNAPSHOTS_PER_DEVICE || 30);

const AUTH_TOKEN_SECRET =
  RAW_TOKEN_SECRET ||
  (MONGODB_URI
    ? crypto.createHash('sha256').update(`${MONGODB_URI}:vasool-book-session`).digest('hex')
    : '');

async function start() {
  await connectDatabase(MONGODB_URI);
  console.log('Connected to MongoDB');

  if (!GOOGLE_CLIENT_ID) {
    console.warn('Warning: GOOGLE_CLIENT_ID is not set; Google Sign-In will fail until configured.');
  }
  if (!RAW_TOKEN_SECRET) {
    console.warn('Warning: AUTH_TOKEN_SECRET is not set; using derived fallback key. Set AUTH_TOKEN_SECRET in production.');
  }

  if (!ADMIN_API_KEY) {
    console.warn('Warning: ADMIN_API_KEY / MASTER_PASSWORD is not set; /api/daily-users and /admin login will return 503 until configured.');
  }

  const repository = createMongoBackupRepository(MAX_SNAPSHOTS_PER_DEVICE);
  const syncRepository = createMongoSyncRepository();
  const allowlistRepository = createMongoAllowlistRepository(DAILY_ALLOWED_EMAILS);
  const app = createApp({
    repository,
    syncRepository,
    allowlistRepository,
    googleClientId: GOOGLE_CLIENT_ID,
    tokenSecret: AUTH_TOKEN_SECRET,
    adminApiKey: ADMIN_API_KEY,
    getDbStatus: () => (mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'),
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Financier backup server listening on http://localhost:${PORT}`);
    const nets = os.networkInterfaces();
    for (const entries of Object.values(nets)) {
      for (const net of entries || []) {
        if (net.family === 'IPv4' && !net.internal) {
          console.log(`  Phone Wi-Fi URL: http://${net.address}:${PORT}`);
        }
      }
    }
  });
}

start().catch((err) => {
  console.error('Failed to start Financier backup server:', err.message);
  process.exit(1);
});
