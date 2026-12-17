import { BackupSnapshot } from '../models/BackupSnapshot.js';

function normalizeEmailOwner(ownerOrId) {
  if (typeof ownerOrId === 'string') {
    const trimmed = ownerOrId.trim().toLowerCase();
    return trimmed.includes('@') ? trimmed : '';
  }
  return typeof ownerOrId?.email === 'string'
    ? ownerOrId.email.trim().toLowerCase()
    : '';
}

function normalizeAppType(value) {
  return typeof value === 'string' && value.trim().toLowerCase() === 'daily'
    ? 'daily'
    : 'weekly';
}

function buildOwnerQuery(ownerOrId) {
  const email = normalizeEmailOwner(ownerOrId);
  if (!email) return null;
  const appType =
    typeof ownerOrId === 'object' && ownerOrId !== null
      ? normalizeAppType(ownerOrId.appType)
      : 'weekly';

  if (appType === 'daily') {
    return { email, appType: 'daily' };
  }
  return {
    email,
    $or: [
      { appType: 'weekly' },
      { appType: { $exists: false } },
      { appType: null },
      { appType: '' },
    ],
  };
}

/**
 * MongoDB-backed snapshot repository.
 */
export function createMongoBackupRepository(maxSnapshotsPerAccount = 30) {
  return {
    async createSnapshot(payload) {
      const doc = await BackupSnapshot.create(payload);

      // Prune old snapshots beyond retention limit to keep Atlas free-tier lean,
      // scoped strictly per email + appType so weekly and daily backups never prune each other.
      const limit = Number(maxSnapshotsPerAccount) || 30;
      const retentionQuery = buildOwnerQuery({
        email: payload.email,
        appType: payload.appType,
      });

      if (limit > 0 && retentionQuery) {
        const extraDocs = await BackupSnapshot.find(retentionQuery)
          .sort({ createdAt: -1 })
          .skip(limit)
          .select('_id')
          .lean();

        if (extraDocs.length > 0) {
          await BackupSnapshot.deleteMany({
            _id: { $in: extraDocs.map((d) => d._id) },
          });
        }
      }

      return doc.toObject();
    },

    async getLatestSnapshot(ownerOrId) {
      const query = buildOwnerQuery(ownerOrId);
      if (!query) return null;
      return BackupSnapshot.findOne(query).sort({ createdAt: -1 }).lean();
    },

    async listSnapshots(ownerOrId, limit = 20) {
      const query = buildOwnerQuery(ownerOrId);
      if (!query) return [];
      return BackupSnapshot.find(query)
        .sort({ createdAt: -1 })
        .limit(limit)
        .select('email userName appType appVersion schemaVersion clientTimestamp note stats createdAt')
        .lean();
    },

    async getSnapshotById(id) {
      return BackupSnapshot.findById(id).lean();
    },

    async deleteSnapshotById(id) {
      return BackupSnapshot.findByIdAndDelete(id).lean();
    },
  };
}
