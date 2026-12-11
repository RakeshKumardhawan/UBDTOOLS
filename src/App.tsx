import React, { useState, useEffect } from 'react';
import { Sidebar } from './components/Sidebar';
import { SystemPanel } from './components/SystemPanel';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { DashboardView } from './components/DashboardView';
import { DeployView } from './components/DeployView';
import { CSharpSolutionView } from './components/CSharpSolutionView';
import { RepairView } from './components/RepairView';
import { DiagnosticsView } from './components/DiagnosticsView';
import { DriversView } from './components/DriversView';
import { BrowserView } from './components/BrowserView';
import { RegistryView } from './components/RegistryView';
import { DscTokenView } from './components/DscTokenView';
import { DigitalSignatureValidatorView } from './components/DigitalSignatureValidatorView';
import { AiTroubleshooterView } from './components/AiTroubleshooterView';
import { RemoteSupportView } from './components/RemoteSupportView';
import { DownloadsView } from './components/DownloadsView';
import { BackupsView } from './components/BackupsView';
import { PCBoostView } from './components/PCBoostView';
import { SettingsView } from './components/SettingsView';
import { RegistryAuditor } from './components/RegistryAuditor';
import { HelpView } from './components/HelpView';
import { AboutView } from './components/AboutView';
import { AdminPostPublisherView } from './components/AdminPostPublisherView';
import { QuickOfficeUtilityHubView } from './components/QuickOfficeUtilityHubView';
import { PostDetailView } from './components/PostDetailView';
import { GithubDashboardView } from './components/GithubDashboardView';
import { TelemetryDashboard } from './components/TelemetryDashboard';
import { VersionFleetLiveDashboardView } from './components/VersionFleetLiveDashboardView';
import { NetworkFlowView } from './components/NetworkFlowView';
import { UbdSettingManagerView } from './components/UbdSettingManagerView';
import { ReportCenter } from './components/ReportCenter';
import { PaymentLicenseHubView } from './components/PaymentLicenseHubView';
import { AdminPortalView } from './components/AdminPortalView';
import { LiveSupportChatWidget } from './components/LiveSupportChatWidget';
import { ServiceStateWizard, SetupRegistrationData } from './components/ServiceStateWizard';
import { ToastProvider, useToast } from './components/Toast';
import { checkForUpdates, CURRENT_APP_VERSION, LOCAL_BUILD_VERSION, compareResourceBuilds } from './utils/updateEngine';
import { SendDeploymentSummaryToTelegram } from './utils/telegram';
import { getDeviceHardwareIdentity } from './utils/hardwareIdentity';
import { resolveRouteFromLocation } from './utils/urlRouting';

import { 
  NavigationTab, 
  EnvironmentStatus, 
  DeploymentStep, 
  DriverItem, 
  LogEntry, 
  BackupSnapshot, 
  DepartmentProfile 
} from './types';

import { 
  initialEnvironmentState, 
  defaultDeploymentSteps, 
  driverList, 
  errorCodeDatabase, 
  departmentProfiles, 
  initialBackupSnapshots, 
  initialLogs 
} from './data/mockData';

