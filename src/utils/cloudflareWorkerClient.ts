import { LicensePolicyConfig, PcLicenseRecord, PaymentClaimRecord, DEFAULT_LICENSE_POLICY } from './licensePolicy';
import { BackoffTracker, ShortTtlCache, coalesceInFlight } from './requestOptimizer';

export const CLOUDFLARE_WORKER_DASHBOARD_URL =
  'https://dash.cloudflare.com/8ace4e3f2324eda23d28f8e8ddd1ffb4/workers/services/view/ubdtools/production';

export const DEFAULT_CLOUDFLARE_WORKER_URL = 'https://ubdtools.rakeshkumardhawan123.workers.dev';

export const CLOUDFLARE_WORKER_STORAGE_KEY = 'evedhika_cf_worker_url_v1';

const workerBackoff = new BackoffTracker();
const workerResponseCache = new ShortTtlCache<any>();
const WORKER_DISCOVERY_TTL_MS = 30 * 60 * 1000;
const WORKER_HEALTH_CACHE_TTL_MS = 15 * 1000;
const WORKER_PUBLIC_CHECK_TTL_MS = 5 * 1000;
const WORKER_ADMIN_STATE_TTL_MS = 5 * 1000;

let discoveredWorkerMemo: { url: string; expiresAtMs: number } | null = null;

export function invalidateCloudflareWorkerReadCaches(): void {
  workerResponseCache.invalidate('health:');
  workerResponseCache.invalidate('public:');
  workerResponseCache.invalidate('admin:');
}

