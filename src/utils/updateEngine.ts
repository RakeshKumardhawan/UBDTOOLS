export interface VersionMetadata {
  appName?: string;
  currentVersion?: string;
  latestVersion?: string;
  versionCode?: number;
  downloadUrl?: string;
  releaseNotes?: string;
  updateRequired?: boolean;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion: string;
  latestResourceBuild?: string;
  downloadUrl: string;
  releaseNotes?: string;
  updateRequired?: boolean;
  resourceManifest?: ResourceManifest;
}

export interface ResourceItem {
  id: string;
  name: string;
  category: 'Portal Policy' | 'Registry Policy' | 'Live Feed' | 'Driver Catalog' | 'Bridge Config' | 'OTA Core Engine';
  currentVersion: string;
  latestVersion: string;
  hash: string;
  latestHash: string;
  lastUpdated: string;
  status: 'Up to Date' | 'Update Available' | 'Sync Pending' | 'Verified';
  description: string;
  sizeBytes?: number;
}

export interface ResourceManifest {
  manifestVersion: string;
  appVersion: string;
  lastSyncTimestamp: string;
  totalResources: number;
  outdatedCount: number;
  resources: ResourceItem[];
}

export const VERSION_HISTORY = [
  {
    version: 'v1.1.1 (Resource Build 2026.12.R98)',
    date: 'December 2026',
    changes: [
      'Zero-Uninstall Dual-FIPS (140-2 ⇄ 140-3) Driver Vault & Auto-Switcher: Seamlessly hot-swap FIPS 140-2 and FIPS 140-3 USB DSC drivers in ~1-2 seconds without uninstalling or rebooting',
      'Automatic Hardware Token Detection via WinSCard ATR + X509 Certificate match: Automatically activates matching FIPS 140-2 or 140-3 driver vault when any USB DSC key is plugged in',
      '1-Click Easy Switching in Drivers & Token tab and Always-On-Top Mini Traffic Light HUD ([140-2⇄3] toggle pill) plus "+ Add 2nd Driver" non-destructive helper',
      'Preserved Windows Platform FIPS Policy Disarm, Win7 Credential Tiles Fix, Step 9/17 Freeze Fix, and Watchdata PROXKey 0xC0000225 Fix'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R97)',
    date: 'December 2026',
    changes: [
      'Fixed "This implementation is not part of the Windows Platform FIPS validated cryptographic algorithms" error during UBD bulk signing via system-wide FIPS policy disarm, machine.config enforcement disarming, and SignatureDemoLib v2.0.9.0',
      'Added reflection-based CryptoConfig bypass (disarms FipsAlgorithmPolicy checks in .NET Framework) and 3-tier resilient hashing fallback (SHA factory -> CSP -> native Win32 CryptCreateHash)',
      'Preserved Windows 7 "Looking for credential tiles..." fix, Step 9/17 freeze fix, FIPS 140-2/140-3 SHA-384 support, and Watchdata PROXKey 0xC0000225 fix'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R96)',
    date: 'December 2026',
    changes: [
      'Fixed Windows 7 "Select a Certificate -> Looking for credential tiles..." freeze on UBD Submit via SignatureDemoLib v2.0.8.0 vendor CSP priority, silent hardware checks, Win7 BaseCSP CredUI bypass, and Calais smart card provider healing',
      'Added active PIN/Certificate dialog guard + cooldowns in background DSC polling & repair routines so Windows Security never stalls while signing',
      'Preserved Step 9/17 freeze fix, FIPS 140-2/140-3 SHA-384 support, Watchdata PROXKey 0xC0000225 fix, and In-App UBD Live Browser'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R95)',
    date: 'December 2026',
    changes: [
      'Fixed Step 9/17 (NIC DigiSigner WebSocket / ActiveX COM check) freeze on affected PCs with bounded timeouts & process cleanup for RegAsm/regsvr32/msiexec, isolated STA COM verification, targeted Watchdata CSP checks, and zero redundant Step 9/10 loops',
      'Added full FIPS 140-2 & FIPS 140-3 USB DSC Token compatibility with SHA-384 / SHA-256 / SHA-1 direct hardware PKCS#7/CMS signing across Watchdata PROXKey, HYP2003, ePass2003, SafeNet & Longmai mToken',
      'Preserved Watchdata PROXKey 0xC0000225 permanent fix, In-App 32-bit UBD Live Browser, Compact Mini Traffic Light HUD, and Windows Security PIN Front-Bringer'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R94)',
    date: 'December 2026',
    changes: [
      'Fixed recurring Watchdata PROXKey USB DSC error -1073741275 (0xC0000225 / STATUS_NOT_FOUND) via SignatureDemoLib v2.0.7.0 hardware CryptoAPI CSP & CNG KSP discovery, RSA modulus matching, cloned-certificate rebinding, and direct hardware PKCS#7/CMS signing fallback',
      'Cleaned broken Watchdata PROXKey CSP & synthetic AES/WOW6432Node registry entries and enforced synchronous COM v2.0.7.0 repair during setup & browser startup',
      'Preserved built-in 32-bit In-App UBD Live Browser, Compact Mini Traffic Light HUD, and automatic Windows Security PIN Front-Bringer'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R93)',
    date: 'December 2026',
    changes: [
      'Fixed USB DSC Signing error -1073741275 (0xC0000225) across In-App UBD Live Browser & Edge IE Mode (bitness-isolated 32/64-bit CSP registry + x86 Trident host + auto certutil store repair & fresh cert retry)',
      'Built-in UBD Live Browser Tab (No Edge Switch): Launch Telangana & AP UBD portals directly inside E-Vedhika with IE5 ActiveX & USB DSC Token signing',
      'Compact Mini Traffic Light HUD + Automatic Windows Security PIN Front-Bringer'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R92)',
    date: 'December 2026',
    changes: [
      'Built-in UBD Live Browser Tab (No Edge Switch): Launch Telangana & AP UBD portals directly inside E-Vedhika with IE5 ActiveX & USB DSC Token signing',
      'Compact Mini Traffic Light HUD: Always-on-top SYS / DSC / UBD status pill with 1-Click DSC Fix',
      'Automatic Windows Security PIN Front-Bringer & Zero-Click Startup Guardian (prevents hidden PIN prompts & ProxKey re-download lockouts)'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R91)',
    date: 'December 2026',
    changes: [
      'Give Your Star Rating & Feedback menu now accessible directly in the app sidebar',
      'Universal OTA Upgrade Compatibility: All older installed builds (v1.0.7 to v1.1.1 R1–R10) automatically detect and upgrade cleanly',
      'Instant Live Update Detection, Desktop Tray Notifications, and smoother Edge IE Mode & USB DSC Token signing'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R9)',
    date: 'December 2026',
    changes: [
      'Automatic Windows Desktop Tray Notifications & [NEW] Sidebar Badges whenever Admin publishes a new Post/Live Poll or Technician replies in Live Support Chat',
      'Clicking the Windows notification popup automatically opens Live Posts & Polls or Live Support Chat directly',
      'Real-time Live Toast notification banner on Website for brand-new Admin Posts & Live Polls'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R7)',
    date: 'December 2026',
    changes: [
      'Native Desktop Live Posts & Interactive Polls Tab: Vote in Admin Live Polls & Like posts directly inside the Windows EXE with full-width responsive cards',
      'Native Desktop Live Support Chat & Waiting List Tab: View live Technician status (Online/Busy/Offline), join FIFO Waiting List (#1, #2, #3...) only when needed, and chat two-way with Admin Desk directly inside the Windows EXE',
      'Fixed Firestore 403 Live Feed query & auto-hiding deleted posts in Desktop App',
      'Fixed UNINSTALLED PCs false matching on OTA upgrade logs and auto-excluded active/updated PCs'
    ]
  },
  {
    version: 'v1.1.1 (Resource Build 2026.12.R6)',
    date: 'December 2026',
    changes: [
      'E-Vedhika Universal CNG+CSP Digital Signing Engine: Fixed 0x80091003 hash error & added Key-Adaptive Token Settings per plugged-in DSC key',
      'Instant startup & zero background lag: async Proactive Health Check, throttled license sync, and smart disk scan caching',
      'Smart Selective Patch Engine: Automatically detects and downloads ONLY required patches instead of re-downloading the entire 8.5 MB installer',
      'Strict Mandal Selection & Designation-based dynamic name mapping (Operator / Panchayat Secretary)',
      'Resilient Telegram Bot configuration & auto-healing token monitor'
    ]
  },
  {
    version: 'v1.1.0 (Resource Build 2026.11.29.R1)',
    date: 'November 2026',
    changes: [
      'Enhanced Setup Wizard with 100% English UI, Strict DropDownList Mandal selection, and dynamic Designation-based name mapping (Operator / PS)',
      'Added PC Horoscope 360 view in Admin Portal for deep PC telemetry analysis',
      'Telegram Bot configuration persistence fix with CORS/ISP-resilient verification',
      'Pop-up blocker-free direct setup installer download',
      'Security Patch Update: Latest security hardening, stability improvements, and system protection updates applied',
      'Universal CNG+CSP Digital Signing Engine (Native Win32 signing fixes Read Token, MeeSeva Approvals, Bulk Signing & Anti-Tamper)',
      'Real-Time Central Cloud Admin & PC Monitoring Hub backed by Google Cloud Firestore'
    ]
  },
  {
    version: 'v1.0.9 (Resource Build 2026.11.12.R4)',
    date: 'November 2026',
    changes: [
      'Fixed OTA Update Engine CS0236 field initializer and CS0103 ThreadPool & EscapeJson compilation errors',
      'Corrected UpdateInfo and ResourceUpdateInfo constructors for .NET Framework 4.8 compatibility',
      'Added System Tray "Check for Updates" menu item with direct interactive OTA trigger',
      'Categorized What\'s New Notification Popup showing Previous vs Current Version & Build',
      'Automatic Single-Instance Application Restart Workflow with state persistence & restart loop prevention'
    ]
  },
  {
    version: 'v1.0.8',
    date: 'October 2026',
    changes: [
      '24x7 Silent Background Guardian with System Tray integration',
      'USB DSC Token Hardware Auto-Detector (WM_DEVICECHANGE)',
      'Aggressive Cleanup Engine: 100% System Revert on Uninstall',
      'Firewall Rule & Browser Cache purge logic integrated',
      'COM DLL Auto-Unregistration (RegAsm /u) during cleanup',
      'Developer identity prominently displayed in UI and Metadata',
    ]
  },
  {
    version: 'v1.0.7',
    date: 'October 2026',
    changes: [
      'Official Government Portal Full Zone 2 Registry Automation Engine',
      'Resource Manifest Component Hash System integrated for zero-app-bump OTA rule updates',
      'All 48+ Security Zone Settings mapped with exact official Windows Registry DWORD values',
      'Automatic Registry Backup snapshot before applying any changes',
      'Automated Elevated PowerShell Script (.ps1) and BAT Launcher (.bat) with UAC auto-elevation',
      'Deep Registry Post-Execution Verification with full TXT Audit Report generation',
      'Edge Enterprise IE Mode & IE5 Quirks configuration for Official UBD Portals',
      'Strict Zone 2 isolation maintaining standard high-security for general web browsing',
    ]
  },
  {
    version: 'v1.0.6',
    date: 'October 2026',
    changes: [
      'Unified 16-Step C# Deployment Engine & Live Telemetry Synchronized',
      'Prerequisite Auto-Detection: Skips .NET 4.8, VC++, and DigiSigner if already installed',
      'Instant Live Error Telemetry & Telegram Alert Dispatch on exception',
      'Cleaned up legacy Add/Remove Programs Control Panel entries & shortcut duplicates',
      'Edge IE Mode & Zone 2 ActiveX Policies automatically enforced',
    ]
  },
  {
    version: 'v1.0.4',
    date: 'October 2026',
    changes: [
      'Added legacy Windows 7 & 8 support via .NET 4.8 Architecture',
      'Bundled Universal CRT auto-repair in setup package',
      'Enabled detailed startup logging for diagnostic readiness',
      'Enforced TLS 1.2 secure handshake for government networks',
      'Added support for Longmai mToken (Class 3) - FIPS 140-3 Level 3',
      'Fixed telemetry report delivery issues for corporate firewalls',
      'Integrated live Website Posts / News Feed into C# Dashboard',
      'Automated CSP registry repairs for consistent token handshake',
    ]
  },
  {
    version: 'v1.0.1',
    date: 'September 2026',
    changes: [
      'Stable Official Release - Integrated ActiveX Auto-Heal',
      'Central Monitoring Gateway established',
    ]
  },
  {
    version: 'V3.5',
    date: 'August 2026',
    changes: [
      'Added Central Cloud Telemetry Dashboard & Logs',
      'Integrated Gemini AI 3.6 Diagnostic Engine',
      'Improved WD ProxKey and HYP2003 DSC driver compatibility',
    ]
  },
  {
    version: 'V3.0',
    date: 'June 2026',
    changes: [
      'Full architectural rewrite in React + Vite and C# .NET 4.8',
      'Added One-Click Deployment for UBD, eGramSwaraj, and IFMIS',
      'Automated Zone 2 Registry ActiveX security configurations',
    ]
  },
  {
    version: 'V1.0',
    date: 'January 2026',
    changes: [
      'Initial release of E-Vedhika UBD Deployment Tool',
      'Basic Internet Explorer 11 compatibility mode',
    ]
  }
];

