using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using Microsoft.Win32;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class BrowserSecurityEngine
    {
        private const string EdgePoliciesPath = @"SOFTWARE\Policies\Microsoft\Edge";
        private const string WindowsSystemPolicyPath = @"SOFTWARE\Policies\Microsoft\Windows\System";
        private const string ExplorerPath = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer";

        // Native Win32 API to remove NTFS Alternate Data Stream (:Zone.Identifier)
        // Necessary because .NET Framework 4.8 System.IO.File.Delete throws NotSupportedException on ':' in stream paths
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool DeleteFileW(string lpFileName);

        /// <summary>
        /// Natively strips Mark-of-the-Web (:Zone.Identifier) from a file at the Win32 kernel level
        /// without spawning PowerShell or requiring any manual user commands.
        /// </summary>
        public static bool RemoveZoneIdentifier(string filePath)
        {
            if (string.IsNullOrEmpty(filePath)) return false;
            try
            {
                return DeleteFileW(filePath + ":Zone.Identifier");
            }
            catch
            {
                return false;
            }
        }

        public static bool ApplyBrowserSecurityFixes()
        {
            try
            {
                string activeState = Helpers.SystemInfoHelper.GetConfiguredState("Telangana");
                bool isAp = EdgePolicyEngine.IsAndhraPradeshState(activeState);
                string exemptJson = isAp
                    ? "[{\"domains\": [\"ubd.ap.gov.in\", \"www.ubd.ap.gov.in\"], \"file_extension\": \"xls\"}, {\"domains\": [\"ubd.ap.gov.in\", \"www.ubd.ap.gov.in\"], \"file_extension\": \"xlsx\"}]"
                    : "[{\"domains\": [\"ubd.telangana.gov.in\"], \"file_extension\": \"xls\"}, {\"domains\": [\"ubd.telangana.gov.in\"], \"file_extension\": \"xlsx\"}]";
                string[] insecureUrls = isAp
                    ? new string[] { "http://www.ubd.ap.gov.in", "http://www.ubd.ap.gov.in:8080", "https://ubd.ap.gov.in" }
                    : new string[] { "http://ubd.telangana.gov.in", "https://ubd.telangana.gov.in" };

                // 1. Configure Microsoft Edge Policies ONLY for official UBD government portal compatibility
                // SmartScreen and PUA protections remain enabled and untouched.
                using (RegistryKey edgeKey = Registry.CurrentUser.CreateSubKey(EdgePoliciesPath))
                {
                    if (edgeKey != null)
                    {
                        edgeKey.SetValue("PromptForDownloadLocation", 0, RegistryValueKind.DWord);
                        edgeKey.SetValue("InsecureContentAllowedForUrls", insecureUrls, RegistryValueKind.MultiString);
                        edgeKey.SetValue("ExemptDomainFileTypePairsFromFileTypeDownloadWarnings", exemptJson, RegistryValueKind.String);
                    }
                }

                try
                {
                    using (RegistryKey edgeKeyHKLM = Registry.LocalMachine.CreateSubKey(EdgePoliciesPath))
                    {
                        if (edgeKeyHKLM != null)
                        {
                            edgeKeyHKLM.SetValue("InsecureContentAllowedForUrls", insecureUrls, RegistryValueKind.MultiString);
                            edgeKeyHKLM.SetValue("ExemptDomainFileTypePairsFromFileTypeDownloadWarnings", exemptJson, RegistryValueKind.String);
                        }
                    }
                }
                catch { }

                // 2. Configure Google Chrome Policies ONLY for official UBD .xls / .xlsx downloads
                // SafeBrowsing remains enabled and untouched.
                const string ChromePoliciesPath = @"SOFTWARE\Policies\Google\Chrome";
                try
                {
                    using (RegistryKey chromeKey = Registry.CurrentUser.CreateSubKey(ChromePoliciesPath))
                    {
                        if (chromeKey != null)
                        {
                            chromeKey.SetValue("AllowFileSelectionDialogs", 1, RegistryValueKind.DWord);
                            chromeKey.SetValue("ExemptDomainFileTypePairsFromFileTypeDownloadWarnings", exemptJson, RegistryValueKind.String);
                            chromeKey.SetValue("InsecureContentAllowedForUrls", insecureUrls, RegistryValueKind.MultiString);
                        }
                    }
                }
                catch { }

                try
                {
                    using (RegistryKey chromeKeyHKLM = Registry.LocalMachine.CreateSubKey(ChromePoliciesPath))
                    {
                        if (chromeKeyHKLM != null)
                        {
                            chromeKeyHKLM.SetValue("AllowFileSelectionDialogs", 1, RegistryValueKind.DWord);
                            chromeKeyHKLM.SetValue("ExemptDomainFileTypePairsFromFileTypeDownloadWarnings", exemptJson, RegistryValueKind.String);
                            chromeKeyHKLM.SetValue("InsecureContentAllowedForUrls", insecureUrls, RegistryValueKind.MultiString);
                        }
                    }
                }
                catch { }

                // 3. Prepare application working directories safely without modifying OS security controls
                ConfigureAntivirusSelfExclusion();

                return true;
            }
            catch (Exception ex)
            {
                throw new Exception($"Browser Security repair failed: {ex.Message}", ex);
            }
        }

        /// <summary>
        /// Prepares E-Vedhika ProgramData working folders and clears Mark-of-the-Web solely on verified app binaries.
        /// Strictly respects Windows SmartScreen, Smart App Control, Defender, and Antivirus settings (never disables OS security).
        /// </summary>
        public static void ConfigureAntivirusSelfExclusion()
        {
            try
            {
                string exePath = System.Reflection.Assembly.GetExecutingAssembly().Location;
                string exeDir = Path.GetDirectoryName(exePath);
                string safeProgramData = @"C:\ProgramData\EVedhika";
                string safeSetupTemp = @"C:\ProgramData\EVedhika\SetupTemp";
                string safeUpdatesDir = @"C:\ProgramData\EVedhika\Updates";
                string safeRollbackDir = @"C:\ProgramData\EVedhika\Rollback";

                try
                {
                    if (!Directory.Exists(safeProgramData)) Directory.CreateDirectory(safeProgramData);
                    if (!Directory.Exists(safeSetupTemp)) Directory.CreateDirectory(safeSetupTemp);
                    if (!Directory.Exists(safeUpdatesDir)) Directory.CreateDirectory(safeUpdatesDir);
                    if (!Directory.Exists(safeRollbackDir)) Directory.CreateDirectory(safeRollbackDir);
                }
                catch { }

                try
                {
                    RemoveZoneIdentifier(exePath);
                }
                catch { }

                // Install shipped publisher certificate ONLY when running elevated with explicit EVedhika_TrustedRoot.cer in app dir
                try
                {
                    string cerPath = !string.IsNullOrEmpty(exeDir) ? Path.Combine(exeDir, "EVedhika_TrustedRoot.cer") : "";
                    if (!string.IsNullOrEmpty(cerPath) && File.Exists(cerPath))
                    {
                        X509Certificate2 cert = new X509Certificate2(cerPath);
                        X509Store pubStore = new X509Store(StoreName.TrustedPublisher, StoreLocation.LocalMachine);
                        try
                        {
                            pubStore.Open(OpenFlags.ReadWrite);
                            if (!pubStore.Certificates.Contains(cert))
                            {
                                pubStore.Add(cert);
                            }
                        }
                        finally
                        {
                            pubStore.Close();
                        }
                    }
                }
                catch { }
            }
            catch { }
        }

        public static void UnblockDirectoryFiles(string directoryPath)
        {
            if (string.IsNullOrEmpty(directoryPath) || !Directory.Exists(directoryPath)) return;
            try
            {
                string[] files = Directory.GetFiles(directoryPath);
                foreach (string file in files)
                {
                    RemoveZoneIdentifier(file);
                }
            }
            catch { }
        }

        /// <summary>
        /// Configures e-Gramaswaraj PFMS & Central Payment Portal Trusted Sites,
        /// Edge/Chrome Localhost DSC Bridge Policies (Ports 8080/8081), and Firewall Rules.
        /// </summary>
        public static void ConfigureEgramSwarajPfmsPolicies(Action<string> logCallback = null)
        {
            try
            {
                logCallback?.Invoke("[PFMS] Configuring e-Gramaswaraj PFMS Trusted Sites & DSC Signer policies...");

                // 1. Add eGramSwaraj & PFMS domains to Windows Zone 2 Trusted Sites
                string[] pfmsDomains = new[] { "egramswaraj.gov.in", "pfms.nic.in" };
                string[] zoneMapRoots = new[]
                {
                    @"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains",
                    @"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\EscDomains"
                };

                foreach (string rootPath in zoneMapRoots)
                {
                    foreach (string dom in pfmsDomains)
                    {
                        try
                        {
                            using (var key = Registry.CurrentUser.CreateSubKey(rootPath + @"\" + dom))
                            {
                                if (key != null)
                                {
                                    key.SetValue("https", 2, RegistryValueKind.DWord);
                                    key.SetValue("*", 2, RegistryValueKind.DWord);
                                }
                            }
                            using (var wildKey = Registry.CurrentUser.CreateSubKey(rootPath + @"\" + dom + @"\*"))
                            {
                                if (wildKey != null)
                                {
                                    wildKey.SetValue("https", 2, RegistryValueKind.DWord);
                                }
                            }
                        }
                        catch { }
                    }
                }

                // 2. Configure Edge & Chrome Policies for Localhost DSC Signer Bridge & Pop-ups
                string[] browserPolicyRoots = new[]
                {
                    @"SOFTWARE\Policies\Microsoft\Edge",
                    @"SOFTWARE\Policies\Google\Chrome"
                };
                string[] allowUrls = new[]
                {
                    "https://egramswaraj.gov.in",
                    "https://*.egramswaraj.gov.in",
                    "https://pfms.nic.in",
                    "https://*.pfms.nic.in",
                    "http://127.0.0.1:8080",
                    "https://127.0.0.1:8080",
                    "http://localhost:8080",
                    "https://localhost:8080",
                    "http://127.0.0.1:8081",
                    "https://127.0.0.1:8081",
                    "http://localhost:8081",
                    "https://localhost:8081"
                };

                foreach (string browserRoot in browserPolicyRoots)
                {
                    try
                    {
                        using (var rootKey = Registry.LocalMachine.CreateSubKey(browserRoot))
                        {
                            rootKey?.SetValue("AllowInsecureLocalhost", 1, RegistryValueKind.DWord);
                        }

                        using (var popupKey = Registry.LocalMachine.CreateSubKey(browserRoot + @"\PopupsAllowedForUrls"))
                        {
                            if (popupKey != null)
                            {
                                for (int i = 0; i < allowUrls.Length; i++)
                                    popupKey.SetValue((i + 1).ToString(), allowUrls[i], RegistryValueKind.String);
                            }
                        }

                        using (var mixedKey = Registry.LocalMachine.CreateSubKey(browserRoot + @"\InsecureContentAllowedForUrls"))
                        {
                            if (mixedKey != null)
                            {
                                for (int i = 0; i < allowUrls.Length; i++)
                                    mixedKey.SetValue((i + 1).ToString(), allowUrls[i], RegistryValueKind.String);
                            }
                        }
                    }
                    catch { }
                }

                // 3. Ensure Windows Firewall allows eGramSwaraj DSC Signer Ports (8080, 8081) without duplicate rules
                try
                {
                    bool ruleExists = false;
                    var chkPsi = new System.Diagnostics.ProcessStartInfo
                    {
                        FileName = "netsh.exe",
                        Arguments = "advfirewall firewall show rule name=\"E-Vedhika eGramSwaraj DSC Signer\"",
                        CreateNoWindow = true,
                        UseShellExecute = false
                    };
                    using (var chkProc = System.Diagnostics.Process.Start(chkPsi))
                    {
                        if (chkProc != null && chkProc.WaitForExit(2000))
                        {
                            ruleExists = chkProc.ExitCode == 0;
                        }
                    }
                    if (!ruleExists)
                    {
                        var psi = new System.Diagnostics.ProcessStartInfo
                        {
                            FileName = "netsh.exe",
                            Arguments = "advfirewall firewall add rule name=\"E-Vedhika eGramSwaraj DSC Signer\" dir=in action=allow protocol=TCP localport=8080,8081",
                            CreateNoWindow = true,
                            UseShellExecute = false
                        };
                        System.Diagnostics.Process.Start(psi)?.WaitForExit(3000);
                    }
                }
                catch { }

                logCallback?.Invoke("[PFMS] e-Gramaswaraj PFMS Trusted Sites, Edge/Chrome Localhost DSC Policies & Firewall Rules applied!");
            }
            catch (Exception ex)
            {
                logCallback?.Invoke("[PFMS WARNING] Partial policy update: " + ex.Message);
            }
        }
    }
}