export function normalizeCloudflareWorkerUrl(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!parsed.hostname || parsed.hostname.includes('dash.cloudflare.com')) {
      return '';
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function isDashboardLinkNotWorkerUrl(raw: string): boolean {
  return /dash\.cloudflare\.com/i.test(String(raw || ''));
}

export function getSavedCloudflareWorkerUrl(): string {
  try {
    const saved = window.localStorage.getItem(CLOUDFLARE_WORKER_STORAGE_KEY) || '';
    return normalizeCloudflareWorkerUrl(saved);
  } catch {
    return '';
  }
}

export function saveCloudflareWorkerUrl(raw: string): string {
  const normalized = normalizeCloudflareWorkerUrl(raw);
  try {
    if (normalized) {
      window.localStorage.setItem(CLOUDFLARE_WORKER_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(CLOUDFLARE_WORKER_STORAGE_KEY);
    }
  } catch {}
  discoveredWorkerMemo = normalized
    ? { url: normalized, expiresAtMs: Date.now() + WORKER_DISCOVERY_TTL_MS }
    : null;
  invalidateCloudflareWorkerReadCaches();
  workerBackoff.clearAll();
  return normalized;
}

export async function discoverCloudflareWorkerUrl(): Promise<string> {
  const saved = getSavedCloudflareWorkerUrl();
  if (saved) return saved;
  if (discoveredWorkerMemo && Date.now() < discoveredWorkerMemo.expiresAtMs) {
    return discoveredWorkerMemo.url;
  }
  const backoffKey = 'discover:workerUrl';
  if (workerBackoff.shouldBackoff(backoffKey)) {
    return DEFAULT_CLOUDFLARE_WORKER_URL;
  }
  return coalesceInFlight(backoffKey, async () => {
    try {
      const base = (import.meta as any).env?.BASE_URL || '/';
      const manifestUrl = `${base.replace(/\/$/, '')}/version.json`;
      const resp = await fetch(manifestUrl, { cache: 'no-store' });
      if (resp.ok) {
        const data = await resp.json();
        const fromManifest = normalizeCloudflareWorkerUrl(data?.cloudflareWorkerUrl || '');
        if (fromManifest) {
          workerBackoff.recordSuccess(backoffKey);
          discoveredWorkerMemo = { url: fromManifest, expiresAtMs: Date.now() + WORKER_DISCOVERY_TTL_MS };
          return fromManifest;
        }
      }
      workerBackoff.recordFailure(backoffKey, 30_000, 300_000);
    } catch {
      workerBackoff.recordFailure(backoffKey, 30_000, 300_000);
    }
    discoveredWorkerMemo = { url: DEFAULT_CLOUDFLARE_WORKER_URL, expiresAtMs: Date.now() + 5 * 60 * 1000 };
    return DEFAULT_CLOUDFLARE_WORKER_URL;
  });
}

export interface WorkerHealthResult {
  ok: boolean;
  kvBound: boolean;
  service: string;
  version: string;
  hint: string;
  error?: string;
}

export async function checkCloudflareWorkerHealth(
  workerUrl: string,
  options?: { force?: boolean }
): Promise<WorkerHealthResult> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  if (!base) {
    return {
      ok: false,
      kvBound: false,
      service: '',
      version: '',
      hint: '',
      error: 'Invalid Worker URL. Use your live workers.dev URL (e.g. https://ubdtools.<subdomain>.workers.dev).'
    };
  }
  const force = Boolean(options?.force);
  const cacheKey = `health:${base}`;
  if (!force) {
    const cached = workerResponseCache.get(cacheKey) as WorkerHealthResult | undefined;
    if (cached) return cached;
    if (workerBackoff.shouldBackoff(cacheKey)) {
      const waitSec = Math.max(1, Math.ceil(workerBackoff.getRemainingMs(cacheKey) / 1000));
      return {
        ok: false,
        kvBound: false,
        service: '',
        version: '',
        hint: '',
        error: `Worker health check backed off for ${waitSec}s after transient error`
      };
    }
  }

  return coalesceInFlight(cacheKey, async () => {
    try {
      const resp = await fetch(`${base}/api/health`, { cache: 'no-store' });
      const data = await resp.json();
      if (!resp.ok || !data?.ok) {
        workerBackoff.recordFailure(cacheKey, 10_000, 300_000);
        return {
          ok: false,
          kvBound: false,
          service: '',
          version: '',
          hint: '',
          error: data?.message || data?.error || `HTTP ${resp.status}`
        };
      }
      workerBackoff.recordSuccess(cacheKey);
      const result: WorkerHealthResult = {
        ok: true,
        kvBound: Boolean(data.kvBound),
        service: String(data.service || 'ubdtools-cloudflare-worker'),
        version: String(data.version || '1.0.0'),
        hint: String(data.hint || '')
      };
      workerResponseCache.set(cacheKey, result, WORKER_HEALTH_CACHE_TTL_MS);
      return result;
    } catch (err: any) {
      workerBackoff.recordFailure(cacheKey, 10_000, 300_000);
      return {
        ok: false,
        kvBound: false,
        service: '',
        version: '',
        hint: '',
        error: err?.message || 'Failed to connect to Cloudflare Worker'
      };
    }
  });
}

export interface WorkerPublicCheckResult {
  policy: LicensePolicyConfig;
  pcLicense: PcLicenseRecord | null;
  kvBound: boolean;
}

export async function fetchWorkerPublicCheck(
  workerUrl: string,
  pcId?: string,
  options?: { force?: boolean }
): Promise<WorkerPublicCheckResult | null> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  if (!base) return null;
  const force = Boolean(options?.force);
  const pcKey = String(pcId || '').trim().toUpperCase();
  const cacheKey = `public:${base}:${pcKey || '_GLOBAL_'}`;

  if (!force) {
    const cached = workerResponseCache.get(cacheKey) as WorkerPublicCheckResult | undefined;
    if (cached !== undefined) return cached;
    if (workerBackoff.shouldBackoff(cacheKey)) return null;
  }

  return coalesceInFlight(cacheKey, async () => {
    try {
      const qs = pcId ? `?pcId=${encodeURIComponent(pcId)}` : '';
      const resp = await fetch(`${base}/api/license/check${qs}`, { cache: 'no-store' });
      if (!resp.ok) {
        workerBackoff.recordFailure(cacheKey, 10_000, 300_000);
        return null;
      }
      const data = await resp.json();
      if (!data?.ok) {
        workerBackoff.recordFailure(cacheKey, 10_000, 300_000);
        return null;
      }

      const p = data.policy || data;
      const policy: LicensePolicyConfig = {
        policyId: 'licensing',
        mode: p.mode === 'PAID_MONTHLY' ? 'PAID_MONTHLY' : 'FREE_FOR_ALL',
        monthlyPriceInr: Number(p.monthlyPriceInr ?? 10),
        durationDays: Number(p.durationDays ?? 30),
        upiId: String(p.upiId || ''),
        paymentLinkUrl: String(p.paymentLinkUrl || ''),
        paymentNote: String(p.paymentNote || DEFAULT_LICENSE_POLICY.paymentNote),
        autoUnlockOnQrPayment: p.autoUnlockOnQrPayment !== false,
        telegramBotToken: String(p.telegramBotToken || DEFAULT_LICENSE_POLICY.telegramBotToken || ''),
        telegramBotUsername: String(p.telegramBotUsername || DEFAULT_LICENSE_POLICY.telegramBotUsername || 'UBD_ins_bot').replace(/^@/, ''),
        telegramChatId: String(p.telegramChatId || DEFAULT_LICENSE_POLICY.telegramChatId || '431228008')
      };

      const rawPc = data.pcLicense;
      const pcLicense: PcLicenseRecord | null =
        rawPc && rawPc.pcId
          ? {
              pcId: String(rawPc.pcId),
              pcName: String(rawPc.pcName || ''),
              planType: rawPc.planType === 'FREE_ACCESS' ? 'FREE_ACCESS' : 'PAID_30_DAYS',
              status: rawPc.status || 'ACTIVE',
              amountInr: Number(rawPc.amountInr ?? 0),
              validUntilIso: String(rawPc.validUntilIso || ''),
              paymentRef: String(rawPc.paymentRef || '')
            }
          : null;

      workerBackoff.recordSuccess(cacheKey);
      const result: WorkerPublicCheckResult = { policy, pcLicense, kvBound: Boolean(data.kvBound) };
      workerResponseCache.set(cacheKey, result, WORKER_PUBLIC_CHECK_TTL_MS);
      return result;
    } catch {
      workerBackoff.recordFailure(cacheKey, 10_000, 300_000);
      return null;
    }
  });
}

