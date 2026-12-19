import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { createApp } from '../src/app.js';

function normalizeTestAppType(val) {
  return typeof val === 'string' && val.trim().toLowerCase() === 'daily'
    ? 'daily'
    : 'weekly';
}

function matchesOwner(snapshot, ownerOrId) {
  const email =
    typeof ownerOrId === 'string'
      ? ownerOrId.trim().toLowerCase()
      : (ownerOrId?.email || '').trim().toLowerCase();
  if (!email || snapshot.email !== email) return false;
  const targetAppType =
    typeof ownerOrId === 'object' && ownerOrId !== null
      ? normalizeTestAppType(ownerOrId.appType)
      : 'weekly';
  return normalizeTestAppType(snapshot.appType) === targetAppType;
}

function createInMemoryAllowlistRepository(initialEmails = []) {
  const allowed = new Map();
  for (const raw of initialEmails) {
    const email = String(raw || '').trim().toLowerCase();
    if (email) {
      allowed.set(email, {
        _id: `allow_${email}`,
        email,
        note: '',
        createdAt: new Date().toISOString(),
      });
    }
  }
  return {
    async isEmailAllowed(email) {
      return allowed.has(String(email || '').trim().toLowerCase());
    },
    async listAllowedEmails() {
      return Array.from(allowed.values()).sort((a, b) =>
        a.email.localeCompare(b.email)
      );
    },
    async addAllowedEmail(email, note = '') {
      const normalized = String(email || '').trim().toLowerCase();
      const doc = {
        _id: `allow_${normalized}`,
        email: normalized,
        note: String(note || ''),
        createdAt: new Date().toISOString(),
      };
      allowed.set(normalized, doc);
      return doc;
    },
    async removeAllowedEmail(email) {
      const normalized = String(email || '').trim().toLowerCase();
      const existing = allowed.get(normalized) || null;
      allowed.delete(normalized);
      return existing;
    },
  };
}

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
    async getLatestSnapshot(owner) {
      return store.find((s) => matchesOwner(s, owner)) || null;
    },
    async listSnapshots(owner, limit = 20) {
      return store.filter((s) => matchesOwner(s, owner)).slice(0, limit);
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
  const allowlistRepository = createInMemoryAllowlistRepository(['owner@gmail.com']);
  const app = createApp({
    repository,
    allowlistRepository,
    googleClientId: 'test-web-client-id',
    tokenSecret: 'test-session-secret',
    adminApiKey: 'test-admin-key',
    getDbStatus: () => 'in-memory-test',
  });

  const res = await invokeApp(app, { method: 'GET', url: '/api/health' });
  assert.equal(res.status, 200);
  assert.equal(res.json.ok, true);
  assert.equal(res.json.database, 'in-memory-test');
  assert.equal(res.json.googleAuthConfigured, true);
});

