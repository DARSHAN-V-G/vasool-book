import 'dotenv/config';
import os from 'node:os';
import mongoose from 'mongoose';
import { createApp } from './app.js';
import { connectDatabase } from './config/db.js';
import { createMongoBackupRepository } from './services/backupRepository.js';

const PORT = Number(process.env.PORT || 4000);
const MONGODB_URI = process.env.MONGODB_URI;
const SYNC_SECRET = process.env.SYNC_SECRET || '';
const MAX_SNAPSHOTS_PER_DEVICE = Number(process.env.MAX_SNAPSHOTS_PER_DEVICE || 30);

async function start() {
  await connectDatabase(MONGODB_URI);
  console.log('Connected to MongoDB');

  const repository = createMongoBackupRepository(MAX_SNAPSHOTS_PER_DEVICE);
  const app = createApp({
    repository,
    syncSecret: SYNC_SECRET,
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
