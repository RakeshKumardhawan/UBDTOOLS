import React, { useCallback, useEffect, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CreditCard, ShieldCheck, ExternalLink, CheckCircle2, AlertTriangle, Copy, Send, RefreshCw, Clock } from 'lucide-react';
import { doc, getDocFromServer, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { useToast } from './Toast';
import {
  DEFAULT_LICENSE_POLICY,
  LicensePolicyConfig,
  PcLicenseRecord,
  buildClaimDocId,
  buildUpiPaymentUri,
  getUtrInputFeedback,
  isPcPaymentExempt,
  normalizeUtrNumber
} from '../utils/licensePolicy';
import {
  discoverCloudflareWorkerUrl,
  fetchWorkerPublicCheck,
  submitWorkerUtrClaim
} from '../utils/cloudflareWorkerClient';
import { computeExponentialBackoffMs } from '../utils/requestOptimizer';
import { getSavedLocalTelegramConfig } from './TelegramNotificationCard';

const PUBLIC_UTR_FAST_POLL_MS = 10_000;
const PUBLIC_UTR_BASELINE_POLL_MS = 60_000;
const PUBLIC_UTR_FAST_WINDOW_MS = 5 * 60_000;

export const PublicPaymentCheckout: React.FC = () => {
  const { showSuccess, showError, showInfo } = useToast();
  const [policy, setPolicy] = useState<LicensePolicyConfig>(DEFAULT_LICENSE_POLICY);
  const [pcLicense, setPcLicense] = useState<PcLicenseRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshingLicense, setRefreshingLicense] = useState<boolean>(false);
  const [pcIdInput, setPcIdInput] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('pcId') || '').trim();
  });
  const [pcNameInput, setPcNameInput] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('pcName') || '').trim();
  });
  const [operatorInput, setOperatorInput] = useState<string>('');
  const [districtInput, setDistrictInput] = useState<string>('');
  const [stateInput, setStateInput] = useState<'Telangana' | 'Andhra Pradesh'>('Telangana');
  const [utrInput, setUtrInput] = useState<string>('');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submittedUtrTracking, setSubmittedUtrTracking] = useState<{ utr: string; pcId: string; approved: boolean } | null>(null);
  const [submitState, setSubmitState] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [workerUrl, setWorkerUrl] = useState<string>('');
  const lastFetchedPcIdRef = useRef<string | null>(
    (() => {
      try {
        const params = new URLSearchParams(window.location.search);
        const initial = (params.get('pcId') || '').trim().replace(/[^a-zA-Z0-9_-]/g, '-');
        return initial || null;
      } catch {
        return null;
      }
    })()
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const initialPcId = pcIdInput.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
        if (initialPcId) lastFetchedPcIdRef.current = initialPcId;
        const discoveredWorker = await discoverCloudflareWorkerUrl();
        if (active && discoveredWorker) {
          setWorkerUrl(discoveredWorker);
          const workerCheck = await fetchWorkerPublicCheck(discoveredWorker, initialPcId || undefined);
          if (active && workerCheck) {
            setPolicy(workerCheck.policy);
            if (workerCheck.pcLicense) {
              setPcLicense(workerCheck.pcLicense);
            }
            setLoading(false);
            return;
          }
        }
        const snap = await getDocFromServer(doc(db, 'app_settings', 'licensing'));
        if (active && snap.exists()) {
          const d: any = snap.data();
          setPolicy({
            policyId: 'licensing',
            mode: d.mode === 'PAID_MONTHLY' ? 'PAID_MONTHLY' : 'FREE_FOR_ALL',
            monthlyPriceInr: Number(d.monthlyPriceInr ?? 10),
            durationDays: Number(d.durationDays ?? 30),
            upiId: String(d.upiId || ''),
            paymentLinkUrl: String(d.paymentLinkUrl || ''),
            paymentNote: String(d.paymentNote || DEFAULT_LICENSE_POLICY.paymentNote)
          });
        }
      } catch {
        // Fallback to defaults silently if network limited
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchPcLicenseFromServer = useCallback(async (rawPcId: string, showFeedback: boolean = false) => {
    const cleanPcId = rawPcId.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
    if (!cleanPcId) {
      lastFetchedPcIdRef.current = null;
      setPcLicense(null);
      return null;
    }
    lastFetchedPcIdRef.current = cleanPcId;
    setRefreshingLicense(true);
    try {
      const activeWorker = workerUrl || (await discoverCloudflareWorkerUrl());
      if (activeWorker) {
        try {
          const workerRes = await fetchWorkerPublicCheck(activeWorker, cleanPcId, { force: showFeedback });
          if (workerRes) {
            setPolicy(workerRes.policy);
            setPcLicense(workerRes.pcLicense);
            if (showFeedback) {
              showInfo(
                workerRes.pcLicense
                  ? `PC (${cleanPcId}) license status updated (Cloudflare).`
                  : `PC (${cleanPcId}) does not have an active paid license record yet.`,
                'Status Refreshed'
              );
            }
            return workerRes.pcLicense;
          }
        } catch {
          // Fallback to Firestore below
        }
      }

      const snap = await getDocFromServer(doc(db, 'pc_licenses', cleanPcId));
      if (snap.exists()) {
        const d: any = snap.data();
        const rec: PcLicenseRecord = {
          pcId: d.pcId || cleanPcId,
          pcName: d.pcName || '',
          planType: d.planType === 'FREE_ACCESS' ? 'FREE_ACCESS' : 'PAID_30_DAYS',
          status: d.status || 'ACTIVE',
          amountInr: Number(d.amountInr ?? 0),
          validUntilIso: String(d.validUntilIso || ''),
          paymentRef: String(d.paymentRef || '')
        };
        setPcLicense(rec);
        if (showFeedback) {
          showInfo(`PC (${cleanPcId}) license status updated.`, 'Status Refreshed');
        }
        return rec;
      }
      setPcLicense(null);
      if (showFeedback) {
        showInfo(`PC (${cleanPcId}) does not have an active paid license record yet.`, 'Status Refreshed');
      }
      return null;
    } catch {
      return null;
    } finally {
      setRefreshingLicense(false);
    }
  }, [showInfo, workerUrl]);

  useEffect(() => {
    const cleanPcId = pcIdInput.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
    if (!cleanPcId) {
      lastFetchedPcIdRef.current = null;
      setPcLicense(null);
      return;
    }
    if (lastFetchedPcIdRef.current === cleanPcId) {
      return;
    }
    const timer = window.setTimeout(() => {
      void fetchPcLicenseFromServer(cleanPcId, false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [pcIdInput, fetchPcLicenseFromServer]);

  // Temporary 10s auto-poll after pending UTR submission (pauses when tab hidden, backs off on error, stops on approval)
  useEffect(() => {
    if (!submittedUtrTracking || submittedUtrTracking.approved) return;

    let cancelled = false;
    let timerId: number | null = null;
    let failureCount = 0;
    const startedAtMs = Date.now();
    let inFlight = false;

    const clearScheduled = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const getNextDelayMs = () => {
      const elapsed = Date.now() - startedAtMs;
      const baseMs = elapsed < PUBLIC_UTR_FAST_WINDOW_MS ? PUBLIC_UTR_FAST_POLL_MS : PUBLIC_UTR_BASELINE_POLL_MS;
      if (failureCount > 0) {
        return Math.max(baseMs, computeExponentialBackoffMs(failureCount, baseMs, 300_000));
      }
      return baseMs;
    };

    const scheduleNext = () => {
      clearScheduled();
      if (cancelled) return;
      timerId = window.setTimeout(() => {
        void runCheck();
      }, getNextDelayMs());
    };

    const runCheck = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== 'undefined' && document.hidden) {
        scheduleNext();
        return;
      }
      inFlight = true;
      try {
        const rec = await fetchPcLicenseFromServer(submittedUtrTracking.pcId, false);
        if (cancelled) return;
        if (rec) {
          failureCount = 0;
          const expiryMs = Date.parse(rec.validUntilIso || '');
          const matchesUtr = String(rec.paymentRef || '').toUpperCase().includes(submittedUtrTracking.utr.toUpperCase());
          const isActiveNow =
            isPcPaymentExempt(rec) ||
            (rec.status === 'ACTIVE' && !Number.isNaN(expiryMs) && expiryMs > Date.now() && matchesUtr);
          if (isActiveNow) {
            setSubmittedUtrTracking((prev) => (prev ? { ...prev, approved: true } : prev));
            showSuccess('Admin has approved your UTR! Your PC license is now active.', 'Subscription Activated');
            return;
          }
        } else {
          failureCount += 1;
        }
      } catch {
        failureCount += 1;
      } finally {
        inFlight = false;
      }
      scheduleNext();
    };

    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void runCheck();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibility);
    }
    scheduleNext();

    return () => {
      cancelled = true;
      clearScheduled();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibility);
      }
    };
  }, [submittedUtrTracking, fetchPcLicenseFromServer, showSuccess]);

  const upiUri = policy.upiId ? buildUpiPaymentUri(policy.upiId, policy.monthlyPriceInr, pcIdInput) : '';
  const isExemptPc = isPcPaymentExempt(pcLicense);
  const utrFeedback = getUtrInputFeedback(utrInput);

  const pcExpiryMs = pcLicense?.validUntilIso ? Date.parse(pcLicense.validUntilIso) : NaN;
  const isActivePaidPc = Boolean(
    pcLicense &&
    !isExemptPc &&
    pcLicense.status === 'ACTIVE' &&
    !Number.isNaN(pcExpiryMs) &&
    pcExpiryMs > Date.now()
  );
  const activeDaysLeft = isActivePaidPc ? Math.max(1, Math.ceil((pcExpiryMs - Date.now()) / 86400000)) : 0;

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitState(null);

    const cleanUtr = normalizeUtrNumber(utrInput);
    const claimId = buildClaimDocId(cleanUtr);
    if (!claimId) {
      setSubmitState({
        type: 'error',
        text: 'Please enter a valid 12-digit UPI UTR / Ref Number (at least 8-36 characters/digits).'
      });
      return;
    }

    const safePcId = (pcIdInput.trim() || pcNameInput.trim() || 'EVD-WEB-PC')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 120);
    if (!safePcId) {
      setSubmitState({ type: 'error', text: 'Please enter your PC Machine ID.' });
      return;
    }

    const cleanPcName = (pcNameInput.trim() || safePcId).slice(0, 128);
    const cleanOperator = (operatorInput.trim() || 'Operator').slice(0, 128);
    const cleanDistrict = (districtInput.trim() || 'District').slice(0, 100);

    setSubmitting(true);
    try {
      const activeWorker = workerUrl || (await discoverCloudflareWorkerUrl());
      if (activeWorker) {
        const workerSubmit = await submitWorkerUtrClaim(activeWorker, {
          utrNumber: cleanUtr,
          pcId: safePcId,
          pcName: cleanPcName,
          operatorName: cleanOperator,
          district: cleanDistrict,
          state: stateInput,
          amountInr: Math.max(1, Math.min(10000, Number(policy.monthlyPriceInr || 10))),
          note: `Submitted via QR Checkout Portal (?pay=1) for ₹${policy.monthlyPriceInr}/${policy.durationDays}d`
        });

        if (workerSubmit.duplicate) {
          setSubmitState({
            type: 'error',
            text: `Duplicate / Already Used UTR! This UTR (${cleanUtr}) has already been used in an existing claim. Please provide a new 12-digit UTR.`
          });
          showError('Duplicate UTR rejected!', 'Duplicate UTR Blocked');
          return;
        }

        if (workerSubmit.ok) {
          const isDirectUnlock = Boolean(workerSubmit.unlocked);
          // Best-effort Firestore mirror (never fails if Firestore is on 429 quota limit)
          setDoc(doc(db, 'payment_claims', claimId), {
            claimId,
            utrNumber: cleanUtr,
            pcId: safePcId,
            pcName: cleanPcName,
            operatorName: cleanOperator,
            district: cleanDistrict,
            state: stateInput,
            amountInr: Math.max(1, Math.min(10000, Number(policy.monthlyPriceInr || 10))),
            status: isDirectUnlock ? 'APPROVED' : 'PENDING',
            note: `Submitted via QR Checkout Portal (?pay=1) for ₹${policy.monthlyPriceInr}/${policy.durationDays}d`,
            createdAt: serverTimestamp()
          }).catch(() => {});

          if (isDirectUnlock && workerSubmit.pcLicense) {
            setPcLicense(workerSubmit.pcLicense);
          }
          setSubmittedUtrTracking({ utr: cleanUtr, pcId: safePcId, approved: isDirectUnlock });
          setSubmitState({
            type: 'success',
            text: isDirectUnlock
              ? `UTR (${cleanUtr}) verified & auto-unlocked! Your PC (${safePcId}) subscription is now active.`
              : `UTR (${cleanUtr}) submitted to Admin queue (Cloudflare)! This page and your desktop app will auto-check every 10 seconds.`
          });
          showSuccess(
            isDirectUnlock
              ? `UTR ${cleanUtr} verified — subscription activated!`
              : `UTR ${cleanUtr} submitted for verification!`,
            isDirectUnlock ? 'Subscription Activated' : 'UTR Submitted'
          );
          setUtrInput('');
          return;
        }
      }

      await setDoc(doc(db, 'payment_claims', claimId), {
        claimId,
        utrNumber: cleanUtr,
        pcId: safePcId,
        pcName: cleanPcName,
        operatorName: cleanOperator,
        district: cleanDistrict,
        state: stateInput,
        amountInr: Math.max(1, Math.min(10000, Number(policy.monthlyPriceInr || 10))),
        status: 'PENDING',
        note: `Submitted via QR Checkout Portal (?pay=1) for ₹${policy.monthlyPriceInr}/${policy.durationDays}d`,
        createdAt: serverTimestamp()
      });

      setSubmittedUtrTracking({ utr: cleanUtr, pcId: safePcId, approved: false });
      setSubmitState({
        type: 'success',
        text: `UTR (${cleanUtr}) submitted to Admin queue! This page and your desktop app will auto-check every 10–12 seconds.`
      });
      showSuccess(`UTR ${cleanUtr} submitted for verification!`, 'UTR Submitted');
      setUtrInput('');

      try {
        const savedTg = getSavedLocalTelegramConfig();
        const activeBotToken = (policy.telegramBotToken || savedTg.botToken || '').trim();
        const activeChatId = (policy.telegramChatId || savedTg.chatId || '431228008').trim();
        const tgMsg = `💳 <b>NEW UTR PAYMENT CLAIM</b>\n` +
          `━━━━━━━━━━━━━━━━━━━━━━\n` +
          `🔑 <b>UTR:</b> <code>${cleanUtr}</code>\n` +
          `🖥️ <b>PC Name:</b> ${cleanPcName} (<code>${safePcId}</code>)\n` +
          `👤 <b>Operator:</b> ${cleanOperator}\n` +
          `📍 <b>District:</b> ${cleanDistrict} (${stateInput})\n` +
          `💰 <b>Amount:</b> ₹${policy.monthlyPriceInr || 10} / ${policy.durationDays || 30}d\n` +
          `━━━━━━━━━━━━━━━━━━━━━━`;
        
        // Dispatch via server proxy so Bot Token is never exposed to public users
        try {
          await fetch('/api/telegram-notify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: tgMsg,
              chatId: activeChatId,
              botToken: activeBotToken
            })
          });
        } catch {}
      } catch {}
    } catch (err: any) {
      const code = String(err?.code || err?.message || '').toLowerCase();
      if (code.includes('permission') || code.includes('already-exists')) {
        setSubmitState({
          type: 'error',
          text: `Duplicate / Already Used UTR! This UTR (${cleanUtr}) has already been used in an existing claim. Please provide a new 12-digit UTR.`
        });
        showError('Duplicate UTR rejected!', 'Duplicate UTR Blocked');
      } else {
        setSubmitState({
          type: 'error',
          text: `Submission error: ${err?.message || 'Unknown error'}`
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto py-4 px-2 space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="inline-flex items-center gap-2 text-emerald-400 text-xs font-bold uppercase tracking-wider mb-1">
              <ShieldCheck className="w-4 h-4" />
              <span>Private &amp; Zero-Call Secure UPI Checkout</span>
            </div>
            <h1 className="text-xl font-black text-white flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-cyan-400" />
              <span>E-Vedhika Subscription Checkout — ₹{policy.monthlyPriceInr} / {policy.durationDays} Days</span>
            </h1>
            <p className="text-xs text-slate-400 mt-1">
              Scan QR code with PhonePe / GPay / Paytm to pay ₹{policy.monthlyPriceInr} — Submit 12-digit UTR below.
            </p>
          </div>
          <span
            className={`px-3 py-1.5 rounded-full text-xs font-bold self-start ${
              isExemptPc
                ? 'bg-violet-500/20 text-violet-200 border border-violet-400/40'
                : isActivePaidPc
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : policy.mode === 'FREE_FOR_ALL'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
            }`}
          >
            {loading
              ? 'Checking Mode...'
              : isExemptPc
                ? 'Payment Mode OFF for this PC'
                : isActivePaidPc
                  ? `Active Paid (${activeDaysLeft}d Left)`
                  : policy.mode === 'FREE_FOR_ALL'
                    ? 'Currently Free for All'
                    : `Paid Plan (₹${policy.monthlyPriceInr}/${policy.durationDays}d)`}
          </span>
        </div>

        {/* 3-Step Visual Progress Guide */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="bg-slate-950 border border-cyan-500/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-cyan-500/20 text-cyan-300 font-black flex items-center justify-center shrink-0">1</span>
            <div>
              <div className="font-bold text-white">Scan QR &amp; Pay ₹{policy.monthlyPriceInr}</div>
              <div className="text-[10px] text-slate-400">PhonePe / GPay / Paytm / BHIM</div>
            </div>
          </div>
          <div className="bg-slate-950 border border-amber-500/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-amber-500/20 text-amber-300 font-black flex items-center justify-center shrink-0">2</span>
            <div>
              <div className="font-bold text-white">Submit 12-Digit UTR</div>
              <div className="text-[10px] text-slate-400">Instant Anti-Duplicate Check</div>
            </div>
          </div>
          <div className="bg-slate-950 border border-emerald-500/30 rounded-xl px-3.5 py-2.5 flex items-center gap-2.5">
            <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-emerald-300 font-black flex items-center justify-center shrink-0">3</span>
            <div>
              <div className="font-bold text-white">Auto-Unlock in App</div>
              <div className="text-[10px] text-slate-400">Auto-checks every 10s (No Calls)</div>
            </div>
          </div>
        </div>

        {/* Live PC License Status Bar */}
        {pcIdInput.trim() && (
          <div
            className={`rounded-2xl p-4 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 border ${
              isExemptPc
                ? 'bg-violet-500/15 border-violet-500/40 text-violet-100'
                : isActivePaidPc
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-100'
                  : pcLicense?.status === 'REVOKED'
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-100'
                    : 'bg-slate-950 border-slate-800 text-slate-200'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {isExemptPc || isActivePaidPc ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <Clock className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-bold text-white">
                  {isExemptPc
                    ? `Payment Mode is OFF for PC (${pcIdInput}) (100% Free Access)!`
                    : isActivePaidPc
                      ? `Active Subscription — ${activeDaysLeft} Days Remaining (Valid until ${new Date(pcLicense!.validUntilIso).toLocaleDateString()})`
                      : pcLicense?.status === 'REVOKED'
                        ? `PC (${pcIdInput}) license is Revoked. Pay below to restore.`
                        : `PC (${pcIdInput}) Status: ${policy.mode === 'FREE_FOR_ALL' ? 'Free Access Active' : 'Payment / Admin Activation Pending'}`}
                </div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  {isExemptPc || isActivePaidPc
                    ? 'Your desktop application will unlock automatically, or click "Check Status".'
                    : 'Once you pay and submit the 12-digit UTR, license activates upon Admin approval.'}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={refreshingLicense}
              onClick={() => fetchPcLicenseFromServer(pcIdInput, true)}
              className="px-3 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-cyan-300 font-bold text-[11px] flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingLicense ? 'animate-spin' : ''}`} />
              <span>{refreshingLicense ? 'Checking...' : 'Check Status'}</span>
            </button>
          </div>
        )}

        {/* Live Post-Submission UTR Tracker Banner */}
        {submittedUtrTracking && (
          <div
            className={`rounded-2xl p-4 text-xs border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              submittedUtrTracking.approved
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100'
                : 'bg-cyan-500/10 border-cyan-500/40 text-cyan-100'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {submittedUtrTracking.approved ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <Clock className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-bold text-white">
                  {submittedUtrTracking.approved
                    ? `UTR ${submittedUtrTracking.utr} Approved! Your PC license is now active.`
                    : `Live Verification Tracker — UTR ${submittedUtrTracking.utr} (Admin Approval Pending)`}
                </div>
                <div className="text-[11px] opacity-85 mt-0.5">
                  {submittedUtrTracking.approved
                    ? 'Your desktop application is now unlocked. You can proceed with UBD Deployment.'
                    : 'This page is auto-checking your PC license status every 12 seconds. It turns green once approved.'}
                </div>
              </div>
            </div>
            {!submittedUtrTracking.approved && (
              <button
                type="button"
                onClick={() => fetchPcLicenseFromServer(submittedUtrTracking.pcId, true)}
                className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-[11px] shrink-0 cursor-pointer"
              >
                Check Approval Now
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
          {/* Left: Scannable QR Code / Gateway Link */}
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-5 flex flex-col items-center text-center space-y-4">
            <div className="text-xs font-bold text-cyan-300 uppercase tracking-wider">
              1. Scan with PhonePe / GPay / BHIM (Mobile)
            </div>

            {upiUri ? (
              <div className="bg-white p-4 rounded-2xl shadow-lg">
                <QRCodeSVG value={upiUri} size={196} level="M" includeMargin={false} />
              </div>
            ) : policy.paymentLinkUrl && /^https?:\/\//i.test(policy.paymentLinkUrl) ? (
              <div className="bg-white p-4 rounded-2xl shadow-lg">
                <QRCodeSVG value={policy.paymentLinkUrl} size={196} level="M" includeMargin={false} />
              </div>
            ) : (
              <div className="w-48 h-48 rounded-2xl border border-dashed border-slate-700 flex items-center justify-center p-4 text-xs text-slate-400">
                QR code will appear here once Admin configures a Merchant / Alias UPI ID or Payment Link.
              </div>
            )}

            <div className="space-y-1.5 w-full">
              <div className="text-sm font-black text-white">
                Pay ₹{policy.monthlyPriceInr} • Validity: {policy.durationDays} Days
              </div>
              {pcLicense && !isExemptPc && (
                <div className="text-[11px] font-mono text-cyan-300">
                  PC Plan: {pcLicense.status} {pcLicense.validUntilIso ? `• Until ${new Date(pcLicense.validUntilIso).toLocaleDateString()}` : ''}
                </div>
              )}
              {policy.upiId && (
                <div className="flex items-center justify-center gap-2 text-xs text-emerald-300 bg-slate-900 border border-slate-800 rounded-xl py-2 px-3">
                  <span className="font-mono font-bold truncate">{policy.upiId}</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(policy.upiId);
                      showInfo('UPI ID copied!', 'Copied');
                    }}
                    className="p-1 hover:text-white cursor-pointer"
                    aria-label="Copy UPI ID"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {upiUri && (
              <a
                href={upiUri}
                className="w-full inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs px-4 py-2.5 rounded-xl transition shadow-lg"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open UPI App (PhonePe / GPay / Paytm)</span>
              </a>
            )}

            {policy.paymentLinkUrl && /^https?:\/\//i.test(policy.paymentLinkUrl) && (
              <a
                href={policy.paymentLinkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-500 text-white font-bold text-xs px-4 py-3 rounded-xl transition shadow-lg"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Pay ₹{policy.monthlyPriceInr} via Secure Payment Gateway</span>
              </a>
            )}
          </div>

          {/* Right: Anti-Duplicate 12-Digit UTR Claim Form */}
          <form onSubmit={handleSubmitUtr} className="bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="text-xs font-bold text-amber-300 uppercase tracking-wider">
              2. Submit 12-Digit UPI UTR / Ref Number
            </div>

            <div>
              <label htmlFor="checkout-pc-id" className="block text-[11px] font-bold text-slate-300 mb-1">PC MACHINE ID *</label>
              <div className="flex items-center gap-2">
                <input
                  id="checkout-pc-id"
                  type="text"
                  required
                  placeholder="e.g. EVD-TS-MNCL-01"
                  value={pcIdInput}
                  onChange={(e) => setPcIdInput(e.target.value)}
                  className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-emerald-300 font-mono"
                />
                {pcIdInput.trim() && (
                  <button
                    type="button"
                    aria-label="Copy PC Machine ID"
                    onClick={() => {
                      navigator.clipboard.writeText(pcIdInput.trim());
                      showInfo('PC Machine ID copied!', 'Copied');
                    }}
                    className="p-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="checkout-pc-name" className="block text-[11px] font-bold text-slate-300 mb-1">PC NAME</label>
                <input
                  id="checkout-pc-name"
                  type="text"
                  placeholder="GP-OFFICE-PC"
                  value={pcNameInput}
                  onChange={(e) => setPcNameInput(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label htmlFor="checkout-district" className="block text-[11px] font-bold text-slate-300 mb-1">DISTRICT / MANDAL</label>
                <input
                  id="checkout-district"
                  type="text"
                  placeholder="Mancherial"
                  value={districtInput}
                  onChange={(e) => setDistrictInput(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="checkout-state" className="block text-[11px] font-bold text-slate-300 mb-1">STATE</label>
                <select
                  id="checkout-state"
                  value={stateInput}
                  onChange={(e) => setStateInput(e.target.value === 'Andhra Pradesh' ? 'Andhra Pradesh' : 'Telangana')}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                >
                  <option value="Telangana">Telangana</option>
                  <option value="Andhra Pradesh">Andhra Pradesh</option>
                </select>
              </div>
              <div>
                <label htmlFor="checkout-operator" className="block text-[11px] font-bold text-slate-300 mb-1">OPERATOR NAME</label>
                <input
                  id="checkout-operator"
                  type="text"
                  placeholder="Your Name"
                  value={operatorInput}
                  onChange={(e) => setOperatorInput(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label htmlFor="checkout-utr" className="block text-[11px] font-bold text-amber-300 mb-1">12-DIGIT UPI UTR / REF NUMBER *</label>
              <input
                id="checkout-utr"
                type="text"
                required
                placeholder="e.g. 432198765432"
                value={utrInput}
                onChange={(e) => setUtrInput(e.target.value)}
                className={`w-full bg-slate-900 border rounded-xl px-3 py-2.5 text-sm font-mono font-bold text-white ${
                  utrFeedback.tone === 'ready'
                    ? 'border-emerald-500/60'
                    : utrFeedback.tone === 'error'
                      ? 'border-rose-500/60'
                      : 'border-amber-500/40'
                }`}
              />
              <div
                className={`text-[11px] mt-1.5 font-medium ${
                  utrFeedback.tone === 'ready'
                    ? 'text-emerald-400'
                    : utrFeedback.tone === 'warning'
                      ? 'text-amber-300'
                      : utrFeedback.tone === 'error'
                        ? 'text-rose-400'
                        : 'text-slate-400'
                }`}
              >
                {utrFeedback.message}
              </div>
            </div>

            {submitState && (
              <div
                className={`p-3 rounded-xl text-xs flex items-start gap-2 ${
                  submitState.type === 'success'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                }`}
              >
                {submitState.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{submitState.text}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs px-4 py-3 rounded-xl transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? 'Submitting UTR...' : 'Submit Payment UTR for Verification'}</span>
            </button>
          </form>
        </div>

        {/* Clear Payment & Anti-Duplicate UTR Instructions */}
        <div className="bg-slate-950 border border-slate-800 rounded-2xl p-5 space-y-3 text-xs text-slate-300">
          <div className="text-xs font-black text-emerald-300 uppercase tracking-wider">
            Important Payment &amp; UTR Instructions
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 leading-relaxed">
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <div className="font-bold text-white">1. Where to locate 12-Digit UTR?</div>
              <p className="text-[11px] text-slate-400">
                After completing payment on PhonePe / GPay / Paytm, tap "View Details" to find the 12-digit <strong>UTR / UPI Ref. ID</strong>. Paste it in the box above.
              </p>
            </div>
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <div className="font-bold text-amber-300">2. Duplicate UTR Rejected</div>
              <p className="text-[11px] text-slate-400">
                Submitting a previously used UTR is automatically blocked. Submitting a new payment UTR extends validity by 30 days.
              </p>
            </div>
            <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 space-y-1">
              <div className="font-bold text-cyan-300">3. Instant Unlock After Approval</div>
              <p className="text-[11px] text-slate-400">
                No phone calls necessary. Once Admin approves your UTR, your desktop application unlocks automatically within seconds.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