export async function submitWorkerUtrClaim(
  workerUrl: string,
  payload: {
    utrNumber: string;
    pcId: string;
    pcName: string;
    operatorName: string;
    district: string;
    state: string;
    amountInr: number;
    note?: string;
    skipTelegram?: boolean;
  }
): Promise<{
  ok: boolean;
  duplicate?: boolean;
  unlocked?: boolean;
  autoApproved?: boolean;
  validUntilIso?: string;
  pcLicense?: PcLicenseRecord | null;
  error?: string;
}> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  if (!base) return { ok: false, error: 'Worker URL not configured' };

  const resp = await fetch(`${base}/api/license/claim`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await resp.json().catch(() => ({}));
  if (resp.status === 409 || data?.error === 'ALREADY_EXISTS') {
    return { ok: false, duplicate: true, error: data?.message || 'Duplicate UTR' };
  }
  if (!resp.ok || !data?.ok) {
    return { ok: false, error: data?.message || data?.error || `HTTP ${resp.status}` };
  }
  invalidateCloudflareWorkerReadCaches();
  return {
    ok: true,
    unlocked: Boolean(data.unlocked),
    autoApproved: Boolean(data.autoApproved),
    validUntilIso: String(data.validUntilIso || ''),
    pcLicense: data.pcLicense || null
  };
}

export interface WorkerAdminState {
  policy: LicensePolicyConfig;
  pcLicenses: Record<string, PcLicenseRecord>;
  claims: PaymentClaimRecord[];
  syncedAt: string;
}

