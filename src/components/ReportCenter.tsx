import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText, Download, Search, RefreshCw,
  Laptop, FileSpreadsheet, Code, Copy, Sparkles, Star, Send, Trash2, ShieldCheck, LogOut, AlertTriangle, CheckSquare, Megaphone, Headphones
} from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { useToast } from './Toast';
import { PCDetailsModal } from './PCDetailsModal';
import {
  auth,
  db,
  googleProvider,
  signInWithPopup,
  signOut,
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  serverTimestamp,
  query,
  orderBy,
  limit,
  where,
  handleFirestoreError,
  OperationType,
  ADMIN_EMAIL
} from '../firebase';
import * as XLSX from 'xlsx';
import { extractTelegramField } from '../utils/reportHelpers';
import { buildFirebaseConsolidatedWorkbook } from '../utils/firebaseExcelExport';
import { getTodayYmdIST, normalizeToYmd } from '../utils/dailyReportSummary';
import {
  findDuplicateInstalledPcs,
  findDuplicateReportEvents,
  findDuplicateFeedbacks,
  isTrialOrDummyPc
} from '../utils/pcCleanupHelpers';

const BAD_LOCATIONS = ['SURAT', 'MUMBAI', 'BOMBAY', 'AHMEDABAD', 'PUNE', 'DELHI', 'CHENNAI', 'BENGALURU', 'BANGALORE', 'KOLKATA', 'NOIDA', 'GURGAON'];

interface ReportEvent {
  _docId?: string;
  eventId: string;
  reportId: string;
  reportType: string;
  recordSource?: string;
  pcId: string;
  pcName: string;
  userName: string;
  officeLocation: string;
  district: string;
  state: string;
  appVersion: string;
  resourceBuild: string;
  status: string;
  appState: string;
  timestampIst: string;
  timestampUtc: string;
  details: string;
  remarks: string;
}

export interface ReportCenterProps {
  initialMainSection?: 'installed-pcs' | 'live-pcs' | 'uninstalled-pcs' | 'feedback' | 'reports' | 'updates' | 'website-code';
  onOpenPosts?: () => void;
  onOpenLiveChat?: () => void;
  unreadSupportCount?: number;
}

