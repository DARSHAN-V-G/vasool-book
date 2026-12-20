import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createApp } from '../src/app.js';

function createInMemoryAllowlist(emails = []) {
  const set = new Set(emails.map((e) => e.trim().toLowerCase()));
  return {
    async isEmailAllowed(email) {
      return set.has(String(email || '').trim().toLowerCase());
    },
    async listAllowedEmails() {
      return Array.from(set).map((email) => ({ email }));
    },
    async addAllowedEmail(email) {
      set.add(String(email || '').trim().toLowerCase());
      return { email };
    },
    async removeAllowedEmail(email) {
      const normalized = String(email || '').trim().toLowerCase();
      const existed = set.delete(normalized);
      return existed ? { email: normalized } : null;
    },
  };
}

function createInMemoryBackupRepo() {
  return {
    async createSnapshot(p) {
      return { _id: 's1', ...p };
    },
    async getLatestSnapshot() {
      return null;
    },
    async listSnapshots() {
      return [];
    },
    async getSnapshotById() {
      return null;
    },
  };
}

function createInMemorySyncRepo() {
  const states = new Map();
  const records = new Map();
  const receipts = new Set();

  const keyFor = (email, appType) => `${email}::${appType}`;
  const getState = (email, appType) => {
    const k = keyFor(email, appType);
    if (!states.has(k)) {
      states.set(k, { lastSeq: 0, syncEpoch: 1 });
    }
    return states.get(k);
  };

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
      const e = email.trim().toLowerCase();
      const a = appType === 'daily' ? 'daily' : 'weekly';
      const st = getState(e, a);
      const mapKey = keyFor(e, a);
      if (!records.has(mapKey)) records.set(mapKey, new Map());
      const bucket = records.get(mapKey);

      if (Number(clientEpoch) !== st.syncEpoch) {
        const all = Array.from(bucket.values()).sort((x, y) => x.serverSeq - y.serverSeq);
        return {
          resetRequired: true,
          syncEpoch: st.syncEpoch,
          latestSeq: st.lastSeq,
          hasMore: false,
          ackedMutationIds: [],
          changes: all,
        };
      }

      const ackedMutationIds = [];
      for (const m of mutations) {
        const rk = `${mapKey}::${m.mutationId}`;
        if (receipts.has(rk)) {
          ackedMutationIds.push(m.mutationId);
          continue;
        }
        st.lastSeq += 1;
        const seq = st.lastSeq;
        bucket.set(`${m.entityType}::${m.entityId}`, {
          entityType: m.entityType,
          entityId: m.entityId,
          action: m.action,
          payload: m.payload || {},
          serverSeq: seq,
          syncEpoch: st.syncEpoch,
          sourceDeviceId: deviceId,
          sourceDeviceName: deviceName,
          clientUpdatedAt: m.createdAt || '',
        });
        receipts.add(rk);
        ackedMutationIds.push(m.mutationId);
      }

      const changes = Array.from(bucket.values())
        .filter((r) => r.serverSeq > sinceSeq)
        .sort((x, y) => x.serverSeq - y.serverSeq);
      const latestSeq = changes.length > 0 ? changes[changes.length - 1].serverSeq : sinceSeq;

      return {
        resetRequired: false,
        syncEpoch: st.syncEpoch,
        latestSeq,
        hasMore: false,
        ackedMutationIds,
        changes,
      };
    },

    async resetEpochFromSnapshot({ email, appType = 'daily', deviceId = '', deviceName = '', data = {} }) {
      const e = email.trim().toLowerCase();
      const a = appType === 'daily' ? 'daily' : 'weekly';
      const st = getState(e, a);
      st.syncEpoch += 1;
      st.lastSeq = 0;
      const mapKey = keyFor(e, a);
      const bucket = new Map();
      records.set(mapKey, bucket);

      const addRows = (entityType, rows) => {
        for (const r of rows || []) {
          if (!r?.id) continue;
          st.lastSeq += 1;
          bucket.set(`${entityType}::${r.id}`, {
            entityType,
            entityId: r.id,
            action: 'UPSERT',
            payload: r,
            serverSeq: st.lastSeq,
            syncEpoch: st.syncEpoch,
            sourceDeviceId: deviceId,
            sourceDeviceName: deviceName,
            clientUpdatedAt: r.updatedAt || r.createdAt || '',
          });
        }
      };
      addRows('CATEGORY', data.categories);
      addRows('BORROWER', data.borrowers);
      addRows('LOAN', data.loans);
      addRows('TRANSACTION', data.transactions);

      return { syncEpoch: st.syncEpoch, latestSeq: st.lastSeq };
    },
  };
}

async function invokeApp(app, { method = 'POST', url = '/', headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const socket = new PassThrough();
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = Object.fromEntries(
      Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
    );

    const payload = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    if (payload) {
      req.headers['content-type'] = 'application/json';
      req.headers['content-length'] = String(payload.length);
    }

    const res = new http.ServerResponse(req);
    const chunks = [];
    res.assignSocket(socket);
    res.write = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const raw = Buffer.concat(chunks).toString('utf8');
      const bodyStart = raw.indexOf('\r\n\r\n');
      const bodyText = bodyStart >= 0 ? raw.slice(bodyStart + 4) : raw;
      resolve({
        status: res.statusCode,
        json: bodyText ? JSON.parse(bodyText) : null,
      });
    };

    app.handle(req, res, reject);
    if (payload) req.push(payload);
    req.push(null);
  });
}

async function signIn(app, email = 'owner@gmail.com') {
  const res = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/google',
    body: { idToken: `tok_${email}`, appType: 'daily' },
  });
  return res.json.token;
}

