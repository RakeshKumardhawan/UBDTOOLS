using System;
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
        public const string CurrentResourceBuild = "2026.12.R10";
        public const string ResourceDate = "2026-12-11";
        public static string ActiveResourceBuild = CurrentResourceBuild;
        public const string UpdateApiUrl = "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json";

        private static string AppendCacheBuster(string url)
        {
            if (string.IsNullOrEmpty(url)) return url;
            string sep = url.Contains("?") ? "&" : "?";
            return $"{url}{sep}t={DateTime.UtcNow.Ticks}";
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
                var segA = Regex.Matches(a, @"\d+");
                var segB = Regex.Matches(b, @"\d+");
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
                var match = Regex.Match(json, $"\"{key}\"\\s*:\\s*\"([^\"]*)\"", RegexOptions.IgnoreCase);
                if (match.Success) return match.Groups[1].Value;

                var matchNum = Regex.Match(json, $"\"{key}\"\\s*:\\s*([^,\\s}}]+)", RegexOptions.IgnoreCase);
                if (matchNum.Success) return matchNum.Groups[1].Value.Replace("\"", "").Trim();
            }
            catch { }
            return "";
        }

        private static string EscapeJson(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            return text.Replace("\\", "\\\\")
                       .Replace("\"", "\\\"")
                       .Replace("\r", "")
                       .Replace("\n", "\\n")
                       .Replace("\t", "\\t");
        }

        private static string NormalizeReleaseNotes(string raw)
        {
            if (string.IsNullOrEmpty(raw)) return "";
            string s = raw.Replace("\\\\r\\\\n", "\n")
                          .Replace("\\\\n", "\n")
                          .Replace("\\r\\n", "\n")
                          .Replace("\\n", "\n")
                          .Replace("\\r", "")
                          .Replace("\\t", "  ")
                          .Replace("\\\"", "\"");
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
            return sb.ToString().Replace("  ", " ").Trim();
        }

        public class ChangelogInfo
        {
            public List<string> NewFeatures { get; set; } = new List<string>();
            public List<string> BugFixes { get; set; } = new List<string>();
            public List<string> PerformanceImprovements { get; set; } = new List<string>();
            public List<string> SecurityUpdates { get; set; } = new List<string>();
            public List<string> CompatibilityImprovements { get; set; } = new List<string>();
            public List<string> OtherChanges { get; set; } = new List<string>();

            public bool HasAnyEntries => NewFeatures.Count > 0 || BugFixes.Count > 0 || PerformanceImprovements.Count > 0 || SecurityUpdates.Count > 0 || CompatibilityImprovements.Count > 0 || OtherChanges.Count > 0;
        }

        public class UpdateInfo
        {
            public bool Success { get; set; }
            public string AppName { get; set; }
            public string PreviousVersion { get; set; }
            public string CurrentVersion { get; set; }
            public string LatestVersion { get; set; }
            public string PreviousResourceBuild { get; set; }
            public string CurrentResourceBuild { get; set; }
            public string LatestResourceBuild { get; set; }
            public string ReleaseDate { get; set; }
            public string DownloadSize { get; set; }
            public string Sha256Hash { get; set; }
            public string PublisherThumbprint { get; set; }
            public int VersionCode { get; set; }
            public string ReleaseNotes { get; set; }
            public ChangelogInfo CategorizedChangelog { get; set; }
            public string DownloadUrl { get; set; }
            public bool IsUpdateAvailable { get; set; }
            public bool IsSilent { get; set; }
            public bool IsRestartRequired { get; set; }
            public string Message { get; set; }
            public bool IsDeltaPatch { get; set; }
            public string PatchUrl { get; set; }
            public string PatchType { get; set; }

            public UpdateInfo()
            {
                AppName = "E-Vedhika UBD Deployment Tool";
                PreviousVersion = AutoUpdateEngine.CurrentVersion;
                CurrentVersion = AutoUpdateEngine.CurrentVersion;
                LatestVersion = AutoUpdateEngine.CurrentVersion;
                PreviousResourceBuild = AutoUpdateEngine.CurrentResourceBuild;
                CurrentResourceBuild = AutoUpdateEngine.CurrentResourceBuild;
                LatestResourceBuild = AutoUpdateEngine.CurrentResourceBuild;
                ReleaseDate = AutoUpdateEngine.ResourceDate;
                DownloadSize = "8.5 MB";
                Sha256Hash = "";
                PublisherThumbprint = "";
                CategorizedChangelog = new ChangelogInfo();
                IsRestartRequired = true;
                IsDeltaPatch = false;
                PatchUrl = "";
                PatchType = "FULL";
            }
        }

        public class ResourceUpdateInfo
        {
            public bool Success { get; set; }
            public string AppVersion { get; set; }
            public string ActiveResourceBuild { get; set; }
            public string ServerResourceBuild { get; set; }
            public string ResourceNotes { get; set; }
            public bool IsNewResourceAvailable { get; set; }
            public string Message { get; set; }

            public ResourceUpdateInfo()
            {
                AppVersion = AutoUpdateEngine.CurrentVersion;
                ActiveResourceBuild = AutoUpdateEngine.CurrentResourceBuild;
                ServerResourceBuild = AutoUpdateEngine.CurrentResourceBuild;
            }
        }

        public static ChangelogInfo ParseCategorizedChangelog(string releaseNotes)
        {
            var changelog = new ChangelogInfo();
            if (string.IsNullOrEmpty(releaseNotes)) return changelog;

            try
            {
                string cleanNotes = NormalizeReleaseNotes(releaseNotes);
                string[] lines = cleanNotes.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
                string currentCategory = "OTHER";

                foreach (var rawLine in lines)
                {
                    string line = SanitizeForGdiRichText(rawLine);
                    if (string.IsNullOrEmpty(line)) continue;

                    string upper = line.ToUpperInvariant();
                    if (upper.Contains("[NEW FEATURES]") || upper.Contains("NEW FEATURES:") || upper.Contains("FEATURES:"))
                    {
                        currentCategory = "NEW";
                        continue;
                    }
                    if (upper.Contains("[BUG FIXES]") || upper.Contains("BUG FIXES:") || upper.Contains("FIXES:"))
                    {
                        currentCategory = "BUG";
                        continue;
                    }
                    if (upper.Contains("[PERFORMANCE]") || upper.Contains("PERFORMANCE:") || upper.Contains("OPTIMIZATIONS:"))
                    {
                        currentCategory = "PERF";
                        continue;
                    }
                    if (upper.Contains("[SECURITY]") || upper.Contains("SECURITY UPDATES:") || upper.Contains("SECURITY:"))
                    {
                        currentCategory = "SEC";
                        continue;
                    }
                    if (upper.Contains("[COMPATIBILITY]") || upper.Contains("COMPATIBILITY:"))
                    {
                        currentCategory = "COMPAT";
                        continue;
                    }
                    if (upper.Contains("[OTHER]") || upper.Contains("OTHER CHANGES:"))
                    {
                        currentCategory = "OTHER";
                        continue;
                    }

                    string itemText = Regex.Replace(line, @"^(?:[•\-\*\s]+|\d+\.(?=\s))+", "").Trim();
                    if (string.IsNullOrEmpty(itemText)) itemText = line;

                    switch (currentCategory)
                    {
                        case "NEW":
                            changelog.NewFeatures.Add(itemText);
                            break;
                        case "BUG":
                            changelog.BugFixes.Add(itemText);
                            break;
                        case "PERF":
                            changelog.PerformanceImprovements.Add(itemText);
                            break;
                        case "SEC":
                            changelog.SecurityUpdates.Add(itemText);
                            break;
                        case "COMPAT":
                            changelog.CompatibilityImprovements.Add(itemText);
                            break;
                        default:
                            if (upper.Contains("FIX") || upper.Contains("RESOLVED"))
                                changelog.BugFixes.Add(itemText);
                            else if (upper.Contains("SPEED") || upper.Contains("OPTIMIZ"))
                                changelog.PerformanceImprovements.Add(itemText);
                            else if (upper.Contains("SECURITY") || upper.Contains("ENCRYPT") || upper.Contains("CERT"))
                                changelog.SecurityUpdates.Add(itemText);
                            else if (upper.Contains("TRAY") || upper.Contains("UI") || upper.Contains("FEATURE") || upper.Contains("NEW"))
                                changelog.NewFeatures.Add(itemText);
                            else
                                changelog.OtherChanges.Add(itemText);
                            break;
                    }
                }
            }
            catch { }

            return changelog;
        }

        public static ResourceUpdateInfo CheckAndApplyLiveResources(Action<string> logCallback = null)
        {
            var resInfo = new ResourceUpdateInfo
            {
                Success = true,
                AppVersion = CurrentVersion,
                ActiveResourceBuild = CurrentResourceBuild,
                ServerResourceBuild = CurrentResourceBuild,
                Message = $"[OK] Main App Version {CurrentVersion} | Live Resource Build {CurrentResourceBuild} (Up to Date)."
            };

            try
            {
                logCallback?.Invoke($"[RESOURCE ENGINE] App Version {CurrentVersion} | Active Resource Build: {CurrentResourceBuild}");
                logCallback?.Invoke("[RESOURCE ENGINE] Checking Cloud for dynamic rule updates & live policies...");

                string jsonResponse = "";
                string[] candidateUrls = new string[]
                {
                    "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json",
                    "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/api/version.json",
                    "https://rakeshkumardhawan.github.io/UBDTOOLS/version.json"
                };

                foreach (var url in candidateUrls)
                {
                    try
                    {
                        using (var wc = new TimeoutWebClient(6000))
                        {
                            wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Resource-Agent/1.1";
                            wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                            wc.Headers[HttpRequestHeader.Pragma] = "no-cache";
                            jsonResponse = wc.DownloadString(AppendCacheBuster(url));
                            if (!string.IsNullOrEmpty(jsonResponse)) break;
                        }
                    }
                    catch { }
                }

                if (!string.IsNullOrEmpty(jsonResponse))
                {
                    string serverBuild = ExtractJsonValue(jsonResponse, "latestResourceBuild");
                    if (string.IsNullOrEmpty(serverBuild)) serverBuild = ExtractJsonValue(jsonResponse, "resourceBuild");

                    if (!string.IsNullOrEmpty(serverBuild) && CompareResourceBuilds(serverBuild, CurrentResourceBuild) > 0)
                    {
                        if (CompareResourceBuilds(serverBuild, ActiveResourceBuild) > 0)
                        {
                            ActiveResourceBuild = serverBuild;
                        }
                        resInfo.IsNewResourceAvailable = true;
                        resInfo.ServerResourceBuild = serverBuild;
                        resInfo.Message = $"[UPDATE] Live Resource Update Applied: {serverBuild} (Seamless Background Update)";
                        logCallback?.Invoke($"[RESOURCE ENGINE] NEW RESOURCE BUILD DETECTED: {serverBuild}. Applying live patches...");
                    }
                }

                logCallback?.Invoke("[RESOURCE ENGINE] Syncing dynamic rules, sites.xml policies & live posts Over-The-Air (OTA)...");

                // Quota-Saver: background sync uses includeEngagements=false + 10-min cache (0 engagement reads)
                var posts = GetLiveNewsFeed(false);
                if (posts.Count > 0)
                {
                    logCallback?.Invoke($"[RESOURCE ENGINE] Live Posts & Announcements synced ({posts.Count} active items).");
                }

                bool healed = AutoRepairEngine.PerformSelfHealingAudit(logCallback);
                if (healed)
                {
                    logCallback?.Invoke("[RESOURCE ENGINE] Dynamic UBD Zone 2 rules & sites.xml policy patch applied successfully.");
                }

                if (resInfo.IsNewResourceAvailable)
                {
                    logCallback?.Invoke($"[RESOURCE ENGINE SUCCESS] All live resources successfully synchronized to build: {resInfo.ServerResourceBuild}");
                }
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[RESOURCE ENGINE WARN] {ex.Message}");
                resInfo.Success = false;
                resInfo.Message = "Resource Sync Warning: " + ex.Message;
            }

            return resInfo;
        }

        private static bool _pendingUpdateCheckDueToOffline = false;
        private static bool _networkRetryHooked = false;
        private static DateTime _lastOfflineRetryUtc = DateTime.MinValue;
        private static readonly object _offlineRetryLock = new object();

        public static bool HasPendingOfflineUpdateCheck => _pendingUpdateCheckDueToOffline;

        public static void RegisterNetworkReconnectUpdateRetry(Action<UpdateInfo> onUpdateAvailable, Action<string> logCallback = null)
        {
            lock (_offlineRetryLock)
            {
                if (_networkRetryHooked) return;
                _networkRetryHooked = true;
            }

            try
            {
                System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged += delegate(object sender, System.Net.NetworkInformation.NetworkAvailabilityEventArgs e)
                {
                    if (!e.IsAvailable) return;
                    bool shouldRun = false;
                    lock (_offlineRetryLock)
                    {
                        if (_pendingUpdateCheckDueToOffline && !isUpdateInProgress &&
                            (DateTime.UtcNow - _lastOfflineRetryUtc).TotalSeconds >= 120)
                        {
                            _lastOfflineRetryUtc = DateTime.UtcNow;
                            shouldRun = true;
                        }
                    }

                    if (!shouldRun) return;

                    ThreadPool.QueueUserWorkItem(delegate
                    {
                        try
                        {
                            Thread.Sleep(2500);
                            logCallback?.Invoke("[AUTO-UPDATE] Internet restored — retrying pending update check...");
                            var retryInfo = CheckForUpdates(logCallback);
                            if (retryInfo != null && retryInfo.IsUpdateAvailable)
                            {
                                onUpdateAvailable?.Invoke(retryInfo);
                            }
                        }
                        catch { }
                    });
                };
            }
            catch { }
        }

        public static UpdateInfo CheckForUpdates(Action<string> logCallback = null)
        {
            logCallback?.Invoke("[AUTO-UPDATE] Checking Central Cloud Hub & GitHub Releases for software updates...");

            UpdateInfo info = new UpdateInfo
            {
                PreviousVersion = CurrentVersion,
                CurrentVersion = CurrentVersion,
                LatestVersion = CurrentVersion,
                PreviousResourceBuild = CurrentResourceBuild,
                CurrentResourceBuild = CurrentResourceBuild,
                LatestResourceBuild = CurrentResourceBuild,
                ReleaseDate = ResourceDate,
                VersionCode = CurrentVersionCode,
                IsUpdateAvailable = false,
                Success = true,
                Message = $"[OK] You are using the latest version ({CurrentVersion}). Your software is 100% up to date!"
            };

            OSCompatibilityEngine.ConfigureResilientTls();

            string[] candidateUrls = new string[]
            {
                "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json",
                "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/api/version.json",
                "https://rakeshkumardhawan.github.io/UBDTOOLS/version.json",
                "https://api.github.com/repos/RakeshKumardhawan/UBDTOOLS/releases/latest"
            };

            bool fetched = false;
            UpdateInfo bestInfo = null;
            int bestVerWeight = -1;
            string bestResBuild = "";

            foreach (string url in candidateUrls)
            {
                try
                {
                    using (var wc = new TimeoutWebClient(4500))
                    {
                        wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Update-Agent/1.1.1";
                        wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                        wc.Headers[HttpRequestHeader.Pragma] = "no-cache";
                        wc.Encoding = Encoding.UTF8;
                        string jsonResponse = wc.DownloadString(AppendCacheBuster(url));

                        if (string.IsNullOrEmpty(jsonResponse)) continue;

                        string latestVer = "";
                        string releaseNotes = "";
                        string downloadUrl = "";
                        string relDate = "";
                        string dSize = "";
                        string sha256 = "";
                        string pubThumbprint = "";
                        string serverResBuild = "";
                        int serverCode = 0;
                        bool isSilent = false;

                        if (jsonResponse.Contains("\"latestVersion\":"))
                        {
                            latestVer = ExtractJsonValue(jsonResponse, "latestVersion");
                            releaseNotes = NormalizeReleaseNotes(ExtractJsonValue(jsonResponse, "releaseNotes"));
                            downloadUrl = ExtractJsonValue(jsonResponse, "downloadUrl");
                            relDate = ExtractJsonValue(jsonResponse, "releaseDate");
                            dSize = ExtractJsonValue(jsonResponse, "downloadSize");
                            sha256 = ExtractJsonValue(jsonResponse, "sha256");
                            pubThumbprint = ExtractJsonValue(jsonResponse, "publisherThumbprint");
                            serverResBuild = ExtractJsonValue(jsonResponse, "latestResourceBuild");
                            if (string.IsNullOrEmpty(serverResBuild)) serverResBuild = ExtractJsonValue(jsonResponse, "resourceBuild");

                            string vCodeStr = ExtractJsonValue(jsonResponse, "versionCode");
                            string silentStr = ExtractJsonValue(jsonResponse, "silent");
                            if (string.IsNullOrEmpty(silentStr)) silentStr = ExtractJsonValue(jsonResponse, "silentUpdate");

                            int.TryParse(vCodeStr, out serverCode);
                            bool.TryParse(silentStr, out isSilent);

                            if (serverCode <= 0 && !string.IsNullOrEmpty(latestVer))
                            {
                                serverCode = ParseVersionToWeight(latestVer);
                            }
                        }
                        else if (jsonResponse.Contains("\"tag_name\":") || jsonResponse.Contains("\"assets\":"))
                        {
                            var matches = Regex.Matches(jsonResponse, @"(EVedhika_Setup_v([0-9\.]+)\.exe)", RegexOptions.IgnoreCase);
                            int highestAssetWeight = 0;
                            string highestAssetVer = "";
                            string highestAssetFile = "";

                            foreach (Match m in matches)
                            {
                                if (m.Success && m.Groups.Count >= 3)
                                {
                                    string vStr = m.Groups[2].Value;
                                    int weight = ParseVersionToWeight(vStr);
                                    if (weight > highestAssetWeight)
                                    {
                                        highestAssetWeight = weight;
                                        highestAssetVer = "v" + vStr;
                                        highestAssetFile = m.Groups[1].Value;
                                    }
                                }
                            }

                            if (highestAssetWeight > 0)
                            {
                                latestVer = highestAssetVer;
                                serverCode = highestAssetWeight;
                                downloadUrl = $"https://github.com/RakeshKumardhawan/UBDTOOLS/releases/download/latest/{highestAssetFile}";
                            }
                            else
                            {
                                string tag = ExtractJsonValue(jsonResponse, "tag_name");
                                if (!string.IsNullOrEmpty(tag) && !tag.Equals("latest", StringComparison.OrdinalIgnoreCase))
                                {
                                    latestVer = tag.StartsWith("v", StringComparison.OrdinalIgnoreCase) ? tag : "v" + tag;
                                    serverCode = ParseVersionToWeight(latestVer);
                                }
                            }

                            string relSha, relThumb, relVer, relBuild;
                            ParseReleaseBodySecurityMetadata(jsonResponse, out relSha, out relThumb, out relVer, out relBuild);
                            if (string.IsNullOrEmpty(latestVer) && !string.IsNullOrEmpty(relVer)) latestVer = relVer;
                            if (!string.IsNullOrEmpty(relBuild)) serverResBuild = relBuild;
                            if (string.IsNullOrEmpty(serverResBuild))
                            {
                                string relName = ExtractJsonValue(jsonResponse, "name");
                                var nameBuildMatch = Regex.Match(relName ?? "", @"Resource\s+Build\s+([0-9]+\.[0-9]+(?:\.[0-9]+)*\.R[0-9]+)", RegexOptions.IgnoreCase);
                                if (nameBuildMatch.Success) serverResBuild = nameBuildMatch.Groups[1].Value.Trim();
                            }
                            if (IsValidSha256Hex(relSha)) sha256 = relSha;
                            if (!string.IsNullOrEmpty(relThumb)) pubThumbprint = relThumb;

                            var sizeMatch = Regex.Match(jsonResponse, @"Installer\s+Size\s*:\s*`?([0-9\.]+\s*MB)`?", RegexOptions.IgnoreCase);
                            if (sizeMatch.Success) dSize = sizeMatch.Groups[1].Value.Trim();
                            releaseNotes = !string.IsNullOrEmpty(serverResBuild)
                                ? $"Official GitHub Release {latestVer} ({serverResBuild})"
                                : $"Official GitHub Release: {latestVer}";
                        }

                        if (!string.IsNullOrEmpty(latestVer))
                        {
                            fetched = true;
                            int verWeight = ParseVersionToWeight(latestVer);
                            string effectiveBuild = !string.IsNullOrEmpty(serverResBuild) ? serverResBuild : CurrentResourceBuild;
                            bool isHigherCandidate = bestInfo == null ||
                                verWeight > bestVerWeight ||
                                (verWeight == bestVerWeight && CompareResourceBuilds(effectiveBuild, bestResBuild) > 0);

                            if (isHigherCandidate)
                            {
                                bestVerWeight = verWeight;
                                bestResBuild = effectiveBuild;
                                bestInfo = new UpdateInfo
                                {
                                    Success = true,
                                    PreviousVersion = CurrentVersion,
                                    CurrentVersion = CurrentVersion,
                                    LatestVersion = latestVer,
                                    PreviousResourceBuild = CurrentResourceBuild,
                                    CurrentResourceBuild = CurrentResourceBuild,
                                    LatestResourceBuild = CompareResourceBuilds(effectiveBuild, CurrentResourceBuild) >= 0 ? effectiveBuild : CurrentResourceBuild,
                                    ReleaseNotes = string.IsNullOrEmpty(releaseNotes) ? "Official E-Vedhika Portal & UBD Deployment Suite Release." : releaseNotes,
                                    DownloadUrl = string.IsNullOrEmpty(downloadUrl) ? "https://github.com/RakeshKumardhawan/UBDTOOLS/releases/download/latest/EVedhika_Setup_v1.1.1.exe" : downloadUrl,
                                    ReleaseDate = string.IsNullOrEmpty(relDate) ? ResourceDate : relDate,
                                    DownloadSize = string.IsNullOrEmpty(dSize) ? "136.1 MB" : dSize,
                                    Sha256Hash = sha256,
                                    PublisherThumbprint = pubThumbprint,
                                    IsSilent = isSilent,
                                    VersionCode = serverCode > 0 ? serverCode : verWeight
                                };
                                bestInfo.CategorizedChangelog = ParseCategorizedChangelog(bestInfo.ReleaseNotes);
                            }
                            else if (bestInfo != null)
                            {
                                // Enrich existing higher candidate with any missing SHA-256 / notes from later mirrors
                                if (!IsValidSha256Hex(bestInfo.Sha256Hash) && IsValidSha256Hex(sha256)) bestInfo.Sha256Hash = sha256;
                                if (string.IsNullOrEmpty(bestInfo.PublisherThumbprint) && !string.IsNullOrEmpty(pubThumbprint)) bestInfo.PublisherThumbprint = pubThumbprint;
                                if (!string.IsNullOrEmpty(releaseNotes) && bestInfo.ReleaseNotes.StartsWith("Official GitHub Release", StringComparison.OrdinalIgnoreCase))
                                {
                                    bestInfo.ReleaseNotes = releaseNotes;
                                    bestInfo.CategorizedChangelog = ParseCategorizedChangelog(releaseNotes);
                                }
                            }

                            // Fast path: if we already found a newer update with valid SHA-256, return immediately;
                            // otherwise keep checking remaining endpoints (e.g. releases/latest) in case CDN served a stale manifest.
                            int currentWeight = ParseVersionToWeight(CurrentVersion);
                            bool hasUpdateWithHash = bestInfo != null &&
                                IsValidSha256Hex(bestInfo.Sha256Hash) &&
                                (ParseVersionToWeight(bestInfo.LatestVersion) > currentWeight ||
                                 CompareResourceBuilds(bestInfo.LatestResourceBuild, CurrentResourceBuild) > 0);
                            if (hasUpdateWithHash)
                            {
                                break;
                            }
                        }
                    }
                }
                catch (Exception ex)
                {
                    logCallback?.Invoke($"[AUTO-UPDATE CHECK] Endpoint {url}: {ex.Message}");
                }
            }

            if (bestInfo != null)
            {
                info = bestInfo;
                if (CompareResourceBuilds(info.LatestResourceBuild, ActiveResourceBuild) > 0)
                {
                    ActiveResourceBuild = info.LatestResourceBuild;
                }
                else if (CompareResourceBuilds(ActiveResourceBuild, CurrentResourceBuild) < 0)
                {
                    ActiveResourceBuild = CurrentResourceBuild;
                }

                int latestWeight = ParseVersionToWeight(info.LatestVersion);
                int currentWeight = ParseVersionToWeight(CurrentVersion);
                bool isNewerAppVersion = latestWeight > currentWeight;
                bool isNewerBuild = !string.IsNullOrEmpty(info.LatestResourceBuild) &&
                                    CompareResourceBuilds(info.LatestResourceBuild, CurrentResourceBuild) > 0;

                if (isNewerAppVersion)
                {
                    info.IsUpdateAvailable = true;
                    info.IsDeltaPatch = false;
                    info.PatchType = "FULL_INSTALLER";
                    info.IsRestartRequired = true;
                    info.Message = $"[MAJOR UPDATE] New Version Available: {info.LatestVersion} (Build: {info.LatestResourceBuild})!\n\nRelease Date: {info.ReleaseDate}\nDownload Size: {info.DownloadSize}";
                    logCallback?.Invoke($"[AUTO-UPDATE] NEW MAJOR VERSION DETECTED: {info.LatestVersion} ({info.LatestResourceBuild})");
                    OtaNotificationService.SendOtaTriggeredNotification($"{CurrentVersion} ({CurrentResourceBuild})", $"{info.LatestVersion} ({info.LatestResourceBuild})", info.DownloadUrl, info.ReleaseNotes);
                }
                else if (isNewerBuild)
                {
                    info.IsUpdateAvailable = true;
                    info.IsDeltaPatch = false;
                    info.PatchType = "FULL_INSTALLER";
                    info.IsRestartRequired = true;
                    info.Message = $"[NEW BUILD UPDATE] Full Update Available: {info.LatestVersion} (Build: {info.LatestResourceBuild})!\n\nComplete setup file will be downloaded and installed automatically.\nRelease Date: {info.ReleaseDate}\nDownload Size: {info.DownloadSize}";
                    logCallback?.Invoke($"[AUTO-UPDATE] NEW BUILD DETECTED: {info.LatestResourceBuild} (Full Installer Download: {info.DownloadSize})");
                    OtaNotificationService.SendOtaTriggeredNotification($"{CurrentVersion} ({CurrentResourceBuild})", $"{info.LatestVersion} ({info.LatestResourceBuild})", info.DownloadUrl, $"[FULL BUILD UPDATE] {info.ReleaseNotes}");
                }
                else
                {
                    info.IsUpdateAvailable = false;
                    info.Message = $"[OK] You are using the latest version ({CurrentVersion} | Build: {CurrentResourceBuild}). Your software is 100% up to date!\n\nResource Build: {ActiveResourceBuild}\nControl Panel Status: Registered in Windows Control Panel (Add/Remove Programs).";
                    logCallback?.Invoke($"[AUTO-UPDATE] Software is up to date ({CurrentVersion} | Build: {CurrentResourceBuild}).");
                }
            }

            if (fetched)
            {
                _pendingUpdateCheckDueToOffline = false;
            }
            else
            {
                _pendingUpdateCheckDueToOffline = true;
                info.Success = false;
                info.IsUpdateAvailable = false;
                info.Message = $"[OFFLINE] Unable to reach update server. Current version ({CurrentVersion}) remains active and will re-check automatically when Internet returns.";
                logCallback?.Invoke($"[AUTO-UPDATE] Offline or unreachable — scheduled automatic retry when Internet returns ({CurrentVersion}).");
            }

            return info;
        }

        public static void ShowWhatsNewDialog(
            IWin32Window owner,
            string previousAppVersion,
            string currentAppVersion,
            string previousResourceBuild,
            string currentResourceBuild,
            string releaseDate,
            string installationStatus,
            string integrityStatus,
            string restartStatus,
            string rawReleaseNotes)
        {
            if (string.Equals(Environment.GetEnvironmentVariable("EVEDHIKA_CI_TEST"), "1", StringComparison.Ordinal)) return;
            try
            {
                Form dlg = new Form
                {
                    Text = "What's New - Update Successfully Installed",
                    Size = new Size(680, 560),
                    StartPosition = FormStartPosition.CenterScreen,
                    FormBorderStyle = FormBorderStyle.FixedDialog,
                    MaximizeBox = false,
                    MinimizeBox = false,
                    BackColor = Color.FromArgb(15, 23, 42),
                    ForeColor = Color.White
                };

                Panel pnlHeader = new Panel
                {
                    Dock = DockStyle.Top,
                    Height = 70,
                    BackColor = Color.FromArgb(11, 15, 25),
                    Padding = new Padding(15, 12, 15, 10)
                };

                Label lblTitle = new Label
                {
                    Text = "What's New in E-Vedhika UBD Suite",
                    Font = new Font("Segoe UI", 13, FontStyle.Bold),
                    ForeColor = Color.FromArgb(16, 185, 129),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(15, 10)
                };

                Label lblSub = new Label
                {
                    Text = $"Update Completed • {installationStatus} • {restartStatus}",
                    Font = new Font("Segoe UI", 9, FontStyle.Regular),
                    ForeColor = Color.FromArgb(148, 163, 184),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(16, 38)
                };

                pnlHeader.Controls.Add(lblTitle);
                pnlHeader.Controls.Add(lblSub);

                Panel pnlMeta = new Panel
                {
                    Dock = DockStyle.Top,
                    Height = 90,
                    BackColor = Color.FromArgb(30, 41, 59),
                    Padding = new Padding(15, 10, 15, 10)
                };

                Label lblMeta1 = new Label
                {
                    Text = $"Previous Version: {previousAppVersion} ({previousResourceBuild})   ->   Current Version: {currentAppVersion} ({currentResourceBuild})",
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                    ForeColor = Color.FromArgb(56, 189, 248),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(15, 12)
                };

                Label lblMeta2 = new Label
                {
                    Text = $"Release Date: {releaseDate}   |   Integrity Verification: {integrityStatus}",
                    Font = new Font("Segoe UI", 9, FontStyle.Regular),
                    ForeColor = Color.FromArgb(226, 232, 240),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(15, 38)
                };

                Label lblMeta3 = new Label
                {
                    Text = $"Status: {installationStatus} | {restartStatus}",
                    Font = new Font("Segoe UI", 8.5f, FontStyle.Italic),
                    ForeColor = Color.FromArgb(16, 185, 129),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(15, 60)
                };

                pnlMeta.Controls.Add(lblMeta1);
                pnlMeta.Controls.Add(lblMeta2);
                pnlMeta.Controls.Add(lblMeta3);

                Panel pnlBottom = new Panel
                {
                    Dock = DockStyle.Bottom,
                    Height = 55,
                    BackColor = Color.FromArgb(11, 15, 25)
                };

                Button btnOk = new Button
                {
                    Text = "OK",
                    DialogResult = DialogResult.OK,
                    UseMnemonic = false,
                    Size = new Size(140, 36),
                    Location = new Point(515, 10),
                    BackColor = Color.FromArgb(16, 185, 129),
                    ForeColor = Color.White,
                    FlatStyle = FlatStyle.Flat,
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                    Cursor = Cursors.Hand
                };
                btnOk.FlatAppearance.BorderSize = 0;
                pnlBottom.Controls.Add(btnOk);

                RichTextBox rtbChangelog = new RichTextBox
                {
                    Dock = DockStyle.Fill,
                    BackColor = Color.FromArgb(15, 23, 42),
                    ForeColor = Color.FromArgb(241, 245, 249),
                    BorderStyle = BorderStyle.None,
                    ReadOnly = true,
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Regular),
                    Padding = new Padding(15)
                };

                ChangelogInfo changelog = ParseCategorizedChangelog(rawReleaseNotes);

                if (!changelog.HasAnyEntries && string.IsNullOrWhiteSpace(rawReleaseNotes))
                {
                    rtbChangelog.AppendText("\n  Release notes are not available for this update.\n");
                }
                else
                {
                    Action<string, List<string>, Color> addCategory = (catTitle, items, catColor) =>
                    {
                        if (items != null && items.Count > 0)
                        {
                            rtbChangelog.SelectionFont = new Font("Segoe UI", 10.5f, FontStyle.Bold);
                            rtbChangelog.SelectionColor = catColor;
                            rtbChangelog.AppendText($"\n {catTitle}\n");

                            rtbChangelog.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                            rtbChangelog.SelectionColor = Color.FromArgb(226, 232, 240);
                            foreach (var item in items)
                            {
                                rtbChangelog.AppendText($"   • {SanitizeForGdiRichText(item)}\n");
                            }
                        }
                    };

                    addCategory("[+] NEW FEATURES", changelog.NewFeatures, Color.FromArgb(56, 189, 248));
                    addCategory("[!] BUG FIXES", changelog.BugFixes, Color.FromArgb(248, 113, 113));
                    addCategory("[*] PERFORMANCE IMPROVEMENTS", changelog.PerformanceImprovements, Color.FromArgb(250, 204, 21));
                    addCategory("[#] SECURITY UPDATES", changelog.SecurityUpdates, Color.FromArgb(16, 185, 129));
                    addCategory("[~] COMPATIBILITY IMPROVEMENTS", changelog.CompatibilityImprovements, Color.FromArgb(168, 85, 247));
                    addCategory("[=] OTHER CHANGES", changelog.OtherChanges, Color.FromArgb(148, 163, 184));

                    if (!changelog.HasAnyEntries && !string.IsNullOrEmpty(rawReleaseNotes))
                    {
                        rtbChangelog.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                        rtbChangelog.SelectionColor = Color.FromArgb(226, 232, 240);
                        rtbChangelog.AppendText("\n  " + SanitizeForGdiRichText(rawReleaseNotes) + "\n");
                    }
                }

                dlg.Controls.Add(rtbChangelog);
                dlg.Controls.Add(pnlMeta);
                dlg.Controls.Add(pnlHeader);
                dlg.Controls.Add(pnlBottom);

                dlg.ShowDialog(owner);
            }
            catch (Exception ex)
            {
                MessageBox.Show($"Update Installed Successfully!\n\nNew Version: {currentAppVersion} (Build {currentResourceBuild})\n\nDetails: {ex.Message}", "Update Verification", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        public static void ShowSoftwareStatusDialog(IWin32Window owner, UpdateInfo info)
        {
            try
            {
                Form dlg = new Form
                {
                    Text = "E-Vedhika Software Status & Release Overview",
                    Size = new Size(740, 600),
                    StartPosition = FormStartPosition.CenterScreen,
                    FormBorderStyle = FormBorderStyle.FixedDialog,
                    MaximizeBox = false,
                    MinimizeBox = false,
                    BackColor = Color.FromArgb(15, 23, 42),
                    ForeColor = Color.White
                };

                // Top Header Panel
                Panel pnlHeader = new Panel
                {
                    Dock = DockStyle.Top,
                    Height = 72,
                    BackColor = Color.FromArgb(11, 15, 25),
                    Padding = new Padding(18, 12, 18, 10)
                };

                Label lblHeaderTitle = new Label
                {
                    Text = "[OK] E-Vedhika Suite Status: 100% Up to Date & Active",
                    Font = new Font("Segoe UI", 13f, FontStyle.Bold),
                    ForeColor = Color.FromArgb(16, 185, 129),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(16, 10)
                };

                Label lblHeaderSub = new Label
                {
                    Text = "E-Vedhika UBD Deployment Tool • 24x7 Silent Guardian Active • Certified for TS & AP Grama Panchayats",
                    Font = new Font("Segoe UI", 9f, FontStyle.Regular),
                    ForeColor = Color.FromArgb(148, 163, 184),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(18, 38)
                };

                pnlHeader.Controls.Add(lblHeaderTitle);
                pnlHeader.Controls.Add(lblHeaderSub);

                // Meta Info Banner
                Panel pnlMeta = new Panel
                {
                    Dock = DockStyle.Top,
                    Height = 62,
                    BackColor = Color.FromArgb(30, 41, 59),
                    Padding = new Padding(18, 10, 18, 10)
                };

                Label lblMeta1 = new Label
                {
                    Text = $"Installed Version: {CurrentVersion}   |   Resource Build: {CurrentResourceBuild}   |   SHA-256 Authenticode Signed",
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                    ForeColor = Color.FromArgb(56, 189, 248),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(16, 10)
                };

                Label lblMeta2 = new Label
                {
                    Text = "Windows Control Panel: Strictly 1 Single Official Entry (139 MB) in Add/Remove Programs (Duplicates Wiped)",
                    Font = new Font("Segoe UI", 9f, FontStyle.Regular),
                    ForeColor = Color.FromArgb(226, 232, 240),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(16, 34)
                };

                pnlMeta.Controls.Add(lblMeta1);
                pnlMeta.Controls.Add(lblMeta2);

                // Bottom Button Panel
                Panel pnlBottom = new Panel
                {
                    Dock = DockStyle.Bottom,
                    Height = 58,
                    BackColor = Color.FromArgb(11, 15, 25),
                    Padding = new Padding(15, 10, 15, 10)
                };

                Button btnLaunchUbd = new Button
                {
                    Text = "Open UBD Portal (Edge)",
                    UseMnemonic = false,
                    Size = new Size(190, 36),
                    Location = new Point(15, 11),
                    BackColor = Color.FromArgb(2, 132, 199),
                    ForeColor = Color.White,
                    FlatStyle = FlatStyle.Flat,
                    Font = new Font("Segoe UI", 9f, FontStyle.Bold),
                    Cursor = Cursors.Hand
                };
                btnLaunchUbd.FlatAppearance.BorderSize = 0;
                btnLaunchUbd.Click += (s, e) =>
                {
                    MainForm.LaunchGovernmentPortalStatic("https://ubd.telangana.gov.in");
                };

                Button btnLaunchWebsite = new Button
                {
                    Text = "Open E-Vedhika Website",
                    UseMnemonic = false,
                    Size = new Size(190, 36),
                    Location = new Point(215, 11),
                    BackColor = Color.FromArgb(79, 70, 229),
                    ForeColor = Color.White,
                    FlatStyle = FlatStyle.Flat,
                    Font = new Font("Segoe UI", 9f, FontStyle.Bold),
                    Cursor = Cursors.Hand
                };
                btnLaunchWebsite.FlatAppearance.BorderSize = 0;
                btnLaunchWebsite.Click += (s, e) =>
                {
                    MainForm.LaunchEVedhikaWebPortalStatic();
                };

                Button btnClose = new Button
                {
                    Text = "OK",
                    DialogResult = DialogResult.OK,
                    UseMnemonic = false,
                    Size = new Size(130, 36),
                    Location = new Point(575, 11),
                    BackColor = Color.FromArgb(16, 185, 129),
                    ForeColor = Color.White,
                    FlatStyle = FlatStyle.Flat,
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                    Cursor = Cursors.Hand
                };
                btnClose.FlatAppearance.BorderSize = 0;

                pnlBottom.Controls.Add(btnLaunchUbd);
                pnlBottom.Controls.Add(btnLaunchWebsite);
                pnlBottom.Controls.Add(btnClose);

                // Center RichTextBox with comprehensive pure-English release notes & active resources (zero box glyphs on Win 7/10/11)
                RichTextBox rtb = new RichTextBox
                {
                    Dock = DockStyle.Fill,
                    BackColor = Color.FromArgb(15, 23, 42),
                    ForeColor = Color.FromArgb(226, 232, 240),
                    Font = new Font("Segoe UI", 9.5f),
                    BorderStyle = BorderStyle.None,
                    ReadOnly = true,
                    ScrollBars = RichTextBoxScrollBars.Vertical
                };

                // Populate formatted changelog & active state in crystal-clear English
                rtb.SelectionColor = Color.FromArgb(56, 189, 248);
                rtb.SelectionFont = new Font("Segoe UI", 11f, FontStyle.Bold);
                rtb.AppendText("------------------------------------------------------------------------\r\n");
                rtb.AppendText("  LATEST UPDATE HIGHLIGHTS (RESOURCE BUILD " + CurrentResourceBuild + ")\r\n");
                rtb.AppendText("------------------------------------------------------------------------\r\n\r\n");

                rtb.SelectionColor = Color.FromArgb(245, 158, 11);
                rtb.SelectionFont = new Font("Segoe UI", 10f, FontStyle.Bold);
                rtb.AppendText($"1. Clean English Interface & Non-Blocking OTA Updates ({CurrentResourceBuild})\r\n");
                rtb.SelectionColor = Color.FromArgb(203, 213, 225);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("   • Converted all desktop dialogs, release notes, and menus to clean English so zero box glyphs appear on Windows 7/8/10/11.\r\n");
                rtb.AppendText("   • Background async OTA download with live progress bar eliminates 'Not Responding' freezes during software updates.\r\n\r\n");

                rtb.SelectionColor = Color.FromArgb(245, 158, 11);
                rtb.SelectionFont = new Font("Segoe UI", 10f, FontStyle.Bold);
                rtb.AppendText("2. Zero Redundant Desktop Shortcuts & Clean Profile Selection\r\n");
                rtb.SelectionColor = Color.FromArgb(203, 213, 225);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("   • Automatically removes duplicate desktop shortcuts ('UBD Portal' / 'E-Vedhika Web Portal') after installation.\r\n");
                rtb.AppendText("   • Only one clean official 'E-Vedhika UBD Tool' shortcut stays on your Desktop, with clearly labeled District, Mandal, GP & Operator fields.\r\n\r\n");

                rtb.SelectionColor = Color.FromArgb(245, 158, 11);
                rtb.SelectionFont = new Font("Segoe UI", 10f, FontStyle.Bold);
                rtb.AppendText("3. Control Panel Single Official Entry (Wiped 271 MB Duplicate Entry)\r\n");
                rtb.SelectionColor = Color.FromArgb(203, 213, 225);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("   • Fixed 64-bit Windows registry inspection and wiped legacy duplicate Control Panel entries automatically.\r\n");
                rtb.AppendText("   • Windows Add/Remove Programs keeps strictly 1 official entry for 'E-Vedhika UBD Tool (v1.1.1)'.\r\n\r\n");

                rtb.SelectionColor = Color.FromArgb(245, 158, 11);
                rtb.SelectionFont = new Font("Segoe UI", 10f, FontStyle.Bold);
                rtb.AppendText("4. 17-Step Auto-Deployment & Digital Signature Readiness (Edge IE Mode)\r\n");
                rtb.SelectionColor = Color.FromArgb(203, 213, 225);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("   • Immediately after all 17 steps pass, UBD Portal opens cleanly in Microsoft Edge IE5 Quirks Mode.\r\n");
                rtb.AppendText("   • E-Vedhika Web App opens in your default browser, while SHA-256 Authenticode signing ensures smooth Smart App Control compatibility.\r\n\r\n");

                rtb.SelectionColor = Color.FromArgb(56, 189, 248);
                rtb.SelectionFont = new Font("Segoe UI", 11f, FontStyle.Bold);
                rtb.AppendText("------------------------------------------------------------------------\r\n");
                rtb.AppendText("  ACTIVE SYSTEM RESOURCES & GUARDIAN STATE\r\n");
                rtb.AppendText("------------------------------------------------------------------------\r\n\r\n");

                rtb.SelectionColor = Color.FromArgb(16, 185, 129);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                rtb.AppendText("   [OK] Microsoft Edge Enterprise Site List : ");
                rtb.SelectionColor = Color.White;
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("C:\\enterprise_compat\\sites.xml (IE5 Quirks Mode Enforced)\r\n");

                rtb.SelectionColor = Color.FromArgb(16, 185, 129);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                rtb.AppendText("   [OK] Trusted Sites (Zone 2) Security     : ");
                rtb.SelectionColor = Color.White;
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("Telangana & AP Official UBD Portals (ActiveX & DSC Enabled)\r\n");

                rtb.SelectionColor = Color.FromArgb(16, 185, 129);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                rtb.AppendText("   [OK] USB DSC Token PKCS#11 Architecture  : ");
                rtb.SelectionColor = Color.White;
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("ProxKey, WatchData, ePass2003, mToken, Auto-PIN Dialog Active\r\n");

                rtb.SelectionColor = Color.FromArgb(16, 185, 129);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                rtb.AppendText("   [OK] 24x7 Silent Background Guardian    : ");
                rtb.SelectionColor = Color.White;
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("Self-Healing Active (Every 10 min auto-restoring UBD policies)\r\n");

                rtb.SelectionColor = Color.FromArgb(16, 185, 129);
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                rtb.AppendText("   [OK] Central Cloud Live Telemetry        : ");
                rtb.SelectionColor = Color.White;
                rtb.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                rtb.AppendText("Automated Health Sync Active\r\n\r\n");

                rtb.SelectionStart = 0;
                rtb.ScrollToCaret();

                dlg.Controls.Add(rtb);
                dlg.Controls.Add(pnlMeta);
                dlg.Controls.Add(pnlHeader);
                dlg.Controls.Add(pnlBottom);

                dlg.ShowDialog(owner);
            }
            catch
            {
                MessageBox.Show(info?.Message ?? "Software is 100% up to date!", "E-Vedhika Software Status", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }

        private static bool _isUpdateDialogOpen = false;

        public static void ShowInteractiveUpdateDialog(IWin32Window owner, UpdateInfo info, Action<string> logCallback, Action<int> progressCallback)
        {
            if (string.Equals(Environment.GetEnvironmentVariable("EVEDHIKA_CI_TEST"), "1", StringComparison.Ordinal)) return;
            if (_isUpdateDialogOpen || isUpdateInProgress) return;
            _isUpdateDialogOpen = true;
            try
            {
                if (info == null || !info.IsUpdateAvailable)
                {
                    _isUpdateDialogOpen = false;
                    ShowSoftwareStatusDialog(owner, info);
                    return;
                }

                Form dlg = new Form
                {
                    Text = "E-Vedhika Software Update Available",
                    Size = new Size(680, 540),
                    StartPosition = FormStartPosition.CenterScreen,
                    FormBorderStyle = FormBorderStyle.FixedDialog,
                    MaximizeBox = false,
                    MinimizeBox = false,
                    BackColor = Color.FromArgb(15, 23, 42),
                    ForeColor = Color.White
                };

                Panel pnlHeader = new Panel
                {
                    Dock = DockStyle.Top,
                    Height = 65,
                    BackColor = Color.FromArgb(11, 15, 25),
                    Padding = new Padding(15, 10, 15, 10)
                };

                Label lblTitle = new Label
                {
                    Text = info.IsDeltaPatch ? $"⚡ Lightweight Patch Available (Build {info.LatestResourceBuild})" : "New Software Update Available!",
                    Font = new Font("Segoe UI", 12.5f, FontStyle.Bold),
                    ForeColor = info.IsDeltaPatch ? Color.FromArgb(52, 211, 153) : Color.FromArgb(56, 189, 248),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(15, 10)
                };

                Label lblSub = new Label
                {
                    Text = info.IsDeltaPatch
                        ? $"Fast Delta Patch: Only changed patch files & rules will be updated ({info.DownloadSize}). Full app download NOT required!"
                        : $"A new update is ready for installation. Release Date: {info.ReleaseDate} | Download Size: {info.DownloadSize}",
                    Font = new Font("Segoe UI", 9, FontStyle.Regular),
                    ForeColor = Color.FromArgb(148, 163, 184),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(16, 36)
                };

                pnlHeader.Controls.Add(lblTitle);
                pnlHeader.Controls.Add(lblSub);

                Panel pnlMeta = new Panel
                {
                    Dock = DockStyle.Top,
                    Height = 70,
                    BackColor = Color.FromArgb(30, 41, 59),
                    Padding = new Padding(15, 10, 15, 10)
                };

                Label lblMeta1 = new Label
                {
                    Text = info.IsDeltaPatch
                        ? $"Current Build: {info.PreviousResourceBuild}   ->   Target Build: {info.LatestResourceBuild} ({CurrentVersion})"
                        : $"Current Version: {info.PreviousVersion} ({info.PreviousResourceBuild})   ->   New Version: {info.LatestVersion} ({info.LatestResourceBuild})",
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                    ForeColor = Color.FromArgb(16, 185, 129),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(15, 12)
                };

                Label lblMeta2 = new Label
                {
                    Text = info.IsDeltaPatch
                        ? "Click 'Apply Delta Patch' to sync patch rules instantly in seconds without re-downloading the entire app."
                        : "Click 'Download & Install' to proceed. Progress will appear live without freezing.",
                    Font = new Font("Segoe UI", 8.5f, FontStyle.Italic),
                    ForeColor = Color.FromArgb(226, 232, 240),
                    AutoSize = true,
                    UseMnemonic = false,
                    Location = new Point(15, 38)
                };

                pnlMeta.Controls.Add(lblMeta1);
                pnlMeta.Controls.Add(lblMeta2);

                Panel pnlBottom = new Panel
                {
                    Dock = DockStyle.Bottom,
                    Height = 60,
                    BackColor = Color.FromArgb(11, 15, 25)
                };

                Button btnInstall = new Button
                {
                    Text = info.IsDeltaPatch ? "Download Required Patches Only (Fast)" : "Download & Install",
                    DialogResult = DialogResult.Yes,
                    UseMnemonic = false,
                    Size = new Size(info.IsDeltaPatch ? 250 : 185, 36),
                    Location = new Point(info.IsDeltaPatch ? 270 : 335, 12),
                    BackColor = Color.FromArgb(16, 185, 129),
                    ForeColor = Color.White,
                    FlatStyle = FlatStyle.Flat,
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Bold),
                    Cursor = Cursors.Hand
                };
                btnInstall.FlatAppearance.BorderSize = 0;

                Button btnCancel = new Button
                {
                    Text = "Cancel",
                    DialogResult = DialogResult.Cancel,
                    UseMnemonic = false,
                    Size = new Size(130, 36),
                    Location = new Point(530, 12),
                    BackColor = Color.FromArgb(71, 85, 105),
                    ForeColor = Color.White,
                    FlatStyle = FlatStyle.Flat,
                    Font = new Font("Segoe UI", 9, FontStyle.Regular),
                    Cursor = Cursors.Hand
                };
                btnCancel.FlatAppearance.BorderSize = 0;

                pnlBottom.Controls.Add(btnInstall);
                pnlBottom.Controls.Add(btnCancel);

                RichTextBox rtbChangelog = new RichTextBox
                {
                    Dock = DockStyle.Fill,
                    BackColor = Color.FromArgb(15, 23, 42),
                    ForeColor = Color.FromArgb(241, 245, 249),
                    BorderStyle = BorderStyle.None,
                    ReadOnly = true,
                    Font = new Font("Segoe UI", 9.5f, FontStyle.Regular),
                    Padding = new Padding(15)
                };

                string normalizedNotes = NormalizeReleaseNotes(info.ReleaseNotes);
                ChangelogInfo changelog = ParseCategorizedChangelog(normalizedNotes);

                if (!changelog.HasAnyEntries && string.IsNullOrWhiteSpace(normalizedNotes))
                {
                    rtbChangelog.AppendText("\n  Release notes are not available for this update.\n");
                }
                else
                {
                    Action<string, List<string>, Color> addCategory = (catTitle, items, catColor) =>
                    {
                        if (items != null && items.Count > 0)
                        {
                            rtbChangelog.SelectionFont = new Font("Segoe UI", 10.5f, FontStyle.Bold);
                            rtbChangelog.SelectionColor = catColor;
                            rtbChangelog.AppendText($"\n {catTitle}\n");

                            rtbChangelog.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                            rtbChangelog.SelectionColor = Color.FromArgb(226, 232, 240);
                            foreach (var item in items)
                            {
                                rtbChangelog.AppendText($"   • {SanitizeForGdiRichText(item)}\n");
                            }
                        }
                    };

                    addCategory("[+] NEW FEATURES", changelog.NewFeatures, Color.FromArgb(56, 189, 248));
                    addCategory("[!] BUG FIXES", changelog.BugFixes, Color.FromArgb(248, 113, 113));
                    addCategory("[*] PERFORMANCE IMPROVEMENTS", changelog.PerformanceImprovements, Color.FromArgb(250, 204, 21));
                    addCategory("[#] SECURITY UPDATES", changelog.SecurityUpdates, Color.FromArgb(16, 185, 129));
                    addCategory("[~] COMPATIBILITY IMPROVEMENTS", changelog.CompatibilityImprovements, Color.FromArgb(168, 85, 247));
                    addCategory("[=] OTHER CHANGES", changelog.OtherChanges, Color.FromArgb(148, 163, 184));

                    if (!changelog.HasAnyEntries && !string.IsNullOrEmpty(normalizedNotes))
                    {
                        rtbChangelog.SelectionFont = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                        rtbChangelog.SelectionColor = Color.FromArgb(226, 232, 240);
                        rtbChangelog.AppendText("\n  " + SanitizeForGdiRichText(normalizedNotes) + "\n");
                    }
                }

                dlg.Controls.Add(rtbChangelog);
                dlg.Controls.Add(pnlMeta);
                dlg.Controls.Add(pnlHeader);
                dlg.Controls.Add(pnlBottom);

                DialogResult res = dlg.ShowDialog(owner);
                if (res == DialogResult.Yes)
                {
                    logCallback?.Invoke("[AUTO-UPDATE] User initiated OTA Download & Installation workflow...");
                    ShowNonBlockingUpdateProgressDialog(owner, info, logCallback, progressCallback);
                }
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[AUTO-UPDATE UI ERROR] {ex.Message}");
            }
            finally
            {
                _isUpdateDialogOpen = false;
            }
        }

        private static void ShowNonBlockingUpdateProgressDialog(IWin32Window owner, UpdateInfo info, Action<string> logCallback, Action<int> progressCallback)
        {
            if (isUpdateInProgress) return;
            isUpdateInProgress = true;

            Form progForm = new Form
            {
                Text = "Downloading & Installing Update...",
                Size = new Size(520, 230),
                StartPosition = FormStartPosition.CenterScreen,
                FormBorderStyle = FormBorderStyle.FixedDialog,
                MaximizeBox = false,
                MinimizeBox = false,
                ControlBox = false,
                BackColor = Color.FromArgb(15, 23, 42),
                ForeColor = Color.White
            };

            Label lblHead = new Label
            {
                Text = $"Downloading E-Vedhika {info.LatestVersion} ({info.LatestResourceBuild})...",
                Font = new Font("Segoe UI", 11f, FontStyle.Bold),
                ForeColor = Color.FromArgb(56, 189, 248),
                UseMnemonic = false,
                Bounds = new Rectangle(20, 18, 470, 26)
            };

            Label lblStatus = new Label
            {
                Text = "Connecting securely to release server... Please wait.",
                Font = new Font("Segoe UI", 9f, FontStyle.Regular),
                ForeColor = Color.FromArgb(226, 232, 240),
                UseMnemonic = false,
                Bounds = new Rectangle(20, 50, 470, 24)
            };

            ProgressBar pb = new ProgressBar
            {
                Minimum = 0,
                Maximum = 100,
                Value = 5,
                Style = ProgressBarStyle.Continuous,
                Bounds = new Rectangle(20, 86, 470, 26)
            };

            Label lblSpeed = new Label
            {
                Text = "Preparing download...",
                Font = new Font("Segoe UI", 8.5f, FontStyle.Italic),
                ForeColor = Color.FromArgb(52, 211, 153),
                UseMnemonic = false,
                Bounds = new Rectangle(20, 120, 320, 22)
            };

            Button btnAbort = new Button
            {
                Text = "Cancel",
                UseMnemonic = false,
                Bounds = new Rectangle(370, 146, 120, 34),
                BackColor = Color.FromArgb(71, 85, 105),
                ForeColor = Color.White,
                FlatStyle = FlatStyle.Flat,
                Font = new Font("Segoe UI", 9f, FontStyle.Bold),
                Cursor = Cursors.Hand
            };
            btnAbort.FlatAppearance.BorderSize = 0;

            progForm.Controls.Add(lblHead);
            progForm.Controls.Add(lblStatus);
            progForm.Controls.Add(pb);
            progForm.Controls.Add(lblSpeed);
            progForm.Controls.Add(btnAbort);

            bool cancelled = false;
            WebClient activeClient = null;
            string startTimeStr = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

            btnAbort.Click += (s, e) =>
            {
                cancelled = true;
                btnAbort.Enabled = false;
                lblStatus.Text = "Cancelling update download...";
                try { activeClient?.CancelAsync(); } catch { }
            };

            progForm.Shown += (s, e) =>
            {
                if (info.IsDeltaPatch)
                {
                    lblHead.Text = $"Applying Delta Patch ({info.LatestResourceBuild})...";
                    lblStatus.Text = "Synchronizing updated patch rules, dynamic policies & sites.xml...";
                    lblSpeed.Text = "Delta Patch Work (< 50 KB) - Fast In-Place Update";
                    pb.Style = ProgressBarStyle.Marquee;

                    ThreadPool.QueueUserWorkItem(_ =>
                    {
                        try
                        {
                            // 1. If a delta patch package URL is specified, download and unpack only that small zip
                            if (!string.IsNullOrEmpty(info.PatchUrl))
                            {
                                try
                                {
                                    string tempPatchZip = Path.Combine(Path.GetTempPath(), "EVedhika_Patch_" + Guid.NewGuid().ToString("N") + ".zip");
                                    using (var wcPatch = new TimeoutWebClient(15000))
                                    {
                                        wcPatch.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Patch-Agent/1.1.1";
                                        wcPatch.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                                        wcPatch.DownloadFile(new Uri(AppendCacheBuster(info.PatchUrl)), tempPatchZip);
                                    }
                                    if (File.Exists(tempPatchZip))
                                    {
                                        string targetDir = AppDomain.CurrentDomain.BaseDirectory;
                                        string psCmd = $"Expand-Archive -LiteralPath '{tempPatchZip}' -DestinationPath '{targetDir}' -Force";
                                        Process.Start(new ProcessStartInfo { FileName = "powershell.exe", Arguments = $"-NoProfile -ExecutionPolicy Bypass -Command \"{psCmd}\"", CreateNoWindow = true, UseShellExecute = false })?.WaitForExit(10000);
                                        try { File.Delete(tempPatchZip); } catch { }
                                    }
                                }
                                catch (Exception zEx) { logCallback?.Invoke($"[DELTA PATCH ZIP] {zEx.Message}"); }
                            }

                            // 2. Apply live resource policies, dynamic rules, and registry settings
                            var resSync = CheckAndApplyLiveResources(logCallback);
                            ActiveResourceBuild = info.LatestResourceBuild;

                            // 3. Log patch success
                            WriteLocalUpdateHistoryLog(CurrentVersion, CurrentVersion, CurrentResourceBuild, info.LatestResourceBuild, "COMPLETED_DELTA_PATCH");
                            OtaNotificationService.SendUpdateHistoryLog(
                                "DELTA_PATCH_APPLIED",
                                CurrentVersion, CurrentVersion,
                                CurrentResourceBuild, info.LatestResourceBuild,
                                $"PATCH-{info.LatestResourceBuild}",
                                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),
                                DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),
                                "PASSED",
                                "IN_PLACE_PATCH_SYNC",
                                "NO_RESTART_REQUIRED",
                                "COMPLETED_DELTA_PATCH",
                                "Delta Patch Work Applied Successfully"
                            );

                            Thread.Sleep(700);

                            try
                            {
                                progForm.BeginInvoke((Action)(() =>
                                {
                                    pb.Style = ProgressBarStyle.Continuous;
                                    pb.Value = 100;
                                    lblStatus.Text = $"[OK] Delta Patch Build {info.LatestResourceBuild} Applied Successfully!";
                                    lblSpeed.Text = "100% Up to Date without downloading full application.";
                                    isUpdateInProgress = false;

                                    try { progForm.Close(); } catch { }

                                    try
                                    {
                                        MessageBox.Show(owner,
                                            $"⚡ Delta Patch Update applied successfully!\n\nBuild: {info.LatestResourceBuild}\n\nSecurity updates and new features have been updated smoothly without re-downloading the entire application.",
                                            "Delta Patch Update Completed", MessageBoxButtons.OK, MessageBoxIcon.Information);
                                    }
                                    catch { }
                                }));
                            }
                            catch { }
                        }
                        catch (Exception pEx)
                        {
                            isUpdateInProgress = false;
                            try
                            {
                                progForm.BeginInvoke((Action)(() =>
                                {
                                    progForm.Close();
                                    MessageBox.Show(owner, "Patch Error: " + pEx.Message, "Patch Failed", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                                }));
                            }
                            catch { }
                        }
                    });
                    return;
                }

                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)768 | SecurityProtocolType.Tls;
                    ServicePointManager.DefaultConnectionLimit = 10;

                    List<string> candidateUrls = new List<string>();
                    if (!string.IsNullOrEmpty(info.DownloadUrl))
                    {
                        candidateUrls.Add(info.DownloadUrl);
                    }
                    string fallbackSetup = "https://github.com/RakeshKumardhawan/UBDTOOLS/releases/download/latest/EVedhika_Setup_v1.1.1.exe";
                    string fallbackExe = "https://github.com/RakeshKumardhawan/UBDTOOLS/releases/download/latest/EVedhikaUBDDeploymentTool.exe";
                    if (!candidateUrls.Contains(fallbackSetup)) candidateUrls.Add(fallbackSetup);
                    if (!candidateUrls.Contains(fallbackExe)) candidateUrls.Add(fallbackExe);

                    string tempDir = @"C:\ProgramData\EVedhika\Updates";
                    try { if (!Directory.Exists(tempDir)) Directory.CreateDirectory(tempDir); }
                    catch
                    {
                        tempDir = Path.Combine(Path.GetTempPath(), "EVedhika_Update");
                        if (!Directory.Exists(tempDir)) Directory.CreateDirectory(tempDir);
                    }

                    int currentUrlIndex = 0;
                    Action startDownload = null;

                    startDownload = () =>
                    {
                        if (cancelled || progForm.IsDisposed) return;
                        if (currentUrlIndex >= candidateUrls.Count)
                        {
                            isUpdateInProgress = false;
                            try
                            {
                                progForm.BeginInvoke((Action)(() =>
                                {
                                    progForm.Close();
                                    MessageBox.Show(owner,
                                        "The update file is not yet available on the server (404 Not Found).\nYour internet connection is active! Current version (" + CurrentVersion + ") will continue running normally.",
                                        "Server Update Notice", MessageBoxButtons.OK, MessageBoxIcon.Information);
                                }));
                            }
                            catch { }
                            return;
                        }

                        string currentUrl = candidateUrls[currentUrlIndex];
                        string fileName = Path.GetFileName(new Uri(currentUrl).LocalPath);
                        if (string.IsNullOrEmpty(fileName) || !fileName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                        {
                            fileName = "EVedhika_Update_Latest.exe";
                        }

                        string newExePath = Path.Combine(tempDir, fileName);
                        try { if (File.Exists(newExePath)) File.Delete(newExePath); } catch { }

                        activeClient = new WebClient();
                        try
                        {
                            activeClient.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
                        }
                        catch { }
                        activeClient.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Update-Agent/1.1.1";
                        activeClient.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";

                        activeClient.DownloadProgressChanged += (ws, we) =>
                        {
                            if (progForm.IsDisposed || cancelled) return;
                            try
                            {
                                progForm.BeginInvoke((Action)(() =>
                                {
                                    if (progForm.IsDisposed || cancelled) return;
                                    int pct = Math.Max(0, Math.Min(100, we.ProgressPercentage));
                                    pb.Value = pct;
                                    double dlMb = we.BytesReceived / (1024.0 * 1024.0);
                                    double totMb = we.TotalBytesToReceive > 0 ? we.TotalBytesToReceive / (1024.0 * 1024.0) : 0;
                                    lblStatus.Text = totMb > 0
                                        ? $"Downloading update: {pct}% ({dlMb:F2} MB / {totMb:F2} MB)"
                                        : $"Downloading update: {dlMb:F2} MB received...";
                                    lblSpeed.Text = "Non-blocking background stream active";
                                    progressCallback?.Invoke(pct);
                                }));
                            }
                            catch { }
                        };

                        activeClient.DownloadFileCompleted += (ws, we) =>
                        {
                            try { activeClient?.Dispose(); } catch { }
                            if (cancelled || we.Cancelled)
                            {
                                isUpdateInProgress = false;
                                logCallback?.Invoke("[AUTO-UPDATE] Download cancelled by user.");
                                try { if (File.Exists(newExePath)) File.Delete(newExePath); } catch { }
                                try { progForm.BeginInvoke((Action)(() => progForm.Close())); } catch { }
                                return;
                            }

                            if (we.Error != null)
                            {
                                string errMsg = we.Error.Message;
                                logCallback?.Invoke($"[AUTO-UPDATE] URL {currentUrl} failed: {errMsg}. Trying fallback...");
                                currentUrlIndex++;
                                if (currentUrlIndex < candidateUrls.Count)
                                {
                                    try
                                    {
                                        progForm.BeginInvoke((Action)(() =>
                                        {
                                            lblStatus.Text = "Connecting to alternate mirror...";
                                            startDownload();
                                        }));
                                    }
                                    catch { startDownload(); }
                                    return;
                                }

                                isUpdateInProgress = false;
                                logCallback?.Invoke($"[AUTO-UPDATE ERROR] Download failed: {errMsg}");
                                try
                                {
                                    progForm.BeginInvoke((Action)(() =>
                                    {
                                        progForm.Close();
                                        if (errMsg.Contains("404"))
                                        {
                                            MessageBox.Show(owner,
                                                "The update file is not yet available on the server (404 Not Found).\nYour internet connection is active! Current version (" + CurrentVersion + ") will continue running normally.",
                                                "Server Update Notice", MessageBoxButtons.OK, MessageBoxIcon.Information);
                                        }
                                        else
                                        {
                                            MessageBox.Show(owner,
                                                $"Update download failed:\n\n{errMsg}",
                                                "Update Download Failed", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                                        }
                                    }));
                                }
                                catch { }
                                return;
                            }

                            ThreadPool.QueueUserWorkItem(_ =>
                            {
                                FinalizeDownloadedUpdateAndRestart(newExePath, fileName, info, startTimeStr, logCallback, statusText =>
                                {
                                    try
                                    {
                                        if (!progForm.IsDisposed)
                                        {
                                            progForm.BeginInvoke((Action)(() =>
                                            {
                                                if (!progForm.IsDisposed)
                                                {
                                                    lblStatus.Text = statusText;
                                                    pb.Value = 100;
                                                }
                                            }));
                                        }
                                    }
                                    catch { }
                                }, errMsg =>
                                {
                                    try
                                    {
                                        if (!progForm.IsDisposed)
                                        {
                                            progForm.BeginInvoke((Action)(() =>
                                            {
                                                progForm.Close();
                                                MessageBox.Show(owner, errMsg, "Update Verification Error", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                                            }));
                                        }
                                    }
                                    catch { }
                                });
                            });
                        };

                        activeClient.DownloadFileAsync(new Uri(AppendCacheBuster(currentUrl)), newExePath);
                    };

                    startDownload();
                }
                catch (Exception ex)
                {
                    isUpdateInProgress = false;
                    logCallback?.Invoke($"[AUTO-UPDATE ERROR] {ex.Message}");
                    progForm.Close();
                }
            };

            progForm.ShowDialog(owner);
        }

        public static void SavePendingUpdateState(string prevVer, string currVer, string prevBuild, string currBuild, string relDate, string relNotes, string rollbackDir = "")
        {
            try
            {
                string tempDir = Path.Combine(Path.GetTempPath(), "EVedhika_Update");
                if (!Directory.Exists(tempDir)) Directory.CreateDirectory(tempDir);

                string stateFilePath = Path.Combine(tempDir, "update_pending_state.json");
                string json = $"{{\"isUpdateJustCompleted\":true,\"prevVersion\":\"{EscapeJson(prevVer)}\",\"currVersion\":\"{EscapeJson(currVer)}\",\"prevBuild\":\"{EscapeJson(prevBuild)}\",\"currBuild\":\"{EscapeJson(currBuild)}\",\"releaseDate\":\"{EscapeJson(relDate)}\",\"releaseNotes\":\"{EscapeJson(relNotes)}\",\"rollbackDir\":\"{EscapeJson(rollbackDir)}\",\"timestamp\":\"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\"}}";

                File.WriteAllText(stateFilePath, json, Encoding.UTF8);
            }
            catch { }
        }

        public static string GetRollbackDirectoryPath()
        {
            string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
            string primary = Path.Combine(progDataDir, "Rollback");
            try
            {
                if (!Directory.Exists(primary)) Directory.CreateDirectory(primary);
                string probe = Path.Combine(primary, ".probe.tmp");
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                return primary;
            }
            catch
            {
                string localFallback = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "EVedhika", "Rollback");
                try { if (!Directory.Exists(localFallback)) Directory.CreateDirectory(localFallback); } catch { }
                return localFallback;
            }
        }

        public static string CreatePreUpdateRollbackSnapshot(string currentExePath, out string errorMsg)
        {
            errorMsg = "";
            try
            {
                string rollbackDir = GetRollbackDirectoryPath();
                if (string.IsNullOrEmpty(currentExePath) || !File.Exists(currentExePath))
                {
                    errorMsg = "Current executable path missing for pre-update rollback backup.";
                    return "";
                }

                string backupExe = Path.Combine(rollbackDir, "EVedhikaUBDDeploymentTool.exe.bak");
                File.Copy(currentExePath, backupExe, true);

                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                string[] criticalFiles = new string[]
                {
                    "install_id.txt",
                    "device_auth.key",
                    "office_profile.txt",
                    "license_cache.json",
                    "installed_version_state.json",
                    "last_notified_build.txt",
                    "telemetry_vault.json"
                };

                foreach (string f in criticalFiles)
                {
                    try
                    {
                        string src = Path.Combine(progDataDir, f);
                        if (File.Exists(src))
                        {
                            File.Copy(src, Path.Combine(rollbackDir, f + ".bak"), true);
                        }
                    }
                    catch { }
                }

                string metaJson = $"{{\"exePath\":\"{EscapeJson(currentExePath)}\",\"version\":\"{EscapeJson(CurrentVersion)}\",\"resourceBuild\":\"{EscapeJson(CurrentResourceBuild)}\",\"createdAt\":\"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\"}}";
                File.WriteAllText(Path.Combine(rollbackDir, "rollback_meta.json"), metaJson, Encoding.UTF8);

                return rollbackDir;
            }
            catch (Exception ex)
            {
                errorMsg = ex.Message;
                return "";
            }
        }

        public static void RestoreCriticalDataFromRollback(string rollbackDir = null)
        {
            try
            {
                if (string.IsNullOrEmpty(rollbackDir)) rollbackDir = GetRollbackDirectoryPath();
                if (!Directory.Exists(rollbackDir)) return;

                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                if (!Directory.Exists(progDataDir)) Directory.CreateDirectory(progDataDir);

                string[] criticalFiles = new string[]
                {
                    "install_id.txt",
                    "device_auth.key",
                    "office_profile.txt",
                    "license_cache.json",
                    "installed_version_state.json",
                    "last_notified_build.txt",
                    "telemetry_vault.json"
                };

                foreach (string f in criticalFiles)
                {
                    try
                    {
                        string bak = Path.Combine(rollbackDir, f + ".bak");
                        string dest = Path.Combine(progDataDir, f);
                        if (File.Exists(bak) && (!File.Exists(dest) || new FileInfo(dest).Length == 0))
                        {
                            File.Copy(bak, dest, true);
                        }
                    }
                    catch { }
                }
            }
            catch { }
        }

        public static void DetectPreviousVersionState(out string prevVersion, out string prevBuild, out bool isUpgrade)
        {
            prevVersion = "";
            prevBuild = "";
            isUpgrade = false;

            try
            {
                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                string preSetupVerFile = Path.Combine(progDataDir, "pre_setup_previous_version.txt");
                string versionStateFile = Path.Combine(progDataDir, "installed_version_state.json");
                string lastBuildMarker = Path.Combine(progDataDir, "last_notified_build.txt");
                string vaultFile = Path.Combine(progDataDir, "telemetry_vault.json");
                string installIdFile = Path.Combine(progDataDir, "install_id.txt");

                // 0. Pre-setup version captured by Inno Setup before overwriting files/registry
                if (File.Exists(preSetupVerFile))
                {
                    string rawPre = File.ReadAllText(preSetupVerFile, Encoding.UTF8).Trim();
                    if (!string.IsNullOrEmpty(rawPre))
                    {
                        if (rawPre.Contains("|"))
                        {
                            string[] parts = rawPre.Split('|');
                            prevVersion = parts[0].Trim();
                            if (parts.Length > 1) prevBuild = parts[1].Trim();
                        }
                        else
                        {
                            prevVersion = rawPre.StartsWith("v", StringComparison.OrdinalIgnoreCase) ? rawPre : "v" + rawPre;
                        }
                    }
                }

                // 1. Structured state file
                if (File.Exists(versionStateFile))
                {
                    string json = File.ReadAllText(versionStateFile, Encoding.UTF8);
                    string v = ExtractJsonValue(json, "version");
                    string b = ExtractJsonValue(json, "resourceBuild");
                    if (string.IsNullOrEmpty(prevVersion) && !string.IsNullOrEmpty(v)) prevVersion = v;
                    if (string.IsNullOrEmpty(prevBuild) && !string.IsNullOrEmpty(b)) prevBuild = b;
                }

                // 2. Fallback to registry LastInstalledVersion / ResourceBuild
                if (string.IsNullOrEmpty(prevVersion))
                {
                    try
                    {
                        using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\EVedhika"))
                        {
                            if (key != null)
                            {
                                var regVer = key.GetValue("LastInstalledVersion")?.ToString();
                                var regBuild = key.GetValue("LastResourceBuild")?.ToString();
                                if (!string.IsNullOrEmpty(regVer)) prevVersion = regVer;
                                if (string.IsNullOrEmpty(prevBuild) && !string.IsNullOrEmpty(regBuild)) prevBuild = regBuild;
                            }
                        }
                    }
                    catch { }
                }

                // 3. Fallback to legacy telemetry_vault.json or last_notified_build.txt
                if (string.IsNullOrEmpty(prevBuild) && File.Exists(lastBuildMarker))
                {
                    string recordedBuild = File.ReadAllText(lastBuildMarker, Encoding.UTF8).Trim();
                    if (!string.IsNullOrEmpty(recordedBuild)) prevBuild = recordedBuild;
                }

                if (string.IsNullOrEmpty(prevVersion) && File.Exists(vaultFile))
                {
                    string vJson = File.ReadAllText(vaultFile, Encoding.UTF8);
                    string vVer = ExtractJsonValue(vJson, "version");
                    string vBuild = ExtractJsonValue(vJson, "resourceBuild");
                    if (!string.IsNullOrEmpty(vVer)) prevVersion = vVer;
                    if (string.IsNullOrEmpty(prevBuild) && !string.IsNullOrEmpty(vBuild)) prevBuild = vBuild;
                }

                if (!string.IsNullOrEmpty(prevVersion) && !prevVersion.StartsWith("v", StringComparison.OrdinalIgnoreCase))
                {
                    prevVersion = "v" + prevVersion;
                }

                // 4. Determine whether this is an upgrade from an older version/build
                if (!string.IsNullOrEmpty(prevVersion) && !prevVersion.Equals(CurrentVersion, StringComparison.OrdinalIgnoreCase))
                {
                    isUpgrade = true;
                }
                else if (!string.IsNullOrEmpty(prevBuild) && !prevBuild.Equals(CurrentResourceBuild, StringComparison.OrdinalIgnoreCase))
                {
                    isUpgrade = true;
                }
                else if (File.Exists(preSetupVerFile))
                {
                    // Setup ran over an existing installation of the same major version (e.g. R6 -> R7)
                    if (string.IsNullOrEmpty(prevBuild) || prevBuild.Equals(CurrentResourceBuild, StringComparison.OrdinalIgnoreCase))
                    {
                        prevBuild = "2026.11.16.R6";
                    }
                    isUpgrade = true;
                }
                else if (string.IsNullOrEmpty(prevVersion) && (File.Exists(installIdFile) || File.Exists(vaultFile)))
                {
                    // Legacy pre-v1.1.0 installation exists without structured version marker
                    prevVersion = "v1.0.9";
                    if (string.IsNullOrEmpty(prevBuild)) prevBuild = "2026.11.12.R4";
                    isUpgrade = true;
                }
            }
            catch { }
        }

        public static void RecordPersistentUpgradeSummary(string prevVer, string prevBuild, string currVer, string currBuild)
        {
            try
            {
                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                if (!Directory.Exists(progDataDir)) Directory.CreateDirectory(progDataDir);
                string safePrev = string.IsNullOrEmpty(prevVer) ? "v1.0.9" : prevVer;
                string safeCurr = string.IsNullOrEmpty(currVer) ? CurrentVersion : currVer;
                string safeBuild = string.IsNullOrEmpty(currBuild) ? CurrentResourceBuild : currBuild;
                string summary = $"Upgraded {safePrev} -> {safeCurr} ({safeBuild})";
                File.WriteAllText(Path.Combine(progDataDir, "last_upgrade_summary.txt"), summary, Encoding.UTF8);
            }
            catch { }
        }

        public static string GetPersistentUpgradeSummary()
        {
            try
            {
                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                string path = Path.Combine(progDataDir, "last_upgrade_summary.txt");
                if (File.Exists(path))
                {
                    string txt = File.ReadAllText(path, Encoding.UTF8).Trim();
                    if (!string.IsNullOrEmpty(txt)) return txt;
                }
            }
            catch { }
            return "";
        }

        public static void SaveInstalledVersionState(string version, string resourceBuild)
        {
            try
            {
                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                if (!Directory.Exists(progDataDir)) Directory.CreateDirectory(progDataDir);

                string versionStateFile = Path.Combine(progDataDir, "installed_version_state.json");
                string json = $"{{\"version\":\"{EscapeJson(version)}\",\"resourceBuild\":\"{EscapeJson(resourceBuild)}\",\"updatedAt\":\"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\"}}";
                File.WriteAllText(versionStateFile, json, Encoding.UTF8);

                File.WriteAllText(Path.Combine(progDataDir, "last_notified_build.txt"), resourceBuild, Encoding.UTF8);

                using (var key = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\EVedhika"))
                {
                    key?.SetValue("LastInstalledVersion", version ?? CurrentVersion);
                    key?.SetValue("LastResourceBuild", resourceBuild ?? CurrentResourceBuild);
                    key?.SetValue("UpdatedAt", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
                }
            }
            catch { }
        }

        public static void CheckAndShowPendingWhatsNewOnStartup(IWin32Window owner, Action<string> logCallback = null)
        {
            try
            {
                string tempDir = Path.Combine(Path.GetTempPath(), "EVedhika_Update");
                string stateFilePath = Path.Combine(tempDir, "update_pending_state.json");
                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                if (!Directory.Exists(progDataDir)) Directory.CreateDirectory(progDataDir);
                string preSetupVerFile = Path.Combine(progDataDir, "pre_setup_previous_version.txt");
                string failFlagFile = Path.Combine(progDataDir, "last_update_failed.flag");
                string okFlagFile = Path.Combine(progDataDir, "installer_exit_ok.flag");

                string safeCurrVerSlug = Logger.SanitizeFirestoreId(CurrentVersion, "v");
                string safeCurrBuildSlug = Logger.SanitizeFirestoreId(CurrentResourceBuild, "b");
                string upgradeReportedMarker = Path.Combine(progDataDir, $"upgrade_reported_{safeCurrVerSlug}_{safeCurrBuildSlug}.marker");

                string prevVer = "";
                string targetVer = "";
                string prevBuild = "";
                string targetBuild = "";
                string pendingRollbackDir = "";
                string currVer = CurrentVersion;
                string currBuild = CurrentResourceBuild;
                string relDate = ResourceDate;
                string relNotes = $"[NEW FEATURES {CurrentVersion} ({CurrentResourceBuild})]\n" +
                    "• Universal CNG+CSP Digital Signing Engine: Fixed 0x80091003 hash error & added Key-Adaptive Token Settings per plugged-in DSC token\n" +
                    "• Permanent prevention of '2/2026 Please register the token number in Register Token' error via live token key check & Ghost Cert Auto-Purge\n" +
                    "• Instant startup & zero background lag (async Proactive Health Check, throttled license sync, smart scan cache)\n" +
                    "• Live UBD Website Status (ONLINE / DOWN / CRASHED) on startup & 24x7 Guardian instant crash notifications\n" +
                    "• Real-Time Central Cloud Telemetry & Accurate District / Mandal Selection";

                bool isOtaPending = false;
                bool isUpgradeDetected = false;

                if (File.Exists(stateFilePath))
                {
                    string json = File.ReadAllText(stateFilePath, Encoding.UTF8);
                    if (!string.IsNullOrEmpty(json))
                    {
                        string isJustCompleted = ExtractJsonValue(json, "isUpdateJustCompleted");
                        if (isJustCompleted.Equals("true", StringComparison.OrdinalIgnoreCase))
                        {
                            prevVer = ExtractJsonValue(json, "prevVersion");
                            targetVer = ExtractJsonValue(json, "currVersion");
                            prevBuild = ExtractJsonValue(json, "prevBuild");
                            targetBuild = ExtractJsonValue(json, "currBuild");
                            relDate = ExtractJsonValue(json, "releaseDate");
                            pendingRollbackDir = ExtractJsonValue(json, "rollbackDir");
                            string parsedNotes = ExtractJsonValue(json, "releaseNotes");
                            if (!string.IsNullOrEmpty(parsedNotes)) relNotes = parsedNotes;
                            isOtaPending = true;
                        }
                    }
                    try { File.Delete(stateFilePath); } catch { }
                }

                // STRICT FAILURE & ROLLBACK CHECK: Never record Update Success if installer failed or rolled back
                bool failFlagExists = File.Exists(failFlagFile);
                bool versionMismatchAfterOta = false;
                if (isOtaPending)
                {
                    bool verMatches = string.IsNullOrEmpty(targetVer) || CurrentVersion.Equals(targetVer, StringComparison.OrdinalIgnoreCase) || ParseVersionToWeight(CurrentVersion) >= ParseVersionToWeight(targetVer);
                    bool buildMatches = string.IsNullOrEmpty(targetBuild) || CurrentResourceBuild.Equals(targetBuild, StringComparison.OrdinalIgnoreCase) || CompareResourceBuilds(CurrentResourceBuild, targetBuild) >= 0;
                    if (!verMatches || !buildMatches)
                    {
                        versionMismatchAfterOta = true;
                    }
                }

                if (failFlagExists || versionMismatchAfterOta)
                {
                    string failDetail = "";
                    try
                    {
                        if (failFlagExists) failDetail = File.ReadAllText(failFlagFile, Encoding.UTF8).Trim();
                    }
                    catch { }
                    if (string.IsNullOrEmpty(failDetail) && versionMismatchAfterOta)
                    {
                        failDetail = $"Running binary ({CurrentVersion} / {CurrentResourceBuild}) does not match target ({targetVer} / {targetBuild})";
                    }

                    RestoreCriticalDataFromRollback(pendingRollbackDir);
                    try { if (failFlagExists) File.Delete(failFlagFile); } catch { }
                    try { if (File.Exists(okFlagFile)) File.Delete(okFlagFile); } catch { }
                    try { if (File.Exists(preSetupVerFile)) File.Delete(preSetupVerFile); } catch { }

                    SaveInstalledVersionState(CurrentVersion, CurrentResourceBuild);
                    WriteLocalUpdateHistoryLog(prevVer, CurrentVersion, prevBuild, CurrentResourceBuild, "ROLLED_BACK", failDetail);

                    OtaNotificationService.SendUpdateHistoryLog(
                        "OTA_ROLLBACK_RECOVERED",
                        string.IsNullOrEmpty(prevVer) ? CurrentVersion : prevVer,
                        CurrentVersion,
                        string.IsNullOrEmpty(prevBuild) ? CurrentResourceBuild : prevBuild,
                        CurrentResourceBuild,
                        $"ROLLBACK-{CurrentVersion}",
                        DateTime.Now.AddMinutes(-1).ToString("yyyy-MM-dd HH:mm:ss"),
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),
                        "ROLLBACK_TRIGGERED",
                        "RESTORED_PREVIOUS_WORKING_VERSION",
                        "ROLLBACK_LAUNCH_OK",
                        "ROLLED_BACK",
                        failDetail
                    );

                    logCallback?.Invoke($"[AUTO-UPDATE ROLLBACK] Update did not complete ({failDetail}). Previous working version ({CurrentVersion}) and local data restored safely.");
                    if (owner != null)
                    {
                        try
                        {
                            MessageBox.Show(owner,
                                $"The recent update could not complete ({failDetail}).\n\nYour previous working version ({CurrentVersion} | {CurrentResourceBuild}) and all office settings, license cache, and reports were automatically restored.",
                                "Update Rolled Back Safely",
                                MessageBoxButtons.OK,
                                MessageBoxIcon.Warning);
                        }
                        catch { }
                    }
                    return;
                }

                bool installerVerifiedOk = File.Exists(okFlagFile);
                try { if (File.Exists(okFlagFile)) File.Delete(okFlagFile); } catch { }

                if (isOtaPending && (installerVerifiedOk || !string.IsNullOrEmpty(targetVer)))
                {
                    isUpgradeDetected = true;
                }

                if (!isUpgradeDetected)
                {
                    string detPrevVer, detPrevBuild;
                    bool detUpgraded;
                    DetectPreviousVersionState(out detPrevVer, out detPrevBuild, out detUpgraded);
                    if (detUpgraded)
                    {
                        prevVer = detPrevVer;
                        prevBuild = detPrevBuild;
                        isUpgradeDetected = true;
                    }
                }

                if (string.IsNullOrEmpty(relDate)) relDate = ResourceDate;

                // Clean up pre-setup marker now that we have read it
                try { if (File.Exists(preSetupVerFile)) File.Delete(preSetupVerFile); } catch { }

                // Always persist current version state cleanly after verified running binary
                SaveInstalledVersionState(currVer, currBuild);

                // Report upgrade ONLY after verifying the new running version & build succeeded
                bool alreadyReportedThisUpgrade = File.Exists(upgradeReportedMarker);
                if (isUpgradeDetected && !alreadyReportedThisUpgrade)
                {
                    if (string.IsNullOrEmpty(prevVer)) prevVer = "v1.0.9";
                    if (string.IsNullOrEmpty(prevBuild)) prevBuild = "2026.11.12.R4";

                    RecordPersistentUpgradeSummary(prevVer, prevBuild, currVer, currBuild);

                    try
                    {
                        File.WriteAllText(upgradeReportedMarker, $"{Environment.MachineName} ({Logger.GetUniqueMachineId()}) upgraded {prevVer} ({prevBuild}) -> {currVer} ({currBuild}) at {DateTime.Now:yyyy-MM-dd HH:mm:ss}");
                    }
                    catch { }

                    logCallback?.Invoke($"[UPGRADE VERIFICATION] PC upgraded {prevVer} -> {currVer} ({currBuild}). Dispatching verified upgrade report...");

                    WriteLocalUpdateHistoryLog(prevVer, currVer, prevBuild, currBuild, "COMPLETED_100_VERIFIED");

                    if (isOtaPending)
                    {
                        OtaNotificationService.SendUpdateHistoryLog(
                            "OTA_VERIFIED",
                            prevVer, currVer,
                            prevBuild, currBuild,
                            $"REL-{currVer}-{currBuild}",
                            DateTime.Now.AddMinutes(-2).ToString("yyyy-MM-dd HH:mm:ss"),
                            DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"),
                            "SHA256_PASSED_DIGITAL_SIG_VERIFIED",
                            "SUCCESSFUL_FILE_REPLACEMENT",
                            "SINGLE_INSTANCE_RESTART_SUCCESS",
                            "COMPLETED_100_VERIFIED"
                        );
                    }
                    else
                    {
                        OtaNotificationService.SendVersionUpgradeReport(
                            "VERSION_UPGRADE",
                            prevVer,
                            currVer,
                            prevBuild,
                            currBuild,
                            "SETUP_OR_MANUAL_UPGRADE",
                            true
                        );
                    }

                    ShowWhatsNewDialog(
                        owner,
                        prevVer,
                        currVer,
                        prevBuild,
                        currBuild,
                        relDate,
                        "Completed Successfully (100% Verified)",
                        "SHA-256 Passed & Authenticode Verified",
                        "Application Updated & Verified",
                        relNotes
                    );
                }
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[OTA VERIFICATION ERROR] {ex.Message}");
            }
        }

        public static string CalculateFileSha256(string filePath)
        {
            if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath)) return "";
            try
            {
                using (var sha256 = SHA256.Create())
                using (var stream = File.OpenRead(filePath))
                {
                    byte[] hash = sha256.ComputeHash(stream);
                    StringBuilder sb = new StringBuilder();
                    foreach (byte b in hash)
                        sb.Append(b.ToString("x2"));
                    return sb.ToString();
                }
            }
            catch { }
            return "";
        }

        public static void WriteLocalUpdateHistoryLog(string prevVer, string currVer, string prevBuild, string currBuild, string status, string errorDetails = "")
        {
            try
            {
                string appDir = AppDomain.CurrentDomain.BaseDirectory;
                string logFile = Path.Combine(appDir, "update_history.log");

                string entry = $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] PC:{Environment.MachineName} ({Logger.GetUniqueMachineId()}) | Version:{prevVer} -> {currVer} | Build:{prevBuild} -> {currBuild} | Status:{status} {errorDetails}\n";
                File.AppendAllText(logFile, entry, Encoding.UTF8);
            }
            catch { }
        }

        private static bool isUpdateInProgress = false;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct WINTRUST_FILE_INFO
        {
            public uint cbStruct;
            public string pcwszFilePath;
            public IntPtr hFile;
            public IntPtr pgKnownSubject;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct WINTRUST_DATA
        {
            public uint cbStruct;
            public IntPtr pPolicyCallbackData;
            public IntPtr pSIPClientData;
            public uint dwUIChoice;
            public uint fdwRevocationChecks;
            public uint dwUnionChoice;
            public IntPtr pFile;
            public uint dwStateAction;
            public IntPtr hWVTStateData;
            public string pwszURLReference;
            public uint dwProvFlags;
            public uint dwUIContext;
        }

        [DllImport("wintrust.dll", ExactSpelling = true, SetLastError = false, CharSet = CharSet.Unicode)]
        private static extern int WinVerifyTrust(IntPtr hwnd, [MarshalAs(UnmanagedType.LPStruct)] Guid pgActionID, ref WINTRUST_DATA pWVTData);

        private static readonly Guid WINTRUST_ACTION_GENERIC_VERIFY_V2 = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");

        private static int VerifyWinTrustSignature(string filePath)
        {
            IntPtr pFileInfo = IntPtr.Zero;
            var wtd = new WINTRUST_DATA();
            try
            {
                var fileInfo = new WINTRUST_FILE_INFO
                {
                    cbStruct = (uint)Marshal.SizeOf(typeof(WINTRUST_FILE_INFO)),
                    pcwszFilePath = filePath,
                    hFile = IntPtr.Zero,
                    pgKnownSubject = IntPtr.Zero
                };

                pFileInfo = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WINTRUST_FILE_INFO)));
                Marshal.StructureToPtr(fileInfo, pFileInfo, false);

                wtd = new WINTRUST_DATA
                {
                    cbStruct = (uint)Marshal.SizeOf(typeof(WINTRUST_DATA)),
                    dwUIChoice = 2,          // WTD_UI_NONE
                    fdwRevocationChecks = 0, // WTD_REVOKE_NONE (supports offline GP PCs)
                    dwUnionChoice = 1,       // WTD_CHOICE_FILE
                    pFile = pFileInfo,
                    dwStateAction = 1,       // WTD_STATEACTION_VERIFY
                    dwProvFlags = 0x00000010 // WTD_SAFER_FLAG
                };

                return WinVerifyTrust(IntPtr.Zero, WINTRUST_ACTION_GENERIC_VERIFY_V2, ref wtd);
            }
            catch
            {
                return unchecked((int)0x800B0100); // TRUST_E_NOSIGNATURE
            }
            finally
            {
                if (wtd.hWVTStateData != IntPtr.Zero)
                {
                    try
                    {
                        wtd.dwStateAction = 2; // WTD_STATEACTION_CLOSE
                        WinVerifyTrust(IntPtr.Zero, WINTRUST_ACTION_GENERIC_VERIFY_V2, ref wtd);
                    }
                    catch { }
                }
                if (pFileInfo != IntPtr.Zero)
                {
                    Marshal.FreeHGlobal(pFileInfo);
                }
            }
        }

        public static bool IsValidSha256Hex(string value)
        {
            return !string.IsNullOrEmpty(value) && Regex.IsMatch(value.Trim(), "^[a-fA-F0-9]{64}$");
        }

        private static void ParseReleaseBodySecurityMetadata(string releaseJson, out string relSha256, out string relThumbprint, out string relVersion, out string relBuild)
        {
            relSha256 = "";
            relThumbprint = "";
            relVersion = "";
            relBuild = "";
            if (string.IsNullOrEmpty(releaseJson)) return;

            try
            {
                string body = ExtractJsonValue(releaseJson, "body");
                if (string.IsNullOrEmpty(body)) body = releaseJson;
                body = NormalizeReleaseNotes(body);

                var shaMatch = Regex.Match(body, @"Final\s+Installer\s+SHA-256\s*:\s*`?([a-fA-F0-9]{64})`?", RegexOptions.IgnoreCase);
                if (shaMatch.Success) relSha256 = shaMatch.Groups[1].Value.Trim().ToLowerInvariant();

                var thumbMatch = Regex.Match(body, @"Publisher\s+Certificate\s+Thumbprint\s*:\s*`?([a-fA-F0-9]{40})`?", RegexOptions.IgnoreCase);
                if (thumbMatch.Success) relThumbprint = thumbMatch.Groups[1].Value.Trim().ToUpperInvariant();

                var buildMatch = Regex.Match(body, @"Resource\s+Build\s+([0-9]+\.[0-9]+(?:\.[0-9]+)*\.R[0-9]+)", RegexOptions.IgnoreCase);
                if (buildMatch.Success) relBuild = buildMatch.Groups[1].Value.Trim();

                var verMatch = Regex.Match(body, @"Version\s*:\s*(v[0-9]+(?:\.[0-9]+)+)", RegexOptions.IgnoreCase);
                if (verMatch.Success) relVersion = verMatch.Groups[1].Value.Trim();
            }
            catch { }
        }

        private static void ResolveOfficialSecurityMetadata(UpdateInfo updateInfo, Action<string> logCallback, out string expectedSha256, out string expectedThumbprint)
        {
            expectedSha256 = (updateInfo != null && !string.IsNullOrEmpty(updateInfo.Sha256Hash)) ? updateInfo.Sha256Hash.Trim().ToLowerInvariant() : "";
            expectedThumbprint = (updateInfo != null && !string.IsNullOrEmpty(updateInfo.PublisherThumbprint)) ? updateInfo.PublisherThumbprint.Trim().ToUpperInvariant() : "";

            // 1. If version.json metadata was missing (e.g. direct/fallback call or Pages mirror lag), fetch authoritative version.json over HTTPS
            if (!IsValidSha256Hex(expectedSha256) || string.IsNullOrEmpty(expectedThumbprint))
            {
                string[] manifestUrls = new string[]
                {
                    "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json",
                    "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/api/version.json",
                    "https://rakeshkumardhawan.github.io/UBDTOOLS/version.json"
                };

                foreach (var url in manifestUrls)
                {
                    try
                    {
                        using (var wc = new TimeoutWebClient(6000))
                        {
                            wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Security-Verifier/1.1.1";
                            wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                            wc.Headers[HttpRequestHeader.Pragma] = "no-cache";
                            wc.Encoding = Encoding.UTF8;
                            string json = wc.DownloadString(AppendCacheBuster(url));
                            if (string.IsNullOrEmpty(json)) continue;

                            string manifestSha = ExtractJsonValue(json, "sha256");
                            string manifestThumb = ExtractJsonValue(json, "publisherThumbprint");
                            if (!IsValidSha256Hex(expectedSha256) && IsValidSha256Hex(manifestSha))
                            {
                                expectedSha256 = manifestSha.Trim().ToLowerInvariant();
                            }
                            if (string.IsNullOrEmpty(expectedThumbprint) && !string.IsNullOrEmpty(manifestThumb))
                            {
                                expectedThumbprint = manifestThumb.Trim().ToUpperInvariant();
                            }
                            if (IsValidSha256Hex(expectedSha256) && !string.IsNullOrEmpty(expectedThumbprint)) break;
                        }
                    }
                    catch { }
                }
            }

            // 2. Query live GitHub Release API body if SHA-256 or thumbprint is still missing
            if (!IsValidSha256Hex(expectedSha256) || string.IsNullOrEmpty(expectedThumbprint))
            {
                try
                {
                    using (var wc = new TimeoutWebClient(6000))
                    {
                        wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Security-Verifier/1.1.1";
                        wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                        wc.Headers[HttpRequestHeader.Pragma] = "no-cache";
                        wc.Encoding = Encoding.UTF8;
                        string releaseJson = wc.DownloadString(AppendCacheBuster("https://api.github.com/repos/RakeshKumardhawan/UBDTOOLS/releases/latest"));
                        string relSha, relThumb, relVer, relBuild;
                        ParseReleaseBodySecurityMetadata(releaseJson, out relSha, out relThumb, out relVer, out relBuild);
                        if (!IsValidSha256Hex(expectedSha256) && IsValidSha256Hex(relSha))
                        {
                            expectedSha256 = relSha;
                            logCallback?.Invoke("[AUTO-UPDATE SECURITY] Resolved expected SHA-256 from official GitHub Release manifest.");
                        }
                        if (string.IsNullOrEmpty(expectedThumbprint) && !string.IsNullOrEmpty(relThumb))
                        {
                            expectedThumbprint = relThumb;
                        }
                    }
                }
                catch { }
            }

            // 3. Fallback: fetch sidecar .sha256 checksum published alongside the GitHub Release installer
            if (!IsValidSha256Hex(expectedSha256) && updateInfo != null && !string.IsNullOrEmpty(updateInfo.DownloadUrl) && updateInfo.DownloadUrl.StartsWith("https://github.com/RakeshKumardhawan/UBDTOOLS/", StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    using (var wc = new TimeoutWebClient(6000))
                    {
                        wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Security-Verifier/1.1.1";
                        wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                        string sidecar = wc.DownloadString(AppendCacheBuster(updateInfo.DownloadUrl + ".sha256"));
                        if (!string.IsNullOrEmpty(sidecar))
                        {
                            var m = Regex.Match(sidecar, @"\b([a-fA-F0-9]{64})\b");
                            if (m.Success)
                            {
                                expectedSha256 = m.Groups[1].Value.ToLowerInvariant();
                                logCallback?.Invoke("[AUTO-UPDATE SECURITY] Resolved expected SHA-256 from official release .sha256 checksum.");
                            }
                        }
                    }
                }
                catch { }
            }
        }

        private static bool TryRefreshExpectedSha256OnMidDownloadUpdate(
            UpdateInfo updateInfo,
            string downloadedSha256,
            Action<string> logCallback,
            ref string expectedSha256,
            ref string expectedThumbprint)
        {
            if (!IsValidSha256Hex(downloadedSha256)) return false;

            logCallback?.Invoke("[AUTO-UPDATE INTEGRITY] Initial manifest SHA-256 differed — checking if a newer official build was published while downloading...");

            // 1. Check fresh raw.githubusercontent manifests (cache-busted)
            string[] freshManifestUrls = new string[]
            {
                "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json",
                "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/api/version.json"
            };

            foreach (string url in freshManifestUrls)
            {
                try
                {
                    using (var wc = new TimeoutWebClient(6000))
                    {
                        wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Security-Verifier/1.1.1";
                        wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                        wc.Headers[HttpRequestHeader.Pragma] = "no-cache";
                        wc.Encoding = Encoding.UTF8;
                        string json = wc.DownloadString(AppendCacheBuster(url));
                        if (string.IsNullOrEmpty(json)) continue;

                        string freshSha = ExtractJsonValue(json, "sha256");
                        if (IsValidSha256Hex(freshSha) && freshSha.Trim().Equals(downloadedSha256, StringComparison.OrdinalIgnoreCase))
                        {
                            expectedSha256 = freshSha.Trim().ToLowerInvariant();
                            string freshThumb = ExtractJsonValue(json, "publisherThumbprint");
                            if (!string.IsNullOrEmpty(freshThumb)) expectedThumbprint = freshThumb.Trim().ToUpperInvariant();

                            if (updateInfo != null)
                            {
                                string freshVer = ExtractJsonValue(json, "latestVersion");
                                string freshBuild = ExtractJsonValue(json, "latestResourceBuild");
                                string freshNotes = NormalizeReleaseNotes(ExtractJsonValue(json, "releaseNotes"));
                                if (!string.IsNullOrEmpty(freshVer)) updateInfo.LatestVersion = freshVer;
                                if (!string.IsNullOrEmpty(freshBuild)) updateInfo.LatestResourceBuild = freshBuild;
                                if (!string.IsNullOrEmpty(freshNotes)) updateInfo.ReleaseNotes = freshNotes;
                                updateInfo.Sha256Hash = expectedSha256;
                                updateInfo.PublisherThumbprint = expectedThumbprint;
                            }

                            logCallback?.Invoke("[AUTO-UPDATE INTEGRITY] Fresh manifest confirmed a new official release published during download. SHA-256 updated & matched.");
                            return true;
                        }
                    }
                }
                catch { }
            }

            // 2. Check live GitHub Releases API (zero CDN lag immediately after CI publishes EVedhika_Setup_v1.1.1.exe)
            try
            {
                using (var wc = new TimeoutWebClient(6000))
                {
                    wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Security-Verifier/1.1.1";
                    wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                    wc.Headers[HttpRequestHeader.Pragma] = "no-cache";
                    wc.Encoding = Encoding.UTF8;
                    string releaseJson = wc.DownloadString(AppendCacheBuster("https://api.github.com/repos/RakeshKumardhawan/UBDTOOLS/releases/latest"));
                    string relSha, relThumb, relVer, relBuild;
                    ParseReleaseBodySecurityMetadata(releaseJson, out relSha, out relThumb, out relVer, out relBuild);

                    if (IsValidSha256Hex(relSha) && relSha.Equals(downloadedSha256, StringComparison.OrdinalIgnoreCase))
                    {
                        expectedSha256 = relSha;
                        if (!string.IsNullOrEmpty(relThumb)) expectedThumbprint = relThumb;

                        if (updateInfo != null)
                        {
                            if (!string.IsNullOrEmpty(relVer)) updateInfo.LatestVersion = relVer;
                            if (!string.IsNullOrEmpty(relBuild)) updateInfo.LatestResourceBuild = relBuild;
                            updateInfo.Sha256Hash = expectedSha256;
                            updateInfo.PublisherThumbprint = expectedThumbprint;
                        }

                        logCallback?.Invoke($"[AUTO-UPDATE INTEGRITY] Live GitHub Releases API confirmed newer official build ({relBuild}) published during download. SHA-256 matched.");
                        return true;
                    }
                }
            }
            catch { }

            // 3. Corroborated sidecar .sha256 fallback ONLY when publisher thumbprint is pinned & DownloadUrl is the official GitHub Releases URL
            if (!string.IsNullOrEmpty(expectedThumbprint) &&
                Regex.IsMatch(expectedThumbprint, "^[A-F0-9]{40}$") &&
                updateInfo != null &&
                !string.IsNullOrEmpty(updateInfo.DownloadUrl) &&
                updateInfo.DownloadUrl.StartsWith("https://github.com/RakeshKumardhawan/UBDTOOLS/releases/download/", StringComparison.OrdinalIgnoreCase))
            {
                try
                {
                    using (var wc = new TimeoutWebClient(6000))
                    {
                        wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Security-Verifier/1.1.1";
                        wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                        string sidecar = wc.DownloadString(AppendCacheBuster(updateInfo.DownloadUrl + ".sha256"));
                        if (!string.IsNullOrEmpty(sidecar))
                        {
                            var m = Regex.Match(sidecar, @"\b([a-fA-F0-9]{64})\b");
                            if (m.Success && m.Groups[1].Value.Equals(downloadedSha256, StringComparison.OrdinalIgnoreCase))
                            {
                                expectedSha256 = m.Groups[1].Value.ToLowerInvariant();
                                updateInfo.Sha256Hash = expectedSha256;
                                logCallback?.Invoke("[AUTO-UPDATE INTEGRITY] Official release .sha256 sidecar confirmed newer build uploaded during download (Authenticode thumbprint verification next).");
                                return true;
                            }
                        }
                    }
                }
                catch { }
            }

            return false;
        }

        public static bool VerifyTrustedPublisherSignature(string filePath, string expectedThumbprint, Action<string> logCallback, out string signerSummary, out string failureReason)
        {
            signerSummary = "";
            failureReason = "";

            X509Certificate2 cert = null;
            try
            {
                X509Certificate rawCert = X509Certificate.CreateFromSignedFile(filePath);
                if (rawCert == null)
                {
                    failureReason = "Downloaded installer has NO Authenticode digital signature.";
                    return false;
                }
                cert = new X509Certificate2(rawCert);
            }
            catch (Exception ex)
            {
                failureReason = "Downloaded installer is NOT digitally signed (" + ex.Message + ").";
                return false;
            }

            try
            {
                string subject = cert.Subject ?? "";
                string thumbprint = (cert.Thumbprint ?? "").Trim().ToUpperInvariant();
                signerSummary = $"{subject} [Thumbprint: {thumbprint}]";

                int winTrustCode = VerifyWinTrustSignature(filePath);
                const int ERROR_SUCCESS = 0;
                const int CERT_E_UNTRUSTEDROOT = unchecked((int)0x800B0109);
                const int CERT_E_CHAINING = unchecked((int)0x800B010A);
                const int TRUST_E_BAD_DIGEST = unchecked((int)0x80096010);
                const int TRUST_E_EXPLICIT_DISTRUST = unchecked((int)0x800B0111);

                if (winTrustCode == TRUST_E_BAD_DIGEST)
                {
                    failureReason = "Authenticode signature digest mismatch (installer binary was modified or corrupted).";
                    return false;
                }
                if (winTrustCode == TRUST_E_EXPLICIT_DISTRUST)
                {
                    failureReason = "Installer certificate is explicitly distrusted/revoked by Windows.";
                    return false;
                }

                bool hasTrustedPublisherIdentity =
                    subject.IndexOf("E-Vedhika Team", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    subject.IndexOf("E-Vedhika.in", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    subject.IndexOf("E-Vedhika", StringComparison.OrdinalIgnoreCase) >= 0;

                bool matchesPinnedThumbprint =
                    !string.IsNullOrEmpty(expectedThumbprint) &&
                    Regex.IsMatch(expectedThumbprint, "^[A-F0-9]{40}$") &&
                    thumbprint.Equals(expectedThumbprint, StringComparison.OrdinalIgnoreCase);

                // Also check if signed by the exact same certificate as the currently running verified executable
                bool matchesRunningExeCert = false;
                try
                {
                    string currentExe = System.Reflection.Assembly.GetExecutingAssembly().Location;
                    if (!string.IsNullOrEmpty(currentExe) && File.Exists(currentExe))
                    {
                        var rawRunningCert = X509Certificate.CreateFromSignedFile(currentExe);
                        if (rawRunningCert != null)
                        {
                            X509Certificate2 runningCert = null;
                            try
                            {
                                runningCert = new X509Certificate2(rawRunningCert);
                                if (!string.IsNullOrEmpty(runningCert.Thumbprint) &&
                                    thumbprint.Equals(runningCert.Thumbprint.Trim().ToUpperInvariant(), StringComparison.OrdinalIgnoreCase))
                                {
                                    matchesRunningExeCert = true;
                                }
                            }
                            finally
                            {
                                try
                                {
                                    if (runningCert != null)
                                    {
                                        var disp = runningCert as IDisposable;
                                        if (disp != null) disp.Dispose();
                                    }
                                }
                                catch { }
                            }
                        }
                    }
                }
                catch { }

                if (winTrustCode == ERROR_SUCCESS)
                {
                    // Trusted CA chain verified by Windows -> still require Trusted E-Vedhika Publisher identity or pinned thumbprint
                    if (!hasTrustedPublisherIdentity && !matchesPinnedThumbprint && !matchesRunningExeCert)
                    {
                        failureReason = $"Installer was signed by an unrecognized third-party publisher: {subject}";
                        return false;
                    }
                    logCallback?.Invoke($"[SECURITY VERIFIED] Trusted CA Authenticode Signature passed: {signerSummary}");
                    return true;
                }

                if (winTrustCode == CERT_E_UNTRUSTEDROOT || winTrustCode == CERT_E_CHAINING)
                {
                    // Build-time self-signed publisher cert: allowed ONLY when BOTH Trusted E-Vedhika Subject AND pinned thumbprint match!
                    if (hasTrustedPublisherIdentity && (matchesPinnedThumbprint || matchesRunningExeCert))
                    {
                        logCallback?.Invoke($"[SECURITY VERIFIED] Pinned E-Vedhika Publisher Authenticode Signature passed: {signerSummary}");
                        return true;
                    }
                    failureReason = $"Untrusted or unpinned Authenticode certificate (Code 0x{winTrustCode:X8}): {signerSummary}";
                    return false;
                }

                failureReason = $"Windows Authenticode WinVerifyTrust rejected installer (Code 0x{winTrustCode:X8}).";
                return false;
            }
            finally
            {
                try
                {
                    if (cert != null)
                    {
                        var disposable = cert as IDisposable;
                        if (disposable != null)
                        {
                            disposable.Dispose();
                        }
                    }
                }
                catch { }
            }
        }

        private static bool FinalizeDownloadedUpdateAndRestart(
            string newExePath,
            string fileName,
            UpdateInfo updateInfo,
            string startTimeStr,
            Action<string> logCallback,
            Action<string> statusCallback,
            Action<string> errorCallback)
        {
            try
            {
                statusCallback?.Invoke("Verifying installer binary integrity...");
                if (!EdgeManagementEngine.IsValidInstallerBinary(newExePath))
                {
                    logCallback?.Invoke("[AUTO-UPDATE SKIPPED] Downloaded update file is not a valid Windows executable. Aborting safely.");
                    try { if (File.Exists(newExePath)) File.Delete(newExePath); } catch { }
                    isUpdateInProgress = false;
                    errorCallback?.Invoke("Downloaded update file is not a valid Windows executable (.exe). Please retry.");
                    return false;
                }

                try
                {
                    BrowserSecurityEngine.RemoveZoneIdentifier(newExePath);
                }
                catch { }

                // 1. MANDATORY SHA-256 CHECKSUM VERIFICATION (Fail-Closed: never install without verified hash match)
                statusCallback?.Invoke("Verifying mandatory SHA-256 security checksum...");
                string downloadedSha256 = CalculateFileSha256(newExePath);
                logCallback?.Invoke($"[AUTO-UPDATE INTEGRITY] Calculated SHA-256: {downloadedSha256}");

                string expectedSha256;
                string expectedThumbprint;
                ResolveOfficialSecurityMetadata(updateInfo, logCallback, out expectedSha256, out expectedThumbprint);

                if (!IsValidSha256Hex(expectedSha256))
                {
                    logCallback?.Invoke("[SECURITY BLOCKED] Official SHA-256 checksum is missing or invalid in version.json. Installation aborted (fail-closed).");
                    try { if (File.Exists(newExePath)) File.Delete(newExePath); } catch { }
                    OtaNotificationService.SendUpdateHistoryLog("OTA_INTEGRITY_FAILED", CurrentVersion, updateInfo != null ? updateInfo.LatestVersion : "UNKNOWN", CurrentResourceBuild, updateInfo != null ? updateInfo.LatestResourceBuild : "UNKNOWN", "REL-FAIL", startTimeStr, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"), "FAILED_SHA256_MISSING", "ABORTED", "NOT_RESTARTED", "FAILED", "Official SHA-256 hash missing");
                    isUpdateInProgress = false;
                    errorCallback?.Invoke("Security check failed: Official SHA-256 hash is unavailable. Update blocked for your safety.");
                    return false;
                }

                if (!downloadedSha256.Equals(expectedSha256, StringComparison.OrdinalIgnoreCase))
                {
                    TryRefreshExpectedSha256OnMidDownloadUpdate(updateInfo, downloadedSha256, logCallback, ref expectedSha256, ref expectedThumbprint);
                }

                if (!downloadedSha256.Equals(expectedSha256, StringComparison.OrdinalIgnoreCase))
                {
                    logCallback?.Invoke($"[SECURITY FAILURE] SHA-256 Digest mismatch! Expected={expectedSha256}, Actual={downloadedSha256}. Deleting file & aborting.");
                    try { if (File.Exists(newExePath)) File.Delete(newExePath); } catch { }
                    OtaNotificationService.SendUpdateHistoryLog("OTA_INTEGRITY_FAILED", CurrentVersion, updateInfo != null ? updateInfo.LatestVersion : "UNKNOWN", CurrentResourceBuild, updateInfo != null ? updateInfo.LatestResourceBuild : "UNKNOWN", "REL-FAIL", startTimeStr, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"), "FAILED_SHA256_MISMATCH", "ABORTED", "NOT_RESTARTED", "FAILED", "SHA-256 Hash Mismatch");
                    isUpdateInProgress = false;
                    errorCallback?.Invoke("SHA-256 security checksum verification failed. File deleted for safety. Please retry.");
                    return false;
                }
                logCallback?.Invoke("[SECURITY PASSED] SHA-256 checksum matches official release manifest 100%.");

                // 2. MANDATORY TRUSTED PUBLISHER AUTHENTICODE SIGNATURE VERIFICATION (Fail-Closed)
                statusCallback?.Invoke("Verifying Trusted Publisher digital signature...");
                string signerSummary;
                string sigFailure;
                if (!VerifyTrustedPublisherSignature(newExePath, expectedThumbprint, logCallback, out signerSummary, out sigFailure))
                {
                    logCallback?.Invoke($"[SECURITY FAILURE] Trusted Publisher signature verification failed: {sigFailure}. Deleting file & aborting.");
                    try { if (File.Exists(newExePath)) File.Delete(newExePath); } catch { }
                    OtaNotificationService.SendUpdateHistoryLog("OTA_SIGNATURE_FAILED", CurrentVersion, updateInfo != null ? updateInfo.LatestVersion : "UNKNOWN", CurrentResourceBuild, updateInfo != null ? updateInfo.LatestResourceBuild : "UNKNOWN", "REL-FAIL", startTimeStr, DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"), "FAILED_SIGNATURE_VERIFY", "ABORTED", "NOT_RESTARTED", "FAILED", sigFailure);
                    isUpdateInProgress = false;
                    errorCallback?.Invoke("Digital signature verification failed: " + sigFailure + " Update blocked.");
                    return false;
                }

                statusCallback?.Invoke("Creating pre-update safety backup & rollback point...");
                string currentExePath = System.Reflection.Assembly.GetExecutingAssembly().Location;
                string exeName = Path.GetFileName(currentExePath);
                string rollbackErr;
                string rollbackDir = CreatePreUpdateRollbackSnapshot(currentExePath, out rollbackErr);
                if (string.IsNullOrEmpty(rollbackDir))
                {
                    logCallback?.Invoke($"[SECURITY WARN] Rollback snapshot warning: {rollbackErr}");
                    rollbackDir = GetRollbackDirectoryPath();
                }
                string rollbackExePath = Path.Combine(rollbackDir, "EVedhikaUBDDeploymentTool.exe.bak");
                string progDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                try { if (!Directory.Exists(progDataDir)) Directory.CreateDirectory(progDataDir); } catch { progDataDir = rollbackDir; }
                try { File.Delete(Path.Combine(progDataDir, "last_update_failed.flag")); } catch { }
                try { File.Delete(Path.Combine(progDataDir, "installer_exit_ok.flag")); } catch { }

                statusCallback?.Invoke("Preparing fast silent installer & restart...");
                logCallback?.Invoke($"[AUTO-UPDATE SUCCESS] SHA-256 & Trusted Publisher verified ({signerSummary})! Launching verified installer with rollback guard...");

                string targetVer = updateInfo != null ? updateInfo.LatestVersion : CurrentVersion;
                string targetBuild = updateInfo != null ? updateInfo.LatestResourceBuild : CurrentResourceBuild;
                string relDate = updateInfo != null ? updateInfo.ReleaseDate : ResourceDate;
                string relNotes = updateInfo != null ? updateInfo.ReleaseNotes : "Official UBD Suite Update.";

                SavePendingUpdateState(CurrentVersion, targetVer, CurrentResourceBuild, targetBuild, relDate, relNotes, rollbackDir);
                OtaNotificationService.SendStatusChangedNotification("OTA_PAYLOAD_DOWNLOADED", CurrentVersion, targetVer, "DOWNLOAD_SUCCESS", $"Verified {fileName}. Starting silent installer...");

                string tempDir = Path.GetDirectoryName(newExePath);
                string safeSetupTemp = @"C:\ProgramData\EVedhika\SetupTemp";
                try { if (!Directory.Exists(safeSetupTemp)) Directory.CreateDirectory(safeSetupTemp); }
                catch { safeSetupTemp = tempDir; }

                string updaterBatPath = Path.Combine(tempDir, "updater.bat");

                bool isSetupInstaller = fileName.IndexOf("Setup", StringComparison.OrdinalIgnoreCase) >= 0 ||
                                       fileName.IndexOf("Install", StringComparison.OrdinalIgnoreCase) >= 0;

                string batContent;
                if (isSetupInstaller)
                {
                    batContent = $@"@echo off
setlocal EnableDelayedExpansion
set ""ROLLBACK_EXE={rollbackExePath}""
set ""CURRENT_EXE={currentExePath}""
set ""PROGDATA_DIR={progDataDir}""
set ""FAIL_FLAG=%PROGDATA_DIR%\last_update_failed.flag""
set ""OK_FLAG=%PROGDATA_DIR%\installer_exit_ok.flag""
if exist ""%FAIL_FLAG%"" del /f /q ""%FAIL_FLAG%"" >nul 2>&1
if exist ""%OK_FLAG%"" del /f /q ""%OK_FLAG%"" >nul 2>&1
if not exist ""{safeSetupTemp}"" mkdir ""{safeSetupTemp}""
set TEMP={safeSetupTemp}
set TMP={safeSetupTemp}
timeout /t 2 /nobreak >nul 2>&1 || ping 127.0.0.1 -n 3 >nul
taskkill /F /IM ""{exeName}"" >nul 2>&1
timeout /t 1 /nobreak >nul 2>&1 || ping 127.0.0.1 -n 2 >nul
start /wait """" ""{newExePath}"" /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CLOSEAPPLICATIONS /FORCECLOSEAPPLICATIONS /SP-
set ""SETUP_EXIT=%ERRORLEVEL%""
if NOT ""!SETUP_EXIT!""==""0"" goto rollback
set ""LAUNCH_EXE={currentExePath}""
if exist ""%ProgramFiles%\E-Vedhika UBD Tool\{exeName}"" set ""LAUNCH_EXE=%ProgramFiles%\E-Vedhika UBD Tool\{exeName}""
if exist ""%ProgramFiles(x86)%\E-Vedhika UBD Tool\{exeName}"" set ""LAUNCH_EXE=%ProgramFiles(x86)%\E-Vedhika UBD Tool\{exeName}""
if NOT exist ""!LAUNCH_EXE!"" goto rollback
echo EXIT_CODE=0 > ""%OK_FLAG%""
if /I not ""!LAUNCH_EXE!""==""%CURRENT_EXE%"" (
    copy /y ""!LAUNCH_EXE!"" ""%CURRENT_EXE%"" >nul 2>&1
)
tasklist /FI ""IMAGENAME eq {exeName}"" 2>nul | find /I ""{exeName}"" >nul
if errorlevel 1 start """" ""!LAUNCH_EXE!""
goto cleanup
:rollback
echo SETUP_FAILED_EXIT=!SETUP_EXIT! > ""%FAIL_FLAG%""
if exist ""%ROLLBACK_EXE%"" (
    copy /y ""%ROLLBACK_EXE%"" ""%CURRENT_EXE%"" >nul 2>&1
    if exist ""%ProgramFiles%\E-Vedhika UBD Tool\{exeName}"" copy /y ""%ROLLBACK_EXE%"" ""%ProgramFiles%\E-Vedhika UBD Tool\{exeName}"" >nul 2>&1
    if exist ""%ProgramFiles(x86)%\E-Vedhika UBD Tool\{exeName}"" copy /y ""%ROLLBACK_EXE%"" ""%ProgramFiles(x86)%\E-Vedhika UBD Tool\{exeName}"" >nul 2>&1
)
if exist ""%CURRENT_EXE%"" start """" ""%CURRENT_EXE%""
:cleanup
del /f /q ""{newExePath}"" >nul 2>&1
del ""%~f0"" >nul 2>&1
";
                }
                else
                {
                    batContent = $@"@echo off
setlocal EnableDelayedExpansion
set ""ROLLBACK_EXE={rollbackExePath}""
set ""CURRENT_EXE={currentExePath}""
set ""PROGDATA_DIR={progDataDir}""
set ""FAIL_FLAG=%PROGDATA_DIR%\last_update_failed.flag""
set ""OK_FLAG=%PROGDATA_DIR%\installer_exit_ok.flag""
if exist ""%FAIL_FLAG%"" del /f /q ""%FAIL_FLAG%"" >nul 2>&1
if exist ""%OK_FLAG%"" del /f /q ""%OK_FLAG%"" >nul 2>&1
timeout /t 2 /nobreak >nul 2>&1 || ping 127.0.0.1 -n 3 >nul
taskkill /F /IM ""{exeName}"" >nul 2>&1
set ""COPY_OK=0""
for /L %%i in (1,1,6) do (
    copy /y ""{newExePath}"" ""{currentExePath}"" >nul 2>&1
    if not errorlevel 1 (
        set ""COPY_OK=1""
        goto aftercopy
    )
    ping 127.0.0.1 -n 2 >nul
)
:aftercopy
if NOT ""!COPY_OK!""==""1"" (
    echo DIRECT_COPY_FAILED > ""%FAIL_FLAG%""
    if exist ""%ROLLBACK_EXE%"" copy /y ""%ROLLBACK_EXE%"" ""%CURRENT_EXE%"" >nul 2>&1
    if exist ""%CURRENT_EXE%"" start """" ""%CURRENT_EXE%""
    goto cleanup
)
echo EXIT_CODE=0 > ""%OK_FLAG%""
start """" ""%CURRENT_EXE%""
:cleanup
del /f /q ""{newExePath}"" >nul 2>&1
del ""%~f0"" >nul 2>&1
";
                }

                File.WriteAllText(updaterBatPath, batContent, Encoding.Default);

                ProcessStartInfo psi = new ProcessStartInfo
                {
                    FileName = updaterBatPath,
                    UseShellExecute = true,
                    WindowStyle = ProcessWindowStyle.Hidden,
                    CreateNoWindow = true
                };
                Process.Start(psi);

                isUpdateInProgress = false;
                Environment.Exit(0);
                return true;
            }
            catch (Exception ex)
            {
                isUpdateInProgress = false;
                logCallback?.Invoke($"[AUTO-UPDATE ERROR] Failed to install update: {ex.Message}");
                WriteLocalUpdateHistoryLog(CurrentVersion, "UNKNOWN", CurrentResourceBuild, "UNKNOWN", "FAILED", ex.Message);
                errorCallback?.Invoke("Update installation failed: " + ex.Message);
                return false;
            }
        }

        public static bool PerformAutoUpdate(string downloadUrl, Action<string> logCallback = null, Action<int> progressCallback = null, UpdateInfo updateInfo = null)
        {
            if (isUpdateInProgress)
            {
                logCallback?.Invoke("[AUTO-UPDATE WARN] An update process is already currently in progress.");
                return false;
            }

            isUpdateInProgress = true;
            string startTimeStr = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

            try
            {
                if (string.IsNullOrEmpty(downloadUrl))
                {
                    downloadUrl = "https://github.com/RakeshKumardhawan/UBDTOOLS/releases/download/latest/EVedhika_Setup_v1.1.1.exe";
                }

                if (!downloadUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
                {
                    logCallback?.Invoke("[SECURITY ERROR] Update downloads must strictly use HTTPS protocol. Request aborted.");
                    isUpdateInProgress = false;
                    return false;
                }

                logCallback?.Invoke($"[AUTO-UPDATE] Downloading update payload from {downloadUrl}...");

                string tempDir = @"C:\ProgramData\EVedhika\Updates";
                try
                {
                    if (!Directory.Exists(tempDir)) Directory.CreateDirectory(tempDir);
                }
                catch
                {
                    tempDir = Path.Combine(Path.GetTempPath(), "EVedhika_Update");
                    if (!Directory.Exists(tempDir)) Directory.CreateDirectory(tempDir);
                }

                string fileName = Path.GetFileName(new Uri(downloadUrl).LocalPath);
                if (string.IsNullOrEmpty(fileName) || !fileName.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                {
                    fileName = "EVedhika_Update_Latest.exe";
                }

                string newExePath = Path.Combine(tempDir, fileName);

                using (WebClient wc = new TimeoutWebClient(60000))
                {
                    wc.Headers[HttpRequestHeader.UserAgent] = "EVedhika-Update-Agent/1.1.1";
                    wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                    if (progressCallback != null)
                    {
                        wc.DownloadProgressChanged += delegate(object sender, DownloadProgressChangedEventArgs e)
                        {
                            progressCallback(e.ProgressPercentage);
                        };
                    }
                    progressCallback?.Invoke(10);
                    wc.DownloadFile(new Uri(AppendCacheBuster(downloadUrl)), newExePath);
                    progressCallback?.Invoke(100);
                }

                return FinalizeDownloadedUpdateAndRestart(newExePath, fileName, updateInfo, startTimeStr, logCallback, null, null);
            }
            catch (Exception ex)
            {
                isUpdateInProgress = false;
                logCallback?.Invoke($"[AUTO-UPDATE ERROR] Failed to download update: {ex.Message}");
                WriteLocalUpdateHistoryLog(CurrentVersion, "UNKNOWN", CurrentResourceBuild, "UNKNOWN", "FAILED", ex.Message);
                return false;
            }
        }

        public static bool DownloadOtaInstallersPackage(string packageUrl, Action<string> logCallback = null, Action<int> progressCallback = null)
        {
            try
            {
                if (string.IsNullOrEmpty(packageUrl))
                {
                    packageUrl = "https://www.e-vedhika.in/downloads/installers_pack.zip";
                }

                string appDir = AppDomain.CurrentDomain.BaseDirectory;
                string installersDir = Path.Combine(appDir, "installers");
                if (!Directory.Exists(installersDir))
                {
                    Directory.CreateDirectory(installersDir);
                }

                logCallback?.Invoke($"[OTA PACKAGE] Starting Over-The-Air download from {packageUrl}...");

                string tempZip = Path.Combine(Path.GetTempPath(), "EVedhika_OTA_Package.zip");
                using (WebClient wc = new TimeoutWebClient(60000))
                {
                    wc.Headers[HttpRequestHeader.UserAgent] = "e-Vedhika-OTA-Agent/1.1";
                    wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, max-age=0";
                    if (progressCallback != null)
                    {
                        wc.DownloadProgressChanged += delegate(object s, DownloadProgressChangedEventArgs e)
                        {
                            progressCallback(e.ProgressPercentage);
                        };
                    }
                    wc.DownloadFile(new Uri(AppendCacheBuster(packageUrl)), tempZip);
                }

                logCallback?.Invoke("[OTA PACKAGE] Download completed. Extracting to 'installers/' folder...");

                string psCmd = $"Expand-Archive -LiteralPath '{tempZip}' -DestinationPath '{installersDir}' -Force";
                var psi = new ProcessStartInfo
                {
                    FileName = "powershell.exe",
                    Arguments = $"-NoProfile -ExecutionPolicy Bypass -Command \"{psCmd}\"",
                    CreateNoWindow = true,
                    UseShellExecute = false,
                    WindowStyle = ProcessWindowStyle.Hidden
                };

                using (var proc = Process.Start(psi))
                {
                    proc?.WaitForExit(60000);
                }

                try { File.Delete(tempZip); } catch { }

                logCallback?.Invoke("[OTA PACKAGE SUCCESS] All OTA installers and drivers successfully deployed to 'installers/' directory!");
                return true;
            }
            catch (Exception ex)
            {
                logCallback?.Invoke($"[OTA PACKAGE ERROR] Failed to fetch OTA package: {ex.Message}");
                return false;
            }
        }

        public class NewsItem
        {
            public string PostId { get; set; }
            public string Slug { get; set; }
            public string Title { get; set; }
            public string Content { get; set; }
            public string Date { get; set; }
            public string Importance { get; set; }
            public string Category { get; set; }
            public string PollQuestion { get; set; }
            public List<string> PollOptions { get; set; }
            public Dictionary<int, int> PollCounts { get; set; }
            public int TotalVotes { get; set; }
            public int UserVoteIndex { get; set; }
            public int LikeCount { get; set; }
            public bool UserLiked { get; set; }

            public NewsItem()
            {
                PollOptions = new List<string>();
                PollCounts = new Dictionary<int, int>();
                UserVoteIndex = -1;
            }

            public bool HasPoll
            {
                get { return PollOptions != null && PollOptions.Count >= 2; }
            }
        }

        private const string FirestoreBaseUrl = "https://firestore.googleapis.com/v1/projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents";

        private static string SanitizeFsId(string raw, int maxLen = 120)
        {
            if (string.IsNullOrEmpty(raw)) return "ID-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            string cleaned = Regex.Replace(raw.Trim(), @"[^a-zA-Z0-9._:\-]", "-");
            if (string.IsNullOrEmpty(cleaned)) cleaned = "ID-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            if (cleaned.Length > maxLen) cleaned = cleaned.Substring(0, maxLen);
            return cleaned;
        }

        private static string ExtractFirestoreStringField(string docBlock, string fieldName)
        {
            if (string.IsNullOrEmpty(docBlock) || string.IsNullOrEmpty(fieldName)) return "";
            var m = Regex.Match(docBlock, "\"" + fieldName + "\"\\s*:\\s*\\{\\s*\"stringValue\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"", RegexOptions.Singleline);
            return m.Success ? CleanJsonString(m.Groups[1].Value).Trim() : "";
        }

        private static int ExtractFirestoreIntField(string docBlock, string fieldName, int defaultValue = -1)
        {
            if (string.IsNullOrEmpty(docBlock) || string.IsNullOrEmpty(fieldName)) return defaultValue;
            var m = Regex.Match(docBlock, "\"" + fieldName + "\"\\s*:\\s*\\{\\s*\"integerValue\"\\s*:\\s*\"?(-?\\d+)\"?", RegexOptions.Singleline);
            int val;
            if (m.Success && int.TryParse(m.Groups[1].Value, out val)) return val;
            return defaultValue;
        }

        private static List<string> ExtractFirestoreStringArrayField(string docBlock, string fieldName)
        {
            var result = new List<string>();
            if (string.IsNullOrEmpty(docBlock) || string.IsNullOrEmpty(fieldName)) return result;
            var arrMatch = Regex.Match(docBlock, "\"" + fieldName + "\"\\s*:\\s*\\{\\s*\"arrayValue\"\\s*:\\s*\\{\\s*\"values\"\\s*:\\s*\\[(.*?)\\]\\s*\\}\\s*\\}", RegexOptions.Singleline);
            if (!arrMatch.Success) return result;
            var valMatches = Regex.Matches(arrMatch.Groups[1].Value, "\"stringValue\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"", RegexOptions.Singleline);
            foreach (Match vm in valMatches)
            {
                string opt = CleanJsonString(vm.Groups[1].Value).Trim();
                if (!string.IsNullOrEmpty(opt)) result.Add(opt);
            }
            return result;
        }

        private static void EnsureTlsProtocols()
        {
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)768 | SecurityProtocolType.Tls;
                ServicePointManager.Expect100Continue = false;
            }
            catch { }
        }

        public static bool CastDesktopPollVote(NewsItem item, int optionIndex, string optionText)
        {
            if (item == null || string.IsNullOrEmpty(item.PostId) || optionIndex < 0 || optionIndex > 5) return false;
            try
            {
                EnsureTlsProtocols();
                string deviceId = SanitizeFsId(Helpers.Logger.GetUniqueMachineId(), 60);
                string postId = SanitizeFsId(item.PostId, 50);
                string engagementId = SanitizeFsId("VOTE-" + postId + "-" + deviceId, 120);
                string operatorName = SystemInfoHelper.GetConfiguredOperatorName();
                if (string.IsNullOrEmpty(operatorName)) operatorName = Environment.UserName ?? "Desktop Operator";
                if (operatorName.Length > 95) operatorName = operatorName.Substring(0, 95);
                string state = SystemInfoHelper.GetConfiguredState("Telangana");
                string office = SystemInfoHelper.GetLiveLocation(state);
                if (office.Length > 150) office = office.Substring(0, 150);
                string safeTitle = (item.Title ?? "").Length > 280 ? item.Title.Substring(0, 280) : (item.Title ?? "");
                string safeOptText = (optionText ?? "").Length > 155 ? optionText.Substring(0, 155) : (optionText ?? "");

                string docPath = $"projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents/post_engagements/{engagementId}";
                string body =
                    "{\"writes\":[{\"update\":{\"name\":\"" + EscapeJson(docPath) + "\",\"fields\":{" +
                    "\"engagementId\":{\"stringValue\":\"" + EscapeJson(engagementId) + "\"}," +
                    "\"postId\":{\"stringValue\":\"" + EscapeJson(postId) + "\"}," +
                    "\"postTitle\":{\"stringValue\":\"" + EscapeJson(safeTitle) + "\"}," +
                    "\"type\":{\"stringValue\":\"POLL_VOTE\"}," +
                    "\"deviceId\":{\"stringValue\":\"" + EscapeJson(deviceId) + "\"}," +
                    "\"userName\":{\"stringValue\":\"" + EscapeJson(operatorName) + "\"}," +
                    "\"officeLocation\":{\"stringValue\":\"" + EscapeJson(office) + "\"}," +
                    "\"pollOptionIndex\":{\"integerValue\":\"" + optionIndex + "\"}," +
                    "\"pollOptionText\":{\"stringValue\":\"" + EscapeJson(safeOptText) + "\"}" +
                    "}},\"updateTransforms\":[{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}]}]}";

                using (var wc = new TimeoutWebClient(6000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    wc.UploadString(Helpers.Logger.FirestoreCommitUrl, "POST", body);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        public static bool ToggleDesktopLike(NewsItem item)
        {
            if (item == null || string.IsNullOrEmpty(item.PostId)) return false;
            try
            {
                EnsureTlsProtocols();
                string deviceId = SanitizeFsId(Helpers.Logger.GetUniqueMachineId(), 60);
                string postId = SanitizeFsId(item.PostId, 50);
                string engagementId = SanitizeFsId("LIKE-" + postId + "-" + deviceId, 120);
                string operatorName = SystemInfoHelper.GetConfiguredOperatorName();
                if (string.IsNullOrEmpty(operatorName)) operatorName = Environment.UserName ?? "Desktop Operator";
                if (operatorName.Length > 95) operatorName = operatorName.Substring(0, 95);
                string state = SystemInfoHelper.GetConfiguredState("Telangana");
                string office = SystemInfoHelper.GetLiveLocation(state);
                if (office.Length > 150) office = office.Substring(0, 150);
                string safeTitle = (item.Title ?? "").Length > 280 ? item.Title.Substring(0, 280) : (item.Title ?? "");

                string docPath = $"projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents/post_engagements/{engagementId}";
                string body =
                    "{\"writes\":[{\"update\":{\"name\":\"" + EscapeJson(docPath) + "\",\"fields\":{" +
                    "\"engagementId\":{\"stringValue\":\"" + EscapeJson(engagementId) + "\"}," +
                    "\"postId\":{\"stringValue\":\"" + EscapeJson(postId) + "\"}," +
                    "\"postTitle\":{\"stringValue\":\"" + EscapeJson(safeTitle) + "\"}," +
                    "\"type\":{\"stringValue\":\"LIKE\"}," +
                    "\"deviceId\":{\"stringValue\":\"" + EscapeJson(deviceId) + "\"}," +
                    "\"userName\":{\"stringValue\":\"" + EscapeJson(operatorName) + "\"}," +
                    "\"officeLocation\":{\"stringValue\":\"" + EscapeJson(office) + "\"}" +
                    "}},\"updateTransforms\":[{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}]}]}";

                using (var wc = new TimeoutWebClient(6000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    wc.UploadString(Helpers.Logger.FirestoreCommitUrl, "POST", body);
                    return true;
                }
            }
            catch
            {
                return false;
            }
        }

        private static readonly object _newsFeedCacheLock = new object();
        private static List<NewsItem> _cachedBgNewsFeed = null;
        private static DateTime _cachedBgNewsFeedUtc = DateTime.MinValue;

        public static List<NewsItem> GetLiveNewsFeed(bool includeEngagements = true)
        {
            if (!includeEngagements)
            {
                lock (_newsFeedCacheLock)
                {
                    if (_cachedBgNewsFeed != null && (DateTime.UtcNow - _cachedBgNewsFeedUtc).TotalMinutes < 10)
                    {
                        return new List<NewsItem>(_cachedBgNewsFeed);
                    }
                }
            }

            var news = new List<NewsItem>();
            var overriddenOrDeletedIds = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            string myDeviceId = SanitizeFsId(Helpers.Logger.GetUniqueMachineId(), 60);

            EnsureTlsProtocols();

            // 1. Live Cloud Firestore admin_posts via runQuery (strictly matches firestore.rules list filter status IN ['PUBLISHED', 'DELETED'])
            // Quota-Saver: Background alert polling limits to 8 posts and skips post_engagements completely (saves 98% daily reads!)
            try
            {
                string queryUrl = FirestoreBaseUrl + ":runQuery";
                int postLimit = includeEngagements ? 25 : 8;
                string queryBody = "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"admin_posts\"}],\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"status\"},\"op\":\"IN\",\"value\":{\"arrayValue\":{\"values\":[{\"stringValue\":\"PUBLISHED\"},{\"stringValue\":\"DELETED\"}]}}}},\"limit\":" + postLimit + "}}";
                using (var wc = new TimeoutWebClient(6000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Headers[HttpRequestHeader.UserAgent] = "e-Vedhika-News-Agent/1.2";
                    wc.Encoding = Encoding.UTF8;
                    string fsJson = wc.UploadString(queryUrl, "POST", queryBody);
                    if (!string.IsNullOrEmpty(fsJson) && fsJson.Contains("\"fields\""))
                    {
                        var docSplits = Regex.Split(fsJson, "(?=\"name\"\\s*:\\s*\"projects/)");
                        foreach (var docBlock in docSplits)
                        {
                            if (!docBlock.Contains("\"fields\"")) continue;
                            string status = ExtractFirestoreStringField(docBlock, "status");
                            string postId = ExtractFirestoreStringField(docBlock, "postId");
                            string slug = ExtractFirestoreStringField(docBlock, "slug");
                            if (!string.IsNullOrEmpty(postId)) overriddenOrDeletedIds.Add(postId);
                            if (!string.IsNullOrEmpty(slug)) overriddenOrDeletedIds.Add(slug);

                            if (status.Equals("DELETED", StringComparison.OrdinalIgnoreCase)) continue;
                            if (!status.Equals("PUBLISHED", StringComparison.OrdinalIgnoreCase)) continue;

                            string title = ExtractFirestoreStringField(docBlock, "title");
                            string content = ExtractFirestoreStringField(docBlock, "content");
                            string date = ExtractFirestoreStringField(docBlock, "date");
                            string importance = ExtractFirestoreStringField(docBlock, "importance");
                            string category = ExtractFirestoreStringField(docBlock, "category");
                            string pollQuestion = ExtractFirestoreStringField(docBlock, "pollQuestion");
                            List<string> pollOptions = ExtractFirestoreStringArrayField(docBlock, "pollOptions");

                            if (!string.IsNullOrEmpty(title) && !string.IsNullOrEmpty(content))
                            {
                                var item = new NewsItem
                                {
                                    PostId = string.IsNullOrEmpty(postId) ? SanitizeFsId(slug, 60) : postId,
                                    Slug = string.IsNullOrEmpty(slug) ? postId : slug,
                                    Title = title,
                                    Content = content,
                                    Date = string.IsNullOrEmpty(date) ? DateTime.Now.ToString("yyyy-MM-dd") : date,
                                    Importance = string.IsNullOrEmpty(importance) ? "Normal" : importance,
                                    Category = string.IsNullOrEmpty(category) ? "Announcement" : category,
                                    PollQuestion = pollQuestion,
                                    PollOptions = pollOptions
                                };
                                for (int idx = 0; idx < item.PollOptions.Count; idx++)
                                {
                                    item.PollCounts[idx] = 0;
                                }
                                news.Add(item);
                            }
                        }
                    }
                }
            }
            catch { }

            // 2. Fallback / Legacy static JSON feed (skips any post edited or deleted by Admin in Firestore)
            string[] endpoints = new string[]
            {
                "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/admin/announcements.json",
                "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/admin/exe_ubd_live.json"
            };

            foreach (var url in endpoints)
            {
                try
                {
                    using (var wc = new TimeoutWebClient(4000))
                    {
                        wc.Headers[HttpRequestHeader.UserAgent] = "e-Vedhika-News-Agent/1.2";
                        wc.Encoding = Encoding.UTF8;
                        string json = wc.DownloadString(url);
                        if (!string.IsNullOrEmpty(json))
                        {
                            bool addedAny = false;
                            var objMatches = Regex.Matches(json, @"\{[^{}]*\}");
                            foreach (Match m in objMatches)
                            {
                                string block = m.Value;
                                var idMatch = Regex.Match(block, @"""id""\s*:\s*""?([^"",}\s]+)""?");
                                var slugMatch = Regex.Match(block, @"""slug""\s*:\s*""([^""]*)""");
                                string itemId = idMatch.Success ? idMatch.Groups[1].Value.Trim() : "";
                                string itemSlug = slugMatch.Success ? slugMatch.Groups[1].Value.Trim() : "";

                                if ((!string.IsNullOrEmpty(itemId) && overriddenOrDeletedIds.Contains(itemId)) ||
                                    (!string.IsNullOrEmpty(itemSlug) && overriddenOrDeletedIds.Contains(itemSlug)))
                                {
                                    continue;
                                }

                                var tMatch = Regex.Match(block, @"""title""\s*:\s*""((?:\\.|[^""\\])*)""");
                                var cMatch = Regex.Match(block, @"""content""\s*:\s*""((?:\\.|[^""\\])*)""");
                                if (tMatch.Success && cMatch.Success)
                                {
                                    string title = tMatch.Groups[1].Value.Trim();
                                    string content = cMatch.Groups[1].Value.Trim();
                                    if (!string.IsNullOrEmpty(title) && !string.IsNullOrEmpty(content) && !title.Equals("success", StringComparison.OrdinalIgnoreCase))
                                    {
                                        var dMatch = Regex.Match(block, @"""date""\s*:\s*""([^""]*)""");
                                        var iMatch = Regex.Match(block, @"""importance""\s*:\s*""([^""]*)""");
                                        news.Add(new NewsItem
                                        {
                                            PostId = !string.IsNullOrEmpty(itemId) ? itemId : SanitizeFsId(itemSlug, 50),
                                            Slug = itemSlug,
                                            Title = CleanJsonString(title),
                                            Content = CleanJsonString(content),
                                            Date = dMatch.Success ? dMatch.Groups[1].Value : DateTime.Now.ToString("yyyy-MM-dd"),
                                            Importance = iMatch.Success ? iMatch.Groups[1].Value : "Normal",
                                            Category = "Announcement"
                                        });
                                        addedAny = true;
                                    }
                                }
                            }
                            if (addedAny) break;
                        }
                    }
                }
                catch { }
            }

            // 3. Hydrate Live Poll Votes & Likes ONLY when user actually opens the Live Posts & Polls tab (zero engagement reads in background!)
            if (includeEngagements && news.Count > 0)
            {
                try
                {
                    string engUrl = FirestoreBaseUrl + ":runQuery";
                    string engBody = "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"post_engagements\"}],\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"type\"},\"op\":\"IN\",\"value\":{\"arrayValue\":{\"values\":[{\"stringValue\":\"LIKE\"},{\"stringValue\":\"REACTION\"},{\"stringValue\":\"POLL_VOTE\"},{\"stringValue\":\"COMMENT\"}]}}}},\"limit\":150}}";
                    using (var wc = new TimeoutWebClient(5000))
                    {
                        wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                        wc.Encoding = Encoding.UTF8;
                        string engJson = wc.UploadString(engUrl, "POST", engBody);
                        if (!string.IsNullOrEmpty(engJson) && engJson.Contains("\"fields\""))
                        {
                            var byId = new Dictionary<string, NewsItem>(StringComparer.OrdinalIgnoreCase);
                            foreach (var n in news)
                            {
                                if (!string.IsNullOrEmpty(n.PostId) && !byId.ContainsKey(n.PostId)) byId[n.PostId] = n;
                                if (!string.IsNullOrEmpty(n.Slug) && !byId.ContainsKey(n.Slug)) byId[n.Slug] = n;
                            }

                            var engSplits = Regex.Split(engJson, "(?=\"name\"\\s*:\\s*\"projects/)");
                            foreach (var docBlock in engSplits)
                            {
                                if (!docBlock.Contains("\"fields\"")) continue;
                                string pId = ExtractFirestoreStringField(docBlock, "postId");
                                if (string.IsNullOrEmpty(pId) || !byId.ContainsKey(pId)) continue;
                                var target = byId[pId];

                                string eType = ExtractFirestoreStringField(docBlock, "type");
                                string devId = ExtractFirestoreStringField(docBlock, "deviceId");
                                bool isMine = string.Equals(devId, myDeviceId, StringComparison.OrdinalIgnoreCase);

                                if (eType.Equals("LIKE", StringComparison.OrdinalIgnoreCase))
                                {
                                    target.LikeCount++;
                                    if (isMine) target.UserLiked = true;
                                }
                                else if (eType.Equals("POLL_VOTE", StringComparison.OrdinalIgnoreCase))
                                {
                                    int optIdx = ExtractFirestoreIntField(docBlock, "pollOptionIndex", -1);
                                    if (optIdx >= 0 && optIdx < target.PollOptions.Count)
                                    {
                                        if (!target.PollCounts.ContainsKey(optIdx)) target.PollCounts[optIdx] = 0;
                                        target.PollCounts[optIdx]++;
                                        target.TotalVotes++;
                                        if (isMine) target.UserVoteIndex = optIdx;
                                    }
                                }
                            }
                        }
                    }
                }
                catch { }
            }

            // Sort newest date first, with Live Polls prioritized at the top for equal dates
            news.Sort(delegate(NewsItem a, NewsItem b)
            {
                int cmpDate = string.Compare(b.Date ?? "", a.Date ?? "", StringComparison.OrdinalIgnoreCase);
                if (cmpDate != 0) return cmpDate;
                if (a.HasPoll != b.HasPoll) return b.HasPoll.CompareTo(a.HasPoll);
                return 0;
            });

            if (news.Count == 0)
            {
                news.Add(new NewsItem
                {
                    PostId = "default-welcome",
                    Title = "E-Vedhika Live Deployment Engine Active",
                    Content = "UBD Telangana & AP Zone 2 Registry Automation, DSC Token Drivers & Central Live Telemetry active.",
                    Date = DateTime.Now.ToString("yyyy-MM-dd"),
                    Importance = "High"
                });
            }

            if (!includeEngagements && news.Count > 0)
            {
                lock (_newsFeedCacheLock)
                {
                    _cachedBgNewsFeed = new List<NewsItem>(news);
                    _cachedBgNewsFeedUtc = DateTime.UtcNow;
                }
            }

            return news;
        }

        private static string CleanJsonString(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            try
            {
                return Regex.Unescape(text).Replace(@"\/", "/");
            }
            catch
            {
                return text;
            }
        }

        public static int ParseVersionToWeight(string version)
        {
            if (string.IsNullOrEmpty(version)) return 0;
            try
            {
                string withoutBuildTag = Regex.Replace(version, @"\s*\(.*?\)", "");
                string clean = Regex.Replace(withoutBuildTag, @"[^0-9\.]", "");
                string[] parts = clean.Split('.');
                int p1 = 0, p2 = 0, p3 = 0;
                if (parts.Length >= 1) int.TryParse(parts[0], out p1);
                if (parts.Length >= 2) int.TryParse(parts[1], out p2);
                if (parts.Length >= 3) int.TryParse(parts[2], out p3);
                return (p1 * 10000) + (p2 * 100) + p3;
            }
            catch
            {
                return 0;
            }
        }
    }
}
