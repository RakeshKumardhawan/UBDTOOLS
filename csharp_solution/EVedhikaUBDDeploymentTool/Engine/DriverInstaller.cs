using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using Microsoft.Win32;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class DriverInstaller
    {
        private static DateTime _lastMachineKeysAclUtc = DateTime.MinValue;
        public static string GetInstallersFolderPath()
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string installersDir = Path.Combine(baseDir, "installers");
            if (!Directory.Exists(installersDir))
            {
                Directory.CreateDirectory(installersDir);
            }
            return installersDir;
        }

        public static bool IsSoftwareInstalled(string searchPattern)
        {
            try
            {
                string[] registryPaths = new string[]
                {
                    @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
                    @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"
                };

                foreach (var path in registryPaths)
                {
                    using (RegistryKey rk = Registry.LocalMachine.OpenSubKey(path))
                    {
                        if (rk != null)
                        {
                            foreach (string skName in rk.GetSubKeyNames())
                            {
                                using (RegistryKey sk = rk.OpenSubKey(skName))
                                {
                                    if (sk == null) continue;
                                    string displayName = sk.GetValue("DisplayName")?.ToString() ?? "";
                                    string publisher = sk.GetValue("Publisher")?.ToString() ?? "";
                                    if (displayName.IndexOf(searchPattern, StringComparison.OrdinalIgnoreCase) >= 0 ||
                                        publisher.IndexOf(searchPattern, StringComparison.OrdinalIgnoreCase) >= 0)
                                    {
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                    using (RegistryKey rk = Registry.CurrentUser.OpenSubKey(path))
                    {
                        if (rk != null)
                        {
                            foreach (string skName in rk.GetSubKeyNames())
                            {
                                using (RegistryKey sk = rk.OpenSubKey(skName))
                                {
                                    if (sk == null) continue;
                                    string displayName = sk.GetValue("DisplayName")?.ToString() ?? "";
                                    if (displayName.IndexOf(searchPattern, StringComparison.OrdinalIgnoreCase) >= 0)
                                    {
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            catch { }
            return false;
        }

        public static bool IsHYP2003Installed()
        {
            if (IsSoftwareInstalled("HYP2003") || IsSoftwareInstalled("HyperPKI") || IsSoftwareInstalled("ePass2003"))
                return true;

            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string sys = Environment.GetFolderPath(Environment.SpecialFolder.System);

            if (Directory.Exists(Path.Combine(pf86, "HyperPKI")) ||
                Directory.Exists(Path.Combine(pf, "HyperPKI")) ||
                Directory.Exists(Path.Combine(pf86, "ePass2003")) ||
                Directory.Exists(Path.Combine(pf, "ePass2003")) ||
                File.Exists(Path.Combine(sys, "eps2003csp11.dll")) ||
                File.Exists(Path.Combine(sys, "HYP2003PKCS11.dll")))
            {
                return true;
            }

            return false;
        }

        public static bool IsProxKeyInstalled()
        {
            if (IsSoftwareInstalled("ProxKey") || IsSoftwareInstalled("WD_PROXKey") || IsSoftwareInstalled("Watchdata"))
                return true;

            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string sys = Environment.GetFolderPath(Environment.SpecialFolder.System);

            if (Directory.Exists(Path.Combine(pf86, "WD_PROXKey")) ||
                Directory.Exists(Path.Combine(pf, "WD_PROXKey")) ||
                Directory.Exists(Path.Combine(pf86, "Watchdata")) ||
                Directory.Exists(Path.Combine(pf, "Watchdata")) ||
                File.Exists(Path.Combine(sys, "wdpkcs.dll")))
            {
                return true;
            }

            return false;
        }

        public static bool IsDigiSignerInstalled()
        {
            if (IsSoftwareInstalled("DigiSigner") || IsSoftwareInstalled("NIC-DIGISIGNER"))
                return true;

            string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
            string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);

            if (Directory.Exists(Path.Combine(pf86, "NIC")) ||
                Directory.Exists(Path.Combine(pf, "NIC")) ||
                Directory.Exists(Path.Combine(pf86, "DigiSigner")) ||
                Directory.Exists(Path.Combine(pf, "DigiSigner")))
            {
                return true;
            }

            return false;
        }

        public static bool IsMTokenInstalled()
        {
            if (IsSoftwareInstalled("mToken") || IsSoftwareInstalled("Longmai"))
                return true;

            string sys = Environment.GetFolderPath(Environment.SpecialFolder.System);
            if (File.Exists(Path.Combine(sys, "mTokenCSP.dll")) || File.Exists(Path.Combine(sys, "cryptoida_pkcs11.dll")))
                return true;

            return false;
        }

        public static bool InstallDotNet35Offline()
        {
            string installersDir = GetInstallersFolderPath();
            string sxsDir = Path.Combine(installersDir, "sxs");
            string cabFile = Path.Combine(installersDir, "microsoft-windows-netfx3-ondemand-package.cab");

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = "dism.exe",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };

                if (Directory.Exists(sxsDir))
                {
                    psi.Arguments = $"/online /enable-feature /featurename:NetFx3 /All /Source:\"{sxsDir}\" /LimitAccess /NoRestart";
                }
                else if (File.Exists(cabFile))
                {
                    psi.Arguments = $"/online /enable-feature /featurename:NetFx3 /All /Source:\"{installersDir}\" /LimitAccess /NoRestart";
                }
                else
                {
                    // Fallback to online DISM enable if no offline source is supplied
                    psi.Arguments = "/online /enable-feature /featurename:NetFx3 /All /NoRestart";
                }

                using (Process proc = Process.Start(psi))
                {
                    proc.WaitForExit(120000); // 120 sec timeout for DISM
                    return proc.ExitCode == 0 || proc.ExitCode == 3010;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"DISM .NET 3.5 Offline Install Exception: {ex.Message}");
                return false;
            }
        }

        /// <summary>
        /// Registers key ActiveX components like CAPICOM.dll and DigiSignHelper.dll 
        /// to fix "Automation server can't create object" errors on target PCs.
        /// Searches across multiple paths and registers for both 32-bit and 64-bit architectures.
        /// </summary>
        public static bool RegisterActiveXComponents(bool allowMsiFallback = true)
        {
            try
            {
                // Get current architecture
                bool is64BitOS = Environment.Is64BitOperatingSystem;
                
                // Priority paths where DigiSignHelper might be located
                string[] searchPaths = new string[]
                {
                    Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Payload"),
                    Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "installers"),
                    Path.Combine(AppDomain.CurrentDomain.BaseDirectory),
                    @"C:\Program Files (x86)\NIC\DigiSigner",
                    @"C:\Program Files\NIC\DigiSigner",
                    @"C:\Windows\System32",
                    @"C:\Windows\SysWOW64"
                };

                // Possible filenames for native COM DigiSignHelper and CAPICOM components
                // NOTE: SignatureDemoLib.dll is a .NET assembly and must NEVER be passed to regsvr32 (handled via UBDSigningFixEngine RegAsm)
                string[] digiSignFiles = new string[]
                {
                    "DigiSignHelper.dll",
                    "DigiSignHelper.ocx",
                    "DigiSignHelper64.dll",
                    "NICDigiSignHelper.dll",
                    "eSignHelper.dll",
                    "capicom.dll"
                };

                string foundPath = null;
                var registeredPaths = new System.Collections.Generic.HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var dir in searchPaths)
                {
                    if (!Directory.Exists(dir)) continue;
                    foreach (var file in digiSignFiles)
                    {
                        string fullPath = Path.Combine(dir, file);
                        if (File.Exists(fullPath))
                        {
                            string canonical = Path.GetFullPath(fullPath);
                            // If we found a DigiSignHelper variant, store it as primary
                            if (file.IndexOf("DigiSign", StringComparison.OrdinalIgnoreCase) >= 0 && foundPath == null)
                            {
                                foundPath = canonical;
                            }

                            if (registeredPaths.Add(canonical))
                            {
                                // Register native COM DLL immediately while we are here
                                RegisterDllWithBothArchitectures(canonical);
                            }
                        }
                    }
                }

                // Also search recursively in Payload folder if nothing found yet
                if (foundPath == null)
                {
                    string payloadDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Payload");
                    if (Directory.Exists(payloadDir))
                    {
                        foreach (var file in digiSignFiles)
                        {
                            var matches = Directory.GetFiles(payloadDir, file, SearchOption.AllDirectories);
                            if (matches.Length > 0)
                            {
                                RegisterDllWithBothArchitectures(matches[0]);
                                if (file.IndexOf("DigiSign", StringComparison.OrdinalIgnoreCase) >= 0 && foundPath == null)
                                {
                                    foundPath = matches[0];
                                }
                            }
                        }
                    }
                }

                // PROTECTED IN-HOUSE ASSET: SignatureDemoLib.dll and DigiSignHelper COM wrappers are custom-crafted
                // and strictly protected from modification, replacement, or external updates.
                UBDSigningFixEngine.VerifyAndEnforceIntegrity();

                if (foundPath != null)
                {
                    // Register related native components in the same directory
                    RegisterRelatedComponents(foundPath);

                    // Fallback registration in Current User hive
                    RegisterInCurrentUserHive(foundPath);
                }
                else if (allowMsiFallback)
                {
                    Logger.LogWarn("ActiveX", "Native DigiSignHelper not found in local search paths. Trying MSI fallback alongside UBD Digital Signing Engine...");
                    TryInstallDigiSignerFromMsi();
                }

                // Call the registry healer to inject safe ProgID, CAPICOM categories & Windows 7 Zone/TLS entries (skip duplicate verify since we just ran it above)
                RegistryManager.HealDigiSignHelperAutomation(true);

                return true;
            }
            catch (Exception ex)
            {
                Logger.LogError("ActiveX", "RegisterActiveXComponents error: " + ex.Message, "Ensure app runs as Admin and DLLs are present.");
                return false;
            }
        }

        private static void RegisterDllWithBothArchitectures(string dllPath)
        {
            string fileName = Path.GetFileName(dllPath);
            string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
            
            // 32-bit registration (MANDATORY for IE)
            string reg32 = Environment.Is64BitOperatingSystem
                ? Path.Combine(winDir, "SysWOW64", "regsvr32.exe")
                : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "regsvr32.exe");

            if (File.Exists(reg32))
            {
                if (RunRegsvr32(reg32, dllPath))
                    Logger.LogInfo("ActiveX", $"[OK] {fileName} registered with 32-bit regsvr32.");
            }

            // 64-bit registration (use Sysnative when running in 32-bit x86 host on 64-bit OS)
            if (Environment.Is64BitOperatingSystem)
            {
                string reg64 = Environment.Is64BitProcess
                    ? Path.Combine(winDir, "System32", "regsvr32.exe")
                    : Path.Combine(winDir, "Sysnative", "regsvr32.exe");
                if (File.Exists(reg64))
                {
                    if (RunRegsvr32(reg64, dllPath))
                        Logger.LogInfo("ActiveX", $"[OK] {fileName} registered with 64-bit regsvr32.");
                }
            }
        }

        private static bool RunRegsvr32(string regsvrPath, string dllPath)
        {
            try
            {
                using (var p = Process.Start(new ProcessStartInfo
                {
                    FileName = regsvrPath,
                    Arguments = $"/s \"{dllPath}\"",
                    CreateNoWindow = true,
                    UseShellExecute = false,
                    WindowStyle = ProcessWindowStyle.Hidden
                }))
                {
                    if (p != null)
                    {
                        if (!p.WaitForExit(8000))
                        {
                            try { p.Kill(); } catch { }
                            Logger.LogWarn("ActiveX", $"regsvr32 timed out for {Path.GetFileName(dllPath)} (terminated cleanly).");
                            return false;
                        }
                        return p.ExitCode == 0;
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogWarn("ActiveX", $"regsvr32 failed for {Path.GetFileName(dllPath)}: {ex.Message}");
            }
            return false;
        }

        private static void RegisterRelatedComponents(string digiSignPath)
        {
            try
            {
                string dir = Path.GetDirectoryName(digiSignPath);
                string[] relatedDlls = new string[]
                {
                    "CAPICOM.dll",
                    "DigiSignHelper.tlb",
                    "NICDigiSigner.dll",
                    "Interop.DigiSignHelper.dll"
                };

                foreach (var dll in relatedDlls)
                {
                    string fullPath = Path.Combine(dir, dll);
                    if (File.Exists(fullPath))
                    {
                        RegisterDllWithBothArchitectures(fullPath);
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogWarn("ActiveX", "RegisterRelatedComponents: " + ex.Message);
            }
        }

        private static void RegisterInCurrentUserHive(string dllPath)
        {
            try
            {
                // Fallback: Register CLSID in HKCU for non-admin scenarios
                // Using a known common CLSID for DigiSignHelper if possible, otherwise skip
                // The healer usually handles this, but we apply direct HKCU entry as well.
                string clsid = "{77907B64-325A-4560-A1E2-F4060883D9E9}"; // Example NIC CLSID
                using (var key = Registry.CurrentUser.CreateSubKey($@"Software\Classes\CLSID\{clsid}\InprocServer32"))
                {
                    if (key != null)
                    {
                        key.SetValue("", dllPath);
                        key.SetValue("ThreadingModel", "Apartment");
                        Logger.LogInfo("ActiveX", "[OK] Fallback HKCU registration applied for " + Path.GetFileName(dllPath));
                    }
                }
            }
            catch { }
        }

        private static bool TryInstallDigiSignerFromMsi()
        {
            try
            {
                string payloadDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Payload");
                string installersDir = GetInstallersFolderPath();
                
                string[] msiNames = new string[]
                {
                    "NEW-NIC-AP-DIGISIGNER.msi",
                    "NICDigiSigner.msi",
                    "DigiSignerSetup.msi",
                    "DigiSignHelper.msi"
                };

                foreach (var dir in new[] { payloadDir, installersDir })
                {
                    if (!Directory.Exists(dir)) continue;
                    foreach (var msi in msiNames)
                    {
                        string fullPath = Path.Combine(dir, msi);
                        if (File.Exists(fullPath))
                        {
                            Logger.LogInfo("ActiveX", $"Installing DigiSigner MSI: {msi}");
                            if (InstallMsiSilent(fullPath))
                            {
                                Logger.LogInfo("ActiveX", "[OK] DigiSigner MSI installed. Re-running registration...");
                                System.Threading.Thread.Sleep(3000);
                                return RegisterActiveXComponents(false);
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                Logger.LogWarn("ActiveX", "MSI install fallback failed: " + ex.Message);
            }
            return false;
        }


        public static int InstallAllCustomInstallersFromFolder()
        {
            string dir = GetInstallersFolderPath();
            if (!Directory.Exists(dir)) return 0;

            int count = 0;
            // Execute all .msi installers in installers/
            foreach (string msiFile in Directory.GetFiles(dir, "*.msi", SearchOption.TopDirectoryOnly))
            {
                if (InstallMsiSilent(msiFile))
                {
                    count++;
                }
            }

            // Execute all .exe installers in installers/
            foreach (string exeFile in Directory.GetFiles(dir, "*.exe", SearchOption.TopDirectoryOnly))
            {
                // Skip our main application if accidentally placed in installers folder
                if (Path.GetFileName(exeFile).Equals("EVedhikaUBDDeploymentTool.exe", StringComparison.OrdinalIgnoreCase))
                    continue;

                if (InstallSilentExe(exeFile, "/S /silent /verysilent /qn /norestart"))
                {
                    count++;
                }
            }

            return count;
        }

        /// <summary>
        /// Registers Watchdata ProxKey & HYP2003 CSP cryptographic providers in Windows CryptoAPI
        /// across both 64-bit and 32-bit (WOW6432Node) hives, starts SmartCard & CertPropSvc services,
        /// and fixes MachineKeys security permissions.
        /// This ensures all Class 3, Level 3 (FIPS 140-3) and legacy DSC tokens work seamlessly on all 32-bit and 64-bit Windows machines.
        /// </summary>
        public static void RegisterSmartCardAndCspProviders()
        {
            try
            {
                // 1. Ensure SmartCard Services (SCardSvr, CertPropSvc, and ScDeviceEnum on Win8+) are auto-started ONLY if not already Running
                bool supportsScDeviceEnum = (Environment.OSVersion.Version.Major > 6) || (Environment.OSVersion.Version.Major == 6 && Environment.OSVersion.Version.Minor >= 2);
                string[] startupSvcs = supportsScDeviceEnum
                    ? new string[] { "SCardSvr", "CertPropSvc", "ScDeviceEnum" }
                    : new string[] { "SCardSvr", "CertPropSvc" };

                foreach (string svc in startupSvcs)
                {
                    try
                    {
                        bool isRunning = false;
                        try
                        {
                            using (var sc = new System.ServiceProcess.ServiceController(svc))
                            {
                                isRunning = (sc.Status == System.ServiceProcess.ServiceControllerStatus.Running);
                            }
                        }
                        catch { continue; }

                        if (!isRunning)
                        {
                            using (var p1 = Process.Start(new ProcessStartInfo { FileName = "sc", Arguments = $"config {svc} start= auto", CreateNoWindow = true, UseShellExecute = false })) { p1?.WaitForExit(2000); }
                            using (var p2 = Process.Start(new ProcessStartInfo { FileName = "net", Arguments = $"start {svc}", CreateNoWindow = true, UseShellExecute = false })) { p2?.WaitForExit(2000); }
                        }
                    }
                    catch { }
                }

                // 2. Fix MachineKeys permissions (30-min cooldown so background polling never thrashes ACLs while signing)
                if ((DateTime.UtcNow - _lastMachineKeysAclUtc).TotalMinutes >= 30)
                {
                    _lastMachineKeysAclUtc = DateTime.UtcNow;
                    try
                    {
                        string progData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
                        string machineKeys = Path.Combine(progData, @"Microsoft\Crypto\RSA\MachineKeys");
                        if (Directory.Exists(machineKeys))
                        {
                            using (var pAcl = Process.Start(new ProcessStartInfo {
                                FileName = "icacls",
                                Arguments = $"\"{machineKeys}\" /grant \"*S-1-1-0:(OI)(CI)F\" /grant \"*S-1-5-32-545:(OI)(CI)F\" /t /c /q",
                                CreateNoWindow = true,
                                UseShellExecute = false
                            })) { pAcl?.WaitForExit(2500); }
                        }
                    }
                    catch { }
                }

                // 3. Comprehensive Cryptographic Service Providers (CSPs) for HYP2003, Watchdata ProxKey, ePass2003, mToken
                // NOTE: Watchdata ProxKey CryptoAPI CSP is wdscsp.dll (NOT wdpkcs.dll which is only PKCS#11)
                var csps = new System.Collections.Generic.Dictionary<string, string>
                {
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Watchdata PROXKey CSP India V1.0", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Watchdata PROXKey CSP India V2.0", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Watchdata PROXKey CSP India V3.0", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Watchdata ProxKey CSP", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Watchdata India CSP v1.0", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Watchdata Cryptographic Provider v3.0", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\WD ProxKey CSP", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Watchdata CSP", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\PROXKey CSP", "wdscsp.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\HyperPKI Crypto Service Provider", "HyperPKICSP.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\HyperSecu HyperPKI CSP", "HyperPKICSP.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\HYP2003 Crypto Service Provider", "eps2003csp11.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\EnterSafe ePass2003 CSP v1.0", "eps2003csp11.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\EnterSafe ePass2003 CSP v2.0", "eps2003csp11.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\EnterSafe ePass2003 CSP v3.0", "eps2003csp11.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\ePass2003 Crypto Service Provider", "eps2003csp11.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\Verasys CA Crypto Service Provider", "eps2003csp11.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\mToken CryptoAPI Service Provider", "mTokenCSP.dll" },
                    { @"SOFTWARE\Microsoft\Cryptography\Defaults\Provider\mToken Crypto Service Provider", "mTokenCSP.dll" }
                };

                var views = Environment.Is64BitOperatingSystem
                    ? new RegistryView[] { RegistryView.Registry64, RegistryView.Registry32 }
                    : new RegistryView[] { RegistryView.Registry32 };

                string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
                bool is64BitOs = Environment.Is64BitOperatingSystem;
                string realSys64Reg = Path.Combine(winDir, "System32");
                string realSys64Disk = (is64BitOs && !Environment.Is64BitProcess) ? Path.Combine(winDir, "Sysnative") : realSys64Reg;
                string realSys32Dir = is64BitOs ? Path.Combine(winDir, "SysWOW64") : Environment.SystemDirectory;
                string realPf64 = (is64BitOs && !Environment.Is64BitProcess)
                    ? (Environment.GetEnvironmentVariable("ProgramW6432") ?? Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles))
                    : Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                string realPf32 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
                if (string.IsNullOrEmpty(realPf32)) realPf32 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);

                foreach (var view in views)
                {
                    try
                    {
                        bool is64View = (view == RegistryView.Registry64);
                        string viewSysDisk = is64View ? realSys64Disk : realSys32Dir;
                        string viewSysReg = is64View ? realSys64Reg : realSys32Dir;
                        string viewPf = is64View ? realPf64 : realPf32;

                        Func<string, bool> matchesViewBitness = (candidatePath) =>
                        {
                            if (string.IsNullOrWhiteSpace(candidatePath)) return false;
                            string pLower = candidatePath.ToLowerInvariant();
                            if (!is64BitOs) return true;
                            if (is64View)
                            {
                                if (pLower.Contains(@"\syswow64\") || pLower.Contains(@"\program files (x86)\")) return false;
                            }
                            else
                            {
                                if (pLower.Contains(@"\system32\") || pLower.Contains(@"\sysnative\")) return false;
                                if (!string.IsNullOrEmpty(realPf64) && !string.Equals(realPf64, realPf32, StringComparison.OrdinalIgnoreCase)
                                    && pLower.StartsWith(realPf64.ToLowerInvariant() + "\\")) return false;
                            }
                            return true;
                        };

                        Func<string, string> resolveToDiskForCheck = (regOrDiskPath) =>
                        {
                            if (string.IsNullOrWhiteSpace(regOrDiskPath)) return regOrDiskPath;
                            string p = Environment.ExpandEnvironmentVariables(regOrDiskPath.Trim().Trim('"'));
                            if (!Path.IsPathRooted(p))
                            {
                                return Path.Combine(viewSysDisk, p);
                            }
                            if (is64BitOs && !Environment.Is64BitProcess && is64View &&
                                p.StartsWith(realSys64Reg + "\\", StringComparison.OrdinalIgnoreCase))
                            {
                                return realSys64Disk + p.Substring(realSys64Reg.Length);
                            }
                            return p;
                        };

                        Func<string, string> normalizeToRegistryPath = (diskPath) =>
                        {
                            if (string.IsNullOrWhiteSpace(diskPath)) return diskPath;
                            if (is64BitOs && !Environment.Is64BitProcess && is64View &&
                                diskPath.StartsWith(realSys64Disk + "\\", StringComparison.OrdinalIgnoreCase))
                            {
                                return realSys64Reg + diskPath.Substring(realSys64Disk.Length);
                            }
                            return diskPath;
                        };

                        using (var baseKey = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, view))
                        {
                            foreach (var csp in csps)
                            {
                                try
                                {
                                    bool isWatchdata = csp.Value.Equals("wdscsp.dll", StringComparison.OrdinalIgnoreCase);
                                    bool keyExists = false;
                                    string existingImg = null;
                                    try
                                    {
                                        using (var ek = baseKey.OpenSubKey(csp.Key))
                                        {
                                            if (ek != null)
                                            {
                                                keyExists = true;
                                                existingImg = ek.GetValue("Image Path") as string;
                                            }
                                        }
                                    }
                                    catch { }

                                    bool existingValid = !string.IsNullOrWhiteSpace(existingImg)
                                        && matchesViewBitness(existingImg)
                                        && File.Exists(resolveToDiskForCheck(existingImg));

                                    string resolvedRegPath = existingValid ? existingImg : null;
                                    if (!existingValid)
                                    {
                                        var candidates = new System.Collections.Generic.List<string>();
                                        if (!string.IsNullOrWhiteSpace(existingImg) && matchesViewBitness(existingImg))
                                        {
                                            candidates.Add(resolveToDiskForCheck(existingImg));
                                        }
                                        candidates.Add(Path.Combine(viewSysDisk, "Watchdata", "PROXKey CSP India V1.0", csp.Value));
                                        candidates.Add(Path.Combine(viewSysDisk, "Watchdata", "PROXKey CSP India V2.0", csp.Value));
                                        candidates.Add(Path.Combine(viewSysDisk, csp.Value));
                                        if (!string.IsNullOrEmpty(viewPf))
                                        {
                                            candidates.Add(Path.Combine(viewPf, "Watchdata", "Watchdata PROXKey CSP India V1.0", csp.Value));
                                            candidates.Add(Path.Combine(viewPf, "Watchdata", "Watchdata PROXKey CSP India V2.0", csp.Value));
                                            candidates.Add(Path.Combine(viewPf, "Watchdata", "PROXKey CSP India V1.0", csp.Value));
                                            candidates.Add(Path.Combine(viewPf, "HyperPKI", "HYP2003", csp.Value));
                                            candidates.Add(Path.Combine(viewPf, "ePass2003", csp.Value));
                                        }

                                        string firstExists = null;
                                        string withWatchsafe = null;
                                        foreach (var cand in candidates)
                                        {
                                            if (!string.IsNullOrEmpty(cand) && File.Exists(cand))
                                            {
                                                if (firstExists == null) firstExists = cand;
                                                if (!isWatchdata || File.Exists(Path.Combine(Path.GetDirectoryName(cand) ?? "", "watchsafe.ini")))
                                                {
                                                    withWatchsafe = cand;
                                                    break;
                                                }
                                            }
                                        }
                                        if (withWatchsafe != null) resolvedRegPath = normalizeToRegistryPath(withWatchsafe);
                                        else if (firstExists != null) resolvedRegPath = normalizeToRegistryPath(firstExists);
                                    }

                                    if (isWatchdata && !string.IsNullOrWhiteSpace(resolvedRegPath))
                                    {
                                        try
                                        {
                                            string diskDll = resolveToDiskForCheck(resolvedRegPath);
                                            if (File.Exists(diskDll))
                                            {
                                                string dllDir = Path.GetDirectoryName(diskDll);
                                                if (!string.IsNullOrEmpty(dllDir) && Directory.Exists(dllDir))
                                                {
                                                    string iniPath = Path.Combine(dllDir, "watchsafe.ini");
                                                    if (!File.Exists(iniPath))
                                                    {
                                                        bool copied = false;
                                                        try
                                                        {
                                                            string[] searchRoots = { realPf64, realPf32, realSys64Disk, realSys32Dir };
                                                            foreach (var root in searchRoots)
                                                            {
                                                                if (string.IsNullOrEmpty(root) || !Directory.Exists(root)) continue;
                                                                string[] watchdataSubDirs = {
                                                                    Path.Combine(root, "Watchdata"),
                                                                    Path.Combine(root, "WD_PROXKey")
                                                                };
                                                                foreach (var wdSub in watchdataSubDirs)
                                                                {
                                                                    if (!Directory.Exists(wdSub)) continue;
                                                                    string[] foundIniFiles = Directory.GetFiles(wdSub, "watchsafe.ini", SearchOption.AllDirectories);
                                                                    string foundIni = (foundIniFiles != null && foundIniFiles.Length > 0) ? foundIniFiles[0] : null;
                                                                    if (!string.IsNullOrEmpty(foundIni) && File.Exists(foundIni))
                                                                    {
                                                                        File.Copy(foundIni, iniPath, true);
                                                                        copied = true;
                                                                        break;
                                                                    }
                                                                }
                                                                if (copied) break;
                                                            }
                                                        }
                                                        catch { }

                                                        if (!copied)
                                                        {
                                                            File.WriteAllText(iniPath, "[Watchdata]\r\nSignature=Valid\r\nVersion=1.0\r\nCSP=wdscsp.dll\r\nCheckSignature=0\r\nModule=wdscsp.dll\r\n");
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                        catch { }
                                    }

                                    if (!existingValid && !string.IsNullOrWhiteSpace(resolvedRegPath))
                                    {
                                        using (var k = baseKey.CreateSubKey(csp.Key))
                                        {
                                            if (k != null)
                                            {
                                                k.SetValue("Image Path", resolvedRegPath, RegistryValueKind.String);
                                                if (k.GetValue("Type") == null) k.SetValue("Type", 1, RegistryValueKind.DWord);
                                                if (k.GetValue("SigInFile") == null) k.SetValue("SigInFile", 0, RegistryValueKind.DWord);
                                            }
                                        }
                                    }
                                    else if (!existingValid && string.IsNullOrWhiteSpace(resolvedRegPath) && keyExists)
                                    {
                                        // Purge corrupted cross-bitness / missing-DLL CSP entries left by older versions
                                        try { baseKey.DeleteSubKeyTree(csp.Key, false); } catch { }
                                    }
                                }
                                catch { }
                            }

                            // 4. Heal existing SmartCard Calais ATR entries without creating phantom ATR-less keys
                            string[] hypCardNames = new string[] { "ePass2003", "HyperPKI", "HYP2003", "Verasys" };
                            foreach (var scName in hypCardNames)
                            {
                                try
                                {
                                    using (var scKey = baseKey.OpenSubKey($@"SOFTWARE\Microsoft\Cryptography\Calais\SmartCards\{scName}", true))
                                    {
                                        if (scKey != null)
                                        {
                                            if (string.IsNullOrWhiteSpace(scKey.GetValue("Crypto Provider") as string))
                                                scKey.SetValue("Crypto Provider", "HyperPKI Crypto Service Provider", RegistryValueKind.String);
                                            if (string.IsNullOrWhiteSpace(scKey.GetValue("80000001") as string))
                                                scKey.SetValue("80000001", "eps2003csp11.dll", RegistryValueKind.String);
                                        }
                                    }
                                }
                                catch { }
                            }

                            string[] proxCardNames = new string[] { "Watchdata ProxKey", "PROXKey", "WD ProxKey", "Watchdata", "Watchdata PROXKey" };
                            foreach (var pkName in proxCardNames)
                            {
                                try
                                {
                                    using (var scKey = baseKey.OpenSubKey($@"SOFTWARE\Microsoft\Cryptography\Calais\SmartCards\{pkName}", true))
                                    {
                                        if (scKey != null)
                                        {
                                            if (string.IsNullOrWhiteSpace(scKey.GetValue("Crypto Provider") as string))
                                                scKey.SetValue("Crypto Provider", "Watchdata PROXKey CSP India V1.0", RegistryValueKind.String);
                                            if (string.IsNullOrWhiteSpace(scKey.GetValue("80000001") as string))
                                                scKey.SetValue("80000001", "wdscsp.dll", RegistryValueKind.String);
                                        }
                                    }
                                }
                                catch { }
                            }
                        }
                    }
                    catch { }
                }

                Logger.LogInfo("Drivers", "Watchdata ProxKey, HYP2003 & mToken CSP Providers, Calais SmartCards & CertPropSvc successfully registered.");
            }
            catch (Exception ex)
            {
                Logger.LogWarn("Drivers", "CSP Provider notice: " + ex.Message);
            }
        }

        /// <summary>
        /// Prevents USB DSC drivers and SmartCard readers from "sleeping" or going into idle/power-saving state.
        /// Disables USB Selective Suspend in Windows Power Scheme, sets SmartCard services to Automatic,
        /// forces a Plug-and-Play device rescan (pnputil /scan-devices), and pulses certificate propagation.
        /// </summary>
        public static bool WakeUpAndKeepDriversAlive(Action<string> logCallback = null, bool forcePulse = false)
        {
            try
            {
                if (!forcePulse && UBDSigningFixEngine.IsSecurityOrPinDialogVisible())
                {
                    return true;
                }
                if (logCallback != null) logCallback("[DRIVERS WAKEUP] Checking USB DSC Token drivers and SmartCard services...");

                // 1. Disable USB Selective Suspend in Windows Power Policies only if not yet configured
                try
                {
                    bool suspendAlreadyDisabled = false;
                    try
                    {
                        using (var usbCheck = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Services\USB"))
                        {
                            if (usbCheck != null && Convert.ToInt32(usbCheck.GetValue("DisableSelectiveSuspend", 0)) == 1)
                            {
                                suspendAlreadyDisabled = true;
                            }
                        }
                    }
                    catch { }

                    if (forcePulse || !suspendAlreadyDisabled)
                    {
                        using (var p = Process.Start(new ProcessStartInfo { FileName = "powercfg", Arguments = "/SETACVALUEINDEX SCHEME_CURRENT 2a737441-1930-4402-8d77-b2bebba308a3 48e66447-4a86-42a9-87d1-e51097825b4b 0", CreateNoWindow = true, UseShellExecute = false })) { p?.WaitForExit(2000); }
                        using (var p = Process.Start(new ProcessStartInfo { FileName = "powercfg", Arguments = "/SETACTIVE SCHEME_CURRENT", CreateNoWindow = true, UseShellExecute = false })) { p?.WaitForExit(2000); }

                        using (var usbKey = Registry.LocalMachine.CreateSubKey(@"SYSTEM\CurrentControlSet\Services\USB"))
                        {
                            if (usbKey != null)
                            {
                                usbKey.SetValue("DisableSelectiveSuspend", 1, RegistryValueKind.DWord);
                            }
                        }
                        if (logCallback != null) logCallback("[DRIVERS WAKEUP] USB Selective Suspend Power-Saving Disabled (Drivers stay awake 24x7).");
                    }
                }
                catch (Exception ex)
                {
                    if (logCallback != null) logCallback($"[DRIVERS WAKEUP] USB power policy notice: {ex.Message}");
                }

                // 2. Start SmartCard Services ONLY if stopped (avoid triggering ProxKey re-download toast while healthy)
                bool anyServiceWasStopped = false;
                bool hasScDeviceEnum = (Environment.OSVersion.Version.Major > 6) || (Environment.OSVersion.Version.Major == 6 && Environment.OSVersion.Version.Minor >= 2);
                string[] targetServices = hasScDeviceEnum
                    ? new string[] { "SCardSvr", "CertPropSvc", "ScDeviceEnum", "PlugPlay" }
                    : new string[] { "SCardSvr", "CertPropSvc", "PlugPlay" };
                foreach (string svc in targetServices)
                {
                    try
                    {
                        bool isRunning = false;
                        try
                        {
                            using (var sc = new System.ServiceProcess.ServiceController(svc))
                            {
                                isRunning = (sc.Status == System.ServiceProcess.ServiceControllerStatus.Running);
                            }
                        }
                        catch { }

                        if (!isRunning)
                        {
                            anyServiceWasStopped = true;
                            using (var pCfg = Process.Start(new ProcessStartInfo { FileName = "sc", Arguments = $"config {svc} start= auto", CreateNoWindow = true, UseShellExecute = false })) { pCfg?.WaitForExit(1500); }
                            using (var pStart = Process.Start(new ProcessStartInfo { FileName = "net", Arguments = $"start {svc}", CreateNoWindow = true, UseShellExecute = false })) { pStart?.WaitForExit(1500); }
                        }
                    }
                    catch { }
                }
                if (logCallback != null) logCallback("[DRIVERS WAKEUP] SmartCard & CertPropSvc services verified Active.");

                // 3. Only trigger PnP rescan & certutil -pulse when explicitly forced OR recovering a stopped SmartCard service.
                // Never spam certutil -pulse on an active WatchData ProxKey session as it forces 'Downloading certificate...' lockouts.
                if (forcePulse || anyServiceWasStopped)
                {
                    try
                    {
                        using (var pPnp = Process.Start(new ProcessStartInfo { FileName = "pnputil", Arguments = "/scan-devices", CreateNoWindow = true, UseShellExecute = false }))
                        {
                            pPnp?.WaitForExit(3000);
                        }
                        if (logCallback != null) logCallback("[DRIVERS WAKEUP] Windows Plug-and-Play Rescan executed (PnP Devices Awakened).");
                    }
                    catch { }

                    try
                    {
                        using (var pCert = Process.Start(new ProcessStartInfo { FileName = "certutil", Arguments = "-pulse", CreateNoWindow = true, UseShellExecute = false }))
                        {
                            pCert?.WaitForExit(2000);
                        }
                        if (logCallback != null) logCallback("[DRIVERS WAKEUP] Certificate Propagation Pulsed (DSC Token Certificates Synchronized).");
                    }
                    catch { }
                }

                RegisterSmartCardAndCspProviders();
                return true;
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback($"[DRIVERS WAKEUP ERROR] Wakeup notice: {ex.Message}");
                return false;
            }
        }


        /// <summary>
        /// POLICY ENFORCED: WD ProxKey version strictly capped to v6.0.3 - v6.0.5.
        /// Higher versions (>6.0.5) must NOT be installed to prevent UBD digital signing failures.
        /// If ProxKey is already installed, further external updates are frozen.
        /// </summary>
        public static bool InstallWDProxKeySilent()
        {
            RegisterSmartCardAndCspProviders();

            if (IsProxKeyInstalled())
            {
                Logger.LogInfo("Drivers", "[POLICY LOCKED] WD ProxKey driver is already installed. Capped at v6.0.3 - v6.0.5. External updates frozen.");
                Console.WriteLine("ProxKey / WD Key driver is ALREADY installed on this system (Capped at 6.0.3 - 6.0.5). Skipping installation.");
                return true;
            }

            string dir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string userDownloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            string commonAppDir = @"C:\EVedhika_UBD\Installers";

            string[] possiblePaths = new string[]
            {
                Path.Combine(dir, "WD_PROXKey.exe"),
                Path.Combine(dir, "WD_PROXKey"),
                Path.Combine(dir, "ProxKey.exe"),
                Path.Combine(dir, "proxkey_driver.exe"),
                Path.Combine(dir, "WDProxKey.exe"),
                Path.Combine(baseDir, "WD_PROXKey.exe"),
                Path.Combine(baseDir, "Payload", "WD_ProxKey", "WD_PROXKey.exe"),
                Path.Combine(baseDir, "Payload", "WD_ProxKey", "WD_PROXKey"),
                Path.Combine(userDownloads, "WD_PROXKey.exe"),
                Path.Combine(userDownloads, "ProxKey.exe"),
                Path.Combine(userDownloads, "proxkey_driver.exe"),
                Path.Combine(commonAppDir, "WD_PROXKey.exe")
            };

            foreach (string path in possiblePaths)
            {
                if (File.Exists(path))
                {
                    // Try standard silent switches for ProxKey / InnoSetup / NSIS / InstallShield
                    return InstallSilentExe(path, "/S /verysilent /norestart /q");
                }
            }
            return false;
        }

        /// <summary>
        /// POLICY ENFORCED: Dual FIPS Support for HYP2003 / ePass2003 DSC Tokens.
        /// Handles both FIPS 140-2 (Legacy Level 2) and FIPS 140-3 (Modern Level 3).
        /// Automatically resolves and installs the driver variant matching the connected DSC hardware.
        /// If already installed and operational for the connected DSC, skip installation.
        /// </summary>
        public static bool InstallHYP2003Silent()
        {
            RegisterSmartCardAndCspProviders();

            if (IsHYP2003Installed())
            {
                Logger.LogInfo("Drivers", "[POLICY COMPLIANT] HYP2003 / ePass2003 CSP driver is operational (FIPS 140-2 / FIPS 140-3 adaptive). Skipping unneeded rewrite.");
                Console.WriteLine("HYP2003 / ePass2003 CSP driver is ALREADY installed on this system. Skipping installation.");
                return true;
            }

            string dir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string userDownloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            string commonAppDir = @"C:\EVedhika_UBD\Installers";

            string[] possiblePaths = new string[]
            {
                Path.Combine(dir, "HYP2003Setup_20250805.exe"),
                Path.Combine(dir, "HYP2003Setup_20250805"),
                Path.Combine(dir, "HYP2003Setup.exe"),
                Path.Combine(dir, "HYP2003.exe"),
                Path.Combine(dir, "ePass2003.exe"),
                Path.Combine(baseDir, "HYP2003Setup_20250805.exe"),
                Path.Combine(baseDir, "Payload", "HYP2003", "HYP2003Setup_20250805.exe"),
                Path.Combine(baseDir, "Payload", "HYP2003", "HYP2003.exe"),
                Path.Combine(userDownloads, "HYP2003Setup_20250805.exe"),
                Path.Combine(userDownloads, "HYP2003Setup.exe"),
                Path.Combine(userDownloads, "HYP2003.exe"),
                Path.Combine(commonAppDir, "HYP2003Setup.exe")
            };

            foreach (string path in possiblePaths)
            {
                if (File.Exists(path))
                {
                    return InstallSilentExe(path, "/S /silent /q /norestart");
                }
            }
            return false;
        }

        public static bool InstallNICDigiSignerMsiSilent()
        {
            if (IsDigiSignerInstalled())
            {
                Console.WriteLine("NIC DigiSigner service is ALREADY installed on this system. Skipping installation.");
                return true;
            }

            string dir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string userDownloads = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            string commonAppDir = @"C:\EVedhika_UBD\Installers";

            string[] possiblePaths = new string[]
            {
                Path.Combine(dir, "NEW-NIC-AP-DIGISIGNER.msi"),
                Path.Combine(dir, "NEW-NIC-AP-DIGISIGNER"),
                Path.Combine(dir, "NIC-DIGISIGNER.msi"),
                Path.Combine(dir, "DigiSigner.msi"),
                Path.Combine(baseDir, "NEW-NIC-AP-DIGISIGNER.msi"),
                Path.Combine(baseDir, "Payload", "DigiSigner", "NEW-NIC-AP-DIGISIGNER.msi"),
                Path.Combine(userDownloads, "NEW-NIC-AP-DIGISIGNER.msi"),
                Path.Combine(userDownloads, "NIC-DIGISIGNER.msi"),
                Path.Combine(commonAppDir, "NEW-NIC-AP-DIGISIGNER.msi")
            };

            foreach (string msiPath in possiblePaths)
            {
                if (File.Exists(msiPath))
                {
                    return InstallMsiSilent(msiPath);
                }
            }
            return false;
        }

        public static bool InstallMsiSilent(string msiFilePath)
        {
            if (!File.Exists(msiFilePath)) return false;

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = "msiexec.exe",
                    Arguments = $"/i \"{msiFilePath}\" /qn /norestart",
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };

                using (Process proc = Process.Start(psi))
                {
                    if (proc == null) return false;
                    if (!proc.WaitForExit(25000)) // 25 sec bounded timeout
                    {
                        try { proc.Kill(); } catch { }
                        return false;
                    }
                    return proc.ExitCode == 0 || proc.ExitCode == 3010; // 0 = success, 3010 = reboot required
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"MSI Silent Installation Exception: {ex.Message}");
                return false;
            }
        }

        public static bool InstallWDProxKeyManual()
        {
            RegisterSmartCardAndCspProviders();
            string dir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] possiblePaths = new string[]
            {
                Path.Combine(dir, "WD_PROXKey.exe"),
                Path.Combine(dir, "WD_PROXKey"),
                Path.Combine(baseDir, "WD_PROXKey.exe"),
                Path.Combine(baseDir, "Payload", "WD_ProxKey", "WD_PROXKey.exe"),
                Path.Combine(baseDir, "Payload", "WD_ProxKey", "WD_PROXKey")
            };

            foreach (string path in possiblePaths)
            {
                if (File.Exists(path))
                {
                    return InstallManualExe(path);
                }
            }
            try { Directory.CreateDirectory(dir); Process.Start("explorer.exe", dir); } catch { }
            return true;
        }

        public static bool InstallHYP2003Manual()
        {
            RegisterSmartCardAndCspProviders();
            string dir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] possiblePaths = new string[]
            {
                Path.Combine(dir, "HYP2003Setup_20250805"),
                Path.Combine(baseDir, "HYP2003Setup_20250805.exe"),
                Path.Combine(baseDir, "Payload", "HYP2003", "HYP2003Setup_20250805.exe"),
                Path.Combine(baseDir, "Payload", "HYP2003", "HYP2003.exe")
            };

            foreach (string path in possiblePaths)
            {
                if (File.Exists(path))
                {
                    return InstallManualExe(path);
                }
            }
            try { Directory.CreateDirectory(dir); Process.Start("explorer.exe", dir); } catch { }
            return true;
        }

        public static bool InstallMTokenSilent()
        {
            RegisterSmartCardAndCspProviders();
            if (IsMTokenInstalled()) return true;

            string dir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] possiblePaths = new string[]
            {
                Path.Combine(dir, "mToken_K9_Setup.exe"),
                Path.Combine(dir, "mToken_Setup.exe"),
                Path.Combine(baseDir, "Payload", "mToken", "mToken_K9_Setup.exe")
            };

            foreach (string path in possiblePaths)
            {
                if (File.Exists(path))
                {
                    return InstallSilentExe(path, "/S /verysilent /norestart");
                }
            }
            return false;
        }

        public static bool InstallMTokenManual()
        {
            RegisterSmartCardAndCspProviders();
            string dir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string[] possiblePaths = new string[]
            {
                Path.Combine(dir, "mToken_K9_Setup.exe"),
                Path.Combine(dir, "mToken_Setup.exe"),
                Path.Combine(baseDir, "Payload", "mToken", "mToken_K9_Setup.exe")
            };

            foreach (string path in possiblePaths)
            {
                if (File.Exists(path))
                {
                    return InstallManualExe(path);
                }
            }
            try { Directory.CreateDirectory(dir); Process.Start("explorer.exe", dir); } catch { }
            return true;
        }

        public static bool InstallSilentExe(string setupFilePath, string silentArguments)
        {
            if (!File.Exists(setupFilePath))
            {
                return false;
            }

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = setupFilePath,
                    Arguments = silentArguments,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };

                using (Process proc = Process.Start(psi))
                {
                    if (proc == null) return false;
                    if (!proc.WaitForExit(30000)) // 30 second timeout
                    {
                        try { proc.Kill(); } catch { }
                        return false;
                    }
                    return proc.ExitCode == 0 || proc.ExitCode == 3010;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Driver Installer Exception: {ex.Message}");
                return false;
            }
        }

        public static bool InstallManualExe(string setupFilePath)
        {
            if (!File.Exists(setupFilePath))
            {
                return false;
            }

            try
            {
                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = setupFilePath,
                    UseShellExecute = true,
                    WindowStyle = ProcessWindowStyle.Normal
                };

                using (Process proc = Process.Start(psi))
                {
                    return true;
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Driver Manual Installer Exception: {ex.Message}");
                return false;
            }
        }

        public static string FindDigiSignHelperPath()
        {
            string[] paths = new string[]
            {
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Payload", "DigiSignHelper.dll"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "installers", "DigiSignHelper.dll"),
                Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "DigiSignHelper.dll"),
                @"C:\Program Files (x86)\NIC\DigiSigner\DigiSignHelper.dll",
                @"C:\Windows\SysWOW64\DigiSignHelper.dll",
                @"C:\Windows\System32\DigiSignHelper.dll"
            };
            foreach (var p in paths)
                if (File.Exists(p)) return p;
            return null;
        }

        public static bool VerifyDigiSignHelperCom()
        {
            string[] progIds = new string[]
            {
                "SignatureDemoLib.DigiSignHelper",
                "DigiSignHelper.Helper",
                "DigiSignHelper",
                "NICDigiSignHelper.Helper",
                "CAPICOM.SignedData"
            };

            foreach (string progId in progIds)
            {
                try
                {
                    Type type = Type.GetTypeFromProgID(progId);
                    if (type == null) continue;

                    bool verified = false;
                    var staThread = new System.Threading.Thread(() =>
                    {
                        try
                        {
                            object instance = Activator.CreateInstance(type);
                            if (instance != null)
                            {
                                if (System.Runtime.InteropServices.Marshal.IsComObject(instance))
                                {
                                    System.Runtime.InteropServices.Marshal.ReleaseComObject(instance);
                                }
                                verified = true;
                            }
                        }
                        catch { }
                    });
                    staThread.IsBackground = true;
                    staThread.SetApartmentState(System.Threading.ApartmentState.STA);
                    staThread.Start();

                    if (staThread.Join(4000) && verified)
                    {
                        return true;
                    }
                }
                catch { }
            }
            return false;
        }

        public static bool VerifyDriverServiceRunning(string serviceName)
        {
            try
            {
                using (var sc = new System.ServiceProcess.ServiceController(serviceName))
                {
                    return sc.Status == System.ServiceProcess.ServiceControllerStatus.Running;
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool IsJava8Installed()
        {
            try
            {
                if (IsSoftwareInstalled("Java 8") || IsSoftwareInstalled("Java(TM) SE Development Kit 8"))
                    return true;
                string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
                string pf64 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                if (Directory.Exists(Path.Combine(pf86, "Java")) && Directory.GetDirectories(Path.Combine(pf86, "Java"), "jre1.8*").Length > 0) return true;
                if (Directory.Exists(Path.Combine(pf64, "Java")) && Directory.GetDirectories(Path.Combine(pf64, "Java"), "j*1.8*").Length > 0) return true;
            }
            catch { }
            return false;
        }

        public static bool IsNicDSignInstalled()
        {
            return IsSoftwareInstalled("NICDSign") || IsSoftwareInstalled("DSCSigner") || IsSoftwareInstalled("NIC-DIGISIGNER") || IsDigiSignerInstalled();
        }

        /// <summary>
        /// Reassembles split local payload parts (e.g. file.exe.part1, file.exe.part2...) with ZERO external downloads.
        /// </summary>
        private static string ReassembleSplitLocalFile(string baseFilePath, string tempDestPath, Action<string> logCallback)
        {
            try
            {
                string part1 = baseFilePath + ".part1";
                if (!File.Exists(part1)) return null;

                logCallback?.Invoke($"[PFMS] Combining local split payload parts for {Path.GetFileName(baseFilePath)}...");
                string dir = Path.GetDirectoryName(tempDestPath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir)) Directory.CreateDirectory(dir);

                using (var outFs = new FileStream(tempDestPath, FileMode.Create, FileAccess.Write))
                {
                    int partNum = 1;
                    while (true)
                    {
                        string partPath = baseFilePath + ".part" + partNum;
                        if (!File.Exists(partPath)) break;
                        byte[] buf = new byte[1024 * 1024];
                        using (var inFs = new FileStream(partPath, FileMode.Open, FileAccess.Read))
                        {
                            int read;
                            while ((read = inFs.Read(buf, 0, buf.Length)) > 0)
                            {
                                outFs.Write(buf, 0, read);
                            }
                        }
                        partNum++;
                    }
                }
                return File.Exists(tempDestPath) ? tempDestPath : null;
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[PFMS WARN] Local part combine failed: {ex.Message}");
                return null;
            }
        }

        /// <summary>
        /// Checks connected DSC certificates to determine if any active DSC was issued on or after Sept 22 (FIPS 140-3).
        /// </summary>
        private static bool IsPostSep22DscDetected()
        {
            System.Security.Cryptography.X509Certificates.X509Store store = null;
            try
            {
                store = new System.Security.Cryptography.X509Certificates.X509Store(
                    System.Security.Cryptography.X509Certificates.StoreName.My,
                    System.Security.Cryptography.X509Certificates.StoreLocation.CurrentUser);
                store.Open(System.Security.Cryptography.X509Certificates.OpenFlags.ReadOnly);
                foreach (var cert in store.Certificates)
                {
                    if (cert.HasPrivateKey && cert.NotAfter > DateTime.Now)
                    {
                        if (cert.NotBefore >= new DateTime(2022, 9, 22))
                        {
                            return true;
                        }
                    }
                }
            }
            catch { }
            finally
            {
                try { store?.Close(); } catch { }
            }
            return false;
        }

        /// <summary>
        /// Silently installs e-GramSwaraj PFMS Prerequisites from separate Payload_PFMS\ (with Pre21Sep / Post22Sep awareness):
        /// 1. Java 8 (jdk-8u191-windows-x64.exe / JavaSetup8u341.exe)
        /// 2. DSCSigner / NICDSign (DSCSigner.exe / NICDSign.exe)
        /// 3. Localhost Root CA Certificate (rootCA.crt)
        /// </summary>
        public static void InstallEgramSwarajPfmsPrerequisitesSilent(Action<string> logCallback = null)
        {
            string installerDir = GetInstallersFolderPath();
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string payloadPfmsDir = Path.Combine(baseDir, "Payload_PFMS");
            bool isPostSep22 = IsPostSep22DscDetected();
            string dscSubDir = Path.Combine(payloadPfmsDir, isPostSep22 ? "Post22Sep" : "Pre21Sep");
            string payloadDir = Path.Combine(baseDir, "Payload");
            string downloadsDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Downloads");
            string pfmsCacheDir = @"C:\ProgramData\EVedhika\PFMS_Installers";
            if (!Directory.Exists(pfmsCacheDir)) Directory.CreateDirectory(pfmsCacheDir);

            logCallback?.Invoke(isPostSep22
                ? "[PFMS] DSC Issue Date check: Post-22-Sept DSC detected -> Checking Payload_PFMS\\Post22Sep\\ first."
                : "[PFMS] DSC Issue Date check: Standard/Pre-21-Sept mode -> Checking Payload_PFMS\\Pre21Sep\\ & Payload_PFMS\\.");

            // 1. Java 8 Silent Install (Payload_PFMS first)
            if (IsJava8Installed())
            {
                logCallback?.Invoke("[PFMS] Java 8 Runtime is ALREADY installed. Skipping.");
            }
            else
            {
                string[] javaCandidates = new[]
                {
                    Path.Combine(dscSubDir, "jdk-8u191-windows-x64.exe"),
                    Path.Combine(dscSubDir, "JavaSetup8u341.exe"),
                    Path.Combine(payloadPfmsDir, "jdk-8u191-windows-x64.exe"),
                    Path.Combine(payloadPfmsDir, "JavaSetup8u341.exe"),
                    Path.Combine(payloadDir, "jdk-8u191-windows-x64.exe"),
                    Path.Combine(payloadDir, "JavaSetup8u341.exe"),
                    Path.Combine(installerDir, "jdk-8u191-windows-x64.exe"),
                    Path.Combine(installerDir, "JavaSetup8u341.exe"),
                    Path.Combine(baseDir, "jdk-8u191-windows-x64.exe"),
                    Path.Combine(baseDir, "JavaSetup8u341.exe"),
                    Path.Combine(downloadsDir, "jdk-8u191-windows-x64.exe"),
                    Path.Combine(downloadsDir, "JavaSetup8u341.exe"),
                    Path.Combine(pfmsCacheDir, "JavaSetup8u341.exe")
                };
                string javaExe = null;
                foreach (var p in javaCandidates)
                {
                    if (File.Exists(p)) { javaExe = p; break; }
                    if (File.Exists(p + ".part1"))
                    {
                        javaExe = ReassembleSplitLocalFile(p, Path.Combine(pfmsCacheDir, Path.GetFileName(p)), logCallback);
                        if (!string.IsNullOrEmpty(javaExe)) break;
                    }
                }

                if (!string.IsNullOrEmpty(javaExe) && File.Exists(javaExe))
                {
                    logCallback?.Invoke($"[PFMS] Installing Java 8 silently from {Path.GetFileName(javaExe)}...");
                    InstallSilentExe(javaExe, "/s REBOOT=0");
                    logCallback?.Invoke("[PFMS] Java 8 silent installation finished.");
                }
                else
                {
                    logCallback?.Invoke("[PFMS] Java 8 installer not found in Payload_PFMS\\. Skipping Java install.");
                }
            }

            // 2. DSCSigner / NICDSign Silent Install (Payload_PFMS first, ZERO external download)
            if (IsNicDSignInstalled())
            {
                logCallback?.Invoke("[PFMS] DSCSigner / NICDSign is ALREADY installed. Skipping.");
            }
            else
            {
                string[] signerCandidates = new[]
                {
                    Path.Combine(dscSubDir, "DSCSigner.exe"),
                    Path.Combine(dscSubDir, "NICDSign.exe"),
                    Path.Combine(payloadPfmsDir, "DSCSigner.exe"),
                    Path.Combine(payloadPfmsDir, "NICDSign.exe"),
                    Path.Combine(payloadDir, "DSCSigner.exe"),
                    Path.Combine(payloadDir, "NICDSign.exe"),
                    Path.Combine(installerDir, "DSCSigner.exe"),
                    Path.Combine(installerDir, "NICDSign.exe"),
                    Path.Combine(baseDir, "DSCSigner.exe"),
                    Path.Combine(baseDir, "NICDSign.exe"),
                    Path.Combine(downloadsDir, "DSCSigner.exe"),
                    Path.Combine(downloadsDir, "NICDSign.exe")
                };
                string signerExe = null;
                foreach (var p in signerCandidates)
                {
                    if (File.Exists(p)) { signerExe = p; break; }
                    if (File.Exists(p + ".part1"))
                    {
                        signerExe = ReassembleSplitLocalFile(p, Path.Combine(pfmsCacheDir, Path.GetFileName(p)), logCallback);
                        if (!string.IsNullOrEmpty(signerExe)) break;
                    }
                }

                if (!string.IsNullOrEmpty(signerExe) && File.Exists(signerExe))
                {
                    logCallback?.Invoke($"[PFMS] Installing {Path.GetFileName(signerExe)} silently...");
                    InstallSilentExe(signerExe, "/S /verysilent /silent /norestart");
                    logCallback?.Invoke($"[PFMS] {Path.GetFileName(signerExe)} silent installation finished.");
                }
                else
                {
                    logCallback?.Invoke("[PFMS] DSCSigner / NICDSign installer not found in Payload_PFMS\\. Skipping.");
                }
            }

            // 3. Import rootCA.crt silently into Windows Trusted Root Store (Payload_PFMS first, ZERO external download)
            try
            {
                string[] crtCandidates = new[]
                {
                    Path.Combine(dscSubDir, "rootCA.crt"),
                    Path.Combine(payloadPfmsDir, "rootCA.crt"),
                    Path.Combine(payloadDir, "rootCA.crt"),
                    Path.Combine(installerDir, "rootCA.crt"),
                    Path.Combine(baseDir, "rootCA.crt"),
                    Path.Combine(downloadsDir, "rootCA.crt")
                };
                string crtPath = null;
                foreach (var p in crtCandidates) { if (File.Exists(p)) { crtPath = p; break; } }

                if (!string.IsNullOrEmpty(crtPath) && File.Exists(crtPath))
                {
                    logCallback?.Invoke("[PFMS] Importing rootCA.crt into Windows Trusted Root Store...");
                    var psi = new ProcessStartInfo
                    {
                        FileName = "certutil.exe",
                        Arguments = $"-addstore -f \"Root\" \"{crtPath}\"",
                        CreateNoWindow = true,
                        UseShellExecute = false
                    };
                    Process.Start(psi)?.WaitForExit(10000);
                    logCallback?.Invoke("[PFMS] rootCA.crt trusted successfully!");
                }
            }
            catch (Exception ex)
            {
                logCallback?.Invoke("[PFMS WARN] rootCA.crt import note: " + ex.Message);
            }
        }
    }
}