test('two-device delta sync preserves concurrent mutations, retries idempotently, and propagates tombstones & epoch resets', async () => {
  const allowlist = createInMemoryAllowlist(['owner@gmail.com']);
  const syncRepo = createInMemorySyncRepo();
  const app = createApp({
    repository: createInMemoryBackupRepo(),
    syncRepository: syncRepo,
    allowlistRepository: allowlist,
    googleClientId: 'cid',
    tokenSecret: 'secret',
    verifyGoogleToken: async (tok) => ({
      email: tok.replace('tok_', ''),
      name: 'Owner',
    }),
  });

  const token = await signIn(app, 'owner@gmail.com');
  const authHeader = { Authorization: `Bearer ${token}` };

  // Phone 2 pushes borrower + loan + payment
  const p2Push = await invokeApp(app, {
    url: '/api/sync',
    headers: authHeader,
    body: {
      appType: 'daily',
      deviceId: 'dev_2',
      deviceName: 'Redmi Note 13',
      syncEpoch: 1,
      sinceSeq: 0,
      mutations: [
        {
          mutationId: 'm1',
          entityType: 'BORROWER',
          entityId: 'b1',
          action: 'UPSERT',
          payload: { id: 'b1', name: 'Ravi' },
        },
        {
          mutationId: 'm2',
          entityType: 'TRANSACTION',
          entityId: 'tx_p2',
          action: 'UPSERT',
          payload: { id: 'tx_p2', loanId: 'l1', amount: 100 },
        },
      ],
    },
  });
  assert.equal(p2Push.status, 200);
  assert.deepEqual(p2Push.json.ackedMutationIds, ['m1', 'm2']);
  assert.equal(p2Push.json.latestSeq, 2);

  // Phone 2 retries m2 after simulated network drop -> idempotent!
  const p2Retry = await invokeApp(app, {
    url: '/api/sync',
    headers: authHeader,
    body: {
      appType: 'daily',
      deviceId: 'dev_2',
      deviceName: 'Redmi Note 13',
      syncEpoch: 1,
      sinceSeq: 2,
      mutations: [
        {
          mutationId: 'm2',
          entityType: 'TRANSACTION',
          entityId: 'tx_p2',
          action: 'UPSERT',
          payload: { id: 'tx_p2', loanId: 'l1', amount: 100 },
        },
      ],
    },
  });
  assert.equal(p2Retry.status, 200);
  assert.deepEqual(p2Retry.json.ackedMutationIds, ['m2']);
  assert.equal(p2Retry.json.latestSeq, 2);

  // Phone 1 pulls from seq 0 and pushes its own payment tx_p1
  const p1Sync = await invokeApp(app, {
    url: '/api/sync',
    headers: authHeader,
    body: {
      appType: 'daily',
      deviceId: 'dev_1',
      deviceName: 'Samsung S23',
      syncEpoch: 1,
      sinceSeq: 0,
      mutations: [
        {
          mutationId: 'm3',
          entityType: 'TRANSACTION',
          entityId: 'tx_p1',
          action: 'UPSERT',
          payload: { id: 'tx_p1', loanId: 'l1', amount: 150 },
        },
      ],
    },
  });
  assert.equal(p1Sync.status, 200);
  assert.equal(p1Sync.json.latestSeq, 3);
  const fromPhone2 = p1Sync.json.changes.filter((c) => c.sourceDeviceId === 'dev_2');
  assert.equal(fromPhone2.length, 2);
  assert.equal(fromPhone2[0].sourceDeviceName, 'Redmi Note 13');

  // Phone 2 deletes tx_p1
  await invokeApp(app, {
    url: '/api/sync',
    headers: authHeader,
    body: {
      appType: 'daily',
      deviceId: 'dev_2',
      deviceName: 'Redmi Note 13',
      syncEpoch: 1,
      sinceSeq: 2,
      mutations: [
        {
          mutationId: 'm4',
          entityType: 'TRANSACTION',
          entityId: 'tx_p1',
          action: 'DELETE',
          payload: {},
        },
      ],
    },
  });

  // Phone 1 pulls seq > 3 and sees DELETE tombstone
  const p1PullDel = await invokeApp(app, {
    url: '/api/sync',
    headers: authHeader,
    body: {
      appType: 'daily',
      deviceId: 'dev_1',
      deviceName: 'Samsung S23',
      syncEpoch: 1,
      sinceSeq: 3,
      mutations: [],
    },
  });
  assert.equal(p1PullDel.json.changes.length, 1);
  assert.equal(p1PullDel.json.changes[0].action, 'DELETE');
  assert.equal(p1PullDel.json.changes[0].entityId, 'tx_p1');

  // Phone 1 restores an older snapshot -> reset-epoch -> epoch becomes 2
  const resetRes = await invokeApp(app, {
    url: '/api/sync/reset-epoch',
    headers: authHeader,
    body: {
      appType: 'daily',
      deviceId: 'dev_1',
      deviceName: 'Samsung S23',
      data: {
        categories: [],
        borrowers: [{ id: 'b_restored', name: 'Murugan' }],
        loans: [],
        transactions: [],
      },
    },
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.json.syncEpoch, 2);

  // Phone 2 with stale epoch 1 receives resetRequired: true with restored state
  const p2Stale = await invokeApp(app, {
    url: '/api/sync',
    headers: authHeader,
    body: {
      appType: 'daily',
      deviceId: 'dev_2',
      deviceName: 'Redmi Note 13',
      syncEpoch: 1,
      sinceSeq: 4,
      mutations: [],
    },
  });
  assert.equal(p2Stale.status, 200);
  assert.equal(p2Stale.json.resetRequired, true);
  assert.equal(p2Stale.json.syncEpoch, 2);
  assert.equal(p2Stale.json.changes[0].entityId, 'b_restored');
});
