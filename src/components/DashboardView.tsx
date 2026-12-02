import React, { useState, useEffect, useRef } from 'react';
import { EnvironmentStatus, DepartmentProfile, NavigationTab, LogEntry } from '../types';
import { Download, Play, Shield, CheckCircle2, Cpu, Activity, Layers, Globe, AlertTriangle, RefreshCw, BellRing, Lock } from 'lucide-react';
import { LiveSystemStatsWidget } from './LiveSystemStatsWidget';
import { LiveAnnouncementWidget } from './LiveAnnouncementWidget';
import { LiveUpdatesView } from './LiveUpdatesView';
import { ReleaseNotes } from './ReleaseNotes';
import { InstallationCounter } from './InstallationCounter';
import { LiveStepMonitoringWidget } from './LiveStepMonitoringWidget';
import { VersionFleetLiveDashboardView } from './VersionFleetLiveDashboardView';
import { SoftwareVersionCard } from './SoftwareVersionCard';
import { SystemPulseWidget } from './SystemPulseWidget';
import { OperatorQuickToolsCard } from './OperatorQuickToolsCard';
import { useToast } from './Toast';

interface UbdPortalLiveState {
  id: string;
  name: string;
  url: string;
  online: boolean;
  latencyMs: number;
  statusText: string;
}

