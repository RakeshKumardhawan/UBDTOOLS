import React, { useState } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  Download,
  Terminal,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Info,
  Zap,
  Lock,
  ExternalLink
} from 'lucide-react';

export const AntivirusBypassCard: React.FC = () => {
  const [expandedAv, setExpandedAv] = useState<string | null>('error4551');

  const toggleAv = (id: string) => {
    setExpandedAv(expandedAv === id ? null : id);
  };

  return (
    <div className="bg-gradient-to-br from-slate-900 via-slate-950 to-amber-950/40 rounded-2xl p-5 sm:p-6 border border-amber-500/30 text-white shadow-2xl space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-amber-500/20 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-inner">
            <ShieldAlert className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-black text-white uppercase tracking-wider flex items-center gap-2">
              <span>Smart App Control, Error 4551 & Antivirus Auto-Unblocker</span>
            </h3>
            <p className="text-xs text-amber-200/80 font-medium mt-0.5">
              1-Click resolution for Windows 11 Smart App Control, Error 4551 (Temp Directory Block), QuickHeal, NPAV, or Windows Defender.
            </p>
          </div>
        </div>

        {/* 1-Click Auto Whitelist Action */}
        <div className="flex items-center gap-2 flex-wrap">
          <a
            href="/downloads/Unblock_EVedhika_Antivirus_Exclusion.bat"
            download="Unblock_EVedhika_Antivirus_Exclusion.bat"
            className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-all shadow-md shadow-amber-500/20 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>1-Click Fix Error 4551 & Smart App Control (.bat)</span>
          </a>
        </div>
      </div>

      {/* Info Callout */}
      <div className="p-3.5 bg-amber-500/10 border border-amber-500/30 rounded-xl flex items-start gap-2.5 text-xs text-amber-100">
        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <strong className="text-amber-300 block">Why Error 4551 & Smart App Control Occur on Windows 11</strong>
          <p className="leading-relaxed opacity-90">
            When <code>EVedhika_Setup_v1.1.1.exe</code> is downloaded via web browser, Windows 11 applies a <code>Zone.Identifier</code> (Mark-of-the-Web) attribute, and <strong>Smart App Control (Error 4551)</strong> blocks execution from the <code>%TEMP%</code> folder. Run the 1-line PowerShell command or download the <code>.bat</code> script below to unblock instantly.
          </p>
        </div>
      </div>

      {/* Accordions for popular Antivirus software */}
      <div className="space-y-2 text-xs font-mono">
        <p className="text-slate-300 font-bold uppercase text-[11px] tracking-wider mb-2">
          Step-by-Step Resolution by Antivirus & Error:
        </p>

        {/* 0. Error 4551 & Smart App Control */}
        <div className="bg-slate-900 border border-rose-500/50 rounded-xl overflow-hidden shadow-lg">
          <button
            onClick={() => toggleAv('error4551')}
            className="w-full p-3 flex items-center justify-between text-left bg-rose-950/50 hover:bg-rose-900/50 transition-colors font-bold text-rose-300 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-rose-400 animate-ping"></span>
              <span>0. Windows 11 "Smart App Control blocked an app" & "Error 4551: Unable to execute file in the temporary directory"</span>
            </div>
            {expandedAv === 'error4551' ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {expandedAv === 'error4551' && (
            <div className="p-4 space-y-2.5 text-slate-200 bg-slate-950/95 border-t border-rose-500/30 leading-relaxed font-sans text-xs">
              <p className="font-bold text-emerald-300">Method 1 (Fastest — 10 seconds): Open PowerShell (Run as Administrator), paste this single line, and press Enter:</p>
              <div className="p-3 bg-slate-900 border border-cyan-500/40 rounded-xl font-mono text-[11px] text-cyan-300 select-all overflow-x-auto">
                mkdir C:\ProgramData\EVedhika\SetupTemp -Force; $env:TEMP=&apos;C:\ProgramData\EVedhika\SetupTemp&apos;; $env:TMP=&apos;C:\ProgramData\EVedhika\SetupTemp&apos;; Unblock-File &quot;$env:USERPROFILE\Downloads\EVedhika_Setup_v1.1.1.exe&quot;; Start-Process &quot;$env:USERPROFILE\Downloads\EVedhika_Setup_v1.1.1.exe&quot;
              </div>
              <p className="font-bold text-amber-300 pt-1">Method 2 (Disable Smart App Control in Windows Security):</p>
              <p>1. Open <strong>Windows Security</strong> from the Windows Start menu.</p>
              <p>2. Navigate to <strong>App &amp; browser control ➔ Smart App Control settings</strong> and toggle to <strong>Off</strong>.</p>
              <p>3. Right-click <code>Downloads\EVedhika_Setup_v1.1.1.exe</code>, select <strong>Properties ➔ Check "Unblock" ➔ Apply ➔ OK</strong>, then launch installer.</p>
            </div>
          )}
        </div>

        {/* 1. Windows Defender & SmartScreen */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <button
            onClick={() => toggleAv('defender')}
            className="w-full p-3 flex items-center justify-between text-left bg-slate-950/60 hover:bg-slate-800/60 transition-colors font-bold text-cyan-300 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-cyan-400"></span>
              <span>1. Windows Defender & SmartScreen ("Windows protected your PC")</span>
            </div>
            {expandedAv === 'defender' ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {expandedAv === 'defender' && (
            <div className="p-3.5 space-y-2 text-slate-300 bg-slate-900/90 border-t border-slate-800 leading-relaxed font-sans text-xs">
              <p>1. Right-click the downloaded Zip or `.exe` file and select <strong>Properties</strong>.</p>
              <p>2. At the bottom, check the <strong>"Unblock"</strong> checkbox and click <strong>Apply ➔ OK</strong>.</p>
              <p>3. If the screen displays "Windows protected your PC", click <strong>"More info"</strong> and select <strong>"Run anyway"</strong>.</p>
            </div>
          )}
        </div>

        {/* 2. QuickHeal Total Security */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <button
            onClick={() => toggleAv('quickheal')}
            className="w-full p-3 flex items-center justify-between text-left bg-slate-950/60 hover:bg-slate-800/60 transition-colors font-bold text-amber-300 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-400"></span>
              <span>2. QuickHeal Total Security / Antivirus</span>
            </div>
            {expandedAv === 'quickheal' ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {expandedAv === 'quickheal' && (
            <div className="p-3.5 space-y-2 text-slate-300 bg-slate-900/90 border-t border-slate-800 leading-relaxed font-sans text-xs">
              <p>1. Open QuickHeal Dashboard and navigate to <strong>Files & Folders ➔ Exclude Files & Folders</strong>.</p>
              <p>2. Click <strong>Add</strong> and select folder <code>C:\EVedhikaUBD</code> and file <code>EVedhikaUBDDeploymentTool.exe</code>.</p>
              <p>3. Temporarily pause <strong>Virus Protection / Virus Shield</strong> for 10 minutes to finish initial installation.</p>
            </div>
          )}
        </div>

        {/* 3. NPAV (Net Protector) */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <button
            onClick={() => toggleAv('npav')}
            className="w-full p-3 flex items-center justify-between text-left bg-slate-950/60 hover:bg-slate-800/60 transition-colors font-bold text-emerald-300 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400"></span>
              <span>3. NPAV (Net Protector Antivirus)</span>
            </div>
            {expandedAv === 'npav' ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {expandedAv === 'npav' && (
            <div className="p-3.5 space-y-2 text-slate-300 bg-slate-900/90 border-t border-slate-800 leading-relaxed font-sans text-xs">
              <p>1. In NPAV Dashboard, navigate to <strong>Protection ➔ Folder Protection</strong>.</p>
              <p>2. Under <strong>Add Exclusion Folder</strong>, select <code>C:\EVedhikaUBD</code>.</p>
              <p>3. Temporarily disable <strong>Real-time Shield</strong> until installation completes.</p>
            </div>
          )}
        </div>

        {/* 4. Avast / Kaspersky / McAfee / Norton */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <button
            onClick={() => toggleAv('others')}
            className="w-full p-3 flex items-center justify-between text-left bg-slate-950/60 hover:bg-slate-800/60 transition-colors font-bold text-sky-300 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-sky-400"></span>
              <span>4. Avast / Kaspersky / McAfee / Norton Security</span>
            </div>
            {expandedAv === 'others' ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {expandedAv === 'others' && (
            <div className="p-3.5 space-y-2 text-slate-300 bg-slate-900/90 border-t border-slate-800 leading-relaxed font-sans text-xs">
              <p>1. Open your Antivirus <strong>Settings ➔ Exclusions / Allowed Apps</strong>.</p>
              <p>2. Add the E-Vedhika installation directory <code>C:\EVedhikaUBD</code> as a trusted exclusion path.</p>
            </div>
          )}
        </div>

        {/* 5. Google Chrome & Edge Excel (.xls) Download Block */}
        <div className="bg-slate-900 border border-emerald-500/40 rounded-xl overflow-hidden shadow-lg">
          <button
            onClick={() => toggleAv('chrome_excel')}
            className="w-full p-3 flex items-center justify-between text-left bg-emerald-950/40 hover:bg-emerald-900/40 transition-colors font-bold text-emerald-300 cursor-pointer"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span>5. Google Chrome / Edge Excel Download Block ("Your organization blocked this file because it didn't meet a security policy")</span>
            </div>
            {expandedAv === 'chrome_excel' ? <ChevronUp className="w-4 h-4 text-emerald-400" /> : <ChevronDown className="w-4 h-4 text-emerald-400" />}
          </button>

          {expandedAv === 'chrome_excel' && (
            <div className="p-4 space-y-2.5 text-slate-200 bg-slate-950/90 border-t border-emerald-500/30 leading-relaxed font-sans text-xs">
              <div className="p-2.5 bg-rose-500/10 border border-rose-500/30 rounded-lg text-rose-200 font-mono text-[11px]">
                <strong>Error:</strong> "Your organization blocked this file because it didn't meet a security policy" (DailyDataEntryStatusReport.xls)
              </div>
              <p className="text-emerald-300 font-bold">Permanent Resolution Options:</p>
              <p>1. <strong>E-Vedhika 1-Click Fix</strong>: Run the <code>1-Click Auto Whitelister (.bat)</code> above or click <strong>"DEPLOY ALL"</strong> in E-Vedhika. It automatically configures Chrome/Edge <code>DownloadRestrictions</code> and <code>ExemptDomainFileTypePairsFromFileTypeDownloadWarnings</code> registry policies.</p>
              <p>2. <strong>Chrome Browser Settings</strong>: In Chrome, go to <code>chrome://settings/security</code> and select <strong>"Standard Protection"</strong>.</p>
              <p>3. <strong>Trusted Whitelist</strong>: Add Telangana and AP official UBD portal domains to your browser trusted site exceptions list.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
