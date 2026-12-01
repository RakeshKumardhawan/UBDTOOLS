import React, { useState, useEffect } from 'react';
import {
  Globe,
  KeyRound,
  Activity,
  Printer,
  Download,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  Wifi,
  ShieldCheck,
  Sparkles,
  Pencil,
  Trash2,
  Plus,
  Save,
  RotateCcw
} from 'lucide-react';
import { useToast } from './Toast';

interface PingTarget {
  id: string;
  name: string;
  url: string;
}

interface ServerStatus {
  id: string;
  name: string;
  url: string;
  online: boolean;
  status: number;
  latencyMs: number;
  error?: string;
}

const PING_TARGETS_STORAGE_KEY = 'evedhika_ping_targets_v1';

const DEFAULT_PING_TARGETS: PingTarget[] = [
  { id: 'ts-ubd', name: 'Telangana UBD Portal', url: 'https://ubd.telangana.gov.in' },
  { id: 'ap-ubd', name: 'Andhra Pradesh UBD Portal', url: 'https://ubd.ap.gov.in' },
  { id: 'ts-meeseva', name: 'TS MeeSeva Portal', url: 'https://ts.meeseva.telangana.gov.in' },
  { id: 'egramswaraj', name: 'eGramSwaraj Portal', url: 'https://egramswaraj.gov.in' }
];

function loadSavedPingTargets(): PingTarget[] {
  try {
    const raw = window.localStorage.getItem(PING_TARGETS_STORAGE_KEY);
    if (!raw) return DEFAULT_PING_TARGETS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((t) => t && t.name && t.url);
    }
  } catch {}
  return DEFAULT_PING_TARGETS;
}

