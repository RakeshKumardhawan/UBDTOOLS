using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using Microsoft.Win32;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public enum FipsDriverProfile
    {
        Unknown = 0,
        Fips140_2 = 1,
        Fips140_3 = 2
    }

    public class DualFipsVaultStatus
    {
        public bool HasFips140_2 { get; set; }
        public bool HasFips140_3 { get; set; }
        public FipsDriverProfile ActiveProfile { get; set; }
        public FipsDriverProfile DetectedSystemDriver { get; set; }
        public string Fips140_2Meta { get; set; }
        public string Fips140_3Meta { get; set; }
        public bool AutoSwitchEnabled { get; set; }
        public string LastDetectedAtr { get; set; }
        public string LastDetectedReader { get; set; }
        public string SummaryLine { get; set; }
        public int StoredAppPacksCount { get; set; }
    }

    public class HardwareTokenProbeResult
    {
        public bool ReaderPresent { get; set; }
        public bool CardInserted { get; set; }
        public string ReaderName { get; set; }
        public string AtrHex { get; set; }
        public FipsDriverProfile PredictedProfile { get; set; }
        public int LiveCertCount { get; set; }
        public bool NeedsAlternateDriverFallback { get; set; }
    }

    /// <summary>
    /// Zero-Uninstall Dual-FIPS (140-2 <-> 140-3) Driver Vault, Dynamic DLL Harvester & Auto-Switcher.
    /// Eliminates repeatedly uninstalling FIPS 140-2 and reinstalling FIPS 140-3 (and vice versa)
    /// by dynamically harvesting system DLLs + Registry snapshots into portable .evfips packs stored inside the app
    /// and hot-swapping them in ~1-2 seconds.
    /// </summary>
    public static class DualFipsDriverVaultEngine
    {
        private static readonly object _syncLock = new object();
        private static readonly string VaultRoot = @"C:\ProgramData\EVedhika\DualFipsVault";
        private static readonly string Vault140_2Dir = Path.Combine(VaultRoot, "FIPS_140_2");
        private static readonly string Vault140_3Dir = Path.Combine(VaultRoot, "FIPS_140_3");
        private static readonly string LocalPacksDir = Path.Combine(VaultRoot, "Packs");
        private static readonly string ActiveModeFile = Path.Combine(VaultRoot, "active_mode.txt");
        private static readonly string AutoSwitchFlagFile = Path.Combine(VaultRoot, "autoswitch.txt");

        private static readonly byte[] PackMagic = Encoding.ASCII.GetBytes("EVFIPS1\0");

        private static readonly string[] ServerBaseUrls = new string[]
        {
            "https://ais-pre-a4f3swnj3idossrn6dk4cm-585783354343.asia-southeast1.run.app",
            "https://www.e-vedhika.in",
            "https://ubdtools.rakeshkumardhawan123.workers.dev"
        };

        private static DateTime _lastAutoFallbackUtc = DateTime.MinValue;
        private static string _lastAutoFallbackKey = "";

        private static readonly string[] KnownDriverDlls = new string[]
        {
            // Feitian / HyperPKI / ePass2003 / EnterSafe / Verasys
            "eps2003csp11.dll",
            "eps2003csp11_v2.dll",
            "ePass2003KSP.dll",
            "HyperPKICSP.dll",
            "HYP2003PKCS11.dll",
            "HYP2003KSP.dll",
            "ngp11v211.dll",
            "ShuttleCsp11_3003.dll",
            "entersafe.dll",
            // Watchdata PROXKey
            "wdscsp.dll",
            "wdpkcs.dll",
            "wdcsp_3.dll",
            "wdpkcssm.dll",
            "watchdata_csp.dll",
            "WDCertM.dll",
            "wdsafe.dll",
            // Longmai mToken
            "mTokenCSP.dll",
            "cryptoida_pkcs11.dll",
            "gm3000_pkcs11.dll",
            "LongmaiKSP.dll",
            // TrustKey / SafeNet / Gemalto / Aladdin / Moserbaer
            "TKPKCS11.dll",
            "TrustKeyCSP.dll",
            "TrustKeyKSP.dll",
            "eTPKCS11.dll",
            "eToken.dll",
            "IDPrimePKCS11.dll",
            "asepkcs.dll",
            "mbp11.dll"
        };

        private static readonly string[] KnownProgramSubDirs = new string[]
        {
            "HyperPKI",
            "ePass2003",
            "EnterSafe",
            "Watchdata",
            "WD_PROXKey",
            "Longmai",
            "mToken",
            "TrustKey",
            "SafeNet",
            "Gemalto",
            "Aladdin"
        };

        private static readonly string[] VendorTrayProcesses = new string[]
        {
            "HYP2003",
            "ePass2003",
            "ePass2003_TokenManager",
            "WD_PROXKey",
            "Watchdata",
            "ProxKey",
            "wdToken",
            "mToken",
            "TrustKey",
            "CertMonitor",
            "TokenManager"
        };

        [DllImport("winscard.dll", CharSet = CharSet.Unicode)]
        private static extern int SCardEstablishContext(uint dwScope, IntPtr pvReserved1, IntPtr pvReserved2, out IntPtr phContext);

        [DllImport("winscard.dll", CharSet = CharSet.Unicode)]
        private static extern int SCardListReaders(IntPtr hContext, string mszGroups, char[] mszReaders, ref int pcchReaders);

        [DllImport("winscard.dll", CharSet = CharSet.Unicode)]
        private static extern int SCardConnect(IntPtr hContext, string szReader, uint dwShareMode, uint dwPreferredProtocols, out IntPtr phCard, out uint pdwActiveProtocol);

        [DllImport("winscard.dll")]
        private static extern int SCardGetAttrib(IntPtr hCard, uint dwAttrId, byte[] pbAttr, ref int pcbAttrLen);

        [DllImport("winscard.dll")]
        private static extern int SCardDisconnect(IntPtr hCard, uint dwDisposition);

        [DllImport("winscard.dll")]
        private static extern int SCardReleaseContext(IntPtr hContext);

        private const uint SCARD_SCOPE_USER = 0;
        private const uint SCARD_SCOPE_SYSTEM = 2;
        private const uint SCARD_SHARE_SHARED = 2;
        private const uint SCARD_SHARE_DIRECT = 3;
        private const uint SCARD_PROTOCOL_T0 = 1;
        private const uint SCARD_PROTOCOL_T1 = 2;
        private const uint SCARD_LEAVE_CARD = 0;
        private const uint SCARD_ATTR_ATR_STRING = 0x00090303;

        public static string GetProfileLabel(FipsDriverProfile profile)
        {
            switch (profile)
            {
                case FipsDriverProfile.Fips140_2: return "FIPS 140-2";
                case FipsDriverProfile.Fips140_3: return "FIPS 140-3";
                default: return "Auto / Standard";
            }
        }

        private static string GetVaultDir(FipsDriverProfile profile)
        {
            if (profile == FipsDriverProfile.Fips140_2) return Vault140_2Dir;
            if (profile == FipsDriverProfile.Fips140_3) return Vault140_3Dir;
            return null;
        }

        public static bool IsAutoSwitchEnabled()
        {
            // One-Click All Solution: Automatic Pre-21-Sep (140-2) <-> Post-21-Sep (140-3) adaptation is ALWAYS active.
            return true;
        }

        public static void SetAutoSwitchEnabled(bool enabled)
        {
            try
            {
                Directory.CreateDirectory(VaultRoot);
                File.WriteAllText(AutoSwitchFlagFile, enabled ? "ON" : "OFF");
            }
            catch { }
        }

        public static FipsDriverProfile GetActiveProfile()
        {
            try
            {
                if (File.Exists(ActiveModeFile))
                {
                    string val = File.ReadAllText(ActiveModeFile).Trim();
                    if (string.Equals(val, "FIPS_140_2", StringComparison.OrdinalIgnoreCase)) return FipsDriverProfile.Fips140_2;
                    if (string.Equals(val, "FIPS_140_3", StringComparison.OrdinalIgnoreCase)) return FipsDriverProfile.Fips140_3;
                }
            }
            catch { }
            return DetectInstalledDriverFipsGeneration();
        }

        private static void GetSystemDirs(out string sys64Disk, out string sys64Reg, out string sys32Dir, out string pf64, out string pf32)
        {
            string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            bool is64Os = Environment.Is64BitOperatingSystem;
            sys64Reg = Path.Combine(winDir, "System32");
            sys64Disk = (is64Os && !Environment.Is64BitProcess) ? Path.Combine(winDir, "Sysnative") : sys64Reg;
            sys32Dir = is64Os ? Path.Combine(winDir, "SysWOW64") : Environment.SystemDirectory;
            pf64 = (is64Os && !Environment.Is64BitProcess)
                ? (Environment.GetEnvironmentVariable("ProgramW6432") ?? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles))
                : Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            pf32 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            if (string.IsNullOrEmpty(pf32)) pf32 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        }

        /// <summary>
        /// Inspects currently installed DLLs (version, product description, KSP presence) and Uninstall names
        /// to classify whether the currently active middleware on Windows is FIPS 140-2 or FIPS 140-3.
        /// </summary>
        public static FipsDriverProfile DetectInstalledDriverFipsGeneration()
        {
            try
            {
                string sys64Disk, sys64Reg, sys32Dir, pf64, pf32;
                GetSystemDirs(out sys64Disk, out sys64Reg, out sys32Dir, out pf64, out pf32);

                // 1. Direct FIPS 140-3 KSP / Token 3.0 DLL markers
                string[] fips3KspMarkers = { "ePass2003KSP.dll", "HYP2003KSP.dll", "LongmaiKSP.dll", "TrustKeyKSP.dll", "wdcsp_3.dll", "mTokenCSP.dll" };
                foreach (var dll in fips3KspMarkers)
                {
                    if (File.Exists(Path.Combine(sys32Dir, dll)) || File.Exists(Path.Combine(sys64Disk, dll)))
                    {
                        return FipsDriverProfile.Fips140_3;
                    }
                }

                // 2. Inspect FileVersionInfo of primary middleware DLLs
                string[] inspectDlls = { "eps2003csp11.dll", "HYP2003PKCS11.dll", "wdscsp.dll", "wdpkcs.dll", "TKPKCS11.dll", "TrustKeyCSP.dll" };
                foreach (var dll in inspectDlls)
                {
                    string[] paths = { Path.Combine(sys32Dir, dll), Path.Combine(sys64Disk, dll) };
                    foreach (var p in paths)
                    {
                        if (!File.Exists(p)) continue;
                        try
                        {
                            var fvi = FileVersionInfo.GetVersionInfo(p);
                            string combined = $"{fvi.ProductName} {fvi.FileDescription} {fvi.ProductVersion} {fvi.FileVersion} {fvi.Comments}".ToUpperInvariant();
                            if (combined.Contains("140-3") || combined.Contains("FIPS 3") || combined.Contains("LEVEL 3") || combined.Contains("TOKEN 3"))
                                return FipsDriverProfile.Fips140_3;
                            if (combined.Contains("140-2") || combined.Contains("LEVEL 2"))
                                return FipsDriverProfile.Fips140_2;

                            // FileVersion numeric heuristic for HYP2003 / ePass2003 / Watchdata
                            if (dll.Equals("eps2003csp11.dll", StringComparison.OrdinalIgnoreCase) ||
                                dll.Equals("HYP2003PKCS11.dll", StringComparison.OrdinalIgnoreCase))
                            {
                                if (fvi.FileMajorPart >= 2 || combined.Contains("2023") || combined.Contains("2024") || combined.Contains("2025") || combined.Contains("2026"))
                                    return FipsDriverProfile.Fips140_3;
                                if (fvi.FileMajorPart == 1)
                                    return FipsDriverProfile.Fips140_2;
                            }
                            if (dll.Equals("wdscsp.dll", StringComparison.OrdinalIgnoreCase) ||
                                dll.Equals("wdpkcs.dll", StringComparison.OrdinalIgnoreCase))
                            {
                                if (fvi.FileMajorPart >= 7 || (fvi.FileMajorPart == 3 && fvi.FileMinorPart >= 0) || combined.Contains("V3"))
                                    return FipsDriverProfile.Fips140_3;
                                if (fvi.FileMajorPart == 2 || fvi.FileMajorPart == 1 || fvi.FileMajorPart == 6)
                                    return FipsDriverProfile.Fips140_2;
                            }
                        }
                        catch { }
                    }
                }

                // 3. Check Uninstall display names
                var views = Environment.Is64BitOperatingSystem
                    ? new[] { RegistryView.Registry64, RegistryView.Registry32 }
                    : new[] { RegistryView.Registry32 };
                foreach (var view in views)
                {
                    try
                    {
                        using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
                        using (var uninst = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"))
                        {
                            if (uninst == null) continue;
                            foreach (var sub in uninst.GetSubKeyNames())
                            {
                                using (var sk = uninst.OpenSubKey(sub))
                                {
                                    string dn = (sk?.GetValue("DisplayName") as string ?? "").ToUpperInvariant();
                                    if (string.IsNullOrEmpty(dn)) continue;
                                    if (!(dn.Contains("HYP2003") || dn.Contains("EPASS2003") || dn.Contains("PROXKEY") || dn.Contains("WATCHDATA") || dn.Contains("HYPERPKI") || dn.Contains("MTOKEN") || dn.Contains("TRUSTKEY") || dn.Contains("ETOKEN") || dn.Contains("SAFENET")))
                                        continue;
                                    if (dn.Contains("140-3") || dn.Contains("HYP2003") || dn.Contains("V3") || dn.Contains("3.0"))
                                        return FipsDriverProfile.Fips140_3;
                                    if (dn.Contains("140-2") || dn.Contains("V2") || dn.Contains("V1"))
                                        return FipsDriverProfile.Fips140_2;
                                }
                            }
                        }
                    }
                    catch { }
                }
            }
            catch { }
            return FipsDriverProfile.Unknown;
        }

        public static bool IsVaultSlotPopulated(FipsDriverProfile profile)
        {
            string dir = GetVaultDir(profile);
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return false;
            try
            {
                string wow = Path.Combine(dir, "syswow64");
                string sys = Path.Combine(dir, "sys32");
                int count = 0;
                if (Directory.Exists(wow)) count += Directory.GetFiles(wow, "*.dll").Length;
                if (Directory.Exists(sys)) count += Directory.GetFiles(sys, "*.dll").Length;
                return count > 0;
            }
            catch { return false; }
        }

        public static string GetAppPacksDirectory()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory ?? "";
            return Path.Combine(baseDir, "DualFipsPacks");
        }

        public static string GetPackFileName(FipsDriverProfile profile)
        {
            return profile == FipsDriverProfile.Fips140_2 ? "FIPS_140_2.evfips" : "FIPS_140_3.evfips";
        }

        public static int CountStoredPacksInAppAndVault()
        {
            int count = 0;
            try
            {
                foreach (var p in new[] { FipsDriverProfile.Fips140_2, FipsDriverProfile.Fips140_3 })
                {
                    string fileName = GetPackFileName(p);
                    string pfmsSub = p == FipsDriverProfile.Fips140_2 ? "05_FIPS_140_2_Pre21Sep" : "06_FIPS_140_3_Post22Sep";
                    string baseDir = AppDomain.CurrentDomain.BaseDirectory ?? "";
                    if (File.Exists(Path.Combine(GetAppPacksDirectory(), fileName)) ||
                        File.Exists(Path.Combine(baseDir, "Payload", "DualFips", fileName)) ||
                        File.Exists(Path.Combine(baseDir, "Payload_eGramSwaraj_PFMS", pfmsSub, fileName)) ||
                        File.Exists(Path.Combine(LocalPacksDir, fileName)))
                    {
                        count++;
                    }
                }
            }
            catch { }
            return count;
        }

        public static DualFipsVaultStatus GetStatus()
        {
            var probe = ProbeConnectedHardwareToken();
            var detected = DetectInstalledDriverFipsGeneration();
            var active = GetActiveProfile();
            bool has2 = IsVaultSlotPopulated(FipsDriverProfile.Fips140_2);
            bool has3 = IsVaultSlotPopulated(FipsDriverProfile.Fips140_3);
            bool autoOn = IsAutoSwitchEnabled();
            int packs = CountStoredPacksInAppAndVault();

            string meta2 = ReadMetaSummary(Vault140_2Dir);
            string meta3 = ReadMetaSummary(Vault140_3Dir);

            string summary = string.Format(
                "Active: {0} | 140-2 Vault: {1} | 140-3 Vault: {2} | App Packs: {3}/2 | Auto-Switch: {4}",
                GetProfileLabel(active),
                has2 ? "Ready" : "Not Saved",
                has3 ? "Ready" : "Not Saved",
                packs,
                autoOn ? "ON" : "OFF");

            return new DualFipsVaultStatus
            {
                HasFips140_2 = has2,
                HasFips140_3 = has3,
                ActiveProfile = active,
                DetectedSystemDriver = detected,
                Fips140_2Meta = meta2,
                Fips140_3Meta = meta3,
                AutoSwitchEnabled = autoOn,
                LastDetectedAtr = probe.AtrHex,
                LastDetectedReader = probe.ReaderName,
                SummaryLine = summary,
                StoredAppPacksCount = packs
            };
        }

        private static string ReadMetaSummary(string vaultDir)
        {
            try
            {
                string metaFile = Path.Combine(vaultDir, "meta.txt");
                if (!File.Exists(metaFile)) return "Not captured yet";
                foreach (var line in File.ReadAllLines(metaFile))
                {
                    if (line.StartsWith("Summary=", StringComparison.OrdinalIgnoreCase))
                        return line.Substring("Summary=".Length).Trim();
                }
            }
            catch { }
            return "Captured";
        }

        /// <summary>
        /// Automatically loads any .evfips driver packs stored inside the application folder
        /// (&lt;AppDir&gt;\Payload\DualFips or &lt;AppDir&gt;\DualFipsPacks) or local cache into DualFipsVault,
        /// AND captures the currently installed driver on this PC into its Vault + App Pack slot.
        /// </summary>
        public static void EnsureCurrentDriverAutoVaulted(Action<string> logCallback = null)
        {
            try
            {
                AutoImportBundledAndStoredPacks(logCallback);

                var detected = DetectInstalledDriverFipsGeneration();
                if (detected == FipsDriverProfile.Unknown) return;
                if (!IsVaultSlotPopulated(detected))
                {
                    CaptureCurrentDriverToVault(detected, logCallback, false);
                }
            }
            catch { }
        }

        private static bool DirectoryContainsDriverInstallers(string dir)
        {
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return false;
            try
            {
                if (Directory.GetFiles(dir, "*.exe", SearchOption.AllDirectories).Length > 0) return true;
                if (Directory.GetFiles(dir, "*.msi", SearchOption.AllDirectories).Length > 0) return true;
                foreach (var inf in Directory.GetFiles(dir, "*.inf", SearchOption.AllDirectories))
                {
                    if (!Path.GetFileName(inf).Equals("Autorun.inf", StringComparison.OrdinalIgnoreCase)) return true;
                }
            }
            catch { }
            return false;
        }

        /// <summary>
        /// ONE-CLICK ALL SOLUTION:
        /// Automatically provisions BOTH Pre-21-Sep (FIPS 140-2) and Post-21-Sep (FIPS 140-3) drivers
        /// into the Dual-FIPS Vault (isolating each during install so neither overwrites the other),
        /// installs any custom drop-in drivers (.exe/.msi/.inf), and activates the right profile for any connected USB token.
        /// Works identically for both UBD and eGramSwaraj with zero manual switching.
        /// </summary>
        public static void AutoProvisionDualFipsAndCustomDrivers(Action<string> logCallback = null)
        {
            try
            {
                logCallback?.Invoke("[1-CLICK DUAL-FIPS] Syncing Pre-21-Sep (140-2), Post-21-Sep (140-3) & Custom Drivers...");
                EnsureCurrentDriverAutoVaulted(logCallback);

                string baseDir = AppDomain.CurrentDomain.BaseDirectory ?? "";
                string installersDir = DriverInstaller.GetInstallersFolderPath();
                var executedSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                // 1. Pre-21-Sep (FIPS 140-2) auto-install & vault capture if not vaulted yet
                if (!IsVaultSlotPopulated(FipsDriverProfile.Fips140_2))
                {
                    string[] preDirs = new[]
                    {
                        Path.Combine(baseDir, "Payload_eGramSwaraj_PFMS", "05_FIPS_140_2_Pre21Sep"),
                        Path.Combine(baseDir, "Payload_eGramSwaraj_PFMS", "Pre21Sep"),
                        Path.Combine(baseDir, "Payload", "Pre21Sep"),
                        Path.Combine(baseDir, "Payload", "FIPS_140_2"),
                        Path.Combine(installersDir, "Pre21Sep")
                    };

                    bool ranPre = false;
                    var cur = DetectInstalledDriverFipsGeneration();
                    foreach (var d in preDirs)
                    {
                        if (!DirectoryContainsDriverInstallers(d)) continue;
                        if (!ranPre && cur == FipsDriverProfile.Fips140_3)
                        {
                            PrepareForSecondDriverWithoutUninstall(FipsDriverProfile.Fips140_3, logCallback);
                        }
                        if (DriverInstaller.InstallDriversInDirectory(d, executedSet, logCallback, true) > 0)
                            ranPre = true;
                    }

                    if (ranPre)
                    {
                        DriverInstaller.RegisterSmartCardAndCspProviders();
                        CaptureCurrentDriverToVault(FipsDriverProfile.Fips140_2, logCallback, true);
                    }
                }

                // 2. Post-21-Sep (FIPS 140-3) auto-install & vault capture without uninstalling 140-2
                if (!IsVaultSlotPopulated(FipsDriverProfile.Fips140_3))
                {
                    string[] postDirs = new[]
                    {
                        Path.Combine(baseDir, "Payload_eGramSwaraj_PFMS", "06_FIPS_140_3_Post22Sep"),
                        Path.Combine(baseDir, "Payload_eGramSwaraj_PFMS", "Post22Sep"),
                        Path.Combine(baseDir, "Payload", "Post22Sep"),
                        Path.Combine(baseDir, "Payload", "FIPS_140_3"),
                        Path.Combine(baseDir, "Payload", "HYP2003"),
                        Path.Combine(installersDir, "Post22Sep")
                    };

                    bool ranPost = false;
                    var cur = DetectInstalledDriverFipsGeneration();
                    foreach (var d in postDirs)
                    {
                        if (!DirectoryContainsDriverInstallers(d)) continue;
                        if (!ranPost && (cur == FipsDriverProfile.Fips140_2 || IsVaultSlotPopulated(FipsDriverProfile.Fips140_2)))
                        {
                            PrepareForSecondDriverWithoutUninstall(FipsDriverProfile.Fips140_2, logCallback);
                        }
                        if (DriverInstaller.InstallDriversInDirectory(d, executedSet, logCallback, true) > 0)
                            ranPost = true;
                    }

                    if (ranPost)
                    {
                        DriverInstaller.RegisterSmartCardAndCspProviders();
                        CaptureCurrentDriverToVault(FipsDriverProfile.Fips140_3, logCallback, true);
                    }
                }

                // 3. Always apply any extra custom drop-in token drivers placed by the user
                DriverInstaller.InstallAnyCustomTokenDriversInPayload(logCallback);

                // 4. Auto-match connected USB token right now (if inserted)
                EvaluateAndAutoSwitchIfNeeded(logCallback);
            }
            catch (Exception ex)
            {
                logCallback?.Invoke("[1-CLICK DUAL-FIPS WARN] Auto-provision notice: " + ex.Message);
            }
        }

        public static void AutoImportBundledAndStoredPacks(Action<string> logCallback = null)
        {
            try
            {
                string baseDir = AppDomain.CurrentDomain.BaseDirectory ?? "";
                string[] searchDirs = new[]
                {
                    Path.Combine(baseDir, "Payload_eGramSwaraj_PFMS"),
                    Path.Combine(baseDir, "Payload", "DualFips"),
                    Path.Combine(baseDir, "Payload"),
                    GetAppPacksDirectory(),
                    LocalPacksDir
                };

                foreach (var profile in new[] { FipsDriverProfile.Fips140_2, FipsDriverProfile.Fips140_3 })
                {
                    if (IsVaultSlotPopulated(profile)) continue;

                    string packFile = GetPackFileName(profile);
                    string folderName = profile == FipsDriverProfile.Fips140_2 ? "FIPS_140_2" : "FIPS_140_3";
                    string pfmsSubName = profile == FipsDriverProfile.Fips140_2 ? "05_FIPS_140_2_Pre21Sep" : "06_FIPS_140_3_Post22Sep";
                    string shortSubName = profile == FipsDriverProfile.Fips140_2 ? "Pre21Sep" : "Post22Sep";

                    foreach (var dir in searchDirs)
                    {
                        if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) continue;

                        string[] packCandidates = new[]
                        {
                            Path.Combine(dir, packFile),
                            Path.Combine(dir, pfmsSubName, packFile),
                            Path.Combine(dir, shortSubName, packFile)
                        };
                        bool importedFromPack = false;
                        foreach (var candidatePack in packCandidates)
                        {
                            if (File.Exists(candidatePack) && ImportPackFromFile(candidatePack, profile, logCallback))
                            {
                                logCallback?.Invoke($"[DUAL-FIPS] Auto-loaded stored {GetProfileLabel(profile)} pack from app storage.");
                                importedFromPack = true;
                                break;
                            }
                        }
                        if (importedFromPack) break;

                        string[] folderCandidates = new[]
                        {
                            Path.Combine(dir, folderName),
                            Path.Combine(dir, pfmsSubName),
                            Path.Combine(dir, shortSubName)
                        };
                        bool importedFromFolder = false;
                        foreach (var candidateFolder in folderCandidates)
                        {
                            if (!Directory.Exists(candidateFolder)) continue;
                            if (Directory.Exists(Path.Combine(candidateFolder, "syswow64")) || Directory.Exists(Path.Combine(candidateFolder, "sys32")))
                            {
                                string targetVault = GetVaultDir(profile);
                                CopyDirectoryIfExists(candidateFolder, targetVault);
                                if (IsVaultSlotPopulated(profile))
                                {
                                    BuildAndStorePackForProfile(profile, logCallback);
                                    logCallback?.Invoke($"[DUAL-FIPS] Auto-loaded bundled {GetProfileLabel(profile)} folder from app.");
                                    importedFromFolder = true;
                                    break;
                                }
                            }
                            else
                            {
                                // Harvest any loose .dll files placed directly into 05_FIPS_140_2_Pre21Sep / 06_FIPS_140_3_Post22Sep
                                var looseDlls = Directory.GetFiles(candidateFolder, "*.dll", SearchOption.AllDirectories);
                                if (looseDlls.Length > 0)
                                {
                                    string targetVault = GetVaultDir(profile);
                                    string sys32Out = Path.Combine(targetVault, "sys32");
                                    string sysWowOut = Path.Combine(targetVault, "syswow64");
                                    Directory.CreateDirectory(sys32Out);
                                    Directory.CreateDirectory(sysWowOut);
                                    foreach (var dll in looseDlls)
                                    {
                                        string fn = Path.GetFileName(dll);
                                        if (IsGenericSystemDll(fn)) continue;
                                        bool isX86 = dll.IndexOf("x86", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                                     dll.IndexOf("wow64", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                                     dll.IndexOf("32", StringComparison.OrdinalIgnoreCase) >= 0;
                                        string dest = Path.Combine(isX86 ? sysWowOut : sys32Out, fn);
                                        try { File.Copy(dll, dest, true); } catch { }
                                    }
                                    if (IsVaultSlotPopulated(profile))
                                    {
                                        BuildAndStorePackForProfile(profile, logCallback);
                                        logCallback?.Invoke($"[DUAL-FIPS] Imported {GetProfileLabel(profile)} DLLs from {pfmsSubName}.");
                                        importedFromFolder = true;
                                        break;
                                    }
                                }
                            }
                        }
                        if (importedFromFolder) break;
                    }
                }
            }
            catch { }
        }

        /// <summary>
        /// Dynamically harvests the currently installed DSC driver DLLs (from Known list, Registry CSP/KSP/Calais paths,
        /// DriverStore, and Program Files folders) + Registry snapshots into FIPS_140_2 or FIPS_140_3 Vault,
        /// AND stores a portable .evfips pack directly inside the Application &amp; ProgramData storage.
        /// </summary>
        public static bool CaptureCurrentDriverToVault(FipsDriverProfile profile, Action<string> logCallback = null, bool markAsActive = true)
        {
            if (profile == FipsDriverProfile.Unknown) return false;
            string vaultDir = GetVaultDir(profile);
            if (string.IsNullOrEmpty(vaultDir)) return false;

            lock (_syncLock)
            {
                try
                {
                    string sys32Out = Path.Combine(vaultDir, "sys32");
                    string sysWowOut = Path.Combine(vaultDir, "syswow64");
                    string appOut64 = Path.Combine(vaultDir, "app64");
                    string appOut32 = Path.Combine(vaultDir, "app32");
                    Directory.CreateDirectory(sys32Out);
                    Directory.CreateDirectory(sysWowOut);
                    Directory.CreateDirectory(appOut64);
                    Directory.CreateDirectory(appOut32);

                    string sys64Disk, sys64Reg, sys32Dir, pf64, pf32;
                    GetSystemDirs(out sys64Disk, out sys64Reg, out sys32Dir, out pf64, out pf32);

                    int copiedDlls = 0;
                    var capturedBrands = new List<string>();
                    var collectedFileNames = new HashSet<string>(KnownDriverDlls, StringComparer.OrdinalIgnoreCase);
                    var dynamicRegistryInstallDirs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                    // Dynamic Registry-Guided Discovery so ANY DSC vendor DLL referenced on this PC is harvested automatically
                    DiscoverVendorPathsFromRegistry(collectedFileNames, dynamicRegistryInstallDirs);

                    foreach (var rawEntry in collectedFileNames)
                    {
                        string dllName = rawEntry;
                        try
                        {
                            if (Path.IsPathRooted(rawEntry) && File.Exists(rawEntry))
                            {
                                string fn = Path.GetFileName(rawEntry);
                                if (!IsRequiredDriverFile(rawEntry, false) || IsGenericSystemDll(fn)) continue;
                                bool isWow = rawEntry.IndexOf("SysWOW64", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                             rawEntry.IndexOf("Program Files (x86)", StringComparison.OrdinalIgnoreCase) >= 0;
                                string targetBucket = isWow ? sysWowOut : sys32Out;
                                if (!File.Exists(Path.Combine(targetBucket, fn)))
                                {
                                    File.Copy(rawEntry, Path.Combine(targetBucket, fn), true);
                                    copiedDlls++;
                                }
                                dllName = fn;
                            }
                        }
                        catch { }

                        if (string.IsNullOrEmpty(dllName) || dllName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || IsGenericSystemDll(dllName)) continue;

                        try
                        {
                            string s64 = Path.Combine(sys64Disk, dllName);
                            if (File.Exists(s64) && IsRequiredDriverFile(s64, false))
                            {
                                File.Copy(s64, Path.Combine(sys32Out, dllName), true);
                                copiedDlls++;
                            }
                        }
                        catch { }

                        try
                        {
                            string s32 = Path.Combine(sys32Dir, dllName);
                            if (File.Exists(s32) && IsRequiredDriverFile(s32, false))
                            {
                                File.Copy(s32, Path.Combine(sysWowOut, dllName), true);
                                copiedDlls++;
                            }
                        }
                        catch { }
                    }

                    // Also capture strictly required driver/config files inside vendor subfolders in System32/SysWOW64
                    foreach (var sub in new[] { "Watchdata", "HyperPKI", "ePass2003", "TrustKey", "Longmai" })
                    {
                        CopyDirectoryIfExists(Path.Combine(sys64Disk, sub), Path.Combine(sys32Out, sub));
                        CopyDirectoryIfExists(Path.Combine(sys32Dir, sub), Path.Combine(sysWowOut, sub));
                    }

                    // Scan Windows DriverStore FileRepository for matching vendor driver DLLs/SYS/INF/CAT only
                    HarvestDriverStoreVendorDlls(sys64Disk, sys32Out, sysWowOut, ref copiedDlls);

                    // Capture ONLY required driver files from Program Files vendor folders (never EXEs/docs/media)
                    foreach (var pfSub in KnownProgramSubDirs)
                    {
                        string src64 = Path.Combine(pf64, pfSub);
                        if (Directory.Exists(src64) && CopyDirectoryIfExists(src64, Path.Combine(appOut64, pfSub)) > 0)
                        {
                            if (!capturedBrands.Contains(pfSub)) capturedBrands.Add(pfSub);
                        }
                        string src32 = Path.Combine(pf32, pfSub);
                        if (Directory.Exists(src32) && !string.Equals(src32, src64, StringComparison.OrdinalIgnoreCase) &&
                            CopyDirectoryIfExists(src32, Path.Combine(appOut32, pfSub)) > 0)
                        {
                            if (!capturedBrands.Contains(pfSub)) capturedBrands.Add(pfSub);
                        }
                    }

                    foreach (var dynDir in dynamicRegistryInstallDirs)
                    {
                        try
                        {
                            if (!Directory.Exists(dynDir)) continue;
                            string folderName = Path.GetFileName(dynDir.TrimEnd('\\', '/'));
                            if (string.IsNullOrEmpty(folderName) || !IsVendorRegistryKey(folderName)) continue;
                            bool is32 = dynDir.IndexOf("Program Files (x86)", StringComparison.OrdinalIgnoreCase) >= 0;
                            string dst = Path.Combine(is32 ? appOut32 : appOut64, folderName);
                            if (!Directory.Exists(dst) && CopyDirectoryIfExists(dynDir, dst) > 0)
                            {
                                if (!capturedBrands.Contains(folderName)) capturedBrands.Add(folderName);
                            }
                        }
                        catch { }
                    }

                    if (copiedDlls == 0 && capturedBrands.Count == 0)
                    {
                        logCallback?.Invoke($"[DUAL-FIPS] No DSC driver files found on system to save into {GetProfileLabel(profile)} Vault.");
                        return false;
                    }

                    // Capture Registry CSP, KSP & Calais SmartCard entries
                    SaveRegistrySnapshot(Path.Combine(vaultDir, "reg_snapshot.txt"));

                    string metaSummary = $"{GetProfileLabel(profile)} ({copiedDlls} DLLs | {(capturedBrands.Count > 0 ? string.Join(", ", capturedBrands.ToArray()) : "CSP")} | Saved {DateTime.Now:dd-MMM HH:mm})";
                    File.WriteAllText(Path.Combine(vaultDir, "meta.txt"),
                        $"Profile={profile}\r\nCapturedAt={DateTime.UtcNow:O}\r\nDllCount={copiedDlls}\r\nSourcePC={Environment.MachineName}\r\nSummary={metaSummary}\r\n");

                    if (markAsActive)
                    {
                        File.WriteAllText(ActiveModeFile, profile == FipsDriverProfile.Fips140_2 ? "FIPS_140_2" : "FIPS_140_3");
                    }

                    // Build & store portable .evfips pack inside App & ProgramData storage immediately
                    BuildAndStorePackForProfile(profile, logCallback);

                    logCallback?.Invoke($"[DUAL-FIPS] Saved {GetProfileLabel(profile)} into Vault & App Pack ({copiedDlls} DLLs).");
                    Logger.LogInfo("DualFipsVault", $"Captured {profile}: {metaSummary}");
                    return true;
                }
                catch (Exception ex)
                {
                    logCallback?.Invoke($"[DUAL-FIPS WARN] Save failed: {ex.Message}");
                    return false;
                }
            }
        }

        private static void DiscoverVendorPathsFromRegistry(HashSet<string> dllNamesOrPaths, HashSet<string> installDirs)
        {
            var views = Environment.Is64BitOperatingSystem
                ? new[] { RegistryView.Registry64, RegistryView.Registry32 }
                : new[] { RegistryView.Registry32 };

            foreach (var view in views)
            {
                try
                {
                    using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
                    {
                        // 1. CSP Providers
                        using (var prov = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography\Defaults\Provider"))
                        {
                            if (prov != null)
                            {
                                foreach (var sub in prov.GetSubKeyNames())
                                {
                                    using (var sk = prov.OpenSubKey(sub))
                                    {
                                        if (sk == null) continue;
                                        string img = sk.GetValue("Image Path") as string ?? "";
                                        if (IsVendorRegistryKey(sub) || IsVendorRegistryKey(img))
                                        {
                                            if (!string.IsNullOrEmpty(img))
                                            {
                                                string expanded = Environment.ExpandEnvironmentVariables(img.Trim('"'));
                                                string fn = Path.GetFileName(expanded);
                                                if (!IsGenericSystemDll(fn) && IsRequiredDriverFile(expanded, false))
                                                {
                                                    dllNamesOrPaths.Add(expanded);
                                                    if (!string.IsNullOrEmpty(fn)) dllNamesOrPaths.Add(fn);
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // 2. Calais SmartCards
                        using (var sc = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Cryptography\Calais\SmartCards"))
                        {
                            if (sc != null)
                            {
                                foreach (var sub in sc.GetSubKeyNames())
                                {
                                    using (var sk = sc.OpenSubKey(sub))
                                    {
                                        if (sk == null) continue;
                                        string cp = sk.GetValue("Crypto Provider") as string ?? "";
                                        string md = sk.GetValue("80000001") as string ?? "";
                                        if (IsVendorRegistryKey(sub) || IsVendorRegistryKey(cp) || IsVendorRegistryKey(md))
                                        {
                                            if (!string.IsNullOrEmpty(md) && md.EndsWith(".dll", StringComparison.OrdinalIgnoreCase) && !IsGenericSystemDll(md))
                                                dllNamesOrPaths.Add(md.Trim('"'));
                                        }
                                    }
                                }
                            }
                        }

                        // 3. CNG KSP Providers (recursive Image values)
                        using (var cng = baseKey.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Cryptography\Providers"))
                        {
                            if (cng != null)
                            {
                                foreach (var sub in cng.GetSubKeyNames())
                                {
                                    if (!IsVendorRegistryKey(sub)) continue;
                                    using (var sk = cng.OpenSubKey(sub))
                                    {
                                        CollectImagePathsRecursive(sk, dllNamesOrPaths, 0);
                                    }
                                }
                            }
                        }

                        // 4. Uninstall InstallLocation (only vendor-named subfolders, never generic system roots)
                        using (var uninst = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"))
                        {
                            if (uninst != null)
                            {
                                foreach (var sub in uninst.GetSubKeyNames())
                                {
                                    using (var sk = uninst.OpenSubKey(sub))
                                    {
                                        if (sk == null) continue;
                                        string dn = sk.GetValue("DisplayName") as string ?? "";
                                        string loc = (sk.GetValue("InstallLocation") as string ?? "").Trim().Trim('"');
                                        if (!string.IsNullOrEmpty(loc) && (IsVendorRegistryKey(dn) || IsVendorRegistryKey(sub)))
                                        {
                                            string leaf = Path.GetFileName(loc.TrimEnd('\\', '/')) ?? "";
                                            if (IsVendorRegistryKey(leaf)) installDirs.Add(loc);
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                catch { }
            }
        }

        private static void CollectImagePathsRecursive(RegistryKey key, HashSet<string> dllNamesOrPaths, int depth)
        {
            if (key == null || depth > 5) return;
            try
            {
                foreach (var valName in key.GetValueNames())
                {
                    if (string.Equals(valName, "Image", StringComparison.OrdinalIgnoreCase) ||
                        string.Equals(valName, "Image Path", StringComparison.OrdinalIgnoreCase))
                    {
                        string val = (key.GetValue(valName) as string ?? "").Trim('"');
                        if (!string.IsNullOrEmpty(val))
                        {
                            string expanded = Environment.ExpandEnvironmentVariables(val);
                            string fn = Path.GetFileName(expanded);
                            if (!IsGenericSystemDll(fn) && IsRequiredDriverFile(expanded, false))
                            {
                                dllNamesOrPaths.Add(expanded);
                                if (!string.IsNullOrEmpty(fn)) dllNamesOrPaths.Add(fn);
                            }
                        }
                    }
                }
                foreach (var sub in key.GetSubKeyNames())
                {
                    using (var sk = key.OpenSubKey(sub))
                    {
                        CollectImagePathsRecursive(sk, dllNamesOrPaths, depth + 1);
                    }
                }
            }
            catch { }
        }

        private static void HarvestDriverStoreVendorDlls(string sys64Disk, string sys32Out, string sysWowOut, ref int copiedDlls)
        {
            try
            {
                string repoDir = Path.Combine(sys64Disk, "DriverStore", "FileRepository");
                if (!Directory.Exists(repoDir)) return;

                foreach (var infDir in Directory.GetDirectories(repoDir))
                {
                    string name = Path.GetFileName(infDir) ?? "";
                    if (!IsVendorRegistryKey(name)) continue;

                    foreach (var file in Directory.GetFiles(infDir, "*.*", SearchOption.AllDirectories))
                    {
                        try
                        {
                            if (!IsRequiredDriverFile(file, false)) continue;
                            string fn = Path.GetFileName(file);
                            if (IsGenericSystemDll(fn)) continue;
                            bool isX86 = file.IndexOf("x86", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                         file.IndexOf("wow64", StringComparison.OrdinalIgnoreCase) >= 0;
                            string target = Path.Combine(isX86 ? sysWowOut : sys32Out, fn);
                            if (!File.Exists(target))
                            {
                                File.Copy(file, target, true);
                                copiedDlls++;
                            }
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        /// <summary>
        /// Prepares Windows so the operator can install a 2nd DSC driver (e.g. FIPS 140-3 on top of 140-2, or vice versa)
        /// WITHOUT uninstalling the first driver! Automatically backs up the current driver to Vault first and
        /// hides the Uninstall registry blockers so the 2nd setup runs smoothly.
        /// </summary>
        public static bool PrepareForSecondDriverWithoutUninstall(FipsDriverProfile saveCurrentAs, Action<string> logCallback = null)
        {
            lock (_syncLock)
            {
                try
                {
                    if (saveCurrentAs == FipsDriverProfile.Unknown)
                    {
                        saveCurrentAs = DetectInstalledDriverFipsGeneration();
                        if (saveCurrentAs == FipsDriverProfile.Unknown) saveCurrentAs = FipsDriverProfile.Fips140_2;
                    }

                    bool saved = CaptureCurrentDriverToVault(saveCurrentAs, logCallback, true);
                    if (!saved)
                    {
                        logCallback?.Invoke("[DUAL-FIPS] Proceeding without backup (no existing driver detected).");
                    }

                    // Temporarily relocate conflicting vendor Uninstall keys so the 2nd installer won't demand uninstalling the 1st driver
                    var views = Environment.Is64BitOperatingSystem
                        ? new[] { RegistryView.Registry64, RegistryView.Registry32 }
                        : new[] { RegistryView.Registry32 };
                    string backupPath = Path.Combine(VaultRoot, "relocated_uninstall_entries.txt");
                    var lines = new List<string>();
                    int movedCount = 0;

                    foreach (var view in views)
                    {
                        try
                        {
                            using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
                            using (var uninst = baseKey.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", true))
                            {
                                if (uninst == null) continue;
                                foreach (var sub in uninst.GetSubKeyNames())
                                {
                                    using (var sk = uninst.OpenSubKey(sub))
                                    {
                                        string dn = (sk?.GetValue("DisplayName") as string ?? "").ToUpperInvariant();
                                        if (dn.Contains("HYP2003") || dn.Contains("EPASS2003") || dn.Contains("PROXKEY") ||
                                            dn.Contains("WATCHDATA") || dn.Contains("HYPERPKI") || dn.Contains("ENTERSAFE"))
                                        {
                                            lines.Add($"{view}|{sub}|{sk.GetValue("DisplayName")}|{sk.GetValue("UninstallString")}");
                                            try
                                            {
                                                uninst.DeleteSubKeyTree(sub, false);
                                                movedCount++;
                                            }
                                            catch { }
                                        }
                                    }
                                }
                            }
                        }
                        catch { }
                    }

                    if (lines.Count > 0)
                    {
                        Directory.CreateDirectory(VaultRoot);
                        File.AppendAllLines(backupPath, lines.ToArray());
                    }

                    logCallback?.Invoke($"[DUAL-FIPS] Ready for 2nd driver install! Protected {GetProfileLabel(saveCurrentAs)} in Vault and cleared {movedCount} installer lock(s).");
                    return true;
                }
                catch (Exception ex)
                {
                    logCallback?.Invoke($"[DUAL-FIPS WARN] Prepare failed: {ex.Message}");
                    return false;
                }
            }
        }

        /// <summary>
        /// Hot-swaps the active Windows DSC driver files + CSP/Calais registry between FIPS 140-2 and FIPS 140-3
        /// in ~1-2 seconds with ZERO Control Panel uninstall and ZERO PC reboot.
        /// </summary>
        public static bool SwitchToFipsProfile(FipsDriverProfile target, Action<string> logCallback = null)
        {
            if (target == FipsDriverProfile.Unknown) return false;
            string vaultDir = GetVaultDir(target);
            if (!IsVaultSlotPopulated(target))
            {
                logCallback?.Invoke($"[DUAL-FIPS] {GetProfileLabel(target)} driver is not saved in Dual Vault yet. Install/Save it once first.");
                return false;
            }

            if (UBDSigningFixEngine.IsSecurityOrPinDialogVisible())
            {
                logCallback?.Invoke("[DUAL-FIPS] Signing/PIN dialog active — skipping swap until finished.");
                return false;
            }

            lock (_syncLock)
            {
                try
                {
                    logCallback?.Invoke($"[DUAL-FIPS] Switching system drivers to {GetProfileLabel(target)} (Zero-Uninstall Hot-Swap)...");

                    // 1. Stop vendor tray tools & remember any active DSCSigner / NICDSign bridge for PFMS restart
                    StopVendorTrayTools();
                    var activeSignerExes = CaptureAndStopDscSignerProcesses();

                    // 2. Briefly pause SCardSvr to release SmartCard DLL locks cleanly
                    bool scardWasStopped = StopSmartCardServiceBriefly();

                    string sys64Disk, sys64Reg, sys32Dir, pf64, pf32;
                    GetSystemDirs(out sys64Disk, out sys64Reg, out sys32Dir, out pf64, out pf32);

                    // 3. Restore System32 (64-bit) & SysWOW64 (32-bit) DLLs from target Vault
                    string srcSys64 = Path.Combine(vaultDir, "sys32");
                    string srcSys32 = Path.Combine(vaultDir, "syswow64");
                    int restored = 0;
                    restored += RestoreDirectoryFiles(srcSys64, sys64Disk);
                    restored += RestoreDirectoryFiles(srcSys32, sys32Dir);

                    // 4. Restore Program Files vendor folders (non-destructive overwrite of matching driver DLLs)
                    string srcApp64 = Path.Combine(vaultDir, "app64");
                    string srcApp32 = Path.Combine(vaultDir, "app32");
                    RestoreProgramFolderChildren(srcApp64, pf64);
                    RestoreProgramFolderChildren(srcApp32, pf32);

                    // 5. Restore CSP/Calais Registry Snapshot
                    RestoreRegistrySnapshot(Path.Combine(vaultDir, "reg_snapshot.txt"));

                    // 6. Restart SCardSvr & enforce Universal CSP + ActiveX + Key-Adaptive settings
                    StartSmartCardServiceCleanly();
                    Thread.Sleep(scardWasStopped ? 450 : 250);

                    DriverInstaller.RegisterSmartCardAndCspProviders();
                    UBDSigningFixEngine.PurgeGhostTokenCertificatesAndSyncLiveToken(logCallback);
                    if (SystemInfoHelper.IsUbdEnabledInServiceMode())
                    {
                        UBDSigningFixEngine.VerifyAndEnforceIntegrity(logCallback);
                    }
                    RestartCapturedDscSignerProcesses(activeSignerExes, logCallback);

                    File.WriteAllText(ActiveModeFile, target == FipsDriverProfile.Fips140_2 ? "FIPS_140_2" : "FIPS_140_3");
                    logCallback?.Invoke($"[DUAL-FIPS OK] Switched to {GetProfileLabel(target)} ({restored} system driver files updated, 0 reboot needed)!");
                    Logger.LogInfo("DualFipsVault", $"Hot-swapped to {target} ({restored} files).");
                    return true;
                }
                catch (Exception ex)
                {
                    logCallback?.Invoke($"[DUAL-FIPS ERROR] Switch failed: {ex.Message}");
                    StartSmartCardServiceCleanly();
                    return false;
                }
            }
        }

        /// <summary>
        /// Probes the inserted USB SmartCard reader + ATR via WinSCard and checks if certificates are readable.
        /// </summary>
        public static HardwareTokenProbeResult ProbeConnectedHardwareToken()
        {
            var result = new HardwareTokenProbeResult
            {
                ReaderPresent = false,
                CardInserted = false,
                ReaderName = "",
                AtrHex = "",
                PredictedProfile = FipsDriverProfile.Unknown,
                LiveCertCount = 0,
                NeedsAlternateDriverFallback = false
            };

            IntPtr hCtx = IntPtr.Zero;
            try
            {
                int rc = SCardEstablishContext(SCARD_SCOPE_USER, IntPtr.Zero, IntPtr.Zero, out hCtx);
                if (rc != 0) rc = SCardEstablishContext(SCARD_SCOPE_SYSTEM, IntPtr.Zero, IntPtr.Zero, out hCtx);
                if (rc == 0 && hCtx != IntPtr.Zero)
                {
                    char[] buf = new char[4096];
                    int len = buf.Length;
                    rc = SCardListReaders(hCtx, null, buf, ref len);
                    if (rc == 0 && len > 0)
                    {
                        string raw = new string(buf, 0, Math.Min(len, buf.Length));
                        string[] readers = raw.Split(new[] { '\0' }, StringSplitOptions.RemoveEmptyEntries);
                        if (readers.Length > 0)
                        {
                            result.ReaderPresent = true;
                            result.ReaderName = readers[0];

                            foreach (var rName in readers)
                            {
                                IntPtr hCard = IntPtr.Zero;
                                uint activeProto = 0;
                                int crc = SCardConnect(hCtx, rName, SCARD_SHARE_SHARED, SCARD_PROTOCOL_T0 | SCARD_PROTOCOL_T1, out hCard, out activeProto);
                                if (crc != 0)
                                    crc = SCardConnect(hCtx, rName, SCARD_SHARE_DIRECT, 0, out hCard, out activeProto);

                                if (crc == 0 && hCard != IntPtr.Zero)
                                {
                                    result.CardInserted = true;
                                    result.ReaderName = rName;
                                    byte[] atr = new byte[64];
                                    int atrLen = atr.Length;
                                    if (SCardGetAttrib(hCard, SCARD_ATTR_ATR_STRING, atr, ref atrLen) == 0 && atrLen > 0)
                                    {
                                        var sb = new StringBuilder(atrLen * 2);
                                        for (int i = 0; i < atrLen; i++) sb.Append(atr[i].ToString("X2"));
                                        result.AtrHex = sb.ToString();
                                    }
                                    try { SCardDisconnect(hCard, SCARD_LEAVE_CARD); } catch { }
                                    break;
                                }
                            }
                        }
                    }
                }
            }
            catch { }
            finally
            {
                if (hCtx != IntPtr.Zero) { try { SCardReleaseContext(hCtx); } catch { } }
            }

            // Count live signing certificates readable under current middleware
            X509Store store = null;
            try
            {
                store = new X509Store(StoreName.My, StoreLocation.CurrentUser);
                store.Open(OpenFlags.ReadOnly);
                foreach (var c in store.Certificates)
                {
                    if (!c.HasPrivateKey || c.NotAfter < DateTime.Now) continue;
                    string subj = (c.Subject ?? "").ToUpperInvariant();
                    if (subj.Contains("LOCALHOST") || subj.Contains("E-VEDHIKA")) continue;
                    result.LiveCertCount++;
                    string sigAlg = (c.SignatureAlgorithm?.FriendlyName ?? "").ToUpperInvariant();
                    if (sigAlg.Contains("384") || c.PublicKey.Key.KeySize >= 3072 || c.NotBefore >= new DateTime(2022, 9, 22))
                    {
                        result.PredictedProfile = FipsDriverProfile.Fips140_3;
                    }
                    else if (result.PredictedProfile == FipsDriverProfile.Unknown)
                    {
                        result.PredictedProfile = FipsDriverProfile.Fips140_2;
                    }
                }
            }
            catch { }
            finally
            {
                if (store != null) { try { store.Close(); } catch { } }
            }

            // Hardware Reader / ATR heuristics
            string upperReader = (result.ReaderName ?? "").ToUpperInvariant();
            if (result.PredictedProfile == FipsDriverProfile.Unknown)
            {
                if (upperReader.Contains("HYP2003") || upperReader.Contains("TOKEN 3") || upperReader.Contains("MTOKEN") ||
                    upperReader.Contains("GM3000") || upperReader.Contains("FIPS 140-3") || upperReader.Contains("V3"))
                {
                    result.PredictedProfile = FipsDriverProfile.Fips140_3;
                }
                else if (upperReader.Contains("EPASS2003") && !upperReader.Contains("HYP2003"))
                {
                    result.PredictedProfile = FipsDriverProfile.Fips140_2;
                }
            }

            // If hardware reader & card are present, NO live certificate is readable under active driver,
            // and the alternate FIPS Vault exists -> signal auto-fallback!
            if (result.ReaderPresent && result.LiveCertCount == 0)
            {
                var current = GetActiveProfile();
                var alternate = (current == FipsDriverProfile.Fips140_3) ? FipsDriverProfile.Fips140_2 : FipsDriverProfile.Fips140_3;
                if (IsVaultSlotPopulated(alternate))
                {
                    result.NeedsAlternateDriverFallback = true;
                    if (result.PredictedProfile == FipsDriverProfile.Unknown)
                        result.PredictedProfile = alternate;
                }
            }

            return result;
        }

        private static string _lastObservedTokenSignature = "";

        /// <summary>
        /// Called automatically when a USB token is plugged in or polled in background.
        /// Silently auto-adapts between Pre-21-Sep (FIPS 140-2) and Post-21-Sep (FIPS 140-3)
        /// with ZERO user clicks required.
        /// </summary>
        public static bool EvaluateAndAutoSwitchIfNeeded(Action<string> logCallback = null)
        {
            try
            {
                if (UBDSigningFixEngine.IsSecurityOrPinDialogVisible()) return false;

                bool has2 = IsVaultSlotPopulated(FipsDriverProfile.Fips140_2);
                bool has3 = IsVaultSlotPopulated(FipsDriverProfile.Fips140_3);
                if (!has2 || !has3) return false;

                var probe = ProbeConnectedHardwareToken();
                if (!probe.ReaderPresent)
                {
                    _lastObservedTokenSignature = "";
                    return false;
                }

                string sig = $"{probe.ReaderName}|{probe.AtrHex}";
                if (!string.Equals(_lastObservedTokenSignature, sig, StringComparison.OrdinalIgnoreCase))
                {
                    _lastObservedTokenSignature = sig;
                    // Newly plugged hardware token: give Windows SmartCard CertPropSvc a brief moment to propagate certs
                    Thread.Sleep(450);
                    probe = ProbeConnectedHardwareToken();
                }

                var current = GetActiveProfile();
                FipsDriverProfile target = FipsDriverProfile.Unknown;

                if (probe.NeedsAlternateDriverFallback)
                {
                    target = (current == FipsDriverProfile.Fips140_3) ? FipsDriverProfile.Fips140_2 : FipsDriverProfile.Fips140_3;
                }
                else if (probe.PredictedProfile != FipsDriverProfile.Unknown && probe.PredictedProfile != current && probe.LiveCertCount == 0)
                {
                    target = probe.PredictedProfile;
                }

                if (target == FipsDriverProfile.Unknown || target == current) return false;

                string key = $"{probe.ReaderName}|{probe.AtrHex}|{target}";
                if (string.Equals(_lastAutoFallbackKey, key, StringComparison.OrdinalIgnoreCase) &&
                    (DateTime.UtcNow - _lastAutoFallbackUtc).TotalSeconds < 45)
                {
                    return false;
                }

                _lastAutoFallbackKey = key;
                _lastAutoFallbackUtc = DateTime.UtcNow;

                logCallback?.Invoke($"[AUTO-FIPS] Detected {(target == FipsDriverProfile.Fips140_2 ? "Pre-21-Sep (140-2)" : "Post-21-Sep (140-3)")} USB Token ({probe.ReaderName}) — auto-adapting invisibly...");
                return SwitchToFipsProfile(target, logCallback);
            }
            catch { return false; }
        }

        public static bool AutoDetectAndSwitchIfNeeded(Action<string> logCallback = null)
        {
            EnsureCurrentDriverAutoVaulted(logCallback);
            return EvaluateAndAutoSwitchIfNeeded(logCallback);
        }

        private static void StopVendorTrayTools()
        {
            foreach (var procName in VendorTrayProcesses)
            {
                try
                {
                    foreach (var p in Process.GetProcessesByName(procName))
                    {
                        try { p.Kill(); p.WaitForExit(1500); } catch { }
                    }
                }
                catch { }
            }
            Thread.Sleep(250);
        }

        private static List<string> CaptureAndStopDscSignerProcesses()
        {
            var capturedExes = new List<string>();
            string[] signerNames = new[] { "DSCSigner", "NICDSign", "NIC_DigiSigner" };
            foreach (var name in signerNames)
            {
                try
                {
                    foreach (var p in Process.GetProcessesByName(name))
                    {
                        try
                        {
                            string exePath = null;
                            try { exePath = p.MainModule != null ? p.MainModule.FileName : null; } catch { }
                            if (!string.IsNullOrEmpty(exePath) && File.Exists(exePath) && !capturedExes.Contains(exePath))
                            {
                                capturedExes.Add(exePath);
                            }
                            p.Kill();
                            p.WaitForExit(1500);
                        }
                        catch { }
                    }
                }
                catch { }
            }
            return capturedExes;
        }

        private static void RestartCapturedDscSignerProcesses(List<string> exePaths, Action<string> logCallback)
        {
            if (exePaths == null || exePaths.Count == 0) return;
            foreach (var exe in exePaths)
            {
                try
                {
                    if (!File.Exists(exe)) continue;
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = exe,
                        WorkingDirectory = Path.GetDirectoryName(exe),
                        UseShellExecute = true
                    });
                    logCallback?.Invoke($"[DUAL-FIPS] Refreshed PFMS DSC Signer bridge: {Path.GetFileName(exe)}");
                }
                catch { }
            }
        }

        private static bool StopSmartCardServiceBriefly()
        {
            try
            {
                using (var sc = new ServiceController("SCardSvr"))
                {
                    if (sc.Status == ServiceControllerStatus.Running)
                    {
                        sc.Stop();
                        sc.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(4));
                        return true;
                    }
                }
            }
            catch { }
            return false;
        }

        private static void StartSmartCardServiceCleanly()
        {
            try
            {
                using (var sc = new ServiceController("SCardSvr"))
                {
                    if (sc.Status != ServiceControllerStatus.Running)
                    {
                        sc.Start();
                        sc.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(5));
                    }
                }
            }
            catch { }
        }

        private static int CopyDirectoryIfExists(string srcDir, string dstDir)
        {
            int copied = 0;
            if (string.IsNullOrEmpty(srcDir) || !Directory.Exists(srcDir)) return 0;
            try
            {
                foreach (var file in Directory.GetFiles(srcDir))
                {
                    try
                    {
                        if (!IsRequiredDriverFile(file, false)) continue;
                        string fn = Path.GetFileName(file);
                        if (IsGenericSystemDll(fn)) continue;
                        if (new FileInfo(file).Length > 10 * 1024 * 1024) continue;
                        Directory.CreateDirectory(dstDir);
                        File.Copy(file, Path.Combine(dstDir, fn), true);
                        copied++;
                    }
                    catch { }
                }
                foreach (var sub in Directory.GetDirectories(srcDir))
                {
                    copied += CopyDirectoryIfExists(sub, Path.Combine(dstDir, Path.GetFileName(sub)));
                }
            }
            catch { }
            return copied;
        }

        private static int RestoreDirectoryFiles(string srcDir, string dstDir)
        {
            int count = 0;
            if (string.IsNullOrEmpty(srcDir) || !Directory.Exists(srcDir) || string.IsNullOrEmpty(dstDir)) return 0;
            try
            {
                Directory.CreateDirectory(dstDir);
                foreach (var file in Directory.GetFiles(srcDir))
                {
                    try
                    {
                        string dest = Path.Combine(dstDir, Path.GetFileName(file));
                        File.Copy(file, dest, true);
                        count++;
                    }
                    catch { }
                }
                foreach (var sub in Directory.GetDirectories(srcDir))
                {
                    count += RestoreDirectoryFiles(sub, Path.Combine(dstDir, Path.GetFileName(sub)));
                }
            }
            catch { }
            return count;
        }

        private static void RestoreProgramFolderChildren(string vaultAppDir, string programFilesTarget)
        {
            if (string.IsNullOrEmpty(vaultAppDir) || !Directory.Exists(vaultAppDir) || string.IsNullOrEmpty(programFilesTarget)) return;
            try
            {
                foreach (var sub in Directory.GetDirectories(vaultAppDir))
                {
                    RestoreDirectoryFiles(sub, Path.Combine(programFilesTarget, Path.GetFileName(sub)));
                }
            }
            catch { }
        }

        private static bool IsVendorRegistryKey(string name)
        {
            if (string.IsNullOrEmpty(name)) return false;
            string u = name.ToUpperInvariant();
            return u.Contains("WATCHDATA") || u.Contains("PROXKEY") || u.Contains("HYP2003") ||
                   u.Contains("HYPERPKI") || u.Contains("EPASS2003") || u.Contains("ENTERSAFE") ||
                   u.Contains("VERASYS") || u.Contains("MTOKEN") || u.Contains("LONGMAI") ||
                   u.Contains("TRUSTKEY") || u.Contains("ETOKEN") || u.Contains("SAFENET") ||
                   u.Contains("GEMALTO") || u.Contains("ALADDIN") || u.Contains("MOSERBAER") ||
                   u.Contains("IDPRIME");
        }

        private static void SaveRegistrySnapshot(string snapshotPath)
        {
            var lines = new List<string>();
            var views = Environment.Is64BitOperatingSystem
                ? new[] { RegistryView.Registry64, RegistryView.Registry32 }
                : new[] { RegistryView.Registry32 };

            string[] roots = new[]
            {
                @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider",
                @"SOFTWARE\Microsoft\Cryptography\Calais\SmartCards",
                @"SYSTEM\CurrentControlSet\Control\Cryptography\Providers"
            };

            foreach (var view in views)
            {
                try
                {
                    using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
                    {
                        foreach (var rootPath in roots)
                        {
                            using (var rk = baseKey.OpenSubKey(rootPath))
                            {
                                if (rk == null) continue;
                                foreach (var subName in rk.GetSubKeyNames())
                                {
                                    using (var sk = rk.OpenSubKey(subName))
                                    {
                                        if (sk == null) continue;
                                        string img = sk.GetValue("Image Path") as string ?? "";
                                        string cp = sk.GetValue("Crypto Provider") as string ?? "";
                                        string md = sk.GetValue("80000001") as string ?? "";
                                        if (!IsVendorRegistryKey(subName) && !IsVendorRegistryKey(img) && !IsVendorRegistryKey(cp) && !IsVendorRegistryKey(md)) continue;

                                        DumpRegistrySubtreeRecursive(sk, view, rootPath, subName, lines, 0);
                                    }
                                }
                            }
                        }
                    }
                }
                catch { }
            }

            File.WriteAllLines(snapshotPath, lines.ToArray(), Encoding.UTF8);
        }

        private static void DumpRegistrySubtreeRecursive(RegistryKey key, RegistryView view, string rootPath, string relSubPath, List<string> lines, int depth)
        {
            if (key == null || depth > 5) return;
            try
            {
                foreach (var valName in key.GetValueNames())
                {
                    object val = key.GetValue(valName);
                    var kind = key.GetValueKind(valName);
                    string encoded = EncodeRegistryValue(kind, val);
                    if (encoded != null)
                    {
                        lines.Add($"{view}\t{rootPath}\t{relSubPath}\t{valName}\t{kind}\t{encoded}");
                    }
                }
                foreach (var childName in key.GetSubKeyNames())
                {
                    using (var child = key.OpenSubKey(childName))
                    {
                        DumpRegistrySubtreeRecursive(child, view, rootPath, relSubPath + "\\" + childName, lines, depth + 1);
                    }
                }
            }
            catch { }
        }

        private static void RestoreRegistrySnapshot(string snapshotPath)
        {
            if (!File.Exists(snapshotPath)) return;
            try
            {
                foreach (var line in File.ReadAllLines(snapshotPath, Encoding.UTF8))
                {
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    string[] parts = line.Split('\t');
                    if (parts.Length < 6) continue;

                    RegistryView view = string.Equals(parts[0], "Registry64", StringComparison.OrdinalIgnoreCase)
                        ? RegistryView.Registry64
                        : RegistryView.Registry32;
                    if (!Environment.Is64BitOperatingSystem && view == RegistryView.Registry64) continue;

                    string rootPath = parts[1];
                    string subName = parts[2];
                    string valName = parts[3];
                    RegistryValueKind kind;
                    if (!Enum.TryParse(parts[4], true, out kind)) continue;
                    object val = DecodeRegistryValue(kind, parts[5]);
                    if (val == null) continue;

                    try
                    {
                        using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
                        using (var k = baseKey.CreateSubKey(rootPath + "\\" + subName))
                        {
                            k?.SetValue(valName, val, kind);
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }

        private static string EncodeRegistryValue(RegistryValueKind kind, object val)
        {
            if (val == null) return null;
            if (kind == RegistryValueKind.Binary && val is byte[] bytes)
                return Convert.ToBase64String(bytes);
            if (kind == RegistryValueKind.MultiString && val is string[] arr)
                return Convert.ToBase64String(Encoding.UTF8.GetBytes(string.Join("\n", arr)));
            return Convert.ToBase64String(Encoding.UTF8.GetBytes(val.ToString()));
        }

        private static object DecodeRegistryValue(RegistryValueKind kind, string b64)
        {
            try
            {
                byte[] raw = Convert.FromBase64String(b64);
                if (kind == RegistryValueKind.Binary) return raw;
                string str = Encoding.UTF8.GetString(raw);
                if (kind == RegistryValueKind.DWord)
                {
                    int dv;
                    return int.TryParse(str, out dv) ? (object)dv : null;
                }
                if (kind == RegistryValueKind.QWord)
                {
                    long qv;
                    return long.TryParse(str, out qv) ? (object)qv : null;
                }
                if (kind == RegistryValueKind.MultiString)
                    return str.Split(new[] { '\n' }, StringSplitOptions.None);
                return str;
            }
            catch { return null; }
        }

        private static bool IsGenericSystemDll(string fileName)
        {
            if (string.IsNullOrEmpty(fileName)) return true;
            string u = Path.GetFileName(fileName).ToUpperInvariant();
            if (u.StartsWith("API-MS-") || u.StartsWith("EXT-MS-") || u.StartsWith("VCRUNTIME") ||
                u.StartsWith("MSVCP") || u.StartsWith("MSVCR") || u.StartsWith("UCRTBASE") ||
                u.StartsWith("MFC") || u.StartsWith("UNINS") || u.StartsWith("SETUP"))
                return true;

            return u == "RSAENH.DLL" || u == "DSSENH.DLL" || u == "BASECSP.DLL" ||
                   u == "MSBASE.DLL" || u == "SCKSP.DLL" || u == "BCRYPT.DLL" ||
                   u == "NCRYPT.DLL" || u == "BCRYPTPRIMITIVES.DLL" || u == "CRYPT32.DLL" ||
                   u == "WINSCARD.DLL" || u == "KERNEL32.DLL" || u == "ADVAPI32.DLL" ||
                   u == "USER32.DLL" || u == "QT5CORE.DLL" || u == "QT5GUI.DLL" || u == "QT5WIDGETS.DLL";
        }

        /// <summary>
        /// Strict whitelist: collects ONLY essential DSC driver binaries &amp; driver configs
        /// (.dll, .ini, .cfg, .inf, .cat, .sys) — never EXEs, manuals, logs, images, or unrelated files.
        /// </summary>
        private static bool IsRequiredDriverFile(string filePath, bool allowVaultMeta)
        {
            if (string.IsNullOrEmpty(filePath)) return false;
            string fn = Path.GetFileName(filePath) ?? "";
            if (allowVaultMeta && (fn.Equals("meta.txt", StringComparison.OrdinalIgnoreCase) ||
                                   fn.Equals("reg_snapshot.txt", StringComparison.OrdinalIgnoreCase)))
                return true;

            string ext = (Path.GetExtension(filePath) ?? "").ToLowerInvariant();
            return ext == ".dll" || ext == ".ini" || ext == ".cfg" || ext == ".inf" || ext == ".cat" || ext == ".sys";
        }

        /// <summary>
        /// Builds a compressed portable .evfips pack from the specified Vault slot and stores it inside BOTH
        /// C:\ProgramData\EVedhika\DualFipsVault\Packs and &lt;AppDir&gt;\DualFipsPacks so the app carries ONLY the required DLLs.
        /// </summary>
        public static string BuildAndStorePackForProfile(FipsDriverProfile profile, Action<string> logCallback = null)
        {
            if (profile == FipsDriverProfile.Unknown || !IsVaultSlotPopulated(profile)) return null;
            string vaultDir = GetVaultDir(profile);
            string packFileName = GetPackFileName(profile);

            try
            {
                Directory.CreateDirectory(LocalPacksDir);
                string primaryOut = Path.Combine(LocalPacksDir, packFileName);
                if (!ExportProfileToPackFile(profile, primaryOut, logCallback)) return null;

                // Mirror directly into the Application directory so the app stores the DLL pack itself
                try
                {
                    string appPackDir = GetAppPacksDirectory();
                    Directory.CreateDirectory(appPackDir);
                    File.Copy(primaryOut, Path.Combine(appPackDir, packFileName), true);
                }
                catch { }

                return primaryOut;
            }
            catch { return null; }
        }

        public static bool ExportProfileToPackFile(FipsDriverProfile profile, string destinationPath, Action<string> logCallback = null)
        {
            if (profile == FipsDriverProfile.Unknown || string.IsNullOrEmpty(destinationPath)) return false;
            string vaultDir = GetVaultDir(profile);
            if (!IsVaultSlotPopulated(profile)) return false;

            lock (_syncLock)
            {
                try
                {
                    var files = new List<string>();
                    foreach (var file in Directory.GetFiles(vaultDir, "*.*", SearchOption.AllDirectories))
                    {
                        // Strictly package ONLY essential driver files (.dll/.ini/.cfg/.inf/.cat/.sys) + Vault metadata/reg snapshot
                        if (!IsRequiredDriverFile(file, true)) continue;
                        string fn = Path.GetFileName(file);
                        if (!fn.Equals("meta.txt", StringComparison.OrdinalIgnoreCase) &&
                            !fn.Equals("reg_snapshot.txt", StringComparison.OrdinalIgnoreCase) &&
                            IsGenericSystemDll(fn)) continue;
                        long len = new FileInfo(file).Length;
                        if (len <= 0 || len > 10 * 1024 * 1024) continue;
                        files.Add(file);
                    }

                    if (files.Count == 0) return false;

                    string outDir = Path.GetDirectoryName(destinationPath);
                    if (!string.IsNullOrEmpty(outDir)) Directory.CreateDirectory(outDir);

                    string tmpPath = destinationPath + ".tmp";
                    using (var fs = new FileStream(tmpPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    using (var gzip = new GZipStream(fs, CompressionMode.Compress))
                    using (var bw = new BinaryWriter(gzip, Encoding.UTF8))
                    {
                        bw.Write(PackMagic);
                        bw.Write((ushort)1);
                        bw.Write(profile == FipsDriverProfile.Fips140_2 ? "FIPS_140_2" : "FIPS_140_3");
                        bw.Write(files.Count);

                        foreach (var fullPath in files)
                        {
                            string rel = fullPath.Substring(vaultDir.Length).TrimStart('\\', '/').Replace('\\', '/');
                            byte[] data = File.ReadAllBytes(fullPath);
                            bw.Write(rel);
                            bw.Write(data.Length);
                            bw.Write(data);
                        }
                        bw.Flush();
                    }

                    if (File.Exists(destinationPath)) File.Delete(destinationPath);
                    File.Move(tmpPath, destinationPath);

                    logCallback?.Invoke($"[DUAL-FIPS PACK] Stored {GetProfileLabel(profile)} pack ({files.Count} files, {new FileInfo(destinationPath).Length / 1024} KB).");
                    return true;
                }
                catch (Exception ex)
                {
                    logCallback?.Invoke($"[DUAL-FIPS PACK WARN] Export failed: {ex.Message}");
                    return false;
                }
            }
        }

        public static bool ImportPackFromFile(string packPath, FipsDriverProfile? overrideProfile = null, Action<string> logCallback = null)
        {
            if (string.IsNullOrEmpty(packPath) || !File.Exists(packPath)) return false;

            lock (_syncLock)
            {
                try
                {
                    using (var fs = new FileStream(packPath, FileMode.Open, FileAccess.Read, FileShare.Read))
                    using (var gzip = new GZipStream(fs, CompressionMode.Decompress))
                    using (var br = new BinaryReader(gzip, Encoding.UTF8))
                    {
                        byte[] magic = br.ReadBytes(8);
                        if (magic.Length != 8) return false;
                        for (int i = 0; i < 8; i++)
                        {
                            if (magic[i] != PackMagic[i]) return false;
                        }

                        ushort fmtVer = br.ReadUInt16();
                        if (fmtVer != 1) return false;

                        string profileStr = br.ReadString();
                        FipsDriverProfile targetProfile = overrideProfile ?? FipsDriverProfile.Unknown;
                        if (targetProfile == FipsDriverProfile.Unknown)
                        {
                            if (string.Equals(profileStr, "FIPS_140_2", StringComparison.OrdinalIgnoreCase)) targetProfile = FipsDriverProfile.Fips140_2;
                            else if (string.Equals(profileStr, "FIPS_140_3", StringComparison.OrdinalIgnoreCase)) targetProfile = FipsDriverProfile.Fips140_3;
                            else return false;
                        }

                        string vaultDir = GetVaultDir(targetProfile);
                        if (string.IsNullOrEmpty(vaultDir)) return false;
                        Directory.CreateDirectory(vaultDir);
                        string canonicalRoot = Path.GetFullPath(vaultDir);

                        int entryCount = br.ReadInt32();
                        if (entryCount <= 0 || entryCount > 2500) return false;

                        int restoredFiles = 0;
                        for (int i = 0; i < entryCount; i++)
                        {
                            string rel = br.ReadString();
                            int dataLen = br.ReadInt32();
                            if (dataLen < 0 || dataLen > 20 * 1024 * 1024) return false;
                            byte[] data = br.ReadBytes(dataLen);

                            if (string.IsNullOrEmpty(rel) || rel.Contains("..") || Path.IsPathRooted(rel)) continue;
                            if (!IsRequiredDriverFile(rel, true)) continue;

                            string destPath = Path.GetFullPath(Path.Combine(canonicalRoot, rel.Replace('/', Path.DirectorySeparatorChar)));
                            if (!destPath.StartsWith(canonicalRoot + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) continue;

                            string destDir = Path.GetDirectoryName(destPath);
                            if (!string.IsNullOrEmpty(destDir)) Directory.CreateDirectory(destDir);
                            File.WriteAllBytes(destPath, data);
                            restoredFiles++;
                        }

                        if (restoredFiles == 0) return false;

                        // Store pack inside ProgramData & App Directory so the application carries it permanently
                        string packFileName = GetPackFileName(targetProfile);
                        try
                        {
                            Directory.CreateDirectory(LocalPacksDir);
                            string vaultPackCopy = Path.Combine(LocalPacksDir, packFileName);
                            if (!string.Equals(Path.GetFullPath(packPath), Path.GetFullPath(vaultPackCopy), StringComparison.OrdinalIgnoreCase))
                                File.Copy(packPath, vaultPackCopy, true);
                        }
                        catch { }

                        try
                        {
                            string appPackDir = GetAppPacksDirectory();
                            Directory.CreateDirectory(appPackDir);
                            string appPackCopy = Path.Combine(appPackDir, packFileName);
                            if (!string.Equals(Path.GetFullPath(packPath), Path.GetFullPath(appPackCopy), StringComparison.OrdinalIgnoreCase))
                                File.Copy(packPath, appPackCopy, true);
                        }
                        catch { }

                        logCallback?.Invoke($"[DUAL-FIPS PACK] Imported {GetProfileLabel(targetProfile)} into Vault & App storage ({restoredFiles} files).");
                        Logger.LogInfo("DualFipsVault", $"Imported {targetProfile} pack ({restoredFiles} files).");
                        return true;
                    }
                }
                catch (Exception ex)
                {
                    logCallback?.Invoke($"[DUAL-FIPS PACK WARN] Import failed: {ex.Message}");
                    return false;
                }
            }
        }

        /// <summary>
        /// Syncs Dual-FIPS .evfips packs with the central E-Vedhika Server:
        /// 1. Pulls any missing 140-2 or 140-3 pack stored on the server/GitHub directly into the App &amp; Vault.
        /// 2. Optionally uploads locally harvested packs from this working PC so other GP systems get them automatically.
        /// </summary>
        public static string SyncWithCloudPacks(bool allowUploadMissing, Action<string> logCallback = null, bool forceUpload = false)
        {
            int pulled = 0;
            int pushed = 0;

            try
            {
                ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072 | (SecurityProtocolType)768 | SecurityProtocolType.Tls;
            }
            catch { }

            foreach (var profile in new[] { FipsDriverProfile.Fips140_2, FipsDriverProfile.Fips140_3 })
            {
                string slug = profile == FipsDriverProfile.Fips140_2 ? "140-2" : "140-3";
                string fileName = GetPackFileName(profile);

                // A. Download missing Vault profile from Server or GitHub
                if (!IsVaultSlotPopulated(profile))
                {
                    var downloadCandidates = new List<string>();
                    foreach (var baseUrl in ServerBaseUrls)
                    {
                        downloadCandidates.Add($"{baseUrl}/api/dual-fips/pack/{slug}");
                    }
                    downloadCandidates.Add($"https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/dual-fips/{fileName}");

                    foreach (var url in downloadCandidates)
                    {
                        try
                        {
                            using (var wc = new WebClient())
                            {
                                wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-DualFipsSync/1.1.1";
                                byte[] bytes = wc.DownloadData(url);
                                if (bytes != null && bytes.Length > 32 && bytes[0] == 0x1F && bytes[1] == 0x8B)
                                {
                                    Directory.CreateDirectory(LocalPacksDir);
                                    string tmpDownload = Path.Combine(LocalPacksDir, $"download_{slug}.evfips");
                                    File.WriteAllBytes(tmpDownload, bytes);
                                    if (ImportPackFromFile(tmpDownload, profile, logCallback))
                                    {
                                        try { File.Delete(tmpDownload); } catch { }
                                        pulled++;
                                        logCallback?.Invoke($"[CLOUD-FIPS] Pulled {GetProfileLabel(profile)} DLL pack into app & Vault!");
                                        break;
                                    }
                                    try { File.Delete(tmpDownload); } catch { }
                                }
                            }
                        }
                        catch { }
                    }
                }

                // B. Upload local pack if requested and missing on server (or forceUpload == true)
                if (allowUploadMissing && IsVaultSlotPopulated(profile))
                {
                    string localPack = Path.Combine(LocalPacksDir, fileName);
                    if (!File.Exists(localPack)) localPack = BuildAndStorePackForProfile(profile, logCallback);

                    if (!string.IsNullOrEmpty(localPack) && File.Exists(localPack))
                    {
                        byte[] packBytes = File.ReadAllBytes(localPack);
                        foreach (var baseUrl in ServerBaseUrls)
                        {
                            try
                            {
                                if (!forceUpload)
                                {
                                    try
                                    {
                                        using (var checkWc = new WebClient())
                                        {
                                            string statusJson = checkWc.DownloadString($"{baseUrl}/api/dual-fips/packs");
                                            string marker = $"\"{slug}\":{{\"available\":true";
                                            string compact = statusJson.Replace(" ", "").Replace("\r", "").Replace("\n", "");
                                            if (compact.IndexOf(marker, StringComparison.OrdinalIgnoreCase) >= 0)
                                            {
                                                break; // Server already stores this FIPS generation pack
                                            }
                                        }
                                    }
                                    catch { }
                                }

                                var req = (HttpWebRequest)WebRequest.Create($"{baseUrl}/api/dual-fips/pack/{slug}");
                                req.Method = "POST";
                                req.ContentType = "application/octet-stream";
                                req.Timeout = 15000;
                                req.Headers["X-EVedhika-PC"] = Environment.MachineName;
                                req.ContentLength = packBytes.Length;
                                using (var rs = req.GetRequestStream())
                                {
                                    rs.Write(packBytes, 0, packBytes.Length);
                                }
                                using (var resp = (HttpWebResponse)req.GetResponse())
                                {
                                    if ((int)resp.StatusCode >= 200 && (int)resp.StatusCode < 300)
                                    {
                                        pushed++;
                                        logCallback?.Invoke($"[CLOUD-FIPS] Shared {GetProfileLabel(profile)} DLL pack to App Server for other PCs.");
                                        break;
                                    }
                                }
                            }
                            catch { }
                        }
                    }
                }
            }

            return $"Cloud Sync Complete — Pulled: {pulled} pack(s), Shared: {pushed} pack(s).";
        }
    }
}