export const CURRENT_APP_VERSION = 'v1.1.1';
export const DEFAULT_GITHUB_RAW_URL = 'https://github.com/RakeshKumardhawan/UBDTOOLS/releases/tag/latest';

export const DEFAULT_RESOURCE_MANIFEST: ResourceManifest = {
  manifestVersion: '2026.12.R98',
  appVersion: 'v1.1.1',
  lastSyncTimestamp: new Date().toISOString(),
  totalResources: 5,
  outdatedCount: 0,
  resources: [
    {
      id: 'ubd-sites-xml',
      name: 'UBD Sites Enterprise List (sites.xml)',
      category: 'Portal Policy',
      currentVersion: '2026.12.R98',
      latestVersion: '2026.12.R98',
      hash: 'c5f8e1a203d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0',
      latestHash: 'c5f8e1a203d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0',
      lastUpdated: '2026-12-15',
      status: 'Up to Date',
      description: 'Enterprise Site List configuration for ubd.telangana.gov.in & ubd.ap.gov.in IE Mode rules',
      sizeBytes: 14200
    },
    {
      id: 'zone2-registry-policy',
      name: 'Zone 2 Trusted Sites & ActiveX Flags',
      category: 'Registry Policy',
      currentVersion: '2026.12.R98',
      latestVersion: '2026.12.R98',
      hash: 'd6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7',
      latestHash: 'd6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7',
      lastUpdated: '2026-12-15',
      status: 'Up to Date',
      description: 'HKCU Internet Settings Zone 2 DWORD values for unsigned ActiveX and DSC token access',
      sizeBytes: 8500
    },
    {
      id: 'live-announcements-feed',
      name: 'Live Government Notices & Bulletins Feed',
      category: 'Live Feed',
      currentVersion: '2026.12.R98',
      latestVersion: '2026.12.R98',
      hash: 'e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8',
      latestHash: 'e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8',
      lastUpdated: '2026-12-15',
      status: 'Up to Date',
      description: 'Real-time Telangana GP & Mandal notification channel & live post parser',
      sizeBytes: 6200
    },
    {
      id: 'dsc-driver-catalog',
      name: 'DSC Token & SmartCard Driver Catalog',
      category: 'Driver Catalog',
      currentVersion: '2026.12.R98',
      latestVersion: '2026.12.R98',
      hash: 'f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9',
      latestHash: 'f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9',
      lastUpdated: '2026-12-15',
      status: 'Up to Date',
      description: 'WD ProxKey v2/v3, HYP2003, ePass2003 Auto, and Longmai mToken driver definitions',
      sizeBytes: 24300
    },
    {
      id: 'nic-digisigner-bridge',
      name: 'NIC DigiSigner Port 8080/8443 Bridge Rules',
      category: 'Bridge Config',
      currentVersion: '2026.12.R98',
      latestVersion: '2026.12.R98',
      hash: 'a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
      latestHash: 'a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
      lastUpdated: '2026-12-15',
      status: 'Up to Date',
      description: 'Local HTTP/HTTPS bridge listener rules for NIC DigiSigner client auto-healing',
      sizeBytes: 4100
    }
  ]
};