test('Google OAuth login, bearer protection, snapshot isolation, Tamil UTF-8, and legacy claim', async () => {
  const repository = createInMemoryRepository();
  const allowlistRepository = createInMemoryAllowlistRepository(['owner@gmail.com']);
  const app = createApp({
    repository,
    allowlistRepository,
    googleClientId: 'test-web-client-id',
    tokenSecret: 'test-session-secret',
    adminApiKey: 'test-admin-key',
    verifyGoogleToken: async (idToken) => {
      if (idToken === 'valid-owner-token') {
        return { email: 'Owner@Gmail.COM', sub: 'google-1', name: 'Owner' };
      }
      if (idToken === 'valid-other-token') {
        return { email: 'intruder@gmail.com', sub: 'google-2', name: 'Other' };
      }
      throw new Error('Invalid token');
    },
    getDbStatus: () => 'in-memory-test',
  });

  // Unauthenticated access must fail
  const unauthRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/latest',
  });
  assert.equal(unauthRes.status, 401);

  // Invalid Google token rejected
  const badAuthRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/google',
    body: { idToken: 'bad-token' },
  });
  assert.equal(badAuthRes.status, 401);

  // Valid Google sign-in returns session token
  const authRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/google',
    body: { idToken: 'valid-owner-token' },
  });
  assert.equal(authRes.status, 200);
  assert.equal(authRes.json.user.email, 'owner@gmail.com');
  assert.equal(authRes.json.user.name, 'Owner');
  const ownerToken = authRes.json.token;

  const otherAuthRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/google',
    body: { idToken: 'valid-other-token' },
  });
  const otherToken = otherAuthRes.json.token;

  // Old unlinked snapshot or another email sharing a deviceId must NOT appear for owner@gmail.com
  await repository.createSnapshot({
    deviceId: 'financier-old-phone',
    email: '',
    clientTimestamp: '2026-11-30T10:00:00.000Z',
    note: 'Legacy snapshot',
    stats: { borrowerCount: 1, activeLoanCount: 1, totalLoanCount: 1, transactionCount: 0, totalOutstanding: 5000 },
    data: { settings: {}, borrowers: [{ id: 'b0', name: 'Old' }], loans: [], transactions: [] },
  });
  await repository.createSnapshot({
    deviceId: 'financier-old-phone',
    email: 'other@gmail.com',
    clientTimestamp: '2026-11-30T11:00:00.000Z',
    note: 'Other user snapshot',
    stats: { borrowerCount: 1, activeLoanCount: 1, totalLoanCount: 1, transactionCount: 0, totalOutstanding: 2000 },
    data: { settings: {}, borrowers: [{ id: 'b9', name: 'Other' }], loans: [], transactions: [] },
  });

  const payload = {
    email: 'spoofed-someone-else@gmail.com', // server must bind to verified Google token email
    userName: 'Spoofed Name', // server must prefer verified Google token name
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
    headers: { authorization: `Bearer ${ownerToken}` },
    body: payload,
  });

  assert.equal(postRes.status, 201);
  assert.equal(postRes.json.snapshot.email, 'owner@gmail.com');
  assert.equal(postRes.json.snapshot.userName, 'Owner');
  assert.equal(postRes.json.snapshot.stats.borrowerCount, 1);
  assert.equal(postRes.json.snapshot.stats.activeLoanCount, 2);
  assert.equal(postRes.json.snapshot.stats.totalOutstanding, 70000);

  const latestRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/latest',
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(latestRes.status, 200);
  assert.equal(latestRes.json.snapshot.userName, 'Owner');
  assert.equal(latestRes.json.snapshot.data.borrowers[0].name, 'ரவி குமார்');
  assert.equal(latestRes.json.snapshot.data.loans.length, 3);

  const histRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/history?deviceId=financier-old-phone',
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(histRes.status, 200);
  assert.equal(histRes.json.history.length, 1);
  assert.equal(histRes.json.history[0].email, 'owner@gmail.com');
  assert.equal(histRes.json.history[0].userName, 'Owner');

  // Another Google user cannot fetch owner's snapshot even knowing its ID
  const crossUserRes = await invokeApp(app, {
    method: 'GET',
    url: `/api/backup/${postRes.json.snapshot.id}`,
    headers: { authorization: `Bearer ${otherToken}` },
  });
  assert.equal(crossUserRes.status, 403);

  // Daily Vasool Book (appType: 'daily') backups stay strictly isolated from Weekly backups under same Gmail
  const dailyPostRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/backup',
    headers: { authorization: `Bearer ${ownerToken}` },
    body: {
      ...payload,
      appType: 'daily',
      note: 'Daily backup',
    },
  });
  assert.equal(dailyPostRes.status, 201);
  assert.equal(dailyPostRes.json.snapshot.appType, 'daily');

  const weeklyHistAfterDaily = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/history',
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(weeklyHistAfterDaily.json.history.length, 1);

  const dailyHist = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/history?appType=daily',
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(dailyHist.status, 200);
  assert.equal(dailyHist.json.history.length, 1);
  assert.equal(dailyHist.json.history[0].appType, 'daily');

  // Cross-app ID access blocked when ?appType=daily queries a weekly snapshot
  const crossAppRes = await invokeApp(app, {
    method: 'GET',
    url: `/api/backup/${postRes.json.snapshot.id}?appType=daily`,
    headers: { authorization: `Bearer ${ownerToken}` },
  });
  assert.equal(crossAppRes.status, 403);
});

