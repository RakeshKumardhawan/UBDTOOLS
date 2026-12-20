import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  BackoffTracker,
  ShortTtlCache,
  coalesceInFlight,
  computeExponentialBackoffMs,
} from './requestOptimizer';
import { CLOUDFLARE_WORKER_SOURCE } from './cloudflareWorkerSource';

test('computeExponentialBackoffMs scales exponentially and caps at maxMs', () => {
  assert.equal(computeExponentialBackoffMs(0, 10_000, 300_000), 0);
  assert.equal(computeExponentialBackoffMs(1, 10_000, 300_000), 10_000);
  assert.equal(computeExponentialBackoffMs(2, 10_000, 300_000), 20_000);
  assert.equal(computeExponentialBackoffMs(3, 10_000, 300_000), 40_000);
  assert.equal(computeExponentialBackoffMs(4, 10_000, 300_000), 80_000);
  assert.equal(computeExponentialBackoffMs(5, 10_000, 300_000), 160_000);
  assert.equal(computeExponentialBackoffMs(6, 10_000, 300_000), 300_000);
  assert.equal(computeExponentialBackoffMs(20, 10_000, 300_000), 300_000);
});

test('BackoffTracker records failures, gates retries, and clears on success', () => {
  const tracker = new BackoffTracker();
  const t0 = 1_000_000;
  assert.equal(tracker.shouldBackoff('k1', t0), false);

  const wait1 = tracker.recordFailure('k1', 10_000, 300_000, t0);
  assert.equal(wait1, 10_000);
  assert.equal(tracker.shouldBackoff('k1', t0 + 5_000), true);
  assert.equal(tracker.shouldBackoff('k1', t0 + 10_000), false);

  const wait2 = tracker.recordFailure('k1', 10_000, 300_000, t0 + 10_000);
  assert.equal(wait2, 20_000);
  assert.equal(tracker.getState('k1').failures, 2);

  tracker.recordSuccess('k1');
  assert.equal(tracker.shouldBackoff('k1', t0 + 15_000), false);
  assert.equal(tracker.getState('k1').failures, 0);
});

test('coalesceInFlight deduplicates concurrent calls to 1 network request', async () => {
  let executions = 0;
  const factory = async () => {
    executions += 1;
    await new Promise((r) => setTimeout(r, 20));
    return { ok: true, count: executions };
  };

  const results = await Promise.all([
    coalesceInFlight('coalesce:test', factory),
    coalesceInFlight('coalesce:test', factory),
    coalesceInFlight('coalesce:test', factory),
  ]);

  assert.equal(executions, 1);
  assert.deepEqual(results, [
    { ok: true, count: 1 },
    { ok: true, count: 1 },
    { ok: true, count: 1 },
  ]);

  // Next call after completion starts a fresh execution
  const after = await coalesceInFlight('coalesce:test', factory);
  assert.equal(executions, 2);
  assert.deepEqual(after, { ok: true, count: 2 });
});

test('ShortTtlCache expires entries cleanly and supports prefix invalidation', () => {
  const cache = new ShortTtlCache<string>();
  cache.set('admin:a', 'valA', 5_000, 10_000);
  cache.set('public:b', 'valB', 5_000, 10_000);

  assert.equal(cache.get('admin:a', 12_000), 'valA');
  assert.equal(cache.get('admin:a', 15_000), undefined);

  cache.set('admin:c', 'valC', 5_000, 10_000);
  cache.invalidate('admin:');
  assert.equal(cache.get('admin:c', 11_000), undefined);
  assert.equal(cache.get('public:b', 11_000), 'valB');
});

test('C# desktop layer preserves 30-min cache & 15-min sync while using 60s baseline / 10s UTR polling', () => {
  const licenseManager = fs.readFileSync(
    'csharp_solution/EVedhikaUBDDeploymentTool/Engine/LicenseManager.cs',
    'utf8'
  );
  const mainForm = fs.readFileSync(
    'csharp_solution/EVedhikaUBDDeploymentTool/MainForm.cs',
    'utf8'
  );
  const logger = fs.readFileSync(
    'csharp_solution/EVedhikaUBDDeploymentTool/Helpers/Logger.cs',
    'utf8'
  );

  // 30-min memory cache & 15-min background sync preserved
  assert.match(licenseManager, /MemoryCacheTtlSeconds\s*=\s*1800/);
  assert.match(mainForm, /_liveLicenseSyncTimer\.Interval\s*=\s*900000/);
  assert.match(logger, /},\s*null,\s*900000,\s*900000\)/);

  // 60s modal baseline & 10s temporary UTR polling
  assert.match(licenseManager, /ModalBaselinePollIntervalMs\s*=\s*60000/);
  assert.match(licenseManager, /ModalUtrPollIntervalMs\s*=\s*10000/);
  assert.doesNotMatch(licenseManager, /autoPollTimer\.Interval\s*=\s*1000\b/);

  // No uncached GitHub version.json fetch inside forced license check & no cache-busting Worker query param
  assert.doesNotMatch(licenseManager, /GetConfiguredCloudflareWorkerUrl\s*\(\s*forceRefresh\s*\)/);
  assert.doesNotMatch(licenseManager, /\/api\/license\/check\?pcId=.*&t=/);

  // Backoff fields declared in Logger.cs & LicenseManager.cs
  assert.match(logger, /private\s+static\s+int\s+_firestoreCommitFailureStreak\s*=/);
  assert.match(logger, /private\s+static\s+DateTime\s+_firestoreCommitBackoffUntilUtc\s*=/);
  assert.match(licenseManager, /ComputeExponentialBackoffSeconds/);
});