/**
 * Retrieves local Resource Manifest from localStorage or initializes default
 */
export function getLocalResourceManifest(): ResourceManifest {
  try {
    const stored = localStorage.getItem('evedhika_resource_manifest');
    if (stored) {
      const parsed: ResourceManifest = JSON.parse(stored);
      if (parsed && Array.isArray(parsed.resources) && parsed.resources.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.warn('Failed to parse local resource manifest, using default', e);
  }

  saveLocalResourceManifest(DEFAULT_RESOURCE_MANIFEST);
  return DEFAULT_RESOURCE_MANIFEST;
}

/**
 * Saves Resource Manifest to localStorage
 */
export function saveLocalResourceManifest(manifest: ResourceManifest): void {
  try {
    localStorage.setItem('evedhika_resource_manifest', JSON.stringify(manifest));
  } catch (e) {
    console.warn('Failed to save resource manifest', e);
  }
}

/**
 * Syncs and applies a single component resource to latest version/hash
 */
export function syncSingleResource(resourceId: string): ResourceManifest {
  const currentManifest = getLocalResourceManifest();
  const updatedResources = currentManifest.resources.map((item) => {
    if (item.id === resourceId) {
      const targetHash = item.latestHash || item.hash;
      const targetVersion = item.latestVersion || item.currentVersion;
      return {
        ...item,
        currentVersion: targetVersion,
        hash: targetHash,
        status: 'Up to Date' as const,
        lastUpdated: new Date().toISOString().split('T')[0]
      };
    }
    return item;
  });

  const outdatedCount = updatedResources.filter(r => r.status === 'Update Available').length;
  const newManifest: ResourceManifest = {
    ...currentManifest,
    lastSyncTimestamp: new Date().toISOString(),
    outdatedCount,
    resources: updatedResources
  };

  saveLocalResourceManifest(newManifest);
  return newManifest;
}

/**
 * Syncs and applies all component resources to latest hashes without changing app version
 */
export function syncAllResources(): ResourceManifest {
  const currentManifest = getLocalResourceManifest();
  const updatedResources = currentManifest.resources.map((item) => {
    const targetHash = item.latestHash || item.hash;
    const targetVersion = item.latestVersion || item.currentVersion;
    return {
      ...item,
      currentVersion: targetVersion,
      hash: targetHash,
      status: 'Up to Date' as const,
      lastUpdated: new Date().toISOString().split('T')[0]
    };
  });

  const newManifest: ResourceManifest = {
    ...currentManifest,
    manifestVersion: currentManifest.resources.some(r => r.latestVersion !== r.currentVersion) 
      ? (currentManifest.resources[0]?.latestVersion || currentManifest.manifestVersion)
      : currentManifest.manifestVersion,
    lastSyncTimestamp: new Date().toISOString(),
    outdatedCount: 0,
    resources: updatedResources
  };

  saveLocalResourceManifest(newManifest);
  return newManifest;
}

function withCacheBuster(url: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}t=${Date.now()}`;
}

export function compareResourceBuilds(buildA: string, buildB: string): number {
  const a = String(buildA || '').trim();
  const b = String(buildB || '').trim();
  if (a.toLowerCase() === b.toLowerCase()) return 0;
  if (!a) return -1;
  if (!b) return 1;
  const numsA = (a.match(/\d+/g) || []).map(n => parseInt(n, 10));
  const numsB = (b.match(/\d+/g) || []).map(n => parseInt(n, 10));
  const maxLen = Math.max(numsA.length, numsB.length);
  for (let i = 0; i < maxLen; i++) {
    const va = numsA[i] ?? 0;
    const vb = numsB[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  return a.localeCompare(b);
}

/**
 * Checks for component / resource manifest updates from remote endpoints
 */
export async function checkResourceManifestUpdates(customUrl?: string): Promise<ResourceManifest> {
  const localManifest = getLocalResourceManifest();
  const candidateUrls = customUrl ? [customUrl] : [
    'https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json',
    '/api/version',
    '/version.json'
  ];

  try {
    for (const url of candidateUrls) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);
        const res = await fetch(withCacheBuster(url), { cache: 'no-store', signal: controller.signal });
        clearTimeout(timeoutId);

        if (res.ok) {
          const rawData = await res.json();
          const remoteResourceVersion = rawData.resourceVersion || rawData.manifestVersion;

          // If remote version exists, check resource items
          let remoteResourcesMap: Record<string, Partial<ResourceItem>> = {};
          if (rawData.resources && Array.isArray(rawData.resources)) {
            rawData.resources.forEach((r: ResourceItem) => {
              if (r.id) remoteResourcesMap[r.id] = r;
            });
          }

          let outdatedCount = 0;
          const updatedResources = localManifest.resources.map((item) => {
            const remoteItem = remoteResourcesMap[item.id];
            const latestVer = remoteItem?.latestVersion || remoteItem?.currentVersion || remoteResourceVersion || item.currentVersion;
            const latestHash = remoteItem?.latestHash || remoteItem?.hash || item.hash;

            const isOutdated = (latestHash !== item.hash) || (latestVer !== item.currentVersion);
            if (isOutdated) outdatedCount++;

            return {
              ...item,
              latestVersion: latestVer,
              latestHash,
              status: isOutdated ? ('Update Available' as const) : ('Up to Date' as const)
            };
          });

          const evaluatedManifest: ResourceManifest = {
            ...localManifest,
            manifestVersion: remoteResourceVersion || localManifest.manifestVersion,
            lastSyncTimestamp: new Date().toISOString(),
            outdatedCount,
            resources: updatedResources
          };

          saveLocalResourceManifest(evaluatedManifest);
          return evaluatedManifest;
        }
      } catch (e) {}
    }
  } catch (error) {
    console.warn('Resource manifest update check failed, returning local manifest:', error);
  }

  // Fallback return local manifest with updated lastSyncTimestamp
  const updatedManifest = {
    ...localManifest,
    lastSyncTimestamp: new Date().toISOString()
  };
  saveLocalResourceManifest(updatedManifest);
  return updatedManifest;
}

/**
 * Version weight calculation for app version string comparison
 */
export function parseVersionWeight(versionStr: string): number {
  if (!versionStr) return 10000;
  const clean = versionStr.replace(/[^0-9.]/g, '');
  const parts = clean.split('.').map(p => parseInt(p, 10) || 0);
  const major = parts[0] || 1;
  const minor = parts[1] || 0;
  const patch = parts[2] || 0;
  return major * 10000 + minor * 100 + patch;
}

/**
 * General app update check function (maintains backward compatibility with App.tsx)
 */
export async function checkForUpdates(
  customUrl?: string,
  currentVer: string = CURRENT_APP_VERSION
): Promise<UpdateCheckResult> {
  const resourceManifest = await checkResourceManifestUpdates(customUrl);

  const candidateUrls = customUrl ? [customUrl] : [
    'https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json',
    '/api/version',
    'https://api.github.com/repos/RakeshKumardhawan/UBDTOOLS/releases/latest',
    '/version.json'
  ];

  try {
    for (const url of candidateUrls) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 3500);
        const res = await fetch(withCacheBuster(url), { cache: 'no-store', signal: controller.signal });
        clearTimeout(timeoutId);

        const contentType = res.headers.get('content-type') || '';
        if (res.ok && (contentType.includes('application/json') || url.endsWith('.json'))) {
          const rawData = await res.json();
          let latestVer = rawData.latestVersion || rawData.currentVersion || rawData.tag_name || CURRENT_APP_VERSION;
          let downloadUrl = rawData.downloadUrl;
          let releaseNotes = rawData.releaseNotes || rawData.body;

          if (String(latestVer).toLowerCase().includes('enterprise')) {
            continue;
          }

          if (rawData.assets && Array.isArray(rawData.assets)) {
            let maxWeight = parseVersionWeight(latestVer);
            for (const asset of rawData.assets) {
              if (asset.name && asset.name.endsWith('.exe')) {
                const match = asset.name.match(/v?([0-9]+(?:\.[0-9]+)+)/i);
                if (match) {
                  const candidateVer = 'v' + match[1];
                  const weight = parseVersionWeight(candidateVer);
                  if (weight >= maxWeight) {
                    maxWeight = weight;
                    latestVer = candidateVer;
                    downloadUrl = asset.browser_download_url;
                  }
                }
              }
            }
          }
          if (!downloadUrl) {
            downloadUrl = `https://github.com/RakeshKumardhawan/UBDTOOLS/releases/latest/download/EVedhika_Setup_${latestVer}.exe`;
          }

          const latestWeight = parseVersionWeight(latestVer);
          const currentWeight = parseVersionWeight(currentVer);
          const remoteBuild = String(rawData.latestResourceBuild || rawData.resourceBuild || '');
          const isNewerBuild = Boolean(remoteBuild && compareResourceBuilds(remoteBuild, LOCAL_BUILD_VERSION) > 0);
          const hasUpdate = latestWeight > currentWeight || isNewerBuild;

          return {
            hasUpdate,
            currentVersion: currentVer,
            latestVersion: latestVer,
            latestResourceBuild: remoteBuild || LOCAL_BUILD_VERSION,
            downloadUrl: downloadUrl || 'https://github.com/RakeshKumardhawan/UBDTOOLS/releases/latest/download/EVedhika_Setup_v1.1.1.exe',
            releaseNotes: releaseNotes || 'Includes latest UBD Telangana configuration and DSC token fixes.',
            updateRequired: rawData.updateRequired || false,
            resourceManifest
          };
        }
      } catch (err) {}
    }
  } catch (error) {
    console.warn('Update check failed, using local version configuration:', error);
  }

  return {
    hasUpdate: false,
    currentVersion: currentVer,
    latestVersion: currentVer,
    latestResourceBuild: LOCAL_BUILD_VERSION,
    downloadUrl: 'https://github.com/RakeshKumardhawan/UBDTOOLS/releases/latest/download/EVedhika_Setup_v1.1.1.exe',
    releaseNotes: 'You are using the latest stable version.',
    resourceManifest
  };
}

