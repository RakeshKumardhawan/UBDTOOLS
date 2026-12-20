import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CreditCard, ShieldCheck, LogOut, QrCode, SlidersHorizontal, Copy, Search, Download, Link2, Cloud, ExternalLink, RefreshCw, CheckCircle2, AlertTriangle, RotateCcw, Trash2, Bot, Send, Eye, EyeOff, Key, Sparkles } from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { useToast } from './Toast';
import { PublicPaymentCheckout } from './PublicPaymentCheckout';
import { getSavedLocalTelegramConfig, saveLocalTelegramConfig } from './TelegramNotificationCard';
import {
  auth,
  db,
  googleProvider,
  signInWithPopup,
  signOut,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  serverTimestamp,
  query,
  orderBy,
  limit,
  handleFirestoreError,
  OperationType,
  ADMIN_EMAIL
} from '../firebase';
import {
  DEFAULT_LICENSE_POLICY,
  LicensePolicyConfig,
  PcLicenseRecord,
  PaymentClaimRecord,
  computeRenewalExpiryIso,
  evaluateLicenseState,
  isPcPaymentExempt,
  inspectPaymentClaimDuplicate,
  detectPhoneExposedInUpi,
  buildUpiPaymentUri,
  computePaymentHubStats,
  filterPaymentClaims,
  buildOperatorCheckoutUrl,
  buildPaymentsCsv
} from '../utils/licensePolicy';
import {
  CLOUDFLARE_WORKER_DASHBOARD_URL,
  checkCloudflareWorkerHealth,
  deleteWorkerClaim,
  discoverCloudflareWorkerUrl,
  fetchWorkerAdminState,
  isDashboardLinkNotWorkerUrl,
  normalizeCloudflareWorkerUrl,
  resetMultipleWorkerPcLicenses,
  resetWorkerPcLicense,
  reviewWorkerClaim,
  saveCloudflareWorkerUrl,
  saveWorkerPcLicense,
  saveWorkerPolicy
} from '../utils/cloudflareWorkerClient';
import { CLOUDFLARE_WORKER_SOURCE } from '../utils/cloudflareWorkerSource';
import { computeExponentialBackoffMs } from '../utils/requestOptimizer';

const ADMIN_REFRESH_INTERVAL_MS = 60_000;
const FS_QUOTA_BACKOFF_STORAGE_KEY = 'evedhika_fs_quota_backoff_until_v1';

interface PaymentLicenseHubViewProps {
  defaultSubTab?: 'qr-checkout' | 'admin-controls';
}

