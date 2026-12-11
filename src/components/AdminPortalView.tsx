import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, CreditCard, ShieldCheck, ArrowLeft, AlertTriangle, Lock, LogOut, Sparkles, Wrench, Trash2, Megaphone, Headphones, MessageSquare } from 'lucide-react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { auth, googleProvider, signInWithPopup, signOut, ADMIN_EMAIL } from '../firebase';
import { ReportCenter } from './ReportCenter';
import { PaymentLicenseHubView } from './PaymentLicenseHubView';
import { PcHoroscopeView } from './PcHoroscopeView';
import { OperatorQuickToolsCard } from './OperatorQuickToolsCard';
import { AdminPostPublisherView } from './AdminPostPublisherView';
import { AdminSupportChatDesk } from './AdminSupportChatDesk';
import {
  SupportChatSession,
  playSupportChime,
  readCachedAdminSupportChats,
  subscribeToAllAdminSupportChats
} from '../services/supportChatService';

interface AdminErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AdminErrorBoundary extends React.Component<{ children: React.ReactNode }, AdminErrorBoundaryState> {
  declare state: AdminErrorBoundaryState;
  declare props: { children: React.ReactNode };
  declare setState: (state: Partial<AdminErrorBoundaryState>) => void;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): AdminErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected Admin error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-3xl mx-auto m-4 bg-rose-950/40 border border-rose-500/40 rounded-2xl p-5 text-slate-100 space-y-3">
          <div className="flex items-center gap-2 text-rose-300 font-bold text-sm">
            <AlertTriangle className="w-5 h-5" />
            <span>Admin Cloud Sync Notice</span>
          </div>
          <p className="text-xs text-slate-300 font-mono break-all">{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold cursor-pointer"
          >
            🔄 Retry Loading Panel
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

interface AdminPortalViewProps {
  initialSection?: 'reports' | 'payments' | 'pc-lookup' | 'posts' | 'live-chat';
  onExitAdmin?: () => void;
}

export const AdminPortalView: React.FC<AdminPortalViewProps> = ({
  initialSection = 'reports',
  onExitAdmin
}) => {
  const [targetPcId, setTargetPcId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('pc') || params.get('pcId') || '';
    } catch {}
    return '';
  });

  const [reportSubSection, setReportSubSection] = useState<'installed-pcs' | 'uninstalled-pcs'>('installed-pcs');

  const [section, setSection] = useState<'reports' | 'payments' | 'pc-lookup' | 'quick-tools' | 'posts' | 'live-chat'>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const pathLower = window.location.pathname.toLowerCase();
      if (params.get('section') === 'live-chat' || params.get('section') === 'support-chat' || params.get('section') === 'chat') {
        return 'live-chat';
      }
      if (params.get('section') === 'posts' || params.get('section') === 'broadcasts' || pathLower.endsWith('/admin/posts') || pathLower.endsWith('/admin/post')) {
        return 'posts';
      }
      if (params.get('section') === 'quick-tools') {
        return 'quick-tools';
      }
      if (
        params.get('section') === 'pc-lookup' ||
        params.get('section') === 'horoscope' ||
        params.get('section') === 'pc-horoscope' ||
        params.get('pc')
      ) {
        return 'pc-lookup';
      }
      if (
        pathLower.endsWith('/admin/payments') ||
        params.get('pay') === '1' ||
        params.get('section') === 'payments' ||
        params.get('section') === 'admin-license'
      ) {
        return 'payments';
      }
    } catch {}
    return initialSection;
  });

  // Strict Google Admin Authentication Gate (Required for both /admin/ and /live-pc-reports)
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string>('');
  const [signingIn, setSigningIn] = useState<boolean>(false);

  // 🛠️ DEV MODE: localhost & 127.0.0.1 lo auth bypass — production lo disable avutundi
  const isLocalDev = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const isFirebaseAdminSignedIn = Boolean(
    authReady &&
    firebaseUser &&
    firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()
  );

  const isVerifiedAdmin = isLocalDev || isFirebaseAdminSignedIn;

  // Single real-time Firestore listener for all operator support chats across the entire Admin Portal
  const [supportChats, setSupportChats] = useState<SupportChatSession[]>([]);
  const [supportChatListenerError, setSupportChatListenerError] = useState<string>('');
  const prevSupportUnreadRef = useRef<number>(0);
  const hasLoadedSupportChatsRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isFirebaseAdminSignedIn) {
      setSupportChats([]);
      setSupportChatListenerError('');
      hasLoadedSupportChatsRef.current = false;
      prevSupportUnreadRef.current = 0;
      return;
    }

    // Quota-Saver: only open real-time Firestore listener when Admin is viewing Live Support Chat;
    // on all other Admin tabs, display cached support chat badge with 0 Firestore reads.
    if (section !== 'live-chat') {
      const cached = readCachedAdminSupportChats();
      if (cached.length > 0) {
        setSupportChats(cached);
      }
      return;
    }

    const unsub = subscribeToAllAdminSupportChats(
      (list) => {
        const unreadSum = list.reduce((sum, c) => sum + (c.unreadByAdmin || 0), 0);
        if (hasLoadedSupportChatsRef.current && unreadSum > prevSupportUnreadRef.current) {
          playSupportChime('incoming');
        }
        hasLoadedSupportChatsRef.current = true;
        prevSupportUnreadRef.current = unreadSum;
        setSupportChats(list);
        setSupportChatListenerError('');
      },
      (err) => {
        setSupportChatListenerError(err.message || 'Live support sync paused.');
      }
    );
    return () => unsub();
  }, [isFirebaseAdminSignedIn, section]);

  const totalUnreadSupportMsgs = useMemo(
    () => supportChats.reduce((sum, c) => sum + (c.unreadByAdmin || 0), 0),
    [supportChats]
  );

  const activeSupportChatsCount = useMemo(
    () => supportChats.filter((c) => c.status !== 'RESOLVED').length,
    [supportChats]
  );

  // Unlock native html/body scrolling while Admin Portal is open so mouse wheel,
  // browser scrollbar, middle-click drag, and trackpad gestures work 100% natively!
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverflowY = html.style.overflowY;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverflowY = body.style.overflowY;
    const prevBodyHeight = body.style.height;
    const prevBodyMinHeight = body.style.minHeight;

    html.style.overflow = 'auto';
    html.style.overflowY = 'auto';
    body.style.overflow = 'auto';
    body.style.overflowY = 'auto';
    body.style.height = 'auto';
    body.style.minHeight = '100vh';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overflowY = prevHtmlOverflowY;
      body.style.overflow = prevBodyOverflow;
      body.style.overflowY = prevBodyOverflowY;
      body.style.height = prevBodyHeight;
      body.style.minHeight = prevBodyMinHeight;
    };
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
      setAuthReady(true);
      if (u && u.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        setAuthError(
          `This account (${u.email}) is not authorized. Please sign in with ${ADMIN_EMAIL}.`
        );
      } else {
        setAuthError('');
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const sec = params.get('section');
      if (sec === 'live-chat' || sec === 'support-chat' || sec === 'chat') {
        setSection('live-chat');
        return;
      }
      if (sec === 'posts' || sec === 'broadcasts') {
        setSection('posts');
        return;
      }
      if (sec === 'payments' || sec === 'admin-license' || params.get('pay') === '1') {
        setSection('payments');
        return;
      }
      if (sec === 'pc-lookup' || sec === 'horoscope' || sec === 'pc-horoscope' || params.get('pc')) {
        setSection('pc-lookup');
        return;
      }
    } catch {}
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    const prevTitle = document.title;
    const unreadPrefix = totalUnreadSupportMsgs > 0 ? `(${totalUnreadSupportMsgs}) ` : '';
    document.title = !isVerifiedAdmin
      ? 'E-Vedhika Admin Portal — Secure Login'
      : section === 'live-chat'
        ? `${unreadPrefix}E-Vedhika Admin Portal — Live Support Chat`
        : section === 'posts'
          ? `${unreadPrefix}E-Vedhika Admin Portal — Posts & Broadcast Manager`
          : section === 'quick-tools'
            ? `${unreadPrefix}E-Vedhika Admin Portal — Quick Tools & Server Ping`
            : section === 'pc-lookup'
              ? `${unreadPrefix}E-Vedhika Admin Portal — PC Horoscope`
              : section === 'payments'
                ? `${unreadPrefix}E-Vedhika Admin Portal — Payments & License Control`
                : `${unreadPrefix}E-Vedhika Admin Portal — Live PC Reports`;
    return () => {
      document.title = prevTitle;
    };
  }, [section, isVerifiedAdmin, totalUnreadSupportMsgs]);

  const switchSection = (next: 'reports' | 'payments' | 'pc-lookup' | 'quick-tools' | 'posts' | 'live-chat', pcId?: string) => {
    setSection(next);
    if (pcId) setTargetPcId(pcId);
    try {
      const url = new URL(window.location.href);
      const lowerP = url.pathname.toLowerCase();
      const basePrefix = lowerP.startsWith('/ubdtools') ? '/UBDTOOLS' : '';
      url.pathname = `${basePrefix}/admin/`;

      if (next === 'live-chat') {
        url.searchParams.set('section', 'live-chat');
        url.searchParams.delete('pc');
      } else if (next === 'posts') {
        url.searchParams.set('section', 'posts');
        url.searchParams.delete('pc');
      } else if (next === 'payments') {
        url.searchParams.set('section', 'payments');
        url.searchParams.delete('pc');
      } else if (next === 'pc-lookup') {
        url.searchParams.set('section', 'pc-lookup');
        if (pcId) url.searchParams.set('pc', pcId);
      } else if (next === 'quick-tools') {
        url.searchParams.set('section', 'quick-tools');
        url.searchParams.delete('pc');
      } else {
        url.searchParams.delete('section');
        url.searchParams.delete('pay');
        url.searchParams.delete('pc');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {}
  };

  const handleGoogleAdminLogin = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (res.user?.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()) {
        setAuthError(
          `Access Denied: ${res.user?.email || 'Unknown user'} does not have Admin access. Please sign in with ${ADMIN_EMAIL}.`
        );
      }
    } catch (e: any) {
      if (String(e?.code || e?.message || '').includes('unauthorized-domain')) {
        const host = window.location.hostname;
        setAuthError(
          `Add "${host}" to Firebase Authorized Domains (Firebase Console -> Authentication -> Settings -> Authorized domains).`
        );
      } else {
        setAuthError(e?.message || 'Google Admin Sign-In failed. Please try again.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setAuthError('');
  };

  // STRICT LOGIN GATE: Nothing in /admin/ or /live-pc-reports renders until verified Admin logs in
  const handleExitMainTool = () => {
    if (onExitAdmin) {
      onExitAdmin();
    } else {
      const isGh = typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');
      window.location.href = isGh ? '/UBDTOOLS/' : '/';
    }
  };

  if (!isVerifiedAdmin) {
    return (
      <div className="min-h-screen w-full overflow-x-hidden bg-[#07090F] text-slate-100 flex flex-col items-center justify-center p-4 relative z-10">
        <div className="w-full max-w-md bg-[#0D111C] border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-cyan-500 to-emerald-500 flex items-center justify-center shadow-lg shrink-0">
              <Lock className="w-5 h-5 text-slate-950" />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-white">
                E-VEDHIKA ADMIN PORTAL
              </h1>
              <p className="text-[11px] font-mono text-cyan-400">
                PROTECTED LIVE REPORTS &amp; PAYMENTS
              </p>
            </div>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3.5 text-xs text-slate-300 leading-relaxed space-y-1.5">
            <p className="font-semibold text-white">
              🔒 Admin Login Required
            </p>
            <p>
              Access to live PC reports (<span className="font-mono text-cyan-300">/live-pc-reports</span>) and payments/licensing requires authentication with an authorized Administrator Google account.
            </p>
          </div>

          {authError && (
            <div className="bg-rose-950/60 border border-rose-500/40 rounded-xl p-3 text-xs text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {!authReady ? (
            <div className="py-3 text-center text-xs font-mono text-slate-400">
              Checking Admin Session...
            </div>
          ) : (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={handleGoogleAdminLogin}
                disabled={signingIn}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 disabled:opacity-60 text-white font-mono text-xs font-bold flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{signingIn ? 'Signing in...' : '🔐 Sign in with Google Admin'}</span>
              </button>

              {firebaseUser && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out ({firebaseUser.email}) &amp; Switch Account</span>
                </button>
              )}

              {onExitAdmin && (
                <button
                  type="button"
                  onClick={onExitAdmin}
                  className="w-full py-2 px-4 rounded-xl bg-transparent hover:bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 font-mono text-xs flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back to Main Tool</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-[#07090F] text-slate-100 flex flex-col relative z-10">
      {/* Dedicated 2-Row Admin Header so ALL tabs (including Posts & Polls) are 100% visible on every screen */}
      <header className="sticky top-0 z-30 bg-[#0B0F19]/95 backdrop-blur-md border-b border-slate-800 px-3 sm:px-4 lg:px-5 py-2.5">
        <div className="max-w-[1440px] mx-auto flex flex-col gap-2.5">
          {/* Row 1: Brand Title + Utility Actions */}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-emerald-500 flex items-center justify-center shadow-lg shrink-0">
                <ShieldCheck className="w-5 h-5 text-slate-950" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm sm:text-base font-black tracking-tight text-white">
                    E-VEDHIKA ADMIN PORTAL
                  </span>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-mono font-bold text-emerald-300">
                    REPORTS • PAYMENTS • POSTS &amp; POLLS • PC HOROSCOPE
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Live PC Reports, Payments, Posts &amp; Live Polls — Admin: {firebaseUser?.email}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  switchSection('payments');
                  setTimeout(() => {
                    const el = document.getElementById('admin-telegram-bot-settings');
                    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }, 150);
                }}
                className="px-3 py-1.5 rounded-xl bg-sky-950/80 hover:bg-sky-800 border border-sky-500/40 text-xs font-mono font-bold text-sky-200 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition"
                title="Change Telegram Bot Token & Username (@UBD_ins_bot)"
              >
                <span>🤖 Telegram Bot</span>
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                className="px-3 py-1.5 rounded-xl bg-rose-950/70 hover:bg-rose-800 border border-rose-500/40 text-xs font-mono text-rose-200 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition"
                title="Sign out of Admin Portal"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>Sign Out</span>
              </button>

              <button
                type="button"
                onClick={handleExitMainTool}
                className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-slate-300 whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition"
              >
                <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Main Tool</span>
              </button>
            </div>
          </div>

          {/* Row 2: Primary Admin Navigation Tabs (Always Wraps Cleanly — Never Clips) */}
          <nav
            aria-label="Admin Portal Sections"
            className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80"
          >
            <button
              type="button"
              onClick={() => {
                setReportSubSection('installed-pcs');
                switchSection('reports');
              }}
              className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'reports' && reportSubSection === 'installed-pcs'
                  ? 'bg-cyan-600 text-white shadow-lg ring-2 ring-cyan-400/40'
                  : 'bg-slate-900 text-slate-300 hover:text-white border border-slate-800'
              }`}
            >
              <BarChart3 className="w-4 h-4 shrink-0" />
              <span>Live PC Reports</span>
            </button>

            <button
              type="button"
              onClick={() => switchSection('posts')}
              className={`px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'posts'
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow-lg ring-2 ring-amber-300/60'
                  : 'bg-amber-950/60 text-amber-200 hover:text-white border border-amber-500/50'
              }`}
              title="Create, Edit & Delete Admin Posts, Live Polls & View Real-Time Likes, Reactions & Comments"
            >
              <Megaphone className={`w-4 h-4 shrink-0 ${section === 'posts' ? 'text-slate-950' : 'text-amber-300'}`} />
              <span>📢 Posts &amp; Live Polls</span>
            </button>

            <button
              type="button"
              onClick={() => switchSection('live-chat')}
              className={`relative px-3.5 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'live-chat'
                  ? 'bg-gradient-to-r from-emerald-500 to-teal-500 text-slate-950 shadow-lg ring-2 ring-emerald-300/60'
                  : 'bg-emerald-950/60 text-emerald-200 hover:text-white border border-emerald-500/50'
              }`}
              title="Real-Time Live Support Chat with Panchayat & Mandal Operators"
            >
              <Headphones className={`w-4 h-4 shrink-0 ${section === 'live-chat' ? 'text-slate-950' : 'text-emerald-300'}`} />
              <span>💬 Live Support Chat</span>
              {totalUnreadSupportMsgs > 0 ? (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-black leading-none animate-pulse">
                  {totalUnreadSupportMsgs}
                </span>
              ) : activeSupportChatsCount > 0 ? (
                <span className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-black leading-none ${
                  section === 'live-chat' ? 'bg-slate-950/20 text-slate-950' : 'bg-emerald-500/25 text-emerald-200'
                }`}>
                  {activeSupportChatsCount}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => switchSection('payments')}
              className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'payments'
                  ? 'bg-emerald-600 text-white shadow-lg ring-2 ring-emerald-400/40'
                  : 'bg-slate-900 text-emerald-300 hover:text-white border border-slate-800'
              }`}
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>Payments &amp; License Control</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setReportSubSection('uninstalled-pcs');
                switchSection('reports');
              }}
              className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'reports' && reportSubSection === 'uninstalled-pcs'
                  ? 'bg-rose-600 text-white shadow-lg ring-2 ring-rose-400/40'
                  : 'bg-rose-950/60 text-rose-300 hover:text-white border border-rose-500/40'
              }`}
              title="View Uninstalled PCs Audit Report"
            >
              <Trash2 className="w-4 h-4 shrink-0 text-rose-300" />
              <span>🗑️ Uninstalled PCs</span>
            </button>

            <button
              type="button"
              onClick={() => switchSection('pc-lookup')}
              className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'pc-lookup'
                  ? 'bg-gradient-to-r from-cyan-600 via-sky-600 to-emerald-600 text-white shadow-lg ring-2 ring-cyan-400/40'
                  : 'bg-slate-900 text-cyan-300 hover:text-white border border-cyan-500/30'
              }`}
              title="Inspect Complete PC Horoscope & Hardware History"
            >
              <Sparkles className="w-4 h-4 shrink-0 text-cyan-300" />
              <span>PC Horoscope</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setReportSubSection('feedback');
                switchSection('reports');
              }}
              className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'reports' && reportSubSection === 'feedback'
                  ? 'bg-amber-500 text-slate-950 shadow-lg ring-2 ring-amber-300/60'
                  : 'bg-slate-900 text-amber-300 hover:text-white border border-amber-500/30'
              }`}
              title="Give Your Star Rating & View Operator Feedbacks"
            >
              <span>⭐ Ratings &amp; Feedback</span>
            </button>

            <button
              type="button"
              onClick={() => switchSection('quick-tools')}
              className={`px-3 py-1.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap transition flex items-center gap-1.5 cursor-pointer ${
                section === 'quick-tools'
                  ? 'bg-indigo-600 text-white shadow-lg ring-2 ring-indigo-400/40'
                  : 'bg-slate-900 text-indigo-300 hover:text-white border border-indigo-500/30'
              }`}
              title="Operator Quick Tools & NIC Server Live Ping Monitor"
            >
              <Wrench className="w-4 h-4 shrink-0 text-indigo-300" />
              <span>Quick Tools &amp; Ping</span>
            </button>
          </nav>
        </div>
      </header>

      {/* Main Content: Reports, Payments, Posts, Live Support Chat, PC Horoscope, OR Quick Tools */}
      <main className="flex-1 w-full">
        <AdminErrorBoundary>
          {section === 'reports' ? (
            <ReportCenter
              initialMainSection={reportSubSection}
              onOpenPosts={() => switchSection('posts')}
              onOpenLiveChat={() => switchSection('live-chat')}
              unreadSupportCount={totalUnreadSupportMsgs}
            />
          ) : section === 'live-chat' ? (
            <AdminSupportChatDesk
              chats={supportChats}
              adminName={firebaseUser?.displayName || 'E-Vedhika Technician'}
              isFirebaseAuthenticated={isFirebaseAdminSignedIn}
              onRequestGoogleLogin={handleGoogleAdminLogin}
              onInspectPc={(pcId) => switchSection('pc-lookup', pcId)}
              listenerError={supportChatListenerError}
            />
          ) : section === 'payments' ? (
            <PaymentLicenseHubView defaultSubTab="admin-controls" />
          ) : section === 'posts' ? (
            <AdminPostPublisherView embeddedInAdmin={true} />
          ) : section === 'quick-tools' ? (
            <div className="max-w-7xl mx-auto p-4 sm:p-6">
              <OperatorQuickToolsCard />
            </div>
          ) : (
            <PcHoroscopeView
              initialPcId={targetPcId}
              onSelectPcId={(id) => {
                setTargetPcId(id);
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.set('pc', id);
                  window.history.replaceState({}, '', url.toString());
                } catch {}
              }}
              onOpenPayments={() => switchSection('payments')}
            />
          )}
        </AdminErrorBoundary>
      </main>

      {/* Floating Admin Live Support Quick-Reply Alert when Admin is viewing another tab */}
      {section !== 'live-chat' && (
        <button
          type="button"
          onClick={() => switchSection('live-chat')}
          className={`fixed bottom-5 right-5 z-40 flex items-center gap-2.5 px-4 py-3 rounded-full shadow-2xl border transition-all cursor-pointer ${
            totalUnreadSupportMsgs > 0
              ? 'bg-gradient-to-r from-rose-600 via-orange-600 to-emerald-600 border-rose-300/60 text-white animate-bounce'
              : 'bg-[#0D1628]/95 hover:bg-emerald-950 border-emerald-500/50 text-emerald-200'
          }`}
          title="Open Real-Time Live Technician Support Desk"
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span className="text-xs font-mono font-extrabold whitespace-nowrap">
            {totalUnreadSupportMsgs > 0
              ? `🔔 ${totalUnreadSupportMsgs} New Support Chat — Reply Now`
              : `💬 Live Support (${activeSupportChatsCount})`}
          </span>
        </button>
      )}
    </div>
  );
};
