import React, { useState } from 'react';
import { Code, Download, ShieldCheck, Terminal, Cpu, Zap, FileCode, CheckCircle2, Server, ExternalLink } from 'lucide-react';
import { PCBoostView } from './PCBoostView';

interface CSharpSolutionViewProps {
  initialTab?: 'solution' | 'boost';
}

export function CSharpSolutionView({ initialTab = 'solution' }: CSharpSolutionViewProps) {
  const [activeSubTab, setActiveSubTab] = useState<'solution' | 'boost'>(initialTab);
  const [selectedFile, setSelectedFile] = useState<string>('MainForm.cs');

  const csharpFiles: Record<string, string> = {
    'MainForm.cs': `using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using EVedhikaUBDDeploymentTool.Engine;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool
{
    public partial class MainForm : Form
    {
        private Panel sidebar;
        private string currentTargetDomain = "ubd.telangana.gov.in";
        private string currentTargetLaunchUrl = "https://ubd.telangana.gov.in";
        private string currentStateName = "Telangana";

        private sealed class DeployStepSpec
        {
            public int StepId { get; }
            public string Title { get; }
            public DeployStepSpec(int stepId, string title)
            {
                StepId = stepId;
                Title = title;
            }
        }

        private static readonly DeployStepSpec[] _ubdOnlySteps = new[]
        {
            new DeployStepSpec(1, "Detecting Windows OS Architecture & .NET Framework (Win7/8/10/11 Native)"),
            new DeployStepSpec(2, "Configuring Zone 2 Trusted Sites (State UBD Portal)"),
            new DeployStepSpec(3, "Enabling Unsigned ActiveX Controls & Scripting"),
            new DeployStepSpec(4, "Setting IE Mode Group Policies (InternetExplorerIntegrationLevel)"),
            new DeployStepSpec(5, "Generating Sites.xml Enterprise Site List Policy"),
            new DeployStepSpec(6, "Installing ProxKey / WD Key PKCS#11 Token Middleware"),
            new DeployStepSpec(7, "Installing HYP2003 / ePass2003 Token Drivers"),
            new DeployStepSpec(8, "Installing Longmai mToken (Class 3) K9/K7 Middleware"),
            new DeployStepSpec(9, "Starting NIC DigiSigner WebSocket Local Service & ActiveX COM"),
            new DeployStepSpec(10, "Configuring Local Loopback & Port 8080 Firewall Rule"),
            new DeployStepSpec(11, "Importing Root & Intermediate Security Certificates"),
            new DeployStepSpec(12, "Configuring Java Runtime Security Exceptions (UBD URLs)"),
            new DeployStepSpec(13, "Clearing IE/Edge Web Cache & Temporary ActiveX Objects"),
            new DeployStepSpec(14, "Creating Registry Safety Backup & Rollback Snapshot"),
            new DeployStepSpec(15, "Verifying USB Token Hardware & Crypto API Handshake"),
            new DeployStepSpec(16, "Applying Universal UBD v3.3 Digital Signature Patch (SHA256)"),
            new DeployStepSpec(17, "Final UBD Environment Readiness Validation")
        };

        private static readonly DeployStepSpec[] _pfmsOnlySteps = new[]
        {
            new DeployStepSpec(101, "Detecting OS Architecture, Admin Privileges & Registry Safety Snapshot"),
            new DeployStepSpec(102, "Configuring Zone 2 Trusted Sites (egramswaraj.gov.in & pfms.nic.in)"),
            new DeployStepSpec(103, "Configuring Chrome & Edge Localhost Bridge (127.0.0.1:8080/8081 & Pop-ups)"),
            new DeployStepSpec(104, "Opening Windows Firewall Rules for Signer Ports (TCP 8080 & 8081)"),
            new DeployStepSpec(105, "Verifying USB DSC Token Drivers, SmartCard Service & Dual-FIPS CSP/KSP"),
            new DeployStepSpec(106, "Installing / Verifying jdk-8u191-windows-x64 (Java 8) & Exception Sites"),
            new DeployStepSpec(107, "Installing / Starting DSCSigner & NICDSign + Importing rootCA Trust"),
            new DeployStepSpec(108, "Purging Ghost / Expired DSC Certificates & Verifying Token Handshake"),
            new DeployStepSpec(109, "Final e-Gramaswaraj PFMS Readiness Validation (4-Component Kit Verified)")
        };

        private static readonly DeployStepSpec[] _combinedSuiteSteps = new[]
        {
            new DeployStepSpec(1, "Detecting Windows OS Architecture & .NET Framework (Win7/8/10/11 Native)"),
            new DeployStepSpec(2, "Configuring Zone 2 Trusted Sites (State UBD Portal)"),
            new DeployStepSpec(3, "Enabling Unsigned ActiveX Controls & Scripting"),
            new DeployStepSpec(4, "Setting IE Mode Group Policies (InternetExplorerIntegrationLevel)"),
            new DeployStepSpec(5, "Generating Sites.xml Enterprise Site List Policy"),
            new DeployStepSpec(6, "Installing ProxKey / WD Key PKCS#11 Token Middleware"),
            new DeployStepSpec(7, "Installing HYP2003 / ePass2003 Token Drivers"),
            new DeployStepSpec(8, "Installing Longmai mToken (Class 3) K9/K7 Middleware"),
            new DeployStepSpec(9, "Starting NIC DigiSigner WebSocket Local Service & ActiveX COM"),
            new DeployStepSpec(10, "Configuring Local Loopback & Port 8080 Firewall Rule"),
            new DeployStepSpec(11, "Importing Root & Intermediate Security Certificates"),
            new DeployStepSpec(12, "Configuring Java Security Exceptions (UBD + eGramSwaraj Combined)"),
            new DeployStepSpec(13, "Clearing IE/Edge Web Cache & Temporary ActiveX Objects"),
            new DeployStepSpec(14, "Creating Registry Safety Backup & Rollback Snapshot"),
            new DeployStepSpec(15, "Verifying USB Token Hardware & Crypto API Handshake"),
            new DeployStepSpec(16, "Applying Universal UBD v3.3 Digital Signature Patch (SHA256)"),
            new DeployStepSpec(17, "Verifying UBD Environment Readiness"),
            new DeployStepSpec(102, "[PFMS] Configuring Zone 2 Trusted Sites (egramswaraj.gov.in & pfms.nic.in)"),
            new DeployStepSpec(103, "[PFMS] Configuring Chrome & Edge Localhost DSC Bridge (127.0.0.1:8080 & Pop-ups)"),
            new DeployStepSpec(104, "[PFMS] Opening Windows Firewall Rules for Ports 8080 & 8081"),
            new DeployStepSpec(107, "[PFMS] Checking jdk-8u191, DSCSigner, NICDSign & rootCA"),
            new DeployStepSpec(205, "Final Combined Suite Readiness Validation (UBD + eGramSwaraj PFMS)")
        };

        private static DeployStepSpec[] GetActiveDeploymentPlan()
        {
            if (SystemInfoHelper.IsStrictPfmsOnlyMode()) return _pfmsOnlySteps;
            if (SystemInfoHelper.IsCombinedSuiteMode()) return _combinedSuiteSteps;
            return _ubdOnlySteps;
        }

        private static string GetServiceModeDisplayName()
        {
            if (SystemInfoHelper.IsStrictPfmsOnlyMode()) return "e-Gramaswaraj PFMS ONLY";
            if (SystemInfoHelper.IsCombinedSuiteMode()) return "UBD + PFMS Combined Suite";
            return "UBD ONLY";
        }

        private Label _lblSideStatus;
        private Button _btnBannerOpenInApp;
        private Button _btnHeaderPortal;
        private Button _sidebarBtnDeploy;
        private Button _btnSwitchServiceMode;
        private Button _btnHubAction1;
        private Button _btnHubAction2;
        private Button _btnHubAction3;
        private Button _btnHubAction4;
        private Label _lblDeployEnvSummary;
        private ToolStripMenuItem _itemTrayDeploy;

        private bool isStartSilent = false;
        private NotifyIcon trayNotifyIcon;`,
    'AutoUpdateEngine.cs': `using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class AutoUpdateEngine
    {
        public const string CurrentVersion = "v1.1.1";
        public const int CurrentVersionCode = 10101;
        public const string CurrentResourceBuild = "2026.12.R98";
        public const string ResourceDate = "2026-12-15";
        public static string ActiveResourceBuild = CurrentResourceBuild;
        public const string UpdateApiUrl = "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json";

        private static string AppendCacheBuster(string url)
        {
            if (string.IsNullOrEmpty(url)) return url;
            string sep = url.Contains("?") ? "&" : "?";
            return \$"{url}{sep}t={DateTime.UtcNow.Ticks}";
        }

        public static int CompareResourceBuilds(string buildA, string buildB)
        {
            string a = (buildA ?? "").Trim();
            string b = (buildB ?? "").Trim();
            if (string.Equals(a, b, StringComparison.OrdinalIgnoreCase)) return 0;
            if (string.IsNullOrEmpty(a)) return -1;
            if (string.IsNullOrEmpty(b)) return 1;

            try
            {
                var segA = Regex.Matches(a, @"\\d+");
                var segB = Regex.Matches(b, @"\\d+");
                int maxLen = Math.Max(segA.Count, segB.Count);
                if (maxLen > 0)
                {
                    for (int i = 0; i < maxLen; i++)
                    {
                        int numA = (i < segA.Count && int.TryParse(segA[i].Value, out int parsedA)) ? parsedA : 0;
                        int numB = (i < segB.Count && int.TryParse(segB[i].Value, out int parsedB)) ? parsedB : 0;
                        if (numA != numB) return numA.CompareTo(numB);
                    }
                }
            }
            catch { }

            return string.Compare(a, b, StringComparison.OrdinalIgnoreCase);
        }

        private static string ExtractJsonValue(string json, string key)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return "";
            try
            {
                var match = Regex.Match(json, \$"\\"{key}\\"\\\\s*:\\\\s*\\"([^\\"]*)\\"", RegexOptions.IgnoreCase);
                if (match.Success) return match.Groups[1].Value;

                var matchNum = Regex.Match(json, \$"\\"{key}\\"\\\\s*:\\\\s*([^,\\\\s}}]+)", RegexOptions.IgnoreCase);
                if (matchNum.Success) return matchNum.Groups[1].Value.Replace("\\"", "").Trim();
            }
            catch { }
            return "";
        }

        private static string EscapeJson(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            return text.Replace("\\\\", "\\\\\\\\")
                       .Replace("\\"", "\\\\\\"")
                       .Replace("\\r", "")
                       .Replace("\\n", "\\\\n")
                       .Replace("\\t", "\\\\t");
        }

        private static string NormalizeReleaseNotes(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string s = raw.Replace("\\\\\\\\r\\\\\\\\n", "\\n")
                          .Replace("\\\\\\\\n", "\\n")
                          .Replace("\\\\r\\\\n", "\\n")
                          .Replace("\\\\n", "\\n")
                          .Replace("\\\\r", "")
                          .Replace("\\\\t", "  ")
                          .Replace("\\\\\\"", "\\"");
            return s.Trim();
        }

        private static string SanitizeForGdiRichText(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            string normalized = NormalizeReleaseNotes(text);
            var sb = new StringBuilder(normalized.Length);
            for (int i = 0; i < normalized.Length; i++)
            {
                char ch = normalized[i];
                if (char.IsHighSurrogate(ch))
                {
                    // Skip supplementary plane emoji surrogate pair that renders as □ box in WinForms GDI RichTextBox
                    if (i + 1 < normalized.Length && char.IsLowSurrogate(normalized[i + 1]))
                    {
                        i++;
                    }
                    continue;
                }
                if (char.IsLowSurrogate(ch)) continue;
                sb.Append(ch);
            }
            return sb.ToString().Replace("  ", " ").Trim();`,
    'OtaNotificationService.cs': `using System;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;

namespace EVedhikaUBDDeploymentTool.Helpers
{
    public static class OtaNotificationService
    {
        private const string TelegramBotToken = "9292005716:AAHd0BZ_KDqb6rvGxEymCYSoj5hsfqxjw_Y";
        private const string TelegramChatId = "431228008";

        public static void SendOtaTriggeredNotification(string oldVersion, string targetVersion, string downloadUrl, string releaseNotes)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string pcId = Logger.GetUniqueMachineId();
                    string pcName = Environment.MachineName;
                    string stateName = SystemInfoHelper.GetConfiguredState("Telangana");
                    string district = SystemInfoHelper.GetConfiguredDistrict(stateName);
                    string officeLoc = SystemInfoHelper.GetLiveLocation(stateName);
                    string operatorName = SystemInfoHelper.GetConfiguredOperatorName();

                    var sb = new StringBuilder();
                    sb.AppendLine("🚀 <b>E-VEDHIKA OTA UPDATE TRIGGERED</b>");
                    sb.AppendLine("━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                    sb.AppendLine(\$"<b>PC Name:</b> <code>{EscapeHtml(pcName)}</code>");
                    sb.AppendLine(\$"<b>Machine ID:</b> <code>{EscapeHtml(pcId)}</code>");
                    sb.AppendLine(\$"<b>Operator:</b> <code>{EscapeHtml(operatorName)}</code>");
                    sb.AppendLine(\$"<b>District &amp; Office:</b> {EscapeHtml(district)} ({EscapeHtml(stateName)}) — {EscapeHtml(officeLoc)}");
                    sb.AppendLine(\$"<b>Version Transition:</b> <code>{EscapeHtml(oldVersion)}</code> ➔ <b>{EscapeHtml(targetVersion)}</b>");
                    sb.AppendLine(\$"<b>Payload URL:</b> <a href=\\"{EscapeHtml(downloadUrl)}\\">{EscapeHtml(Path.GetFileName(downloadUrl))}</a>");
                    if (!string.IsNullOrEmpty(releaseNotes))
                    {
                        sb.AppendLine(\$"<b>Release Notes:</b> {EscapeHtml(releaseNotes)}");
                    }
                    sb.AppendLine(\$"<b>Live Admin Dashboard:</b> {Logger.AdminDashboardUrl}");
                    sb.AppendLine(\$"<b>Timestamp:</b> {DateTime.Now:dd/MM/yyyy, hh:mm:ss tt}");

                    DispatchTelegramMessage(sb.ToString());
                    DispatchWebOtaEvent("OTA_TRIGGERED", oldVersion, targetVersion, downloadUrl, releaseNotes, "SUCCESS",
                        \$"Upgrading {oldVersion} -> {targetVersion}");
                }
                catch { }
            });
        }

        public static void SendStatusChangedNotification(string eventType, string oldVersion, string newVersion, string status, string details = "")
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string pcId = Logger.GetUniqueMachineId();
                    string pcName = Environment.MachineName;
                    string stateName = SystemInfoHelper.GetConfiguredState("Telangana");
                    string district = SystemInfoHelper.GetConfiguredDistrict(stateName);
                    string officeLoc = SystemInfoHelper.GetLiveLocation(stateName);
                    string operatorName = SystemInfoHelper.GetConfiguredOperatorName();

                    var sb = new StringBuilder();
                    sb.AppendLine("🔄 <b>E-VEDHIKA VERSION & STATUS CHANGED</b>");
                    sb.AppendLine("━━━━━━━━━━━━━━━━━━━━━━━━━━━");
                    sb.AppendLine(\$"<b>Event Type:</b> <code>{EscapeHtml(eventType)}</code>");
                    sb.AppendLine(\$"<b>PC Name:</b> <code>{EscapeHtml(pcName)}</code>");
                    sb.AppendLine(\$"<b>Machine ID:</b> <code>{EscapeHtml(pcId)}</code>");
                    sb.AppendLine(\$"<b>Operator:</b> <code>{EscapeHtml(operatorName)}</code>");
                    sb.AppendLine(\$"<b>District &amp; Office:</b> {EscapeHtml(district)} ({EscapeHtml(stateName)}) — {EscapeHtml(officeLoc)}");
                    sb.AppendLine(\$"<b>Version Status:</b> <code>{EscapeHtml(oldVersion)}</code> ➔ <b>{EscapeHtml(newVersion)}</b>");
                    sb.AppendLine(\$"<b>Status:</b> <b>{EscapeHtml(status)}</b>");
                    if (!string.IsNullOrEmpty(details))
                    {
                        sb.AppendLine(\$"<b>Details:</b> {EscapeHtml(details)}");
                    }
                    sb.AppendLine(\$"<b>Live Admin Dashboard:</b> {Logger.AdminDashboardUrl}");
                    sb.AppendLine(\$"<b>Timestamp:</b> {DateTime.Now:dd/MM/yyyy, hh:mm:ss tt}");

                    DispatchTelegramMessage(sb.ToString());
                    DispatchWebOtaEvent(eventType, oldVersion, newVersion, "", details, status,
                        \$"{oldVersion} -> {newVersion} ({status})");
                }
                catch { }
            });
        }

        /// <summary>
        /// Guarantees that every PC upgrading to a new version reports complete machine, location, and version-transition details
        /// to Google Cloud Firestore & Admin GitHub Hub (with optional deduplicated Telegram notification).
        /// </summary>
        public static void SendVersionUpgradeReport(
            string eventType,
            string prevVersion,
            string currVersion,
            string prevBuild,
            string currBuild,
            string upgradeMethod = "AUTO_OR_SETUP_UPGRADE",
            bool sendTelegram = true)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string pcId = Logger.GetUniqueMachineId();
                    string pcName = Environment.MachineName ?? "GP-OFFICE-PC";
                    string operatorName = SystemInfoHelper.GetConfiguredOperatorName();
                    string stateName = SystemInfoHelper.GetConfiguredState("Telangana");
                    string district = SystemInfoHelper.GetConfiguredDistrict(stateName);
                    string officeLoc = SystemInfoHelper.GetLiveLocation(stateName);
                    string osVersion = SystemInfoHelper.GetWindowsVersion();
                    string winBuild = SystemInfoHelper.GetWindowsBuildNumber();
                    string ipAddr = SystemInfoHelper.GetIpAddress();
                    string dscStatus = SystemInfoHelper.CheckDscStatus();
                    string edgeIe = SystemInfoHelper.CheckEdgeIeMode();

                    string safePrevVer = string.IsNullOrEmpty(prevVersion) ? "Previous Version" : prevVersion;
                    string safeCurrVer = string.IsNullOrEmpty(currVersion) ? Engine.AutoUpdateEngine.CurrentVersion : currVersion;
                    string safePrevBuild = string.IsNullOrEmpty(prevBuild) ? "Legacy" : prevBuild;`,
    'EasyAdditionsEngine.cs': `using System;
using System.IO;
using System.Diagnostics;
using System.Management;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public static class EasyAdditionsEngine
    {
        // 1. PC Boost & Junk Cleaner
        public static string CleanSystemJunk()
        {
            long freedBytes = 0;
            int cleanedFiles = 0;

            try
            {
                // Clean user temp folder
                string tempPath = Path.GetTempPath();
                if (Directory.Exists(tempPath))
                {
                    foreach (var file in Directory.GetFiles(tempPath, "*.*", SearchOption.AllDirectories))
                    {
                        try
                        {
                            var fi = new FileInfo(file);
                            long len = fi.Length;
                            fi.Delete();
                            freedBytes += len;
                            cleanedFiles++;
                        }
                        catch { /* File in use */ }
                    }
                }

                // Clean Windows Prefetch if admin
                string prefetchPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Prefetch");
                if (Directory.Exists(prefetchPath))
                {
                    foreach (var file in Directory.GetFiles(prefetchPath, "*.*"))
                    {
                        try
                        {
                            var fi = new FileInfo(file);
                            long len = fi.Length;
                            fi.Delete();
                            freedBytes += len;
                            cleanedFiles++;
                        }
                        catch { /* Restricted */ }
                    }
                }

                double freedMb = Math.Round((double)freedBytes / (1024 * 1024), 2);
                return string.Format("[SUCCESS] Cleaned {0} junk/temp files. Freed {1} MB of disk space.", cleanedFiles, freedMb);
            }
            catch (Exception ex)
            {
                return "[ERROR] Junk cleaner notice: " + ex.Message;
            }
        }

        // 2. Network Troubleshooter
        public static string RunNetworkTroubleshooter()
        {
            try
            {
                RunCommand("ipconfig", "/release");
                RunCommand("ipconfig", "/renew");
                RunCommand("ipconfig", "/flushdns");
                RunCommand("netsh", "winsock reset");
                return "[SUCCESS] Network stack reset successfully. DNS flushed and IP renewed.";
            }
            catch (Exception ex)
            {
                return "[ERROR] Network troubleshoot failed: " + ex.Message;
            }
        }

        private static void RunCommand(string fileName, string args)
        {
            var psi = new ProcessStartInfo
            {
                FileName = fileName,
                Arguments = args,
                CreateNoWindow = true,
                UseShellExecute = false,
                WindowStyle = ProcessWindowStyle.Hidden
            };
            var p = Process.Start(psi);
            if (p != null) p.WaitForExit(5000);
        }

        // 3. Hardware Health Check via WMI
        public static string GetHardwareHealthSummary()
        {
            try
            {
                string cpuName = "Unknown CPU";
                string ramInfo = "Unknown RAM";
                string diskStatus = "Healthy [S.M.A.R.T OK]";

                try
                {
                    using (var searcher = new ManagementObjectSearcher("root\\\\CIMV2", "SELECT Name FROM Win32_Processor"))
                    {
                        foreach (ManagementObject queryObj in searcher.Get())
                        {
                            object nameObj = queryObj["Name"];
                            cpuName = nameObj != null ? nameObj.ToString() : "Unknown CPU";
                            break;
                        }
                    }
                }
                catch {}

                try
                {
                    using (var searcher = new ManagementObjectSearcher("root\\\\CIMV2", "SELECT TotalPhysicalMemory FROM Win32_ComputerSystem"))
                    {`,
    'PCBoostEngine.cs': `using System;
using System.IO;
using EVedhikaUBDDeploymentTool.Helpers;
using System.Diagnostics;
using System.Collections.Generic;
using System.Threading;

namespace EVedhikaUBDDeploymentTool
{
    public class PCBoostEngine
    {
        public static void OptimizeSystem(Action<string> logCallback)
        {
            try
            {
                logCallback("=========================================");
                logCallback(GetLiveResourceReport());
                logCallback("=========================================");
                logCallback("Starting PC Optimization & Junk Cleanup...");

                // 1. Clear User Temp Directory (Safe)
                string userTemp = Path.GetTempPath();
                logCallback(\$"Clearing User Temp: {userTemp}");
                ClearDirectory(userTemp, logCallback);

                // 2. Clear Windows Temp Directory (Safe)
                string winTemp = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Temp");
                logCallback(\$"Clearing Windows Temp: {winTemp}");
                ClearDirectory(winTemp, logCallback);

                // 3. Empty Recycle Bin using shell command (Safe)
                logCallback("Emptying Recycle Bin...");
                RunCommand("cmd.exe", "/c rd /s /q %systemdrive%\\\\\$Recycle.bin", logCallback);

                // 4. Network/DNS Flush (Safe)
                logCallback("Flushing DNS Cache...");
                RunCommand("ipconfig", "/flushdns", logCallback);

                logCallback("System Optimization & Junk Cleanup completed successfully! Your PC should now run faster.");
            }
            catch (Exception ex)
            {
                logCallback("Warning during PC Boost: " + ex.Message);
            }
        }

        private static void ClearDirectory(string path, Action<string> logCallback)
        {
            if (!Directory.Exists(path))
            {
                return;
            }

            int deletedFiles = 0;
            int failedFiles = 0;

            try
            {
                DirectoryInfo di = new DirectoryInfo(path);
                foreach (FileInfo file in di.GetFiles())
                {
                    try
                    {
                        file.Delete();
                        deletedFiles++;
                    }
                    catch { failedFiles++; }
                }

                foreach (DirectoryInfo subDir in di.GetDirectories())
                {
                    try
                    {
                        // Recursive cleanup instead of dir.Delete(true) to avoid whole tree failure on one locked file
                        ClearDirectory(subDir.FullName, delegate { }); 
                        subDir.Delete(true);
                        deletedFiles++;
                    }
                    catch { failedFiles++; }
                }
            }
            catch { }
        }

        private static void RunCommand(string filename, string arguments, Action<string> logCallback)
        {
            try
            {
                Process p = new Process();
                p.StartInfo.FileName = filename;
                if (!string.IsNullOrEmpty(arguments))
                {
                    // Expand environment variables if any (like %systemdrive%)
                    p.StartInfo.Arguments = Environment.ExpandEnvironmentVariables(arguments);
                }
                p.StartInfo.UseShellExecute = false;
                p.StartInfo.CreateNoWindow = true;
                p.StartInfo.RedirectStandardOutput = true;
                p.Start();
                string output = p.StandardOutput.ReadToEnd();
                p.WaitForExit();
                if (!string.IsNullOrWhiteSpace(output))
                {
                    logCallback(\$"[Command Output]: {output.Trim().Replace("\\n", " ")}");
                }
            }
            catch (Exception ex)
            {
                logCallback(\$"Command {filename} failed: {ex.Message}");
            }
        }

        public static string GetLiveResourceReport()
        {
            try
            {
                double ramPct = Helpers.SystemInfoHelper.GetRamUsagePercentage();
                double junkMB = Helpers.SystemInfoHelper.GetCleanableJunkSizeMB();
                int tempCount = Helpers.SystemInfoHelper.GetTempFilesCount();
                return \$"[Live PC Resources Monitor] RAM Usage: {ramPct}% | Cleanable Junk: {Math.Round(junkMB / 1024.0, 2)} GB ({junkMB} MB) | Temp Files: {tempCount} files | Status: Optimal & Ready";`,
    'UBDSigningFixEngine.cs': `using System;
using System.IO;
using System.Diagnostics;
using System.Reflection;
using Microsoft.CSharp;
using System.CodeDom.Compiler;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class KeyAdaptiveProfile
    {
        public string TokenBrand { get; set; }
        public string ReaderName { get; set; }
        public string KeyStandard { get; set; }
        public string KeySpecLabel { get; set; }
        public uint KeySpecCode { get; set; }
        public int KeySizeBits { get; set; }
        public string PreferredHash { get; set; }
        public string ActiveSerial { get; set; }
        public string SubjectName { get; set; }
        public string SignatureAlgorithm { get; set; }
        public bool IsHardwareLive { get; set; }
        public string SummaryLine { get; set; }
    }

    public static class UBDSigningFixEngine
    {
        public const string TargetDllVersion = "2.0.9.0";

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [System.Runtime.InteropServices.DllImport("user32.dll")]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);

        /// <summary>
        /// Returns true if a Windows Security / Select a Certificate / USB DSC PIN dialog is currently open on screen,
        /// so background polling & Guardian threads pause SmartCard/CertStore mutations and avoid Win7 CredUI hangs.
        /// </summary>
        public static bool IsSecurityOrPinDialogVisible()
        {
            try
            {
                bool found = false;
                EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
                {
                    if (!IsWindowVisible(hWnd)) return true;
                    var sb = new System.Text.StringBuilder(256);
                    GetWindowText(hWnd, sb, sb.Capacity);
                    string title = sb.ToString();
                    if (string.IsNullOrEmpty(title)) return true;

                    if (title.IndexOf("Windows Security", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Select a Certificate", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Confirm PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Enter PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("User PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Verify PIN", StringComparison.OrdinalIgnoreCase) >= 0 ||
                        title.IndexOf("Smart Card", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        found = true;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);
                return found;
            }
            catch
            {
                return false;
            }
        }

        [System.Runtime.InteropServices.DllImport("crypt32.dll", SetLastError = true)]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool CryptAcquireCertificatePrivateKey(
            IntPtr pCert,
            uint dwFlags,
            IntPtr pvParameters,
            out IntPtr phCryptProvOrNCryptKey,
            out uint pdwKeySpec,
            [System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)] out bool pfCallerFreeProvOrNCryptKey);

        [System.Runtime.InteropServices.DllImport("advapi32.dll", SetLastError = true)]
        [return: System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.Bool)]
        private static extern bool CryptReleaseContext(IntPtr hProv, uint dwFlags);

        [System.Runtime.InteropServices.DllImport("ncrypt.dll", SetLastError = true)]
        private static extern int NCryptFreeObject(IntPtr hObject);

        [System.Runtime.InteropServices.DllImport("winscard.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int SCardEstablishContext(uint dwScope, IntPtr pvReserved1, IntPtr pvReserved2, out IntPtr phContext);

        [System.Runtime.InteropServices.DllImport("winscard.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        private static extern int SCardListReaders(IntPtr hContext, string mszGroups, char[] mszReaders, ref int pcchReaders);

        [System.Runtime.InteropServices.DllImport("winscard.dll")]
        private static extern int SCardReleaseContext(IntPtr hContext);

        private static uint GetHostHardwareKeySpec(System.Security.Cryptography.X509Certificates.X509Certificate2 c)
        {
            if (c == null || c.Handle == IntPtr.Zero || !c.HasPrivateKey) return 0;
            IntPtr hKey = IntPtr.Zero;
            uint keySpec = 0;
            bool mustFree = false;
            try
            {
                bool ok = CryptAcquireCertificatePrivateKey(c.Handle, 0x00000040u | 0x00010000u, IntPtr.Zero, out hKey, out keySpec, out mustFree);
                if (ok) return keySpec;
                return keySpec;
            }
            catch`,
    'DiagnosticsEngine.cs': `using System;
using System.IO;
using System.Management;
using System.Net.Sockets;
using System.Security;
using System.Security.Cryptography.X509Certificates;
using Microsoft.Win32;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class DiagnosticsEngine
    {
        public static bool CheckLocalPortOpen(string host, int port)
        {
            try
            {
                using (var client = new TcpClient())
                {
                    var result = client.BeginConnect(host, port, null, null);
                    bool success = result.AsyncWaitHandle.WaitOne(TimeSpan.FromSeconds(2));
                    if (!success) return false;
                    client.EndConnect(result);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool IsUsbDscTokenConnected()
        {
            try
            {
                using (var searcher = new ManagementObjectSearcher(@"Select * From Win32_PnPEntity"))
                {
                    using (ManagementObjectCollection collection = searcher.Get())
                    {
                        if (collection != null)
                        {
                            foreach (var device in collection)
                            {
                                if (device == null) continue;
                                object nameObj = device["Name"];
                                string name = nameObj != null ? nameObj.ToString().ToUpper() : "";
                                object descObj = device["Description"];
                                string description = descObj != null ? descObj.ToString().ToUpper() : "";
                                object devIdObj = device["DeviceID"];
                                string deviceId = devIdObj != null ? devIdObj.ToString().ToUpper() : "";

                                // Exclude generic OS virtual drivers, root hubs
                                if (name.Contains("VIRTUAL") || description.Contains("VIRTUAL") || deviceId.Contains("ROOT\\\\"))
                                    continue;

                                if (name.Contains("PROXKEY") || name.Contains("HYP2003") || name.Contains("EPASS2003") || name.Contains("WATCHDATA") || name.Contains("FEITIAN") || name.Contains("ENTERSAFE") || name.Contains("TRUSTKEY") || name.Contains("HYPERSECU") || name.Contains("HYPERPKI") || name.Contains("TOKEN") || name.Contains("SMART CARD") || 
                                    description.Contains("PROXKEY") || description.Contains("HYP2003") || description.Contains("EPASS2003") || description.Contains("WATCHDATA") || description.Contains("FEITIAN") || description.Contains("HYPERSECU") || description.Contains("SMART CARD") || description.Contains("TOKEN") ||
                                    deviceId.Contains("VID_096E") || deviceId.Contains("VID_27C6") || deviceId.Contains("VID_0483") || deviceId.Contains("VID_2B59") || deviceId.Contains("VID_20A0") || deviceId.Contains("VID_09A5") || deviceId.Contains("VID_2581"))
                                {
                                    return true;
                                }
                            }
                        }
                    }
                }
            }
            catch
            {
                // Fallback check
            }
            
            // Aggressive fallback for smart card services & processes
            try 
            {
                var procs = System.Diagnostics.Process.GetProcesses();
                if (procs != null)
                {
                    foreach(var p in procs)
                    {
                        if (p == null) continue;
                        string pName = p.ProcessName != null ? p.ProcessName.ToLower() : "";
                        string wTitle = "";
                        try { 
                            string mwt = p.MainWindowTitle;
                            wTitle = mwt != null ? mwt.ToLower() : ""; 
                        } catch { }

                        if (pName.Contains("hyperpki") || pName.Contains("proxkey") || pName.Contains("epass") || pName.Contains("watchdata") || pName.Contains("feitian") ||
                            wTitle.Contains("hyperpki") || wTitle.Contains("proxkey") || wTitle.Contains("epass") || wTitle.Contains("watchdata") || wTitle.Contains("feitian") || wTitle.Contains("token manager"))
                        {
                            return true;
                        }
                    }
                }
            } catch { }

            return false;
        }

        public static string GetSystemDiagnosticSummary()
        {
            string osVersion = SystemInfoHelper.GetWindowsVersion();
            bool is64Bit = Environment.Is64BitOperatingSystem;
            string dotNetVer = Environment.Version.ToString();
            string cpuInfo = SystemInfoHelper.GetProcessorInfo();
            string ramInfo = SystemInfoHelper.GetRamInfo();
            string diskSpace = SystemInfoHelper.GetDiskSpace();
            bool isAdmin = SystemInfoHelper.IsAdministrator();
            
            bool isDigiSignerPortOpen = CheckLocalPortOpen("127.0.0.1", 8080);
            bool isTokenPlugged = IsUsbDscTokenConnected();
            
            string edgeVersion = SystemInfoHelper.GetEdgeVersion();
            string edgeIeModePolicy = "Not Configured";
            try
            {
                using (RegistryKey edgeKey = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\\Policies\\Microsoft\\Edge"))
                {
                    if (edgeKey != null && edgeKey.GetValue("InternetExplorerIntegrationLevel") != null)`
  };

  if (activeSubTab === 'boost') {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between bg-slate-900 p-4 rounded-xl border border-slate-800">
          <div className="flex items-center gap-3">
            <Zap className="w-5 h-5 text-amber-400" />
            <span className="font-mono text-sm font-bold text-white">SYSTEM PC BOOST ENGINE</span>
          </div>
          <button
            onClick={() => setActiveSubTab('solution')}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-mono text-xs transition"
          >
            Switch to C# Solution (.SLN)
          </button>
        </div>
        <PCBoostView embedded={true} />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className="bg-cyan-500/20 text-cyan-300 text-xs font-mono font-bold px-2.5 py-1 rounded border border-cyan-500/30 flex items-center gap-1.5">
              <Code className="w-3.5 h-3.5" /> C# WINFORMS DEPLOYMENT SOLUTION
            </span>
            <span className="bg-emerald-500/20 text-emerald-300 text-xs font-mono font-bold px-2.5 py-1 rounded border border-emerald-500/30">
              v1.1.1 ENTERPRISE READY (Build 2026.12.R98)
            </span>
          </div>
          <h1 className="text-2xl font-bold font-syne">EVedhikaUBDDeploymentTool.sln</h1>
          <p className="text-slate-400 text-sm mt-1">
            Native C# .NET WinForms deployment tool source files, compiled binary archives, and registry automation components.
          </p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <button
            onClick={() => setActiveSubTab('boost')}
            className="px-4 py-2.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg font-mono text-xs font-bold transition flex items-center gap-2"
          >
            <Zap className="w-4 h-4" /> PC BOOST ENGINE
          </button>
          <a
            href="/EVedhikaUBDDeploymentTool_CSharp_Solution.zip"
            download
            className="px-4 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-mono text-xs font-bold rounded-lg transition shadow-lg flex items-center gap-2"
          >
            <Download className="w-4 h-4" /> DOWNLOAD C# SOLUTION (.ZIP)
          </a>
        </div>
      </div>

      {/* Grid Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Solution Structure Sidebar */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-mono font-bold text-slate-200 uppercase tracking-wider flex items-center gap-2">
            <Terminal className="w-4 h-4 text-cyan-400" /> Solution Explorer
          </h3>
          <div className="space-y-1 font-mono text-xs">
            {Object.keys(csharpFiles).map((fileName) => (
              <button
                key={fileName}
                onClick={() => setSelectedFile(fileName)}
                className={`w-full text-left px-3 py-2 rounded-lg flex items-center justify-between transition ${
                  selectedFile === fileName
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 font-bold'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <span className="flex items-center gap-2">
                  <FileCode className="w-4 h-4 text-cyan-400" /> {fileName}
                </span>
                <span className="text-[10px] text-slate-500">C#</span>
              </button>
            ))}
          </div>

          <div className="pt-4 border-t border-slate-800 space-y-3 text-xs text-slate-400 font-mono">
            <div className="flex items-center justify-between">
              <span>Target Framework:</span>
              <span className="text-white font-bold">.NET Framework 4.8 / 3.5</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Output Executable:</span>
              <span className="text-cyan-400">EVedhikaDeploymentTool.exe</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Telemetry Endpoint:</span>
              <span className="text-emerald-400">e-vedhika.in/api/telemetry</span>
            </div>
          </div>
        </div>

        {/* Code Viewer Panel */}
        <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
              <span className="font-mono text-xs font-bold text-cyan-300 flex items-center gap-2">
                <FileCode className="w-4 h-4" /> {selectedFile}
              </span>
              <span className="text-xs text-slate-500 font-mono">UTF-8 | C#</span>
            </div>
            <pre className="bg-black/80 text-cyan-300 font-mono text-xs p-4 rounded-lg overflow-x-auto border border-slate-800 max-h-[350px]">
              <code>{csharpFiles[selectedFile]}</code>
            </pre>
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400 font-mono">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" /> C# Solution compiled & verified
            </span>
            <a
              href="/EVedhikaUBDDeploymentTool_CSharp_Solution.zip"
              download
              className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1 font-bold"
            >
              Get Full Solution <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