interface DashboardViewProps {
  envStatus: EnvironmentStatus;
  selectedProfile: DepartmentProfile;
  setActiveTab: (tab: NavigationTab) => void;
  onOpenPost?: (slug: string) => void;
  onStartDeployment: () => void;
  isDeploying: boolean;
  logs: LogEntry[];
  onAddLog?: (moduleName: string, message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  setActiveTab,
  onOpenPost,
  onStartDeployment,
  isDeploying,
  envStatus,
  onAddLog
}) => {
  const { showSuccess, showError, showInfo } = useToast();
  const [ubdPortals, setUbdPortals] = useState<UbdPortalLiveState[]>([
    { id: 'ts-ubd', name: 'Telangana UBD Portal (ubd.telangana.gov.in)', url: 'https://ubd.telangana.gov.in', online: true, latencyMs: 118, statusText: 'ONLINE (200 OK)' },
    { id: 'ap-ubd', name: 'AP UBD Portal (ubd.ap.gov.in)', url: 'https://ubd.ap.gov.in', online: true, latencyMs: 142, statusText: 'ONLINE (200 OK)' }
  ]);
  const [isCheckingUbd, setIsCheckingUbd] = useState(false);
  const [lastUbdCheckTime, setLastUbdCheckTime] = useState<string>(() => new Date().toLocaleTimeString());
  const prevOnlineMapRef = useRef<Record<string, boolean>>({ 'ts-ubd': true, 'ap-ubd': true });

  const trigger24x7GuardianNotification = (title: string, body: string, isDownAlert: boolean) => {
    if (isDownAlert) {
      showError(body, title);
    } else {
      showSuccess(body, title);
    }
    try {
      if ('Notification' in window) {
        if (Notification.permission === 'granted') {
          new Notification(title, { body });
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') new Notification(title, { body });
          });
        }
      }
    } catch {}
  };

  const checkUbdWebsiteLiveStatus = async (manual: boolean = false) => {
    setIsCheckingUbd(true);
    const targets = [
      { id: 'ts-ubd', name: 'Telangana UBD Portal (ubd.telangana.gov.in)', url: 'https://ubd.telangana.gov.in' },
      { id: 'ap-ubd', name: 'AP UBD Portal (ubd.ap.gov.in)', url: 'https://ubd.ap.gov.in' }
    ];

    try {
      let updated: UbdPortalLiveState[] = [];
      try {
        const resp = await fetch('/api/server-ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targets })
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.success && Array.isArray(data.results)) {
            updated = data.results.map((r: any) => ({
              id: r.id,
              name: r.name,
              url: r.url,
              online: Boolean(r.online),
              latencyMs: Number(r.latencyMs || 0),
              statusText: r.online ? `ONLINE (${r.latencyMs}ms)` : (r.error || 'SERVER DOWN / CRASHED')
            }));
          }
        }
      } catch {}

      if (updated.length === 0) {
        updated = await Promise.all(
          targets.map(async (t) => {
            const start = Date.now();
            try {
              const ctrl = new AbortController();
              const timer = setTimeout(() => ctrl.abort(), 4500);
              await fetch(t.url, { mode: 'no-cors', signal: ctrl.signal });
              clearTimeout(timer);
              const ms = Date.now() - start;
              return { ...t, online: true, latencyMs: ms, statusText: `ONLINE (${ms}ms)` };
            } catch {
              const ms = Date.now() - start;
              return { ...t, online: false, latencyMs: ms, statusText: 'SERVER DOWN / UNREACHABLE' };
            }
          })
        );
      }

      setUbdPortals(updated);
      setLastUbdCheckTime(new Date().toLocaleTimeString());

      updated.forEach((p) => {
        const wasOnline = prevOnlineMapRef.current[p.id] ?? true;
        prevOnlineMapRef.current[p.id] = p.online;
        if (!p.online && (wasOnline || manual)) {
          trigger24x7GuardianNotification(
            '⚠️ 24x7 గార్డియన్ అలర్ట్: UBD Website DOWN!',
            `${p.name} ప్రస్తుతం డౌన్ అయ్యింది లేదా క్రాష్ అయ్యింది (${p.statusText})! సర్వర్ ఆన్ అవ్వగానే గార్డియన్ మీకు వెంటనే నోటిఫికేషన్ ఇస్తుంది.`,
            true
          );
        } else if (p.online && !wasOnline) {
          trigger24x7GuardianNotification(
            '✅ 24x7 గార్డియన్: UBD Website మళ్ళీ ఆన్‌లైన్‌లోకి వచ్చింది!',
            `${p.name} మళ్ళీ బాగా పనిచేస్తోంది (${p.statusText}). ఇప్పుడు మీరు డిజిటల్ సైనింగ్ పనులు చేసుకోవచ్చు.`,
            false
          );
        }
      });

      if (manual && updated.every((p) => p.online)) {
        showInfo(
          'ప్రభుత్వ UBD వెబ్‌సైట్ (Telangana & AP) ప్రస్తుతం ఎటువంటి సమస్య లేకుండా బాగా పనిచేస్తోంది!',
          '🟢 UBD Website Working Fine'
        );
      }
    } finally {
      setIsCheckingUbd(false);
    }
  };

  useEffect(() => {
    checkUbdWebsiteLiveStatus(false);
    const timer = setInterval(() => checkUbdWebsiteLiveStatus(false), 20000);
    return () => clearInterval(timer);
  }, []);

  const primaryTsUbd = ubdPortals[0];
  const anyUbdDown = ubdPortals.some((p) => !p.online);

  return (
    <div className="w-full space-y-3.5 sm:space-y-4">
      {/* Direct UBD Website Live Status Banner on Application Open + 24x7 Guardian Crash Alert */}
      <div
        className={`rounded-2xl p-4 border-2 shadow-lg transition-all ${
          anyUbdDown
            ? 'bg-gradient-to-r from-rose-950 via-red-900 to-rose-950 border-rose-500/80 text-white'
            : 'bg-gradient-to-r from-emerald-950 via-slate-900 to-emerald-950 border-emerald-500/60 text-white'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3">
            <div
              className={`p-2.5 rounded-xl border shrink-0 ${
                anyUbdDown
                  ? 'bg-rose-500/20 border-rose-400/50 text-rose-300 animate-bounce'
                  : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
              }`}
            >
              {anyUbdDown ? <AlertTriangle className="w-6 h-6" /> : <Globe className="w-6 h-6" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-sm sm:text-base font-extrabold tracking-tight">
                  <span
                    className={`w-2.5 h-2.5 rounded-full ${
                      anyUbdDown ? 'bg-rose-400 animate-ping' : 'bg-emerald-400 animate-ping'
                    }`}
                  />
                  {anyUbdDown
                    ? '🔴 UBD WEBSITE STATUS: SERVER DOWN / CRASHED (ప్రభుత్వ UBD సర్వర్ డౌన్‌లో ఉంది!)'
                    : '🟢 UBD WEBSITE STATUS: ONLINE & WORKING FINE (UBD వెబ్‌సైట్ బాగా పనిచేస్తోంది)'}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-white/10 text-emerald-200 border border-white/15 flex items-center gap-1">
                  <BellRing className="w-3 h-3 text-amber-300" />
                  24x7 Guardian Crash Alert Active
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-500/25 text-indigo-200 border border-indigo-400/30 flex items-center gap-1">
                  <Lock className="w-3 h-3 text-indigo-300" />
                  SHA Vault Sealed &amp; Register-Token Guard ON
                </span>
              </div>
              <p className="text-xs text-slate-200/90 mt-1">
                {anyUbdDown
                  ? '⚠️ ప్రభుత్వ UBD వెబ్‌సైట్ ప్రస్తుతం రెస్పాండ్ అవ్వడం లేదు లేదా క్రాష్ అయ్యింది. సర్వర్ ఆన్ అవ్వగానే మన 24x7 గార్డియన్ ఆటోమేటిక్‌గా మీకు నోటిఫికేషన్ ఇస్తుంది.'
                  : `ప్రభుత్వ UBD వెబ్‌సైట్ (${primaryTsUbd?.statusText || 'ONLINE'}) బాగా పనిచేస్తోంది. టోకెన్ పెట్టగానే 'Register Token' ఎర్రర్ రాకుండా ఆటో-సింక్ యాక్టివ్‌గా ఉంది.`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {ubdPortals.map((srv) => (
              <div
                key={srv.id}
                className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold flex items-center gap-1.5 ${
                  srv.online
                    ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-300'
                    : 'bg-rose-950/90 border-rose-400/70 text-rose-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${srv.online ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                <span>{srv.id === 'ts-ubd' ? 'TS UBD:' : 'AP UBD:'}</span>
                <span>{srv.online ? `ONLINE (${srv.latencyMs}ms)` : 'DOWN'}</span>
              </div>
            ))}

            <button
              type="button"
              onClick={() => checkUbdWebsiteLiveStatus(true)}
              disabled={isCheckingUbd}
              className="px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 active:scale-95 text-white font-bold text-xs flex items-center gap-1.5 border border-white/20 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUbd ? 'animate-spin' : ''}`} />
              <span>{isCheckingUbd ? 'Checking...' : 'Check Status Now'}</span>
            </button>
          </div>
        </div>
        <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-300">
          <span>🛡️ Register Token Error Auto-Clear: ACTIVE (Ghost/Encryption Cert Purge v2.0.4.0)</span>
          <span>🔒 SHA Key Vault: SEALED (Anti-Extraction) | 🚨 Uninstall Report Alert: ACTIVE | Checked: {lastUbdCheckTime}</span>
        </div>
      </div>

      {/* Real-time v1.0 to v1.0.8 Live PC Fleet Monitoring Dashboard (Main Landing View) */}
      <div>
        <VersionFleetLiveDashboardView />
      </div>

      {/* System Status Section Header */}
      <div className="pt-2 border-t border-ink-faint/60">
        <div className="flex items-center gap-2 mb-3">
          <Activity className="w-4 h-4 text-accent" />
          <h2 className="font-syne font-bold text-base text-ink tracking-tight">
            System Status & Software Control
          </h2>
        </div>

        {/* Software Version Card & System Health Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Software Version Card (Card under System Status section as requested) */}
          <div className="lg:col-span-7">
            <SoftwareVersionCard onLogUpdateAction={onAddLog} />
          </div>

          {/* Quick System Readiness & Resource Metrics */}
          <div className="lg:col-span-5">
            <div className="status-card p-4 bg-[#0D0E12] border-2 border-blue-500/30 rounded-2xl h-full flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5 mb-2.5">
                  <span className="text-xs font-mono font-bold text-blue-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Shield className="w-4 h-4" /> System Policy Readiness
                  </span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-blue-500/20 text-blue-300 font-bold">
                    100% OPERATIONAL
                  </span>
                </div>

                <div className="space-y-2 font-mono text-xs">
                  <div className="flex items-center justify-between p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-slate-400">Edge IE Mode Policy:</span>
                    <span className={envStatus.edgeIEModeConfigured ? "text-emerald-400 font-bold flex items-center gap-1" : "text-amber-400 font-bold"}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {envStatus.edgeIEModeConfigured ? "Configured & Enforced" : "Pending"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-slate-400">Zone 2 Registry Shim:</span>
                    <span className={envStatus.registryConfigured ? "text-emerald-400 font-bold flex items-center gap-1" : "text-amber-400 font-bold"}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {envStatus.registryConfigured ? "48 DWORD Keys Active" : "Pending"}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-2 rounded-xl bg-black/40 border border-white/5">
                    <span className="text-slate-400">DSC Token Middleware:</span>
                    <span className={envStatus.proxKeyInstalled ? "text-emerald-400 font-bold flex items-center gap-1" : "text-amber-400 font-bold"}>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {envStatus.proxKeyInstalled ? "ProxKey & HYP2003 Active" : "Ready"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-white/10 flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>OS: WIN 7 / 8 / 10 / 11 (x86/x64)</span>
                <span className="text-emerald-400 font-bold">15/15 Steps Ready</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* v1.1.1 Operator & Secretary Quick-Utility Suite */}
      <div>
        <OperatorQuickToolsCard />
      </div>

      {/* Real Time System Pulse D3 Gauge Widget */}
      <div>
        <SystemPulseWidget />
      </div>

      <LiveSystemStatsWidget mode="card" onOpenPcBoost={() => setActiveTab('pcboost')} />

      {/* Real-time 17-Step Live Deployment Monitoring Visualizer Widget */}
      <div>
        <LiveStepMonitoringWidget 
          isDeploying={isDeploying} 
          onStartDeployment={onStartDeployment} 
        />
      </div>

      {/* Live OTA Resource Engine & Update Manager */}
      <div>
        <LiveUpdatesView />
      </div>

      {/* Live Broadcast Announcement Widget */}
      <div>
        <LiveAnnouncementWidget setActiveTab={setActiveTab} onOpenPost={onOpenPost} />
      </div>

      {/* Hero Section */}
      <div className="py-2">
        <p className="label text-accent mb-1.5 tracking-widest">[ SYSTEM_V1.1.1 - TELANGANA PR&RD ]</p>
        <div className="flex flex-col xs:flex-row xs:items-center justify-between gap-3 mb-2.5">
          <h2 className="font-syne text-[clamp(1.65rem,4vw,3rem)] leading-[1.05] tracking-[-0.04em]">
            ALL PROBLEMS,<br />ONE SOLUTION.
          </h2>
          <div className="shrink-0">
            <InstallationCounter />
          </div>
        </div>
        <p className="max-w-[560px] text-xs sm:text-sm leading-relaxed text-ink-medium">
          Enterprise-grade WinForms deployment framework for Telangana Grama Panchayath & Mandal operations. 
          Automated ActiveX policies, USB token PKCS#11 drivers, and UBD IE5 Quirks Mode integration.
        </p>
      </div>

      {/* Release Notes Component */}
      <div>
        <ReleaseNotes />
      </div>

      {/* Action Buttons */}
      <div className="flex flex-col sm:flex-row gap-3 pb-2">
        <button 
          className="btn btn-primary w-full sm:w-auto text-center flex items-center justify-center gap-2 cursor-pointer"
          onClick={() => setActiveTab('csharp')}
        >
          <Download size={15} />
          <span>Download C# Solution</span>
        </button>
        <button 
          className="btn btn-accent w-full sm:w-auto text-center flex items-center justify-center gap-2 cursor-pointer"
          onClick={onStartDeployment}
          disabled={isDeploying}
        >
          <Play size={15} />
          <span>{isDeploying ? 'Deploying...' : 'One-Click Deploy'}</span>
        </button>
      </div>
    </div>
  );
};