export const PaymentLicenseHubView: React.FC<PaymentLicenseHubViewProps> = ({
  defaultSubTab = 'qr-checkout'
}) => {
  const { showInfo, showSuccess, showError } = useToast();

  const [subTab, setSubTab] = useState<'qr-checkout' | 'admin-controls'>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('pay') === '1') return 'qr-checkout';
      if (params.get('section') === 'admin-license') return 'admin-controls';
    } catch {}
    return defaultSubTab;
  });

  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authNotice, setAuthNotice] = useState<string>('');

  const [licensePolicy, setLicensePolicy] = useState<LicensePolicyConfig>(DEFAULT_LICENSE_POLICY);
  const [pcLicensesMap, setPcLicensesMap] = useState<Record<string, PcLicenseRecord>>({});
  const [paymentClaims, setPaymentClaims] = useState<PaymentClaimRecord[]>([]);
  const [installedPcs, setInstalledPcs] = useState<any[]>([]);

  const [savingPolicy, setSavingPolicy] = useState<boolean>(false);
  const [activatingPcId, setActivatingPcId] = useState<string | null>(null);
  const [reviewingClaimId, setReviewingClaimId] = useState<string | null>(null);
  const [bypassPcIdInput, setBypassPcIdInput] = useState<string>('');
  const [bypassPcNameInput, setBypassPcNameInput] = useState<string>('');
  const [claimStatusFilter, setClaimStatusFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('ALL');
  const [claimSearchFilter, setClaimSearchFilter] = useState<string>('');
  const [pcSearchFilter, setPcSearchFilter] = useState<string>('');
  const [customActivateDays, setCustomActivateDays] = useState<number>(30);
  const [confirmBulkApprove, setConfirmBulkApprove] = useState<boolean>(false);
  const [bulkApproving, setBulkApproving] = useState<boolean>(false);
  const [confirmResetPc, setConfirmResetPc] = useState<{ pcId: string; pcName: string } | null>(null);
  const [confirmResetAllOverrides, setConfirmResetAllOverrides] = useState<boolean>(false);
  const [resettingAllOverrides, setResettingAllOverrides] = useState<boolean>(false);
  const [confirmDeleteClaim, setConfirmDeleteClaim] = useState<PaymentClaimRecord | null>(null);
  const [deletingClaimId, setDeletingClaimId] = useState<string | null>(null);

  // Cloudflare Worker (`ubdtools`) Zero-Quota License Engine state
  const [cfWorkerUrlInput, setCfWorkerUrlInput] = useState<string>('');
  const [activeCfWorkerUrl, setActiveCfWorkerUrl] = useState<string>('');
  const [cfWorkerStatus, setCfWorkerStatus] = useState<'idle' | 'testing' | 'connected' | 'kv-missing' | 'error'>('idle');
  const [cfWorkerMessage, setCfWorkerMessage] = useState<string>('');
  const [cfSyncing, setCfSyncing] = useState<boolean>(false);
  const [showCfWorkerSettings, setShowCfWorkerSettings] = useState<boolean>(false);
  const syncInFlightRef = useRef<boolean>(false);
  const lastWorkerSyncAtRef = useRef<number>(0);
  const workerFailureCountRef = useRef<number>(0);
  const workerNextAllowedSyncAtRef = useRef<number>(0);

  // Live Telegram Bot Token & Username Manager State
  const initialTg = getSavedLocalTelegramConfig();
  const [tgBotTokenInput, setTgBotTokenInput] = useState<string>(initialTg.botToken);
  const [tgBotUsernameInput, setTgBotUsernameInput] = useState<string>(`@${initialTg.botUsername}`);
  const [tgChatIdInput, setTgChatIdInput] = useState<string>(initialTg.chatId);
  const [showTelegramSettings, setShowTelegramSettings] = useState<boolean>(false);
  const [savingTgConfig, setSavingTgConfig] = useState<boolean>(false);
  const [testingTgConfig, setTestingTgConfig] = useState<boolean>(false);
  const [tgStatusBanner, setTgStatusBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (u && u.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        setAuthNotice(`Signed in as ${u.email}. Admin controls require ${ADMIN_EMAIL}.`);
      } else {
        setAuthNotice('');
      }
    });
    try {
      const params = new URLSearchParams(window.location.search);
      const utrParam = params.get('utr');
      if (utrParam) {
        setClaimStatusFilter('ALL');
        setClaimSearchFilter(utrParam);
        setPcSearchFilter(utrParam);
      }
    } catch {}
    return () => unsub();
  }, []);

  // 🛠️ DEV MODE: localhost & 127.0.0.1 lo auth bypass — production lo disable avutundi
  const isLocalDev = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const isVerifiedAdmin = isLocalDev || Boolean(
    authReady &&
    firebaseUser &&
    firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  // Mock data for local dev preview
  useEffect(() => {
    if (!isLocalDev) return;
    setPaymentClaims([
      {
        claimId: 'UTR-123456789012',
        utrNumber: '123456789012',
        pcId: 'HW-EVD-TS01-A1B2',
        pcName: 'GP-MNGL-OFFICE-PC-01',
        operatorName: 'Ravi Kumar',
        district: 'Nalgonda',
        state: 'Telangana',
        amountInr: 10,
        status: 'PENDING',
        createdAtIso: new Date(Date.now() - 3600000).toISOString(),
      },
      {
        claimId: 'UTR-987654321098',
        utrNumber: '987654321098',
        pcId: 'HW-EVD-AP02-C3D4',
        pcName: 'GP-KRNL-OFFICE-PC-02',
        operatorName: 'Suresh Babu',
        district: 'Kurnool',
        state: 'Andhra Pradesh',
        amountInr: 10,
        status: 'APPROVED',
        createdAtIso: new Date(Date.now() - 86400000).toISOString(),
      },
      {
        claimId: 'UTR-555444333222',
        utrNumber: '555444333222',
        pcId: 'HW-EVD-TS03-E5F6',
        pcName: 'GP-WRNGL-OFFICE-PC-03',
        operatorName: 'Lakshmi Devi',
        district: 'Warangal',
        state: 'Telangana',
        amountInr: 10,
        status: 'REJECTED',
        createdAtIso: new Date(Date.now() - 172800000).toISOString(),
      },
    ]);
    setPcLicensesMap({
      'HW-EVD-AP02-C3D4': {
        pcId: 'HW-EVD-AP02-C3D4',
        pcName: 'GP-KRNL-OFFICE-PC-02',
        planType: 'PAID_30_DAYS',
        status: 'ACTIVE',
        amountInr: 10,
        validUntilIso: new Date(Date.now() + 25 * 86400000).toISOString(),
        paymentRef: 'INR10-30D-2026-11-01',
      },
      'HW-EVD-TS04-G7H8': {
        pcId: 'HW-EVD-TS04-G7H8',
        pcName: 'GP-HYD-OFFICE-PC-04',
        planType: 'FREE_ACCESS',
        status: 'ACTIVE',
        amountInr: 0,
        validUntilIso: '2099-12-31T23:59:59.000Z',
        paymentRef: 'ADMIN_FREE_BYPASS',
      },
    });
    setInstalledPcs([
      { pcId: 'HW-EVD-TS01-A1B2', pcName: 'GP-MNGL-OFFICE-PC-01', userName: 'Ravi Kumar', district: 'Nalgonda', state: 'Telangana', officeLocation: 'Munugode GP Office' },
      { pcId: 'HW-EVD-AP02-C3D4', pcName: 'GP-KRNL-OFFICE-PC-02', userName: 'Suresh Babu', district: 'Kurnool', state: 'Andhra Pradesh', officeLocation: 'Kurnool GP Office' },
      { pcId: 'HW-EVD-TS03-E5F6', pcName: 'GP-WRNGL-OFFICE-PC-03', userName: 'Lakshmi Devi', district: 'Warangal', state: 'Telangana', officeLocation: 'Warangal GP Office' },
      { pcId: 'HW-EVD-TS04-G7H8', pcName: 'GP-HYD-OFFICE-PC-04', userName: 'Venkat Rao', district: 'Hyderabad', state: 'Telangana', officeLocation: 'Hyderabad GP Office' },
    ]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLocalDev]);

  const syncFromCloudflareWorker = useCallback(
    async (workerBaseUrl: string, showToastOnSuccess: boolean = false) => {
      if (!workerBaseUrl || !firebaseUser) return false;
      const isManual = Boolean(showToastOnSuccess);
      if (!isManual) {
        if (syncInFlightRef.current) return false;
        if (Date.now() < workerNextAllowedSyncAtRef.current) return false;
      }

      syncInFlightRef.current = true;
      setCfSyncing(true);
      try {
        const idToken = await firebaseUser.getIdToken();
        const state = await fetchWorkerAdminState(workerBaseUrl, idToken, { force: isManual });
        workerFailureCountRef.current = 0;
        workerNextAllowedSyncAtRef.current = 0;
        lastWorkerSyncAtRef.current = Date.now();

        setLicensePolicy(state.policy);
        if (state.policy.telegramBotToken) {
          setTgBotTokenInput(state.policy.telegramBotToken);
        }
        if (state.policy.telegramBotUsername) {
          setTgBotUsernameInput(`@${state.policy.telegramBotUsername.replace(/^@/, '')}`);
        }
        if (state.policy.telegramChatId) {
          setTgChatIdInput(state.policy.telegramChatId);
        }
        saveLocalTelegramConfig({
          botToken: state.policy.telegramBotToken,
          botUsername: state.policy.telegramBotUsername,
          chatId: state.policy.telegramChatId
        });
        setPcLicensesMap(state.pcLicenses || {});
        setPaymentClaims(
          (Array.isArray(state.claims) ? state.claims : []).sort(
            (a, b) => Date.parse(b.createdAtIso || '0') - Date.parse(a.createdAtIso || '0')
          )
        );
        setCfWorkerStatus('connected');
        setCfWorkerMessage(`Cloudflare Worker Connected (Synced ${new Date().toLocaleTimeString()})`);
        if (showToastOnSuccess) {
          showSuccess('Cloudflare Worker (ubdtools) KV synced live data successfully!', 'Cloudflare Synced');
        }
        return true;
      } catch (err: any) {
        workerFailureCountRef.current += 1;
        const backoffMs = computeExponentialBackoffMs(workerFailureCountRef.current, ADMIN_REFRESH_INTERVAL_MS, 300_000);
        workerNextAllowedSyncAtRef.current = Date.now() + backoffMs;
        const msg = String(err?.message || 'Worker sync failed');
        if (msg.includes('KV_NOT_BOUND')) {
          setCfWorkerStatus('kv-missing');
          setCfWorkerMessage('Worker Live, but UBD_LICENSES KV Namespace is not bound yet.');
        } else {
          setCfWorkerStatus('error');
          setCfWorkerMessage(msg);
        }
        return false;
      } finally {
        syncInFlightRef.current = false;
        setCfSyncing(false);
      }
    },
    [firebaseUser, showSuccess]
  );

  // Discover saved/manifest Cloudflare Worker URL on mount
  useEffect(() => {
    let active = true;
    (async () => {
      const discovered = await discoverCloudflareWorkerUrl();
      if (!active || !discovered) return;
      setCfWorkerUrlInput(discovered);
      setActiveCfWorkerUrl(discovered);
      const health = await checkCloudflareWorkerHealth(discovered);
      if (!active) return;
      if (health.ok && health.kvBound) {
        setCfWorkerStatus('connected');
        setCfWorkerMessage('Cloudflare Worker (ubdtools) + UBD_LICENSES KV Active (100,000 free reads/day)');
      } else if (health.ok && !health.kvBound) {
        setCfWorkerStatus('kv-missing');
        setCfWorkerMessage('Worker Online — Please bind "UBD_LICENSES" KV Namespace under Settings -> Bindings.');
      } else {
        setCfWorkerStatus('error');
        setCfWorkerMessage(health.error || 'Worker connection failed');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Single 60-second Admin refresh timer (pauses cleanly when browser tab is hidden)
  useEffect(() => {
    if (!isVerifiedAdmin || !activeCfWorkerUrl) return;
    if (typeof document === 'undefined' || !document.hidden) {
      void syncFromCloudflareWorker(activeCfWorkerUrl, false);
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      if (now - lastWorkerSyncAtRef.current < ADMIN_REFRESH_INTERVAL_MS) return;
      if (now < workerNextAllowedSyncAtRef.current) return;
      void syncFromCloudflareWorker(activeCfWorkerUrl, false);
    };

    const interval = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void syncFromCloudflareWorker(activeCfWorkerUrl, false);
    }, ADMIN_REFRESH_INTERVAL_MS);

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    return () => {
      window.clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [isVerifiedAdmin, activeCfWorkerUrl, syncFromCloudflareWorker]);

  const handleTestAndSaveCloudflareWorker = async () => {
    if (isDashboardLinkNotWorkerUrl(cfWorkerUrlInput)) {
      setCfWorkerStatus('error');
      setCfWorkerMessage('That is a Cloudflare Dashboard link! Please paste the live https://ubdtools.<subdomain>.workers.dev URL here.');
      showError('Not a dashboard link — please provide your live https://ubdtools.<subdomain>.workers.dev URL.', 'Use workers.dev URL');
      return;
    }
    const normalized = normalizeCloudflareWorkerUrl(cfWorkerUrlInput);
    if (!normalized) {
      setCfWorkerStatus('error');
      setCfWorkerMessage('Please enter a valid Worker URL (e.g., https://ubdtools.<your-subdomain>.workers.dev)');
      showError('Please enter a valid Cloudflare Worker URL.', 'Invalid Worker URL');
      return;
    }
    setCfWorkerStatus('testing');
    setCfWorkerMessage('Checking Cloudflare Worker health...');
    const health = await checkCloudflareWorkerHealth(normalized);
    if (!health.ok) {
      setCfWorkerStatus('error');
      setCfWorkerMessage(health.error || 'Cloudflare Worker did not respond.');
      showError(health.error || 'Failed to connect to Worker', 'Worker Check Failed');
      return;
    }
    saveCloudflareWorkerUrl(normalized);
    setCfWorkerUrlInput(normalized);
    setActiveCfWorkerUrl(normalized);
    if (!health.kvBound) {
      setCfWorkerStatus('kv-missing');
      setCfWorkerMessage('Worker URL saved! But UBD_LICENSES KV is not bound — Add it in Cloudflare Worker -> Settings -> Bindings.');
      showInfo('Worker connected, but UBD_LICENSES KV must be bound.', 'Bind KV Namespace');
      return;
    }
    setCfWorkerStatus('connected');
    setCfWorkerMessage('Cloudflare Worker (ubdtools) + UBD_LICENSES KV Connected (Zero Firebase Quota Issues!)');
    showSuccess('Cloudflare Worker connected! Firebase 429 Quota issues resolved.', 'Cloudflare Worker Connected');
    if (isVerifiedAdmin) {
      await syncFromCloudflareWorker(normalized, false);
    }
  };

  const handleCopyCloudflareWorkerCode = async () => {
    try {
      await navigator.clipboard.writeText(CLOUDFLARE_WORKER_SOURCE);
      showSuccess('ubdtools Cloudflare Worker code copied! Paste it in Cloudflare Dashboard and click Deploy.', 'Worker Code Copied');
    } catch {
      showError('Clipboard copy failed. Please retry.', 'Copy Failed');
    }
  };

  // One-time Quota-Saver read for global licensing config (5-min cache; only when Cloudflare Worker is NOT active)
  useEffect(() => {
    if (activeCfWorkerUrl) return;
    let cancelled = false;
    const POLICY_CACHE_KEY = 'evedhika_license_policy_cache_v1';
    const CACHE_TTL_MS = 5 * 60 * 1000;

    (async () => {
      try {
        const raw = localStorage.getItem(POLICY_CACHE_KEY);
        if (raw) {
          const cached = JSON.parse(raw);
          if (cached?.policy) {
            setLicensePolicy(cached.policy);
            if (Date.now() - Number(cached.savedAt || 0) < CACHE_TTL_MS) return;
          }
        }
      } catch {}

      try {
        const snap = await getDoc(doc(db, 'app_settings', 'licensing'));
        if (!cancelled && snap.exists()) {
          const data: any = snap.data();
          const parsed: LicensePolicyConfig = {
            policyId: 'licensing',
            mode: data.mode === 'PAID_MONTHLY' ? 'PAID_MONTHLY' : 'FREE_FOR_ALL',
            monthlyPriceInr: Number(data.monthlyPriceInr ?? 10),
            durationDays: Number(data.durationDays ?? 30),
            upiId: String(data.upiId || ''),
            paymentLinkUrl: String(data.paymentLinkUrl || ''),
            paymentNote: String(data.paymentNote || DEFAULT_LICENSE_POLICY.paymentNote)
          };
          setLicensePolicy(parsed);
          try {
            localStorage.setItem(POLICY_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), policy: parsed }));
          } catch {}
        }
      } catch (error: any) {
        console.warn('Licensing policy read notice:', error?.message || error);
        if (/quota|resource-exhausted/i.test(String(error?.code || error?.message || ''))) {
          setAuthNotice('Firestore Daily Free Quota temporarily reached — using cached license policy. Resets daily at midnight Pacific Time.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeCfWorkerUrl]);

  // Admin-only one-time Quota-Saver reads: installed_pcs, pc_licenses, payment_claims with 5-min localStorage cache
  useEffect(() => {
    if (!firebaseUser || !isVerifiedAdmin || isLocalDev) {
      return;
    }

    let cancelled = false;
    const ADMIN_PAY_CACHE_KEY = 'evedhika_payment_admin_fs_cache_v1';
    const CACHE_TTL_MS = 5 * 60 * 1000;

    (async () => {
      let cached: any = null;
      try {
        const raw = localStorage.getItem(ADMIN_PAY_CACHE_KEY);
        if (raw) {
          cached = JSON.parse(raw);
          if (Array.isArray(cached?.installedPcs)) setInstalledPcs(cached.installedPcs);
          if (cached?.pcLicensesMap) setPcLicensesMap((prev) => ({ ...cached.pcLicensesMap, ...prev }));
          if (Array.isArray(cached?.paymentClaims)) setPaymentClaims(cached.paymentClaims);
          if (Date.now() - Number(cached?.savedAt || 0) < CACHE_TTL_MS) {
            return;
          }
        }
      } catch {}

      try {
        const fsBackoffUntil = Number(localStorage.getItem(FS_QUOTA_BACKOFF_STORAGE_KEY) || 0);
        if (Number.isFinite(fsBackoffUntil) && Date.now() < fsBackoffUntil) {
          return;
        }
      } catch {}

      const workerActive = Boolean(activeCfWorkerUrl);
      const [pcsRes, licRes, claimsRes] = await Promise.allSettled([
        getDocs(query(collection(db, 'installed_pcs'), orderBy('updatedAt', 'desc'), limit(200))),
        workerActive ? Promise.resolve(null) : getDocs(query(collection(db, 'pc_licenses'), limit(200))),
        workerActive ? Promise.resolve(null) : getDocs(query(collection(db, 'payment_claims'), orderBy('createdAt', 'desc'), limit(120)))
      ]);

      if (cancelled) return;

      let nextPcs = cached?.installedPcs || [];
      let nextLicenses: Record<string, PcLicenseRecord> = cached?.pcLicensesMap || {};
      let nextClaims: PaymentClaimRecord[] = cached?.paymentClaims || [];
      let quotaHit = false;

      if (pcsRes.status === 'fulfilled') {
        nextPcs = pcsRes.value.docs.map((d) => {
          const data: any = d.data();
          return {
            pcId: data.pcId || d.id,
            pcName: data.pcName || 'GP-OFFICE-PC',
            userName: data.userName || 'Operator',
            district: data.district || 'District',
            state: data.state || 'Telangana',
            officeLocation: data.officeLocation || 'Grama Panchayat Office'
          };
        });
        setInstalledPcs(nextPcs);
      } else if (/quota|resource-exhausted/i.test(String(pcsRes.reason || ''))) {
        quotaHit = true;
      }

      if (licRes.status === 'fulfilled' && licRes.value) {
        const map: Record<string, PcLicenseRecord> = {};
        licRes.value.docs.forEach((d) => {
          const data: any = d.data();
          const key = String(data.pcId || d.id).toUpperCase();
          map[key] = {
            pcId: data.pcId || d.id,
            pcName: data.pcName || '',
            planType: data.planType || 'PAID_30_DAYS',
            status: data.status || 'ACTIVE',
            amountInr: Number(data.amountInr ?? 10),
            validUntilIso: String(data.validUntilIso || ''),
            paymentRef: data.paymentRef || ''
          };
        });
        nextLicenses = map;
        setPcLicensesMap((prev) => ({ ...map, ...prev }));
      } else if (licRes.status === 'rejected' && /quota|resource-exhausted/i.test(String(licRes.reason || ''))) {
        quotaHit = true;
      }

      if (claimsRes.status === 'fulfilled' && claimsRes.value) {
        const list: PaymentClaimRecord[] = claimsRes.value.docs.map((d) => {
          const data: any = d.data();
          const createdMs = data.createdAt?.toMillis ? data.createdAt.toMillis() : 0;
          return {
            claimId: data.claimId || d.id,
            utrNumber: String(data.utrNumber || ''),
            pcId: String(data.pcId || ''),
            pcName: String(data.pcName || 'GP-OFFICE-PC'),
            operatorName: String(data.operatorName || ''),
            district: String(data.district || ''),
            state: String(data.state || ''),
            amountInr: Number(data.amountInr ?? 10),
            status: (data.status === 'APPROVED' || data.status === 'REJECTED') ? data.status : 'PENDING',
            note: String(data.note || ''),
            createdAtIso: createdMs ? new Date(createdMs).toISOString() : ''
          };
        });
        nextClaims = list;
        setPaymentClaims((prev) => {
          const map = new Map<string, PaymentClaimRecord>();
          list.forEach((c) => map.set(c.claimId, c));
          prev.forEach((c) => map.set(c.claimId, c));
          return Array.from(map.values()).sort(
            (a, b) => Date.parse(b.createdAtIso || '0') - Date.parse(a.createdAtIso || '0')
          );
        });
      } else if (claimsRes.status === 'rejected' && /quota|resource-exhausted/i.test(String(claimsRes.reason || ''))) {
        quotaHit = true;
      }

      const anyFsFulfilled =
        pcsRes.status === 'fulfilled' ||
        (licRes.status === 'fulfilled' && Boolean(licRes.value)) ||
        (claimsRes.status === 'fulfilled' && Boolean(claimsRes.value));

      if (anyFsFulfilled) {
        try {
          localStorage.setItem(
            ADMIN_PAY_CACHE_KEY,
            JSON.stringify({
              savedAt: Date.now(),
              installedPcs: nextPcs,
              pcLicensesMap: nextLicenses,
              paymentClaims: nextClaims
            })
          );
        } catch {}
      }

      if (quotaHit) {
        try {
          localStorage.setItem(FS_QUOTA_BACKOFF_STORAGE_KEY, String(Date.now() + 5 * 60 * 1000));
        } catch {}
        if (!activeCfWorkerUrl) {
          setAuthNotice('Firestore Daily Free Quota temporarily reached — displaying cached data. Quota resets daily at midnight Pacific Time.');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [firebaseUser, isVerifiedAdmin, isLocalDev, activeCfWorkerUrl]);

  const handleAdminGoogleSignIn = async () => {
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (res.user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        showSuccess('Firebase Cloud Admin authenticated successfully!', 'Admin Authenticated');
      } else {
        showInfo(`Signed in as ${res.user?.email}. Admin controls require ${ADMIN_EMAIL}.`, 'Access Notice');
      }
    } catch (e: any) {
      if (String(e?.code || e?.message || '').includes('unauthorized-domain')) {
        const host = window.location.hostname;
        setAuthNotice(`Firebase Auth Notice: Add "${host}" to Authorized domains in Firebase Console.`);
        showError(`Add "${host}" to Firebase Authorized Domains in Firebase Console`, 'Domain Not Authorized');
        return;
      }
      showError(e?.message || 'Google Sign-In failed', 'Auth Error');
    }
  };

  const handleAdminSignOut = async () => {
    await signOut(auth);
    showInfo('Admin Cloud Session signed out.', 'Signed Out');
  };

  const resolveExactPcId = (pcIdRaw: string): string => {
    const trimmed = String(pcIdRaw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
    if (!trimmed) return '';
    const matchPc = installedPcs.find((p) => String(p.pcId || '').toUpperCase() === trimmed.toUpperCase());
    if (matchPc?.pcId) return String(matchPc.pcId).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
    const matchLic = pcLicensesMap[trimmed.toUpperCase()];
    if (matchLic?.pcId) return String(matchLic.pcId).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
    return trimmed;
  };

  const handleSaveLicensePolicy = async (overrideMode?: 'FREE_FOR_ALL' | 'PAID_MONTHLY') => {
    if (!isVerifiedAdmin) {
      showError('Please sign in with Admin Google Account first.', 'Admin Auth Required');
      return;
    }
    const nextMode = overrideMode || licensePolicy.mode;
    const rawPrice = Number(licensePolicy.monthlyPriceInr);
    const safePrice =
      nextMode === 'PAID_MONTHLY'
        ? Math.max(1, Math.min(10000, Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : 10))
        : Math.max(0, Math.min(10000, Number.isFinite(rawPrice) ? rawPrice : 10));
    const safeDays = Math.max(1, Math.min(3650, Math.floor(Number(licensePolicy.durationDays) || 30)));
    const cleanUpi = String(licensePolicy.upiId || '').trim().slice(0, 120);
    let cleanLink = String(licensePolicy.paymentLinkUrl || '').trim().slice(0, 300);
    if (cleanLink && !/^https?:\/\//i.test(cleanLink)) {
      cleanLink = `https://${cleanLink}`.slice(0, 300);
    }
    const cleanNote = String(licensePolicy.paymentNote || DEFAULT_LICENSE_POLICY.paymentNote).trim().slice(0, 400);

    const cleanTgToken = String(tgBotTokenInput || licensePolicy.telegramBotToken || DEFAULT_LICENSE_POLICY.telegramBotToken || '').trim().slice(0, 160);
    const cleanTgUser = String(tgBotUsernameInput || licensePolicy.telegramBotUsername || DEFAULT_LICENSE_POLICY.telegramBotUsername || 'UBD_ins_bot').trim().replace(/^@/, '').slice(0, 100);
    const cleanTgChat = String(tgChatIdInput || licensePolicy.telegramChatId || DEFAULT_LICENSE_POLICY.telegramChatId || '431228008').trim().slice(0, 80);

    const nextPolicyPayload: LicensePolicyConfig = {
      policyId: 'licensing',
      mode: nextMode,
      monthlyPriceInr: safePrice,
      durationDays: safeDays,
      upiId: cleanUpi,
      paymentLinkUrl: cleanLink,
      paymentNote: cleanNote || DEFAULT_LICENSE_POLICY.paymentNote,
      autoUnlockOnQrPayment: true,
      telegramBotToken: cleanTgToken,
      telegramBotUsername: cleanTgUser,
      telegramChatId: cleanTgChat
    };

    const firestoreStrictPayload = {
      policyId: 'licensing',
      mode: nextMode,
      monthlyPriceInr: safePrice,
      durationDays: safeDays,
      upiId: cleanUpi,
      paymentLinkUrl: cleanLink,
      paymentNote: cleanNote || DEFAULT_LICENSE_POLICY.paymentNote,
      telegramBotToken: cleanTgToken,
      telegramBotUsername: cleanTgUser,
      telegramChatId: cleanTgChat,
      updatedAt: serverTimestamp()
    };

    setSavingPolicy(true);
    try {
      let savedViaWorker = false;
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        await saveWorkerPolicy(activeCfWorkerUrl, idToken, nextPolicyPayload);
        savedViaWorker = true;
      }

      if (savedViaWorker) {
        // Best-effort Firestore mirror (ignore 429 quota failures)
        setDoc(doc(db, 'app_settings', 'licensing'), firestoreStrictPayload).catch(() => {});
      } else {
        await setDoc(doc(db, 'app_settings', 'licensing'), firestoreStrictPayload);
      }

      setLicensePolicy(nextPolicyPayload);
      if (nextMode === 'PAID_MONTHLY' && !cleanUpi && !cleanLink) {
        showInfo(
          'PAID_MONTHLY activated! Please configure an Alias UPI ID or Gateway Link so users can view the QR code.',
          'Add UPI ID / Link'
        );
      } else {
        showSuccess(
          nextMode === 'FREE_FOR_ALL'
            ? `🟢 FREE_FOR_ALL activated${savedViaWorker ? ' (Cloudflare KV)' : ''} — 100% free for all workstations!`
            : `💳 PAID_MONTHLY (₹${safePrice} / ${safeDays} Days) activated${savedViaWorker ? ' (Cloudflare KV)' : ''}!`,
          'License Mode Saved'
        );
      }
    } catch (err: any) {
      setAuthNotice('Save License Policy Error: ' + (err?.message || 'Permission denied'));
      showError(err?.message || 'Failed to save license policy', 'Save Failed');
      if (!activeCfWorkerUrl) {
        handleFirestoreError(err, OperationType.WRITE, 'app_settings/licensing');
      }
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleActivatePcSubscription = async (pc: any, overrideDays?: number) => {
    if (!isVerifiedAdmin) {
      showError('Please sign in as Admin first.', 'Admin Auth Required');
      return;
    }
    const rawId = resolveExactPcId(pc.pcId || '');
    if (!rawId) {
      showError('Please enter a valid PC Machine ID (e.g. EVD-TS-MNCL-01).', 'PC ID Required');
      return;
    }
    const grantDays = Math.max(1, Math.min(3650, Math.floor(overrideDays || customActivateDays || licensePolicy.durationDays || 30)));
    setActivatingPcId(rawId);
    try {
      const existingRec = pcLicensesMap[rawId.toUpperCase()];
      const validUntilIso = computeRenewalExpiryIso(existingRec?.validUntilIso, grantDays);
      const nextRec: PcLicenseRecord = {
        pcId: rawId,
        pcName: String(pc.pcName || rawId || 'GP-OFFICE-PC').trim().slice(0, 128),
        planType: 'PAID_30_DAYS',
        status: 'ACTIVE',
        amountInr: Math.max(0, Math.min(10000, Number(licensePolicy.monthlyPriceInr || 10))),
        validUntilIso,
        paymentRef: `INR${licensePolicy.monthlyPriceInr || 10}-${grantDays}D-${new Date().toISOString().slice(0, 10)}`
      };

      let savedViaWorker = false;
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        await saveWorkerPcLicense(activeCfWorkerUrl, idToken, nextRec);
        savedViaWorker = true;
        setPcLicensesMap((prev) => ({ ...prev, [rawId.toUpperCase()]: nextRec }));
      }

      if (savedViaWorker) {
        setDoc(doc(db, 'pc_licenses', rawId), { ...nextRec, updatedAt: serverTimestamp() }).catch(() => {});
      } else if (!isLocalDev) {
        await setDoc(doc(db, 'pc_licenses', rawId), { ...nextRec, updatedAt: serverTimestamp() });
      }
      if (!savedViaWorker) {
        setPcLicensesMap((prev) => ({ ...prev, [rawId.toUpperCase()]: nextRec }));
      }

      setBypassPcIdInput('');
      setBypassPcNameInput('');
      showSuccess(`${pc.pcName || rawId} (${rawId}) activated with +${grantDays} days license${savedViaWorker ? ' (Cloudflare KV)' : ''}!`, 'License Activated');
    } catch (err: any) {
      setAuthNotice('License Activate Error: ' + (err?.message || 'Permission denied'));
      showError(err?.message || 'Failed to activate PC license', 'Activation Failed');
      if (!activeCfWorkerUrl) {
        handleFirestoreError(err, OperationType.WRITE, `pc_licenses/${rawId}`);
      }
    } finally {
      setActivatingPcId(null);
    }
  };

  const handleRevokePcSubscription = async (pc: any) => {
    if (!isVerifiedAdmin) {
      showError('Please sign in as Admin first.', 'Admin Auth Required');
      return;
    }
    const rawId = resolveExactPcId(pc.pcId || '');
    if (!rawId) return;
    setActivatingPcId(rawId);
    try {
      const nextRec: PcLicenseRecord = {
        pcId: rawId,
        pcName: String(pc.pcName || rawId || 'GP-OFFICE-PC').trim().slice(0, 128),
        planType: 'PAID_30_DAYS',
        status: 'REVOKED',
        amountInr: 0,
        validUntilIso: new Date(Date.now() - 60000).toISOString(),
        paymentRef: 'REVOKED_BY_ADMIN'
      };

      let savedViaWorker = false;
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        await saveWorkerPcLicense(activeCfWorkerUrl, idToken, nextRec);
        savedViaWorker = true;
        setPcLicensesMap((prev) => ({ ...prev, [rawId.toUpperCase()]: nextRec }));
      }

      if (savedViaWorker) {
        setDoc(doc(db, 'pc_licenses', rawId), { ...nextRec, updatedAt: serverTimestamp() }).catch(() => {});
      } else if (!isLocalDev) {
        await setDoc(doc(db, 'pc_licenses', rawId), { ...nextRec, updatedAt: serverTimestamp() });
      }
      if (!savedViaWorker) setPcLicensesMap((prev) => ({ ...prev, [rawId.toUpperCase()]: nextRec }));
      showInfo(`${pc.pcName || rawId} (${rawId}) subscription has been revoked.`, 'License Revoked');
    } catch (err: any) {
      setAuthNotice('Revoke License Error: ' + (err?.message || 'Permission denied'));
      showError(err?.message || 'Failed to revoke license', 'Revoke Failed');
      if (!activeCfWorkerUrl) {
        handleFirestoreError(err, OperationType.WRITE, `pc_licenses/${rawId}`);
      }
    } finally {
      setActivatingPcId(null);
    }
  };

  const handleSetPcFreeBypass = async (pcIdRaw: string, pcNameRaw: string, enableFree: boolean) => {
    if (!isVerifiedAdmin) {
      showError('Please sign in with Admin Google Account first.', 'Admin Auth Required');
      return;
    }
    const rawId = resolveExactPcId(pcIdRaw);
    if (!rawId) {
      showError('Please enter a valid PC Machine ID (e.g. EVD-TS-MNCL-01).', 'PC ID Required');
      return;
    }
    const safeName = String(pcNameRaw || rawId || 'GP-OFFICE-PC').trim().slice(0, 128);
    setActivatingPcId(rawId);
    try {
      const nextRec: PcLicenseRecord = enableFree
        ? {
            pcId: rawId,
            pcName: safeName,
            planType: 'FREE_ACCESS',
            status: 'ACTIVE',
            amountInr: 0,
            validUntilIso: '2099-12-31T23:59:59.000Z',
            paymentRef: 'ADMIN_FREE_BYPASS'
          }
        : {
            pcId: rawId,
            pcName: safeName,
            planType: 'PAID_30_DAYS',
            status: 'EXPIRED',
            amountInr: Math.max(0, Math.min(10000, Number(licensePolicy.monthlyPriceInr || 10))),
            validUntilIso: new Date(Date.now() - 60000).toISOString(),
            paymentRef: 'PAYMENT_REQUIRED_BY_ADMIN'
          };

      let savedViaWorker = false;
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        await saveWorkerPcLicense(activeCfWorkerUrl, idToken, nextRec);
        savedViaWorker = true;
        setPcLicensesMap((prev) => ({ ...prev, [rawId.toUpperCase()]: nextRec }));
      }

      if (savedViaWorker) {
        setDoc(doc(db, 'pc_licenses', rawId), { ...nextRec, updatedAt: serverTimestamp() }).catch(() => {});
      } else if (!isLocalDev) {
        await setDoc(doc(db, 'pc_licenses', rawId), { ...nextRec, updatedAt: serverTimestamp() });
      }
      if (!savedViaWorker) setPcLicensesMap((prev) => ({ ...prev, [rawId.toUpperCase()]: nextRec }));

      if (enableFree) {
        showSuccess(
          `🔓 Payment Mode turned OFF for ${safeName} (${rawId})${savedViaWorker ? ' (Cloudflare KV)' : ''} — Free PC granted!`,
          'PC Payment Mode OFF'
        );
      } else {
        showInfo(
          `💳 Standard Payment Mode restored for ${safeName} (${rawId}) (₹${licensePolicy.monthlyPriceInr}/Month).`,
          'PC Payment Mode ON'
        );
      }
      setBypassPcIdInput('');
      setBypassPcNameInput('');
    } catch (err: any) {
      setAuthNotice('Per-PC Override Error: ' + (err?.message || 'Permission denied'));
      showError(err?.message || 'Failed to update PC override', 'Update Failed');
      if (!activeCfWorkerUrl) {
        handleFirestoreError(err, OperationType.WRITE, `pc_licenses/${rawId}`);
      }
    } finally {
      setActivatingPcId(null);
    }
  };

  const handleApprovePaymentClaim = async (claim: PaymentClaimRecord) => {
    if (!isVerifiedAdmin) {
      showError('Please sign in with Admin Google Account first.', 'Admin Auth Required');
      return;
    }
    const cleanPcId = resolveExactPcId(claim.pcId || '');
    if (!cleanPcId || !claim.claimId) return;
    setReviewingClaimId(claim.claimId);
    try {
      const existingRec = pcLicensesMap[cleanPcId.toUpperCase()];
      const validUntilIso = computeRenewalExpiryIso(existingRec?.validUntilIso, licensePolicy.durationDays || 30);
      const approvedNote = `Verified UTR ${claim.utrNumber} by Admin on ${new Date().toLocaleDateString()}`.slice(0, 300);

      let savedViaWorker = false;
      if (activeCfWorkerUrl && firebaseUser) {
        try {
          const idToken = await firebaseUser.getIdToken();
          const reviewed = await reviewWorkerClaim(activeCfWorkerUrl, idToken, {
            claimId: claim.claimId,
            decision: 'APPROVED',
            utrNumber: claim.utrNumber,
            pcId: cleanPcId,
            pcName: String(claim.pcName || 'GP-OFFICE-PC').trim().slice(0, 128),
            operatorName: claim.operatorName,
            district: claim.district,
            state: claim.state,
            amountInr: Math.max(0, Math.min(10000, Number(claim.amountInr || licensePolicy.monthlyPriceInr || 10))),
            durationDays: licensePolicy.durationDays || 30,
            validUntilIso,
            note: approvedNote
          });
          savedViaWorker = true;
          setPaymentClaims((prev) => prev.map((c) => (c.claimId === claim.claimId ? reviewed.claim : c)));
          if (reviewed.pcLicense) {
            setPcLicensesMap((prev) => ({ ...prev, [cleanPcId.toUpperCase()]: reviewed.pcLicense! }));
          }
        } catch (workerErr) {
          // Fallback to direct Firestore write if Cloudflare Worker call fails
          savedViaWorker = false;
        }
      }

      // 🛠️ DEV MODE: localhost lo Firestore skip — state only update
      if (!isLocalDev) {
        await setDoc(
          doc(db, 'payment_claims', claim.claimId),
          { status: 'APPROVED', note: approvedNote, reviewedAt: serverTimestamp() },
          { merge: true }
        );
        await setDoc(doc(db, 'pc_licenses', cleanPcId), {
          pcId: cleanPcId,
          pcName: String(claim.pcName || 'GP-OFFICE-PC').trim().slice(0, 128),
          planType: 'PAID_30_DAYS',
          status: 'ACTIVE',
          amountInr: Math.max(0, Math.min(10000, Number(claim.amountInr || licensePolicy.monthlyPriceInr || 10))),
          validUntilIso,
          paymentRef: `UTR-${claim.utrNumber}`.slice(0, 128),
          updatedAt: serverTimestamp()
        });
      }

      setPaymentClaims((prev) => prev.map((c) => (c.claimId === claim.claimId ? { ...c, status: 'APPROVED', note: approvedNote } : c)));
      setPcLicensesMap((prev) => ({
        ...prev,
        [cleanPcId.toUpperCase()]: {
          pcId: cleanPcId,
          pcName: String(claim.pcName || 'GP-OFFICE-PC'),
          planType: 'PAID_30_DAYS',
          status: 'ACTIVE',
          amountInr: Number(claim.amountInr || licensePolicy.monthlyPriceInr || 10),
          validUntilIso,
          paymentRef: `UTR-${claim.utrNumber}`
        }
      }));

      showSuccess(
        `UTR ${claim.utrNumber} verified! ${claim.pcName} granted +${licensePolicy.durationDays || 30} days license.`,
        'Payment Claim Approved'
      );
    } catch (err: any) {
      setAuthNotice('Approve UTR Error: ' + (err?.message || 'Permission denied'));
      showError(err?.message || 'Failed to approve UTR claim', 'Approve Failed');
      handleFirestoreError(err, OperationType.WRITE, `payment_claims/${claim.claimId}`);
    } finally {
      setReviewingClaimId(null);
    }
  };

  const handleRejectPaymentClaim = async (claim: PaymentClaimRecord) => {
    if (!isVerifiedAdmin || !claim.claimId) return;
    setReviewingClaimId(claim.claimId);
    try {
      const rejectedNote = `Rejected (Duplicate / Unmatched UTR ${claim.utrNumber}) on ${new Date().toLocaleDateString()}`.slice(0, 300);
      let savedViaWorker = false;
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        const reviewed = await reviewWorkerClaim(activeCfWorkerUrl, idToken, {
          claimId: claim.claimId,
          decision: 'REJECTED',
          utrNumber: claim.utrNumber,
          pcId: claim.pcId,
          pcName: claim.pcName,
          note: rejectedNote
        });
        savedViaWorker = true;
        setPaymentClaims((prev) => prev.map((c) => (c.claimId === claim.claimId ? reviewed.claim : c)));
      }

      if (savedViaWorker) {
        setDoc(doc(db, 'payment_claims', claim.claimId), { status: 'REJECTED', note: rejectedNote }, { merge: true }).catch(() => {});
      } else if (!isLocalDev) {
        await setDoc(
          doc(db, 'payment_claims', claim.claimId),
          { status: 'REJECTED', note: rejectedNote },
          { merge: true }
        );
      }
      if (!savedViaWorker) {
        setPaymentClaims((prev) => prev.map((c) => (c.claimId === claim.claimId ? { ...c, status: 'REJECTED' as const, note: rejectedNote } : c)));
      }
      showInfo(`UTR ${claim.utrNumber} rejected.`, 'UTR Claim Rejected');
    } catch (err: any) {
      setAuthNotice('Reject UTR Error: ' + (err?.message || 'Permission denied'));
      showError(err?.message || 'Failed to reject UTR claim', 'Reject Failed');
      if (!activeCfWorkerUrl) {
        handleFirestoreError(err, OperationType.WRITE, `payment_claims/${claim.claimId}`);
      }
    } finally {
      setReviewingClaimId(null);
    }
  };

  const handleResetPcTrialLicense = async (pcIdRaw: string, pcNameRaw?: string) => {
    if (!isVerifiedAdmin) {
      showError('Please sign in with Admin Google Account first.', 'Admin Auth Required');
      return;
    }
    const rawId = resolveExactPcId(pcIdRaw);
    if (!rawId) {
      showError('Please enter a valid PC Machine ID (e.g. EVD-TS-MNCL-53).', 'PC ID Required');
      return;
    }
    const safeName = String(pcNameRaw || rawId).trim().slice(0, 128);
    setActivatingPcId(rawId);
    try {
      let resetMode: 'kv-deleted' | 'kv-reset-fallback' | 'firestore' = 'firestore';
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        const res = await resetWorkerPcLicense(activeCfWorkerUrl, idToken, rawId, safeName);
        resetMode = res.mode;
        if (res.mode === 'kv-deleted') {
          setPcLicensesMap((prev) => {
            const next = { ...prev };
            delete next[rawId.toUpperCase()];
            return next;
          });
        } else if (res.fallbackRecord) {
          setPcLicensesMap((prev) => ({ ...prev, [rawId.toUpperCase()]: res.fallbackRecord! }));
        }
        deleteDoc(doc(db, 'pc_licenses', rawId)).catch(() => {});
      } else {
        await deleteDoc(doc(db, 'pc_licenses', rawId));
        setPcLicensesMap((prev) => {
          const next = { ...prev };
          delete next[rawId.toUpperCase()];
          return next;
        });
      }

      setConfirmResetPc(null);
      setBypassPcIdInput('');
      setBypassPcNameInput('');

      if (resetMode === 'kv-reset-fallback') {
        showInfo(
          `🔄 ${safeName} (${rawId}) trial/license reset applied! To purge completely, deploy latest ubdtools Worker Code.`,
          'Trial PC Reset Applied'
        );
      } else {
        showSuccess(
          `🔄 ${safeName} (${rawId}) trial / custom license reset — now following default global policy!`,
          'Trial PC Reset Complete'
        );
      }
    } catch (err: any) {
      setAuthNotice('Reset Trial PC Error: ' + (err?.message || 'Permission denied'));
      showError(err?.message || 'Failed to reset trial PC license', 'Reset Failed');
      if (!activeCfWorkerUrl) {
        handleFirestoreError(err, OperationType.DELETE, `pc_licenses/${rawId}`);
      }
    } finally {
      setActivatingPcId(null);
    }
  };

  const handleResetAllPcOverrides = async () => {
    if (!isVerifiedAdmin) {
      showError('Please sign in with Admin Google Account first.', 'Admin Auth Required');
      return;
    }
    const entries = Object.values(pcLicensesMap) as PcLicenseRecord[];
    if (entries.length === 0) {
      setConfirmResetAllOverrides(false);
      return;
    }
    setResettingAllOverrides(true);
    try {
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        const res = await resetMultipleWorkerPcLicenses(
          activeCfWorkerUrl,
          idToken,
          entries.map((e) => ({ pcId: e.pcId, pcName: e.pcName }))
        );
        await Promise.all(entries.map((e) => deleteDoc(doc(db, 'pc_licenses', e.pcId)).catch(() => {})));
        if (res.mode === 'kv-deleted') {
          setPcLicensesMap({});
          showSuccess(`🔄 All ${res.count} trial/custom PC licenses reset!`, 'All Trial Overrides Reset');
        } else {
          await syncFromCloudflareWorker(activeCfWorkerUrl, false);
          showInfo(`🔄 ${res.count} PC licenses reset! Deploy latest Worker code for full KV cleanup.`, 'Trial Overrides Reset');
        }
      } else {
        await Promise.all(entries.map((e) => deleteDoc(doc(db, 'pc_licenses', e.pcId))));
        setPcLicensesMap({});
        showSuccess(`🔄 All ${entries.length} trial/custom PC licenses reset!`, 'All Trial Overrides Reset');
      }
      setConfirmResetAllOverrides(false);
    } catch (err: any) {
      showError(err?.message || 'Failed to reset all trial overrides', 'Bulk Reset Failed');
    } finally {
      setResettingAllOverrides(false);
    }
  };

  const handleDeletePaymentClaim = async (claim: PaymentClaimRecord) => {
    if (!isVerifiedAdmin || !claim.claimId) return;
    setDeletingClaimId(claim.claimId);
    try {
      let workerDeleted = false;
      if (activeCfWorkerUrl && firebaseUser) {
        const idToken = await firebaseUser.getIdToken();
        const res = await deleteWorkerClaim(activeCfWorkerUrl, idToken, claim.claimId);
        workerDeleted = res.supported;
        deleteDoc(doc(db, 'payment_claims', claim.claimId)).catch(() => {});
      } else {
        await deleteDoc(doc(db, 'payment_claims', claim.claimId));
        workerDeleted = true;
      }

      setPaymentClaims((prev) => prev.filter((c) => c.claimId !== claim.claimId));
      setConfirmDeleteClaim(null);
      if (activeCfWorkerUrl && !workerDeleted) {
        showInfo(
          `UTR ${claim.utrNumber} removed (Deploy updated ubdtools Worker to permanently remove from Cloudflare KV).`,
          'Claim Removed'
        );
      } else {
        showSuccess(`🗑️ UTR claim (${claim.utrNumber}) deleted.`, 'UTR Claim Deleted');
      }
    } catch (err: any) {
      showError(err?.message || 'Failed to delete UTR claim', 'Delete Failed');
    } finally {
      setDeletingClaimId(null);
    }
  };

  const hubStats = computePaymentHubStats(paymentClaims, pcLicensesMap);
  const { pendingClaimsCount, totalApprovedRevenueInr, activePaidPcsCount, expiringSoonPcsCount, freeBypassPcsCount } = hubStats;
  const filteredClaims = filterPaymentClaims(paymentClaims, claimStatusFilter, claimSearchFilter);

  const handleExportClaimsCsv = () => {
    const csv = buildPaymentsCsv(filteredClaims);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `EVedhika_Payment_Claims_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showSuccess(`${filteredClaims.length} payment claims downloaded as CSV!`, 'CSV Exported');
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 font-sans text-slate-100">
      {/* Dedicated Payment & Licensing Hub Header */}
      <div className="bg-gradient-to-r from-slate-900 via-emerald-950/50 to-slate-900 border border-emerald-500/30 rounded-3xl p-6 text-white shadow-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2 flex-wrap font-mono text-[10px] font-bold">
            <span className={`px-2.5 py-1 rounded border ${
              licensePolicy.mode === 'FREE_FOR_ALL'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
            }`}>
              {licensePolicy.mode === 'FREE_FOR_ALL'
                ? '🟢 CURRENT MODE: FREE FOR ALL'
                : `💳 CURRENT MODE: PAID (₹${licensePolicy.monthlyPriceInr}/${licensePolicy.durationDays}d)`}
            </span>
            {pendingClaimsCount > 0 && (
              <span className="bg-amber-500/20 text-amber-300 px-2.5 py-1 rounded border border-amber-500/30">
                ⏳ {pendingClaimsCount} Pending UTR Claims
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2.5">
            <CreditCard className="w-6 h-6 text-emerald-400" />
            <span>Payment &amp; License Hub</span>
          </h1>
          <p className="text-slate-400 text-xs sm:text-sm mt-1">
            Operator QR UPI Checkout, 12-Digit UTR Anti-Duplicate Queue, &amp; Per-PC Subscription Control.
          </p>
          {authNotice && (
            <div className="mt-2 text-xs text-amber-200 bg-amber-950/60 border border-amber-500/50 rounded-lg px-3 py-2 space-y-1">
              <div>{authNotice}</div>
              {/quota|resource-exhausted/i.test(authNotice) && (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a
                    href="https://console.firebase.google.com/project/e-vedhika-258f2/firestore/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/data?openUpgradeDialog=true"
                    target="_blank"
                    rel="noreferrer"
                    className="underline font-bold text-cyan-300 hover:text-cyan-200"
                  >
                    Open Firebase Console Upgrade Dialog
                  </a>
                  <a
                    href="https://firebase.google.com/pricing#cloud-firestore"
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-slate-300 hover:text-white"
                  >
                    Firestore Spark/Enterprise Quota Limits
                  </a>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {isVerifiedAdmin ? (
            <button
              type="button"
              onClick={handleAdminSignOut}
              className="bg-emerald-700/80 hover:bg-emerald-600 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              <span>Admin Authenticated ({firebaseUser?.email?.split('@')[0]})</span>
              <LogOut className="w-3.5 h-3.5 opacity-80" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleAdminGoogleSignIn}
              className="bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>🔐 Admin Google Sign-In (Manage Plans)</span>
            </button>
          )}
        </div>
      </div>

      {/* Dedicated 2-Tab Bar inside Payment Hub (Admin Controls first when in Admin Portal) */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3 font-mono text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {defaultSubTab === 'admin-controls' ? (
            <>
              <button
                type="button"
                onClick={() => setSubTab('admin-controls')}
                className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
                  subTab === 'admin-controls'
                    ? 'bg-cyan-600 text-white shadow-lg'
                    : 'bg-slate-900 text-cyan-300 hover:text-white border border-slate-800'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>
                  1. Admin License Plans, UTR Queue &amp; Per-PC Control
                  {pendingClaimsCount > 0 ? ` (${pendingClaimsCount})` : ''}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('qr-checkout')}
                className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
                  subTab === 'qr-checkout'
                    ? 'bg-emerald-600 text-white shadow-lg'
                    : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
                }`}
              >
                <QrCode className="w-4 h-4" />
                <span>2. Operator QR Payment &amp; UTR Checkout Preview</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setSubTab('qr-checkout')}
                className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
                  subTab === 'qr-checkout'
                    ? 'bg-emerald-600 text-white shadow-lg'
                    : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
                }`}
              >
                <QrCode className="w-4 h-4" />
                <span>1. Operator QR Payment &amp; UTR Checkout</span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('admin-controls')}
                className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
                  subTab === 'admin-controls'
                    ? 'bg-cyan-600 text-white shadow-lg'
                    : 'bg-slate-900 text-cyan-300 hover:text-white border border-slate-800'
                }`}
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>
                  2. Admin License Plans, UTR Queue &amp; Per-PC Control
                  {pendingClaimsCount > 0 ? ` (${pendingClaimsCount})` : ''}
                </span>
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            navigator.clipboard.writeText('https://rakeshkumardhawan.github.io/UBDTOOLS/pay-checkout?pay=1');
            showInfo('Operator Checkout Link copied!', 'Checkout Link Copied');
          }}
          className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
        >
          <Copy className="w-3.5 h-3.5" />
          <span>Copy Operator Pay Link</span>
        </button>
      </div>

      {/* Sub-Tab 1: Operator QR Payment Checkout */}
      {subTab === 'qr-checkout' && <PublicPaymentCheckout />}

      {/* Sub-Tab 2: Admin Licensing Plan, UTR Claims & Per-PC Overrides */}
      {subTab === 'admin-controls' && (
        <div className="space-y-6 font-mono text-xs">
          {/* Quick Payment Mode & License Metrics Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="text-[10px] text-slate-400 font-bold">GLOBAL MODE</div>
              <div className={`text-sm font-black mt-1 ${licensePolicy.mode === 'PAID_MONTHLY' ? 'text-amber-300' : 'text-emerald-300'}`}>
                {licensePolicy.mode === 'PAID_MONTHLY' ? `PAID (₹${licensePolicy.monthlyPriceInr}/${licensePolicy.durationDays}d)` : 'FREE FOR ALL'}
              </div>
            </div>
            <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl p-4">
              <div className="text-[10px] text-emerald-300 font-bold">TOTAL REVENUE</div>
              <div className="text-xl font-black text-emerald-400 mt-1">₹{totalApprovedRevenueInr}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="text-[10px] text-slate-400 font-bold">PENDING UTR</div>
              <div className="text-xl font-black text-amber-400 mt-1">{pendingClaimsCount}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="text-[10px] text-slate-400 font-bold">ACTIVE PAID PCs</div>
              <div className="text-xl font-black text-cyan-400 mt-1">{activePaidPcsCount}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="text-[10px] text-slate-400 font-bold">EXPIRING (&le;5d)</div>
              <div className={`text-xl font-black mt-1 ${expiringSoonPcsCount > 0 ? 'text-rose-400' : 'text-slate-300'}`}>{expiringSoonPcsCount}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
              <div className="text-[10px] text-slate-400 font-bold">FREE BYPASS PCs</div>
              <div className="text-xl font-black text-violet-300 mt-1">{freeBypassPcsCount}</div>
            </div>
          </div>
          {!isVerifiedAdmin && (
            <div className="bg-amber-950/40 border border-amber-500/40 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 font-sans">
              <div className="text-xs text-amber-200">
                <strong className="text-white block">🔐 Admin Authentication Required</strong>
                <span>Sign in with Admin Google Account to change licensing plans, approve UTR claims, or manage Free PC bypasses.</span>
              </div>
              <button
                type="button"
                onClick={handleAdminGoogleSignIn}
                className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-xl font-mono text-xs font-bold shrink-0 cursor-pointer"
              >
                🔐 Sign In with Admin Google
              </button>
            </div>
          )}

          {/* Cloudflare Worker (ubdtools) Zero-Quota License Engine */}
          <div className="bg-slate-900 border border-orange-500/35 rounded-2xl p-4 space-y-3 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Cloud className="w-5 h-5 text-orange-400 shrink-0" />
                <h2 className="text-xs font-black text-white uppercase tracking-wide">
                  Cloudflare Worker (ubdtools)
                </h2>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                    cfWorkerStatus === 'connected'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : cfWorkerStatus === 'kv-missing'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : cfWorkerStatus === 'error'
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : 'bg-slate-800 text-slate-300 border-slate-700'
                  }`}
                >
                  {cfWorkerStatus === 'connected'
                    ? 'KV ACTIVE (100K/DAY)'
                    : cfWorkerStatus === 'kv-missing'
                      ? 'BIND KV'
                      : cfWorkerStatus === 'error'
                        ? 'ERROR'
                        : 'READY'}
                </span>
                {cfWorkerMessage && (
                  <span className="text-[11px] text-slate-300 font-sans hidden md:inline truncate max-w-xs">{cfWorkerMessage}</span>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {activeCfWorkerUrl && isVerifiedAdmin && (
                  <button
                    type="button"
                    disabled={cfSyncing}
                    onClick={() => syncFromCloudflareWorker(activeCfWorkerUrl, true)}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-cyan-700 text-cyan-300 hover:text-white border border-slate-700 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3 h-3 ${cfSyncing ? 'animate-spin' : ''}`} />
                    <span>{cfSyncing ? 'Syncing...' : 'Sync KV'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowCfWorkerSettings((p) => !p)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-orange-300 border border-orange-500/40 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{showCfWorkerSettings ? 'Close' : 'Worker Settings'}</span>
                </button>
              </div>
            </div>

            {showCfWorkerSettings && (
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <p className="text-slate-400 text-[11px] font-sans">
                  Connect <strong className="text-orange-300">ubdtools</strong> Cloudflare Worker + <strong className="text-cyan-300">UBD_LICENSES</strong> KV for 100,000 free operations/day to avoid Firebase 429 quota limits.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyCloudflareWorkerCode}
                    className="px-3 py-1.5 rounded-xl bg-orange-600 hover:bg-orange-500 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Worker Code</span>
                  </button>
                  <a
                    href={CLOUDFLARE_WORKER_DASHBOARD_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-orange-300 border border-slate-700 text-[11px] font-bold flex items-center gap-1.5 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Open Dashboard</span>
                  </a>
                </div>
                <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2">
                  <input
                    type="text"
                    value={cfWorkerUrlInput}
                    onChange={(e) => setCfWorkerUrlInput(e.target.value)}
                    placeholder="https://ubdtools.<your-subdomain>.workers.dev"
                    className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-orange-200 font-mono placeholder-slate-500 focus:outline-none focus:border-orange-400"
                  />
                  <button
                    type="button"
                    disabled={cfWorkerStatus === 'testing'}
                    onClick={handleTestAndSaveCloudflareWorker}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition disabled:opacity-50 shrink-0"
                  >
                    {cfWorkerStatus === 'testing' ? 'Testing...' : 'Test & Connect Worker'}
                  </button>
                  {activeCfWorkerUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        saveCloudflareWorkerUrl('');
                        setActiveCfWorkerUrl('');
                        setCfWorkerUrlInput('');
                        setCfWorkerStatus('idle');
                        setCfWorkerMessage('');
                        showInfo('Cloudflare Worker URL removed (Firestore Fallback Active).', 'Worker Cleared');
                      }}
                      className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer shrink-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Live Telegram Bot Token & Username Configuration Card */}
          <div id="admin-telegram-bot-settings" className="bg-slate-900 border border-sky-500/35 rounded-2xl p-4 space-y-3 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <Bot className="w-5 h-5 text-sky-400 shrink-0" />
                <h2 className="text-xs font-black text-white uppercase tracking-wide">
                  Telegram Bot Manager
                </h2>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  BOT: @{tgBotUsernameInput.replace(/^@/, '') || 'UBD_ins_bot'}
                </span>
                <span className="text-[11px] text-slate-400 font-mono hidden md:inline">Chat: {tgChatIdInput || '431228008'}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={testingTgConfig}
                  onClick={async () => {
                    const cleanTok = tgBotTokenInput.trim();
                    const cleanUsr = tgBotUsernameInput.trim().replace(/^@/, '') || 'UBD_ins_bot';
                    const cleanChat = tgChatIdInput.trim() || '431228008';
                    if (!cleanTok) {
                      setShowTelegramSettings(true);
                      showError('Please enter a valid Telegram Bot Token first.', 'Bot Token Required');
                      return;
                    }
                    setTestingTgConfig(true);
                    setTgStatusBanner(null);
                    try {
                      let resp: any = null;
                      let data: any = null;

                      // 1. Prefer local server proxy to keep Bot Token hidden from client network inspection
                      try {
                        resp = await fetch('/api/telegram-notify', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            botToken: cleanTok,
                            chatId: cleanChat,
                            message: `🤖 <b>E-VEDHIKA TELEGRAM BOT LIVE TEST</b>\n━━━━━━━━━━━━━━━━━━━━━━\n✅ <b>Active Bot:</b> @${cleanUsr}\n🆔 <b>Chat ID:</b> <code>${cleanChat}</code>\n🕒 <b>Time:</b> ${new Date().toLocaleString()}\n━━━━━━━━━━━━━━━━━━━━━━\n<i>Live test from Admin Portal successful!</i>`
                          })
                        });
                        data = await resp.json().catch(() => ({}));
                      } catch {
                        // Fallback to direct fetch only if server proxy is unavailable
                        resp = await fetch(`https://api.telegram.org/bot${cleanTok}/sendMessage`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            chat_id: cleanChat,
                            parse_mode: 'HTML',
                            text: `🤖 <b>E-VEDHIKA TELEGRAM BOT LIVE TEST</b>\n━━━━━━━━━━━━━━━━━━━━━━\n✅ <b>Active Bot:</b> @${cleanUsr}\n🆔 <b>Chat ID:</b> <code>${cleanChat}</code>\n🕒 <b>Time:</b> ${new Date().toLocaleString()}\n━━━━━━━━━━━━━━━━━━━━━━\n<i>Live test from Admin Portal successful!</i>`
                          })
                        });
                        data = await resp.json().catch(() => ({}));
                      }

                      if ((resp?.ok && data?.ok) || data?.success) {
                        setTgStatusBanner({ type: 'success', text: `Test message delivered successfully to @${cleanUsr} (Chat ID: ${cleanChat})!` });
                        showSuccess(`Test delivered to @${cleanUsr}!`, 'Telegram Test Sent');
                      } else {
                        const desc = data?.description || data?.error || 'Unauthorized';
                        const isUnauthorized = String(desc).toLowerCase().includes('unauthorized') || resp?.status === 401;

                        if (isUnauthorized) {
                          setShowTelegramSettings(true);
                          setTgStatusBanner({
                            type: 'error',
                            text: `Bot Token Expired or Unauthorized (401). Please copy your active Bot Token from @BotFather on Telegram, paste it into Bot Settings below, and click Save.`
                          });
                          showError('Telegram Bot Token is Invalid / Expired (401 Unauthorized). Update it in Bot Settings below.', 'Telegram Unauthorized');
                        } else {
                          setTgStatusBanner({ type: 'error', text: `Failed: ${desc}` });
                          showError(desc || 'Failed to send test message', 'Telegram Error');
                        }
                      }
                    } catch (err: any) {
                      setTgStatusBanner({ type: 'error', text: err?.message || 'Network error' });
                    } finally {
                      setTestingTgConfig(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-sky-700 text-sky-300 hover:text-white border border-slate-700 text-[11px] font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition"
                >
                  <Send className="w-3 h-3" />
                  <span>{testingTgConfig ? 'Testing...' : 'Test Bot'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowTelegramSettings((p) => !p)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-500/40 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{showTelegramSettings ? 'Close' : 'Bot Settings'}</span>
                </button>
              </div>
            </div>

            {tgStatusBanner && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-sans font-bold flex items-center gap-2 border ${
                  tgStatusBanner.type === 'success'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-200'
                }`}
              >
                {tgStatusBanner.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{tgStatusBanner.text}</span>
              </div>
            )}

            {showTelegramSettings && (
              <div className="pt-3 border-t border-slate-800 space-y-3">
                <div className="bg-sky-950/40 border border-sky-500/30 rounded-xl p-3 text-[11px] text-sky-200 font-sans leading-relaxed">
                  <strong>💡 How to configure your Telegram Bot:</strong>
                  <ol className="list-decimal list-inside mt-1 space-y-0.5 text-slate-300">
                    <li>Open Telegram and search for <b>@BotFather</b>.</li>
                    <li>Send <code>/mybots</code>, choose your bot, and tap <b>API Token</b>.</li>
                    <li>Paste your token below into <b>BOT TOKEN</b> and click <b>Save Bot</b>.</li>
                  </ol>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-3">
                    <label className="block text-[10px] text-slate-400 font-bold mb-1">BOT USERNAME</label>
                    <input
                      type="text"
                      value={tgBotUsernameInput}
                      onChange={(e) => setTgBotUsernameInput(e.target.value)}
                      placeholder="@UBD_ins_bot"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-sky-300 font-mono focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div className="md:col-span-5">
                    <label className="block text-[10px] text-slate-400 font-bold mb-1">
                      <span className="inline-flex items-center gap-1">
                        <Key className="w-3 h-3 text-sky-400" />
                        <span>BOT TOKEN (Masked &amp; Secure)</span>
                      </span>
                    </label>
                    <input
                      type="password"
                      value={tgBotTokenInput}
                      onChange={(e) => setTgBotTokenInput(e.target.value)}
                      placeholder="•••••••••••••••••••••••••••••••••••••••••••••••••"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-emerald-300 font-mono focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-[10px] text-slate-400 font-bold mb-1">CHAT ID</label>
                    <input
                      type="text"
                      value={tgChatIdInput}
                      onChange={(e) => setTgChatIdInput(e.target.value)}
                      placeholder="431228008"
                      className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-sky-400"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <button
                      type="button"
                      disabled={savingTgConfig}
                      onClick={async () => {
                        const cleanTok = tgBotTokenInput.trim();
                        let cleanUsr = tgBotUsernameInput.trim().replace(/^@/, '') || 'UBD_ins_bot';
                        const cleanChat = tgChatIdInput.trim() || '431228008';
                        if (!cleanTok || !cleanTok.includes(':')) {
                          setTgStatusBanner({ type: 'error', text: 'Please enter a valid Telegram Bot Token containing a colon (:).' });
                          showError('Invalid Telegram Bot Token format', 'Bot Token Required');
                          return;
                        }
                        setSavingTgConfig(true);
                        setTgStatusBanner(null);
                        try {
                          // Best-effort live verify with Telegram Bot API (catches CORS / ISP blocks gracefully)
                          try {
                            const meResp = await fetch(`https://api.telegram.org/bot${cleanTok}/getMe`);
                            if (meResp.ok) {
                              const meData = await meResp.json().catch(() => ({}));
                              if (meData?.ok && meData?.result?.username) {
                                cleanUsr = String(meData.result.username).replace(/^@/, '');
                                setTgBotUsernameInput(`@${cleanUsr}`);
                              }
                            }
                          } catch (tgNetErr) {
                            console.warn('Direct Telegram getMe note (CORS / Indian ISP block):', tgNetErr);
                          }

                          // 1. Save to LocalStorage immediately
                          saveLocalTelegramConfig({ botToken: cleanTok, botUsername: cleanUsr, chatId: cleanChat });

                          // 2. Mirror to Local Express server if available
                          fetch('/api/telegram-config', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ botToken: cleanTok, botUsername: cleanUsr, chatId: cleanChat, autoNotifyOnTelemetry: true })
                          }).catch(() => {});

                          // 3. Save to Firestore app_settings (telegram & licensing)
                          try {
                            await setDoc(doc(db, 'app_settings', 'telegram'), {
                              botToken: cleanTok,
                              botUsername: cleanUsr,
                              chatId: cleanChat,
                              updatedAt: serverTimestamp()
                            }, { merge: true });
                          } catch (fsErr) {
                            console.warn('Firestore telegram save note:', fsErr);
                          }

                          try {
                            await setDoc(doc(db, 'app_settings', 'licensing'), {
                              telegramBotToken: cleanTok,
                              telegramBotUsername: cleanUsr,
                              telegramChatId: cleanChat,
                              updatedAt: serverTimestamp()
                            }, { merge: true });
                          } catch (fsErr) {
                            console.warn('Firestore licensing telegram save note:', fsErr);
                          }

                          const updatedPolicy: LicensePolicyConfig = {
                            ...licensePolicy,
                            telegramBotToken: cleanTok,
                            telegramBotUsername: cleanUsr,
                            telegramChatId: cleanChat
                          };
                          setLicensePolicy(updatedPolicy);

                          if (activeCfWorkerUrl && firebaseUser) {
                            try {
                              const idToken = await firebaseUser.getIdToken();
                              await saveWorkerPolicy(activeCfWorkerUrl, idToken, updatedPolicy);
                            } catch {}
                          }

                          setTgStatusBanner({ type: 'success', text: `Telegram Bot (@${cleanUsr}) token saved successfully!` });
                          showSuccess(`Telegram Bot @${cleanUsr} Saved!`, 'Telegram Bot Updated');
                        } catch (err: any) {
                          setTgStatusBanner({ type: 'error', text: err?.message || 'Failed to save' });
                          showError(err?.message || 'Failed to save Telegram Bot config', 'Save Error');
                        } finally {
                          setSavingTgConfig(false);
                        }
                      }}
                      className="w-full bg-sky-600 hover:bg-sky-500 text-white font-bold px-3 py-2 rounded-xl cursor-pointer transition disabled:opacity-50 text-center text-xs"
                    >
                      {savingTgConfig ? 'Saving...' : '💾 Save Bot'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5 shadow-xl">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-black text-white flex items-center gap-2">
                  <CreditCard className="w-5 h-5 text-emerald-400" />
                  <span>APP LICENSING CONTROL — FREE NOW &amp; ₹{licensePolicy.monthlyPriceInr}/MONTH SUBSCRIPTION</span>
                </h2>
                <p className="text-slate-400 text-[11px] mt-1 font-sans">
                  {licensePolicy.mode === 'PAID_MONTHLY' ? (
                    <>
                      Currently <strong className="text-amber-300">PAID_MONTHLY (₹{licensePolicy.monthlyPriceInr} / {licensePolicy.durationDays} Days)</strong> is ACTIVE. Workstations without an active license or Free Bypass will require subscription.
                    </>
                  ) : (
                    <>
                      Currently <strong className="text-emerald-300">FREE_FOR_ALL</strong> mode is ACTIVE — running 100% free for all Panchayat workstations. Switch to <strong className="text-amber-300">PAID_MONTHLY</strong> to enforce subscription checks.
                    </>
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={savingPolicy}
                  onClick={() => handleSaveLicensePolicy('FREE_FOR_ALL')}
                  className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer ${
                    licensePolicy.mode === 'FREE_FOR_ALL'
                      ? 'bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-400/50'
                      : 'bg-slate-800 text-slate-300 hover:bg-emerald-700 hover:text-white'
                  }`}
                >
                  {licensePolicy.mode === 'FREE_FOR_ALL' ? '🟢 FREE FOR ALL (Active Now)' : '🟢 Switch to FREE FOR ALL'}
                </button>
                <button
                  type="button"
                  disabled={savingPolicy}
                  onClick={() => handleSaveLicensePolicy('PAID_MONTHLY')}
                  className={`px-4 py-2 rounded-xl font-bold transition cursor-pointer ${
                    licensePolicy.mode === 'PAID_MONTHLY'
                      ? 'bg-amber-600 text-white shadow-lg ring-2 ring-amber-400/50'
                      : 'bg-slate-800 text-slate-300 hover:bg-amber-600 hover:text-white'
                  }`}
                >
                  {licensePolicy.mode === 'PAID_MONTHLY'
                    ? `💳 PAID MODE ₹${licensePolicy.monthlyPriceInr}/${licensePolicy.durationDays}d (Active Now)`
                    : `💳 ENABLE ₹${licensePolicy.monthlyPriceInr}/${licensePolicy.durationDays}d PAID MODE`}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-[10px] text-slate-400 font-bold mb-1">MONTHLY FEE (₹ INR)</label>
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={licensePolicy.monthlyPriceInr}
                  onChange={(e) => setLicensePolicy((p) => ({ ...p, monthlyPriceInr: Number(e.target.value) }))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 font-bold mb-1">VALIDITY (DAYS)</label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={licensePolicy.durationDays}
                  onChange={(e) => setLicensePolicy((p) => ({ ...p, durationDays: Number(e.target.value) }))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 font-bold mb-1">ALIAS / MERCHANT UPI ID (NO PHONE #)</label>
                <input
                  type="text"
                  placeholder="evedhika.ubd@okaxis (NOT mobile#)"
                  value={licensePolicy.upiId}
                  onChange={(e) => setLicensePolicy((p) => ({ ...p, upiId: e.target.value }))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-cyan-300"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  disabled={savingPolicy}
                  onClick={() => handleSaveLicensePolicy()}
                  className="w-full bg-cyan-600 hover:bg-cyan-500 text-white font-bold px-4 py-2 rounded-xl cursor-pointer transition disabled:opacity-50"
                >
                  {savingPolicy ? 'Saving...' : '💾 Save Plan Settings'}
                </button>
              </div>
            </div>

            {detectPhoneExposedInUpi(licensePolicy.upiId) && (
              <div className="bg-rose-500/15 border border-rose-500/40 rounded-2xl p-3.5 text-rose-200 font-sans text-xs">
                <strong>⚠️ Notice (Phone Number Visible):</strong> Your UPI ID appears to contain a 10-digit mobile number. Consider using a dedicated business/alias UPI ID.
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              <div className="lg:col-span-2 space-y-4">
                <div>
                  <label className="block text-[10px] text-slate-400 font-bold mb-1">
                    PAYMENT GATEWAY OPTION (RAZORPAY / CASHFREE / INSTAMOJO — OPTIONAL)
                  </label>
                  <input
                    type="text"
                    placeholder="Optional Payment Gateway Reference"
                    value={licensePolicy.paymentLinkUrl || ''}
                    onChange={(e) => setLicensePolicy((p) => ({ ...p, paymentLinkUrl: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-violet-300"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 font-bold mb-1">OPERATOR PAYMENT NOTE (SHOWN WHEN PAID MODE IS ON)</label>
                  <input
                    type="text"
                    value={licensePolicy.paymentNote}
                    onChange={(e) => setLicensePolicy((p) => ({ ...p, paymentNote: e.target.value }))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-slate-200 font-sans"
                  />
                </div>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col items-center text-center space-y-2.5">
                <div className="text-[10px] font-bold text-cyan-300 uppercase">Live UPI QR Preview</div>
                {licensePolicy.upiId.trim() ? (
                  <div className="bg-white p-2.5 rounded-xl">
                    <QRCodeSVG
                      value={buildUpiPaymentUri(licensePolicy.upiId.trim(), licensePolicy.monthlyPriceInr)}
                      size={128}
                      level="M"
                    />
                  </div>
                ) : licensePolicy.paymentLinkUrl && /^https?:\/\//i.test(licensePolicy.paymentLinkUrl.trim()) ? (
                  <div className="bg-white p-2.5 rounded-xl">
                    <QRCodeSVG
                      value={licensePolicy.paymentLinkUrl.trim()}
                      size={128}
                      level="M"
                    />
                  </div>
                ) : licensePolicy.mode === 'PAID_MONTHLY' ? (
                  <div className="w-36 min-h-32 rounded-xl border border-amber-500/50 bg-amber-500/10 flex items-center justify-center p-2.5 text-[10px] text-amber-200 font-sans">
                    ⚠️ Paid Mode is active! Save an Alias UPI ID or Gateway Link so operators can view the QR code.
                  </div>
                ) : (
                  <div className="w-32 h-32 rounded-xl border border-dashed border-slate-700 flex items-center justify-center p-2 text-[10px] text-slate-500 font-sans">
                    QR code will preview here once an Alias UPI ID is saved
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-800 space-y-3">
              <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
                <div>
                  <h3 className="text-sm font-black text-white uppercase">
                    UPI PAYMENT CLAIMS &amp; ANTI-DUPLICATE QUEUE ({pendingClaimsCount} PENDING)
                  </h3>
                  <p className="text-[11px] text-slate-400 font-sans mt-0.5">
                    Each UTR number is recorded uniquely. Once verified with your PhonePe / GPay transactions, click Approve.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {pendingClaimsCount > 0 && !confirmBulkApprove && (
                    <button
                      type="button"
                      onClick={() => setConfirmBulkApprove(true)}
                      className="px-3 py-1.5 rounded-lg text-[10px] font-bold bg-amber-600 hover:bg-amber-500 text-white cursor-pointer transition flex items-center gap-1 mr-1"
                    >
                      <span>Bulk Approve All ({pendingClaimsCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleExportClaimsCsv}
                    className="px-2.5 py-1.5 rounded-lg text-[10px] font-bold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 cursor-pointer transition flex items-center gap-1 mr-1"
                  >
                    <Download className="w-3 h-3" />
                    <span>Export CSV</span>
                  </button>
                  {(['ALL', 'PENDING', 'APPROVED', 'REJECTED'] as const).map((statusKey) => (
                    <button
                      key={statusKey}
                      type="button"
                      onClick={() => setClaimStatusFilter(statusKey)}
                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer transition ${
                        claimStatusFilter === statusKey
                          ? 'bg-cyan-600 text-white'
                          : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-white'
                      }`}
                    >
                      {statusKey}
                    </button>
                  ))}
                </div>
              </div>

              {confirmBulkApprove && pendingClaimsCount > 0 && (
                <div className="bg-amber-950/60 border border-amber-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs text-amber-200 font-sans">
                    Approve all <strong>{pendingClaimsCount}</strong> pending UTR claims at once?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={bulkApproving}
                      onClick={async () => {
                        setBulkApproving(true);
                        const pending = paymentClaims.filter((c) => c.status === 'PENDING');
                        for (const claim of pending) {
                          try {
                            await handleApprovePaymentClaim(claim);
                          } catch {}
                        }
                        setBulkApproving(false);
                        setConfirmBulkApprove(false);
                        showSuccess(`Approved all ${pending.length} pending claims!`, 'Bulk Approve Complete');
                      }}
                      className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {bulkApproving ? 'Approving...' : `Confirm Approve (${pendingClaimsCount})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkApprove(false)}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {confirmDeleteClaim && (
                <div className="bg-rose-950/60 border border-rose-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs text-rose-200 font-sans">
                    Delete UTR claim <strong className="font-mono text-white">{confirmDeleteClaim.utrNumber}</strong> ({confirmDeleteClaim.pcName}) permanently?
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={deletingClaimId === confirmDeleteClaim.claimId}
                      onClick={() => handleDeletePaymentClaim(confirmDeleteClaim)}
                      className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {deletingClaimId === confirmDeleteClaim.claimId ? 'Deleting...' : 'Confirm Delete UTR'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteClaim(null)}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="relative max-w-md">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search UTR claims"
                  value={claimSearchFilter}
                  onChange={(e) => setClaimSearchFilter(e.target.value)}
                  placeholder="Search UTR number, PC ID, Operator, District..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] border-b border-slate-800">
                  <tr>
                    <th className="p-3.5">UTR / REF NUMBER</th>
                    <th className="p-3.5">PC NAME &amp; MACHINE ID</th>
                    <th className="p-3.5">OPERATOR &amp; DISTRICT</th>
                    <th className="p-3.5">AMOUNT &amp; DUPLICATE CHECK</th>
                    <th className="p-3.5">STATUS</th>
                    <th className="p-3.5">ADMIN ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {filteredClaims.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400 font-sans">
                        No payment claims found in the selected filter. Submitted 12-digit UTR claims will appear here.
                      </td>
                    </tr>
                  ) : (
                    filteredClaims.map((claim) => {
                      const samePcOthers = paymentClaims.filter(
                        (other) =>
                          other.claimId !== claim.claimId &&
                          String(other.pcId || '').toUpperCase() === String(claim.pcId || '').toUpperCase() &&
                          other.status !== 'REJECTED'
                      );
                      const dupInfo = inspectPaymentClaimDuplicate(
                        paymentClaims.filter((o) => o.claimId !== claim.claimId),
                        claim.utrNumber,
                        claim.pcId
                      );
                      return (
                        <tr key={claim.claimId} className="hover:bg-slate-800/40 transition">
                          <td className="p-3.5">
                            <div className="font-bold text-amber-300">{claim.utrNumber}</div>
                            <div className="text-[10px] text-slate-400">
                              {claim.createdAtIso ? new Date(claim.createdAtIso).toLocaleString() : 'Live'}
                            </div>
                          </td>
                          <td className="p-3.5">
                            <div className="font-bold text-white">{claim.pcName}</div>
                            <div className="text-[10px] text-cyan-400">{claim.pcId}</div>
                          </td>
                          <td className="p-3.5">
                            <div className="text-slate-200">{claim.operatorName || 'Operator'}</div>
                            <div className="text-[10px] text-slate-400">
                              {claim.district || ''} {claim.state ? `(${claim.state})` : ''}
                            </div>
                          </td>
                          <td className="p-3.5">
                            <div className="font-bold text-emerald-300">₹{claim.amountInr}</div>
                            {(samePcOthers.length > 0 || dupInfo.isExactUtrDuplicate) && (
                              <div className="text-[10px] text-amber-400 font-sans mt-0.5">
                                ⚠️ Duplicate Check: This PC already has {samePcOthers.length} other claim(s)
                              </div>
                            )}
                          </td>
                          <td className="p-3.5">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                                claim.status === 'APPROVED'
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : claim.status === 'REJECTED'
                                    ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                              }`}
                            >
                              {claim.status}
                            </span>
                          </td>
                          <td className="p-3.5 flex flex-wrap items-center gap-2">
                            {claim.status === 'PENDING' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={reviewingClaimId === claim.claimId}
                                  onClick={() => handleApprovePaymentClaim(claim)}
                                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  ✅ Approve UTR &amp; +{licensePolicy.durationDays}d
                                </button>
                                <button
                                  type="button"
                                  disabled={reviewingClaimId === claim.claimId}
                                  onClick={() => handleRejectPaymentClaim(claim)}
                                  className="bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  🚫 Reject
                                </button>
                              </>
                            ) : (
                              <span className="text-[10px] text-slate-400 font-sans">{claim.note || claim.status}</span>
                            )}
                            <button
                              type="button"
                              aria-label={`Delete UTR claim ${claim.utrNumber}`}
                              disabled={deletingClaimId === claim.claimId}
                              onClick={() => setConfirmDeleteClaim(claim)}
                              className="bg-slate-800 hover:bg-rose-700 text-rose-300 hover:text-white px-2 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                              title="Delete test or unnecessary UTR claim"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
            <div className="p-4 border-b border-slate-800 space-y-3">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                <div>
                  <h3 className="text-sm font-black text-white uppercase">
                    🖥️ PER-PC SUBSCRIPTION &amp; ADMIN FREE-BYPASS MANAGER (₹{licensePolicy.monthlyPriceInr} / {licensePolicy.durationDays} DAYS)
                  </h3>
                  <p className="text-[11px] text-slate-400 font-sans mt-0.5">
                    Assign <strong>"🔓 Payment OFF (Free PC)"</strong> to whitelist any PC, or click <strong>"🔄 Reset Trial"</strong> to restore default policy.
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {Object.keys(pcLicensesMap).length > 0 && !confirmResetAllOverrides && (
                    <button
                      type="button"
                      onClick={() => setConfirmResetAllOverrides(true)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/40 text-[10px] font-bold cursor-pointer inline-flex items-center gap-1.5 transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset All Trial Overrides ({Object.keys(pcLicensesMap).length})</span>
                    </button>
                  )}
                  <span className="text-[11px] text-emerald-400 font-bold">Per-PC Payment Override Ready</span>
                </div>
              </div>

              {confirmResetAllOverrides && Object.keys(pcLicensesMap).length > 0 && (
                <div className="bg-amber-950/60 border border-amber-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs text-amber-200 font-sans">
                    Reset all <strong>{Object.keys(pcLicensesMap).length}</strong> custom PC license records? All PCs will revert to the global policy.
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={resettingAllOverrides}
                      onClick={handleResetAllPcOverrides}
                      className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {resettingAllOverrides ? 'Resetting...' : `Confirm Reset All (${Object.keys(pcLicensesMap).length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetAllOverrides(false)}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {confirmResetPc && (
                <div className="bg-amber-950/60 border border-amber-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs text-amber-200 font-sans">
                    Reset license for <strong className="font-mono text-white">{confirmResetPc.pcName} ({confirmResetPc.pcId})</strong>? This clears any Free PC or custom override.
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={activatingPcId === confirmResetPc.pcId}
                      onClick={() => handleResetPcTrialLicense(confirmResetPc.pcId, confirmResetPc.pcName)}
                      className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                    >
                      {activatingPcId === confirmResetPc.pcId ? 'Resetting...' : 'Confirm Reset Trial'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetPc(null)}
                      className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Row 1: Quick PC License Controls */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
                <div className="text-[11px] font-bold text-cyan-300 shrink-0">
                  PC ID Control:
                </div>
                <input
                  type="text"
                  aria-label="PC Machine ID"
                  placeholder="PC Machine ID (e.g. EVD-TS-MNCL-01)"
                  value={bypassPcIdInput}
                  onChange={(e) => setBypassPcIdInput(e.target.value)}
                  className="w-48 sm:w-56 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-emerald-300 font-mono"
                />
                <input
                  type="text"
                  aria-label="PC Name or Office Name"
                  placeholder="PC Name / Office Name (Optional)"
                  value={bypassPcNameInput}
                  onChange={(e) => setBypassPcNameInput(e.target.value)}
                  className="w-48 sm:w-56 bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                />
                <select
                  aria-label="Subscription Duration Preset"
                  value={customActivateDays}
                  onChange={(e) => setCustomActivateDays(Number(e.target.value) || 30)}
                  className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 font-bold shrink-0"
                >
                  <option value={30}>+30 Days (1 Mo)</option>
                  <option value={90}>+90 Days (3 Mo)</option>
                  <option value={180}>+180 Days (6 Mo)</option>
                  <option value={365}>+365 Days (1 Yr)</option>
                </select>
                <button
                  type="button"
                  disabled={!bypassPcIdInput.trim() || activatingPcId === resolveExactPcId(bypassPcIdInput)}
                  onClick={() => handleSetPcFreeBypass(bypassPcIdInput, bypassPcNameInput, true)}
                  className="bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
                >
                  Free PC
                </button>
                <button
                  type="button"
                  disabled={!bypassPcIdInput.trim() || activatingPcId === resolveExactPcId(bypassPcIdInput)}
                  onClick={() => handleActivatePcSubscription({ pcId: bypassPcIdInput, pcName: bypassPcNameInput }, customActivateDays)}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0"
                >
                  +{customActivateDays}d Paid
                </button>
                <button
                  type="button"
                  disabled={!bypassPcIdInput.trim() || activatingPcId === resolveExactPcId(bypassPcIdInput)}
                  onClick={() =>
                    setConfirmResetPc({
                      pcId: resolveExactPcId(bypassPcIdInput),
                      pcName: bypassPcNameInput.trim() || resolveExactPcId(bypassPcIdInput)
                    })
                  }
                  className="bg-slate-800 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/40 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50 shrink-0 inline-flex items-center gap-1"
                  title="Reset Trial / Clear custom license for this PC ID"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Trial</span>
                </button>
              </div>

              {/* Row 2: Search Bar & Count Summary */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 bg-slate-950/70 border border-slate-800/80 rounded-xl px-3 py-2">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Search managed PCs"
                    value={pcSearchFilter}
                    onChange={(e) => setPcSearchFilter(e.target.value)}
                    placeholder="Search PC Name, ID, District, Operator..."
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <div className="text-[11px] text-slate-400 font-sans flex items-center gap-2 shrink-0">
                  <span>Filtered: <strong className="text-white">{pcSearchFilter.trim() ? 'Searching' : 'All'}</strong></span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-950 text-slate-400 uppercase text-[10px] border-b border-slate-800">
                  <tr>
                    <th className="p-3.5">PC NAME &amp; MACHINE ID</th>
                    <th className="p-3.5">OPERATOR &amp; OFFICE</th>
                    <th className="p-3.5">CURRENT LICENSE STATUS</th>
                    <th className="p-3.5">VALID UNTIL</th>
                    <th className="p-3.5">ADMIN ACTION (PER-PC CONTROL)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {(() => {
                    const combinedMap = new Map<string, any>();
                    installedPcs.forEach((p) => {
                      const k = String(p.pcId || '').replace(/[^a-zA-Z0-9_-]/g, '-').toUpperCase();
                      if (k) combinedMap.set(k, p);
                    });
                    (Object.values(pcLicensesMap) as PcLicenseRecord[]).forEach((lic) => {
                      const k = String(lic.pcId || '').replace(/[^a-zA-Z0-9_-]/g, '-').toUpperCase();
                      if (k && !combinedMap.has(k)) {
                        combinedMap.set(k, {
                          pcId: lic.pcId,
                          pcName: lic.pcName || lic.pcId,
                          userName: 'Whitelisted PC',
                          district: 'Admin Override',
                          officeLocation: lic.planType === 'FREE_ACCESS' ? 'Payment Mode OFF (Free Bypass)' : 'Custom License'
                        });
                      }
                    });
                    const q = pcSearchFilter.trim().toLowerCase();
                    const allManagedPcs = Array.from(combinedMap.values()).filter((p) => {
                      if (!q) return true;
                      return (
                        String(p.pcId || '').toLowerCase().includes(q) ||
                        String(p.pcName || '').toLowerCase().includes(q) ||
                        String(p.userName || '').toLowerCase().includes(q) ||
                        String(p.district || '').toLowerCase().includes(q) ||
                        String(p.officeLocation || '').toLowerCase().includes(q)
                      );
                    });

                    if (allManagedPcs.length === 0) {
                      return (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-slate-400 font-sans">
                            Managed workstations will appear automatically once installed, or enter a Machine ID above.
                          </td>
                        </tr>
                      );
                    }

                    return allManagedPcs.map((pc, i) => {
                      const cleanId = String(pc.pcId || '').replace(/[^a-zA-Z0-9_-]/g, '-');
                      const rec = pcLicensesMap[cleanId.toUpperCase()] || null;
                      const isFreeExempt = isPcPaymentExempt(rec);
                      const evalRes = evaluateLicenseState(licensePolicy, rec);
                      return (
                        <tr key={cleanId || i} className="hover:bg-slate-800/40 transition">
                          <td className="p-3.5">
                            <div className="font-bold text-white">{pc.pcName}</div>
                            <div className="text-[10px] text-cyan-400">{cleanId}</div>
                          </td>
                          <td className="p-3.5">
                            <div className="text-slate-200">{pc.userName || 'Operator'}</div>
                            <div className="text-[10px] text-slate-400">{pc.district} — {pc.officeLocation}</div>
                          </td>
                          <td className="p-3.5">
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                              isFreeExempt
                                ? 'bg-violet-500/25 text-violet-200 border border-violet-400/40'
                                : evalRes.allowed
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            }`}>
                              {evalRes.badgeText}
                            </span>
                          </td>
                          <td className="p-3.5 text-slate-300 text-[11px]">
                            {isFreeExempt
                              ? '♾️ Unlimited (Payment OFF)'
                              : rec?.validUntilIso
                                ? new Date(rec.validUntilIso).toLocaleDateString()
                                : licensePolicy.mode === 'FREE_FOR_ALL'
                                  ? 'Free Mode Active'
                                  : 'Not Activated'}
                          </td>
                          <td className="p-3.5 flex flex-wrap items-center gap-2">
                            {isFreeExempt ? (
                              <button
                                type="button"
                                disabled={activatingPcId === cleanId}
                                onClick={() => handleSetPcFreeBypass(cleanId, pc.pcName, false)}
                                className="bg-amber-600 hover:bg-amber-500 text-white px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                💳 Turn Payment ON
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={activatingPcId === cleanId}
                                onClick={() => handleSetPcFreeBypass(cleanId, pc.pcName, true)}
                                className="bg-violet-600 hover:bg-violet-500 text-white px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                🔓 Payment OFF (Free PC)
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={activatingPcId === cleanId}
                              onClick={() => handleActivatePcSubscription(pc, customActivateDays)}
                              className="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              +{customActivateDays}d Paid
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const link = buildOperatorCheckoutUrl(cleanId, pc.pcName);
                                navigator.clipboard.writeText(link);
                                showInfo(`${pc.pcName} personalized QR Pay Link copied!`, 'Pay Link Copied');
                              }}
                              className="bg-slate-800 hover:bg-cyan-700 text-cyan-300 hover:text-white px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer inline-flex items-center gap-1"
                              title="Copy personalized QR Checkout Link for WhatsApp/Telegram"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>Pay Link</span>
                            </button>
                            <button
                              type="button"
                              aria-label={`Revoke license for ${pc.pcName || cleanId}`}
                              disabled={activatingPcId === cleanId}
                              onClick={() => handleRevokePcSubscription(pc)}
                              className="bg-slate-800 hover:bg-rose-600 text-slate-300 hover:text-white px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              Revoke
                            </button>
                            <button
                              type="button"
                              aria-label={`Reset trial license for ${pc.pcName || cleanId}`}
                              disabled={activatingPcId === cleanId}
                              onClick={() => setConfirmResetPc({ pcId: cleanId, pcName: pc.pcName || cleanId })}
                              className="bg-slate-800 hover:bg-amber-600 text-amber-300 hover:text-white border border-amber-500/30 px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                              title="Reset Trial / Clear custom license record for this PC"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Reset Trial</span>
                            </button>
                            <a
                              href={`/admin/?section=pc-lookup&pc=${encodeURIComponent(cleanId)}`}
                              onClick={(e) => {
                                e.preventDefault();
                                const url = new URL(window.location.href);
                                url.searchParams.set('section', 'pc-lookup');
                                url.searchParams.set('pc', cleanId);
                                window.location.href = url.toString();
                              }}
                              className="bg-sky-950 hover:bg-sky-700 text-sky-300 hover:text-white border border-sky-500/40 px-2.5 py-1.5 rounded-lg text-[10px] font-bold cursor-pointer inline-flex items-center gap-1 transition shadow"
                              title="View full 360° Horoscope & History for this PC"
                            >
                              <Sparkles className="w-3 h-3 text-cyan-300" />
                              <span>Horoscope</span>
                            </a>
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