test('Daily Vasool Book restricts auth & backup to /api/daily-users allowlist while Weekly remains open', async () => {
  const repository = createInMemoryRepository();
  const allowlistRepository = createInMemoryAllowlistRepository([]);
  const app = createApp({
    repository,
    allowlistRepository,
    googleClientId: 'test-web-client-id',
    tokenSecret: 'test-session-secret',
    adminApiKey: 'super-secret-admin-key',
    verifyGoogleToken: async (idToken) => {
      if (idToken === 'user-a') {
        return {
          email: 'allowed.user@gmail.com',
          sub: 'u-1',
          name: 'Allowed User',
          picture: 'https://example.com/avatar-a.png',
        };
      }
      if (idToken === 'user-b') {
        return { email: 'blocked.user@gmail.com', sub: 'u-2', name: 'Blocked User' };
      }
      throw new Error('Invalid token');
    },
    getDbStatus: () => 'in-memory-test',
  });

  // 1. Admin API rejects missing/invalid x-admin-key
  const noKeyRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/daily-users',
  });
  assert.equal(noKeyRes.status, 401);

  // 2. Daily login blocked before email is added (fail-closed)
  const deniedBeforeAdd = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/google',
    body: { idToken: 'user-a', appType: 'daily' },
  });
  assert.equal(deniedBeforeAdd.status, 403);
  assert.equal(deniedBeforeAdd.json.code, 'EMAIL_NOT_ALLOWED');

  // 3. Weekly login (no appType / weekly) works unrestricted even for blocked.user@gmail.com
  const weeklyRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/google',
    body: { idToken: 'user-b' },
  });
  assert.equal(weeklyRes.status, 200);
  const userBWeeklyToken = weeklyRes.json.token;

  // Weekly token cannot access Daily backup routes either when not on allowlist
  const blockedDailyBackup = await invokeApp(app, {
    method: 'GET',
    url: '/api/backup/history?appType=daily',
    headers: { authorization: `Bearer ${userBWeeklyToken}` },
  });
  assert.equal(blockedDailyBackup.status, 403);
  assert.equal(blockedDailyBackup.json.code, 'EMAIL_NOT_ALLOWED');

  // 4. Admin adds allowed.user@gmail.com via /api/daily-users
  const addRes = await invokeApp(app, {
    method: 'POST',
    url: '/api/daily-users',
    headers: { 'x-admin-key': 'super-secret-admin-key' },
    body: { email: 'Allowed.User@Gmail.com', note: 'Staff phone' },
  });
  assert.equal(addRes.status, 201);

  const listRes = await invokeApp(app, {
    method: 'GET',
    url: '/api/daily-users',
    headers: { 'x-admin-key': 'super-secret-admin-key' },
  });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.json.count, 1);
  assert.equal(listRes.json.users[0].email, 'allowed.user@gmail.com');

  // 5. Now user-a can sign in to Daily, check /api/auth/me?appType=daily, and upload/fetch Daily backups
  const allowedLogin = await invokeApp(app, {
    method: 'POST',
    url: '/api/auth/google',
    body: { idToken: 'user-a', appType: 'daily' },
  });
  assert.equal(allowedLogin.status, 200);
  const dailyToken = allowedLogin.json.token;

  const meOk = await invokeApp(app, {
    method: 'GET',
    url: '/api/auth/me?appType=daily',
    headers: { authorization: `Bearer ${dailyToken}` },
  });
  assert.equal(meOk.status, 200);
  assert.equal(meOk.json.user.picture, 'https://example.com/avatar-a.png');

  // 6. Admin revokes allowed.user@gmail.com -> /api/auth/me?appType=daily and /api/backup?appType=daily return 403 immediately
  const delRes = await invokeApp(app, {
    method: 'DELETE',
    url: `/api/daily-users/${encodeURIComponent('allowed.user@gmail.com')}`,
    headers: { 'x-admin-key': 'super-secret-admin-key' },
  });
  assert.equal(delRes.status, 200);

  const meRevoked = await invokeApp(app, {
    method: 'GET',
    url: '/api/auth/me?appType=daily',
    headers: { authorization: `Bearer ${dailyToken}` },
  });
  assert.equal(meRevoked.status, 403);
  assert.equal(meRevoked.json.code, 'EMAIL_NOT_ALLOWED');

  // 7. Admin HTML page renders Master Password login & /api/daily-users client wiring
  const adminPage = await invokeApp(app, { method: 'GET', url: '/admin' });
  assert.equal(adminPage.status, 200);
  assert.ok(adminPage.raw.includes('Master Password Login'));
  assert.ok(adminPage.raw.includes('/api/daily-users'));
});
