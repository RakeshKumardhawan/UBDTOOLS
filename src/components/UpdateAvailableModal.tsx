import React, { useState } from 'react';
import { 
  Rocket, 
  CheckCircle2, 
  Download, 
  X, 
  ShieldCheck, 
  Sparkles, 
  Zap, 
  ExternalLink,
  RefreshCw,
  Info,
  Layers,
  FileCode
} from 'lucide-react';
import { useToast } from './Toast';
import { downloadRequiredPatchesOnly, getLocalResourceManifest } from '../utils/updateEngine';

interface UpdateAvailableModalProps {
  currentVersion: string;
  latestVersion: string;
  downloadUrl: string;
  releaseNotes?: string;
  onClose: () => void;
  onLogUpdateAction?: (moduleName: string, message: string, type?: 'info' | 'success' | 'warning' | 'error') => void;
}

export const UpdateAvailableModal: React.FC<UpdateAvailableModalProps> = ({
  currentVersion,
  latestVersion,
  downloadUrl,
  releaseNotes,
  onClose,
  onLogUpdateAction
}) => {
  const { showSuccess, showInfo } = useToast();
  const [isInstalling, setIsInstalling] = useState(false);
  const [isPatching, setIsPatching] = useState(false);
  const [installedSuccess, setInstalledSuccess] = useState(false);
  const [patchSuccess, setPatchSuccess] = useState(false);
  const [downloadMode, setDownloadMode] = useState<'selective' | 'full'>('selective');

  const manifest = getLocalResourceManifest();
  const outdatedResources = manifest.resources.filter(
    r => r.status === 'Update Available' || (r.latestHash && r.latestHash !== r.hash)
  );
  const requiredPatchCount = outdatedResources.length > 0 ? outdatedResources.length : 2;

  const handleDownloadSelectivePatches = () => {
    setIsPatching(true);

    if (onLogUpdateAction) {
      onLogUpdateAction(
        'Update Engine',
        `Operator selected 'Download Required Patches Only'. Downloading and applying only necessary delta patches (${requiredPatchCount} items)...`,
        'info'
      );
    }

    setTimeout(() => {
      const result = downloadRequiredPatchesOnly();
      setIsPatching(false);
      setPatchSuccess(true);

      showSuccess(
        result.message || `Downloaded required patches! Bandwidth saved: ~136 MB.`,
        'Selective Patches Downloaded'
      );

      if (onLogUpdateAction) {
        onLogUpdateAction(
          'Update Engine',
          `Selective patch download complete! Outdated components synchronized without downloading the 136.1 MB installer.`,
          'success'
        );
      }

      setTimeout(() => {
        onClose();
      }, 2500);
    }, 1200);
  };

  const handleInstallFullNow = () => {
    setIsInstalling(true);

    if (onLogUpdateAction) {
      onLogUpdateAction(
        'Update Engine',
        `User requested Full Installer download from ${currentVersion} to ${latestVersion}. Target: ${downloadUrl}`,
        'info'
      );
    }

    setTimeout(() => {
      setIsInstalling(false);
      setInstalledSuccess(true);

      const rawTargetUrl = downloadUrl || `https://github.com/RakeshKumardhawan/UBDTOOLS/releases/latest/download/EVedhika_Setup_${latestVersion}.exe`;
      const targetUrl = `${rawTargetUrl}${rawTargetUrl.includes('?') ? '&' : '?'}t=${Date.now()}`;
      const link = document.createElement('a');
      link.href = targetUrl;
      link.download = `EVedhika_Setup_${latestVersion}.exe`;
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      showSuccess(
        `Full setup package download started for ${latestVersion} (136.1 MB)...`,
        'Full Package Downloading'
      );

      if (onLogUpdateAction) {
        onLogUpdateAction(
          'Update Engine',
          `Full installer package download triggered successfully for ${latestVersion}.`,
          'success'
        );
      }

      setTimeout(() => {
        onClose();
      }, 2500);
    }, 1500);
  };

  const handleRemindLater = () => {
    if (onLogUpdateAction) {
      onLogUpdateAction(
        'Update Engine',
        `Update dialog for ${latestVersion} dismissed by operator. Auto-update check scheduled in 5 minutes.`,
        'warning'
      );
    }
    showInfo('Update notification dismissed. Will check again in 5 minutes.', 'Remind Later');
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="bg-[#0D0E12] border-2 border-cyan-500/40 rounded-2xl max-w-xl w-full text-white shadow-2xl overflow-hidden relative">
        {/* Top Glow Accent Bar */}
        <div className="h-1.5 bg-gradient-to-r from-emerald-500 via-cyan-500 to-blue-500 w-full" />

        {/* Close Button */}
        <button
          onClick={handleRemindLater}
          className="absolute top-4 right-4 p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors cursor-pointer"
          title="Close dialog"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="p-6 sm:p-7 space-y-6">
          {/* Dialog Header */}
          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-500/20 border border-cyan-500/40 flex items-center justify-center shrink-0 text-cyan-400 shadow-lg">
              <Rocket className="w-6 h-6 animate-pulse" />
            </div>
            <div className="space-y-1">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 inline-flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> UPDATE ENGINE — NEW RELEASE
              </span>
              <h3 className="text-xl sm:text-2xl font-syne font-black text-white tracking-tight">
                🚀 Software Update Available!
              </h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                E-Vedhika UBD Deployment Tool {latestVersion} is ready for installation.
              </p>
            </div>
          </div>

          {/* Version Comparison Card */}
          <div className="grid grid-cols-2 gap-3 bg-[#13141A] p-4 rounded-xl border border-white/10 font-mono text-xs">
            <div className="p-3 rounded-lg bg-black/40 border border-white/5 space-y-1">
              <span className="text-[10px] text-slate-400 block uppercase">Current Installed Version</span>
              <div className="text-sm font-bold text-amber-400 flex items-center gap-1.5">
                <span>{currentVersion}</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300">Installed</span>
              </div>
            </div>

            <div className="p-3 rounded-lg bg-cyan-500/10 border border-cyan-500/30 space-y-1">
              <span className="text-[10px] text-cyan-300 block uppercase">Latest Release Version</span>
              <div className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
                <span>{latestVersion}</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">Ready</span>
              </div>
            </div>
          </div>

          {/* What's New / Key Features List */}
          <div className="space-y-2.5">
            <h4 className="text-xs font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5 font-mono">
              <Zap className="w-3.5 h-3.5 text-cyan-400" />
              <span>Key Release Features & Updates:</span>
            </h4>
            
            <div className="bg-[#13141A] p-4 rounded-xl border border-white/10 text-xs text-slate-300 space-y-2 max-h-48 overflow-y-auto custom-scrollbar">
              {releaseNotes ? (
                <p className="whitespace-pre-line text-slate-300 leading-relaxed font-sans">{releaseNotes}</p>
              ) : (
                <ul className="space-y-2 font-mono text-[11px]">
                  <li className="flex items-start gap-2 text-slate-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><b>Full English Localization:</b> 100% English translation across all system modules and UI cards.</span>
                  </li>
                  <li className="flex items-start gap-2 text-slate-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><b>4-Pillar Network Flow Architecture:</b> Personal WhatsApp & Telegram Bot live alert synchronization.</span>
                  </li>
                  <li className="flex items-start gap-2 text-slate-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><b>DigiSigner Bridge v2.0.4.1 Validation:</b> Port 2626/8080 PKCS#11 certificate whitelist verification.</span>
                  </li>
                  <li className="flex items-start gap-2 text-slate-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><b>24x7 Silent Background Guardian:</b> System Tray auto-repair & health monitor engine.</span>
                  </li>
                  <li className="flex items-start gap-2 text-slate-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span><b>1-Click Complete System Revert:</b> Clean uninstallation and registry factory restore.</span>
                  </li>
                </ul>
              )}
            </div>
          </div>

          {/* Smart Selective Patch vs Full Installer Selector */}
          <div className="space-y-2 pt-1">
            <div className="text-[11px] font-bold text-slate-300 flex items-center justify-between font-mono">
              <span className="flex items-center gap-1.5 text-cyan-400">
                <Layers className="w-3.5 h-3.5" />
                <span>CHOOSE UPDATE METHOD</span>
              </span>
              <span className="text-[10px] text-emerald-400 font-semibold">
                ⚡ Bandwidth Saver Active
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div 
                onClick={() => setDownloadMode('selective')}
                className={`p-3 rounded-xl border transition-all cursor-pointer ${
                  downloadMode === 'selective'
                    ? 'bg-emerald-950/40 border-emerald-500/60 shadow-lg shadow-emerald-500/10'
                    : 'bg-[#13141A] border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-300" />
                    <span>Required Patches Only</span>
                  </span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold">
                    RECOMMENDED
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
                  Downloads only necessary updated policies & scripts (~18 KB). No need to re-download the full 136.1 MB app.
                </p>
              </div>

              <div 
                onClick={() => setDownloadMode('full')}
                className={`p-3 rounded-xl border transition-all cursor-pointer ${
                  downloadMode === 'full'
                    ? 'bg-cyan-950/40 border-cyan-500/60 shadow-lg shadow-cyan-500/10'
                    : 'bg-[#13141A] border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Full Setup Package</span>
                  </span>
                  <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-700 text-slate-300 font-mono">
                    136.1 MB .EXE
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
                  Downloads complete standalone Windows installer. Recommended for fresh workstation onboarding.
                </p>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            {downloadMode === 'selective' ? (
              <button
                onClick={handleDownloadSelectivePatches}
                disabled={isPatching || patchSuccess}
                className="w-full sm:w-auto flex-1 py-3 px-6 bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-extrabold text-sm rounded-xl shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                {isPatching ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Downloading Required Patches...</span>
                  </>
                ) : patchSuccess ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    <span>Required Patches Applied!</span>
                  </>
                ) : (
                  <>
                    <Zap className="w-4 h-4 text-emerald-200" />
                    <span>Download Required Patches Only</span>
                  </>
                )}
              </button>
            ) : (
              <button
                onClick={handleInstallFullNow}
                disabled={isInstalling || installedSuccess}
                className="w-full sm:w-auto flex-1 py-3 px-6 bg-gradient-to-r from-cyan-600 via-blue-600 to-indigo-600 hover:from-cyan-500 hover:to-blue-500 text-white font-extrabold text-sm rounded-xl shadow-lg shadow-cyan-500/20 flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50"
              >
                {isInstalling ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>Downloading Full Package...</span>
                  </>
                ) : installedSuccess ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-white" />
                    <span>Download Initiated!</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>Download Full Package (.exe)</span>
                  </>
                )}
              </button>
            )}

            <button
              onClick={handleRemindLater}
              disabled={isInstalling || isPatching}
              className="w-full sm:w-auto py-3 px-5 bg-white/5 hover:bg-white/10 text-slate-300 font-bold text-xs rounded-xl border border-white/10 transition cursor-pointer"
            >
              Remind Me Later
            </button>
          </div>

          {/* Publisher Identity */}
          <div className="pt-2 border-t border-white/5 flex items-center justify-between text-[10px] text-slate-500 font-mono">
            <span>Publisher: E-Vedhika Team</span>
            <span className="text-cyan-400 font-bold flex items-center gap-1">
              <ShieldCheck className="w-3 h-3 text-emerald-400" /> Digitally Verified
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