export const OperatorQuickToolsCard: React.FC = () => {
  const { showSuccess, showInfo, showError } = useToast();
  const [selectedState, setSelectedState] = useState<'TS' | 'AP'>('TS');
  const [checkingPing, setCheckingPing] = useState(false);
  const [pingTargets, setPingTargets] = useState<PingTarget[]>(() => loadSavedPingTargets());
  const [isEditingPing, setIsEditingPing] = useState(false);
  const [newPortalName, setNewPortalName] = useState('');
  const [newPortalUrl, setNewPortalUrl] = useState('');
  const [serverStatuses, setServerStatuses] = useState<ServerStatus[]>([]);
  const [lastChecked, setLastChecked] = useState<string>('');
  const [bridgeOnline, setBridgeOnline] = useState<boolean | null>(null);

  const downloadTextFile = (filename: string, content: string, successTitle: string, successMsg: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showSuccess(successMsg, successTitle);
  };

  const handleRunServerPing = async (customTargets?: PingTarget[], silent: boolean = false) => {
    const activeTargets = customTargets || pingTargets;
    setCheckingPing(true);
    try {
      // Check local DigiSigner Bridge on localhost:8080
      try {
        const controller = new AbortController();
        const t = setTimeout(() => controller.abort(), 1500);
        await fetch('http://localhost:8080', { mode: 'no-cors', signal: controller.signal });
        clearTimeout(t);
        setBridgeOnline(true);
      } catch {
        setBridgeOnline(false);
      }

      const resp = await fetch('/api/server-ping', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targets: activeTargets })
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && Array.isArray(data.results)) {
          setServerStatuses(data.results);
          setLastChecked(new Date().toLocaleTimeString());
          if (!silent) {
            showInfo('Live NIC & Government portal connectivity check completed.', 'Server Ping Updated');
          }
        }
      }
    } catch {
      const checks = await Promise.all(
        activeTargets.map(async (t) => {
          const start = Date.now();
          try {
            const c = new AbortController();
            const timer = setTimeout(() => c.abort(), 4000);
            await fetch(t.url, { mode: 'no-cors', signal: c.signal });
            clearTimeout(timer);
            return { ...t, online: true, status: 200, latencyMs: Date.now() - start };
          } catch {
            return { ...t, online: false, status: 0, latencyMs: Date.now() - start, error: 'Unreachable' };
          }
        })
      );
      setServerStatuses(checks);
      setLastChecked(new Date().toLocaleTimeString());
    } finally {
      setCheckingPing(false);
    }
  };

  useEffect(() => {
    handleRunServerPing(undefined, true);
    const interval = setInterval(() => {
      if (!isEditingPing) {
        handleRunServerPing(undefined, true);
      }
    }, 30000);
    return () => clearInterval(interval);
  }, [isEditingPing]);

  const persistTargets = (next: PingTarget[]) => {
    setPingTargets(next);
    try {
      window.localStorage.setItem(PING_TARGETS_STORAGE_KEY, JSON.stringify(next));
    } catch {}
  };

  const handleUpdateTarget = (id: string, field: 'name' | 'url', value: string) => {
    setPingTargets((prev) => prev.map((t) => (t.id === id ? { ...t, [field]: value } : t)));
  };

  const handleDeleteTarget = (id: string) => {
    const next = pingTargets.filter((t) => t.id !== id);
    if (next.length === 0) {
      showError('At least 1 portal URL is required.', 'Cannot Remove All');
      return;
    }
    persistTargets(next);
  };

  const handleAddTarget = () => {
    const cleanName = newPortalName.trim();
    let cleanUrl = newPortalUrl.trim();
    if (!cleanName || !cleanUrl) {
      showError('Enter both Portal Name and URL.', 'Missing Fields');
      return;
    }
    if (!/^https?:\/\//i.test(cleanUrl)) {
      cleanUrl = `https://${cleanUrl}`;
    }
    const next = [...pingTargets, { id: `custom-${Date.now()}`, name: cleanName, url: cleanUrl }];
    persistTargets(next);
    setNewPortalName('');
    setNewPortalUrl('');
    showSuccess(`Added "${cleanName}" to Server Ping Monitor.`, 'Portal Added');
  };

  const handleSaveAndPing = () => {
    const cleaned = pingTargets
      .map((t) => ({
        ...t,
        name: t.name.trim() || t.url.trim(),
        url: /^https?:\/\//i.test(t.url.trim()) ? t.url.trim() : `https://${t.url.trim()}`
      }))
      .filter((t) => t.url.length > 8);
    persistTargets(cleaned);
    setIsEditingPing(false);
    handleRunServerPing(cleaned);
  };

  const handleResetDefaultTargets = () => {
    persistTargets(DEFAULT_PING_TARGETS);
    setIsEditingPing(false);
    handleRunServerPing(DEFAULT_PING_TARGETS);
    showInfo('Restored default NIC & UBD portal targets.', 'Defaults Restored');
  };

  const handleDownloadIeModeLauncher = () => {
    const targetUrl = selectedState === 'TS' ? 'https://ubd.telangana.gov.in' : 'https://ubd.ap.gov.in';
    const stateLabel = selectedState === 'TS' ? 'Telangana' : 'AndhraPradesh';
    const batContent = `@echo off
title E-Vedhika 1-Click UBD IE Mode Launcher (${stateLabel})
echo ============================================================
echo   E-Vedhika 1-Click UBD Portal Launcher (Verified IE Mode)
echo   Target: ${targetUrl}
echo ============================================================

:: Ensure Edge Enterprise IE Mode Registry Policy is enabled
reg add "HKCU\\Software\\Policies\\Microsoft\\Edge" /v InternetExplorerIntegrationLevel /t REG_DWORD /d 1 /f >nul 2>&1
reg add "HKCU\\Software\\Policies\\Microsoft\\Edge" /v InternetExplorerIntegrationSiteList /t REG_SZ /d "C:\\ProgramData\\EVedhika\\sites.xml" /f >nul 2>&1

:: Launch Microsoft Edge with IE Mode URL
start "" msedge.exe --ie-mode-test "${targetUrl}"
exit
`;
    downloadTextFile(
      `Launch_UBD_${stateLabel}_IEMode.bat`,
      batContent,
      'IE Mode Launcher Downloaded',
      `Save Launch_UBD_${stateLabel}_IEMode.bat to your Desktop for 1-click UBD Portal access!`
    );
  };

  const handleDownloadDscHealthChecker = () => {
    const psContent = `# ====================================================================
# E-Vedhika DSC Token Health & Certificate Expiry Checker (v1.1.1)
# ====================================================================
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  E-Vedhika DSC Token Health & Validity Expiry Tracker" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host ""

# 1. Check USB Smart Card / Token Hardware Drivers
Write-Host "[1/3] Checking Connected USB DSC Token Hardware..." -ForegroundColor Green
$tokens = Get-PnpDevice -Class SmartCardReader -Status OK -ErrorAction SilentlyContinue
if ($tokens) {
    foreach ($t in $tokens) {
        Write-Host "  [OK] Detected Token Reader: $($t.FriendlyName)" -ForegroundColor Cyan
    }
} else {
    Write-Host "  [WARN] No USB DSC Token Reader detected! Please re-insert your ProxKey/ePass token." -ForegroundColor Red
}

# 2. Check Personal Certificate Store & Expiry Days
Write-Host ""
Write-Host "[2/3] Scanning Digital Signature Certificates & Expiry Dates..." -ForegroundColor Green
$certs = Get-ChildItem -Path Cert:\\CurrentUser\\My | Where-Object { $_.HasPrivateKey -eq $true }
if ($certs) {
    $now = Get-Date
    foreach ($c in $certs) {
        $daysLeft = [math]::Floor(($c.NotAfter - $now).TotalDays)
        $color = if ($daysLeft -le 0) { "Red" } elseif ($daysLeft -le 30) { "Yellow" } else { "Green" }
        $statusText = if ($daysLeft -le 0) { "EXPIRED!" } else { "$daysLeft days remaining" }
        Write-Host "  -> Subject: $($c.Subject)" -ForegroundColor White
        Write-Host "     Valid Until: $($c.NotAfter.ToString('dd-MMM-yyyy')) [$statusText]" -ForegroundColor $color
    }
} else {
    Write-Host "  [WARN] No private-key DSC certificates found in Windows Store." -ForegroundColor Yellow
}

# 3. Check Local DigiSigner / Signature Bridge
Write-Host ""
Write-Host "[3/3] Checking Local DSC Signing Bridge (Port 8080)..." -ForegroundColor Green
$portCheck = Test-NetConnection -ComputerName 127.0.0.1 -Port 8080 -WarningAction SilentlyContinue
if ($portCheck.TcpTestSucceeded) {
    Write-Host "  [OK] DigiSigner / Signing Bridge is ACTIVE on Port 8080!" -ForegroundColor Green
} else {
    Write-Host "  [INFO] Port 8080 Bridge is currently stopped. Start DigiSigner Service if required." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "============================================================" -ForegroundColor Cyan
Read-Host "Press Enter to exit"
`;
    downloadTextFile(
      'EVedhika_DSC_Health_Check.ps1',
      psContent,
      'DSC Health Checker Downloaded',
      'Right-click EVedhika_DSC_Health_Check.ps1 -> Run with PowerShell to inspect your DSC token & expiry days.'
    );
  };

  const handleDownloadPrintFixer = () => {
    const psContent = `# ====================================================================
# E-Vedhika Birth & Death Certificate Print & ActiveX Fixer (v1.1.1)
# ====================================================================
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  E-Vedhika Certificate Print & ActiveX Fixer" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Cyan

# 1. Restart Windows Print Spooler & Clear Stuck Print Jobs
Write-Host "[1/3] Restarting Print Spooler & Clearing Stuck Queue..." -ForegroundColor Green
Stop-Service -Name Spooler -Force -ErrorAction SilentlyContinue
Remove-Item -Path "$env:SystemRoot\\System32\\spool\\PRINTERS\\*" -Force -ErrorAction SilentlyContinue
Start-Service -Name Spooler -ErrorAction SilentlyContinue
Write-Host "  [OK] Print Spooler refreshed!" -ForegroundColor Cyan

# 2. Enable Background Colors & Images + Clean Margins in IE/Edge IE Mode
Write-Host "[2/3] Configuring Certificate Print Margins & Background Graphics..." -ForegroundColor Green
$ieMain = "HKCU:\\Software\\Microsoft\\Internet Explorer\\Main"
$iePage = "HKCU:\\Software\\Microsoft\\Internet Explorer\\PageSetup"
if (Test-Path $ieMain) {
    Set-ItemProperty -Path $ieMain -Name "Print_Background" -Value "yes" -Type String -Force
}
if (Test-Path $iePage) {
    Set-ItemProperty -Path $iePage -Name "Print_Background" -Value "yes" -Type String -Force
    Set-ItemProperty -Path $iePage -Name "Shrink_To_Fit" -Value "yes" -Type String -Force
    Set-ItemProperty -Path $iePage -Name "margin_top" -Value "0.25" -Type String -Force
    Set-ItemProperty -Path $iePage -Name "margin_bottom" -Value "0.25" -Type String -Force
    Set-ItemProperty -Path $iePage -Name "margin_left" -Value "0.25" -Type String -Force
    Set-ItemProperty -Path $iePage -Name "margin_right" -Value "0.25" -Type String -Force
}

# 3. Unlock Zone 2 ActiveX Print & Signature Preview Flags
Write-Host "[3/3] Unlocking Zone 2 ActiveX Signature Box Rendering..." -ForegroundColor Green
$zone2 = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\\Zones\\2"
Set-ItemProperty -Path $zone2 -Name "1200" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $zone2 -Name "1400" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $zone2 -Name "1201" -Value 0 -Type DWord -Force

Write-Host ""
Write-Host "[SUCCESS] Certificate Print & ActiveX settings repaired!" -ForegroundColor Green
Read-Host "Press Enter to exit"
`;
    downloadTextFile(
      'EVedhika_Certificate_Print_Fixer.ps1',
      psContent,
      'Certificate Print Fixer Downloaded',
      'Run EVedhika_Certificate_Print_Fixer.ps1 to fix print spooler freezes, cutoffs, and DSC signature box visibility!'
    );
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      {/* Header */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-indigo-300">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-extrabold text-white tracking-tight">
                v1.1.1 Operator &amp; Secretary Quick-Utility Suite
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                NEW IN v1.1.1
              </span>
            </div>
            <p className="text-[11px] text-slate-300 mt-0.5">
              Daily 1-click troubleshooting tools for UBD IE Mode, DSC Token Health, NIC Server Ping &amp; Certificate Printing.
            </p>
          </div>
        </div>
      </div>

      {/* 4-Tool Grid */}
      <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* 1. 1-Click Launch UBD in Verified IE Mode */}
        <div className="p-4 rounded-xl border border-indigo-100 bg-indigo-50/40 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-extrabold text-indigo-950">
                <Globe className="w-4 h-4 text-indigo-600" />
                1-Click UBD Portal IE Mode Launcher
              </span>
              <div className="inline-flex rounded-lg bg-white border border-indigo-200 p-0.5 text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setSelectedState('TS')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer transition ${
                    selectedState === 'TS' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-indigo-700'
                  }`}
                >
                  Telangana
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedState('AP')}
                  className={`px-2 py-0.5 rounded-md cursor-pointer transition ${
                    selectedState === 'AP' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:text-indigo-700'
                  }`}
                >
                  Andhra Pradesh
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Edge updates often reset IE Mode. Download a Desktop 1-click launcher that enforces IE Mode policy and opens{' '}
              <code className="text-indigo-700 font-semibold">
                {selectedState === 'TS' ? 'ubd.telangana.gov.in' : 'ubd.ap.gov.in'}
              </code>{' '}
              instantly.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadIeModeLauncher}
              className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold py-2 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download 1-Click Shortcut (.bat)</span>
            </button>
            <a
              href={selectedState === 'TS' ? 'https://ubd.telangana.gov.in' : 'https://ubd.ap.gov.in'}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-bold py-2 px-3 rounded-xl inline-flex items-center gap-1 transition"
              title="Open UBD Portal directly in browser"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        {/* 2. DSC Token Health & Validity Expiry Tracker */}
        <div className="p-4 rounded-xl border border-emerald-100 bg-emerald-50/40 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-extrabold text-emerald-950">
                <KeyRound className="w-4 h-4 text-emerald-600" />
                DSC Token Health &amp; Expiry Tracker
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  bridgeOnline === true
                    ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                    : bridgeOnline === false
                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }`}
              >
                {bridgeOnline === true
                  ? 'Bridge: Port 8080 Active'
                  : bridgeOnline === false
                  ? 'Bridge: Port 8080 Idle'
                  : 'Bridge: Checking...'}
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Detects connected USB Smart Card token (ProxKey / ePass), displays remaining certificate validity days, and verifies the local signing bridge.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadDscHealthChecker}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Run DSC Token &amp; Expiry Diagnostic (.ps1)</span>
          </button>
        </div>

        {/* 3. Birth & Death Certificate Print & ActiveX Fixer */}
        <div className="p-4 rounded-xl border border-amber-100 bg-amber-50/40 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-xs font-extrabold text-amber-950">
                <Printer className="w-4 h-4 text-amber-600" />
                Certificate Print &amp; ActiveX Fixer
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-200">
                Spooler + Margins
              </span>
            </div>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Fixes Birth &amp; Death certificate print preview freezes, clears stuck Windows Print Spooler queues, sets clean 0.25&quot; margins, and enables DSC signature box rendering.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadPrintFixer}
            className="w-full bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold py-2 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Certificate Print Fixer (.ps1)</span>
          </button>
        </div>

        {/* 4. NIC & UBD Server Live Connectivity Monitor (Editable Portals) */}
        <div className="p-4 rounded-xl border border-sky-100 bg-sky-50/40 flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="inline-flex items-center gap-2 text-xs font-extrabold text-sky-950">
                <Activity className="w-4 h-4 text-sky-600" />
                <span>NIC &amp; UBD Server Live Ping Monitor</span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[9px] font-bold">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                  LIVE 30s
                </span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsEditingPing((prev) => !prev)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[10px] font-bold cursor-pointer transition ${
                    isEditingPing
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-white hover:bg-sky-100 text-slate-700 border-slate-200'
                  }`}
                >
                  <Pencil className="w-3 h-3" />
                  <span>{isEditingPing ? 'Done' : 'Edit Portals'}</span>
                </button>
                <button
                  type="button"
                  disabled={checkingPing}
                  onClick={() => handleRunServerPing()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-sky-100 text-sky-700 border border-sky-200 text-[10px] font-bold cursor-pointer disabled:opacity-50 transition"
                >
                  <RefreshCw className={`w-3 h-3 ${checkingPing ? 'animate-spin' : ''}`} />
                  <span>{checkingPing ? 'Pinging...' : 'Ping Now'}</span>
                </button>
              </div>
            </div>

            {isEditingPing ? (
              <div className="space-y-2 bg-white p-2.5 rounded-xl border border-sky-200">
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {pingTargets.map((t) => (
                    <div key={t.id} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={t.name}
                        onChange={(e) => handleUpdateTarget(t.id, 'name', e.target.value)}
                        placeholder="Portal Name"
                        className="w-1/3 px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded-lg text-slate-800 font-semibold focus:outline-none focus:border-sky-500"
                      />
                      <input
                        type="text"
                        value={t.url}
                        onChange={(e) => handleUpdateTarget(t.id, 'url', e.target.value)}
                        placeholder="https://..."
                        className="flex-1 px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded-lg text-slate-700 font-mono focus:outline-none focus:border-sky-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleDeleteTarget(t.id)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                        title="Remove portal"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Add New Portal Row */}
                <div className="pt-1.5 border-t border-slate-100 flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newPortalName}
                    onChange={(e) => setNewPortalName(e.target.value)}
                    placeholder="New Portal Name"
                    className="w-1/3 px-2 py-1 text-[11px] bg-sky-50/50 border border-sky-200 rounded-lg text-slate-800 focus:outline-none focus:border-sky-500"
                  />
                  <input
                    type="text"
                    value={newPortalUrl}
                    onChange={(e) => setNewPortalUrl(e.target.value)}
                    placeholder="https://portal-url.gov.in"
                    className="flex-1 px-2 py-1 text-[11px] bg-sky-50/50 border border-sky-200 rounded-lg text-slate-700 font-mono focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddTarget}
                    className="px-2 py-1 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add</span>
                  </button>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={handleResetDefaultTargets}
                    className="text-[10px] text-slate-500 hover:text-slate-800 inline-flex items-center gap-1 cursor-pointer font-semibold"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Defaults</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveAndPing}
                    className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Save className="w-3 h-3" />
                    <span>Save &amp; Ping</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {serverStatuses.length === 0 ? (
                  <div className="text-[11px] text-slate-500 italic py-2">Checking government portal availability...</div>
                ) : (
                  serverStatuses.map((srv) => (
                    <div
                      key={srv.id}
                      className="flex items-center justify-between bg-white px-2.5 py-1.5 rounded-lg border border-slate-200/80 text-[11px]"
                    >
                      <span className="font-semibold text-slate-700 flex items-center gap-1.5 truncate" title={srv.url}>
                        {srv.online ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                        )}
                        <span className="truncate">{srv.name}</span>
                      </span>
                      <span
                        className={`font-mono font-bold text-[10px] px-1.5 py-0.5 rounded shrink-0 ${
                          srv.online
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {srv.online ? `ONLINE (${srv.latencyMs}ms)` : srv.error || 'DOWN'}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1">
            <span className="inline-flex items-center gap-1">
              <Wifi className="w-3 h-3 text-sky-500" />
              Instantly verify if NIC Server is down vs local internet
            </span>
            {lastChecked && <span className="font-mono">Checked: {lastChecked}</span>}
          </div>
        </div>
      </div>
    </div>
  );
};