export async function fetchWorkerAdminState(
  workerUrl: string,
  idToken: string,
  options?: { force?: boolean }
): Promise<WorkerAdminState> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  if (!base) {
    throw new Error('Worker URL not configured');
  }
  const force = Boolean(options?.force);
  const cacheKey = `admin:${base}`;

  if (!force) {
    const cached = workerResponseCache.get(cacheKey) as WorkerAdminState | undefined;
    if (cached) return cached;
    if (workerBackoff.shouldBackoff(cacheKey)) {
      const waitSec = Math.max(1, Math.ceil(workerBackoff.getRemainingMs(cacheKey) / 1000));
      throw new Error(`Worker sync backed off for ${waitSec}s after transient error`);
    }
  }

  return coalesceInFlight(cacheKey, async () => {
    let resp: Response;
    try {
      const qs = force ? '?force=1' : '';
      resp = await fetch(`${base}/api/admin/state${qs}`, {
        headers: { Authorization: `Bearer ${idToken}` },
        cache: 'no-store'
      });
    } catch {
      workerBackoff.recordFailure(cacheKey, 15_000, 300_000);
      throw new Error(
        'Cloudflare Worker KV Error (1101 / Failed to fetch) — దయచేసి పైన ఉన్న "Copy ubdtools Worker Code" బటన్ నొక్కి, Cloudflare Dashboard -> ubdtools -> Edit Code లో పేస్ట్ చేసి Deploy నొక్కండి.'
      );
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.ok) {
      workerBackoff.recordFailure(cacheKey, resp.status === 429 ? 60_000 : 15_000, 300_000);
      throw new Error(data?.message || data?.error || `Worker HTTP ${resp.status}`);
    }
    workerBackoff.recordSuccess(cacheKey);
    const parsed: WorkerAdminState = {
      policy: {
        policyId: 'licensing',
        mode: data.policy?.mode === 'PAID_MONTHLY' ? 'PAID_MONTHLY' : 'FREE_FOR_ALL',
        monthlyPriceInr: Number(data.policy?.monthlyPriceInr ?? 10),
        durationDays: Number(data.policy?.durationDays ?? 30),
        upiId: String(data.policy?.upiId || ''),
        paymentLinkUrl: String(data.policy?.paymentLinkUrl || ''),
        paymentNote: String(data.policy?.paymentNote || DEFAULT_LICENSE_POLICY.paymentNote),
        autoUnlockOnQrPayment: data.policy?.autoUnlockOnQrPayment !== false,
        telegramBotToken: String(data.policy?.telegramBotToken || DEFAULT_LICENSE_POLICY.telegramBotToken || ''),
        telegramBotUsername: String(data.policy?.telegramBotUsername || DEFAULT_LICENSE_POLICY.telegramBotUsername || 'UBD_ins_bot').replace(/^@/, ''),
        telegramChatId: String(data.policy?.telegramChatId || DEFAULT_LICENSE_POLICY.telegramChatId || '431228008')
      },
      pcLicenses: data.pcLicenses || {},
      claims: Array.isArray(data.claims) ? data.claims : [],
      syncedAt: String(data.syncedAt || '')
    };
    workerResponseCache.set(cacheKey, parsed, WORKER_ADMIN_STATE_TTL_MS);
    return parsed;
  });
}

export async function saveWorkerPolicy(
  workerUrl: string,
  idToken: string,
  policy: LicensePolicyConfig
): Promise<LicensePolicyConfig> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  const resp = await fetch(`${base}/api/admin/policy`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify(policy)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.message || data?.error || `Worker HTTP ${resp.status}`);
  }
  invalidateCloudflareWorkerReadCaches();
  return data.policy;
}

export async function saveWorkerPcLicense(
  workerUrl: string,
  idToken: string,
  record: PcLicenseRecord
): Promise<PcLicenseRecord> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  const resp = await fetch(`${base}/api/admin/pc-license`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify(record)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.message || data?.error || `Worker HTTP ${resp.status}`);
  }
  invalidateCloudflareWorkerReadCaches();
  return data.pcLicense;
}

