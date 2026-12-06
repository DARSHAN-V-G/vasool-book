import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createApp } from '../src/app.js';

function createInMemoryRepository() {
  const store = [];
  let seq = 1;

  return {
    async createSnapshot(payload) {
      const doc = {
        _id: `snap_${seq++}`,
        ...payload,
        createdAt: new Date().toISOString(),
      };
      store.unshift(doc);
      return doc;
    },
    async getLatestSnapshot(deviceId) {
      return store.find((s) => s.deviceId === deviceId) || null;
    },
    async listSnapshots(deviceId, limit = 20) {
      return store.filter((s) => s.deviceId === deviceId).slice(0, limit);
    },
    async getSnapshotById(id) {
      return store.find((s) => s._id === id) || null;
    },
    async deleteSnapshotById(id) {
      const idx = store.findIndex((s) => s._id === id);
      if (idx === -1) return null;
      const [removed] = store.splice(idx, 1);
      return removed;
    },
  };
}

/**
 * Invoke an Express app in-process without opening a TCP socket.
 */
async function invokeApp(app, { method = 'GET', url = '/', headers = {}, body = null }) {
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
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      const bodyStart = raw.indexOf('\r\n\r\n');
      const bodyText = bodyStart >= 0 ? raw.slice(bodyStart + 4) : raw;
      try {
        resolve({
          status: res.statusCode,
          json: bodyText ? JSON.parse(bodyText) : null,
        });
      } catch {
        resolve({ status: res.statusCode, json: null, raw: bodyText });
      }
    };

    app.handle(req, res, reject);

    if (payload) {
      req.push(payload);
    }
    req.push(null);
  });
}

test('health endpoint returns ok', async () => {
  const repository = createInMemoryRepository();
  const app = createApp({
    repository,
    syncSecret: '',
    getDbStatus: () => 'in-memory-test',
  });

  const res = await invokeApp(app, { method: 'GET', url: '/api/health' });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.database, 'in-memory-test');
});

test('backup upload, Tamil UTF-8 preservation, stats, history, and restore round-trip', async () => {
  const repository = createInMemoryRepository();
  const app = createApp({
    repository,
    syncSecret: 'my-secret-key',
    getDbStatus: () => 'in-memory-test',
  });

  // Missing sync key should be rejected
  const unauth = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/latest?deviceId=dev1',
  });
  assert.equal(unauth.status, 401);

  const payload = {
    deviceId: 'financier-phone-1',
    appVersion: '1.0.0',
    clientTimestamp: '2026-12-01T14:00:00.000Z',
    note: 'ஞாயிறு வசூல் backup',
    data: {
      settings: { language: 'ta', mainCollectionDay: 0, currencySymbol: '₹' },
      borrowers: [{ id: 'b1', name: 'ரவி குமார்', area: 'அண்ணா நகர்', collectionDay: 0 }],
      loans: [
        {
          id: 'l1',
          borrowerId: 'b1',
          requestedAmount: 10000,
          disbursedAmount: 9500,
          totalPayable: 12500,
          totalPaid: 2500,
          status: 'ACTIVE',
        },
        {
          id: 'l0',
          borrowerId: 'b1',
          requestedAmount: 8000,
          disbursedAmount: 7600,
          totalPayable: 10000,
          totalPaid: 10000,
          status: 'SETTLED',
        },
        {
          id: 'l2',
          borrowerId: 'b1',
          loanType: 'MONTHLY_INTEREST',
          requestedAmount: 100000,
          disbursedAmount: 100000,
          principalRemaining: 60000,
          status: 'ACTIVE',
        },
      ],
      transactions: [{ id: 't1', loanId: 'l1', type: 'PAYMENT', amount: 1250 }],
    },
  };

  const postRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/backup',
    headers: { 'x-sync-key': 'my-secret-key' },
    body: payload,
  });

  assert.equal(postRes.status, 201);
  assert.equal(postRes.json.snapshot.stats.borrowerCount, 1);
  assert.equal(postRes.json.snapshot.stats.activeLoanCount, 2);
  assert.equal(postRes.json.snapshot.stats.totalOutstanding, 70000);

  const latestRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/latest?deviceId=financier-phone-1',
    headers: { 'x-sync-key': 'my-secret-key' },
  });
  assert.equal(latestRes.status, 200);
  assert.equal(latestRes.json.snapshot.data.borrowers[0].name, 'ரவி குமார்');
  assert.equal(latestRes.json.snapshot.data.loans.length, 3);

  const histRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/history?deviceId=financier-phone-1',
    headers: { 'x-sync-key': 'my-secret-key' },
  });
  assert.equal(histRes.status, 200);
  assert.equal(histRes.json.history.length, 1);
});