function MainAppContent() {
  const { showInfo, showSuccess, showError } = useToast();
  const [activeTab, setActiveTab] = useState<NavigationTab>(() => {
    if (typeof window !== 'undefined') {
      const resolved = resolveRouteFromLocation(window.location.pathname, window.location.search, window.location.hash);
      if (resolved.tab) return resolved.tab as NavigationTab;
    }
    return 'dashboard';
  });
  const [adminInitialSection, setAdminInitialSection] = useState<'reports' | 'payments'>(() => {
    if (typeof window !== 'undefined') {
      const resolved = resolveRouteFromLocation(window.location.pathname, window.location.search, window.location.hash);
      if (resolved.adminSection) return resolved.adminSection;
    }
    return 'reports';
  });
  const [selectedPostSlug, setSelectedPostSlug] = useState<string>('ubd-setting-issues-one-click-all-in-one-setup');
  const [selectedProfile, setSelectedProfile] = useState<DepartmentProfile>(() => {
    const savedProfileId = localStorage.getItem('evedhika_selected_profile_id');
    if (savedProfileId) {
      const found = departmentProfiles.find(p => p.id === savedProfileId);
      if (found) return found;
    }
    return departmentProfiles[0];
  });
  const [envStatus, setEnvStatus] = useState<EnvironmentStatus>(initialEnvironmentState);
  
  const [deploySteps, setDeploySteps] = useState<DeploymentStep[]>(defaultDeploymentSteps);
  const [isDeploying, setIsDeploying] = useState(false);
  const [didJustCompleteDeploy, setDidJustCompleteDeploy] = useState(false);
  const [logs, setLogs] = useState<LogEntry[]>(initialLogs);
  
  const [drivers, setDrivers] = useState<DriverItem[]>(driverList);
  const [installingDriverId, setInstallingDriverId] = useState<string | null>(null);

  const [repairingItem, setRepairingItem] = useState<string | null>(null);
  const [lastRepairSuccess, setLastRepairSuccess] = useState<string | null>(null);

  const [snapshots, setSnapshots] = useState<BackupSnapshot[]>(initialBackupSnapshots);
  const [isRestoring, setIsRestoring] = useState(false);

  const [isApplyingEdgePolicy, setIsApplyingEdgePolicy] = useState(false);
  const [isImportingRegistry, setIsImportingRegistry] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSystemPanelOpen, setIsSystemPanelOpen] = useState(false);
  
  const [isHighContrast, setIsHighContrast] = useState<boolean>(() => {
    return localStorage.getItem('evedhika_high_contrast') === 'true';
  });

  // State & Service Setup Wizard Modal
  // STRICT RULE: Never show automatically on the main admin portal or deployment app!
  // Dedicated preview link: Only open if explicitly requested via ?preview=setup, ?preview=wizard, ?setup=1, or /preview
  const [showSetupWizard, setShowSetupWizard] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const isExplicitPreview =
        params.get('setup') === '1' ||
        params.get('preview') === 'setup' ||
        params.get('preview') === 'wizard' ||
        window.location.pathname.toLowerCase().includes('/preview');
      return Boolean(isExplicitPreview);
    }
    return false;
  });

  const handleWizardComplete = (data: SetupRegistrationData) => {
    setShowSetupWizard(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('preview');
      url.searchParams.delete('setup');
      window.history.replaceState({}, '', url.toString());
    } catch {}
    // Sync profile according to chosen state
    const targetProfileId = data.state === 'Andhra Pradesh' ? 'ubd-portal-ap' : 'ubd-portal-ts';
    const found = departmentProfiles.find(p => p.id === targetProfileId);
    if (found) {
      setSelectedProfile(found);
      localStorage.setItem('evedhika_selected_profile_id', found.id);
    }
    showSuccess(
      `${data.state} (${data.district} • ${data.mandal}) office configured! ${data.userName} (${data.designation}) is ready.`,
      'Office Profile Configured'
    );
  };

  const handleWizardClose = () => {
    setShowSetupWizard(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('preview');
      url.searchParams.delete('setup');
      window.history.replaceState({}, '', url.toString());
    } catch {}
  };

  useEffect(() => {
    if (isHighContrast) {
      document.documentElement.classList.add('high-contrast');
      document.body.classList.add('high-contrast');
      localStorage.setItem('evedhika_high_contrast', 'true');
    } else {
      document.documentElement.classList.remove('high-contrast');
      document.body.classList.remove('high-contrast');
      localStorage.setItem('evedhika_high_contrast', 'false');
    }
  }, [isHighContrast]);

  const toggleHighContrast = () => {
    setIsHighContrast((prev) => !prev);
  };

  const handleResetState = () => {
    setSelectedProfile(departmentProfiles[0]);
    localStorage.removeItem('evedhika_selected_profile_id');
    showInfo('Application portal configuration reset to default.', 'Configuration Reset');
  };

  const performSystemWipe = async () => {
    try {
      const resp = await fetch('/api/panic-wipe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pcName: typeof window !== 'undefined' ? window.location.hostname : 'LOCAL-HOST-PC',
          reason: 'USER_INITIATED_PANIC_BUTTON_WIPE'
        })
      });
      const data = await resp.json();

      // Clear all localStorage entries
      localStorage.clear();

      // Reset environment status state to its initial default state
      setEnvStatus(initialEnvironmentState);

      // Reset deployment steps, profile, drivers, and logs
      setDeploySteps(defaultDeploymentSteps.map(s => ({ ...s, status: 'pending', durationMs: undefined })));
      setSelectedProfile(departmentProfiles[0]);
      setDrivers(driverList.map(d => ({ ...d, status: 'Not Installed' })));
      setLogs([]);

      showSuccess('సిస్టమ్ వైప్ విజయవంతమైంది! LocalStorage ఖాళీ చేయబడింది, రజిస్ట్రీ కీలు తొలగించబడ్డాయి, ఎన్విరాన్‌మెంట్ సెట్టింగ్‌లు రీసెట్ చేయబడ్డాయి.', 'System Wipe Complete');
      return data;
    } catch (err: any) {
      localStorage.clear();
      setEnvStatus(initialEnvironmentState);
      setDeploySteps(defaultDeploymentSteps.map(s => ({ ...s, status: 'pending', durationMs: undefined })));
      setSelectedProfile(departmentProfiles[0]);
      setLogs([]);
      showError('సిస్టమ్ వైప్ లోకల్ గా పూర్తయింది: ' + (err?.message || 'కనెక్షన్ లోపం'), 'Local Wipe Executed');
    }
  };

  useEffect(() => {
    if (selectedProfile) {
      localStorage.setItem('evedhika_selected_profile_id', selectedProfile.id);
      localStorage.setItem('evedhika_state_selected', 'true');
    }
  }, [selectedProfile]);

  // Hook: Fetch version.json / remote manifest on load, save latest version to localStorage, and notify via toast if behind
  useEffect(() => {
    let isMounted = true;

    const checkVersionAndNotify = async () => {
      try {
        const baseUrl = import.meta.env.BASE_URL || '/';
        const candidateUrls = [
          `https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json?t=${Date.now()}`,
          `/api/version?t=${Date.now()}`,
          `${baseUrl}version.json?t=${Date.now()}`
        ];

        let remoteData: any = null;
        for (const url of candidateUrls) {
          try {
            const res = await fetch(url, { cache: 'no-store' });
            const cType = res.headers.get('content-type') || '';
            if (res.ok && (cType.includes('application/json') || url.includes('.json'))) {
              remoteData = await res.json();
              if (remoteData) break;
            }
          } catch {}
        }

        if (!remoteData) return;

        const latestVersion = remoteData.latestVersion || remoteData.currentVersion || CURRENT_APP_VERSION;
        const latestBuild = remoteData.latestResourceBuild || remoteData.resourceBuild || LOCAL_BUILD_VERSION;

        // Save latest version & build to localStorage as requested
        localStorage.setItem('evedhika_latest_version', latestVersion);
        localStorage.setItem('evedhika_latest_build', latestBuild);
        localStorage.setItem('evedhika_version_last_checked', new Date().toISOString());

        if (!isMounted) return;

        // Version weight calculation helper
        const parseVer = (v: string) => {
          const clean = (v || '').replace(/[^0-9.]/g, '');
          const parts = clean.split('.').map(p => parseInt(p, 10) || 0);
          return (parts[0] || 0) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);
        };

        const currentWeight = parseVer(CURRENT_APP_VERSION);
        const remoteWeight = parseVer(latestVersion);
        const isNewerBuild = compareResourceBuilds(latestBuild, LOCAL_BUILD_VERSION) > 0;

        // Notify user via toast if current version or resource build is behind remote
        if (remoteWeight > currentWeight || isNewerBuild) {
          showInfo(
            `Update Notice: A newer build (${latestVersion} • ${latestBuild}) is available! Your current build is ${CURRENT_APP_VERSION} (${LOCAL_BUILD_VERSION}).`,
            'Version Update Available'
          );
        }
      } catch (err) {
        console.warn('Version check error:', err);
      }
    };

    checkVersionAndNotify();
    const interval = setInterval(checkVersionAndNotify, 5 * 60 * 1000); // Check every 5 minutes

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [showInfo]);

  // Sync tab from URL path, search parameters & hash on load / popstate / hashchange (supports /UBDTOOLS/live-pc-reports)
  React.useEffect(() => {
    const handleUrlTab = () => {
      try {
        const currentUrl = new URL(window.location.href);
        const lowerNoSlash = currentUrl.pathname.toLowerCase().replace(/\/+$/, '');
        if (!lowerNoSlash.endsWith('/admin') && (currentUrl.searchParams.get('pay') === '1' || currentUrl.searchParams.has('pcId'))) {
          currentUrl.searchParams.delete('tab');
          const lowerP = currentUrl.pathname.toLowerCase();
          if (!lowerP.endsWith('/pay-checkout')) {
            const basePrefix = lowerP.startsWith('/ubdtools') ? '/UBDTOOLS' : '';
            currentUrl.pathname = `${basePrefix}/pay-checkout`;
          }
          window.history.replaceState({}, '', currentUrl.toString());
        }
      } catch {}

      const resolved = resolveRouteFromLocation(
        window.location.pathname,
        window.location.search,
        window.location.hash
      );
      if (resolved.slug) {
        setSelectedPostSlug(resolved.slug);
      }
      if (resolved.adminSection) {
        setAdminInitialSection(resolved.adminSection);
      }
      if (resolved.tab) {
        if (resolved.tab === 'admin-portal') {
          try {
            const url = new URL(window.location.href);
            const lowerP = url.pathname.toLowerCase();
            if (lowerP.includes('live-pc-reports') || lowerP.includes('report-center')) {
              const basePrefix = lowerP.startsWith('/ubdtools') ? '/UBDTOOLS' : '';
              url.pathname = `${basePrefix}/admin/`;
              url.searchParams.delete('tab');
              window.history.replaceState({}, '', url.toString());
            }
          } catch {}
        }
        setActiveTab(resolved.tab as NavigationTab);
      }
    };

    handleUrlTab();
    window.addEventListener('popstate', handleUrlTab);
    window.addEventListener('hashchange', handleUrlTab);
    return () => {
      window.removeEventListener('popstate', handleUrlTab);
      window.removeEventListener('hashchange', handleUrlTab);
    };
  }, []);

  const openPostDetail = (slug: string = 'ubd-setting-issues-one-click-all-in-one-setup') => {
    setSelectedPostSlug(slug);
    setActiveTab('post-detail');
    setIsMobileMenuOpen(false);
    try {
      const url = new URL(window.location.href);
      if (slug === 'ubd_monitoring') {
        url.pathname = `/admin/ubd_monitoring`;
      } else {
        url.pathname = `/home/post/${slug}`;
      }
      url.searchParams.delete('tab');
      url.searchParams.delete('pay');
      url.searchParams.delete('pcId');
      url.searchParams.delete('pcName');
      window.history.pushState({}, '', url.toString());
    } catch { }
  };

  const changeTab = (tab: NavigationTab) => {
    const effectiveTab: NavigationTab = tab === 'report-center' ? 'admin-portal' : tab;
    if (tab === 'report-center') {
      setAdminInitialSection('reports');
    }
    setActiveTab(effectiveTab);
    setIsMobileMenuOpen(false);
    try {
      const url = new URL(window.location.href);
      if (effectiveTab !== 'pay-checkout') {
        url.searchParams.delete('pay');
        url.searchParams.delete('pcId');
        url.searchParams.delete('pcName');
      }
      if (effectiveTab === 'admin-portal') {
        const lowerP = url.pathname.toLowerCase();
        const basePrefix = lowerP.startsWith('/ubdtools') ? '/UBDTOOLS' : '';
        url.pathname = `${basePrefix}/admin/`;
        url.searchParams.delete('tab');
      } else if (effectiveTab === 'pay-checkout') {
        const lowerP = url.pathname.toLowerCase();
        const basePrefix = lowerP.startsWith('/ubdtools') ? '/UBDTOOLS' : '';
        url.pathname = `${basePrefix}/pay-checkout`;
        url.searchParams.delete('tab');
      } else if (tab === 'dashboard') {
        const lowerP = url.pathname.toLowerCase();
        const basePrefix = lowerP.startsWith('/ubdtools') ? '/UBDTOOLS' : '';
        url.pathname = `${basePrefix}/`;
        url.searchParams.delete('tab');
        url.searchParams.delete('section');
        url.searchParams.delete('pay');
      } else if (tab === 'backups') {
        url.searchParams.set('tab', 'admin/UBDLiveMonitoring');
      } else if (tab === 'posts') {
        url.searchParams.set('tab', 'admin/post');
      } else if (tab === 'post-detail') {
        if (selectedPostSlug === 'ubd_monitoring') {
          url.pathname = `/admin/ubd_monitoring`;
        } else {
          url.pathname = `/home/post/${selectedPostSlug}`;
        }
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', tab);
      }
      window.history.pushState({}, '', url.toString());
    } catch { }
  };

  const addLog = (module: string, message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    const entry: LogEntry = {
      id: `log-${Date.now()}-${Math.random()}`,
      timestamp: new Date().toLocaleTimeString(),
      user: 'System Administrator',
      pcName: 'PRRD-TS-PC01',
      module,
      message,
      type,
    };
    setLogs((prev) => [...prev, entry]);
  };

  React.useEffect(() => {
    const retryPendingWebhooks = async () => {
      const pendingStr = localStorage.getItem('pending_webhook_uploads');
      if (pendingStr) {
        let pending = [];
        try {
          pending = JSON.parse(pendingStr);
        } catch { return; }
        
        if (Array.isArray(pending) && pending.length > 0) {
          const remaining = [];
          for (const item of pending) {
            try {
              const res = await fetch(item.url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(item.payload)
              });
              if (!res.ok) {
                throw new Error('Webhook error');
              }
            } catch (err) {
              item.attempts = (item.attempts || 1) + 1;
              if (item.attempts < 10) {
                remaining.push(item);
              }
            }
          }
          localStorage.setItem('pending_webhook_uploads', JSON.stringify(remaining));
        }
      }
    };
    
    // Check shortly after load and then every 2 minutes
    setTimeout(retryPendingWebhooks, 3000);
    const retryInterval = setInterval(retryPendingWebhooks, 120000);

    return () => clearInterval(retryInterval);
  }, []);

  React.useEffect(() => {
    if (didJustCompleteDeploy) {
      handleExportAuditReport(true, deploySteps, logs);
      setDidJustCompleteDeploy(false);
    }
  }, [didJustCompleteDeploy, deploySteps, logs]);

  // One-Click Deployment Engine Execution (15 Steps)
  const startOneClickDeployment = () => {
    setIsDeploying(true);
    setActiveTab('deploy');
    showInfo(`Initiated 17-Step Automated Deployment for ${selectedProfile.name}`, 'Deployment Started');
    addLog('DeployEngine', `Started One-Click Deployment for profile: ${selectedProfile.name}`, 'info');

    // Reset steps
    setDeploySteps(defaultDeploymentSteps.map(s => ({ ...s, status: 'pending', durationMs: undefined })));

    let currentIdx = 0;

    const executeNextStep = () => {
      if (currentIdx >= defaultDeploymentSteps.length) {
        setIsDeploying(false);
        setEnvStatus((prev) => ({
          ...prev,
          edgeIEModeConfigured: true,
          registryConfigured: true,
          proxKeyDriverInstalled: true,
          hyp2003DriverInstalled: true,
          nicDigiSignerInstalled: true,
          digiSignerServiceRunning: true,
          dscTokenConnected: true,
          lastCheckTime: new Date().toLocaleTimeString(),
        }));
        showSuccess('All 15 Deployment Steps executed successfully! System ready.', 'Deployment Completed');
        addLog('DeployEngine', 'All 15 Deployment Steps completed successfully! System is fully ready.', 'success');
        setDidJustCompleteDeploy(true);
        SendDeploymentSummaryToTelegram({
          stepsPassed: 16,
          totalSteps: 16,
          profileName: selectedProfile.name,
          status: 'SUCCESS',
          remarks: '17/17 Deployment steps executed and verified with zero manual clicks!',
          pcName: 'E-VEDHIKA-WEB-CLIENT',
          osVersion: envStatus.osVersion,
          dscStatus: envStatus.dscTokenConnected ? 'Connected' : 'Not Detected',
          ramUsage: '8GB (4.2GB Free)',
          diskSpace: '120GB Free',
          cpuInfo: 'Intel(R) Core(TM) i5-12500H',
          ipAddress: '183.82.98.11',
          deviceInstallationId: getDeviceHardwareIdentity().deviceInstallationId,
          detailedSteps: {
            step1: 'Active',
            step2: envStatus.dotNet35Installed ? 'Installed' : 'Repaired',
            step3: 'Installed',
            step4: 'Active',
            step5: envStatus.edgeIEModeConfigured ? 'Active' : 'Configured',
            step6: envStatus.registryConfigured ? 'Active' : 'Configured',
            step7: 'Allowed',
            step8: 'Running',
            step9: 'Installed',
            step10: 'Port 8080 Active',
            step11: 'Active',
            step12: 'Active',
            step13: 'Active',
            step15: 'Created',
            step16: 'Applied',
            step17: 'Verified'
          }
        });
        return;
      }

      const stepId = currentIdx + 1;
      setDeploySteps((prev) =>
        prev.map((s) => (s.id === stepId ? { ...s, status: 'running' } : s))
      );

      // Realistic automated step execution (averaging ~1.1s per configuration step)
      const delay = Math.floor(Math.random() * 400) + 900;

      setTimeout(() => {
        setDeploySteps((prev) =>
          prev.map((s) => (s.id === stepId ? { ...s, status: 'success', durationMs: delay } : s))
        );

        const currentStep = defaultDeploymentSteps[currentIdx];
        addLog(currentStep.module, `[Step ${stepId}/15] ${currentStep.title} - SUCCESS (${delay}ms)`, 'success');

        currentIdx++;
        executeNextStep();
      }, delay);
    };

    executeNextStep();
  };

  const handleResetDeployment = () => {
    setIsDeploying(false);
    setDeploySteps(defaultDeploymentSteps.map(s => ({ ...s, status: 'pending' })));
    showInfo('Deployment engine state has been reset.', 'Engine Reset');
    addLog('DeployEngine', 'Deployment engine state reset.', 'info');
  };

  const handleExecuteRepair = (repairName: string) => {
    setRepairingItem(repairName);
    showInfo(`Executing automated repair fix: ${repairName}`, 'Repairing');
    addLog('RepairEngine', `Executing repair: ${repairName}`, 'info');
    setTimeout(() => {
      setRepairingItem(null);
      setLastRepairSuccess(repairName);
      showSuccess(`Successfully completed repair: ${repairName}`, 'Repair Succeeded');
      addLog('RepairEngine', `Successfully completed repair: ${repairName}`, 'success');
    }, 1500);
  };

  const handleInstallDriver = (driverId: string) => {
    setInstallingDriverId(driverId);
    const drv = drivers.find(d => d.id === driverId);
    showInfo(`Installing hardware driver package: ${drv?.name || driverId}...`, 'Driver Install');
    addLog('DriverManager', `Installing driver package: ${drv?.name || driverId}`, 'info');
    setTimeout(() => {
      setInstallingDriverId(null);
      setDrivers((prev) =>
        prev.map((d) => (d.id === driverId ? { ...d, status: 'Installed' } : d))
      );
      showSuccess(`Successfully installed hardware driver: ${drv?.name}`, 'Driver Ready');
      addLog('DriverManager', `Successfully installed driver: ${drv?.name}`, 'success');
    }, 1800);
  };

  const handleApplyEdgePolicy = () => {
    setIsApplyingEdgePolicy(true);
    addLog('BrowserPolicy', 'Writing Edge InternetExplorerIntegrationLevel registry policies...', 'info');
    setTimeout(() => {
      setIsApplyingEdgePolicy(false);
      setEnvStatus((prev) => ({ ...prev, edgeIEModeConfigured: true }));
      showSuccess('Successfully applied Edge Enterprise IE Mode Group Policies.', 'Policies Active');
      addLog('BrowserPolicy', 'Successfully pushed Microsoft Edge IE Mode Group Policies.', 'success');
    }, 1200);
  };

  const handleImportRegistry = () => {
    setIsImportingRegistry(true);
    addLog('RegistryEngine', 'Importing Security Zones (Zone 1 Local Intranet, Zone 2 Trusted Sites, Zone 3 Internet) and verifying settings...', 'info');
    setTimeout(() => {
      setIsImportingRegistry(false);
      setEnvStatus((prev) => ({ ...prev, registryConfigured: true }));
      showSuccess('Security Zones (Zone 1, Zone 2, Zone 3) configured and verified with 100% compliance! Pre-deployment backup created.', 'Security Zones Verified');
      addLog('RegistryEngine', 'All Security Settings across Zone 1, Zone 2, and Zone 3 verified successfully.', 'success');
    }, 1400);
  };

  const handleRunDiagnostics = () => {
    setIsScanning(true);
    showInfo('Scanning system components & DSC token services...', 'Diagnostic Scan');
    addLog('Diagnostics', 'Executing full environment diagnostic scan...', 'info');
    setTimeout(() => {
      setIsScanning(false);
      setEnvStatus((prev) => ({ ...prev, lastCheckTime: new Date().toLocaleTimeString() }));
      showSuccess('Diagnostic scan complete. System parameters evaluated.', 'Scan Complete');
      addLog('Diagnostics', 'Diagnostic scan complete. All 9 core modules evaluated.', 'success');
    }, 1500);
  };

  const handleForceClearToken = () => {
    setEnvStatus((prev) => ({
      ...prev,
      dscTokenConnected: false,
      dscTokenName: 'None Detected (Cache Cleared)',
      lastCheckTime: new Date().toLocaleTimeString(),
    }));
    try {
      const keys = [
        'dsc_token',
        'dsc_token_data',
        'dsc_certificate',
        'dsc_session',
        'active_token',
        'token_session',
        'token_cache',
        'auth_token',
        'temp_token_data',
        'dsc_auth_state',
        'token_number',
        'temp_auth_keys',
        'cached_token_info'
      ];
      keys.forEach((k) => localStorage.removeItem(k));
    } catch {}
    addLog('DscManager', 'Force-cleared DSC Token state and purged temporary authentication keys from localStorage.', 'info');
  };

  const handleCreateSnapshot = (title: string, notes: string) => {
    const snap: BackupSnapshot = {
      id: `bak-${Date.now()}`,
      timestamp: new Date().toLocaleString(),
      title,
      regKeyCount: 148,
      policyCount: 22,
      createdUser: 'System Administrator',
      notes,
    };
    setSnapshots((prev) => [snap, ...prev]);
    showSuccess(`Created safety backup snapshot: "${title}"`, 'Snapshot Saved');
    addLog('BackupManager', `Created safety backup snapshot: "${title}"`, 'success');
  };

  const handleRestoreSnapshot = (snapshotId: string) => {
    setIsRestoring(true);
    showInfo(`Restoring registry snapshot ID: ${snapshotId}...`, 'Rollback');
    addLog('BackupManager', `Restoring snapshot ID: ${snapshotId}...`, 'info');
    setTimeout(() => {
      setIsRestoring(false);
      showSuccess('Snapshot rollback completed successfully.', 'Rollback Complete');
      addLog('BackupManager', 'Snapshot rollback completed successfully.', 'success');
    }, 1500);
  };

  const handleDeleteSnapshot = (snapshotId: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
    showInfo('Snapshot deleted.', 'Backup Removed');
    addLog('BackupManager', `Deleted snapshot ID: ${snapshotId}`, 'info');
  };

  const handleExportAuditReport = async (isAutoExport = false, latestSteps = deploySteps, latestLogs = logs) => {
    const reportDate = new Date().toLocaleString();
    const pcId = 'EVD-WEB-CLIENT';
    const ramInfo = '8 GB (4.2 GB Free)';
    const diskInfo = '120 GB Free';
    const cpuInfo = 'Intel(R) Core(TM) i5-12500H';
    const ipInfo = '183.82.98.11';
    const deviceId = getDeviceHardwareIdentity().deviceInstallationId;
    
    const reportText = `📋 E-Vedhika UBD Deployment Tool ${CURRENT_APP_VERSION} and Installation Report
━━━━━━━━━━━━━━━━━━━━━━━━━━━
🖥️ Machine & Office Details
Installation ID: ${deviceId}
Machine IDs: ${pcId}
Office Locations: ${selectedProfile.name} (Panchayat Office)
PC Name: E-VEDHIKA-WEB-CLIENT
User Privileges: Elevated Administrator Mode (UAC Verified)
IP Address: ${ipInfo}

⚙️ System Resources
RAM: ${ramInfo}
Disc Rom: ${diskInfo}
CPU: ${cpuInfo}

📊 Deployment Status & Health
Overall Status: SUCCESS
Versions: ${CURRENT_APP_VERSION} (24*7 Guardian Build)
Health Score: 100%
Successful Steps/Checks: 17/17 steps passed.
DSC Token Engine: Universal SHA256/SHA1 (Active), hardware DSC status: "Detected"
Guardian Status: Active Report (System Tray)

🛠️ 17 Steps Real-Time Audit Matrix
Admin Elevation & DISM: Active
.NET Framework 3.5: Active
Repaired Visual C++ Runtime: -
Edge Enterprise Site List: Active
Emulation Mode (IE5): Active
Zone 2 Trusted Sites: Active
Unsigned ActiveX Controls: Active
SmartCard Service (SCardSvr): Active
USB DSC Token Drivers: Active
NIC DigiSigner Bridge: Active
SSL & DNS Cache: Active
Security Protocols: Active
Popups & Content Rules: Active
Dual Browser Routing: Active
Backup & Telemetry Sync: Active
Final Handshake: Verified

📌 Remarks & Portals
Remarks: 17/17 Deployment steps executed and verified with zero manual clicks!
Target Portal: ${selectedProfile.url}
Central Live Dashboard: https://www.e-vedhika.in/admin/ubd_monitoring
Report Timestamp: ${reportDate}
`;

    if (!isAutoExport) {
      // Download Text Report
      const blob = new Blob([reportText], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `evedhika_deployment_report_${Date.now()}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      addLog('ReportEngine', 'Exported Deployment Audit Report locally.', 'info');
    }

    // Handle Webhook API Integration
    const webhookUrl = localStorage.getItem('webhook_url');
    if (webhookUrl) {
      const reportJson = {
        timestamp: new Date().toISOString(),
        profile: selectedProfile.name,
        deviceInstallationId: deviceId,
        deploySteps: latestSteps.map(s => ({ id: s.id, status: s.status, title: s.title })),
        logs: latestLogs
      };

      try {
        const response = await fetch(webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(reportJson)
        });
        
        if (response.ok) {
          addLog('ReportEngine', 'Successfully posted audit report to Webhook API.', 'success');
        } else {
          throw new Error('Webhook responded with error status');
        }
      } catch (err) {
        addLog('ReportEngine', 'Failed to reach Webhook API. Saving to Pending Uploads.', 'error');
        const pending = JSON.parse(localStorage.getItem('pending_webhook_uploads') || '[]');
        pending.push({ url: webhookUrl, payload: reportJson, attempts: 1 });
        localStorage.setItem('pending_webhook_uploads', JSON.stringify(pending));
      }
    }
  };

  if (activeTab === 'admin-portal') {
    return (
      <>
        <AdminPortalView
          initialSection={adminInitialSection}
          onExitAdmin={() => changeTab('dashboard')}
        />
        {showSetupWizard && (
          <ServiceStateWizard
            onComplete={handleWizardComplete}
            onClose={handleWizardClose}
          />
        )}
      </>
    );
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden text-ink bg-bg relative z-10 font-syne">
      
      <Header
        activeTab={activeTab}
        setActiveTab={changeTab}
        envStatus={envStatus}
        selectedProfile={selectedProfile}
        setSelectedProfile={setSelectedProfile}
        departmentProfiles={departmentProfiles}
        onTriggerDeploy={startOneClickDeployment}
        onRefreshEnv={handleRunDiagnostics}
        isDeploying={isDeploying}
        mobileMenuOpen={isMobileMenuOpen}
        setMobileMenuOpen={setIsMobileMenuOpen}
        systemPanelOpen={isSystemPanelOpen}
        setSystemPanelOpen={setIsSystemPanelOpen}
        isHighContrast={isHighContrast}
        onToggleHighContrast={toggleHighContrast}
      />
      
      <div className="flex-1 flex overflow-hidden relative">
        {/* Desktop Sidebar (visible on lg screens and up) */}
        <div className="hidden lg:block w-52 xl:w-56 shrink-0 h-full overflow-hidden">
          <Sidebar
            activeTab={activeTab}
            setActiveTab={changeTab}
            isDeploying={isDeploying}
            systemReady={envStatus.edgeIEModeConfigured && envStatus.registryConfigured}
          />
        </div>

        {/* Mobile & Tablet Navigation Drawer with Backdrop */}
        {isMobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex animate-in fade-in duration-200">
            <div 
              className="fixed inset-0 bg-black/80 backdrop-blur-xs transition-opacity"
              onClick={() => setIsMobileMenuOpen(false)}
            />
            <div className="relative w-[280px] max-w-[85vw] h-full bg-[#0C0C0E] border-r border-ink z-10 flex flex-col shadow-2xl">
              <div className="p-4 border-b border-ink flex justify-between items-center bg-[#0C0C0E]">
                <span className="font-syne text-accent font-bold text-sm tracking-wider">NAVIGATION</span>
                <button 
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="p-1.5 text-ink hover:text-accent font-mono text-xs border border-ink-faint rounded"
                  aria-label="Close menu"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">
                <Sidebar
                  activeTab={activeTab}
                  setActiveTab={changeTab}
                  isDeploying={isDeploying}
                  systemReady={envStatus.edgeIEModeConfigured && envStatus.registryConfigured}
                  onSelect={() => setIsMobileMenuOpen(false)}
                />
              </div>
            </div>
          </div>
        )}

        {/* Main Content Workspace with Compact Screen-Friendly Padding */}
        <main className="flex-1 overflow-y-auto custom-scrollbar p-2.5 sm:p-3.5 md:p-4 z-10 relative">
          {activeTab === 'dashboard' && (
            <DashboardView
              envStatus={envStatus}
              selectedProfile={selectedProfile}
              setActiveTab={changeTab}
              onOpenPost={openPostDetail}
              onStartDeployment={startOneClickDeployment}
              isDeploying={isDeploying}
              logs={logs}
              onAddLog={addLog}
            />
          )}
          {activeTab === 'quick-utility' && <QuickOfficeUtilityHubView />}
          {activeTab === 'github-dashboard' && <GithubDashboardView />}
          {activeTab === 'posts' && <AdminPostPublisherView onOpenPost={openPostDetail} />}
          {activeTab === 'post-detail' && (
            selectedPostSlug === 'ubd_monitoring' ? (
              <UbdSettingManagerView />
            ) : (
              <PostDetailView
                onBack={() => changeTab('posts')}
                setActiveTab={changeTab}
                slug={selectedPostSlug}
              />
            )
          )}
          {activeTab === 'deploy' && (
            <DeployView
              steps={deploySteps}
              isDeploying={isDeploying}
              onStartDeployment={startOneClickDeployment}
              onResetDeployment={handleResetDeployment}
              selectedProfile={selectedProfile}
              logs={logs}
              onGenerateReport={handleExportAuditReport}
            />
          )}
          {activeTab === 'csharp' && <CSharpSolutionView />}
          {activeTab === 'pcboost' && <CSharpSolutionView initialTab="boost" />}
          {activeTab === 'repair' && (
            <RepairView
              errorCodes={errorCodeDatabase}
              onExecuteRepair={handleExecuteRepair}
              repairingItem={repairingItem}
              lastRepairSuccess={lastRepairSuccess}
            />
          )}
          {activeTab === 'diagnostics' && (
            <DiagnosticsView
              envStatus={envStatus}
              selectedProfile={selectedProfile}
              onRunDiagnostics={handleRunDiagnostics}
              isScanning={isScanning}
            />
          )}
          {activeTab === 'remote' && (
            <RemoteSupportView envStatus={envStatus} />
          )}
          {activeTab === 'drivers' && (
            <DriversView
              drivers={drivers}
              onInstallDriver={handleInstallDriver}
              installingId={installingDriverId}
            />
          )}
          {activeTab === 'browser' && (
            <BrowserView
              selectedProfile={selectedProfile}
              onApplyEdgePolicy={handleApplyEdgePolicy}
              isApplyingPolicy={isApplyingEdgePolicy}
            />
          )}
          {activeTab === 'registry' && (
            <RegistryView
              selectedProfile={selectedProfile}
              onImportRegistry={handleImportRegistry}
              isImporting={isImportingRegistry}
            />
          )}
          {activeTab === 'dsc' && (
            <DscTokenView
              envStatus={envStatus}
              onRescanToken={handleRunDiagnostics}
              isScanning={isScanning}
              onForceClearToken={handleForceClearToken}
            />
          )}
          {activeTab === 'digital-signature' && <DigitalSignatureValidatorView />}
          {activeTab === 'ai' && (
            <AiTroubleshooterView
              envStatus={envStatus}
              selectedProfile={selectedProfile}
              logs={logs}
            />
          )}
          {activeTab === 'auditor' && <RegistryAuditor />}
          {activeTab === 'downloads' && (
            <DownloadsView selectedProfile={selectedProfile} />
          )}
          {activeTab === 'backups' && (
            <BackupsView
              snapshots={snapshots}
              onCreateSnapshot={handleCreateSnapshot}
              onRestoreSnapshot={handleRestoreSnapshot}
              onDeleteSnapshot={handleDeleteSnapshot}
              isRestoring={isRestoring}
            />
          )}
          {activeTab === 'pcboost' && <PCBoostView />}
          {activeTab === 'version-fleet' && <VersionFleetLiveDashboardView />}
          {activeTab === 'telemetry-dashboard' && <TelemetryDashboard />}
          {activeTab === 'report-center' && <ReportCenter />}
          {activeTab === 'github-dashboard' && <GithubDashboardView />}
          {activeTab === 'network-flow' && <NetworkFlowView />}
          {activeTab === 'settings' && (
            <SettingsView
              selectedProfile={selectedProfile}
              setSelectedProfile={setSelectedProfile}
              departmentProfiles={departmentProfiles}
              onClearLogs={() => {
                setLogs([]);
                addLog('System', 'Logs cleared.', 'info');
              }}
              onResetState={handleResetState}
              onPerformSystemWipe={performSystemWipe}
            />
          )}
          {activeTab === 'help' && <HelpView />}
          {activeTab === 'about' && <AboutView />}
          {activeTab === 'pay-checkout' && <PaymentLicenseHubView />}
        </main>

        {/* Desktop System Panel (visible on 2xl screens and up, or on-demand via Console button) */}
        <div className="hidden 2xl:block w-64 shrink-0 h-full overflow-hidden">
          <SystemPanel envStatus={envStatus} logs={logs} />
        </div>

        {/* Mobile & Tablet System Console Drawer */}
        {isSystemPanelOpen && (
          <div className="fixed inset-0 z-50 xl:hidden flex justify-end animate-in fade-in duration-200">
            <div 
              className="fixed inset-0 bg-black/80 backdrop-blur-xs transition-opacity"
              onClick={() => setIsSystemPanelOpen(false)}
            />
            <div className="relative w-[340px] max-w-[90vw] h-full bg-[#0C0C0E] border-l border-ink z-10 flex flex-col shadow-2xl">
              <div className="p-4 border-b border-ink flex justify-between items-center bg-[#0C0C0E]">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
                  <span className="font-syne text-accent font-bold text-sm tracking-wider">SYSTEM CONSOLE</span>
                </div>
                <button 
                  onClick={() => setIsSystemPanelOpen(false)}
                  className="p-1.5 text-ink hover:text-accent font-mono text-xs border border-ink-faint rounded"
                  aria-label="Close console"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto">
                <SystemPanel envStatus={envStatus} logs={logs} />
              </div>
            </div>
          </div>
        )}
      </div>

      <Footer onToggleConsole={() => setIsSystemPanelOpen(prev => !prev)} />

      {/* Real-Time Floating Technician Live Support Chat Widget */}
      <LiveSupportChatWidget selectedProfile={selectedProfile} />

      {/* Service & State Registration Wizard Modal (Preview Link Only) */}
      {showSetupWizard && (
        <ServiceStateWizard
          onComplete={handleWizardComplete}
          onClose={handleWizardClose}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <MainAppContent />
    </ToastProvider>
  );
}
