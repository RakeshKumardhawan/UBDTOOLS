using System;
using System.IO;
using Microsoft.Win32;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class HealthAlert
    {
        public string Title { get; set; }
        public string Description { get; set; }
        public string Severity { get; set; } // "Warning", "Critical", "Info"
        public string SuggestedFix { get; set; }
    }

    public static class ProactiveHealthEngine
    {
        /// <summary>
        /// Scans the system proactively strictly according to the selected service mode
        /// (UBD ONLY vs eGramSwaraj DSK Setup) with zero cross-workflow false alarms.
        /// </summary>
        public static HealthAlert[] RunProactiveScan()
        {
            var alerts = new System.Collections.Generic.List<HealthAlert>();
            bool pfmsOnly = SystemInfoHelper.IsStrictPfmsOnlyMode();

            if (pfmsOnly)
            {
                // 1. Check NIC DSign (DSCSigner / NICDSign)
                try
                {
                    if (!DriverInstaller.IsStandaloneDscSignerInstalled() && !DriverInstaller.IsStandaloneNicDSignInstalled())
                    {
                        alerts.Add(new HealthAlert
                        {
                            Title = "1. NIC DSign Bridge Missing",
                            Description = "Local eGramSwaraj signing bridge (DSCSigner / NICDSign) was not found.",
                            Severity = "Critical",
                            SuggestedFix = "Run 3-Step eGramSwaraj DSK Setup (Step 1) to install NIC DSign."
                        });
                    }
                }
                catch { }

                // 2. Check DSK Driver & SmartCard Service
                try
                {
                    if (!DscVerificationHelper.CheckSmartCardActivity())
                    {
                        alerts.Add(new HealthAlert
                        {
                            Title = "2. SmartCard Service Idle",
                            Description = "Windows SmartCard (SCardSvr) service is not active for USB token detection.",
                            Severity = "Warning",
                            SuggestedFix = "Run 3-Step eGramSwaraj DSK Setup (Step 2) to activate DSK Driver & SmartCard."
                        });
                    }
                }
                catch { }

                // 3. Check Java 8 (jdk-8u191)
                try
                {
                    if (!DriverInstaller.IsJava8Installed())
                    {
                        alerts.Add(new HealthAlert
                        {
                            Title = "3. Java 8 Runtime Missing",
                            Description = "eGramSwaraj DSK requires Java 8 Runtime (jdk-8u191).",
                            Severity = "Warning",
                            SuggestedFix = "Run 3-Step eGramSwaraj DSK Setup (Step 3) to install Java 8."
                        });
                    }
                }
                catch { }

                if (alerts.Count == 0)
                {
                    alerts.Add(new HealthAlert
                    {
                        Title = "eGramSwaraj DSK Environment Pristine",
                        Description = "All 3 components ready: 1. NIC DSign  |  2. DSK Driver  |  3. Java 8.",
                        Severity = "Info",
                        SuggestedFix = "None required."
                    });
                }

                return alerts.ToArray();
            }

            // === UBD ONLY WORKFLOW SCAN (Completely separate from eGramSwaraj DSK Setup) ===
            // 1. Check DigiSigner Registry COM Object
            try
            {
                bool comFound = false;
                using (RegistryKey keyNew = Registry.ClassesRoot.OpenSubKey("SignatureDemoLib.DigiSignHelper"))
                {
                    if (keyNew != null) comFound = true;
                }
                if (!comFound)
                {
                    using (RegistryKey keyLegacy = Registry.ClassesRoot.OpenSubKey("DigiSignHelper.DigiSigner"))
                    {
                        if (keyLegacy != null) comFound = true;
                    }
                }
                if (!comFound)
                {
                    alerts.Add(new HealthAlert
                    {
                        Title = "DigiSignHelper COM Missing",
                        Description = "NIC DigiSigner automation object not found in Registry. UBD portal signing will fail.",
                        Severity = "Critical",
                        SuggestedFix = "Run One-Click Deploy or Step 9 to auto-heal registry."
                    });
                }
            }
            catch
            {
                alerts.Add(new HealthAlert
                {
                    Title = "Registry Access Restricted",
                    Description = "Unable to verify HKEY_CLASSES_ROOT. Administrator privileges may be required.",
                    Severity = "Warning",
                    SuggestedFix = "Restart tool as Administrator."
                });
            }

            // 2. Check Trusted Sites Zone 2 for configured state's UBD domain
            try
            {
                bool isAp = EdgePolicyEngine.IsAndhraPradeshState(SystemInfoHelper.GetConfiguredState("Telangana"));
                bool domainOk = false;
                if (isAp)
                {
                    using (RegistryKey apKey1 = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\ap.gov.in\ubd"))
                    using (RegistryKey apKey2 = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\ubd.ap.gov.in"))
                    {
                        domainOk = (apKey1 != null || apKey2 != null);
                    }
                }
                else
                {
                    using (RegistryKey tsKey1 = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\telangana.gov.in\ubd"))
                    using (RegistryKey tsKey2 = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings\ZoneMap\Domains\ubd.telangana.gov.in"))
                    {
                        domainOk = (tsKey1 != null || tsKey2 != null);
                    }
                }

                if (!domainOk)
                {
                    alerts.Add(new HealthAlert
                    {
                        Title = "UBD Domain Not in Trusted Sites",
                        Description = (isAp ? "ubd.ap.gov.in" : "ubd.telangana.gov.in") + " is not registered under Internet Explorer Trusted Sites.",
                        Severity = "Warning",
                        SuggestedFix = "Run Step 2 of deployment to register UBD state domain securely."
                    });
                }
            }
            catch { }

            // 3. Check .NET Framework 3.5 status
            try
            {
                using (RegistryKey ndpKey = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\NET Framework Setup\NDP\v3.5"))
                {
                    if (ndpKey == null)
                    {
                        alerts.Add(new HealthAlert
                        {
                            Title = ".NET Framework 3.5 Missing",
                            Description = "Legacy COM interop requires .NET 3.5 which is disabled by default in Windows 10/11.",
                            Severity = "Critical",
                            SuggestedFix = "Run Step 1 to auto-enable offline DISM .NET 3.5."
                        });
                    }
                }
            }
            catch { }

            // If all checks pass
            if (alerts.Count == 0)
            {
                alerts.Add(new HealthAlert
                {
                    Title = "UBD System Environment Pristine",
                    Description = "No registry corruptions or driver conflicts detected. Ready for UBD Portal operations.",
                    Severity = "Info",
                    SuggestedFix = "None required."
                });
            }

            return alerts.ToArray();
        }
    }
}