export const ReportCenter: React.FC<ReportCenterProps> = ({
  initialMainSection = 'installed-pcs',
  onOpenPosts,
  onOpenLiveChat,
  unreadSupportCount = 0
}) => {
  const { showInfo, showSuccess, showError } = useToast();
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [mainSection, setMainSection] = useState<'installed-pcs' | 'live-pcs' | 'uninstalled-pcs' | 'feedback' | 'reports' | 'updates' | 'website-code'>(initialMainSection);
  const [pcVersionFilter, setPcVersionFilter] = useState<'ALL' | 'V110_UPGRADED' | 'FRESH_INSTALLED' | 'DUPLICATES'>('ALL');
  const [activeCategory, setActiveCategory] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [simulatingUninstall, setSimulatingUninstall] = useState<boolean>(false);
  const [showTestUninstallModal, setShowTestUninstallModal] = useState<boolean>(false);
  const [testUninstallCategory, setTestUninstallCategory] = useState<string>('');
  const [testUninstallNote, setTestUninstallNote] = useState<string>('');
  const [selectedReasonFilter, setSelectedReasonFilter] = useState<string>('ALL');
  const [apiUninstalledLogs, setApiUninstalledLogs] = useState<any[]>([]);

  useEffect(() => {
    if (initialMainSection) {
      setMainSection(initialMainSection);
    }
  }, [initialMainSection]);
  const [startDate] = useState<string>('');
  const [endDate] = useState<string>('');
  const [apiInstalledPcs, setApiInstalledPcs] = useState<any[]>([]);
  const [apiLiveOnlinePcs, setApiLiveOnlinePcs] = useState<any[]>([]);
  const [apiFeedbacks, setApiFeedbacks] = useState<any[]>([]);
  const [apiReports, setApiReports] = useState<ReportEvent[]>([]);

  // Firebase Real-Time Cloud Auth & Firestore Stores
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [fsInstalledPcs, setFsInstalledPcs] = useState<any[]>([]);
  const [fsReports, setFsReports] = useState<ReportEvent[]>([]);
  const [fsFeedbacks, setFsFeedbacks] = useState<any[]>([]);
  const [fsPermissionNotice, setFsPermissionNotice] = useState<string>('');
  const [sendingEmailReport, setSendingEmailReport] = useState<boolean>(false);

  const [releases, setReleases] = useState<any[]>([]);
  const [phpSourceCode, setPhpSourceCode] = useState<string>('');
  const [selectedPcId, setSelectedPcId] = useState<string | null>(null);

  // PC & Report Cleanup / Deduplication State (inline confirmations — no window.confirm)
  const [selectedPcIds, setSelectedPcIds] = useState<Set<string>>(new Set());
  const [deletingPcs, setDeletingPcs] = useState<boolean>(false);
  const [confirmDeletePc, setConfirmDeletePc] = useState<{ pcId: string; pcName: string } | null>(null);
  const [confirmBulkDeleteSelected, setConfirmBulkDeleteSelected] = useState<boolean>(false);
  const [confirmDeduplicatePcs, setConfirmDeduplicatePcs] = useState<boolean>(false);
  const [confirmDeleteReport, setConfirmDeleteReport] = useState<ReportEvent | null>(null);
  const [confirmDeduplicateReports, setConfirmDeduplicateReports] = useState<boolean>(false);
  const [deletingReports, setDeletingReports] = useState<boolean>(false);
  const [confirmDeleteUninstallPc, setConfirmDeleteUninstallPc] = useState<any | null>(null);
  const [deletingUninstallPc, setDeletingUninstallPc] = useState<boolean>(false);

  // Duplicate Feedback Cleanup State
  const [confirmDeleteFeedback, setConfirmDeleteFeedback] = useState<any | null>(null);
  const [confirmDeduplicateFeedbacks, setConfirmDeduplicateFeedbacks] = useState<boolean>(false);
  const [deletingFeedbacks, setDeletingFeedbacks] = useState<boolean>(false);

  // Interactive Web Feedback & Star Rating Form State
  const [fbRating, setFbRating] = useState<number>(5);
  const [fbOperator, setFbOperator] = useState<string>('');
  const [fbOffice, setFbOffice] = useState<string>('');
  const [fbDistrict, setFbDistrict] = useState<string>('Mancherial');
  const [fbState, setFbState] = useState<string>('Telangana');
  const [fbPhone, setFbPhone] = useState<string>('');
  const [fbComments, setFbComments] = useState<string>('E-Vedhika UBD Tool మరియు డిజిటల్ కీ (DSC Token) సెట్టింగ్స్ అన్నీ సజావుగా పనిచేస్తున్నాయి.');
  const [submittingFb, setSubmittingFb] = useState<boolean>(false);

  const [summary, setSummary] = useState({
    totalRegisteredPcs: 0,
    onlinePcs: 0,
    offlinePcs: 0,
    runningApps: 0,
    closedApps: 0,
    latestVersion: 'v1.1.1',
    latestResourceBuild: '2026.12.R99',
    totalDeployments: 0,
    successfulDeployments: 0,
    failedDeployments: 0,
    successfulOtaUpdates: 0,
    failedOtaUpdates: 0,
    guardianEvents: 0,
    totalErrors: 0,
    totalFeedbacks: 0,
    averageRating: 5.0
  });

  // Track Firebase Auth State
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (u && u.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        setFsPermissionNotice(`Signed in as ${u.email}. Admin live Firestore read requires ${ADMIN_EMAIL}.`);
      } else {
        setFsPermissionNotice('');
      }
    });
    return () => unsub();
  }, []);

  // 🛠️ DEV MODE: localhost & 127.0.0.1 lo auth bypass
  const isLocalDev = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const isVerifiedAdmin = isLocalDev || Boolean(
    authReady &&
    firebaseUser &&
    firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  // No dummy/mock PC records — always show strictly real PCs from Cloud Firestore or Express API
  const ADMIN_FS_CACHE_KEY = 'evedhika_admin_fs_cache_v2';
  const ADMIN_FS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes quota-saver cache

  const readAdminFsCache = () => {
    try {
      const raw = localStorage.getItem(ADMIN_FS_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed as {
        savedAt: number;
        installedPcs?: any[];
        reports?: ReportEvent[];
        feedbacks?: any[];
      };
    } catch {
      return null;
    }
  };

  const writeAdminFsCache = (data: {
    installedPcs: any[];
    reports: ReportEvent[];
    feedbacks: any[];
  }) => {
    try {
      localStorage.setItem(
        ADMIN_FS_CACHE_KEY,
        JSON.stringify({ savedAt: Date.now(), ...data })
      );
    } catch {}
  };

  const syncAdminFsCache = (updates: {
    installedPcs?: any[];
    reports?: ReportEvent[];
    feedbacks?: any[];
  }) => {
    try {
      const existing = readAdminFsCache();
      localStorage.setItem(
        ADMIN_FS_CACHE_KEY,
        JSON.stringify({
          savedAt: Date.now(),
          installedPcs: updates.installedPcs ?? existing?.installedPcs ?? fsInstalledPcs,
          reports: updates.reports ?? existing?.reports ?? fsReports,
          feedbacks: updates.feedbacks ?? existing?.feedbacks ?? fsFeedbacks
        })
      );
    } catch {}
  };

  const loadFirestoreAdminData = async (forceRefresh = false) => {
    if (!isVerifiedAdmin || isLocalDev) {
      if (!isLocalDev) {
        setFsInstalledPcs([]);
        setFsReports([]);
        setFsFeedbacks([]);
      }
      return;
    }

    const cached = readAdminFsCache();
    if (cached) {
      if (Array.isArray(cached.installedPcs) && cached.installedPcs.length > 0) {
        setFsInstalledPcs(cached.installedPcs);
      }
      if (Array.isArray(cached.reports) && cached.reports.length > 0) {
        setFsReports(cached.reports);
      }
      if (Array.isArray(cached.feedbacks) && cached.feedbacks.length > 0) {
        setFsFeedbacks(cached.feedbacks);
      }
      if (!forceRefresh && Date.now() - Number(cached.savedAt || 0) < ADMIN_FS_CACHE_TTL_MS) {
        return;
      }
    }

    let nextPcs = cached?.installedPcs || [];
    let nextReports = cached?.reports || [];
    let nextFeedbacks = cached?.feedbacks || [];
    let quotaHit = false;
    let firstError = '';

    const [pcsRes, reportsRes, fbRes, uninstallReportsRes] = await Promise.allSettled([
      getDocs(query(collection(db, 'installed_pcs'), orderBy('updatedAt', 'desc'), limit(200))),
      getDocs(query(collection(db, 'pc_reports'), orderBy('createdAt', 'desc'), limit(200))),
      getDocs(query(collection(db, 'user_feedbacks'), orderBy('createdAt', 'desc'), limit(80))),
      getDocs(query(collection(db, 'pc_reports'), where('reportType', '==', 'APP_UNINSTALLED'), limit(100)))
    ]);

    if (pcsRes.status === 'fulfilled') {
      const nowMs = Date.now();
      nextPcs = pcsRes.value.docs.map((d) => {
        const data: any = d.data();
        const updatedMs = data.updatedAt?.toMillis ? data.updatedAt.toMillis() : 0;
        const isOnline = updatedMs > 0 && (nowMs - updatedMs) <= 180000 && data.appState !== 'CLOSED';
        const safeDistrict = data.district || 'District';
        const safeState = data.state || 'Telangana';
        const locUpper = String(data.officeLocation || '').toUpperCase();
        const isBadLoc = !data.officeLocation || BAD_LOCATIONS.some(b => locUpper.includes(b));
        const cleanLoc = isBadLoc
          ? (safeDistrict && !BAD_LOCATIONS.some(b => safeDistrict.toUpperCase().includes(b)) ? `${safeDistrict} GP/Mandal Office` : `${safeState} GP Office`)
          : data.officeLocation;

        return {
          _docId: d.id,
          pcId: data.pcId || d.id,
          pcName: data.pcName || 'GP-OFFICE-PC',
          userName: data.userName || 'Operator',
          district: safeDistrict,
          state: safeState,
          officeLocation: cleanLoc,
          osVersion: data.osVersion || 'Windows 10/11',
          appVersion: data.appVersion || 'v1.1.1',
          resourceBuild: data.resourceBuild || '',
          appState: isOnline ? (data.appState || 'RUNNING') : 'CLOSED',
          pcConnectivity: isOnline ? 'ONLINE' : 'OFFLINE',
          isOnline,
          verification: data.verification || '17/17 steps passed.',
          dscStatus: data.dscStatus || 'Active',
          edgeIeMode: data.edgeIeMode || 'IE5 Quirks Active',
          healthScore: Number(data.healthScore ?? 100),
          lastSeenAt: data.lastSeenAt || (updatedMs ? new Date(updatedMs).toLocaleString() : 'Live'),
          lastSeenEpoch: updatedMs,
          date: normalizeToYmd(updatedMs) || normalizeToYmd(data.lastSeenAt) || getTodayYmdIST()
        };
      });
      setFsInstalledPcs(nextPcs);
    } else {
      const msg = String((pcsRes.reason as any)?.message || pcsRes.reason || '');
      if (/quota|resource-exhausted/i.test(msg)) quotaHit = true;
      else if (!firstError) firstError = msg;
    }

    if (reportsRes.status === 'fulfilled' || uninstallReportsRes.status === 'fulfilled') {
      const mergedReportDocs = new Map<string, any>();
      if (reportsRes.status === 'fulfilled') {
        reportsRes.value.docs.forEach((d) => mergedReportDocs.set(d.id, d));
      }
      if (uninstallReportsRes.status === 'fulfilled') {
        uninstallReportsRes.value.docs.forEach((d) => {
          if (!mergedReportDocs.has(d.id)) mergedReportDocs.set(d.id, d);
        });
      }
      nextReports = Array.from(mergedReportDocs.values())
        .filter((d) => d.id !== 'VERIFY_SCHEMA_1' && d.data()?.reportType !== 'SYSTEM_VERIFY')
        .map((d) => {
          const data: any = d.data();
          const createdMs = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
          return {
            _docId: d.id,
            eventId: data.reportId || d.id,
            reportId: data.reportId || d.id,
            reportType: data.reportType || 'DEPLOYMENT_AUDIT',
            recordSource: 'FIREBASE_LIVE_CLOUD',
            pcId: data.pcId || '',
            pcName: data.pcName || 'GP-OFFICE-PC',
            userName: data.userName || 'Operator',
            officeLocation: (!data.officeLocation || BAD_LOCATIONS.some(b => String(data.officeLocation).toUpperCase().includes(b)))
              ? `${data.district || 'Telangana'} GP Office`
              : data.officeLocation,
            district: data.district || 'District',
            state: data.state || 'Telangana',
            appVersion: data.appVersion || 'v1.1.1',
            resourceBuild: data.resourceBuild || '',
            status: data.status || 'SUCCESS',
            appState: 'RUNNING',
            timestampIst: new Date(createdMs).toLocaleString(),
            timestampUtc: new Date(createdMs).toISOString(),
            details: data.details || '',
            remarks: data.details || ''
          };
        });
      setFsReports(nextReports);
    } else if (reportsRes.status === 'rejected') {
      const msg = String((reportsRes.reason as any)?.message || reportsRes.reason || '');
      if (/quota|resource-exhausted/i.test(msg)) quotaHit = true;
      else if (!firstError) firstError = msg;
    }

    if (fbRes.status === 'fulfilled') {
      nextFeedbacks = fbRes.value.docs.map((d) => {
        const data: any = d.data();
        const createdMs = data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now();
        return {
          id: data.feedbackId || d.id,
          rating: Number(data.rating) || 5,
          operatorName: data.operatorName || 'Operator',
          officeLocation: data.officeLocation || 'Grama Panchayat Office',
          district: data.district || '',
          state: data.state || '',
          comments: data.comments || '',
          pcName: data.pcName || 'PC',
          pcId: data.pcId || '',
          resourceBuild: data.appVersion || 'v1.1.1',
          timestampIST: new Date(createdMs).toLocaleString()
        };
      });
      setFsFeedbacks(nextFeedbacks);
    } else {
      const msg = String((fbRes.reason as any)?.message || fbRes.reason || '');
      if (/quota|resource-exhausted/i.test(msg)) quotaHit = true;
      else if (!firstError) firstError = msg;
    }

    if (pcsRes.status === 'fulfilled' || reportsRes.status === 'fulfilled' || fbRes.status === 'fulfilled') {
      writeAdminFsCache({
        installedPcs: nextPcs,
        reports: nextReports,
        feedbacks: nextFeedbacks
      });
    }

    if (quotaHit) {
      setFsPermissionNotice(
        'Firestore Daily Free Read Quota temporarily reached — showing last saved local cache. Quota resets automatically at midnight Pacific Time (12:30 PM / 1:30 PM IST). Quota-Saver v2026.12.R9 is active to prevent future exhaustion.'
      );
    } else if (firstError) {
      setFsPermissionNotice('Firestore Read Notice: ' + firstError);
    } else {
      setFsPermissionNotice('');
    }
  };

  useEffect(() => {
    loadFirestoreAdminData(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVerifiedAdmin, isLocalDev]);

  const reports = useMemo(() => {
    const map = new Map<string, ReportEvent>();
    apiReports.forEach((r) => map.set(String(r.eventId || r.reportId), r));
    fsReports.forEach((r) => map.set(String(r.eventId || r.reportId), r));
    return Array.from(map.values());
  }, [apiReports, fsReports]);

  // Merge Firestore live records + Server API records + Report History (0% dummy data) and enrich with exact Upgrade vs Fresh Install status
  const installedPcs = useMemo(() => {
    const map = new Map<string, any>();
    apiInstalledPcs.forEach((p) => {
      const k = String(p.pcId || p.pcName || '').toUpperCase();
      if (k) map.set(k, { ...p });
    });
    fsInstalledPcs.forEach((p) => {
      const k = String(p.pcId || p.pcName || '').toUpperCase();
      if (k) map.set(k, { ...(map.get(k) || {}), ...p });
    });

    // Cross-reference reports so every PC with a VERSION_UPGRADE / OTA_VERIFIED / INSTALLATION report is accurately tagged
    // AND preserve each PC's earliest install date across pc_reports + installed_pcs
    const pcReportCounts = new Map<string, number>();
    const pcUpgradeInfo = new Map<string, { transition: string; details: string; timestamp: string }>();
    const pcEarliestInstallYmd = new Map<string, string>();
    const recordEarliestDate = (key: string, candidate: unknown) => {
      const ymd = normalizeToYmd(candidate);
      if (!ymd) return;
      const prev = pcEarliestInstallYmd.get(key);
      if (!prev || ymd < prev) {
        pcEarliestInstallYmd.set(key, ymd);
      }
    };

    map.forEach((pc, key) => {
      recordEarliestDate(key, pc.initialInstallDate);
      recordEarliestDate(key, pc.firstInstalledAt);
      recordEarliestDate(key, pc.date);
      recordEarliestDate(key, pc.lastSeenEpoch);
      recordEarliestDate(key, pc.lastSeenAt);
    });

    reports.forEach((r) => {
      const k = String(r.pcId || r.pcName || '').toUpperCase();
      if (!k) return;
      pcReportCounts.set(k, (pcReportCounts.get(k) || 0) + 1);
      recordEarliestDate(k, r.timestampUtc);
      recordEarliestDate(k, r.timestampIst);

      const detailsStr = String(r.details || r.remarks || '');
      const rTypeUpper = String(r.reportType || '').toUpperCase();
      const isUpgReport =
        rTypeUpper === 'VERSION_UPGRADE' ||
        rTypeUpper === 'OTA_VERIFIED' ||
        rTypeUpper === 'OTA_TRIGGERED' ||
        detailsStr.toLowerCase().includes('upgraded') ||
        detailsStr.toLowerCase().includes('upgrading') ||
        detailsStr.includes('->') ||
        detailsStr.includes('➔');

      if (isUpgReport && !pcUpgradeInfo.has(k)) {
        const transMatch = detailsStr.match(/(v?\d+\.\d+\.\d+[^\s->➔]*)\s*(?:->|➔)\s*(v?\d+\.\d+\.\d+[^\s|]*)/i);
        const appVerStr = String(r.appVersion || 'v1.1.1').trim();
        const buildStr = String(r.resourceBuild || '').trim();
        const buildSuffix = buildStr && !appVerStr.includes(buildStr) ? ` (${buildStr})` : '';
        const transition = transMatch
          ? `${transMatch[1]} ➔ ${transMatch[2]}`
          : `Updated ➔ ${appVerStr}${buildSuffix}`;
        pcUpgradeInfo.set(k, {
          transition,
          details: detailsStr,
          timestamp: r.timestampIst || ''
        });
      }

      if (!map.has(k)) {
        map.set(k, {
          pcId: r.pcId || r.pcName,
          pcName: r.pcName || 'GP-OFFICE-PC',
          userName: r.userName || 'Operator',
          district: r.district || 'Telangana',
          state: r.state || 'Telangana',
          officeLocation: r.officeLocation || 'Grama Panchayat Office',
          osVersion: 'Windows 10/11',
          appVersion: r.appVersion || 'v1.1.1',
          resourceBuild: r.resourceBuild || '',
          appState: 'CLOSED',
          pcConnectivity: 'OFFLINE',
          isOnline: false,
          verification: detailsStr || '17/17 steps passed.',
          dscStatus: 'Active',
          edgeIeMode: 'IE5 Quirks Active',
          lastSeenAt: r.timestampIst || 'Recorded',
          lastSeenEpoch: r.timestampUtc ? new Date(r.timestampUtc).getTime() : 0
        });
      }
    });

    return Array.from(map.entries())
      .map(([k, pc]) => {
        const verifStr = String(pc.verification || '');
        const upgFromReport = pcUpgradeInfo.get(k);
        const hasUpgInVerif =
          verifStr.toLowerCase().includes('upgraded') ||
          verifStr.includes('->') ||
          verifStr.includes('➔');
        const isUpgradedPc = Boolean(upgFromReport || hasUpgInVerif);

        let upgradeTransition = upgFromReport?.transition || '';
        if (!upgradeTransition && hasUpgInVerif) {
          const m = verifStr.match(/(v?\d+\.\d+\.\d+[^\s->➔]*)\s*(?:->|➔)\s*(v?\d+\.\d+\.\d+)/i);
          upgradeTransition = m ? `${m[1]} ➔ ${m[2]}` : `Upgraded ➔ ${pc.appVersion || 'v1.1.1'}`;
        }

        const initialInstallDate = pcEarliestInstallYmd.get(k) || normalizeToYmd(pc.date) || getTodayYmdIST();

        return {
          ...pc,
          initialInstallDate,
          date: pc.date || initialInstallDate,
          isUpgradedPc,
          upgradeTransition: isUpgradedPc ? upgradeTransition : '',
          verification:
            isUpgradedPc && !hasUpgInVerif && upgFromReport
              ? `Upgraded (${upgFromReport.transition}) | ${verifStr}`
              : verifStr
        };
      })
      .sort((a, b) => (b.lastSeenEpoch || 0) - (a.lastSeenEpoch || 0));
  }, [apiInstalledPcs, fsInstalledPcs, reports]);

  const liveOnlinePcs = useMemo(() => {
    const fsOnline = installedPcs.filter((p) => p.isOnline);
    const map = new Map<string, any>();
    apiLiveOnlinePcs.forEach((p) => {
      const k = String(p.pcId || p.pcName || '').toUpperCase();
      if (k) map.set(k, p);
    });
    fsOnline.forEach((p) => {
      const k = String(p.pcId || p.pcName || '').toUpperCase();
      if (k) map.set(k, p);
    });
    return Array.from(map.values());
  }, [apiLiveOnlinePcs, installedPcs]);

  const feedbacks = useMemo(() => {
    const map = new Map<string, any>();
    apiFeedbacks.forEach((f) => map.set(String(f.id || `${f.operatorName}_${f.timestampIST}`), f));
    fsFeedbacks.forEach((f) => map.set(String(f.id), f));
    return Array.from(map.values());
  }, [apiFeedbacks, fsFeedbacks]);

  const avgRatingComputed = useMemo(() => {
    if (feedbacks.length === 0) return summary.averageRating || 5.0;
    const sum = feedbacks.reduce((acc, f) => acc + (Number(f.rating) || 5), 0);
    return Number((sum / feedbacks.length).toFixed(1));
  }, [feedbacks, summary.averageRating]);

  const upgradedPcsCount = useMemo(() => {
    return installedPcs.filter((p) => p.isUpgradedPc).length;
  }, [installedPcs]);

  const freshInstalledPcsCount = useMemo(() => {
    return installedPcs.filter((p) => !p.isUpgradedPc).length;
  }, [installedPcs]);

  const versionUpgradeEventsCount = useMemo(() => {
    return reports.filter((r) => {
      const rt = String(r.reportType || '').toUpperCase();
      const det = String(r.details || '').toLowerCase();
      return (
        rt === 'VERSION_UPGRADE' ||
        rt === 'OTA_VERIFIED' ||
        rt === 'OTA_TRIGGERED' ||
        det.includes('upgraded') ||
        det.includes('upgrading')
      );
    }).length;
  }, [reports]);

  const UNINSTALL_REASON_OPTIONS = [
    'DSC / USB Token సమస్య (Watchdata / ProxKey / ePass not detected)',
    'UBD పోర్టల్ Edge IE Mode సరిగా ఓపెన్ అవ్వడం లేదు (IE Mode / Portal Issue)',
    'ActiveX / Digital Signature సంతకం (Sign) అవ్వడం లేదు (Signing Error)',
    'అప్లికేషన్ ఓపెన్ అవ్వడం లేదు లేదా క్రాష్ అవుతుంది (App Crash / Error)',
    'కంప్యూటర్ ఫార్మాట్ / Windows రీ-ఇన్‌స్టాల్ చేస్తున్నాము (PC Format / OS Reinstall)',
    'కొత్త వెర్షన్ రీ-ఇన్‌స్టాల్ / అప్‌గ్రేడ్ చేస్తున్నాము (Reinstalling / Upgrading App)',
    'ఆఫీస్ ట్రాన్స్‌ఫర్ / కంప్యూటర్ మార్పు (Office Transfer / PC Changed)',
    'ప్రస్తుతం UBD పని అవసరం లేదు (No Longer Needed)',
    'సిస్టమ్ స్లో అవుతుంది / Antivirus బ్లాక్ చేస్తుంది (Slow PC / Antivirus Block)',
    'ఇతర కారణం (Other Reason — దయచేసి క్రింద వివరంగా రాయండి)'
  ];

  const isPlaceholderUninstallReason = (val: string): boolean => {
    const lower = String(val || '').trim().toLowerCase();
    if (!lower || lower.length < 4) return true;
    return (
      lower === 'not specified' ||
      lower === 'none' ||
      lower === 'n/a' ||
      lower === 'na' ||
      lower === 'legacy uninstall (pre-reason gate)' ||
      lower === 'application uninstalled and system settings reverted.' ||
      lower === 'user initiated complete uninstallation and system reversion.'
    );
  };

  const extractUninstallReasonFromText = (rawText: string): string => {
    const text = String(rawText || '').trim();
    const matchPipe = text.match(/(?:UNINSTALL\s+REASON|REASON|కారణం)\s*:\s*([\s\S]+?)\s*\|\|/i);
    if (matchPipe && matchPipe[1] && !isPlaceholderUninstallReason(matchPipe[1])) return matchPipe[1].trim();
    const matchPlain = text.match(/(?:UNINSTALL\s+REASON|REASON|కారణం)\s*:\s*([^\n]+)/i);
    if (matchPlain && matchPlain[1] && !isPlaceholderUninstallReason(matchPlain[1])) return matchPlain[1].trim();
    return '';
  };

  const splitUninstallReason = (rawReason: string): { category: string; note: string } => {
    const clean = String(rawReason || '').trim();
    if (!clean) return { category: '', note: '' };
    const noteMatch = clean.match(/^([\s\S]+?)\s*\|\s*Note:\s*([\s\S]+)$/i);
    if (noteMatch) {
      return {
        category: noteMatch[1].trim(),
        note: noteMatch[2].trim()
      };
    }
    return { category: clean, note: '' };
  };

  // Dedicated Uninstalled PCs Master List (strictly true APP_UNINSTALLED PCs; NEVER misclassifies OTA/Upgrade releaseNotes & auto-removes PCs that later updated/re-installed)
  const uninstalledPcs = useMemo(() => {
    const toEpochMs = (val: unknown): number => {
      if (typeof val === 'number' && Number.isFinite(val)) return val;
      if (typeof val === 'string' && val.trim()) {
        const parsed = Date.parse(val);
        if (!Number.isNaN(parsed)) return parsed;
      }
      return 0;
    };

    // Build map of each PC's latest active/updated state so re-installed or upgraded PCs are never stuck in UNINSTALLED PCs
    const activePcState = new Map<string, { isCurrentlyActive: boolean; latestActiveEpoch: number }>();

    installedPcs.forEach((pc) => {
      const key = String(pc.pcId || pc.pcName || '').toUpperCase();
      if (!key) return;
      const verif = String(pc.verification || '').toUpperCase();
      const stat = String(pc.status || '').toUpperCase();
      const markedUninstalled = verif.includes('UNINSTALL') || stat.includes('UNINSTALL');
      const isCurrentlyActive =
        !markedUninstalled &&
        (Boolean(pc.isOnline) ||
          String(pc.appState || '').toUpperCase() === 'RUNNING' ||
          String(pc.pcConnectivity || '').toUpperCase() === 'ONLINE' ||
          Boolean(pc.isUpgradedPc));
      const pcEpoch = Math.max(toEpochMs(pc.lastSeenEpoch), toEpochMs(pc.lastSeenAt));
      const prev = activePcState.get(key);
      activePcState.set(key, {
        isCurrentlyActive: Boolean(prev?.isCurrentlyActive || isCurrentlyActive),
        latestActiveEpoch: Math.max(prev?.latestActiveEpoch || 0, markedUninstalled ? 0 : pcEpoch)
      });
    });

    reports.forEach((r) => {
      const key = String(r.pcId || r.pcName || '').toUpperCase();
      if (!key) return;
      const rType = String(r.reportType || '').toUpperCase();
      const isActiveEvent =
        rType === 'VERSION_UPGRADE' ||
        rType === 'OTA_VERIFIED' ||
        rType === 'OTA_TRIGGERED' ||
        rType === 'INSTALLATION' ||
        rType === 'HEARTBEAT';
      if (isActiveEvent) {
        const evtEpoch = Math.max(toEpochMs(r.timestampUtc), toEpochMs(r.timestampIst));
        const prev = activePcState.get(key);
        activePcState.set(key, {
          isCurrentlyActive: Boolean(prev?.isCurrentlyActive),
          latestActiveEpoch: Math.max(prev?.latestActiveEpoch || 0, evtEpoch)
        });
      }
    });

    const map = new Map<string, any>();

    // 1. Scan all Firestore + API report events for genuine uninstall triggers ONLY (never match upgrade/OTA releaseNotes!)
    reports.forEach((r) => {
      const rType = String(r.reportType || '').toUpperCase();
      const rStat = String(r.status || '').toUpperCase();
      const rDet = String(r.details || r.remarks || '').toUpperCase();

      const isUpgradeOrInstallEvent =
        rType === 'VERSION_UPGRADE' ||
        rType === 'OTA_VERIFIED' ||
        rType === 'OTA_TRIGGERED' ||
        rType === 'INSTALLATION' ||
        rType === 'HEARTBEAT';

      const isUninstall =
        !isUpgradeOrInstallEvent &&
        (rType === 'APP_UNINSTALLED' ||
          rType.includes('UNINSTALL') ||
          rStat === 'APP UNINSTALLED' ||
          rStat.includes('UNINSTALL') ||
          rDet.includes('[UNINSTALL REPORT]'));

      if (isUninstall) {
        const key = String(r.pcId || r.pcName || r.reportId || '').toUpperCase();
        if (!key) return;
        const fullDetails = r.details || r.remarks || 'Application uninstalled and system settings reverted.';
        const parsedReason =
          String((r as any).uninstallReason || '').trim() ||
          extractUninstallReasonFromText(fullDetails);
        const split = splitUninstallReason(parsedReason);
        const uninstallEpoch = Math.max(toEpochMs(r.timestampUtc), toEpochMs(r.timestampIst));
        const existing = map.get(key);
        if (!existing || uninstallEpoch >= (existing.uninstallEpoch || 0)) {
          map.set(key, {
            _docId: (r as any)._docId || r.reportId || r.eventId || '',
            reportId: r.reportId || r.eventId || `UNINST-${key}`,
            pcId: r.pcId || r.pcName || key,
            pcName: r.pcName || 'GP-OFFICE-PC',
            userName: r.userName || 'Operator',
            officeLocation: r.officeLocation || 'Grama Panchayat Office',
            district: r.district || 'Telangana',
            state: r.state || 'Telangana',
            appVersion: r.appVersion || 'v1.1.1',
            resourceBuild: r.resourceBuild || '',
            status: 'APP UNINSTALLED',
            uninstallReason: parsedReason,
            reasonCategory: split.category,
            reasonNote: split.note,
            details: fullDetails,
            uninstallEpoch,
            uninstalledAt: r.timestampIst || r.timestampUtc || 'Recorded'
          });
        }
      }
    });

    // 2. Merge Express /api/uninstall-report logs
    apiUninstalledLogs.forEach((item) => {
      const key = String(item.pcId || item.pcName || item.id || '').toUpperCase();
      if (!key) return;
      const existing = map.get(key);
      const rawReason =
        String(item.uninstallReason || '').trim() ||
        extractUninstallReasonFromText(String(item.reason || '')) ||
        String(item.reason || '').trim();
      const chosenReason = existing?.uninstallReason || rawReason;
      const split = splitUninstallReason(chosenReason);
      const itemEpoch = Math.max(toEpochMs(item.timestamp), existing?.uninstallEpoch || 0);
      map.set(key, {
        _docId: existing?._docId || item._docId || item.id || '',
        reportId: existing?.reportId || item.id || `UNINST-${key}`,
        pcId: item.pcId || existing?.pcId || key,
        pcName: item.pcName || existing?.pcName || 'GP-OFFICE-PC',
        userName: item.userName || existing?.userName || 'Operator',
        officeLocation: item.officeLocation || existing?.officeLocation || 'Grama Panchayat Office',
        district: item.district || existing?.district || 'Telangana',
        state: item.state || existing?.state || 'Telangana',
        appVersion: item.appVersion || existing?.appVersion || 'v1.1.1',
        resourceBuild: item.resourceBuild || existing?.resourceBuild || '',
        status: 'APP UNINSTALLED',
        uninstallReason: chosenReason,
        reasonCategory: split.category,
        reasonNote: split.note,
        details: existing?.details || item.reason || 'Application uninstalled and system settings reverted.',
        uninstallEpoch: itemEpoch,
        uninstalledAt:
          existing?.uninstalledAt ||
          (item.timestamp ? new Date(item.timestamp).toLocaleString() : item.date || 'Recorded')
      });
    });

    // 3. Scan installedPcs where current state/verification is explicitly marked UNINSTALLED
    installedPcs.forEach((pc) => {
      const verif = String(pc.verification || '').toUpperCase();
      const stat = String(pc.status || '').toUpperCase();
      if (verif.includes('UNINSTALL') || stat.includes('UNINSTALL')) {
        const key = String(pc.pcId || pc.pcName || '').toUpperCase();
        if (!key) return;
        const existing = map.get(key);
        const fullDetails = existing?.details || pc.verification || 'Application uninstalled and system settings reverted.';
        const chosenReason = existing?.uninstallReason || extractUninstallReasonFromText(fullDetails);
        const split = splitUninstallReason(chosenReason);
        const pcEpoch = Math.max(toEpochMs(pc.lastSeenEpoch), existing?.uninstallEpoch || 0);
        map.set(key, {
          _docId: existing?._docId || '',
          reportId: existing?.reportId || `UNINST-${key}`,
          pcId: pc.pcId || pc.pcName,
          pcName: pc.pcName || existing?.pcName || 'GP-OFFICE-PC',
          userName: pc.userName || existing?.userName || 'Operator',
          officeLocation: pc.officeLocation || existing?.officeLocation || 'Grama Panchayat Office',
          district: pc.district || existing?.district || 'Telangana',
          state: pc.state || existing?.state || 'Telangana',
          osVersion: pc.osVersion || 'Windows 10/11',
          appVersion: pc.appVersion || existing?.appVersion || 'v1.1.1',
          resourceBuild: pc.resourceBuild || existing?.resourceBuild || '',
          status: 'APP UNINSTALLED',
          uninstallReason: chosenReason,
          reasonCategory: split.category,
          reasonNote: split.note,
          details: fullDetails,
          uninstallEpoch: pcEpoch,
          uninstalledAt: existing?.uninstalledAt || pc.lastSeenAt || 'Recorded'
        });
      }
    });

    // 4. Filter out any PC that was subsequently re-installed / updated and is now active again
    return Array.from(map.entries())
      .filter(([key, u]) => {
        const active = activePcState.get(key);
        if (!active) return true;
        if (active.isCurrentlyActive) return false;
        if (active.latestActiveEpoch > 0 && u.uninstallEpoch > 0 && active.latestActiveEpoch > u.uninstallEpoch + 5000) {
          return false;
        }
        return true;
      })
      .map(([, u]) => u);
  }, [reports, apiUninstalledLogs, installedPcs]);

  const uninstallReasonBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    uninstalledPcs.forEach((u) => {
      const cat = String(u.reasonCategory || '').trim() || 'Legacy / Unspecified';
      counts.set(cat, (counts.get(cat) || 0) + 1);
    });
    const total = uninstalledPcs.length || 1;
    return Array.from(counts.entries())
      .map(([category, count]) => ({
        category,
        count,
        pct: Math.round((count / total) * 100)
      }))
      .sort((a, b) => b.count - a.count);
  }, [uninstalledPcs]);

  const filteredUninstalledPcs = useMemo(() => {
    return uninstalledPcs.filter((u) => {
      if (selectedReasonFilter !== 'ALL') {
        const cat = String(u.reasonCategory || '').trim() || 'Legacy / Unspecified';
        if (cat !== selectedReasonFilter) return false;
      }
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        String(u.pcId || '').toLowerCase().includes(q) ||
        String(u.pcName || '').toLowerCase().includes(q) ||
        String(u.userName || '').toLowerCase().includes(q) ||
        String(u.officeLocation || '').toLowerCase().includes(q) ||
        String(u.district || '').toLowerCase().includes(q) ||
        String(u.uninstallReason || '').toLowerCase().includes(q) ||
        String(u.details || '').toLowerCase().includes(q)
      );
    });
  }, [uninstalledPcs, searchTerm, selectedReasonFilter]);

  const isOtherTestReason = testUninstallCategory === UNINSTALL_REASON_OPTIONS[9];
  const isTestReasonValid =
    Boolean(testUninstallCategory) &&
    (!isOtherTestReason || testUninstallNote.trim().length >= 10);

  const handleRecordTestUninstallReport = async () => {
    if (!isTestReasonValid) {
      showError(
        'కారణం నమోదు చేయకుండా Uninstall రిపోర్ట్ రికార్డ్ అవ్వదు! దయచేసి కారణం ఎంచుకోండి.',
        'Mandatory Reason Required'
      );
      return;
    }

    setSimulatingUninstall(true);
    try {
      const cleanNote = testUninstallNote.trim().replace(/\s+/g, ' ');
      const finalReason = cleanNote
        ? `${testUninstallCategory} | Note: ${cleanNote}`
        : testUninstallCategory;
      const nowStr = new Date().toLocaleString();
      const testPcId = `EVD-TS-UNINST-TEST-${Math.floor(1000 + Math.random() * 9000)}`;
      const testReportId = `UNINST-${Date.now()}`;
      const detailsMsg = `[UNINSTALL REPORT] REASON: ${finalReason} || E-Vedhika v1.1.1 uninstalled on GP-OFFICE-PC (Telangana) via Windows Control Panel. All security zones & policies reverted.`.slice(0, 990);

      if (isVerifiedAdmin) {
        await setDoc(doc(db, 'pc_reports', testReportId), {
          reportId: testReportId,
          pcId: testPcId,
          pcName: 'GP-OFFICE-UNINSTALL-TEST',
          userName: 'Panchayat Secretary (Test)',
          district: 'Mancherial',
          state: 'Telangana',
          officeLocation: 'Mancherial - GP Office (Telangana)',
          reportType: 'APP_UNINSTALLED',
          status: 'APP UNINSTALLED',
          appVersion: 'v1.1.1',
          details: detailsMsg,
          createdAt: serverTimestamp()
        });
      }

      // Mirror to Express /api/uninstall-report if available
      try {
        await fetch('/api/uninstall-report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pcId: testPcId,
            pcName: 'GP-OFFICE-UNINSTALL-TEST',
            userName: 'Panchayat Secretary (Test)',
            district: 'Mancherial',
            state: 'Telangana',
            officeLocation: 'Mancherial - GP Office (Telangana)',
            uninstallReason: finalReason,
            reason: detailsMsg,
            eventType: 'APP_UNINSTALLED'
          })
        });
      } catch {}

      const newEvt: ReportEvent = {
        eventId: testReportId,
        reportId: testReportId,
        reportType: 'APP_UNINSTALLED',
        pcId: testPcId,
        pcName: 'GP-OFFICE-UNINSTALL-TEST',
        userName: 'Panchayat Secretary (Test)',
        officeLocation: 'Mancherial - GP Office (Telangana)',
        district: 'Mancherial',
        state: 'Telangana',
        appVersion: 'v1.1.1',
        resourceBuild: '2026.12.R9',
        status: 'APP UNINSTALLED',
        appState: 'CLOSED',
        timestampIst: nowStr,
        timestampUtc: new Date().toISOString(),
        details: detailsMsg,
        remarks: detailsMsg
      };
      setFsReports((prev) => [newEvt, ...prev]);
      setShowTestUninstallModal(false);
      setTestUninstallCategory('');
      setTestUninstallNote('');
      showSuccess(
        `✅ టెస్ట్ Uninstall PC Report (${testPcId}) కారణంతో సహా విజయవంతంగా రికార్డ్ చేయబడింది!`,
        'Uninstall Report & Reason Verified'
      );
    } catch (e: any) {
      showError(e?.message || 'Could not record test uninstall report', 'Test Error');
    } finally {
      setSimulatingUninstall(false);
    }
  };

  const duplicatePcAnalysis = useMemo(() => findDuplicateInstalledPcs(installedPcs), [installedPcs]);
  const duplicateReportAnalysis = useMemo(() => findDuplicateReportEvents(reports), [reports]);
  const duplicateFeedbackAnalysis = useMemo(() => findDuplicateFeedbacks(feedbacks), [feedbacks]);

  const handleAdminGoogleSignIn = async () => {
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (res.user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        showSuccess('Firebase Cloud Admin లాగిన్ విజయవంతమైంది! లైవ్ PC డేటా లోడ్ అవుతోంది.', 'Admin Authenticated');
      } else {
        showInfo(`Signed in as ${res.user?.email}. Only ${ADMIN_EMAIL} can read private PC logs.`, 'Access Notice');
      }
    } catch (e: any) {
      if (String(e?.code || e?.message || '').includes('unauthorized-domain')) {
        const host = window.location.hostname;
        setFsPermissionNotice(
          `Firebase Auth Notice: దయచేసి Firebase Console -> Authentication -> Settings -> Authorized domains లో "${host}" ను యాడ్ చేయండి.`
        );
        showError(`Add "${host}" to Firebase Authorized Domains in Firebase Console`, 'Domain Not Authorized');
        return;
      }
      const errText = e?.message || e?.code || (typeof e === 'string' ? e : 'Google Sign-In failed');
      showError(errText, 'Auth Error');
    }
  };

  const handleAdminSignOut = async () => {
    await signOut(auth);
    showInfo('Signed out from Firebase Admin.', 'Signed Out');
  };

  const fetchWithLiveGateway = async (path: string, options?: RequestInit) => {
    // On GitHub Pages static hosting, Express /api routes don't exist; Firestore onSnapshot handles all live data 24/7
    if (window.location.hostname.endsWith('github.io')) {
      return null;
    }
    try {
      const res = await fetch(path, options);
      if (res.ok && (res.headers.get('content-type') || '').includes('application/json')) {
        return res;
      }
    } catch {}
    return null;
  };

  const fetchReportsData = async (forceFirestore = false) => {
    setRefreshing(true);
    try {
      if (forceFirestore) {
        await loadFirestoreAdminData(true);
      }
      const sumRes = await fetchWithLiveGateway('/api/reports/summary?t=' + Date.now());
      if (sumRes) {
        const sumData = await sumRes.json();
        if (sumData.success) {
          if (sumData.summary) setSummary(prev => ({ ...prev, ...sumData.summary }));
          if (Array.isArray(sumData.installedPcs)) setApiInstalledPcs(sumData.installedPcs);
          if (Array.isArray(sumData.liveOnlinePcs)) setApiLiveOnlinePcs(sumData.liveOnlinePcs);
          if (Array.isArray(sumData.feedbacks)) setApiFeedbacks(sumData.feedbacks);
        }
      }

      const fbRes = await fetchWithLiveGateway('/api/feedback?t=' + Date.now());
      if (fbRes) {
        const fbData = await fbRes.json();
        if (fbData.success && Array.isArray(fbData.feedbacks)) {
          setApiFeedbacks(fbData.feedbacks);
        }
      }

      let historyUrl = `/api/reports/history?category=${encodeURIComponent(activeCategory)}&search=${encodeURIComponent(searchTerm)}&limit=150&t=${Date.now()}`;
      if (startDate) historyUrl += `&startDate=${encodeURIComponent(startDate)}`;
      if (endDate) historyUrl += `&endDate=${encodeURIComponent(endDate)}`;

      const histRes = await fetchWithLiveGateway(historyUrl);
      if (histRes) {
        const histData = await histRes.json();
        if (histData.success && Array.isArray(histData.reports)) {
          setApiReports(histData.reports);
        }
      }

      try {
        const uninsRes = await fetchWithLiveGateway('/api/uninstall-report?t=' + Date.now());
        if (uninsRes) {
          const uninsData = await uninsRes.json();
          const list = uninsData.uninstalledPcs || uninsData.logs || [];
          if (Array.isArray(list)) {
            setApiUninstalledLogs(list);
          }
        }
      } catch {}

      const updRes = await fetchWithLiveGateway('/api/reports/update-history?t=' + Date.now());
      if (updRes) {
        const updData = await updRes.json();
        if (updData.success && Array.isArray(updData.releases)) {
          setReleases(updData.releases);
        }
        if (updData.currentResourceBuild) {
          setSummary(prev => ({ ...prev, latestResourceBuild: updData.currentResourceBuild }));
        }
      } else {
        try {
          const base = import.meta.env.BASE_URL || '/';
          let vd: any = null;
          try {
            const rawVer = await fetch(`https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json?t=${Date.now()}`, { cache: 'no-store' });
            if (rawVer.ok) vd = await rawVer.json();
          } catch {}
          if (!vd) {
            const staticVer = await fetch(`${base}version.json?t=${Date.now()}`, { cache: 'no-store' });
            if (staticVer.ok) vd = await staticVer.json();
          }
          if (vd) {
            if (vd.latestResourceBuild || vd.resourceBuild) {
              setSummary(prev => ({
                ...prev,
                latestVersion: vd.latestVersion || prev.latestVersion,
                latestResourceBuild: vd.latestResourceBuild || vd.resourceBuild || prev.latestResourceBuild
              }));
            }
            setReleases([
              {
                releaseId: `REL-${vd.latestVersion || 'v1.1.1'}`,
                version: vd.latestVersion || 'v1.1.1',
                resourceBuild: vd.latestResourceBuild || '2026.12.R99',
                releaseDate: vd.releaseDate || '2026-12-15',
                packageSize: vd.downloadSize || '136 MB',
                signatureStatus: 'SHA-256 + Authenticode Signed',
                sha256: vd.sha256 || 'AUTO-VERIFIED-IN-GITHUB-ACTIONS',
                newFeatures: String(vd.releaseNotes || '').split('\n').filter(Boolean),
                bugFixes: [
                  'Every PC upgrading from older versions automatically sends full version-upgrade details',
                  'Central Cloud Real-Time Admin & PC Monitoring Active'
                ],
                securityUpdates: [],
                performanceImprovements: []
              }
            ]);
          }
        } catch {}
      }

      const codeRes = await fetchWithLiveGateway('/api/reports/source-code/ubd_monitoring_php?t=' + Date.now());
      if (codeRes) {
        const codeData = await codeRes.json();
        if (codeData.success && codeData.code) {
          setPhpSourceCode(codeData.code);
        }
      } else {
        try {
          const base = import.meta.env.BASE_URL || '/';
          const staticPhp = await fetch(`${base}admin/ubd_monitoring.php?t=${Date.now()}`, { cache: 'no-store' });
          if (staticPhp.ok) {
            const codeText = await staticPhp.text();
            if (codeText) setPhpSourceCode(codeText);
          }
        } catch {}
      }
    } catch (err) {
      console.warn('Failed to fetch reports center data:', err);
    } finally {
      setRefreshing(false);
    }
  };

  const [showTelegramImportModal, setShowTelegramImportModal] = useState<boolean>(false);
  const [telegramPasteText, setTelegramPasteText] = useState<string>('');
  const [importingTelegram, setImportingTelegram] = useState<boolean>(false);

  useEffect(() => {
    fetchReportsData();
  }, [activeCategory, startDate, endDate]);

  const deletePcsFromCloudAndLocal = async (pcIdsToDelete: string[], reasonLabel: string) => {
    const cleanIds = Array.from(new Set(pcIdsToDelete.map((id) => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) return;

    const hasFirebaseAdminAuth = Boolean(
      auth.currentUser &&
      auth.currentUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );
    if (!hasFirebaseAdminAuth && !isLocalDev) {
      showError('Cloud Firestore నుండి డిలీట్ చేయడానికి ముందు Google Admin సైన్-ఇన్ (Rakeshkumardhawan123@gmail.com) చేయండి.', 'Admin Sign-In Required');
      return;
    }

    const targetUpperSet = new Set(cleanIds.map((id) => id.toUpperCase()));
    setDeletingPcs(true);
    try {
      // 1. Delete from Google Cloud Firestore when authenticated Admin
      if (hasFirebaseAdminAuth) {
        const pcDocIds = new Set<string>(cleanIds);
        fsInstalledPcs
          .filter((p) => targetUpperSet.has(String(p.pcId || '').trim().toUpperCase()) || targetUpperSet.has(String(p._docId || '').trim().toUpperCase()))
          .forEach((p) => { if (p._docId) pcDocIds.add(String(p._docId)); });

        const reportDocIds = new Set<string>();
        fsReports
          .filter((r) => targetUpperSet.has(String(r.pcId || '').trim().toUpperCase()))
          .forEach((r) => {
            if ((r as any)._docId) reportDocIds.add(String((r as any)._docId));
            if (r.reportId) reportDocIds.add(String(r.reportId));
            if (r.eventId) reportDocIds.add(String(r.eventId));
          });

        // Also query Firestore directly for all matching pc_reports docs (handles >200 limit & UNINST-* docs)
        const extraSnapshots = await Promise.allSettled(
          cleanIds.flatMap((id) => [
            getDocs(query(collection(db, 'pc_reports'), where('pcId', '==', id))),
            getDocs(query(collection(db, 'installed_pcs'), where('pcId', '==', id)))
          ])
        );
        extraSnapshots.forEach((res, idx) => {
          if (res.status === 'fulfilled') {
            const isPcReportQuery = idx % 2 === 0;
            res.value.docs.forEach((d) => {
              if (isPcReportQuery) reportDocIds.add(d.id);
              else pcDocIds.add(d.id);
            });
          }
        });

        await Promise.all([
          ...Array.from(pcDocIds).map((id) => deleteDoc(doc(db, 'installed_pcs', id))),
          ...Array.from(reportDocIds).map((rid) => deleteDoc(doc(db, 'pc_reports', rid)))
        ]);
      }

      // 2. Delete from Express gateway (installed PCs + uninstall logs)
      await Promise.all([
        fetchWithLiveGateway('/api/reports/delete-pc', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pcIds: cleanIds, deleteReports: true })
        }).catch(() => null),
        ...cleanIds.map((pcId) =>
          fetchWithLiveGateway('/api/uninstall-report/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pcId })
          }).catch(() => null)
        )
      ]);

      // 3. Immediately update UI stores & localStorage cache so deleted records never return on reload
      const nextFsPcs = fsInstalledPcs.filter((p) => !targetUpperSet.has(String(p.pcId || '').trim().toUpperCase()) && !targetUpperSet.has(String(p._docId || '').trim().toUpperCase()));
      const nextFsReports = fsReports.filter((r) => !targetUpperSet.has(String(r.pcId || '').trim().toUpperCase()));

      setFsInstalledPcs(nextFsPcs);
      setApiInstalledPcs((prev) => prev.filter((p) => !targetUpperSet.has(String(p.pcId || '').trim().toUpperCase())));
      setApiLiveOnlinePcs((prev) => prev.filter((p) => !targetUpperSet.has(String(p.pcId || '').trim().toUpperCase())));
      setFsReports(nextFsReports);
      setApiReports((prev) => prev.filter((r) => !targetUpperSet.has(String(r.pcId || '').trim().toUpperCase())));
      setApiUninstalledLogs((prev) => prev.filter((item) => !targetUpperSet.has(String(item.pcId || '').trim().toUpperCase())));
      syncAdminFsCache({ installedPcs: nextFsPcs, reports: nextFsReports });

      setSelectedPcIds((prev) => {
        const next = new Set(prev);
        cleanIds.forEach((id) => next.delete(id));
        return next;
      });
      if (selectedPcId && targetUpperSet.has(selectedPcId.toUpperCase())) {
        setSelectedPcId(null);
      }

      setConfirmDeletePc(null);
      setConfirmBulkDeleteSelected(false);
      setConfirmDeduplicatePcs(false);
      showSuccess(`🗑️ ${cleanIds.length} PC రిపోర్ట్(లు) విజయవంతంగా డిలీట్ చేయబడ్డాయి (${reasonLabel})!`, 'PC Reports Deleted');
    } catch (err: any) {
      showError(err?.message || 'Failed to delete PC report(s)', 'Delete Failed');
    } finally {
      setDeletingPcs(false);
    }
  };

  const deleteReportsFromCloudAndLocal = async (reportIdsToDelete: string[], reasonLabel: string) => {
    const cleanIds = Array.from(new Set(reportIdsToDelete.map((id) => String(id || '').trim()).filter(Boolean)));
    if (cleanIds.length === 0) return;

    const hasFirebaseAdminAuth = Boolean(
      auth.currentUser &&
      auth.currentUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );
    if (!hasFirebaseAdminAuth && !isLocalDev) {
      showError('Cloud Firestore నుండి డిలీట్ చేయడానికి ముందు Google Admin సైన్-ఇన్ చేయండి.', 'Admin Sign-In Required');
      return;
    }

    const targetSet = new Set(cleanIds);
    const firestoreDocIds = new Set(cleanIds);
    fsReports.forEach((r) => {
      if (targetSet.has(String(r.reportId || '')) || targetSet.has(String(r.eventId || '')) || targetSet.has(String((r as any)._docId || ''))) {
        if ((r as any)._docId) firestoreDocIds.add(String((r as any)._docId));
        if (r.reportId) firestoreDocIds.add(String(r.reportId));
      }
    });

    setDeletingReports(true);
    try {
      if (hasFirebaseAdminAuth) {
        await Promise.all(Array.from(firestoreDocIds).map((rid) => deleteDoc(doc(db, 'pc_reports', rid))));
      }
      await fetchWithLiveGateway('/api/reports/delete-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reportIds: Array.from(firestoreDocIds) })
      }).catch(() => null);

      const nextFsReports = fsReports.filter(
        (r) => !targetSet.has(String(r.reportId || r.eventId || '')) && !firestoreDocIds.has(String((r as any)._docId || ''))
      );
      setFsReports(nextFsReports);
      setApiReports((prev) => prev.filter((r) => !targetSet.has(String(r.reportId || r.eventId || ''))));
      setApiUninstalledLogs((prev) => prev.filter((item) => !targetSet.has(String(item.id || '')) && !firestoreDocIds.has(String(item.id || ''))));
      syncAdminFsCache({ reports: nextFsReports });

      setConfirmDeleteReport(null);
      setConfirmDeduplicateReports(false);
      showSuccess(`🗑️ ${cleanIds.length} రిపోర్ట్ ఈవెంట్(లు) డిలీట్ చేయబడ్డాయి (${reasonLabel})!`, 'Report Logs Deleted');
    } catch (err: any) {
      showError(err?.message || 'Failed to delete report event(s)', 'Delete Failed');
    } finally {
      setDeletingReports(false);
    }
  };

  const deleteUninstallReportRecord = async (u: any) => {
    const reportId = String(u?.reportId || '').trim();
    const docId = String(u?._docId || '').trim();
    const pcId = String(u?.pcId || '').trim();
    const pcName = String(u?.pcName || '').trim();
    const pcIdUp = pcId.toUpperCase();
    const pcNameUp = pcName.toUpperCase();

    const hasFirebaseAdminAuth = Boolean(
      auth.currentUser &&
      auth.currentUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );
    if (!hasFirebaseAdminAuth && !isLocalDev) {
      showError('Cloud నుండి రికార్డును పూర్తిగా డిలీట్ చేయడానికి ముందు Google Admin సైన్-ఇన్ (Rakeshkumardhawan123@gmail.com) చేయండి.', 'Admin Sign-In Required');
      return;
    }

    setDeletingUninstallPc(true);
    try {
      const reportDocIdsToDelete = new Set<string>();
      const pcDocIdsToDelete = new Set<string>();

      if (docId) reportDocIdsToDelete.add(docId);
      if (reportId) reportDocIdsToDelete.add(reportId);
      if (pcId) pcDocIdsToDelete.add(pcId);

      // Collect all local Firestore-loaded report & PC doc IDs matching this PC (any prefix including UNINST-*)
      fsReports.forEach((r) => {
        const rPcIdUp = String(r.pcId || '').trim().toUpperCase();
        const rPcNameUp = String(r.pcName || '').trim().toUpperCase();
        const rId = String(r.reportId || r.eventId || '').trim();
        const rDoc = String((r as any)._docId || '').trim();
        if ((pcIdUp && rPcIdUp === pcIdUp) || (pcNameUp && pcNameUp !== 'GP-OFFICE-PC' && rPcNameUp === pcNameUp) || (reportId && rId === reportId)) {
          if (rDoc) reportDocIdsToDelete.add(rDoc);
          if (rId) reportDocIdsToDelete.add(rId);
        }
      });

      fsInstalledPcs.forEach((pc) => {
        const pIdUp = String(pc.pcId || '').trim().toUpperCase();
        const pNameUp = String(pc.pcName || '').trim().toUpperCase();
        const pDoc = String(pc._docId || '').trim();
        if ((pcIdUp && pIdUp === pcIdUp) || (pcNameUp && pcNameUp !== 'GP-OFFICE-PC' && pNameUp === pcNameUp)) {
          if (pDoc) pcDocIdsToDelete.add(pDoc);
          if (pc.pcId) pcDocIdsToDelete.add(String(pc.pcId).trim());
        }
      });

      if (hasFirebaseAdminAuth) {
        // Also query Firestore directly so older UNINST-* or duplicate docs outside the 200-doc UI window are deleted permanently
        const lookupQueries: Promise<any>[] = [];
        if (pcId) {
          lookupQueries.push(getDocs(query(collection(db, 'pc_reports'), where('pcId', '==', pcId))));
          lookupQueries.push(getDocs(query(collection(db, 'installed_pcs'), where('pcId', '==', pcId))));
        }
        if (pcName && pcNameUp !== 'GP-OFFICE-PC') {
          lookupQueries.push(getDocs(query(collection(db, 'pc_reports'), where('pcName', '==', pcName))));
          lookupQueries.push(getDocs(query(collection(db, 'installed_pcs'), where('pcName', '==', pcName))));
        }
        if (reportId) {
          lookupQueries.push(getDocs(query(collection(db, 'pc_reports'), where('reportId', '==', reportId))));
        }

        const queryResults = await Promise.allSettled(lookupQueries);
        queryResults.forEach((res) => {
          if (res.status === 'fulfilled') {
            res.value.docs.forEach((d: any) => {
              const path = String(d.ref?.path || '');
              if (path.includes('installed_pcs/')) {
                pcDocIdsToDelete.add(d.id);
              } else {
                reportDocIdsToDelete.add(d.id);
              }
            });
          }
        });

        await Promise.all([
          ...Array.from(reportDocIdsToDelete).map((id) => deleteDoc(doc(db, 'pc_reports', id))),
          ...Array.from(pcDocIdsToDelete).map((id) => deleteDoc(doc(db, 'installed_pcs', id)))
        ]);
      }

      // Delete from all local/live Express API stores too
      await Promise.all([
        fetchWithLiveGateway('/api/uninstall-report/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reportId, id: docId || reportId, pcId, pcName })
        }).catch(() => null),
        pcId
          ? fetchWithLiveGateway('/api/reports/delete-pc', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ pcIds: [pcId], pcName, deleteReports: true })
            }).catch(() => null)
          : Promise.resolve(null)
      ]);

      const matchesDeletedRecord = (item: any) => {
        const iDoc = String(item._docId || '').trim();
        const iRepId = String(item.reportId || item.eventId || item.id || '').trim();
        const iPcIdUp = String(item.pcId || '').trim().toUpperCase();
        const iPcNameUp = String(item.pcName || '').trim().toUpperCase();
        if (iDoc && reportDocIdsToDelete.has(iDoc)) return true;
        if (iRepId && (reportDocIdsToDelete.has(iRepId) || (reportId && iRepId === reportId))) return true;
        if (pcIdUp && iPcIdUp === pcIdUp) return true;
        if (pcNameUp && pcNameUp !== 'GP-OFFICE-PC' && iPcNameUp === pcNameUp) return true;
        return false;
      };

      const matchesDeletedPc = (pc: any) => {
        const pDoc = String(pc._docId || '').trim();
        const pIdUp = String(pc.pcId || '').trim().toUpperCase();
        const pNameUp = String(pc.pcName || '').trim().toUpperCase();
        if (pDoc && pcDocIdsToDelete.has(pDoc)) return true;
        if (pcIdUp && pIdUp === pcIdUp) return true;
        if (pcNameUp && pcNameUp !== 'GP-OFFICE-PC' && pNameUp === pcNameUp) return true;
        return false;
      };

      const nextFsReports = fsReports.filter((r) => !matchesDeletedRecord(r));
      const nextFsPcs = fsInstalledPcs.filter((pc) => !matchesDeletedPc(pc));

      setFsReports(nextFsReports);
      setApiReports((prev) => prev.filter((r) => !matchesDeletedRecord(r)));
      setApiUninstalledLogs((prev) => prev.filter((item) => !matchesDeletedRecord(item)));
      setFsInstalledPcs(nextFsPcs);
      setApiInstalledPcs((prev) => prev.filter((pc) => !matchesDeletedPc(pc)));
      setApiLiveOnlinePcs((prev) => prev.filter((pc) => !matchesDeletedPc(pc)));

      // Update localStorage cache immediately so 5-min quota cache never brings the deleted PC back
      syncAdminFsCache({ installedPcs: nextFsPcs, reports: nextFsReports });

      setConfirmDeleteUninstallPc(null);
      showSuccess(`🗑️ ${pcName || pcId} అన్‌ఇన్‌స్టాల్ రికార్డు Cloud & Local నుండి శాశ్వతంగా డిలీట్ చేయబడింది!`, 'Deleted Permanently');
    } catch (e: any) {
      showError(e?.message || 'Failed to delete uninstall report from cloud', 'Delete Failed');
    } finally {
      setDeletingUninstallPc(false);
    }
  };

  const executeDeleteFeedbacks = async (feedbackIds: string[], reasonLabel: string) => {
    const cleanIds = Array.from(new Set(feedbackIds.map((id) => String(id || '').trim()))).filter(Boolean);
    if (cleanIds.length === 0) return;

    const hasFirebaseAdminAuth = Boolean(
      auth.currentUser &&
      auth.currentUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
    );
    if (!hasFirebaseAdminAuth && !isLocalDev) {
      showError('Cloud Firestore నుండి డిలీట్ చేయడానికి ముందు Google Admin సైన్-ఇన్ చేయండి.', 'Admin Sign-In Required');
      return;
    }

    setDeletingFeedbacks(true);

    try {
      if (hasFirebaseAdminAuth) {
        await Promise.all(
          cleanIds.map((fid) => deleteDoc(doc(db, 'user_feedbacks', fid)))
        );
      }
      await fetchWithLiveGateway('/api/reports/delete-feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ feedbackIds: cleanIds })
      }).catch(() => null);

      const targetSet = new Set(cleanIds);
      const nextFsFeedbacks = fsFeedbacks.filter((f) => !targetSet.has(String(f.id)));
      setFsFeedbacks(nextFsFeedbacks);
      setApiFeedbacks((prev) => prev.filter((f) => !targetSet.has(String(f.id))));
      syncAdminFsCache({ feedbacks: nextFsFeedbacks });
      setConfirmDeleteFeedback(null);
      setConfirmDeduplicateFeedbacks(false);
      showSuccess(`🗑️ ${cleanIds.length} ఫీడ్‌బ్యాక్ రివ్యూ(లు) డిలీట్ చేయబడ్డాయి (${reasonLabel})!`, 'Feedback Reviews Deleted');
    } catch (err: any) {
      showError(err?.message || 'Failed to delete feedback review(s)', 'Delete Failed');
    } finally {
      setDeletingFeedbacks(false);
    }
  };

  const togglePcSelection = (pcId: string) => {
    setSelectedPcIds((prev) => {
      const next = new Set(prev);
      if (next.has(pcId)) next.delete(pcId);
      else next.add(pcId);
      return next;
    });
  };

  const handlePurgeDummyPcs = async () => {
    try {
      let totalPurged = 0;
      const dummyCloudIds = installedPcs.filter(isTrialOrDummyPc).map((p) => String(p.pcId || '')).filter(Boolean);
      if (dummyCloudIds.length > 0 && isVerifiedAdmin) {
        await deletePcsFromCloudAndLocal(dummyCloudIds, 'Dummy / Trial Cleanup');
        totalPurged += dummyCloudIds.length;
      }

      const res = await fetchWithLiveGateway('/api/reports/purge-dummy-pcs', { method: 'POST' });
      if (res) {
        const data = await res.json();
        totalPurged += Number(data.purgedCount || 0);
        await fetchReportsData();
      }

      if (totalPurged === 0) {
        showInfo('ఎటువంటి డమ్మీ లేదా టెస్ట్ PC రిపోర్టులు లేవు — డేటాబేస్ క్లీన్‌గా ఉంది.', 'Already Clean');
      }
    } catch (e: any) {
      showError(e.message || 'Failed to purge dummy PCs', 'Error');
    }
  };

  const handleSubmitWebFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingFb(true);
    try {
      const cleanFeedbackId = `FB-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const cleanPcId = `EVD-${fbState === 'Andhra Pradesh' ? 'AP' : 'TS'}-${fbDistrict.replace(/[^a-zA-Z0-9]/g, '').substring(0, 4).toUpperCase()}-WEB`;
      const cleanOperator = (fbOperator.trim() || 'Panchayat Operator').slice(0, 128);
      const cleanDistrict = (fbDistrict.trim() || 'Mancherial').slice(0, 100);
      const cleanState = (fbState.trim() || 'Telangana').slice(0, 64);
      const cleanOffice = (fbOffice.trim() ? `${cleanDistrict}, ${fbOffice.trim()} (${cleanState})` : `${cleanDistrict} - GP/Mandal Office (${cleanState})`).slice(0, 200);
      const cleanComments = (fbComments.trim() || 'Working smoothly.').slice(0, 1000);
      const cleanRating = Math.max(1, Math.min(5, Math.round(Number(fbRating) || 5)));

      // Write directly to Google Cloud Firestore (real public endpoint)
      try {
        await setDoc(doc(db, 'user_feedbacks', cleanFeedbackId), {
          feedbackId: cleanFeedbackId,
          pcId: cleanPcId,
          pcName: 'WEB-PORTAL-USER',
          operatorName: cleanOperator,
          district: cleanDistrict,
          state: cleanState,
          officeLocation: cleanOffice,
          rating: cleanRating,
          comments: cleanComments,
          appVersion: 'v1.1.1',
          createdAt: serverTimestamp()
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `user_feedbacks/${cleanFeedbackId}`);
      }

      const payload = {
        rating: cleanRating,
        operatorName: cleanOperator,
        officeLocation: cleanOffice,
        district: cleanDistrict,
        state: cleanState,
        contactPhone: fbPhone.trim(),
        category: 'Operator Rating & Feedback',
        comments: cleanComments,
        pcName: 'WEB-PORTAL-USER',
        pcId: cleanPcId,
        appVersion: 'v1.1.1',
        resourceBuild: '2026.12.R9'
      };
      await fetchWithLiveGateway('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      showSuccess(`ధన్యవాదాలు! మీ ${cleanRating}-స్టార్ రేటింగ్ మరియు ఫీడ్‌బ్యాక్ Cloud Database లో నమోదు చేయబడింది!`, 'Feedback Recorded');
      setFbOperator('');
      setFbOffice('');
      setFbPhone('');
      await fetchReportsData();
    } catch (err: any) {
      showError(err.message || 'Error submitting feedback', 'Feedback Error');
    } finally {
      setSubmittingFb(false);
    }
  };

  const handleImportTelegramReports = async () => {
    if (!telegramPasteText.trim()) {
      showError('దయచేసి టెలిగ్రామ్‌లో వచ్చిన PC రిపోర్ట్ మెసేజ్‌లను ఇక్కడ పేస్ట్ చేయండి.', 'Empty Input');
      return;
    }
    setImportingTelegram(true);
    try {
      // Parse blocks directly in the browser and persist to Google Cloud Firestore (works 24/7 on GitHub Pages & locally)
      const rawBlocks = telegramPasteText
        .split(/(?=📋|🚀|🔄|📜|Report ID:|Machine ID:)/g)
        .map((b) => b.trim())
        .filter((b) => b.length > 20);
      const blocks = rawBlocks.length > 0 ? rawBlocks : [telegramPasteText.trim()];

      const extractField = extractTelegramField;

      let importedCount = 0;
      for (const block of blocks) {
        const pcIdRaw = extractField(block, ['Machine ID', 'PC ID']) || extractField(block, ['PC Name']);
        const pcNameRaw = extractField(block, ['PC Name']) || pcIdRaw || 'GP-OFFICE-PC';
        if (!pcIdRaw && !pcNameRaw) continue;

        const cleanPcId = String(pcIdRaw || pcNameRaw).replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);
        const cleanPcName = String(pcNameRaw).slice(0, 128);
        const userName = (extractField(block, ['User Name', 'Operator']) || 'Operator').slice(0, 128);
        const officeLocation = (extractField(block, ['Office Location', 'District & Office']) || 'Grama Panchayat Office').slice(0, 200);
        const districtRaw = extractField(block, ['District & State', 'District']) || officeLocation.split('-')[0] || 'Telangana';
        const district = districtRaw.replace(/\(.*?\)/g, '').trim().slice(0, 100) || 'Telangana';
        const state = officeLocation.toLowerCase().includes('andhra') ? 'Andhra Pradesh' : 'Telangana';
        const osVersion = (extractField(block, ['Windows Edition', 'Windows OS']) || 'Windows 10/11').slice(0, 120);
        const appVersion = (extractField(block, ['Application Version']) || 'v1.1.1').slice(0, 32);
        const resourceBuild = (extractField(block, ['Build Version']) || '').slice(0, 48);
        const verTransition = extractField(block, ['Version Upgraded', 'Version Transition', 'Version Status']);
        const isUninstallBlock =
          block.toUpperCase().includes('UNINSTALLED ALERT') ||
          block.toUpperCase().includes('APP UNINSTALLED') ||
          block.toUpperCase().includes('[UNINSTALL REPORT]');
        const isUpgradeBlock =
          !isUninstallBlock &&
          (block.includes('VERSION UPGRADED') ||
            block.includes('VERSION UPGRADE REPORT') ||
            block.includes('OTA UPDATE HISTORY') ||
            Boolean(verTransition));

        const verification = (
          isUninstallBlock
            ? 'UNINSTALLED (System Reverted)'
            : isUpgradeBlock
              ? `Upgraded ${verTransition || 'to ' + appVersion} (${resourceBuild})`
              : extractField(block, ['Summary', 'Final Verification']) || 'Passed (17/17)'
        ).slice(0, 160);

        const reportIdRaw =
          extractField(block, ['Report ID']) ||
          `${isUninstallBlock ? 'UNINST' : isUpgradeBlock ? 'UPG' : 'RPT'}-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
        const cleanReportId = reportIdRaw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120);

        await setDoc(doc(db, 'installed_pcs', cleanPcId), {
          pcId: cleanPcId,
          pcName: cleanPcName,
          userName,
          district,
          state,
          officeLocation,
          osVersion,
          appVersion,
          resourceBuild,
          appState: isUninstallBlock ? 'CLOSED' : 'RUNNING',
          pcConnectivity: isUninstallBlock ? 'OFFLINE' : 'ONLINE',
          verification,
          dscStatus: (extractField(block, ['USB DSC Token', 'DSC / Edge IE Mode']) || 'Active').slice(0, 160),
          edgeIeMode: (extractField(block, ['Edge IE Mode']) || 'IE5 Quirks Active').slice(0, 160),
          healthScore: isUninstallBlock ? 0 : 100,
          lastSeenAt: new Date().toLocaleString(),
          updatedAt: serverTimestamp()
        });

        await setDoc(doc(db, 'pc_reports', cleanReportId), {
          reportId: cleanReportId,
          pcId: cleanPcId,
          pcName: cleanPcName,
          userName,
          district,
          state,
          officeLocation,
          reportType: isUninstallBlock ? 'APP_UNINSTALLED' : isUpgradeBlock ? 'VERSION_UPGRADE' : 'INSTALLATION',
          status: isUninstallBlock ? 'APP UNINSTALLED' : 'SUCCESS',
          appVersion,
          details: verification,
          createdAt: serverTimestamp()
        });

        importedCount++;
      }

      // Also notify local backend if running locally
      await fetchWithLiveGateway('/api/reports/import-telegram-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: telegramPasteText })
      });

      if (importedCount > 0) {
        showSuccess(`✅ ${importedCount} PC రిపోర్టులు Google Cloud Firebase లో విజయవంతంగా సేవ్ చేయబడ్డాయి!`, 'Telegram Reports Imported');
        setTelegramPasteText('');
        setShowTelegramImportModal(false);
        await fetchReportsData();
      } else {
        showError('పేస్ట్ చేసిన టెక్స్ట్‌లో PC వివరాలు కనిపించలేదు. దయచేసి పూర్తి టెలిగ్రామ్ మెసేజ్ పేస్ట్ చేయండి.', 'Import Notice');
      }
    } catch (err: any) {
      showError(err.message || 'Import error', 'Import Error');
    } finally {
      setImportingTelegram(false);
    }
  };

  const handleExportExcel = () => {
    if (installedPcs.length === 0) {
      showError(
        isVerifiedAdmin
          ? 'Firebase లో ఇంకా PC రికార్డులు లోడ్ కాలేదు. దయచేసి Refresh Live క్లిక్ చేయండి.'
          : 'ముందుగా "Connect Google Admin Live Sync" బటన్‌తో Google లాగిన్ అయితేనే Firebase లైవ్ PC డేటా డౌన్‌లోడ్ అవుతుంది.',
        'Firebase Data Required'
      );
      return;
    }

    try {
      const { workbook, fileName, dateSummary } = buildFirebaseConsolidatedWorkbook(installedPcs, {
        recipientEmail: ADMIN_EMAIL
      });
      XLSX.writeFile(workbook, fileName);
      showSuccess(
        `✅ Firebase లైవ్ Excel (.xlsx) డౌన్‌లోడ్ అయింది! (నిన్నటి వరకు: ${dateSummary.installedUpToYesterday} | ఈ రోజు: ${dateSummary.installedToday} | మొత్తం: ${dateSummary.grandTotal} PCs)`,
        'Full Firebase Excel Ready'
      );
    } catch (err: any) {
      showError(err?.message || 'Excel generation failed', 'Export Error');
    }
  };

  const handleEmailFirebaseReport = async () => {
    if (installedPcs.length === 0) {
      showError(
        isVerifiedAdmin
          ? 'Firebase లో ఇంకా PC రికార్డులు లోడ్ కాలేదు. దయచేసి కొద్దిగా ఆగి మళ్లీ ప్రయత్నించండి.'
          : 'ముందుగా "Connect Google Admin Live Sync" తో లాగిన్ అవ్వండి, అప్పుడే Firebase అసలు PC డేటాతో ఈమెయిల్ వెళ్తుంది.',
        'Admin Sign-In Required'
      );
      return;
    }

    setSendingEmailReport(true);
    try {
      const apiEndpoints = window.location.hostname.endsWith('github.io')
        ? ['https://ais-pre-a4f3swnj3idossrn6dk4cm-585783354343.asia-southeast1.run.app/api/reports/send-daily-email']
        : ['/api/reports/send-daily-email'];

      let responseData: any = null;
      let lastErr = '';

      for (const endpoint of apiEndpoints) {
        try {
          const resp = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ records: installedPcs })
          });
          if (resp.ok) {
            responseData = await resp.json();
            if (responseData?.success) break;
          } else {
            lastErr = `HTTP ${resp.status}`;
          }
        } catch (e: any) {
          lastErr = e?.message || 'Network error';
        }
      }

      if (responseData?.success) {
        showSuccess(
          `📧 అసలు Firebase ఫుల్ రిపోర్ట్ ${responseData.targetEmail} కు పంపబడింది! (నిన్నటి వరకు: ${responseData.installedUpToYesterday} | ఈ రోజు: ${responseData.installedToday} | మొత్తం: ${responseData.grandTotalInstalled} PCs)`,
          'Full Firebase Report Emailed'
        );
      } else {
        showError(
          `ఈమెయిల్ పంపడం విఫలమైంది (${lastErr || 'Server unreachable'}). మీరు పక్కనే ఉన్న "Excel Export" తో వెంటనే ఫుల్ Firebase Excel డౌన్‌లోడ్ చేసుకోవచ్చు.`,
          'Email Dispatch Notice'
        );
      }
    } finally {
      setSendingEmailReport(false);
    }
  };

  const handleCopyWebsiteCode = () => {
    if (!phpSourceCode) return;
    navigator.clipboard.writeText(phpSourceCode);
    showSuccess('పూర్తి ubd_monitoring.php వెబ్‌సైట్ కోడ్ కాపీ చేయబడింది!', 'Website Code Copied');
  };

  const filteredInstalledPcs = installedPcs.filter(pc => {
    if (pcVersionFilter === 'V110_UPGRADED' && !pc.isUpgradedPc) {
      return false;
    }
    if (pcVersionFilter === 'FRESH_INSTALLED' && pc.isUpgradedPc) {
      return false;
    }
    if (pcVersionFilter === 'DUPLICATES' && !duplicatePcAnalysis.allInvolvedPcIds.has(String(pc.pcId || ''))) {
      return false;
    }
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    return (
      String(pc.pcName || '').toLowerCase().includes(q) ||
      String(pc.pcId || '').toLowerCase().includes(q) ||
      String(pc.userName || '').toLowerCase().includes(q) ||
      String(pc.officeLocation || '').toLowerCase().includes(q) ||
      String(pc.district || '').toLowerCase().includes(q) ||
      String(pc.state || '').toLowerCase().includes(q) ||
      String(pc.appVersion || '').toLowerCase().includes(q) ||
      String(pc.verification || '').toLowerCase().includes(q)
    );
  });

  const filteredReports = useMemo(() => {
    return reports.filter((r) => {
      if (activeCategory === 'VERSION_UPGRADE') {
        const isUpg =
          r.reportType === 'VERSION_UPGRADE' ||
          r.reportType === 'OTA_VERIFIED' ||
          String(r.details || '').toLowerCase().includes('upgraded');
        if (!isUpg) return false;
      } else if (activeCategory !== 'ALL' && r.reportType !== activeCategory) {
        return false;
      }
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        String(r.pcName || '').toLowerCase().includes(q) ||
        String(r.pcId || '').toLowerCase().includes(q) ||
        String(r.officeLocation || '').toLowerCase().includes(q) ||
        String(r.details || '').toLowerCase().includes(q) ||
        String(r.appVersion || '').toLowerCase().includes(q)
      );
    });
  }, [reports, activeCategory, searchTerm]);

  return (
    <div className="p-3 sm:p-4 lg:p-5 max-w-[1440px] mx-auto space-y-4 font-sans text-slate-100">
      
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 text-white shadow-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-3 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-cyan-500/10 blur-3xl rounded-full pointer-events-none"></div>
        <div>
          <div className="flex items-center gap-2 mb-2 flex-wrap font-mono text-[10px] font-bold">
            <span className="bg-cyan-500/20 text-cyan-300 px-2.5 py-1 rounded border border-cyan-500/30">
              {summary.latestVersion || 'v1.1.1'} • Build {summary.latestResourceBuild || '2026.12.R99'}
            </span>
            <span className="bg-amber-500/20 text-amber-300 px-2.5 py-1 rounded border border-amber-500/30">
              ★ Avg Rating: {avgRatingComputed}/5.0 ({feedbacks.length} Reviews)
            </span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center gap-2.5">
            <FileSpreadsheet className="w-6 h-6 text-cyan-400" />
            <span>Admin Central PC Monitoring &amp; Live Reports</span>
          </h1>
          <p className="text-slate-400 text-xs sm:text-sm mt-1">
            Centralized Google Cloud Firebase Management Hub for Installed PCs, Live Online Status, and Operator Feedback.
          </p>
          {fsPermissionNotice && (
            <div className="mt-2 text-xs text-amber-300 bg-amber-950/50 border border-amber-500/40 rounded-lg px-3 py-1.5">
              {fsPermissionNotice}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 flex-wrap w-full md:w-auto">
          {isVerifiedAdmin ? (
            <button
              onClick={handleAdminSignOut}
              className="bg-emerald-700/80 hover:bg-emerald-600 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
              <span>Admin Cloud Live ({firebaseUser?.email?.split('@')[0]})</span>
              <LogOut className="w-3.5 h-3.5 opacity-80" />
            </button>
          ) : (
            <button
              onClick={handleAdminGoogleSignIn}
              className="bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow-lg cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>🔐 Connect Google Admin Live Sync</span>
            </button>
          )}
          <button
            onClick={() => setShowTelegramImportModal(true)}
            className="bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow-lg cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>📲 Import Telegram PC Reports</span>
          </button>
          <button
            onClick={handlePurgeDummyPcs}
            className="bg-amber-700 hover:bg-amber-600 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clean Dummy PCs</span>
          </button>
          <button
            onClick={() => fetchReportsData(true)}
            disabled={refreshing}
            className="bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-cyan-400' : ''}`} />
            <span>{refreshing ? 'Syncing...' : 'Refresh Live'}</span>
          </button>
          <button
            onClick={handleEmailFirebaseReport}
            disabled={sendingEmailReport}
            className="bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow-lg cursor-pointer"
          >
            <Send className={`w-4 h-4 ${sendingEmailReport ? 'animate-spin' : ''}`} />
            <span>{sendingEmailReport ? 'Sending Email...' : 'Email Firebase Report'}</span>
          </button>
          <button
            onClick={handleExportExcel}
            className="bg-cyan-600 hover:bg-cyan-500 text-white px-3.5 py-2.5 rounded-xl font-mono text-xs font-bold transition flex items-center gap-2 shadow-lg cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Excel Export (.xlsx)</span>
          </button>
        </div>
      </div>

      {/* Telegram Import Modal */}
      {showTelegramImportModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-3xl max-w-3xl w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-lg font-black text-white">📲 టెలిగ్రామ్‌లో వచ్చిన PC రిపోర్టులను ఇంపోర్ట్ చేయండి</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  మీ టెలిగ్రామ్‌కు వచ్చిన PC రిపోర్ట్ మెసేజ్‌లను ఒకేసారి కాపీ చేసి ఇక్కడ పేస్ట్ చేయండి.
                </p>
              </div>
              <button
                onClick={() => setShowTelegramImportModal(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-rose-600 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                ✕ Close
              </button>
            </div>

            <textarea
              value={telegramPasteText}
              onChange={(e) => setTelegramPasteText(e.target.value)}
              rows={10}
              placeholder={"📋 E-Vedhika UBD Deployment Tool - Live PC Deployment Report\n━━━━━━━━━━━━━━━━━━━━━━━━━━━\n🖥️ Machine & Office Identity\nReport ID: RPT-...\nMachine ID: EVD-PC-...\nPC Name: GP-COMPUTER\n..."}
              className="w-full bg-slate-950 border border-slate-800 rounded-2xl p-4 text-xs font-mono text-emerald-300 focus:outline-none focus:border-emerald-500"
            />

            <div className="flex justify-end gap-3">
              <button
                onClick={() => setShowTelegramImportModal(false)}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleImportTelegramReports}
                disabled={importingTelegram}
                className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black shadow-lg cursor-pointer disabled:opacity-50"
              >
                {importingTelegram ? 'Importing PCs...' : '✅ Import All Pasted PC Reports Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Summary KPI Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 font-mono text-xs">
        <div
          onClick={() => setMainSection('installed-pcs')}
          className="bg-slate-900 border border-slate-800 hover:border-cyan-500/50 rounded-2xl p-4 shadow cursor-pointer transition"
        >
          <span className="text-[10px] text-slate-400 block font-bold">INSTALLED PCs</span>
          <span className="text-2xl font-black text-cyan-400 mt-1 block">{installedPcs.length}</span>
          <span className="text-[10px] text-emerald-400 mt-0.5 block">Synced Database</span>
        </div>

        <div
          onClick={() => setMainSection('live-pcs')}
          className="bg-slate-900 border border-slate-800 hover:border-emerald-500/50 rounded-2xl p-4 shadow cursor-pointer transition"
        >
          <span className="text-[10px] text-emerald-400 block font-bold">LIVE ONLINE PCs</span>
          <span className="text-2xl font-black text-emerald-400 mt-1 block">{liveOnlinePcs.length}</span>
          <span className="text-[10px] text-slate-500 mt-0.5 block">Offline: {Math.max(0, installedPcs.length - liveOnlinePcs.length)}</span>
        </div>

        <div
          onClick={() => setMainSection('uninstalled-pcs')}
          className="bg-rose-950/30 border border-rose-500/40 hover:border-rose-400 rounded-2xl p-4 shadow cursor-pointer transition"
        >
          <span className="text-[10px] text-rose-300 block font-bold">🗑️ UNINSTALLED PCs</span>
          <span className="text-2xl font-black text-rose-400 mt-1 block">{uninstalledPcs.length}</span>
          <span className="text-[10px] text-rose-300/90 mt-0.5 block">అన్‌ఇన్‌స్టాల్ రిపోర్ట్</span>
        </div>

        <div
          onClick={() => setMainSection('feedback')}
          className="bg-slate-900 border border-slate-800 hover:border-amber-500/50 rounded-2xl p-4 shadow cursor-pointer transition"
        >
          <span className="text-[10px] text-amber-400 block font-bold">USER RATINGS</span>
          <span className="text-2xl font-black text-amber-400 mt-1 block">{feedbacks.length}</span>
          <span className="text-[10px] text-amber-300 mt-0.5 block">Avg: {avgRatingComputed} ★</span>
        </div>

        <div
          onClick={() => {
            setMainSection('installed-pcs');
            setPcVersionFilter('V110_UPGRADED');
          }}
          className="bg-slate-900 border border-slate-800 hover:border-indigo-500/50 rounded-2xl p-4 shadow cursor-pointer transition"
        >
          <span className="text-[10px] text-indigo-300 block font-bold">{summary.latestVersion || 'v1.1.1'} UPDATED PCs</span>
          <span className="text-2xl font-black text-indigo-400 mt-1 block">{upgradedPcsCount}</span>
          <span className="text-[10px] text-slate-400 mt-0.5 block">Upgrades: {versionUpgradeEventsCount}</span>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 shadow">
          <span className="text-[10px] text-slate-400 block font-bold">LATEST RESOURCE BUILD</span>
          <span className="text-sm font-black text-emerald-300 mt-2 block">{summary.latestResourceBuild || '2026.12.R99'}</span>
          <span className="text-[10px] text-emerald-400/90 font-mono mt-0.5 block">{summary.latestVersion || 'v1.1.1'} Active</span>
        </div>

        <div
          onClick={() => setMainSection('reports')}
          className="bg-slate-900 border border-slate-800 hover:border-purple-500/50 rounded-2xl p-4 shadow cursor-pointer transition"
        >
          <span className="text-[10px] text-slate-400 block font-bold">ALL EVENT LOGS</span>
          <span className="text-2xl font-black text-purple-400 mt-1 block">{reports.length}</span>
          <span className="text-[10px] text-emerald-400 mt-0.5 block">Audit Records</span>
        </div>
      </div>

      {/* Main Section Switcher */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800 pb-3 font-mono text-xs">
        <button
          onClick={() => setMainSection('installed-pcs')}
          className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
            mainSection === 'installed-pcs' ? 'bg-cyan-600 text-white shadow-lg' : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
          }`}
        >
          <Laptop className="w-4 h-4" />
          <span>1. ఇన్‌స్టాల్ చేసుకున్న PCలు ({installedPcs.length})</span>
        </button>

        <button
          onClick={() => setMainSection('live-pcs')}
          className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
            mainSection === 'live-pcs' ? 'bg-emerald-600 text-white shadow-lg' : 'bg-slate-900 text-emerald-300 hover:text-white border border-slate-800'
          }`}
        >
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
          <span>2. లైవ్ ఆన్‌లైన్ PCలు ({liveOnlinePcs.length})</span>
        </button>

        <button
          onClick={() => setMainSection('uninstalled-pcs')}
          className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
            mainSection === 'uninstalled-pcs'
              ? 'bg-rose-600 text-white shadow-lg ring-2 ring-rose-400/40'
              : 'bg-rose-950/40 text-rose-300 hover:text-white border border-rose-500/40'
          }`}
        >
          <Trash2 className="w-4 h-4" />
          <span>3. 🚨 అన్‌ఇన్‌స్టాల్ చేసిన PCలు (Uninstalled Report) ({uninstalledPcs.length})</span>
        </button>

        <button
          onClick={() => setMainSection('feedback')}
          className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
            mainSection === 'feedback' ? 'bg-amber-600 text-white shadow-lg' : 'bg-slate-900 text-amber-300 hover:text-white border border-slate-800'
          }`}
        >
          <Star className="w-4 h-4" />
          <span>4. యూజర్ ★ రేటింగ్స్ &amp; ఫీడ్‌బ్యాక్ ({feedbacks.length})</span>
        </button>

        <button
          onClick={() => setMainSection('reports')}
          className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
            mainSection === 'reports' ? 'bg-indigo-600 text-white shadow-lg' : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>5. All Event History ({reports.length})</span>
        </button>

        <button
          onClick={() => setMainSection('updates')}
          className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
            mainSection === 'updates' ? 'bg-cyan-600 text-white shadow-lg' : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <Sparkles className="w-4 h-4" />
          <span>6. Release History ({summary.latestResourceBuild || '2026.12.R99'})</span>
        </button>

        <button
          onClick={() => setMainSection('website-code')}
          className={`px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer ${
            mainSection === 'website-code' ? 'bg-cyan-600 text-white shadow-lg' : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
          }`}
        >
          <Code className="w-4 h-4" />
          <span>7. Website Admin Code (ubd_monitoring.php)</span>
        </button>

        {onOpenPosts && (
          <button
            type="button"
            onClick={onOpenPosts}
            className="px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 shadow-lg ring-2 ring-amber-300/40"
            title="Open Admin Posts, Live Polls & Real-Time Likes/Reactions/Comments"
          >
            <Megaphone className="w-4 h-4 text-slate-950" />
            <span>8. 📢 Posts &amp; Live Polls (పోస్ట్స్ &amp; లైవ్ పోల్స్)</span>
          </button>
        )}

        {onOpenLiveChat && (
          <button
            type="button"
            onClick={onOpenLiveChat}
            className="px-4 py-2.5 rounded-xl font-bold transition flex items-center gap-2 cursor-pointer bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-lg ring-2 ring-emerald-300/40"
            title="Open Real-Time Live Technician Support Chat Desk"
          >
            <Headphones className="w-4 h-4 text-slate-950" />
            <span>9. 💬 Live Support Chat</span>
            {unreadSupportCount > 0 && (
              <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black leading-none animate-pulse">
                {unreadSupportCount}
              </span>
            )}
          </button>
        )}
      </div>

      {/* SECTION: UNINSTALLED PCs REPORT (అన్‌ఇన్‌స్టాల్ చేసిన PCల రిపోర్ట్) */}
      {mainSection === 'uninstalled-pcs' && (
        <div className="bg-slate-900 border border-rose-500/40 rounded-2xl overflow-hidden shadow-xl font-mono text-xs">
          <div className="p-4 bg-gradient-to-r from-rose-950/60 via-slate-900 to-rose-950/40 border-b border-rose-500/30 flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm sm:text-base font-black text-white uppercase flex items-center gap-2">
                  <Trash2 className="w-4 h-4 text-rose-400" />
                  <span>🚨 UNINSTALLED PCs LIVE AUDIT REPORT (కారణంతో సహా రిపోర్ట్)</span>
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-300 text-[10px] font-bold">
                  Total Uninstalled: {uninstalledPcs.length}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                  🔒 Mandatory Reason Gate ON (కారణం లేకుండా Uninstall అవ్వదు)
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1 font-sans">
                ఏదైనా కంప్యూటర్‌లో యూజర్ అప్లికేషన్‌ను Uninstall చేయాలంటే ముందుగా <b>కారణం (Uninstall Reason) తప్పనిసరిగా</b> ఎంచుకోవాలి లేదా రాయాలి — కారణం ఇవ్వకుండా అసలు Uninstall అవ్వదు. నమోదైన కారణం ఇక్కడ &amp; Telegram (<code className="text-cyan-300">@UBD_ins_bot</code>) లో లైవ్‌లో రికార్డ్ అవుతుంది.
              </p>
            </div>

            <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap">
              <div className="relative flex-1 lg:w-64">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search PC, Mandal, or Reason..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-rose-500"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowTestUninstallModal(true)}
                disabled={simulatingUninstall}
                className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs flex items-center gap-1.5 shadow cursor-pointer transition disabled:opacity-50"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>🧪 Test Mandatory Uninstall Gate</span>
              </button>
            </div>
          </div>

          {confirmDeleteUninstallPc && (
            <div className="px-4 py-3 bg-rose-950/90 border-b border-rose-500/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-sans">
              <div className="text-xs text-rose-100">
                <strong className="text-white">⚠️ Delete Uninstalled PC Record:</strong>{' '}
                <span>{confirmDeleteUninstallPc.pcName || confirmDeleteUninstallPc.pcId}</span>{' '}
                (<code className="text-cyan-300">{confirmDeleteUninstallPc.pcId}</code>) రికార్డును Cloud Firestore &amp; Local Logs నుండి శాశ్వతంగా డిలీట్ చేయాలా?
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={deletingUninstallPc}
                  onClick={() => setConfirmDeleteUninstallPc(null)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deletingUninstallPc}
                  onClick={() => deleteUninstallReportRecord(confirmDeleteUninstallPc)}
                  className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {deletingUninstallPc ? 'Deleting...' : 'Confirm Delete Permanently'}
                </button>
              </div>
            </div>
          )}

          {/* Uninstall Reasons Analytics Summary & Click-to-Filter Bar */}
          {uninstalledPcs.length > 0 && (
            <div className="px-4 py-3 bg-slate-950/90 border-b border-slate-800 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-black text-amber-300 uppercase tracking-wide">
                  📊 ఎందుకు UNINSTALL చేశారు — కారణాల వారీగా సారాంశం (Uninstall Reasons Breakdown):
                </span>
                {selectedReasonFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setSelectedReasonFilter('ALL')}
                    className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200 underline cursor-pointer"
                  >
                    Clear Reason Filter
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedReasonFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    selectedReasonFilter === 'ALL'
                      ? 'bg-rose-600 text-white border-rose-400'
                      : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  All Reasons ({uninstalledPcs.length})
                </button>
                {uninstallReasonBreakdown.map((item) => (
                  <button
                    key={item.category}
                    type="button"
                    onClick={() =>
                      setSelectedReasonFilter(
                        selectedReasonFilter === item.category ? 'ALL' : item.category
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-sans font-bold border transition cursor-pointer ${
                      selectedReasonFilter === item.category
                        ? 'bg-amber-500 text-slate-950 border-amber-300'
                        : 'bg-slate-900 text-amber-200 border-amber-500/30 hover:border-amber-400'
                    }`}
                  >
                    📝 {item.category} — <span className="font-mono">{item.count} ({item.pct}%)</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-[11px]">
                <tr>
                  <th className="p-3.5">#</th>
                  <th className="p-3.5">PC ID &amp; PC NAME</th>
                  <th className="p-3.5">OPERATOR NAME</th>
                  <th className="p-3.5">OFFICE / MANDAL &amp; DISTRICT</th>
                  <th className="p-3.5">VERSION</th>
                  <th className="p-3.5">📝 MANDATORY UNINSTALL REASON (కారణం)</th>
                  <th className="p-3.5">UNINSTALLED TIME</th>
                  <th className="p-3.5 text-center">ACTIONS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-200">
                {filteredUninstalledPcs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-10 text-center space-y-2">
                      <div className="text-emerald-400 font-bold text-sm">
                        ✅ ప్రస్తుతం ఎవరూ మన అప్లికేషన్‌ను Uninstall చేయలేదు (0 Uninstalled PCs)
                      </div>
                      <p className="text-xs text-slate-400 font-sans max-w-xl mx-auto">
                        ఎవరైనా Control Panel లేదా In-App Uninstaller ద్వారా Uninstall చేయడానికి ప్రయత్నిస్తే, ముందుగా 10 ఆప్షన్లతో కారణం అడుగుతుంది — కారణం ఇస్తేనే Uninstall అయి ఆ కారణం ఇక్కడ కనిపిస్తుంది. పైన ఉన్న <strong>&quot;🧪 Test Mandatory Uninstall Gate&quot;</strong> క్లిక్ చేసి లైవ్‌లో టెస్ట్ చేయవచ్చు.
                      </p>
                    </td>
                  </tr>
                ) : (
                  filteredUninstalledPcs.map((u, idx) => (
                    <tr key={u.reportId || u.pcId || idx} className="hover:bg-rose-950/20 transition">
                      <td className="p-3.5 text-slate-400 font-bold">{idx + 1}</td>
                      <td className="p-3.5">
                        <button
                          type="button"
                          onClick={() => setSelectedPcId(u.pcId)}
                          className="text-left group cursor-pointer"
                        >
                          <div className="font-black text-white group-hover:text-rose-300 underline decoration-dotted">
                            {u.pcName}
                          </div>
                          <div className="text-[10px] text-cyan-400 font-mono">{u.pcId}</div>
                        </button>
                      </td>
                      <td className="p-3.5 font-bold text-amber-300">{u.userName}</td>
                      <td className="p-3.5">
                        <div className="text-emerald-300 font-semibold">{u.officeLocation}</div>
                        <div className="text-[10px] text-slate-400">
                          {u.district} ({u.state})
                        </div>
                      </td>
                      <td className="p-3.5">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300 border border-slate-700 text-[11px] font-bold">
                          {u.appVersion}
                        </span>
                      </td>
                      <td className="p-3.5 max-w-md space-y-1.5">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-black">
                          🗑️ APP UNINSTALLED
                        </span>
                        {u.reasonCategory ? (
                          <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 space-y-1 font-sans">
                            <div className="text-xs font-black text-amber-200 leading-snug">
                              🏷️ కారణం: {u.reasonCategory}
                            </div>
                            {u.reasonNote && (
                              <div className="text-[11px] text-cyan-200 bg-slate-950/70 border border-cyan-500/30 rounded-lg px-2 py-1 leading-relaxed">
                                💬 యూజర్ వివరణ: {u.reasonNote}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400 italic font-sans">
                            కారణం నమోదు కాలేదు (Pre-Reason Uninstaller / Not Specified)
                          </div>
                        )}
                        <div className="text-[10px] text-slate-400 font-sans leading-relaxed line-clamp-2">
                          {u.details}
                        </div>
                      </td>
                      <td className="p-3.5 text-rose-300 whitespace-nowrap font-bold">{u.uninstalledAt}</td>
                      <td className="p-3.5 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedPcId(u.pcId)}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-cyan-600 text-slate-200 hover:text-white text-[11px] font-bold cursor-pointer transition"
                          >
                            View PC
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUninstallPc(u)}
                            title="Delete this uninstall log permanently"
                            className="p-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-600 text-rose-300 hover:text-white cursor-pointer transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Interactive Mandatory Uninstall Reason Gate Test Modal */}
          {showTestUninstallModal && (
            <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="bg-slate-900 border-2 border-rose-500/60 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl font-sans">
                <div className="bg-rose-950/90 px-5 py-4 border-b border-rose-500/40">
                  <h3 className="text-sm sm:text-base font-black text-white">
                    ⚠️ MANDATORY UNINSTALL REASON (కారణం తప్పనిసరి)
                  </h3>
                  <p className="text-xs text-rose-200 mt-1">
                    కారణం ఎంచుకోకుండా లేదా రాయకుండా E-Vedhika UBD Tool అసలు Uninstall అవ్వదు.
                  </p>
                </div>

                <div className="p-5 space-y-4">
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-amber-300">
                      1. Uninstall చేయడానికి గల కారణం ఎంచుకోండి (Select Reason) *:
                    </label>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {UNINSTALL_REASON_OPTIONS.map((opt) => (
                        <label
                          key={opt}
                          className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition text-xs ${
                            testUninstallCategory === opt
                              ? 'bg-rose-500/20 border-rose-400 text-white font-bold'
                              : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                          }`}
                        >
                          <input
                            type="radio"
                            name="testUninstallReason"
                            checked={testUninstallCategory === opt}
                            onChange={() => setTestUninstallCategory(opt)}
                            className="mt-0.5 accent-rose-500 cursor-pointer"
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-cyan-300 mb-1">
                      2. అదనపు వివరాలు ({isOtherTestReason ? 'కనీసం 10 అక్షరాలు తప్పనిసరి *' : 'Optional'}):
                    </label>
                    <textarea
                      rows={3}
                      value={testUninstallNote}
                      onChange={(e) => setTestUninstallNote(e.target.value)}
                      maxLength={350}
                      placeholder="మీ సమస్య లేదా కారణాన్ని ఇక్కడ రాయండి..."
                      className="w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-rose-500 p-3 text-xs text-white outline-none resize-none"
                    />
                  </div>

                  <div
                    className={`text-xs font-bold px-3 py-2 rounded-lg border ${
                      isTestReasonValid
                        ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                        : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
                    }`}
                  >
                    {!testUninstallCategory
                      ? '🔒 Uninstall బటన్ లాక్‌లో ఉంది — ముందుగా పైన ఒక కారణం ఎంచుకోండి.'
                      : isOtherTestReason && testUninstallNote.trim().length < 10
                        ? `⚠️ 'Other Reason' కోసం కనీసం 10 అక్షరాలు రాయండి (ఇంకా ${10 - testUninstallNote.trim().length} అక్షరాలు అవసరం).`
                        : '✅ కారణం నమోదైంది — ఇప్పుడు Confirm & Proceed Uninstall క్లిక్ చేయవచ్చు.'}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setShowTestUninstallModal(false);
                        setTestUninstallCategory('');
                        setTestUninstallNote('');
                      }}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold cursor-pointer"
                    >
                      Cancel (Keep App)
                    </button>

                    <button
                      type="button"
                      disabled={!isTestReasonValid || simulatingUninstall}
                      onClick={handleRecordTestUninstallReport}
                      className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-bold cursor-pointer transition"
                    >
                      {simulatingUninstall
                        ? 'Recording...'
                        : '🗑️ Confirm & Proceed Uninstall'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 1: INSTALLED PCs REPORT */}
      {mainSection === 'installed-pcs' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl font-mono text-xs">
          <div className="p-4 border-b border-slate-800 space-y-3">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
              <div>
                <h2 className="text-sm font-black text-white uppercase">🖥️ INSTALLED &amp; UPGRADED PCs MASTER REPORT (ఇన్‌స్టాల్ &amp; అప్డేట్ అయిన PCలు)</h2>
                <p className="text-[11px] text-slate-400 mt-0.5 font-sans">
                  అవసరం లేని ట్రయల్ PCలు లేదా డబుల్ రిపోర్ట్ PCలను ఇక్కడి నుండే 1-క్లిక్‌తో లేదా చెక్‌బాక్స్‌తో డిలీట్ చేయవచ్చు.
                </p>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => setPcVersionFilter('ALL')}
                    className={`px-3 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                      pcVersionFilter === 'ALL'
                        ? 'bg-cyan-600 text-white'
                        : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-white'
                    }`}
                  >
                    All PCs ({installedPcs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPcVersionFilter('V110_UPGRADED')}
                    className={`px-3 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                      pcVersionFilter === 'V110_UPGRADED'
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-950 text-indigo-300 border border-slate-800 hover:text-white'
                    }`}
                  >
                    🔄 Upgraded PCs ({upgradedPcsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPcVersionFilter('FRESH_INSTALLED')}
                    className={`px-3 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer ${
                      pcVersionFilter === 'FRESH_INSTALLED'
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-950 text-emerald-300 border border-slate-800 hover:text-white'
                    }`}
                  >
                    🆕 Fresh Installed ({freshInstalledPcsCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPcVersionFilter('DUPLICATES')}
                    className={`px-3 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer inline-flex items-center gap-1 ${
                      pcVersionFilter === 'DUPLICATES'
                        ? 'bg-amber-600 text-white'
                        : duplicatePcAnalysis.duplicateCount > 0
                          ? 'bg-amber-950/60 text-amber-300 border border-amber-500/40 hover:bg-amber-600 hover:text-white'
                          : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-white'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>Double-Report PCs ({duplicatePcAnalysis.duplicateCount})</span>
                  </button>

                  {duplicatePcAnalysis.duplicateCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeduplicatePcs(true)}
                      className="px-3 py-1 rounded-lg text-[10px] font-bold bg-rose-600 hover:bg-rose-500 text-white cursor-pointer inline-flex items-center gap-1 shadow transition"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete Double-Report PCs ({duplicatePcAnalysis.duplicateCount})</span>
                    </button>
                  )}

                  {selectedPcIds.size > 0 && (
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDeleteSelected(true)}
                      className="px-3 py-1 rounded-lg text-[10px] font-bold bg-rose-700 hover:bg-rose-600 text-white cursor-pointer inline-flex items-center gap-1 shadow transition"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>Delete Selected ({selectedPcIds.size})</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="relative w-full lg:w-72">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search installed PCs"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search PC Name, District, GP Office..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                />
              </div>
            </div>

            {confirmDeduplicatePcs && duplicatePcAnalysis.duplicateCount > 0 && (
              <div className="bg-amber-950/60 border border-amber-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-sans">
                <span className="text-xs text-amber-200">
                  మొత్తం <strong>{duplicatePcAnalysis.duplicateCount}</strong> పాత డబుల్-రిపోర్ట్ PC రికార్డులను డిలీట్ చేయాలా? (ప్రతి PC యొక్క తాజా/ఆన్‌లైన్ రికార్డ్ సురక్షితంగా ఉంచబడుతుంది)
                </span>
                <div className="flex items-center gap-2 shrink-0 font-mono">
                  <button
                    type="button"
                    disabled={deletingPcs}
                    onClick={() =>
                      deletePcsFromCloudAndLocal(
                        Array.from(duplicatePcAnalysis.duplicatePcIds),
                        'Double-Report PC Cleanup'
                      )
                    }
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingPcs ? 'Deleting...' : `Confirm Delete (${duplicatePcAnalysis.duplicateCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeduplicatePcs(false)}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {confirmBulkDeleteSelected && selectedPcIds.size > 0 && (
              <div className="bg-rose-950/60 border border-rose-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-sans">
                <span className="text-xs text-rose-200">
                  మీరు ఎంచుకున్న <strong>{selectedPcIds.size}</strong> PC రిపోర్ట్(లు) మరియు వాటి ఈవెంట్ లాగ్స్‌ను శాశ్వతంగా డిలీట్ చేయాలా?
                </span>
                <div className="flex items-center gap-2 shrink-0 font-mono">
                  <button
                    type="button"
                    disabled={deletingPcs}
                    onClick={() =>
                      deletePcsFromCloudAndLocal(Array.from(selectedPcIds), 'Selected PCs Deleted')
                    }
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingPcs ? 'Deleting...' : `Confirm Delete (${selectedPcIds.size})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDeleteSelected(false)}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {confirmDeletePc && (
              <div className="bg-rose-950/60 border border-rose-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-sans">
                <span className="text-xs text-rose-200">
                  PC <strong className="font-mono text-white">{confirmDeletePc.pcName} ({confirmDeletePc.pcId})</strong> మరియు దాని రిపోర్ట్ హిస్టరీని శాశ్వతంగా డిలీట్ చేయాలా?
                </span>
                <div className="flex items-center gap-2 shrink-0 font-mono">
                  <button
                    type="button"
                    disabled={deletingPcs}
                    onClick={() =>
                      deletePcsFromCloudAndLocal([confirmDeletePc.pcId], confirmDeletePc.pcName)
                    }
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingPcs ? 'Deleting...' : 'Confirm Delete PC'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePc(null)}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-[11px]">
                <tr>
                  <th className="p-3.5 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible PCs"
                      checked={
                        filteredInstalledPcs.length > 0 &&
                        filteredInstalledPcs.every((p) => selectedPcIds.has(String(p.pcId || '')))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedPcIds(new Set(filteredInstalledPcs.map((p) => String(p.pcId || '')).filter(Boolean)));
                        } else {
                          setSelectedPcIds(new Set());
                        }
                      }}
                      className="rounded border-slate-600 bg-slate-900 accent-rose-500 cursor-pointer"
                    />
                  </th>
                  <th className="p-3.5">PC NAME &amp; MACHINE ID</th>
                  <th className="p-3.5">INSTALL / UPGRADE TYPE</th>
                  <th className="p-3.5">LIVE STATUS</th>
                  <th className="p-3.5">OPERATOR</th>
                  <th className="p-3.5">DISTRICT &amp; GP / MANDAL OFFICE</th>
                  <th className="p-3.5">WINDOWS OS</th>
                  <th className="p-3.5">VERSION &amp; BUILD</th>
                  <th className="p-3.5">17-STEP &amp; DSC</th>
                  <th className="p-3.5">LAST SEEN (IST)</th>
                  <th className="p-3.5">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {filteredInstalledPcs.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="p-12 text-center text-slate-400">
                      <Laptop className="w-8 h-8 text-cyan-500 mx-auto mb-2" />
                      <div className="font-bold text-white text-sm mb-1">
                        {pcVersionFilter === 'DUPLICATES'
                          ? '✅ డబుల్ రిపోర్ట్ PCలు ఏవీ లేవు — అన్ని PCలు యూనిక్‌గా ఉన్నాయి!'
                          : pcVersionFilter === 'V110_UPGRADED'
                            ? '⏳ ఇంకా ఏ PC పాత వెర్షన్ నుండి అప్డేట్ రిపోర్ట్ పంపలేదు'
                            : '⏳ డమ్మీ PCలు తొలగించబడ్డాయి — మొదటి రియల్ PC రిపోర్ట్ కోసం వేచి ఉంది'}
                      </div>
                      <div className="text-xs text-slate-400">
                        {pcVersionFilter === 'DUPLICATES'
                          ? 'ఒకే PC రెండుసార్లు రిపోర్ట్ చేస్తే ఇక్కడ ఆటోమేటిక్‌గా గుర్తించి 1-క్లిక్ డిలీట్ ఆప్షన్ చూపిస్తుంది.'
                          : 'పాత వెర్షన్ ఉన్న కంప్యూటర్‌లో కొత్త v1.1.0 ఇన్‌స్టాల్ లేదా ఆటో-అప్డేట్ అయిన వెంటనే ఇక్కడ "🔄 UPGRADED" బ్యాడ్జ్‌తో ఖచ్చితమైన వివరాలు కనిపిస్తాయి.'}
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredInstalledPcs.map((pc, i) => {
                    const pcIdStr = String(pc.pcId || '');
                    const isDupOld = duplicatePcAnalysis.duplicatePcIds.has(pcIdStr);
                    const isDupPrimary = duplicatePcAnalysis.primaryPcIds.has(pcIdStr);
                    return (
                      <tr
                        key={pcIdStr || i}
                        className={`hover:bg-slate-950/60 transition ${isDupOld ? 'bg-amber-950/15' : ''}`}
                      >
                        <td className="p-3.5">
                          <input
                            type="checkbox"
                            aria-label={`Select PC ${pc.pcName || pcIdStr}`}
                            checked={selectedPcIds.has(pcIdStr)}
                            onChange={() => togglePcSelection(pcIdStr)}
                            className="rounded border-slate-600 bg-slate-900 accent-rose-500 cursor-pointer"
                          />
                        </td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-white">{pc.pcName}</span>
                            {isDupOld && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-bold">
                                ⚠️ DUPLICATE (OLD)
                              </span>
                            )}
                            {isDupPrimary && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[9px] font-bold">
                                ✅ KEEP (LATEST)
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-cyan-400">{pc.pcId}</div>
                        </td>
                        <td className="p-3.5">
                          {pc.isUpgradedPc ? (
                            <div className="inline-flex flex-col gap-0.5 px-2.5 py-1 rounded-lg bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 text-[10px] font-bold">
                              <span>🔄 UPGRADED PC</span>
                              <span className="text-[9px] text-emerald-300">{pc.upgradeTransition || `➔ ${pc.appVersion}`}</span>
                            </div>
                          ) : (
                            <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px] font-bold">
                              🆕 FRESH INSTALL
                            </span>
                          )}
                        </td>
                        <td className="p-3.5">
                          {pc.isOnline ? (
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
                              🟢 ONLINE
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-400 border border-slate-700 text-[10px] font-bold">
                              ⚪ OFFLINE
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 font-bold text-slate-200">{pc.userName}</td>
                        <td className="p-3.5">
                          <div className="font-bold text-emerald-300">{pc.district} ({pc.state})</div>
                          <div className="text-[10px] text-slate-400">{pc.officeLocation}</div>
                        </td>
                        <td className="p-3.5 text-[11px]">{pc.osVersion}</td>
                        <td className="p-3.5">
                          <div className="text-indigo-300 font-bold">{pc.appVersion}</div>
                          <div className="text-[10px] text-emerald-400">{pc.resourceBuild}</div>
                        </td>
                        <td className="p-3.5">
                          <div className="text-emerald-400 font-bold">{pc.verification}</div>
                          <div className="text-[10px] text-cyan-400">{pc.dscStatus}</div>
                        </td>
                        <td className="p-3.5 text-[11px] text-slate-400 whitespace-nowrap">{pc.lastSeenAt}</td>
                        <td className="p-3.5">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedPcId(pc.pcId)}
                              className="bg-indigo-600/30 hover:bg-indigo-600 text-indigo-200 hover:text-white border border-indigo-500/40 px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer whitespace-nowrap"
                            >
                              Inspect ➔
                            </button>
                            <a
                              href={`/admin/?section=pc-lookup&pc=${encodeURIComponent(pc.pcId)}`}
                              className="bg-cyan-500/20 hover:bg-cyan-600 text-cyan-200 hover:text-white border border-cyan-500/40 px-2 py-1 rounded-lg text-[10px] font-bold transition inline-flex items-center gap-1 whitespace-nowrap"
                              title="View full 360° PC Horoscope & History (PC జాతకం)"
                            >
                              <Sparkles className="w-3 h-3 text-cyan-300" />
                              <span>జాతకం</span>
                            </a>
                            <button
                              type="button"
                              aria-label={`Delete PC ${pc.pcName || pcIdStr}`}
                              disabled={deletingPcs}
                              onClick={() => setConfirmDeletePc({ pcId: pcIdStr, pcName: pc.pcName || pcIdStr })}
                              className="bg-slate-800 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                              title="Delete unnecessary, trial, or duplicate PC report"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Delete</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 2: LIVE ONLINE PCs REPORT */}
      {mainSection === 'live-pcs' && (
        <div className="bg-slate-900 border border-emerald-500/30 rounded-2xl overflow-hidden shadow-xl font-mono text-xs">
          <div className="p-4 border-b border-slate-800 space-y-3">
            <div className="flex justify-between items-center gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-black text-emerald-400 uppercase">🟢 LIVE ONLINE PCs REPORT (ప్రస్తుతం ఆన్‌లైన్‌లో ఉన్న PCలు మాత్రమే)</h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  గత 3 నిమిషాలలో (60-సెకన్ల హార్ట్‌బీట్ ద్వారా) యాక్టివ్‌గా ఆన్‌లైన్‌లో రన్ అవుతున్న PCలు.
                </p>
              </div>
              <span className="px-3 py-1 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-bold">
                🟢 Active Now: {liveOnlinePcs.length} PCs
              </span>
            </div>

            {confirmDeletePc && (
              <div className="bg-rose-950/60 border border-rose-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-sans">
                <span className="text-xs text-rose-200">
                  PC <strong className="font-mono text-white">{confirmDeletePc.pcName} ({confirmDeletePc.pcId})</strong> మరియు దాని రిపోర్ట్ హిస్టరీని శాశ్వతంగా డిలీట్ చేయాలా?
                </span>
                <div className="flex items-center gap-2 shrink-0 font-mono">
                  <button
                    type="button"
                    disabled={deletingPcs}
                    onClick={() =>
                      deletePcsFromCloudAndLocal([confirmDeletePc.pcId], confirmDeletePc.pcName)
                    }
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingPcs ? 'Deleting...' : 'Confirm Delete PC'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeletePc(null)}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-[11px]">
                <tr>
                  <th className="p-3.5">PC NAME &amp; ID</th>
                  <th className="p-3.5">APP STATE</th>
                  <th className="p-3.5">OPERATOR</th>
                  <th className="p-3.5">DISTRICT &amp; OFFICE LOCATION</th>
                  <th className="p-3.5">OS &amp; BUILD</th>
                  <th className="p-3.5">DSC &amp; EDGE IE MODE</th>
                  <th className="p-3.5">LAST HEARTBEAT</th>
                  <th className="p-3.5">ACTION</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-slate-300">
                {liveOnlinePcs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-12 text-center text-slate-400">
                      ప్రస్తుతం ఏ PC ఆన్‌లైన్‌లో రన్ అవ్వడం లేదు. ఏదైనా ఆఫీస్ PC లో E-Vedhika అప్లికేషన్ ఓపెన్ చేయగానే 60 సెకన్లలో ఇక్కడ 🟢 ONLINE గా కనిపిస్తుంది.
                    </td>
                  </tr>
                ) : (
                  liveOnlinePcs.map((pc, i) => (
                    <tr key={pc.pcId || i} className="hover:bg-slate-950/60 transition">
                      <td className="p-3.5">
                        <div className="font-bold text-white">{pc.pcName}</div>
                        <div className="text-[10px] text-cyan-400">{pc.pcId}</div>
                      </td>
                      <td className="p-3.5">
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-bold">
                          🟢 ONLINE ({pc.appState})
                        </span>
                      </td>
                      <td className="p-3.5 font-bold text-white">{pc.userName}</td>
                      <td className="p-3.5">
                        <div className="font-bold text-emerald-300">{pc.district} ({pc.state})</div>
                        <div className="text-[10px] text-slate-400">{pc.officeLocation}</div>
                      </td>
                      <td className="p-3.5">
                        <div>{pc.osVersion}</div>
                        <div className="text-[10px] text-indigo-300">{pc.appVersion} • {pc.resourceBuild}</div>
                      </td>
                      <td className="p-3.5">
                        <div className="text-emerald-400">{pc.dscStatus}</div>
                        <div className="text-[10px] text-cyan-400">{pc.edgeIeMode}</div>
                      </td>
                      <td className="p-3.5 text-emerald-300 whitespace-nowrap">{pc.lastSeenAt}</td>
                      <td className="p-3.5">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedPcId(pc.pcId)}
                            className="bg-emerald-600/30 hover:bg-emerald-600 text-emerald-200 hover:text-white border border-emerald-500/40 px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer whitespace-nowrap"
                          >
                            Inspect ➔
                          </button>
                          <a
                            href={`/admin/?section=pc-lookup&pc=${encodeURIComponent(pc.pcId)}`}
                            className="bg-cyan-500/20 hover:bg-cyan-600 text-cyan-200 hover:text-white border border-cyan-500/40 px-2 py-1 rounded-lg text-[10px] font-bold transition inline-flex items-center gap-1 whitespace-nowrap"
                            title="View full 360° PC Horoscope & History (PC జాతకం)"
                          >
                            <Sparkles className="w-3 h-3 text-cyan-300" />
                            <span>జాతకం</span>
                          </a>
                          <button
                            type="button"
                            aria-label={`Delete online PC ${pc.pcName || pc.pcId}`}
                            disabled={deletingPcs}
                            onClick={() => setConfirmDeletePc({ pcId: String(pc.pcId || ''), pcName: pc.pcName || String(pc.pcId || '') })}
                            className="bg-slate-800 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 px-2 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECTION 3: USER RATINGS & FEEDBACK */}
      {mainSection === 'feedback' && (
        <div className="space-y-6">
          {/* Submit Rating & Feedback Card */}
          <form onSubmit={handleSubmitWebFeedback} className="bg-slate-900 border border-amber-500/30 rounded-3xl p-6 space-y-4 shadow-xl">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-black text-amber-400 flex items-center gap-2">
                  <Star className="w-5 h-5 fill-amber-400 text-amber-400" />
                  <span>⭐ Give Your Star Rating &amp; Feedback (యూజర్ రేటింగ్ &amp; అభిప్రాయం ఇవ్వండి)</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  C# డెస్క్‌టాప్ అప్లికేషన్‌లో 17-స్టెప్స్ పూర్తయిన వెంటనే ఆటోమేటిక్‌గా రేటింగ్ డైలాగ్ ఓపెన్ అవుతుంది, లేదా ఇక్కడ నుండి కూడా నేరుగా రేటింగ్ ఇవ్వవచ్చు.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map(star => (
                  <button
                    type="button"
                    key={star}
                    onClick={() => setFbRating(star)}
                    className={`px-3 py-1.5 rounded-xl font-mono text-sm font-black transition cursor-pointer ${
                      star <= fbRating
                        ? 'bg-amber-400 text-slate-950 shadow'
                        : 'bg-slate-950 text-slate-500 border border-slate-800'
                    }`}
                  >
                    ★ {star}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono">
              <div>
                <label className="text-slate-400 block mb-1 font-bold">👤 ఆపరేటర్ పేరు (Operator Name)</label>
                <input
                  type="text"
                  value={fbOperator}
                  onChange={e => setFbOperator(e.target.value)}
                  placeholder="ఉదా: శ్రీనివాస్ (GP కార్యదర్శి)"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1 font-bold">🏛️ రాష్ట్రం (State)</label>
                <select
                  value={fbState}
                  onChange={e => setFbState(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                >
                  <option value="Telangana">Telangana (తెలంగాణ)</option>
                  <option value="Andhra Pradesh">Andhra Pradesh (ఆంధ్రప్రదేశ్)</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1 font-bold">📍 జిల్లా (District)</label>
                <input
                  type="text"
                  value={fbDistrict}
                  onChange={e => setFbDistrict(e.target.value)}
                  placeholder="ఉదా: Mancherial / Khammam / Warangal"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1 font-bold">🏢 గ్రామ పంచాయతీ / ఆఫీస్ పేరు</label>
                <input
                  type="text"
                  value={fbOffice}
                  onChange={e => setFbOffice(e.target.value)}
                  placeholder="ఉదా: నస్పూర్ గ్రామ పంచాయతీ"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-3 text-xs font-mono items-end">
              <div>
                <label className="text-slate-400 block mb-1 font-bold">📱 మొబైల్ నంబర్ (Optional)</label>
                <input
                  type="text"
                  value={fbPhone}
                  onChange={e => setFbPhone(e.target.value)}
                  placeholder="98XXXXXXXX"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="text-slate-400 block mb-1 font-bold">💬 మీ అభిప్రాయం (Feedback / Comments)</label>
                <input
                  type="text"
                  value={fbComments}
                  onChange={e => setFbComments(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-white"
                />
              </div>
              <button
                type="submit"
                disabled={submittingFb}
                className="bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 px-4 rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg transition cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{submittingFb ? 'Submitting...' : `Submit ${fbRating}★ Rating`}</span>
              </button>
            </div>
          </form>

          {/* Feedback List Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl font-mono text-xs">
            <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <h3 className="text-sm font-black text-white uppercase">⭐ RECEIVED OPERATOR RATINGS &amp; FEEDBACK ({feedbacks.length})</h3>
                <span className="text-amber-400 font-bold text-xs">Average Rating: {avgRatingComputed} / 5.0 ★</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {duplicateFeedbackAnalysis.duplicateCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeduplicateFeedbacks(true)}
                    disabled={deletingFeedbacks}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 font-mono text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition shadow"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Duplicate Ratings ({duplicateFeedbackAnalysis.duplicateCount})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Inline Confirmation: Deduplicate Feedbacks */}
            {confirmDeduplicateFeedbacks && (
              <div className="bg-amber-950/40 border-b border-amber-500/50 p-4 flex flex-col sm:flex-row justify-between items-center gap-3">
                <div className="flex items-center gap-2 text-amber-200 text-xs font-sans">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                  <span>
                    ఒకే PC / ఆపరేటర్ నుండి వచ్చిన <strong>{duplicateFeedbackAnalysis.duplicateCount}</strong> డూప్లికేట్ రేటింగ్స్ తొలగించబడతాయి (తాజా రివ్యూ మాత్రమే ఉంచబడుతుంది). ఖచ్చితంగా డిలీట్ చేయమంటారా?
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeduplicateFeedbacks(false)}
                    className="px-3 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => executeDeleteFeedbacks(Array.from(duplicateFeedbackAnalysis.duplicateFeedbackIds), 'Duplicate Feedbacks')}
                    disabled={deletingFeedbacks}
                    className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {deletingFeedbacks ? 'Deleting...' : 'Confirm Delete Duplicates'}
                  </button>
                </div>
              </div>
            )}

            {/* Inline Confirmation: Single Delete Feedback */}
            {confirmDeleteFeedback && (
              <div className="bg-rose-950/40 border-b border-rose-500/50 p-4 flex flex-col sm:flex-row justify-between items-center gap-3">
                <div className="flex items-center gap-2 text-rose-200 text-xs font-sans">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>
                    <strong>{confirmDeleteFeedback.operatorName}</strong> ({confirmDeleteFeedback.rating}★) ఫీడ్‌బ్యాక్ రివ్యూను ఖచ్చితంగా డిలీట్ చేయమంటారా?
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteFeedback(null)}
                    className="px-3 py-1 rounded-lg bg-slate-800 text-slate-300 text-xs font-bold hover:bg-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => executeDeleteFeedbacks([String(confirmDeleteFeedback.id)], 'Single Feedback')}
                    disabled={deletingFeedbacks}
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    {deletingFeedbacks ? 'Deleting...' : 'Delete'}
                  </button>
                </div>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-[11px]">
                  <tr>
                    <th className="p-3.5">RATING</th>
                    <th className="p-3.5">OPERATOR</th>
                    <th className="p-3.5">OFFICE / GP LOCATION</th>
                    <th className="p-3.5">PC NAME &amp; BUILD</th>
                    <th className="p-3.5">FEEDBACK / COMMENTS</th>
                    <th className="p-3.5">TIMESTAMP</th>
                    <th className="p-3.5 text-center">ACTIONS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-300">
                  {feedbacks.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-10 text-center text-slate-400">
                        ఇంకా ఫీడ్‌బ్యాక్ నమోదు కాలేదు. పైన ఉన్న ఫారమ్ ద్వారా లేదా C# అప్లికేషన్ నుండి రేటింగ్ ఇవ్వగానే ఇక్కడ కనిపిస్తుంది.
                      </td>
                    </tr>
                  ) : (
                    feedbacks.map((fb, idx) => (
                      <tr key={fb.id || idx} className="hover:bg-slate-950/60">
                        <td className="p-3.5 text-amber-400 font-bold text-sm">
                          {'★'.repeat(Number(fb.rating || 5))}{'☆'.repeat(5 - Number(fb.rating || 5))} ({fb.rating || 5}/5)
                        </td>
                        <td className="p-3.5">
                          <div className="font-bold text-white">{fb.operatorName}</div>
                          {fb.contactPhone && <div className="text-[10px] text-slate-400">{fb.contactPhone}</div>}
                        </td>
                        <td className="p-3.5 text-emerald-300">{fb.officeLocation}</td>
                        <td className="p-3.5">
                          <div className="text-white">{fb.pcName}</div>
                          <div className="text-[10px] text-cyan-400">{fb.resourceBuild || '2026.11.27.R2'}</div>
                        </td>
                        <td className="p-3.5 max-w-md text-slate-200">{fb.comments}</td>
                        <td className="p-3.5 text-slate-400 whitespace-nowrap">{fb.timestampIST || fb.submittedAt}</td>
                        <td className="p-3.5 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            {duplicateFeedbackAnalysis.duplicateFeedbackIds.has(String(fb.id)) && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold border border-amber-500/40">
                                DUP
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteFeedback(fb)}
                              title="Delete this feedback review"
                              className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 cursor-pointer transition"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: ALL REPORTS ARCHIVE */}
      {mainSection === 'reports' && (
        <div className="space-y-4">
          {/* Filters and Controls */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3 font-mono text-xs">
            <div className="flex flex-col lg:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 overflow-x-auto w-full lg:w-auto pb-2 lg:pb-0">
                {[
                  { id: 'ALL', label: 'All Reports' },
                  { id: 'APP_UNINSTALLED', label: '🗑️ Uninstalled PCs' },
                  { id: 'VERSION_UPGRADE', label: '🔄 Version Upgrades (v1.1.1)' },
                  { id: 'INSTALLATION', label: 'New Installations' },
                  { id: 'DEPLOYMENT_AUDIT', label: '17-Step Deployment' },
                  { id: 'GUARDIAN_EVENT', label: 'Guardian Auto-Repair' },
                  { id: 'ERROR_EXCEPTION', label: 'Errors & Exceptions' }
                ].map(cat => (
                  <button
                    key={cat.id}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`px-3 py-1.5 rounded-xl transition whitespace-nowrap text-[11px] font-bold cursor-pointer ${
                      activeCategory === cat.id
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow'
                        : 'bg-slate-950 text-slate-400 hover:text-white border border-slate-800'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap">
                {duplicateReportAnalysis.duplicateCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeduplicateReports(true)}
                    className="px-3 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl font-bold transition shrink-0 cursor-pointer inline-flex items-center gap-1.5 text-[11px]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Duplicate Logs ({duplicateReportAnalysis.duplicateCount})</span>
                  </button>
                )}
                <div className="relative flex-1 lg:w-64">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    aria-label="Search report events"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && fetchReportsData()}
                    placeholder="Search PC name, ID, office or details..."
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={fetchReportsData}
                  className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold transition shrink-0 cursor-pointer"
                >
                  Filter
                </button>
              </div>
            </div>

            {confirmDeduplicateReports && duplicateReportAnalysis.duplicateCount > 0 && (
              <div className="bg-amber-950/60 border border-amber-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-sans">
                <span className="text-xs text-amber-200">
                  మొత్తం <strong>{duplicateReportAnalysis.duplicateCount}</strong> డబుల్ / అదనపు రిపోర్ట్ లాగ్స్‌ను డిలీట్ చేయాలా? (ప్రతి PC యొక్క తాజా రిపోర్ట్ ఉంచబడుతుంది)
                </span>
                <div className="flex items-center gap-2 shrink-0 font-mono">
                  <button
                    type="button"
                    disabled={deletingReports}
                    onClick={() =>
                      deleteReportsFromCloudAndLocal(
                        Array.from(duplicateReportAnalysis.duplicateReportIds),
                        'Duplicate Report Logs Cleanup'
                      )
                    }
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingReports ? 'Deleting...' : `Confirm Delete (${duplicateReportAnalysis.duplicateCount})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeduplicateReports(false)}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {confirmDeleteReport && (
              <div className="bg-rose-950/60 border border-rose-500/50 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-sans">
                <span className="text-xs text-rose-200">
                  ఈ రిపోర్ట్ <strong className="font-mono text-white">{confirmDeleteReport.reportId || confirmDeleteReport.eventId}</strong> ({confirmDeleteReport.pcName}) ను శాశ్వతంగా డిలీట్ చేయాలా?
                </span>
                <div className="flex items-center gap-2 shrink-0 font-mono">
                  <button
                    type="button"
                    disabled={deletingReports}
                    onClick={() =>
                      deleteReportsFromCloudAndLocal(
                        [String(confirmDeleteReport.reportId || confirmDeleteReport.eventId || '')],
                        confirmDeleteReport.pcName
                      )
                    }
                    className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                  >
                    {deletingReports ? 'Deleting...' : 'Confirm Delete Log'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteReport(null)}
                    className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Reports Data Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl font-mono text-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-[11px]">
                  <tr>
                    <th className="p-3.5">EVENT ID</th>
                    <th className="p-3.5">REPORT CATEGORY</th>
                    <th className="p-3.5">PC IDENTITY &amp; LOCATION</th>
                    <th className="p-3.5">VERSION &amp; UPGRADE DETAILS</th>
                    <th className="p-3.5">STATUS</th>
                    <th className="p-3.5">TIMESTAMP (IST)</th>
                    <th className="p-3.5">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-300">
                  {filteredReports.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-12 text-center text-slate-500">
                        <FileText className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                        No report events found matching the selected filters.
                      </td>
                    </tr>
                  ) : (
                    filteredReports.map((r, idx) => {
                      const rid = String(r.reportId || r.eventId || '');
                      const isDupEvent = duplicateReportAnalysis.duplicateReportIds.has(rid);
                      return (
                        <tr key={rid || idx} className={`hover:bg-slate-950/60 transition ${isDupEvent ? 'bg-amber-950/15' : ''}`}>
                          <td className="p-3.5 text-cyan-400 font-bold text-[11px]">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span>{rid}</span>
                              {isDupEvent && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px]">
                                  DUPLICATE
                                </span>
                              )}
                            </div>
                            <div className="text-[9px] text-emerald-400 mt-0.5">{r.recordSource || 'FIREBASE_LIVE_CLOUD'}</div>
                          </td>
                          <td className="p-3.5">
                            <span className={`text-[10px] px-2.5 py-1 rounded border font-bold ${
                              r.reportType === 'VERSION_UPGRADE' || r.reportType === 'OTA_VERIFIED'
                                ? 'bg-indigo-950/80 text-indigo-300 border-indigo-600/50'
                                : 'bg-slate-950 text-slate-300 border-slate-800'
                            }`}>
                              {r.reportType}
                            </span>
                          </td>
                          <td className="p-3.5">
                            <div className="font-bold text-white">{r.pcName} ({r.userName || 'Operator'})</div>
                            <div className="text-[10px] text-emerald-300">{r.district} ({r.state}) — {r.officeLocation}</div>
                            <div className="text-[10px] text-slate-500">{r.pcId}</div>
                          </td>
                          <td className="p-3.5 text-slate-300 max-w-md">
                            <div className="font-bold text-indigo-300">
                              {r.appVersion || 'v1.1.1'}
                              {r.resourceBuild && !String(r.appVersion || '').includes(r.resourceBuild) && (
                                <span className="text-emerald-400 text-[10px]"> ({r.resourceBuild})</span>
                              )}
                            </div>
                            {(r.details || r.remarks) && (
                              <div className="text-[10px] text-slate-400 mt-0.5 break-words">{r.details || r.remarks}</div>
                            )}
                          </td>
                          <td className="p-3.5">
                            <span className={`text-[10px] px-2.5 py-0.5 rounded font-bold ${
                              r.status === 'SUCCESS' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                              r.status === 'FAILED' ? 'bg-red-500/20 text-red-400 border border-red-500/30' :
                              'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                            }`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="p-3.5 text-slate-400 text-[11px] whitespace-nowrap">{r.timestampIst || r.timestampUtc}</td>
                          <td className="p-3.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedPcId(r.pcId)}
                                className="bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-slate-700 px-2.5 py-1 rounded-lg text-[10px] transition font-bold cursor-pointer whitespace-nowrap"
                              >
                                View PC
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete report ${rid}`}
                                disabled={deletingReports}
                                onClick={() => setConfirmDeleteReport(r)}
                                className="bg-slate-800 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 px-2 py-1 rounded-lg text-[10px] transition font-bold cursor-pointer inline-flex items-center gap-1 disabled:opacity-50"
                                title="Delete this report event"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Delete</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 5: COMPLETE APPLICATION UPDATE & RELEASE HISTORY */}
      {mainSection === 'updates' && (
        <div className="space-y-4">
          {releases.map((rel, idx) => (
            <div key={rel.releaseId || idx} className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-slate-800 pb-4">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className="text-lg font-black text-white font-mono">{rel.version}</span>
                    <span className="px-2.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-mono text-xs font-bold">
                      Resource Build: {rel.resourceBuild}
                    </span>
                    <span className="px-2.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono text-[10px] font-bold">
                      {rel.signatureStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 font-mono mt-1">
                    Release ID: {rel.releaseId} • Date: {rel.releaseDate} • Package Size: {rel.packageSize}
                  </p>
                </div>
                <div className="text-xs font-mono text-slate-400">
                  SHA-256: <span className="text-cyan-400">{String(rel.sha256).slice(0, 24)}...</span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <h4 className="font-mono font-bold text-emerald-400 uppercase mb-2">✨ New Features &amp; Enhancements</h4>
                  <ul className="list-disc list-inside space-y-1.5 text-slate-300">
                    {(rel.newFeatures || []).map((nf: string, i: number) => <li key={i}>{nf}</li>)}
                  </ul>
                </div>
                <div className="bg-slate-950 p-4 rounded-2xl border border-slate-800">
                  <h4 className="font-mono font-bold text-amber-400 uppercase mb-2">🛠️ Bug Fixes, Security &amp; Performance</h4>
                  <ul className="list-disc list-inside space-y-1.5 text-slate-300">
                    {(rel.bugFixes || []).map((bf: string, i: number) => <li key={i}>{bf}</li>)}
                    {(rel.securityUpdates || []).map((su: string, i: number) => <li key={`s-${i}`}>{su}</li>)}
                    {(rel.performanceImprovements || []).map((pi: string, i: number) => <li key={`p-${i}`}>{pi}</li>)}
                  </ul>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* SECTION 6: WEBSITE ADMIN CODE (ubd_monitoring.php) */}
      {mainSection === 'website-code' && (
        <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4 shadow-xl">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-black text-white font-mono">
                /admin/ubd_monitoring.php — Complete Website Source Code ({summary.latestVersion || 'v1.1.1'} • {summary.latestResourceBuild || '2026.12.R99'})
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Deploy or copy this file directly to your central server to display all Installed PCs, Live Online PCs, User Ratings &amp; Feedback, and 17-step audits.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopyWebsiteCode}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-mono text-xs font-bold flex items-center gap-1.5 shadow transition"
              >
                <Copy className="w-4 h-4" /> Copy Full Code
              </button>
              <a
                href="/api/reports/source-code/ubd_monitoring_php?download=1"
                download="ubd_monitoring.php"
                className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-mono text-xs font-bold flex items-center gap-1.5 shadow transition"
              >
                <Download className="w-4 h-4" /> Download ubd_monitoring.php
              </a>
            </div>
          </div>

          <pre className="bg-slate-950 border border-slate-800 rounded-2xl p-4 text-xs font-mono text-cyan-300 overflow-x-auto max-h-[520px]">
            <code>{phpSourceCode || 'Loading ubd_monitoring.php source code...'}</code>
          </pre>
        </div>
      )}

      {/* Individual PC Details Modal */}
      {selectedPcId && (
        <PCDetailsModal
          pcId={selectedPcId}
          initialPc={installedPcs.find((p) => p.pcId === selectedPcId)}
          initialReports={reports.filter((r) => r.pcId === selectedPcId)}
          onClose={() => setSelectedPcId(null)}
        />
      )}

    </div>
  );
};
