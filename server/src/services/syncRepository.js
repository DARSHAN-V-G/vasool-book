import { SyncRecord } from '../models/SyncRecord.js';
import { SyncMutationReceipt, SyncState } from '../models/SyncState.js';

const SYNC_PULL_LIMIT = 500;

async function ensureSyncState(email, appType) {
  return SyncState.findOneAndUpdate(
    { email, appType },
    { $setOnInsert: { email, appType, lastSeq: 0, syncEpoch: 1 } },
    { upsert: true, new: true }
  );
}

function formatChangeDoc(doc) {
  return {
    entityType: doc.entityType,
    entityId: doc.recordId,
    action: doc.action,
    payload: doc.payload || {},
    serverSeq: doc.serverSeq,
    syncEpoch: doc.syncEpoch,
    sourceDeviceId: doc.sourceDeviceId || '',
    sourceDeviceName: doc.sourceDeviceName || '',
    clientUpdatedAt: doc.clientUpdatedAt || '',
  };
}

export function createMongoSyncRepository() {
  return {
    async pushAndPull({
      email,
      appType = 'daily',
      deviceId = '',
      deviceName = '',
      clientEpoch = 1,
      sinceSeq = 0,
      mutations = [],
    }) {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      const normalizedApp = appType === 'daily' ? 'daily' : 'weekly';
      const state = await ensureSyncState(normalizedEmail, normalizedApp);

      if (Number(clientEpoch) !== Number(state.syncEpoch)) {
        const epochDocs = await SyncRecord.find({
          email: normalizedEmail,
          appType: normalizedApp,
          syncEpoch: state.syncEpoch,
        })
          .sort({ serverSeq: 1 })
          .lean();

        return {
          resetRequired: true,
          syncEpoch: state.syncEpoch,
          latestSeq: state.lastSeq,
          hasMore: false,
          ackedMutationIds: [],
          changes: epochDocs.map(formatChangeDoc),
        };
      }

      const ackedMutationIds = [];
      let currentEpoch = state.syncEpoch;

      for (const mut of mutations) {
        const mutationId = String(mut?.mutationId || '').trim();
        const entityType = String(mut?.entityType || '').trim();
        const entityId = String(mut?.entityId || '').trim();
        const action = mut?.action === 'DELETE' ? 'DELETE' : 'UPSERT';
        if (!mutationId || !entityType || !entityId) {
          continue;
        }

        const existingReceipt = await SyncMutationReceipt.findOne({
          email: normalizedEmail,
          appType: normalizedApp,
          mutationId,
        }).lean();

        if (existingReceipt) {
          ackedMutationIds.push(mutationId);
          continue;
        }

        const updatedState = await SyncState.findOneAndUpdate(
          { email: normalizedEmail, appType: normalizedApp },
          { $inc: { lastSeq: 1 } },
          { new: true }
        );
        const nextSeq = updatedState.lastSeq;
        currentEpoch = updatedState.syncEpoch;

        await SyncRecord.findOneAndUpdate(
          {
            email: normalizedEmail,
            appType: normalizedApp,
            entityType,
            recordId: entityId,
          },
          {
            $set: {
              action,
              payload: mut.payload || {},
              serverSeq: nextSeq,
              syncEpoch: currentEpoch,
              sourceDeviceId: String(deviceId || ''),
              sourceDeviceName: String(deviceName || ''),
              clientUpdatedAt: String(mut.createdAt || ''),
            },
          },
          { upsert: true, new: true }
        );

        try {
          await SyncMutationReceipt.create({
            email: normalizedEmail,
            appType: normalizedApp,
            mutationId,
            serverSeq: nextSeq,
            syncEpoch: currentEpoch,
          });
        } catch (err) {
          if (err?.code !== 11000) throw err;
        }

        ackedMutationIds.push(mutationId);
      }

      const pullDocs = await SyncRecord.find({
        email: normalizedEmail,
        appType: normalizedApp,
        syncEpoch: currentEpoch,
        serverSeq: { $gt: Math.max(0, Number(sinceSeq) || 0) },
      })
        .sort({ serverSeq: 1 })
        .limit(SYNC_PULL_LIMIT + 1)
        .lean();

      const hasMore = pullDocs.length > SYNC_PULL_LIMIT;
      const pageDocs = hasMore ? pullDocs.slice(0, SYNC_PULL_LIMIT) : pullDocs;
      const latestSeq =
        pageDocs.length > 0
          ? pageDocs[pageDocs.length - 1].serverSeq
          : Math.max(0, Number(sinceSeq) || 0);

      return {
        resetRequired: false,
        syncEpoch: currentEpoch,
        latestSeq,
        hasMore,
        ackedMutationIds,
        changes: pageDocs.map(formatChangeDoc),
      };
    },

    async resetEpochFromSnapshot({
      email,
      appType = 'daily',
      deviceId = '',
      deviceName = '',
      data = {},
    }) {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      const normalizedApp = appType === 'daily' ? 'daily' : 'weekly';

      const state = await SyncState.findOneAndUpdate(
        { email: normalizedEmail, appType: normalizedApp },
        {
          $inc: { syncEpoch: 1 },
          $set: { lastSeq: 0 },
        },
        { upsert: true, new: true }
      );

      await SyncRecord.deleteMany({
        email: normalizedEmail,
        appType: normalizedApp,
      });
      await SyncMutationReceipt.deleteMany({
        email: normalizedEmail,
        appType: normalizedApp,
      });

      const entries = [];
      let seq = 0;

      const pushRows = (entityType, rows) => {
        if (!Array.isArray(rows)) return;
        for (const row of rows) {
          if (!row?.id) continue;
          seq += 1;
          entries.push({
            email: normalizedEmail,
            appType: normalizedApp,
            entityType,
            recordId: String(row.id),
            action: 'UPSERT',
            payload: row,
            serverSeq: seq,
            syncEpoch: state.syncEpoch,
            sourceDeviceId: String(deviceId || ''),
            sourceDeviceName: String(deviceName || ''),
            clientUpdatedAt: String(row.updatedAt || row.createdAt || ''),
          });
        }
      };

      pushRows('CATEGORY', data.categories);
      pushRows('BORROWER', data.borrowers);
      pushRows('LOAN', data.loans);
      pushRows('TRANSACTION', data.transactions);

      if (entries.length > 0) {
        await SyncRecord.insertMany(entries, { ordered: true });
      }

      await SyncState.updateOne(
        { email: normalizedEmail, appType: normalizedApp },
        { $set: { lastSeq: seq } }
      );

      return {
        syncEpoch: state.syncEpoch,
        latestSeq: seq,
      };
    },
  };
}