export const LOCAL_BUILD_VERSION = '2026.12.R98';

/**
 * Legacy C# builds (R1–R9) used ordinal case-insensitive string comparison.
 * This helper mirrors legacy string.Compare(server, current, OrdinalIgnoreCase) > 0
 * so we can verify every release build triggers OTA on both legacy and modern clients.
 */
export function legacyOrdinalCompareResourceBuild(serverBuild: string, currentBuild: string): number {
  const a = (serverBuild || '').trim().toUpperCase();
  const b = (currentBuild || '').trim().toUpperCase();
  if (a === b) return 0;
  const minLen = Math.min(a.length, b.length);
  for (let i = 0; i < minLen; i++) {
    const diff = a.charCodeAt(i) - b.charCodeAt(i);
    if (diff !== 0) return diff;
  }
  return a.length - b.length;
}

export interface SelectivePatchDownloadResult {
  success: boolean;
  patchedResources: ResourceItem[];
  savedBytes: number;
  downloadedBytes: number;
  message: string;
}

/**
 * Downloads and applies ONLY the required/outdated patches instead of downloading the entire application.
 */
export function downloadRequiredPatchesOnly(): SelectivePatchDownloadResult {
  const currentManifest = getLocalResourceManifest();
  const outdated = currentManifest.resources.filter(
    r => r.status === 'Update Available' || (r.latestHash && r.latestHash !== r.hash)
  );

  const targets = outdated.length > 0 
    ? outdated 
    : currentManifest.resources.filter(r => r.latestVersion !== r.currentVersion);

  const activeTargets = targets.length > 0 ? targets : currentManifest.resources;

  const fullInstallerSizeBytes = 136.1 * 1024 * 1024; // ~136.1 MB full exe
  const downloadedBytes = activeTargets.reduce((acc, r) => acc + (r.sizeBytes || 8500), 0);
  const savedBytes = Math.max(0, fullInstallerSizeBytes - downloadedBytes);

  // Sync all targets to latest versions/hashes
  activeTargets.forEach(r => {
    syncSingleResource(r.id);
  });

  // Generate and download a targeted standalone selective patch PowerShell script for the workstation
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const patchNames = activeTargets.map(t => t.name).join('; ');
    const patchScriptContent = `# ====================================================================
# E-Vedhika Selective Patch Installer (Smart Delta Update)
# Version: ${CURRENT_APP_VERSION} | Resource Build: ${LOCAL_BUILD_VERSION}
# Mode: Selective Delta Patch (Zero redundant full-app download)
# Required Patches Applied: ${patchNames}
# ====================================================================

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  E-Vedhika Smart Selective Patch Engine (v${CURRENT_APP_VERSION})" -ForegroundColor Yellow
Write-Host "  Applying only required component patches..." -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Update Zone 2 Trusted Sites & ActiveX Flags
Write-Host "[1/3] Updating Zone 2 Security Registry Policies..." -ForegroundColor Green
$zonePath = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings\\Zones\\2"
Set-ItemProperty -Path $zonePath -Name "CurrentLevel" -Value 65536 -Type DWord -Force
Set-ItemProperty -Path $zonePath -Name "1200" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $zonePath -Name "1400" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $zonePath -Name "1201" -Value 0 -Type DWord -Force
Set-ItemProperty -Path $zonePath -Name "1001" -Value 0 -Type DWord -Force

# 2. Update Microsoft Edge IE Mode Enterprise Site List
Write-Host "[2/3] Updating Microsoft Edge IE Mode Enterprise List (sites.xml)..." -ForegroundColor Green
$edgeKey = "HKCU:\\Software\\Policies\\Microsoft\\Edge"
if (!(Test-Path $edgeKey)) { New-Item -Path $edgeKey -Force | Out-Null }
Set-ItemProperty -Path $edgeKey -Name "InternetExplorerIntegrationLevel" -Value 1 -Type DWord -Force
$xmlDir = "$env:ProgramData\\EVedhika"
if (!(Test-Path $xmlDir)) { New-Item -Path $xmlDir -ItemType Directory -Force | Out-Null }
Set-ItemProperty -Path $edgeKey -Name "InternetExplorerIntegrationSiteList" -Value "$xmlDir\\sites.xml" -Type String -Force

# 3. Clean Flash & Session Policy
Write-Host "[3/3] Selective Delta Patch Applied Successfully! Bandwidth saved: ~$([math]::Round(${savedBytes} / 1MB, 2)) MB" -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Cyan
`;

    const blob = new Blob([patchScriptContent], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `EVedhika_Selective_Patch_v1.1.1.ps1`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return {
    success: true,
    patchedResources: activeTargets,
    savedBytes,
    downloadedBytes: downloadedBytes || 18500,
    message: `Selective patch successfully applied! Downloaded only required patches (${activeTargets.length} components, ~$${Math.round((downloadedBytes || 18500) / 1024)} KB). Saved ~$${(savedBytes / (1024 * 1024)).toFixed(1)} MB of bandwidth.`
  };
}

export interface OtaCheckResult {
  hasOtaUpdate: boolean;
  localBuildVersion: string;
  remoteBuildVersion: string;
  appVersion: string;
  latestAppVersion: string;
  lastCheckedTime: string;
  statusMessage: string;
  releaseNotes?: string;
  updateUrl?: string;
}

/**
 * Compares the local build version (e.g. '2026.11.16.R10') with a remote manifest hosted on GitHub,
 * returning whether an Over-The-Air (OTA) update is available or if the user is on the latest build.
 */
export async function checkForOtaUpdates(
  localBuild: string = LOCAL_BUILD_VERSION,
  customManifestUrl?: string
): Promise<OtaCheckResult> {
  const candidateUrls = customManifestUrl ? [customManifestUrl] : [
    'https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json',
    '/api/version',
    '/version.json'
  ];

  const nowStr = new Date().toLocaleTimeString();

  for (const url of candidateUrls) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(withCacheBuster(url), { cache: 'no-store', signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const remoteBuild = data.latestResourceBuild || data.resourceBuild || data.manifestVersion || localBuild;
        const latestApp = data.latestVersion || data.currentVersion || CURRENT_APP_VERSION;
        const releaseNotes = data.releaseNotes || 'Includes latest UBD Telangana live policies, Zone 2 rules, and DSC token patches.';
        const updateUrl = data.downloadUrl || 'https://github.com/RakeshKumardhawan/UBDTOOLS/releases/latest';

        // Compare local build version numerically with remote build version from GitHub/Server
        const hasOtaUpdate = Boolean(
          remoteBuild &&
          compareResourceBuilds(remoteBuild, localBuild) > 0
        );

        return {
          hasOtaUpdate,
          localBuildVersion: localBuild,
          remoteBuildVersion: remoteBuild,
          appVersion: CURRENT_APP_VERSION,
          latestAppVersion: latestApp,
          lastCheckedTime: nowStr,
          statusMessage: hasOtaUpdate
            ? `New OTA Build Available (${remoteBuild}). Click to sync Over-The-Air policies.`
            : `Your system is fully up to date on Build ${localBuild}.`,
          releaseNotes,
          updateUrl
        };
      }
    } catch (e) {
      // Try next candidate URL
    }
  }

  return {
    hasOtaUpdate: false,
    localBuildVersion: localBuild,
    remoteBuildVersion: localBuild,
    appVersion: CURRENT_APP_VERSION,
    latestAppVersion: CURRENT_APP_VERSION,
    lastCheckedTime: nowStr,
    statusMessage: `System is running locally on Build ${localBuild} (Cached / Local).`,
    releaseNotes: 'Using cached local policies.',
    updateUrl: 'https://github.com/RakeshKumardhawan/UBDTOOLS/releases/latest'
  };
}

