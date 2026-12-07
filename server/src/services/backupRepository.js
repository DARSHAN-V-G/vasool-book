import { BackupSnapshot } from '../models/BackupSnapshot.js';

function normalizeOwnerInput(ownerOrId) {
  if (typeof ownerOrId === 'string') {
    const trimmed = ownerOrId.trim();
    if (!trimmed) return { email: '', deviceId: '' };
    if (trimmed.includes('@')) {
      return { email: trimmed.toLowerCase(), deviceId: '' };
    }
    return { email: '', deviceId: trimmed };
  }
  const email =
    typeof ownerOrId?.email === 'string' ? ownerOrId.email.trim().toLowerCase() : '';
  const deviceId =
    typeof ownerOrId?.deviceId === 'string' ? ownerOrId.deviceId.trim() : '';
  return { email, deviceId };
}

function buildOwnerQuery(ownerOrId) {
  const { email, deviceId } = normalizeOwnerInput(ownerOrId);
  if (email && deviceId) {
    return { $or: [{ email }, { deviceId }] };
  }
  if (email) {
    return { email };
  }
  if (deviceId) {
    return { deviceId };
  }
  return null;
}

/**
 * MongoDB-backed snapshot repository.
 */
export function createMongoBackupRepository(maxSnapshotsPerAccount = 30) {
  return {
    async createSnapshot(payload) {
      const doc = await BackupSnapshot.create(payload);

      // Prune old snapshots beyond retention limit to keep Atlas free-tier lean.
      const limit = Number(maxSnapshotsPerAccount) || 30;
      const retentionQuery = payload.email
        ? { email: payload.email }
        : payload.deviceId
          ? { deviceId: payload.deviceId }
          : null;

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

    async claimLegacySnapshots({ email, deviceId }) {
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanDeviceId = typeof deviceId === 'string' ? deviceId.trim() : '';
      if (!cleanEmail || !cleanDeviceId) {
        return { matchedCount: 0, modifiedCount: 0 };
      }

      const result = await BackupSnapshot.updateMany(
        {
          deviceId: cleanDeviceId,
          $or: [{ email: { $exists: false } }, { email: '' }, { email: null }],
        },
        { $set: { email: cleanEmail } }
      );

      return {
        matchedCount: result.matchedCount ?? 0,
        modifiedCount: result.modifiedCount ?? 0,
      };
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
        .select('email deviceId appVersion schemaVersion clientTimestamp note stats createdAt')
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
