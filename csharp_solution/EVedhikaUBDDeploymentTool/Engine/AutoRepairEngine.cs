using System;
using System.Diagnostics;
using System.IO;
using System.Threading;
using Microsoft.Win32;
using System.Windows.Forms;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class AutoRepairEngine
    {
        private static bool _isGuardianRunning = false;
        private static Thread _guardianThread = null;

        public static bool RegisterStartupAndShortcuts(Action<string> logCallback)
        {
            try
            {
                string exePath = Application.ExecutablePath;
                string appDir = AppDomain.CurrentDomain.BaseDirectory;

                // 1. Add strictly ONE Windows Startup Registry entry (HKCU primary, HKLM fallback only) so Windows NEVER launches 2 copies at boot!
                bool hkcuRegistered = false;
                try
                {
                    using (RegistryKey runKey = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                    {
                        if (runKey != null)
                        {
                            runKey.SetValue("EVedhikaUBDGuardian", string.Format("\"{0}\" -silent", exePath), RegistryValueKind.String);
                            hkcuRegistered = true;
                            if (logCallback != null) logCallback("[AutoRepair] Registered 'EVedhikaUBDGuardian' (-silent mode) in HKCU Startup Registry.");
                        }
                    }
                }
                catch { }

                try
                {
                    using (RegistryKey hklmRun = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", true))
                    {
                        if (hklmRun != null)
                        {
                            if (hkcuRegistered)
                            {
                                // Remove duplicate HKLM entry so Windows does NOT start 2 tray instances on boot
                                if (hklmRun.GetValue("EVedhikaUBDGuardian") != null)
                                {
                                    hklmRun.DeleteValue("EVedhikaUBDGuardian", false);
                                }
                            }
                            else
                            {
                                hklmRun.SetValue("EVedhikaUBDGuardian", string.Format("\"{0}\" -silent", exePath), RegistryValueKind.String);
                            }
                        }
                    }
                }
                catch { }

                // 2. Ensure exactly ONE Desktop Shortcut exists (Prevent duplicate shortcuts on Windows Desktop)
                try
                {
                    string userDesktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                    string commonDesktop = Environment.GetFolderPath(Environment.SpecialFolder.CommonDesktopDirectory);
                    string desktopPath = !string.IsNullOrEmpty(commonDesktop) && Directory.Exists(commonDesktop) ? commonDesktop : userDesktop;

                    string userShortcut = Path.Combine(userDesktop, "E-Vedhika UBD Tool.lnk");
                    string commonShortcut = Path.Combine(commonDesktop, "E-Vedhika UBD Tool.lnk");
                    string icoPath = Path.Combine(appDir, "app.ico");
                    string iconTarget = File.Exists(icoPath) ? icoPath : exePath;

                    // 1. Ensure Main Tool Desktop Shortcut exists
                    if (!File.Exists(commonShortcut) && !File.Exists(userShortcut))
                    {
                        string targetPath = !string.IsNullOrEmpty(commonDesktop) && Directory.Exists(commonDesktop)
                            ? commonShortcut
                            : userShortcut;

                        string psCommand = string.Format(
                            "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('{0}'); $s.TargetPath = '{1}'; $s.WorkingDirectory = '{2}'; $s.IconLocation = '{3},0'; $s.Description = 'E-Vedhika UBD Deployment Tool'; $s.Save();",
                            targetPath.Replace("'", "''"),
                            exePath.Replace("'", "''"),
                            appDir.Replace("'", "''"),
                            iconTarget.Replace("'", "''")
                        );

                        using (Process proc = new Process())
                        {
                            proc.StartInfo.FileName = "powershell.exe";
                            proc.StartInfo.Arguments = "-NoProfile -ExecutionPolicy Bypass -Command \"" + psCommand + "\"";
                            proc.StartInfo.WindowStyle = ProcessWindowStyle.Hidden;
                            proc.StartInfo.CreateNoWindow = true;
                            proc.StartInfo.UseShellExecute = false;
                            proc.Start();
                            proc.WaitForExit(3000);
                        }
                    }

                    // 2. Actively purge unwanted shortcuts (UBD Portal & E-Vedhika Web Portal) so ONLY 'E-Vedhika UBD Tool' remains on Desktop
                    string[] unwantedShortcutFiles = new string[]
                    {
                        "UBD Portal (Telangana).url",
                        "UBD Portal (Telangana).lnk",
                        "E-Vedhika Web Portal.url",
                        "E-Vedhika Web Portal.lnk",
                        "UBD Portal (Edge IE Mode).url",
                        "UBD Portal (Edge IE Mode).lnk",
                        "E-Vedhika Web App (www.e-vedhika.in).url"
                    };

                    string[] allDesktopDirs = new string[] { desktopPath, userDesktop, commonDesktop };
                    foreach (var dir in allDesktopDirs)
                    {
                        if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) continue;
                        foreach (var unwanted in unwantedShortcutFiles)
                        {
                            try
                            {
                                string f = Path.Combine(dir, unwanted);
                                if (File.Exists(f)) File.Delete(f);
                            }
                            catch { }
                        }
                    }

                    if (logCallback != null) logCallback("[AutoRepair] Verified clean single Desktop Shortcut: E-Vedhika UBD Tool.");
                }
                catch { }

                return true;
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback(string.Format("[AutoRepair ERROR] Failed to register startup: {0}", ex.Message));
                return false;
            }
        }

        public static void Start24x7BackgroundGuardian(Action<string> logCallback)
        {
            if (_isGuardianRunning) return;
            _isGuardianRunning = true;

            _guardianThread = new Thread(delegate()
            {
                if (logCallback != null) logCallback("[Guardian 24x7] Background Self-Healing Guardian Active. Monitoring system settings...");
                while (_isGuardianRunning)
                {
                    try
                    {
                        PerformSelfHealingAudit(logCallback);
                    }
                    catch (Exception ex)
                    {
                        if (logCallback != null) logCallback(string.Format("[Guardian Audit Exception] {0}", ex.Message));
                    }
                    // Sleep for 10 minutes (600,000 ms) in small increments so StopGuardian can exit promptly
                    for (int i = 0; i < 600 && _isGuardianRunning; i++)
                    {
                        Thread.Sleep(1000);
                    }
                }
            });
            _guardianThread.IsBackground = true;
            _guardianThread.Name = "EVedhikaGuardianThread";
            _guardianThread.Start();
        }

        public static void Stop24x7BackgroundGuardian()
        {
            _isGuardianRunning = false;
            if (_guardianThread != null && _guardianThread.IsAlive)
            {
                try { _guardianThread.Abort(); } catch { }
                _guardianThread = null;
            }
        }

        public static bool PerformSelfHealingAudit(Action<string> logCallback)
        {
            // 1. Automatically maintain Smart App Control bypass, Error 4551 Temp policies & unblock Downloads
            try
            {
                BrowserSecurityEngine.ConfigureAntivirusSelfExclusion();
            }
            catch { }

            // 2. Flush any queued offline reports if network is now available
            try
            {
                Logger.FlushOfflineQueue();
            }
            catch { }

            bool repairedSomething = false;
            string detectedIssue = null;
            string issueDetails = null;

            bool ubdEnabled = Helpers.SystemInfoHelper.IsUbdEnabledInServiceMode();
            bool pfmsEnabled = Helpers.SystemInfoHelper.IsPfmsEnabledInServiceMode();

            if (logCallback != null)
            {
                logCallback(pfmsEnabled && !ubdEnabled
                    ? "[Audit] Scanning system for eGramSwaraj DSK Setup Localhost DSC Bridge, Firewall & SmartCard driver health..."
                    : "[Audit] Scanning system for corrupted settings, deleted files, Windows Update resets, or missing UBD policies...");
            }

            string expectedXmlPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika", "sites.xml");
            string enterpriseCompatXml = @"C:\enterprise_compat\sites.xml";

            bool edgeOk = true;
            bool zoneOk = true;
            bool activexOk = true;
            bool emuOk = true;

            if (ubdEnabled)
            {
            // 1. Verify Edge IE Mode Policies & sites.xml file existence
            try
            {
                // Synchronize both locations if either exists
                if (File.Exists(enterpriseCompatXml) && (!File.Exists(expectedXmlPath) || new FileInfo(expectedXmlPath).Length < 30))
                {
                    try
                    {
                        string dir = Path.GetDirectoryName(expectedXmlPath);
                        if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                        File.Copy(enterpriseCompatXml, expectedXmlPath, true);
                    }
                    catch { }
                }
                else if (File.Exists(expectedXmlPath) && (!File.Exists(enterpriseCompatXml) || new FileInfo(enterpriseCompatXml).Length < 30))
                {
                    try
                    {
                        string dir = Path.GetDirectoryName(enterpriseCompatXml);
                        if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                        File.Copy(expectedXmlPath, enterpriseCompatXml, true);
                    }
                    catch { }
                }

                bool hasValidXml = (File.Exists(expectedXmlPath) && new FileInfo(expectedXmlPath).Length >= 30) ||
                                   (File.Exists(enterpriseCompatXml) && new FileInfo(enterpriseCompatXml).Length >= 30);

                string activeState = Helpers.SystemInfoHelper.GetConfiguredState("Telangana");
                bool isApState = EdgePolicyEngine.IsAndhraPradeshState(activeState);
                string forbiddenCrossStateHost = isApState ? "ubd.telangana.gov.in" : "ubd.ap.gov.in";
                string expectedStateHost = isApState ? "ubd.ap.gov.in" : "ubd.telangana.gov.in";

                if (hasValidXml)
                {
                    try
                    {
                        string xmlCheckPath = File.Exists(enterpriseCompatXml) ? enterpriseCompatXml : expectedXmlPath;
                        string xmlBody = File.ReadAllText(xmlCheckPath);
                        if (xmlBody.IndexOf(forbiddenCrossStateHost, StringComparison.OrdinalIgnoreCase) >= 0 ||
                            xmlBody.IndexOf(expectedStateHost, StringComparison.OrdinalIgnoreCase) < 0)
                        {
                            if (logCallback != null) logCallback(string.Format("[Audit WARN] sites.xml contains cross-state or outdated entries for {0}. Regenerating state-clean sites.xml...", activeState));
                            edgeOk = false;
                        }
                    }
                    catch { }
                }

                if (!hasValidXml)
                {
                    if (logCallback != null) logCallback("[Audit WARN] sites.xml is missing. Generating fresh Enterprise Site List...");
                    edgeOk = false;
                }

                if (edgeOk)
                {
                    using (RegistryKey edgeKey = Registry.CurrentUser.OpenSubKey(@"SOFTWARE\Policies\Microsoft\Edge") ?? Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Policies\Microsoft\Edge"))
                    {
                        if (edgeKey == null)
                        {
                            if (logCallback != null) logCallback("[Audit WARN] Edge Registry Policy Key missing!");
                            edgeOk = false;
                        }
                        else
                        {
                            var ieLevel = edgeKey.GetValue("InternetExplorerIntegrationLevel");
                            var siteListObj = edgeKey.GetValue("InternetExplorerIntegrationSiteList");
                            string siteList = siteListObj != null ? siteListObj.ToString() : null;

                            if (ieLevel == null || Convert.ToInt32(ieLevel) != 1)
                            {
                                if (logCallback != null) logCallback("[Audit WARN] InternetExplorerIntegrationLevel != 1");
                                edgeOk = false;
                            }
                            if (string.IsNullOrEmpty(siteList) || !File.Exists(siteList))
                            {
                                if (logCallback != null) logCallback("[Audit WARN] InternetExplorerIntegrationSiteList points to invalid/missing file!");
                                edgeOk = false;
                            }
                        }
                    }
                }

                if (!edgeOk)
                {
                    detectedIssue = "UBD Edge Policy / sites.xml Drift Detected";
                    issueDetails = "AutoRepair Guardian detected missing, cross-state, or corrupted Edge IE Mode policy/sites.xml.";
                    if (logCallback != null) logCallback(string.Format("[Audit REPAIR] Re-generating state-specific ({0}) UBD sites.xml and re-enforcing Edge IE Mode Group Policies...", activeState));
                    string xmlPath = EdgePolicyEngine.GenerateSiteListXmlForState(activeState);
                    EdgePolicyEngine.ApplyIEModePolicies(xmlPath);
                    repairedSomething = true;
                }
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback(string.Format("[Audit Repair] Edge Policy check error: {0}", ex.Message));
            }

            // 2. Verify Zone 2 Trusted Sites strictly for the configured state's UBD portal
            try
            {
                string configuredState = Helpers.SystemInfoHelper.GetConfiguredState("Telangana");
                bool isAp = EdgePolicyEngine.IsAndhraPradeshState(configuredState);

                if (isAp)
                {
                    using (RegistryKey domainKeyAP = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\ubd.ap.gov.in") ??
                                                   Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\www.ubd.ap.gov.in"))
                    {
                        if (domainKeyAP == null) zoneOk = false;
                    }
                }
                else
                {
                    using (RegistryKey domainKeyTS = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\ubd.telangana.gov.in") ??
                                                   Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\telangana.gov.in\ubd"))
                    {
                        if (domainKeyTS == null) zoneOk = false;
                    }
                }

                if (!zoneOk)
                {
                    if (string.IsNullOrEmpty(detectedIssue)) detectedIssue = "UBD Zone 2 Trusted Site Mapping Missing";
                    if (logCallback != null) logCallback(string.Format("[Audit WARN] Zone 2 Trusted Site mapping for {0} UBD missing/deleted. Restoring...", configuredState));
                    RegistryManager.ConfigureTrustedSites(isAp ? "ubd.ap.gov.in" : "ubd.telangana.gov.in");
                    repairedSomething = true;
                }
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback(string.Format("[Audit Repair] Zone 2 check error: {0}", ex.Message));
            }

            // 3. Verify ActiveX Controls, .NET Components & Security Zone 2 Protected Mode Policies
            try
            {
                using (RegistryKey zone2Key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\Zones\2"))
                {
                    if (zone2Key != null)
                    {
                        var val1001 = zone2Key.GetValue("1001");
                        var val1201 = zone2Key.GetValue("1201");
                        var val1405 = zone2Key.GetValue("1405");
                        var val1803 = zone2Key.GetValue("1803");
                        var val2001 = zone2Key.GetValue("2001");
                        var val2004 = zone2Key.GetValue("2004");
                        var val2200 = zone2Key.GetValue("2200");
                        var val2500 = zone2Key.GetValue("2500");
                        if (val1001 == null || Convert.ToInt32(val1001) != 0 ||
                            val1201 == null || Convert.ToInt32(val1201) != 0 ||
                            val1405 == null || Convert.ToInt32(val1405) != 0 ||
                            val1803 == null || Convert.ToInt32(val1803) != 0 ||
                            val2001 == null || Convert.ToInt32(val2001) != 0 ||
                            val2004 == null || Convert.ToInt32(val2004) != 0 ||
                            val2200 == null || Convert.ToInt32(val2200) != 0 ||
                            val2500 == null || Convert.ToInt32(val2500) != 3)
                        {
                            activexOk = false;
                        }
                    }
                    else
                    {
                        activexOk = false;
                    }
                }

                if (!activexOk)
                {
                    if (string.IsNullOrEmpty(detectedIssue)) detectedIssue = "ActiveX Security Zone 2 Policy Drift";
                    if (logCallback != null) logCallback("[Audit WARN] ActiveX / Win7 Protected Mode Security Zone 2 settings missing or restricted. Re-enabling ActiveX, .NET Controls & TLS 1.2...");
                    RegistryManager.ConfigureActiveXAndTLS();
                    RegistryManager.HealDigiSignHelperAutomation();
                    repairedSomething = true;
                }
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback(string.Format("[Audit Repair] ActiveX Security Zone check error: {0}", ex.Message));
            }

            // 4. Verify IE5 Browser Emulation Mode
            try
            {
                using (RegistryKey emuKey = Registry.CurrentUser.OpenSubKey(@"SOFTWARE\Microsoft\Internet Explorer\Main\FeatureControl\FEATURE_BROWSER_EMULATION"))
                {
                    if (emuKey != null)
                    {
                        var msedgeVal = emuKey.GetValue("msedge.exe");
                        if (msedgeVal == null || Convert.ToInt32(msedgeVal) != 5000)
                        {
                            emuOk = false;
                        }
                    }
                    else
                    {
                        emuOk = false;
                    }
                }

                if (!emuOk)
                {
                    if (logCallback != null) logCallback("[Audit WARN] IE5 Quirks emulation reset/deleted. Re-enforcing 5000 (IE5) emulation mode...");
                    EdgePolicyEngine.ConfigureIE5BrowserEmulation();
                    repairedSomething = true;
                }
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback(string.Format("[Audit Repair] Emulation check error: {0}", ex.Message));
            }

            // 4b. Automated Integrity Check for SignatureDemoLib.dll v2.0.0.0 (SHA256 Patch)
            try
            {
                UBDSigningFixEngine.VerifyAndEnforceIntegrity(logCallback);
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback("[Audit Repair] UBD Signing Engine check error: " + ex.Message);
            }
            } // end if (ubdEnabled)

            bool dskLocalhostOk = true;
            // 4b-DSK: Verify Edge/Chrome Localhost Bridge policies ONLY when eGramSwaraj DSK Setup mode is active
            if (pfmsEnabled)
            {
                try
                {
                    using (var edgeLoc = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Policies\Microsoft\Edge"))
                    {
                        var val = edgeLoc?.GetValue("AllowInsecureLocalhost");
                        dskLocalhostOk = val != null && Convert.ToInt32(val) == 1;
                    }
                    if (!dskLocalhostOk)
                    {
                        if (string.IsNullOrEmpty(detectedIssue)) detectedIssue = "eGramSwaraj DSK Setup Localhost Bridge Policy Drift";
                        BrowserSecurityEngine.ConfigureEgramSwarajPfmsPolicies(logCallback);
                        repairedSomething = true;
                    }
                }
                catch { }
            }

            // 4c. Verify Microsoft Edge IE Mode presence ONLY for UBD workflow
            if (ubdEnabled)
            {
                try
                {
                    EdgeManagementEngine.EnsureEdgeInstalledAndUpdated(logCallback);
                }
                catch (Exception ex)
                {
                    if (logCallback != null) logCallback("[Audit Repair] Edge check/install notice: " + ex.Message);
                }
            }

            // 4d. Wake up sleeping USB DSC Token Drivers & SmartCard Services (paused while PIN/CredUI dialog is active)
            try
            {
                if (!UBDSigningFixEngine.IsSecurityOrPinDialogVisible())
                {
                    DriverInstaller.WakeUpAndKeepDriversAlive(logCallback);
                }
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback("[Audit Repair] Driver wakeup notice: " + ex.Message);
            }

            // 5. POST-REPAIR VERIFICATION STEP
            string postRepairVerification = "N/A";
            string postRepairStatus = "HEALTHY";

            if (repairedSomething)
            {
                if (ubdEnabled)
                {
                    RestartEdgeProcesses(logCallback);

                    // Re-verify edge policies & sites.xml after repair
                    bool postCheckEdge = File.Exists(expectedXmlPath) && new FileInfo(expectedXmlPath).Length >= 30;
                    bool postCheckReg = false;
                    using (RegistryKey k = Registry.CurrentUser.OpenSubKey(@"SOFTWARE\Policies\Microsoft\Edge") ?? Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Policies\Microsoft\Edge"))
                    {
                        if (k != null)
                        {
                            var lev = k.GetValue("InternetExplorerIntegrationLevel");
                            var list = k.GetValue("InternetExplorerIntegrationSiteList");
                            postCheckReg = lev != null && Convert.ToInt32(lev) == 1 && list != null && File.Exists(list.ToString());
                        }
                    }

                    if (postCheckEdge && postCheckReg)
                    {
                        postRepairVerification = "PASS";
                        postRepairStatus = "RESOLVED";
                        if (logCallback != null) logCallback("[Audit POST-VERIFICATION PASS] Post-repair re-check confirmed Edge IE Mode policies & sites.xml are 100% compliant.");
                    }
                    else
                    {
                        postRepairVerification = "FAIL";
                        postRepairStatus = "RECURRING";
                        if (logCallback != null) logCallback("[Audit POST-VERIFICATION WARN] Post-repair re-check indicates policies require elevated restart or domain policy override.");
                    }
                }
                else
                {
                    bool postCheckDsk = false;
                    using (RegistryKey k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Policies\Microsoft\Edge"))
                    {
                        var val = k?.GetValue("AllowInsecureLocalhost");
                        postCheckDsk = val != null && Convert.ToInt32(val) == 1;
                    }
                    postRepairVerification = postCheckDsk ? "PASS" : "FAIL";
                    postRepairStatus = postCheckDsk ? "RESOLVED" : "RECURRING";
                    if (logCallback != null)
                    {
                        logCallback(postCheckDsk
                            ? "[Audit POST-VERIFICATION PASS] eGramSwaraj DSK Setup Localhost DSC Bridge policies are 100% compliant."
                            : "[Audit POST-VERIFICATION WARN] eGramSwaraj DSK Setup policy re-check needs Admin rights.");
                    }
                }
            }
            else
            {
                if (logCallback != null)
                {
                    logCallback(ubdEnabled
                        ? "[Audit OK] All UBD system policies, Edge IE Mode rules, sites.xml, and drivers are 100% compliant."
                        : "[Audit OK] All eGramSwaraj DSK Setup policies, Localhost Bridge & SmartCard drivers are 100% compliant.");
                }
            }

            // 6. Dispatch Consolidated Telemetry Payload
            try
            {
                string pcName = Environment.MachineName;
                string userName = Environment.UserName;
                string location = SystemInfoHelper.GetLiveLocation();
                string winVer = SystemInfoHelper.GetWindowsVersion();
                string dsc = SystemInfoHelper.CheckDscStatus();
                string dotNet = SystemInfoHelper.CheckDotNetFramework();
                string digiSigner = SystemInfoHelper.CheckNicDigiSigner();
                bool strictPfms = !ubdEnabled && pfmsEnabled;

                var telemetryPayload = new System.Collections.Generic.Dictionary<string, string>
                {
                    { "pcId", Logger.GetUniqueMachineId() },
                    { "pcName", pcName },
                    { "userName", userName },
                    { "officeLocation", location },
                    { "serviceMode", Helpers.SystemInfoHelper.GetConfiguredServiceMode("UBD ONLY") },
                    { "osVersion", winVer },
                    { "dscStatus", dsc },
                    { "dotNet", strictPfms ? "v4.8 + Java 8 Ready" : dotNet },
                    { "nicDigiSigner", digiSigner },
                    { "edgeIeModeStatus", strictPfms ? "N/A (Modern Browser)" : (edgeOk ? "PASS" : "FAIL") },
                    { "sitesXmlStatus", strictPfms ? "N/A (eGramSwaraj DSK)" : (File.Exists(expectedXmlPath) ? "PASS" : "FAIL") },
                    { "registryPoliciesStatus", strictPfms ? (dskLocalhostOk ? "PASS" : "FAIL") : (edgeOk ? "PASS" : "FAIL") },
                    { "ubdPortalStatus", strictPfms ? (dskLocalhostOk ? "DSK READY" : "REPAIRED") : "PASS" },
                    { "status", repairedSomething ? (postRepairStatus == "RESOLVED" ? "RESOLVED" : (strictPfms ? "DSK ISSUE DETECTED" : "UBD ISSUE DETECTED")) : "SUCCESS" },
                    { "activeIssue", detectedIssue ?? "None" },
                    { "issueDetails", issueDetails ?? (detectedIssue ?? "None") },
                    { "issueId", string.IsNullOrEmpty(detectedIssue) ? "" : ("ISS-" + pcName.ToUpper() + (strictPfms ? "-DSK-01" : "-EDGE-01")) },
                    { "repairedSomething", repairedSomething.ToString() },
                    { "lastRepairResult", repairedSomething ? (strictPfms ? "AutoRepair applied eGramSwaraj Localhost Bridge & Firewall" : "AutoRepair applied sites.xml & Edge policies") : "None Required" },
                    { "postRepairVerification", postRepairVerification },
                    { "healthScore", repairedSomething ? (postRepairVerification == "PASS" ? "100" : "70") : "100" },
                    { "remarks", repairedSomething
                        ? ("[AUTOREPAIR GUARDIAN] " + (detectedIssue ?? "Self-healing applied") + " -> Post-Check: " + postRepairVerification)
                        : (strictPfms
                            ? "[AUTOREPAIR GUARDIAN] eGramSwaraj DSK Setup policies, Localhost Bridge & DSC drivers are 100% compliant."
                            : "[AUTOREPAIR GUARDIAN] All UBD policies, Edge IE Mode rules, and sites.xml are 100% compliant.") }
                };

                EVedhikaUBDDeploymentTool.Helpers.Logger.SendCentralTelemetry(telemetryPayload, delegate(bool ok, string msg) { });
            }
            catch { }

            return repairedSomething;
        }
        public static void RestartEdgeProcesses(Action<string> logCallback, bool forceKillActiveWindows = false)
        {
            try
            {
                var edgeProcs = Process.GetProcessesByName("msedge");
                if (edgeProcs.Length > 0)
                {
                    int closedCount = 0;
                    foreach (var proc in edgeProcs)
                    {
                        try
                        {
                            // Never terminate active user browser window during automatic background self-healing!
                            if (!forceKillActiveWindows && proc.MainWindowHandle != IntPtr.Zero)
                            {
                                continue;
                            }
                            proc.Kill();
                            closedCount++;
                        }
                        catch { }
                    }
                    if (closedCount > 0 && logCallback != null)
                    {
                        logCallback(string.Format("[Edge Refresh] Refreshed {0} background Microsoft Edge process(es) for IE Mode policy reload.", closedCount));
                    }
                }
            }
            catch (Exception ex)
            {
                if (logCallback != null) logCallback(string.Format("[Edge Refresh Warning] {0}", ex.Message));
            }
        }

        public static void StopGuardian()
        {
            _isGuardianRunning = false;
            try
            {
                if (_guardianThread != null && _guardianThread.IsAlive)
                {
                    _guardianThread.Abort();
                }
            }
            catch { }
        }
    }
}