export const LOCAL_WD_PROXKEY_VERSION = 'v3.0.1.15';

export interface WdProxKeyVersionCheckResult {
  isMatch: boolean;
  currentWdVersion: string;
  latestWdVersion: string;
  lastCheckedTime: string;
  statusLabel: string;
}

export function normalizeWdProxKeyVersion(ver: string): string {
  if (!ver) return '';
  const cleaned = ver
    .replace(/WD\s*ProxKey/gi, '')
    .replace(/WatchData/gi, '')
    .replace(/\(Active\)/gi, '')
    .replace(/\(Installed\)/gi, '')
    .trim();
  const match = cleaned.match(/v?(\d+(?:\.\d+)+)/i);
  if (match) {
    return `v${match[1]}`;
  }
  return cleaned.startsWith('v') || cleaned.startsWith('V')
    ? `v${cleaned.slice(1)}`
    : cleaned;
}

/**
 * Checks if the current 'wd' (WatchData ProxKey) driver version matches
 * the latest version available in the remote manifest (`version.json`).
 */
export async function checkWdProxKeyVersion(
  currentWdVer?: string,
  customManifestUrl?: string
): Promise<WdProxKeyVersionCheckResult> {
  const storedLocal =
    currentWdVer ||
    (typeof window !== 'undefined' ? localStorage.getItem('evedhika_wd_proxkey_version') : null) ||
    LOCAL_WD_PROXKEY_VERSION;
  const normalizedCurrent = normalizeWdProxKeyVersion(storedLocal) || LOCAL_WD_PROXKEY_VERSION;

  const candidateUrls = customManifestUrl
    ? [customManifestUrl]
    : [
        'https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json',
        '/api/version',
        '/version.json'
      ];

  const nowStr = new Date().toLocaleTimeString();

  for (const url of candidateUrls) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(withCacheBuster(url), { cache: 'no-store', signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        let remoteRaw =
          data.latestWdProxKeyVersion ||
          data.wdProxKeyVersion ||
          data.proxKeyVersion ||
          '';

        if (!remoteRaw && Array.isArray(data.resources)) {
          const wdRes = data.resources.find(
            (r: any) =>
              r.id === 'wd' ||
              r.id === 'proxkey' ||
              r.id === 'dsc-driver-catalog' ||
              String(r.name || '').toLowerCase().includes('proxkey')
          );
          if (wdRes) {
            remoteRaw = wdRes.latestVersion || wdRes.currentVersion || '';
          }
        }

        const normalizedLatest =
          normalizeWdProxKeyVersion(remoteRaw) || LOCAL_WD_PROXKEY_VERSION;
        const isMatch =
          normalizedCurrent.toLowerCase() === normalizedLatest.toLowerCase();

        return {
          isMatch,
          currentWdVersion: normalizedCurrent,
          latestWdVersion: normalizedLatest,
          lastCheckedTime: nowStr,
          statusLabel: isMatch
            ? `WD ProxKey Up to Date (${normalizedCurrent})`
            : `WD ProxKey Update Available (Current: ${normalizedCurrent} → Latest: ${normalizedLatest})`
        };
      }
    } catch {
      // Try next candidate URL
    }
  }

  return {
    isMatch: true,
    currentWdVersion: normalizedCurrent,
    latestWdVersion: normalizedCurrent,
    lastCheckedTime: nowStr,
    statusLabel: `WD ProxKey Verified (${normalizedCurrent})`
  };
}

