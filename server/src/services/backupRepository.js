import { BackupSnapshot } from '../models/BackupSnapshot.js';

/**
 * MongoDB-backed snapshot repository.
 */
export function createMongoBackupRepository(maxSnapshotsPerDevice = 30) {
  return {
    async createSnapshot(payload) {
      const doc = await BackupSnapshot.create(payload);

      // Prune old snapshots beyond retention limit to keep Atlas free-tier lean.
      const limit = Number(maxSnapshotsPerDevice) || 30;
      if (limit > 0) {
        const extraDocs = await BackupSnapshot.find({ deviceId: payload.deviceId })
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

    async getLatestSnapshot(deviceId) {
      return BackupSnapshot.findOne({ deviceId }).sort({ createdAt: -1 }).lean();
    },

    async listSnapshots(deviceId, limit = 20) {
      return BackupSnapshot.find({ deviceId })
        .sort({ createdAt: -1 })
        .limit(limit)
        .select('deviceId appVersion schemaVersion clientTimestamp note stats createdAt')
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