test('Web PaymentLicenseHubView and PublicPaymentCheckout eliminate 3s timers and pause when tab hidden', () => {
  const hub = fs.readFileSync('src/components/PaymentLicenseHubView.tsx', 'utf8');
  const checkout = fs.readFileSync('src/components/PublicPaymentCheckout.tsx', 'utf8');
  const workerClient = fs.readFileSync('src/utils/cloudflareWorkerClient.ts', 'utf8');

  assert.match(hub, /ADMIN_REFRESH_INTERVAL_MS\s*=\s*60_000/);
  assert.doesNotMatch(hub, /setInterval\s*\([^)]*3000\s*\)/);
  assert.match(hub, /document\.hidden/);
  assert.match(hub, /visibilitychange/);

  assert.match(checkout, /PUBLIC_UTR_FAST_POLL_MS\s*=\s*10_000/);
  assert.match(checkout, /document\.hidden/);
  assert.match(checkout, /visibilitychange/);
  assert.match(checkout, /workerSubmit\.unlocked/);

  assert.match(workerClient, /coalesceInFlight/);
  assert.match(workerClient, /BackoffTracker/);
});

test('Cloudflare Worker optimizes KV reads/writes, isolate cache, and index dedup while scrubbing embedded token', async () => {
  const workerDisk = fs.readFileSync('cloudflare_worker/ubdtools_worker.js', 'utf8');
  assert.match(workerDisk, /ISOLATE_CACHE_TTL_MS\s*=\s*15\s*\*\s*1000/);
  assert.match(workerDisk, /invalidateIsolateCaches\s*\(\)/);
  assert.doesNotMatch(workerDisk, /Live 3s Sync/);

  // Embedded source keeps secret token scrubbed
  assert.match(CLOUDFLARE_WORKER_SOURCE, /telegramBotToken:\s*''/);
  assert.match(CLOUDFLARE_WORKER_SOURCE, /ISOLATE_CACHE_TTL_MS\s*=\s*15\s*\*\s*1000/);

  // Simulate Worker fetch with mock KV and Admin Secret to verify KV read/write reduction
  const kvStore = new Map<string, string>();
  kvStore.set(
    'policy:licensing',
    JSON.stringify({ mode: 'PAID_MONTHLY', monthlyPriceInr: 10, durationDays: 30, autoUnlockOnQrPayment: false })
  );
  kvStore.set('pcs:index', JSON.stringify(['PC-1', 'PC-1', 'PC-2'])); // includes duplicate index entry
  kvStore.set('pc:PC-1', JSON.stringify({ pcId: 'PC-1', status: 'ACTIVE' }));
  kvStore.set('pc:PC-2', JSON.stringify({ pcId: 'PC-2', status: 'EXPIRED' }));
  kvStore.set('claims:index', JSON.stringify(['UTR-11111111']));
  kvStore.set('claim:UTR-11111111', JSON.stringify({ claimId: 'UTR-11111111', createdAtIso: '2026-12-19T00:00:00Z' }));

  let kvGets = 0;
  let kvPuts = 0;
  const mockKv = {
    async get(key: string, type?: string) {
      kvGets += 1;
      const val = kvStore.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      kvPuts += 1;
      kvStore.set(key, value);
    },
    async delete(key: string) {
      kvStore.delete(key);
    },
  };

  const modUrl = new URL('../../cloudflare_worker/ubdtools_worker.js', import.meta.url).href;
  const workerMod = (await import(modUrl)).default;
  const env = { UBD_LICENSES: mockKv, ADMIN_API_SECRET: 'test-admin-secret' };

  // 1. First /api/admin/state reads policy + 2 indexes + deduplicated pc:PC-1, pc:PC-2 + claim:UTR-11111111 = 6 KV gets (not 7!)
  const res1 = await workerMod.fetch(
    new Request('https://example.workers.dev/api/admin/state', {
      headers: { Authorization: 'Bearer test-admin-secret' },
    }),
    env
  );
  assert.equal(res1.status, 200);
  const body1: any = await res1.json();
  assert.equal(Object.keys(body1.pcLicenses).length, 2);
  assert.equal(kvGets, 6);

  // 2. Second /api/admin/state within 15s hits isolate cache -> ZERO additional KV reads!
  const res2 = await workerMod.fetch(
    new Request('https://example.workers.dev/api/admin/state', {
      headers: { Authorization: 'Bearer test-admin-secret' },
    }),
    env
  );
  assert.equal(res2.status, 200);
  assert.equal(kvGets, 6);

  // 3. Updating already-head PC skips redundant pcs:index KV write
  kvPuts = 0;
  const resSetHead = await workerMod.fetch(
    new Request('https://example.workers.dev/api/admin/pc-license', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-admin-secret',
      },
      body: JSON.stringify({ pcId: 'PC-1', status: 'ACTIVE', planType: 'PAID_30_DAYS' }),
    }),
    env
  );
  assert.equal(resSetHead.status, 200);
  assert.equal(kvPuts, 1); // Only pc:PC-1 written, pcs:index skipped because PC-1 was already at index 0

  // 4. Mutation invalidated isolate cache, so next /api/admin/state reads fresh KV state
  const getsBeforeFresh = kvGets;
  const res3 = await workerMod.fetch(
    new Request('https://example.workers.dev/api/admin/state', {
      headers: { Authorization: 'Bearer test-admin-secret' },
    }),
    env
  );
  assert.equal(res3.status, 200);
  assert.ok(kvGets > getsBeforeFresh);
});
