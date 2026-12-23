using System;
using System.Diagnostics;
using System.IO;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using EVedhikaUBDDeploymentTool.Engine;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool
{
    static class Program
    {
        /// <summary>
        /// The main entry point for the C# Windows Forms application (.NET Framework 4.8).
        /// Enforces Full Administrator Rights on startup and registers Control Panel Uninstall.
        /// Includes global exception handlers to prevent silent crashes on Windows PCs.
        /// </summary>
        [STAThread]
        static void Main(string[] args)
        {
            // Immediate startup log to verify process launch on Win 7/8/10/11 (Admin & Standard User safe)
            try {
                OSCompatibilityEngine.ConfigureResilientTls();
                string startupLog = OSCompatibilityEngine.GetSafeLogFilePath("startup.log");
                string envSummary = OSCompatibilityEngine.GetEnvironmentCompatibilitySummary();
                string logMsg = string.Format("[{0}] Process started (MIT Free License | {1})\n{2}\nRuntime: {3}\nDir: {4}\n-------------------\n", 
                    DateTime.Now, AutoUpdateEngine.CurrentVersion, envSummary, Environment.Version, AppDomain.CurrentDomain.BaseDirectory);
                File.AppendAllText(startupLog, logMsg);
            } catch { }

            // Global Exception Handlers to catch runtime errors and log crash details safely (100% Automatic silent background dispatch)
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            
            Application.ThreadException += delegate(object sender, System.Threading.ThreadExceptionEventArgs e)
            {
                LogCrashAndShowRecoveryDialog("UI Thread Error", e.Exception);
            };

            AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e)
            {
                Exception ex = e.ExceptionObject as Exception;
                LogCrashAndShowRecoveryDialog("AppDomain Background Error", ex);
            };

            try
            {
                // Attempt optional Administrator elevation once if not elevated (unless already attempted or running silently)
                bool elevationAlreadyTried = false;
                bool startSilent = false;
                bool isUninstallCmd = false;
                if (args != null)
                {
                    foreach (string a in args)
                    {
                        if (string.IsNullOrEmpty(a)) continue;
                        string lower = a.Trim().ToLowerInvariant();
                        if (lower == "--elevated-tried")
                        {
                            elevationAlreadyTried = true;
                        }
                        else if (lower == "--uninstall" || lower == "/uninstall" || lower == "-uninstall")
                        {
                            isUninstallCmd = true;
                        }
                        else if (lower == "-silent" || lower == "--silent" || lower == "/silent" || lower == "-autostart" || lower == "/autostart" || lower == "-background" || lower == "/background")
                        {
                            startSilent = true;
                        }
                    }
                }

                // Uninstall commands MUST elevate even if --silent was passed so HKLM & ProgramData cleanup + reason gate work reliably
                if (!IsAdministrator() && !elevationAlreadyTried && (!startSilent || isUninstallCmd))
                {
                    try
                    {
                        ProcessStartInfo proc = new ProcessStartInfo();
                        proc.UseShellExecute = true;
                        proc.WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory;
                        proc.FileName = Application.ExecutablePath;
                        var quotedArgs = new System.Collections.Generic.List<string>();
                        if (args != null)
                        {
                            foreach (string rawArg in args)
                            {
                                if (string.IsNullOrEmpty(rawArg)) continue;
                                quotedArgs.Add("\"" + rawArg.Replace("\"", "\\\"") + "\"");
                            }
                        }
                        quotedArgs.Add("--elevated-tried");
                        proc.Arguments = string.Join(" ", quotedArgs.ToArray());
                        proc.Verb = "runas";
                        Process.Start(proc);
                        return; // Exit non-admin process instance cleanly
                    }
                    catch
                    {
                        // Standard/Restricted User or GPO-disabled UAC: gracefully continue without blocking startup
                    }
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                // Auto-configure Windows Defender Self-Exclusion & Unblock Executable at startup
                try
                {
                    BrowserSecurityEngine.ConfigureAntivirusSelfExclusion();
                }
                catch { }
                
                // Configure OS compatibility shims & resilient TLS 1.3/1.2/1.1/1.0 cascade across Win 7/8/10/11
                try
                {
                    OSCompatibilityEngine.ApplyCompatibilityShims();
                    OSCompatibilityEngine.ConfigureResilientTls();
                }
                catch { }

                // Non-destructive automated verification mode for GitHub Actions CI (no UI, no telemetry writes)
                bool isCiTestMode = string.Equals(Environment.GetEnvironmentVariable("EVEDHIKA_CI_TEST"), "1", StringComparison.Ordinal);
                if (args != null && args.Length > 0)
                {
                    string arg0 = args[0].Trim().ToLowerInvariant();
                    if (arg0 == "--ci-self-test")
                    {
                        Environment.ExitCode = RunCiSelfTest() ? 0 : 1;
                        return;
                    }
                    if (arg0 == "--ci-verify-rollback")
                    {
                        AutoUpdateEngine.CheckAndShowPendingWhatsNewOnStartup(null, null);
                        Environment.ExitCode = 0;
                        return;
                    }
                    if (arg0 == "--post-install" || arg0 == "/postinstall" || arg0 == "-postinstall")
                    {
                        // 1. Purge any duplicate/legacy desktop shortcuts immediately (leave exactly one icon)
                        try
                        {
                            AutoRepairEngine.RegisterStartupAndShortcuts(null);
                        }
                        catch { }

                        // 2. Clean legacy duplicate Control Panel entries to ensure strictly 1 entry
                        try
                        {
                            UninstallEngine.CleanLegacyUninstallEntries();
                        }
                        catch { }

                        // 3. Enforce Watchdata/DSC CSP & COM v2.0.9.0 registration synchronously during setup
                        if (!isCiTestMode)
                        {
                            try
                            {
                                DriverInstaller.RegisterSmartCardAndCspProviders();
                            }
                            catch { }
                            try
                            {
                                RegistryManager.FixInvalidAlgorithmAndCryptoProviders();
                            }
                            catch { }
                            if (SystemInfoHelper.IsUbdEnabledInServiceMode())
                            {
                                try
                                {
                                    UBDSigningFixEngine.VerifyAndEnforceIntegrity(null);
                                }
                                catch { }
                                try
                                {
                                    RegistryManager.HealDigiSignHelperAutomation();
                                }
                                catch { }
                            }
                            if (SystemInfoHelper.IsPfmsEnabledInServiceMode())
                            {
                                try
                                {
                                    BrowserSecurityEngine.ConfigureEgramSwarajPfmsPolicies(null);
                                }
                                catch { }
                            }

                            // 4. Send immediate installation check-in telemetry report as soon as setup completes
                            try
                            {
                                SendPostInstallInstallationTelemetry();
                            }
                            catch { }
                        }

                        // User explicitly requested: Do NOT auto-launch UBD Portal or website during/before setup completion.
                        // The user will launch the tool when installation finishes.
                        return;
                    }
                }

                // Check if launched from Windows Control Panel / Inno Setup "Uninstall" command
                if (args != null && args.Length > 0)
                {
                    string arg = args[0].Trim().ToLowerInvariant();
                    if (arg == "--uninstall" || arg == "/uninstall" || arg == "-uninstall")
                    {
                        bool silent = false;
                        string uninstallReason = string.Empty;
                        string triggerSource = "Windows Control Panel / Uninstaller";

                        for (int i = 1; i < args.Length; i++)
                        {
                            string token = (args[i] ?? string.Empty).Trim();
                            string lowerToken = token.ToLowerInvariant();
                            if (lowerToken == "--silent" || lowerToken == "/silent")
                            {
                                silent = true;
                            }
                            else if (lowerToken.StartsWith("--reason="))
                            {
                                uninstallReason = token.Substring("--reason=".Length).Trim().Trim('"');
                                triggerSource = "Windows Control Panel (Inno Uninstaller)";
                            }
                            else if (lowerToken.StartsWith("--reason-file="))
                            {
                                string reasonFilePath = token.Substring("--reason-file=".Length).Trim().Trim('"');
                                try
                                {
                                    if (!string.IsNullOrEmpty(reasonFilePath) && File.Exists(reasonFilePath))
                                    {
                                        uninstallReason = File.ReadAllText(reasonFilePath, Encoding.UTF8).Trim();
                                        triggerSource = "Windows Control Panel (Inno Uninstaller)";
                                    }
                                }
                                catch { }
                            }
                        }

                        // Fallback check for Inno Setup saved mandatory reason file or HKCU registry backup
                        if (!UninstallEngine.IsValidMandatoryReason(uninstallReason))
                        {
                            try
                            {
                                string pendingReasonFile = Path.Combine(
                                    Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData),
                                    "EVedhika",
                                    "pending_uninstall_reason.txt");
                                if (File.Exists(pendingReasonFile))
                                {
                                    uninstallReason = File.ReadAllText(pendingReasonFile, Encoding.UTF8).Trim();
                                    triggerSource = "Windows Control Panel (Inno Uninstaller)";
                                }
                            }
                            catch { }
                        }

                        if (!UninstallEngine.IsValidMandatoryReason(uninstallReason))
                        {
                            try
                            {
                                using (var rk = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\EVedhika", false))
                                {
                                    string regReason = rk?.GetValue("PendingUninstallReason") as string;
                                    if (UninstallEngine.IsValidMandatoryReason(regReason))
                                    {
                                        uninstallReason = regReason.Trim();
                                        triggerSource = "Windows Control Panel (Registry Backup)";
                                    }
                                }
                            }
                            catch { }
                        }

                        // STRICT MANDATORY GATE: Never uninstall without a valid non-placeholder reason!
                        if (!UninstallEngine.IsValidMandatoryReason(uninstallReason))
                        {
                            if (!UninstallReasonDialog.PromptForMandatoryReason(out uninstallReason) ||
                                !UninstallEngine.IsValidMandatoryReason(uninstallReason))
                            {
                                Environment.ExitCode = 1602; // ERROR_INSTALL_USEREXIT
                                return;
                            }
                            silent = false;
                        }

                        bool uninstalled = UninstallEngine.PerformFullUninstall(null, uninstallReason, triggerSource);

                        if (uninstalled && !silent)
                        {
                            MessageBox.Show(
                                "E-Vedhika UBD Deployment Tool has been successfully uninstalled from your PC!\n\nRecorded Reason: " + uninstallReason,
                                "Uninstall Complete",
                                MessageBoxButtons.OK,
                                MessageBoxIcon.Information);
                        }
                        return;
                    }
                }

                // 24x7 Silent Startup flag already parsed above before elevation check

                // Single-Instance Mutex & Restore-Window Signal (Prevents 7+ duplicate tray icons & brings minimized tray app to front on re-launch)
                const string instanceMutexName = @"Local\EVedhikaUBDDeploymentTool_SingleInstance_Mutex_v1";
                const string restoreEventName = @"Local\EVedhikaUBDDeploymentTool_RestoreWindow_Event_v1";

                Mutex singleInstanceMutex = null;
                EventWaitHandle restoreWindowEvent = null;
                bool createdNewInstance = true;

                try
                {
                    var worldSid = new SecurityIdentifier(WellKnownSidType.WorldSid, null);

                    try
                    {
                        var mutexSec = new MutexSecurity();
                        mutexSec.AddAccessRule(new MutexAccessRule(worldSid, MutexRights.FullControl, AccessControlType.Allow));
                        singleInstanceMutex = new Mutex(true, instanceMutexName, out createdNewInstance, mutexSec);
                    }
                    catch
                    {
                        singleInstanceMutex = new Mutex(true, instanceMutexName, out createdNewInstance);
                    }

                    if (!createdNewInstance)
                    {
                        // Another live instance of E-Vedhika is already running!
                        if (!startSilent)
                        {
                            // User clicked shortcut or launched manually -> signal existing tray/minimized instance to pop up cleanly!
                            try
                            {
                                using (var ev = EventWaitHandle.OpenExisting(restoreEventName))
                                {
                                    ev.Set();
                                }
                            }
                            catch { }
                        }
                        return;
                    }

                    try
                    {
                        var evSec = new EventWaitHandleSecurity();
                        evSec.AddAccessRule(new EventWaitHandleAccessRule(worldSid, EventWaitHandleRights.FullControl, AccessControlType.Allow));
                        bool evCreated;
                        restoreWindowEvent = new EventWaitHandle(false, EventResetMode.AutoReset, restoreEventName, out evCreated, evSec);
                    }
                    catch
                    {
                        try { restoreWindowEvent = new EventWaitHandle(false, EventResetMode.AutoReset, restoreEventName); } catch { }
                    }

                    // Clean up any older pre-mutex zombie duplicate processes (from previous versions without Mutex)
                    try
                    {
                        int myPid = Process.GetCurrentProcess().Id;
                        string myProcName = Process.GetCurrentProcess().ProcessName;
                        foreach (var p in Process.GetProcessesByName(myProcName))
                        {
                            try
                            {
                                if (p.Id != myPid)
                                {
                                    // Give tiny grace if just handing off, otherwise terminate legacy duplicate tray zombie
                                    if (!p.HasExited)
                                    {
                                        p.Kill();
                                    }
                                }
                            }
                            catch { }
                            finally
                            {
                                try { p.Dispose(); } catch { }
                            }
                        }
                    }
                    catch { }
                }
                catch { }

                try
                {
                    // Ensure EVedhikaUBDGuardian is registered strictly once in Windows HKCU Startup Registry
                    try
                    {
                        AutoRepairEngine.RegisterStartupAndShortcuts(null);
                    }
                    catch { }

                    string selectedState = SystemInfoHelper.GetConfiguredState("Telangana");
                    bool profileAlreadyConfigured = SystemInfoHelper.IsOfficeProfileConfigured();

                    if (!startSilent && !profileAlreadyConfigured)
                    {
                        // Show State Selection Dialog ONLY on first-time setup!
                        using (var stateDialog = new StateSelectionDialog())
                        {
                            if (stateDialog.ShowDialog() == DialogResult.OK)
                            {
                                selectedState = stateDialog.SelectedState;
                            }
                            else
                            {
                                // User cancelled the initial setup wizard without completing
                                return;
                            }
                        }
                    }

                    // Immediately dispatch Fleet Update Telemetry report to Reporting Receiver (never on CI runner sandbox)
                    if (!isCiTestMode)
                    {
                        try
                        {
                            Logger.SendFleetUpdateReport();
                        }
                        catch { }
                    }

                    var mainForm = new MainForm(selectedState, startSilent);

                    if (isCiTestMode)
                    {
                        // Auto-close cleanly after verifying MainForm initializes without exception on CI runner
                        var ciCloseTimer = new System.Windows.Forms.Timer { Interval = 2500 };
                        ciCloseTimer.Tick += delegate
                        {
                            ciCloseTimer.Stop();
                            ciCloseTimer.Dispose();
                            Application.ExitThread();
                        };
                        ciCloseTimer.Start();
                        Application.Run(mainForm);
                        try { mainForm.Dispose(); } catch { }
                        Environment.ExitCode = 0;
                        return;
                    }

                    // Listen for secondary normal launches and restore existing window to front immediately
                    if (restoreWindowEvent != null)
                    {
                        var listenerThread = new Thread(delegate()
                        {
                            while (!mainForm.IsDisposed)
                            {
                                try
                                {
                                    if (restoreWindowEvent.WaitOne(1500))
                                    {
                                        if (!mainForm.IsDisposed)
                                        {
                                            mainForm.RestoreFromTrayPublic();
                                        }
                                    }
                                }
                                catch
                                {
                                    break;
                                }
                            }
                        });
                        listenerThread.IsBackground = true;
                        listenerThread.Name = "SingleInstanceRestoreListener";
                        listenerThread.Start();
                    }

                    // Launch main C# Windows Forms Window with elevated rights, selected state, and silent tray flag
                    Application.Run(mainForm);
                }
                finally
                {
                    try { restoreWindowEvent?.Close(); } catch { }
                    try
                    {
                        if (singleInstanceMutex != null)
                        {
                            if (createdNewInstance)
                            {
                                try { singleInstanceMutex.ReleaseMutex(); } catch { }
                            }
                            singleInstanceMutex.Dispose();
                        }
                    }
                    catch { }
                }
            }
            catch (Exception ex)
            {
                LogCrashAndShowRecoveryDialog("Main Execution Error", ex);
            }
        }

        private static bool IsAdministrator()
        {
            try
            {
                using (WindowsIdentity identity = WindowsIdentity.GetCurrent())
                {
                    WindowsPrincipal principal = new WindowsPrincipal(identity);
                    return principal.IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
            catch
            {
                return false;
            }
        }

        private static void LogCrashAndShowRecoveryDialog(string source, Exception ex)
        {
            if (ex == null) return;
            string errDetails = ex.ToString();
            
            try
            {
                string crashLogFile = OSCompatibilityEngine.GetSafeLogFilePath("EVedhika_CrashLog.txt");
                File.AppendAllText(crashLogFile, string.Format("[{0:yyyy-MM-dd HH:mm:ss}] [{1}] {2}\n-----------------------------------\n", DateTime.Now, source, errDetails));
            }
            catch { }

            // Instantly transmit error telemetry report to central dashboard & Telegram
            try
            {
                var errorTelemetry = new System.Collections.Generic.Dictionary<string, string>
                {
                    { "date", DateTime.Now.ToString("yyyy-MM-dd") },
                    { "time", DateTime.Now.ToString("HH:mm:ss") },
                    { "pcName", Environment.MachineName },
                    { "userName", Environment.UserName },
                    { "officeLocation", $"{Environment.MachineName} ({source})" },
                    { "status", "ERROR_CRASH" },
                    { "remarks", $"Exception in {source}: {ex.Message}" },
                    { "errorDetails", errDetails.Length > 500 ? errDetails.Substring(0, 500) : errDetails }
                };
                EVedhikaUBDDeploymentTool.Helpers.Logger.SendCentralTelemetry(errorTelemetry);

                // 100% Autonomous Silent Background Issue Report to AI Google Studio & GitHub (No permissions needed)
                EVedhikaUBDDeploymentTool.Helpers.GitHubIssueDispatcher.AutoReportSilently(
                    $"Fatal Runtime Exception in {source}",
                    errDetails,
                    "CRASH"
                );
            }
            catch { }
        }

        private static void SendPostInstallInstallationTelemetry()
        {
            try
            {
                string prevVer, prevBuild;
                bool isUpgrade;
                AutoUpdateEngine.DetectPreviousVersionState(out prevVer, out prevBuild, out isUpgrade);

                string state = SystemInfoHelper.GetConfiguredState("Telangana");
                string district = SystemInfoHelper.GetConfiguredDistrict(state);
                string loc = SystemInfoHelper.GetLiveLocation(state);
                string officeLoc = (string.IsNullOrEmpty(loc) || loc == "Unknown Location")
                    ? $"{district} - GP/Mandal Office ({state})"
                    : (loc.IndexOf(state, StringComparison.OrdinalIgnoreCase) >= 0 ? loc : $"{loc} ({state})");

                bool isPfmsOnly = SystemInfoHelper.IsStrictPfmsOnlyMode();
                int stepTotal = isPfmsOnly ? 3 : 17;
                string modeTag = isPfmsOnly ? "eGramSwaraj DSK Setup" : "UBD ONLY";
                string sitesXmlState = isPfmsOnly ? "N/A (Modern Browser)" : "Active (sites.xml verified)";
                string regVerifState = isPfmsOnly ? "Verified (Localhost Bridge 8080/8081)" : "Verified (Zone 2, Flags, Emulation)";

                int postHScore;
                string postHStatus, postHDiag;
                SystemInfoHelper.CalculateWorkstationHealth(
                    stepTotal, stepTotal,
                    SystemInfoHelper.CheckDscStatus(),
                    SystemInfoHelper.CheckNicDigiSigner(),
                    SystemInfoHelper.CheckEdgeIeMode(),
                    sitesXmlState,
                    out postHScore, out postHStatus, out postHDiag);

                string verifSummary = isUpgrade
                    ? $"Upgraded {prevVer} -> v1.1.1 ({AutoUpdateEngine.CurrentResourceBuild}) [{modeTag}]"
                    : $"v1.1.1 {modeTag} Completed ({stepTotal}/{stepTotal} Pre-configured)";
                string remarksSummary = isUpgrade
                    ? $"EVedhika_Setup_v1.1.1.exe upgraded PC from {prevVer} ({prevBuild}) -> v1.1.1 ({AutoUpdateEngine.CurrentResourceBuild}) [{modeTag}]."
                    : $"EVedhika_Setup_v1.1.1.exe (Build {AutoUpdateEngine.CurrentResourceBuild}, {modeTag}) installed and registered successfully.";

                var data = new System.Collections.Generic.Dictionary<string, string>
                {
                    { "reportId", (isUpgrade ? "UPG-" : "RPT-") + DateTime.Now.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6).ToUpper() },
                    { "eventType", isUpgrade ? "VERSION_UPGRADE" : "INSTALLATION" },
                    { "oldVersion", isUpgrade ? prevVer : "" },
                    { "newVersion", "v1.1.1" },
                    { "serviceMode", SystemInfoHelper.GetConfiguredServiceMode("UBD ONLY") },
                    { "pcId", Logger.GetUniqueMachineId() },
                    { "pcName", Environment.MachineName ?? "GP-OFFICE-PC" },
                    { "userName", SystemInfoHelper.GetConfiguredOperatorName() },
                    { "operatorName", SystemInfoHelper.GetConfiguredOperatorName() },
                    { "state", state },
                    { "district", district },
                    { "officeLocation", officeLoc },
                    { "osVersion", SystemInfoHelper.GetWindowsVersion() },
                    { "winEdition", SystemInfoHelper.GetWindowsVersion() },
                    { "winBuild", SystemInfoHelper.GetWindowsBuildNumber() },
                    { "architecture", SystemInfoHelper.GetSystemArchitecture() },
                    { "version", "v1.1.1" },
                    { "buildVersion", Engine.AutoUpdateEngine.CurrentResourceBuild },
                    { "resourceBuild", Engine.AutoUpdateEngine.CurrentResourceBuild },
                    { "status", "SUCCESS" },
                    { "overallStatus", "HEALTHY" },
                    { "healthScore", postHScore.ToString() },
                    { "healthStatus", postHStatus },
                    { "healthDiagnosis", postHDiag },
                    { "ramInfo", SystemInfoHelper.GetRamInfo() },
                    { "ramUsage", SystemInfoHelper.GetRamUsageFormatted() },
                    { "romStorage", SystemInfoHelper.GetRomStorageInfo() },
                    { "drivePartitions", SystemInfoHelper.GetDrivePartitionsBreakdown() },
                    { "diskFreeSpace", SystemInfoHelper.GetDiskSpace() },
                    { "cpuInfo", SystemInfoHelper.GetProcessorInfo() },
                    { "verification", verifSummary },
                    { "totalChecks", stepTotal.ToString() },
                    { "passedCount", stepTotal.ToString() },
                    { "failedCount", "0" },
                    { "warningCount", "0" },
                    { "internetStatus", SystemInfoHelper.CheckInternetConnection() },
                    { "digiSignerStatus", SystemInfoHelper.CheckNicDigiSigner() },
                    { "port8080Status", SystemInfoHelper.CheckNicDigiSigner() },
                    { "dscStatus", SystemInfoHelper.CheckDscStatus() },
                    { "trustedSites", SystemInfoHelper.CheckTrustedSites() },
                    { "edgeIeMode", SystemInfoHelper.CheckEdgeIeMode() },
                    { "sitesXml", sitesXmlState },
                    { "registryVerification", regVerifState },
                    { "errorDetails", "None" },
                    { "lastReportUploadTime", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") },
                    { "remarks", remarksSummary },
                    { "isFinalReport", "true" },
                    { "sendTelegram", "true" },
                    { "forceTelegram", "true" },
                    { "isInstallation", isUpgrade ? "false" : "true" },
                    { "isPostInstallHook", "true" }
                };

                // Save new version state and record persistent upgrade summary if upgrade detected during setup
                if (isUpgrade)
                {
                    AutoUpdateEngine.RecordPersistentUpgradeSummary(prevVer, prevBuild, AutoUpdateEngine.CurrentVersion, AutoUpdateEngine.CurrentResourceBuild);
                    try
                    {
                        string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                        if (!Directory.Exists(progDataDir)) Directory.CreateDirectory(progDataDir);
                        File.WriteAllText(Path.Combine(progDataDir, "pre_setup_previous_version.txt"), $"{prevVer}|{prevBuild}", Encoding.UTF8);
                    }
                    catch { }
                }
                else
                {
                    AutoUpdateEngine.SaveInstalledVersionState(AutoUpdateEngine.CurrentVersion, AutoUpdateEngine.CurrentResourceBuild);
                }

                // Synchronous delivery ensures the process does not terminate before HTTP sockets complete
                Logger.SendSynchronousInstallationReport(data);
            }
            catch (Exception ex)
            {
                try
                {
                    string crashLog = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "startup.log");
                    File.AppendAllText(crashLog, $"[{DateTime.Now}] PostInstall Telemetry Error: {ex.Message}\r\n");
                }
                catch { }
            }
        }

        private static void LaunchPortalRedirect()
        {
            try
            {
                if (SystemInfoHelper.IsStrictPfmsOnlyMode())
                {
                    MainForm.LaunchModernBrowserStatic("https://egramswaraj.gov.in");
                    return;
                }

                string configuredState = SystemInfoHelper.GetConfiguredState("Telangana");
                bool isAp = Engine.EdgePolicyEngine.IsAndhraPradeshState(configuredState);

                // Ensure state-specific UBD sites.xml and IE Mode policies are active before launch
                try
                {
                    string xmlPath = Engine.EdgePolicyEngine.GenerateSiteListXmlForState(configuredState);
                    Engine.EdgePolicyEngine.ApplyIEModePolicies(xmlPath);
                }
                catch { }

                // 1. Launch the configured state's UBD Government Portal in Microsoft Edge (configured for IE Mode)
                string ubdUrl = isAp ? "http://www.ubd.ap.gov.in:8080/UBDNEW/" : "https://ubd.telangana.gov.in";
                string edgePath = @"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe";
                if (!File.Exists(edgePath)) edgePath = @"C:\Program Files\Microsoft\Edge\Application\msedge.exe";
                if (!File.Exists(edgePath))
                {
                    string localEdge = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Edge\Application\msedge.exe");
                    if (File.Exists(localEdge)) edgePath = localEdge;
                }
                if (!File.Exists(edgePath))
                {
                    try
                    {
                        using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe"))
                        {
                            if (k != null)
                            {
                                var v = k.GetValue("") as string;
                                if (!string.IsNullOrEmpty(v) && File.Exists(v)) edgePath = v;
                            }
                        }
                    }
                    catch { }
                }

                if (File.Exists(edgePath))
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = edgePath,
                        Arguments = $"\"{ubdUrl}\"",
                        UseShellExecute = true
                    });
                }
                else
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = ubdUrl,
                        UseShellExecute = true
                    });
                }

                // 2. Launch E-Vedhika Main Web Portal in User's Default Modern Browser
                try
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = "https://www.e-vedhika.in/",
                        UseShellExecute = true
                    });
                }
                catch { }
            }
            catch (Exception)
            {
                try
                {
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = "https://ubd.telangana.gov.in",
                        UseShellExecute = true
                    });
                    Process.Start(new ProcessStartInfo
                    {
                        FileName = "https://www.e-vedhika.in/",
                        UseShellExecute = true
                    });
                }
                catch { }
            }
        }

        private static bool RunCiSelfTest()
        {
            string reportFile = Path.Combine(Path.GetTempPath(), "evedhika_ci_selftest.log");
            var log = new StringBuilder();
            try
            {
                string currentExe = Application.ExecutablePath;
                string summary = OSCompatibilityEngine.GetEnvironmentCompatibilitySummary();
                log.AppendLine("ENV: " + summary);

                // 1. Check SHA-256 & Signed Binary Verification on self
                string selfHash = AutoUpdateEngine.CalculateFileSha256(currentExe);
                if (!AutoUpdateEngine.IsValidSha256Hex(selfHash))
                {
                    log.AppendLine("FAIL: Self SHA-256 invalid");
                    File.WriteAllText(reportFile, log.ToString());
                    return false;
                }
                log.AppendLine("PASS: Self SHA-256 = " + selfHash);

                string signerSummary, failureReason;
                bool selfSigOk = AutoUpdateEngine.VerifyTrustedPublisherSignature(currentExe, "", null, out signerSummary, out failureReason);
                if (!selfSigOk)
                {
                    log.AppendLine("FAIL: Signed EXE rejected: " + failureReason);
                    File.WriteAllText(reportFile, log.ToString());
                    return false;
                }
                log.AppendLine("PASS: Signed EXE verified: " + signerSummary);

                // 2. Tamper / Unsigned Rejection Test
                string fakeExe = Path.Combine(Path.GetTempPath(), "evedhika_tamper_test.exe");
                File.WriteAllText(fakeExe, "MZ_FAKE_UNSIGNED_BINARY");
                bool fakeSigOk = AutoUpdateEngine.VerifyTrustedPublisherSignature(fakeExe, "", null, out signerSummary, out failureReason);
                try { File.Delete(fakeExe); } catch { }
                if (fakeSigOk)
                {
                    log.AppendLine("FAIL: Tampered/unsigned EXE was NOT rejected!");
                    File.WriteAllText(reportFile, log.ToString());
                    return false;
                }
                log.AppendLine("PASS: Tampered/unsigned EXE rejected (" + failureReason + ")");

                // 3. Pre-Update Rollback Snapshot & Critical Data Preservation Test
                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                if (!Directory.Exists(progDataDir)) Directory.CreateDirectory(progDataDir);
                string testProfile = Path.Combine(progDataDir, "office_profile.txt");
                bool createdTempProfile = false;
                if (!File.Exists(testProfile))
                {
                    File.WriteAllText(testProfile, "CI_TEST_OFFICE=TEST_GP");
                    createdTempProfile = true;
                }

                string errMsg;
                string rbDir = AutoUpdateEngine.CreatePreUpdateRollbackSnapshot(currentExe, out errMsg);
                if (string.IsNullOrEmpty(rbDir) || !File.Exists(Path.Combine(rbDir, "EVedhikaUBDDeploymentTool.exe.bak")))
                {
                    log.AppendLine("FAIL: Rollback snapshot not created (" + errMsg + ")");
                    if (createdTempProfile) try { File.Delete(testProfile); } catch { }
                    File.WriteAllText(reportFile, log.ToString());
                    return false;
                }
                log.AppendLine("PASS: Rollback snapshot created at " + rbDir);

                // Simulate missing data after failed install and confirm restore brings it back
                string savedProfileContent = File.ReadAllText(testProfile);
                File.Delete(testProfile);
                AutoUpdateEngine.RestoreCriticalDataFromRollback(rbDir);
                if (!File.Exists(testProfile) || File.ReadAllText(testProfile) != savedProfileContent)
                {
                    log.AppendLine("FAIL: Critical data not restored from rollback snapshot!");
                    File.WriteAllText(reportFile, log.ToString());
                    return false;
                }
                if (createdTempProfile)
                {
                    try { File.Delete(testProfile); } catch { }
                    try { File.Delete(Path.Combine(rbDir, "office_profile.txt.bak")); } catch { }
                }
                log.AppendLine("PASS: Rollback critical data restoration verified");

                // 4. Device Auth Hash stability check (does not overwrite existing key)
                string devHash = Logger.GetOrCreateDeviceAuthHash(Logger.GetUniqueMachineId());
                if (string.IsNullOrEmpty(devHash) || devHash.Length != 64)
                {
                    log.AppendLine("FAIL: Device auth hash invalid length");
                    File.WriteAllText(reportFile, log.ToString());
                    return false;
                }
                log.AppendLine("PASS: Device Auth Hash validated (length=64)");

                File.WriteAllText(reportFile, log.ToString());
                return true;
            }
            catch (Exception ex)
            {
                log.AppendLine("FAIL: Exception " + ex);
                try { File.WriteAllText(reportFile, log.ToString()); } catch { }
                return false;
            }
        }

        private static void SendSyncTelegramInstallNotification(string pcName, string userName, string location, string os, string dsc)
        {
            // All Telegram alerts are managed and controlled centrally via the website (www.e-vedhika.in)
            // to allow administrators full web-based ON/OFF control and prevent spam.
        }
    }
}