export async function reviewWorkerClaim(
  workerUrl: string,
  idToken: string,
  payload: {
    claimId: string;
    decision: 'APPROVED' | 'REJECTED';
    utrNumber: string;
    pcId: string;
    pcName: string;
    operatorName?: string;
    district?: string;
    state?: string;
    amountInr?: number;
    durationDays?: number;
    validUntilIso?: string;
    note?: string;
  }
): Promise<{ claim: PaymentClaimRecord; pcLicense: PcLicenseRecord | null }> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  const resp = await fetch(`${base}/api/admin/claim-review`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify(payload)
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.message || data?.error || `Worker HTTP ${resp.status}`);
  }
  invalidateCloudflareWorkerReadCaches();
  return { claim: data.claim, pcLicense: data.pcLicense || null };
}

export async function resetWorkerPcLicense(
  workerUrl: string,
  idToken: string,
  pcId: string,
  pcName?: string
): Promise<{ ok: boolean; mode: 'kv-deleted' | 'kv-reset-fallback'; fallbackRecord?: PcLicenseRecord }> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  const resp = await fetch(`${base}/api/admin/pc-license/reset`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ pcId })
  });

  if (resp.status === 404) {
    // Graceful compatibility if live Cloudflare Worker is still on v1.0.0 before Admin clicks Deploy:
    // Clear Free Bypass / Active Paid immediately by writing a clean EXPIRED reset record.
    const fallbackRecord: PcLicenseRecord = {
      pcId,
      pcName: String(pcName || pcId).trim().slice(0, 128),
      planType: 'PAID_30_DAYS',
      status: 'EXPIRED',
      amountInr: 0,
      validUntilIso: new Date(Date.now() - 60000).toISOString(),
      paymentRef: 'TRIAL_RESET_BY_ADMIN'
    };
    await saveWorkerPcLicense(base, idToken, fallbackRecord);
    return { ok: true, mode: 'kv-reset-fallback', fallbackRecord };
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.message || data?.error || `Worker HTTP ${resp.status}`);
  }
  invalidateCloudflareWorkerReadCaches();
  return { ok: true, mode: 'kv-deleted' };
}

export async function resetMultipleWorkerPcLicenses(
  workerUrl: string,
  idToken: string,
  pcs: Array<{ pcId: string; pcName?: string }>
): Promise<{ ok: boolean; mode: 'kv-deleted' | 'kv-reset-fallback'; count: number }> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  const pcIds = pcs.map((p) => p.pcId).filter(Boolean);
  if (pcIds.length === 0) return { ok: true, mode: 'kv-deleted', count: 0 };

  const resp = await fetch(`${base}/api/admin/pc-license/reset`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ pcIds })
  });

  if (resp.status === 404) {
    for (const pc of pcs) {
      if (!pc.pcId) continue;
      await resetWorkerPcLicense(base, idToken, pc.pcId, pc.pcName);
    }
    return { ok: true, mode: 'kv-reset-fallback', count: pcIds.length };
  }

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.message || data?.error || `Worker HTTP ${resp.status}`);
  }
  invalidateCloudflareWorkerReadCaches();
  return { ok: true, mode: 'kv-deleted', count: Number(data.resetCount ?? pcIds.length) };
}

export async function deleteWorkerClaim(
  workerUrl: string,
  idToken: string,
  claimId: string
): Promise<{ ok: boolean; supported: boolean }> {
  const base = normalizeCloudflareWorkerUrl(workerUrl);
  const resp = await fetch(`${base}/api/admin/claim/delete`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`
    },
    body: JSON.stringify({ claimId })
  });
  if (resp.status === 404) {
    return { ok: false, supported: false };
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.message || data?.error || `Worker HTTP ${resp.status}`);
  }
  invalidateCloudflareWorkerReadCaches();
  return { ok: true, supported: true };
}

