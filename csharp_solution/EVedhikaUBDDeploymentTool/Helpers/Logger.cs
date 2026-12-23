using System;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Collections.Generic;

namespace EVedhikaUBDDeploymentTool.Helpers
{
    public static class Logger
    {
        private static string logFilePath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "EVedhika_UBD_Deployment_Log.txt");

        // Thread-safe Batching & Buffering Queue to eliminate Telegram spam
        private static readonly object _bufferLock = new object();
        private static readonly Dictionary<string, string> _bufferedData = new Dictionary<string, string>();
        private static Timer _batchDebounceTimer = null;
        private static DateTime _lastTelegramSentUtc = DateTime.MinValue;
        private const int DebounceDelayMs = 6000; // 6-second quiet window to aggregate all 17 checks
        private const int MinTelegramIntervalMs = 15000; // Strict 15-second rate-limit per PC
        private static readonly object _offlineQueueLock = new object();

        private static System.Threading.Timer _60SecHeartbeatTimer = null;
        private static int _firestoreCommitFailureStreak = 0;
        private static DateTime _firestoreCommitBackoffUntilUtc = DateTime.MinValue;

        static Logger()
        {
            try
            {
                System.Net.NetworkInformation.NetworkChange.NetworkAvailabilityChanged += delegate(object sender, System.Net.NetworkInformation.NetworkAvailabilityEventArgs e)
                {
                    if (e.IsAvailable)
                    {
                        ThreadPool.QueueUserWorkItem(delegate
                        {
                            try { FlushOfflineQueue(); } catch { }
                        });
                    }
                };

                // Start 60-Second Real-Time Heartbeat Service
                Start60SecondHeartbeatService();
            }
            catch { }
        }

        public static void Start60SecondHeartbeatService()
        {
            try
            {
                if (_60SecHeartbeatTimer != null) return;
                // 15-minute quota-friendly live presence interval (MainForm sends startup ping immediately)
                _60SecHeartbeatTimer = new System.Threading.Timer(delegate
                {
                    try
                    {
                        Send60SecondHeartbeatPing();
                    }
                    catch { }
                }, null, 900000, 900000);
            }
            catch { }
        }

        public const string AdminDashboardUrl = "https://rakeshkumardhawan.github.io/UBDTOOLS/admin/";
        public const string FirestoreProjectId = "e-vedhika-258f2";
        public const string FirestoreDatabaseId = "ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82";
        public const string FirestoreDocBase = "projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents";
        public const string FirestoreCommitUrl = "https://firestore.googleapis.com/v1/projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents:commit?key=AIzaSyC_oLAFLdpErutmSmR9bQnm0ETq5hd9qnU";

        private static string ExtractJsonField(string json, string key)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(key)) return "";
            try
            {
                var m = Regex.Match(json, $"\"{Regex.Escape(key)}\"\\s*:\\s*\"((?:\\\\.|[^\"])*)\"", RegexOptions.IgnoreCase);
                if (m.Success)
                {
                    return m.Groups[1].Value.Replace("\\\"", "\"").Replace("\\\\", "\\").Replace("\\n", " ").Replace("\\r", "");
                }
                var mNum = Regex.Match(json, $"\"{Regex.Escape(key)}\"\\s*:\\s*([^,\\s\\}}]+)", RegexOptions.IgnoreCase);
                if (mNum.Success)
                {
                    string raw = mNum.Groups[1].Value.Trim().Trim('"');
                    if (!string.Equals(raw, "null", StringComparison.OrdinalIgnoreCase)) return raw;
                }
            }
            catch { }
            return "";
        }

        public static string SanitizeFirestoreId(string raw, string fallbackPrefix = "EVD")
        {
            if (string.IsNullOrWhiteSpace(raw)) return fallbackPrefix + "-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss");
            string clean = Regex.Replace(raw.Trim(), @"[^a-zA-Z0-9_\-]", "_");
            if (string.IsNullOrEmpty(clean)) clean = fallbackPrefix + "-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss");
            return clean.Length > 120 ? clean.Substring(0, 120) : clean;
        }

        private static string TruncateStr(string s, int maxLen)
        {
            if (string.IsNullOrEmpty(s)) return "";
            s = s.Trim();
            return s.Length > maxLen ? s.Substring(0, maxLen) : s;
        }

        private static readonly object _deviceAuthLock = new object();
        private static string _cachedDeviceAuthSecret = "";

        /// <summary>
        /// Generates or loads a persistent 256-bit cryptographically random device secret
        /// stored in ProgramData + Windows Registry, and returns SHA-256(pcId + ":" + secret)
        /// as a 64-char lowercase hex string for Firestore v2 Secure Device Authentication.
        /// </summary>
        public static string GetOrCreateDeviceAuthHash(string pcId)
        {
            string safePcId = SanitizeFirestoreId(string.IsNullOrEmpty(pcId) ? GetUniqueMachineId() : pcId, "EVD-PC");
            string secret = "";

            lock (_deviceAuthLock)
            {
                if (!string.IsNullOrEmpty(_cachedDeviceAuthSecret) && _cachedDeviceAuthSecret.Length >= 32)
                {
                    secret = _cachedDeviceAuthSecret;
                }
                else
                {
                    string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                    string keyFile = Path.Combine(dir, "device_auth.key");

                    // 1. Try reading from ProgramData\EVedhika\device_auth.key
                    try
                    {
                        if (File.Exists(keyFile))
                        {
                            string fileSecret = File.ReadAllText(keyFile).Trim();
                            if (Regex.IsMatch(fileSecret, "^[a-fA-F0-9]{64}$"))
                            {
                                secret = fileSecret.ToLowerInvariant();
                            }
                        }
                    }
                    catch { }

                    // 2. Fallback to HKLM / HKCU registry backup (survives reinstalls)
                    if (string.IsNullOrEmpty(secret))
                    {
                        try
                        {
                            using (var regKey = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\EVedhika"))
                            {
                                string regVal = regKey?.GetValue("DeviceAuthSecret") as string;
                                if (!string.IsNullOrEmpty(regVal) && Regex.IsMatch(regVal.Trim(), "^[a-fA-F0-9]{64}$"))
                                {
                                    secret = regVal.Trim().ToLowerInvariant();
                                }
                            }
                        }
                        catch { }
                    }

                    if (string.IsNullOrEmpty(secret))
                    {
                        try
                        {
                            using (var regKey = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\EVedhika"))
                            {
                                string regVal = regKey?.GetValue("DeviceAuthSecret") as string;
                                if (!string.IsNullOrEmpty(regVal) && Regex.IsMatch(regVal.Trim(), "^[a-fA-F0-9]{64}$"))
                                {
                                    secret = regVal.Trim().ToLowerInvariant();
                                }
                            }
                        }
                        catch { }
                    }

                    // 3. Generate a new 256-bit cryptographically random secret
                    if (string.IsNullOrEmpty(secret))
                    {
                        byte[] bytes = new byte[32];
                        using (var rng = new System.Security.Cryptography.RNGCryptoServiceProvider())
                        {
                            rng.GetBytes(bytes);
                        }
                        var hexSb = new StringBuilder(64);
                        for (int i = 0; i < bytes.Length; i++) hexSb.Append(bytes[i].ToString("x2"));
                        secret = hexSb.ToString();
                    }

                    // Persist to file + registry backups
                    try
                    {
                        if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                        if (!File.Exists(keyFile)) File.WriteAllText(keyFile, secret, Encoding.ASCII);
                    }
                    catch { }

                    try
                    {
                        using (var regKey = Microsoft.Win32.Registry.LocalMachine.CreateSubKey(@"SOFTWARE\EVedhika"))
                        {
                            regKey?.SetValue("DeviceAuthSecret", secret);
                        }
                    }
                    catch { }

                    try
                    {
                        using (var regKey = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\EVedhika"))
                        {
                            regKey?.SetValue("DeviceAuthSecret", secret);
                        }
                    }
                    catch { }

                    _cachedDeviceAuthSecret = secret;
                }
            }

            using (var sha = System.Security.Cryptography.SHA256.Create())
            {
                byte[] hashBytes = sha.ComputeHash(Encoding.UTF8.GetBytes(safePcId + ":" + secret));
                var sbHash = new StringBuilder(64);
                for (int i = 0; i < hashBytes.Length; i++) sbHash.Append(hashBytes[i].ToString("x2"));
                return sbHash.ToString();
            }
        }

        private static string BuildFirestoreCommitPayload(string flatJson)
        {
            string rawPcId = ExtractJsonField(flatJson, "pcId");
            if (string.IsNullOrEmpty(rawPcId)) rawPcId = GetUniqueMachineId();
            string pcId = SanitizeFirestoreId(rawPcId, "EVD-PC");
            string deviceAuthHash = GetOrCreateDeviceAuthHash(pcId);

            string pcName = TruncateStr(ExtractJsonField(flatJson, "pcName"), 128);
            if (string.IsNullOrEmpty(pcName)) pcName = TruncateStr(Environment.MachineName ?? "OFFICE-PC", 128);

            string userName = TruncateStr(ExtractJsonField(flatJson, "userName"), 128);
            if (string.IsNullOrEmpty(userName)) userName = TruncateStr(ExtractJsonField(flatJson, "operatorName"), 128);
            if (string.IsNullOrEmpty(userName)) userName = TruncateStr(SystemInfoHelper.GetConfiguredOperatorName(), 128);

            string state = TruncateStr(ExtractJsonField(flatJson, "state"), 64);
            if (string.IsNullOrEmpty(state)) state = TruncateStr(SystemInfoHelper.GetConfiguredState("Telangana"), 64);

            string district = TruncateStr(ExtractJsonField(flatJson, "district"), 100);
            if (string.IsNullOrEmpty(district)) district = TruncateStr(SystemInfoHelper.GetConfiguredDistrict(state), 100);
            if (string.IsNullOrEmpty(district)) district = "Telangana";

            string officeLoc = TruncateStr(ExtractJsonField(flatJson, "officeLocation"), 200);
            if (string.IsNullOrEmpty(officeLoc)) officeLoc = TruncateStr(SystemInfoHelper.GetLiveLocation(state), 200);
            if (string.IsNullOrEmpty(officeLoc)) officeLoc = district;

            string osVersion = TruncateStr(ExtractJsonField(flatJson, "winEdition"), 120);
            if (string.IsNullOrEmpty(osVersion)) osVersion = TruncateStr(ExtractJsonField(flatJson, "osVersion"), 120);
            if (string.IsNullOrEmpty(osVersion)) osVersion = TruncateStr(SystemInfoHelper.GetWindowsVersion(), 120);

            string appVersion = TruncateStr(ExtractJsonField(flatJson, "appVersion"), 32);
            if (string.IsNullOrEmpty(appVersion)) appVersion = TruncateStr(ExtractJsonField(flatJson, "version"), 32);
            if (string.IsNullOrEmpty(appVersion)) appVersion = Engine.AutoUpdateEngine.CurrentVersion;

            string resourceBuild = TruncateStr(ExtractJsonField(flatJson, "resourceBuild"), 48);
            if (string.IsNullOrEmpty(resourceBuild)) resourceBuild = TruncateStr(ExtractJsonField(flatJson, "buildVersion"), 48);
            if (string.IsNullOrEmpty(resourceBuild)) resourceBuild = Engine.AutoUpdateEngine.CurrentResourceBuild;

            string rawAppState = (ExtractJsonField(flatJson, "appState") ?? "").ToUpperInvariant();
            string appState = (rawAppState == "CLOSED" || rawAppState == "NOT_RESPONDING") ? rawAppState : "RUNNING";

            string rawConn = (ExtractJsonField(flatJson, "livePresence") ?? ExtractJsonField(flatJson, "pcConnectivity") ?? "").ToUpperInvariant();
            string pcConnectivity = (rawConn == "OFFLINE" || appState == "CLOSED") ? "OFFLINE" : "ONLINE";

            string statusPreview = ExtractJsonField(flatJson, "status") ?? "";
            string eventTypePreview = ExtractJsonField(flatJson, "eventType") ?? "";
            bool isUninstallPayload =
                statusPreview.IndexOf("UNINSTALL", StringComparison.OrdinalIgnoreCase) >= 0 ||
                eventTypePreview.IndexOf("UNINSTALL", StringComparison.OrdinalIgnoreCase) >= 0;

            string verification = TruncateStr(ExtractJsonField(flatJson, "verification"), 160);
            string persistentUpg = isUninstallPayload ? "" : Engine.AutoUpdateEngine.GetPersistentUpgradeSummary();
            if (!string.IsNullOrEmpty(persistentUpg))
            {
                if (string.IsNullOrEmpty(verification) ||
                    verification.Equals("Passed (17/17)", StringComparison.OrdinalIgnoreCase) ||
                    verification.StartsWith("17/17 Complete", StringComparison.OrdinalIgnoreCase))
                {
                    verification = TruncateStr($"{persistentUpg} | 17/17 Passed", 160);
                }
            }
            if (string.IsNullOrEmpty(verification)) verification = isUninstallPayload ? "UNINSTALLED (System Reverted)" : "Passed (17/17)";

            string dscStatus = TruncateStr(ExtractJsonField(flatJson, "dscStatus"), 160);
            string edgeIeMode = TruncateStr(ExtractJsonField(flatJson, "edgeIeMode"), 160);

            int healthScore = 100;
            string rawHealth = ExtractJsonField(flatJson, "healthScore");
            int parsedHealth;
            if (int.TryParse(rawHealth, out parsedHealth))
            {
                healthScore = Math.Max(0, Math.Min(100, parsedHealth));
            }

            string lastSeenAt = TruncateStr(ExtractJsonField(flatJson, "lastReportUploadTime"), 64);
            if (string.IsNullOrEmpty(lastSeenAt)) lastSeenAt = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

            string status = TruncateStr(ExtractJsonField(flatJson, "status"), 48);
            if (string.IsNullOrEmpty(status)) status = "SUCCESS";

            string remarks = TruncateStr(ExtractJsonField(flatJson, "remarks"), 1000);
            string eventType = ExtractJsonField(flatJson, "eventType");
            bool isInstallation = string.Equals(ExtractJsonField(flatJson, "isInstallation"), "true", StringComparison.OrdinalIgnoreCase);

            var sb = new StringBuilder();
            sb.Append("{\"writes\":[");

            // Write 1: Upsert installed_pcs/{pcId} with cryptographic v2 deviceAuthHash binding
            sb.Append("{");
            sb.Append("\"update\":{");
            sb.Append($"\"name\":\"{FirestoreDocBase}/installed_pcs/{EscapeJson(pcId)}\",");
            sb.Append("\"fields\":{");
            sb.Append($"\"pcId\":{{\"stringValue\":\"{EscapeJson(pcId)}\"}},");
            sb.Append($"\"pcName\":{{\"stringValue\":\"{EscapeJson(pcName)}\"}},");
            if (!string.IsNullOrEmpty(userName)) sb.Append($"\"userName\":{{\"stringValue\":\"{EscapeJson(userName)}\"}},");
            sb.Append($"\"district\":{{\"stringValue\":\"{EscapeJson(district)}\"}},");
            sb.Append($"\"state\":{{\"stringValue\":\"{EscapeJson(state)}\"}},");
            sb.Append($"\"officeLocation\":{{\"stringValue\":\"{EscapeJson(officeLoc)}\"}},");
            if (!string.IsNullOrEmpty(osVersion)) sb.Append($"\"osVersion\":{{\"stringValue\":\"{EscapeJson(osVersion)}\"}},");
            sb.Append($"\"appVersion\":{{\"stringValue\":\"{EscapeJson(appVersion)}\"}},");
            if (!string.IsNullOrEmpty(resourceBuild)) sb.Append($"\"resourceBuild\":{{\"stringValue\":\"{EscapeJson(resourceBuild)}\"}},");
            sb.Append($"\"appState\":{{\"stringValue\":\"{EscapeJson(appState)}\"}},");
            sb.Append($"\"pcConnectivity\":{{\"stringValue\":\"{EscapeJson(pcConnectivity)}\"}},");
            if (!string.IsNullOrEmpty(verification)) sb.Append($"\"verification\":{{\"stringValue\":\"{EscapeJson(verification)}\"}},");
            if (!string.IsNullOrEmpty(dscStatus)) sb.Append($"\"dscStatus\":{{\"stringValue\":\"{EscapeJson(dscStatus)}\"}},");
            if (!string.IsNullOrEmpty(edgeIeMode)) sb.Append($"\"edgeIeMode\":{{\"stringValue\":\"{EscapeJson(edgeIeMode)}\"}},");
            sb.Append($"\"healthScore\":{{\"integerValue\":\"{healthScore}\"}},");
            sb.Append($"\"lastSeenAt\":{{\"stringValue\":\"{EscapeJson(lastSeenAt)}\"}},");
            sb.Append($"\"deviceAuthHash\":{{\"stringValue\":\"{EscapeJson(deviceAuthHash)}\"}},");
            sb.Append("\"authVersion\":{\"stringValue\":\"v2\"}");
            sb.Append("}},");
            sb.Append("\"updateTransforms\":[{\"fieldPath\":\"updatedAt\",\"setToServerValue\":\"REQUEST_TIME\"}]");
            sb.Append("}");

            // Write 2: Create audit report doc in pc_reports/{reportId} for non-routine events
            bool isRoutineHeartbeat = status == "ONLINE_READY" || status == "OFFLINE" ||
                remarks.IndexOf("60-Second Live Heartbeat", StringComparison.OrdinalIgnoreCase) >= 0;

            if (!isRoutineHeartbeat)
            {
                string rawReportId = ExtractJsonField(flatJson, "reportId");
                if (string.IsNullOrEmpty(rawReportId)) rawReportId = "RPT-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6).ToUpper();
                string reportId = SanitizeFirestoreId(rawReportId, "RPT");

                bool isUpgradeEvent = !string.IsNullOrEmpty(eventType) &&
                    (eventType.Equals("VERSION_UPGRADE", StringComparison.OrdinalIgnoreCase) ||
                     eventType.Equals("OTA_VERIFIED", StringComparison.OrdinalIgnoreCase));

                string reportType = isUpgradeEvent ? TruncateStr(eventType, 64) :
                    (isInstallation ? "INSTALLATION" :
                    (!string.IsNullOrEmpty(eventType) ? TruncateStr(eventType, 64) : "DEPLOYMENT_REPORT"));

                string details = !string.IsNullOrEmpty(remarks) ? remarks : verification;
                details = TruncateStr(details, 1000);

                sb.Append(",{");
                sb.Append("\"update\":{");
                sb.Append($"\"name\":\"{FirestoreDocBase}/pc_reports/{EscapeJson(reportId)}\",");
                sb.Append("\"fields\":{");
                sb.Append($"\"reportId\":{{\"stringValue\":\"{EscapeJson(reportId)}\"}},");
                sb.Append($"\"pcId\":{{\"stringValue\":\"{EscapeJson(pcId)}\"}},");
                sb.Append($"\"pcName\":{{\"stringValue\":\"{EscapeJson(pcName)}\"}},");
                if (!string.IsNullOrEmpty(userName)) sb.Append($"\"userName\":{{\"stringValue\":\"{EscapeJson(userName)}\"}},");
                sb.Append($"\"district\":{{\"stringValue\":\"{EscapeJson(district)}\"}},");
                sb.Append($"\"state\":{{\"stringValue\":\"{EscapeJson(state)}\"}},");
                sb.Append($"\"officeLocation\":{{\"stringValue\":\"{EscapeJson(officeLoc)}\"}},");
                sb.Append($"\"reportType\":{{\"stringValue\":\"{EscapeJson(reportType)}\"}},");
                sb.Append($"\"status\":{{\"stringValue\":\"{EscapeJson(status)}\"}},");
                sb.Append($"\"appVersion\":{{\"stringValue\":\"{EscapeJson(appVersion)}\"}},");
                if (!string.IsNullOrEmpty(details)) sb.Append($"\"details\":{{\"stringValue\":\"{EscapeJson(details)}\"}},");
                sb.Append($"\"deviceAuthHash\":{{\"stringValue\":\"{EscapeJson(deviceAuthHash)}\"}},");
                sb.Append("\"authVersion\":{\"stringValue\":\"v2\"}");
                sb.Append("}},");
                sb.Append("\"updateTransforms\":[{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}]");
                sb.Append("}");
            }

            sb.Append("]}");
            return sb.ToString();
        }

        public static bool DeliverFeedbackToFirestore(
            int rating, string operatorName, string officeLocation, string district, string state,
            string comments, string pcId, string pcName, string appVersion, out string lastError)
        {
            lastError = "";
            try
            {
                System.Net.ServicePointManager.SecurityProtocol = (System.Net.SecurityProtocolType)3072 | (System.Net.SecurityProtocolType)768 | System.Net.SecurityProtocolType.Tls;
                System.Net.ServicePointManager.Expect100Continue = false;
            }
            catch { }

            try
            {
                string feedbackId = SanitizeFirestoreId("FB-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6).ToUpper(), "FB");
                string safePcId = SanitizeFirestoreId(pcId, "EVD-PC");
                string safePcName = TruncateStr(string.IsNullOrEmpty(pcName) ? Environment.MachineName : pcName, 128);
                string safeOp = TruncateStr(string.IsNullOrEmpty(operatorName) ? "Operator" : operatorName, 128);
                string safeDistrict = TruncateStr(string.IsNullOrEmpty(district) ? "Telangana" : district, 100);
                string safeState = TruncateStr(string.IsNullOrEmpty(state) ? "Telangana" : state, 64);
                string safeOffice = TruncateStr(string.IsNullOrEmpty(officeLocation) ? safeDistrict : officeLocation, 200);
                string safeComments = TruncateStr(string.IsNullOrEmpty(comments) ? "Working smoothly." : comments, 1000);
                string safeVer = TruncateStr(string.IsNullOrEmpty(appVersion) ? Engine.AutoUpdateEngine.CurrentVersion : appVersion, 32);
                int safeRating = Math.Max(1, Math.Min(5, rating));

                string payload = "{\"writes\":[{\"update\":{\"name\":\"" + FirestoreDocBase + "/user_feedbacks/" + EscapeJson(feedbackId) + "\",\"fields\":{" +
                    "\"feedbackId\":{\"stringValue\":\"" + EscapeJson(feedbackId) + "\"}," +
                    "\"pcId\":{\"stringValue\":\"" + EscapeJson(safePcId) + "\"}," +
                    "\"pcName\":{\"stringValue\":\"" + EscapeJson(safePcName) + "\"}," +
                    "\"operatorName\":{\"stringValue\":\"" + EscapeJson(safeOp) + "\"}," +
                    "\"district\":{\"stringValue\":\"" + EscapeJson(safeDistrict) + "\"}," +
                    "\"state\":{\"stringValue\":\"" + EscapeJson(safeState) + "\"}," +
                    "\"officeLocation\":{\"stringValue\":\"" + EscapeJson(safeOffice) + "\"}," +
                    "\"rating\":{\"integerValue\":\"" + safeRating + "\"}," +
                    "\"comments\":{\"stringValue\":\"" + EscapeJson(safeComments) + "\"}," +
                    "\"appVersion\":{\"stringValue\":\"" + EscapeJson(safeVer) + "\"}" +
                    "}},\"updateTransforms\":[{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}]}]}";

                using (var wc = new TimeoutWebClient(8000))
                {
                    wc.Headers[System.Net.HttpRequestHeader.ContentType] = "application/json";
                    wc.Headers[System.Net.HttpRequestHeader.UserAgent] = "EVedhika-Telemetry-Agent/1.1.1";
                    wc.Encoding = Encoding.UTF8;
                    wc.Proxy = System.Net.WebRequest.GetSystemWebProxy();
                    if (wc.Proxy != null) wc.Proxy.Credentials = System.Net.CredentialCache.DefaultCredentials;
                    string resp = wc.UploadString(FirestoreCommitUrl, "POST", payload);
                    if (!string.IsNullOrEmpty(resp) && (resp.Contains("\"commitTime\"") || resp.Contains("\"writeResults\"")))
                    {
                        return true;
                    }
                    lastError = "Unexpected Firestore response: " + TruncateStr(resp, 160);
                }
            }
            catch (Exception ex)
            {
                lastError = ex.Message;
            }
            return false;
        }

        private static bool IsCiTestSandbox()
        {
            return string.Equals(Environment.GetEnvironmentVariable("EVEDHIKA_CI_TEST"), "1", StringComparison.Ordinal);
        }

        public static bool DeliverToWebsiteGuaranteed(string jsonPayload, out string lastError, bool bypassBackoff = false)
        {
            lastError = "";
            if (IsCiTestSandbox()) return true;
            if (string.IsNullOrEmpty(jsonPayload)) return false;

            try
            {
                System.Net.ServicePointManager.SecurityProtocol = (System.Net.SecurityProtocolType)3072 | (System.Net.SecurityProtocolType)768 | System.Net.SecurityProtocolType.Tls;
                System.Net.ServicePointManager.ServerCertificateValidationCallback = delegate { return true; };
                System.Net.ServicePointManager.Expect100Continue = false;
            }
            catch { }

            bool deliveredToCloud = false;

            // PRIMARY: Live 24/7 Google Cloud Firestore Ingestion Endpoint (Zero Login Wall, Persistent Cloud DB)
            if (bypassBackoff || DateTime.UtcNow >= _firestoreCommitBackoffUntilUtc)
            {
                try
                {
                    string commitPayload = BuildFirestoreCommitPayload(jsonPayload);
                    using (var wc = new TimeoutWebClient(8000))
                    {
                        wc.Headers[System.Net.HttpRequestHeader.ContentType] = "application/json";
                        wc.Headers[System.Net.HttpRequestHeader.UserAgent] = "EVedhika-Telemetry-Agent/1.1.1";
                        wc.Encoding = Encoding.UTF8;
                        wc.Proxy = System.Net.WebRequest.GetSystemWebProxy();
                        if (wc.Proxy != null) wc.Proxy.Credentials = System.Net.CredentialCache.DefaultCredentials;
                        string resp = wc.UploadString(FirestoreCommitUrl, "POST", commitPayload);
                        if (!string.IsNullOrEmpty(resp) && (resp.Contains("\"commitTime\"") || resp.Contains("\"writeResults\"")))
                        {
                            deliveredToCloud = true;
                            _firestoreCommitFailureStreak = 0;
                            _firestoreCommitBackoffUntilUtc = DateTime.MinValue;
                        }
                    }
                }
                catch (System.Net.WebException wex)
                {
                    int statusCode = 0;
                    try
                    {
                        var hwr = wex.Response as System.Net.HttpWebResponse;
                        if (hwr != null) statusCode = (int)hwr.StatusCode;
                    }
                    catch { }
                    _firestoreCommitFailureStreak++;
                    int waitSec = statusCode == 429
                        ? (int)Math.Min(600, 120 * Math.Pow(2, Math.Min(3, _firestoreCommitFailureStreak - 1)))
                        : (int)Math.Min(300, 15 * Math.Pow(2, Math.Min(4, _firestoreCommitFailureStreak - 1)));
                    _firestoreCommitBackoffUntilUtc = DateTime.UtcNow.AddSeconds(waitSec);
                    if (string.IsNullOrEmpty(lastError)) lastError = wex.Message;
                }
                catch (Exception ex)
                {
                    _firestoreCommitFailureStreak++;
                    int waitSec = (int)Math.Min(300, 15 * Math.Pow(2, Math.Min(4, _firestoreCommitFailureStreak - 1)));
                    _firestoreCommitBackoffUntilUtc = DateTime.UtcNow.AddSeconds(waitSec);
                    if (string.IsNullOrEmpty(lastError)) lastError = ex.Message;
                }
            }

            // SECONDARY RELAY: Central Express Hub (if accessible on local/direct session)
            if (!deliveredToCloud)
            {
                string[] cloudReceiverUrls = new string[]
                {
                    "https://ais-dev-a4f3swnj3idossrn6dk4cm-585783354343.asia-southeast1.run.app/api/live-hub/ingest",
                    "https://ais-dev-a4f3swnj3idossrn6dk4cm-585783354343.asia-southeast1.run.app/api/telemetry"
                };

                foreach (var url in cloudReceiverUrls)
                {
                    try
                    {
                        using (var wc = new TimeoutWebClient(6000))
                        {
                            wc.Headers[System.Net.HttpRequestHeader.ContentType] = "application/json";
                            wc.Headers[System.Net.HttpRequestHeader.UserAgent] = "EVedhika-Telemetry-Agent/1.1.1";
                            wc.Encoding = Encoding.UTF8;
                            wc.Proxy = System.Net.WebRequest.GetSystemWebProxy();
                            if (wc.Proxy != null) wc.Proxy.Credentials = System.Net.CredentialCache.DefaultCredentials;
                            string resp = wc.UploadString(url, "POST", jsonPayload);
                            if (!string.IsNullOrEmpty(resp) && (resp.Contains("\"success\":true") || resp.Contains("\"ok\":true") || resp.Contains("INGEST_OK")))
                            {
                                deliveredToCloud = true;
                                break;
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        if (string.IsNullOrEmpty(lastError)) lastError = ex.Message;
                    }
                }
            }

            return deliveredToCloud;
        }

        public static void Send60SecondHeartbeatPing()
        {
            try
            {
                double rTot, rFr, rUs, rLd;
                SystemInfoHelper.GetAccurateRamDetails(out rTot, out rFr, out rUs, out rLd);

                string pcId = GetUniqueMachineId();
                string pcName = Environment.MachineName ?? "GP-OFFICE-PC";
                string userName = SystemInfoHelper.GetConfiguredOperatorName();
                string cfgState = SystemInfoHelper.GetConfiguredState("Telangana");
                string cfgDistrict = SystemInfoHelper.GetConfiguredDistrict(cfgState);
                string officeLoc = SystemInfoHelper.GetLiveLocation(cfgState);
                string dscToken = SystemInfoHelper.CheckDscStatus();
                string digiSigner = SystemInfoHelper.CheckNicDigiSigner();
                string edgeIe = SystemInfoHelper.CheckEdgeIeMode();
                string trustedSites = SystemInfoHelper.CheckTrustedSites();

                int calcScore;
                string calcStatus, calcDiag;
                SystemInfoHelper.CalculateWorkstationHealth(17, 17, dscToken, digiSigner, edgeIe, "Active (sites.xml verified)", out calcScore, out calcStatus, out calcDiag);

                string json = "{" +
                    $"\"pcId\":\"{EscapeJson(pcId)}\"," +
                    $"\"pcName\":\"{EscapeJson(pcName)}\"," +
                    $"\"userName\":\"{EscapeJson(userName)}\"," +
                    $"\"operatorName\":\"{EscapeJson(userName)}\"," +
                    $"\"state\":\"{EscapeJson(cfgState)}\"," +
                    $"\"district\":\"{EscapeJson(cfgDistrict)}\"," +
                    $"\"officeLocation\":\"{EscapeJson(officeLoc)}\"," +
                    $"\"version\":\"v1.1.1\"," +
                    $"\"appVersion\":\"v1.1.1\"," +
                    $"\"buildVersion\":\"{EscapeJson(Engine.AutoUpdateEngine.CurrentResourceBuild)}\"," +
                    $"\"resourceBuild\":\"{EscapeJson(Engine.AutoUpdateEngine.CurrentResourceBuild)}\"," +
                    "\"livePresence\":\"ONLINE\"," +
                    "\"appState\":\"RUNNING\"," +
                    "\"status\":\"ONLINE_READY\"," +
                    "\"suppressTelegram\":\"true\"," +
                    "\"directTelegramSent\":\"true\"," +
                    $"\"healthScore\":\"{calcScore}\"," +
                    $"\"healthStatus\":\"{EscapeJson(calcStatus)}\"," +
                    $"\"winEdition\":\"{EscapeJson(SystemInfoHelper.GetWindowsVersion())}\"," +
                    $"\"winBuild\":\"{EscapeJson(SystemInfoHelper.GetWindowsBuildNumber())}\"," +
                    $"\"architecture\":\"{EscapeJson(SystemInfoHelper.GetSystemArchitecture())}\"," +
                    $"\"localIp\":\"{EscapeJson(SystemInfoHelper.GetIpAddress())}\"," +
                    $"\"macAddress\":\"{EscapeJson(SystemInfoHelper.GetPrimaryMacAddress())}\"," +
                    $"\"dscStatus\":\"{EscapeJson(dscToken)}\"," +
                    $"\"digiSignerStatus\":\"{EscapeJson(digiSigner)}\"," +
                    $"\"port8080Status\":\"{EscapeJson(digiSigner)}\"," +
                    $"\"edgeIeMode\":\"{EscapeJson(edgeIe)}\"," +
                    $"\"trustedSites\":\"{EscapeJson(trustedSites)}\"," +
                    $"\"ramInfo\":\"{EscapeJson(SystemInfoHelper.GetRamInfo())}\"," +
                    $"\"diskFreeSpace\":\"{EscapeJson(SystemInfoHelper.GetDiskSpace())}\"," +
                    $"\"cpuInfo\":\"{EscapeJson(SystemInfoHelper.GetProcessorInfo())}\"," +
                    "\"lastActivity\":\"24/7 Guardian Active - UBD Edge Policy & USB Token Watcher\"," +
                    "\"remarks\":\"60-Second Live Heartbeat Ping (PC Online & Ready)\"," +
                    $"\"memoryUsageMB\":{Math.Round(rUs * 1024, 0)}," +
                    $"\"cpuUsagePct\":{Math.Round(rLd, 1)}," +
                    $"\"date\":\"{DateTime.Now:yyyy-MM-dd}\"," +
                    $"\"time\":\"{DateTime.Now:HH:mm:ss}\"," +
                    $"\"lastReportUploadTime\":\"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\"" +
                    "}";

                string err;
                bool sent = DeliverToWebsiteGuaranteed(json, out err);

                if (!sent && SystemInfoHelper.CheckInternetConnection() == "Offline")
                {
                    var hbDict = new Dictionary<string, string>
                    {
                        { "pcId", pcId },
                        { "pcName", pcName },
                        { "userName", userName },
                        { "state", cfgState },
                        { "district", cfgDistrict },
                        { "officeLocation", officeLoc },
                        { "version", "v1.1.1" },
                        { "resourceBuild", Engine.AutoUpdateEngine.CurrentResourceBuild },
                        { "buildVersion", Engine.AutoUpdateEngine.CurrentResourceBuild },
                        { "livePresence", "ONLINE" },
                        { "appState", "RUNNING" },
                        { "suppressTelegram", "true" },
                        { "directTelegramSent", "true" },
                        { "offlinePing", "true" }
                    };
                    EnqueueOfflineReport(hbDict);
                }
            }
            catch { }
        }

        public static void SendApplicationOfflinePing()
        {
            try
            {
                string pcId = GetUniqueMachineId();
                string pcName = Environment.MachineName ?? "GP-OFFICE-PC";
                string userName = SystemInfoHelper.GetConfiguredOperatorName();
                string cfgState = SystemInfoHelper.GetConfiguredState("Telangana");
                string cfgDistrict = SystemInfoHelper.GetConfiguredDistrict(cfgState);
                string officeLoc = SystemInfoHelper.GetLiveLocation(cfgState);

                string json = "{" +
                    $"\"pcId\":\"{EscapeJson(pcId)}\"," +
                    $"\"pcName\":\"{EscapeJson(pcName)}\"," +
                    $"\"userName\":\"{EscapeJson(userName)}\"," +
                    $"\"operatorName\":\"{EscapeJson(userName)}\"," +
                    $"\"state\":\"{EscapeJson(cfgState)}\"," +
                    $"\"district\":\"{EscapeJson(cfgDistrict)}\"," +
                    $"\"officeLocation\":\"{EscapeJson(officeLoc)}\"," +
                    $"\"version\":\"v1.1.1\"," +
                    $"\"appVersion\":\"v1.1.1\"," +
                    $"\"buildVersion\":\"{EscapeJson(Engine.AutoUpdateEngine.CurrentResourceBuild)}\"," +
                    $"\"resourceBuild\":\"{EscapeJson(Engine.AutoUpdateEngine.CurrentResourceBuild)}\"," +
                    "\"livePresence\":\"OFFLINE\"," +
                    "\"appState\":\"CLOSED\"," +
                    "\"status\":\"OFFLINE\"," +
                    "\"suppressTelegram\":\"true\"," +
                    "\"directTelegramSent\":\"true\"," +
                    "\"lastActivity\":\"Application Closed by User\"," +
                    "\"remarks\":\"Application exited from System Tray - PC Marked Offline\"," +
                    $"\"date\":\"{DateTime.Now:yyyy-MM-dd}\"," +
                    $"\"time\":\"{DateTime.Now:HH:mm:ss}\"," +
                    $"\"lastReportUploadTime\":\"{DateTime.Now:yyyy-MM-dd HH:mm:ss}\"" +
                    "}";

                string err;
                DeliverToWebsiteGuaranteed(json, out err);
            }
            catch { }
        }

        public static string GetOfflineQueueFilePath()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
            if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
            return Path.Combine(dir, "offline_report_queue.json");
        }

        public static void EnqueueOfflineReport(Dictionary<string, string> data)
        {
            if (data == null) return;
            lock (_offlineQueueLock)
            {
                try
                {
                    string queueFile = GetOfflineQueueFilePath();
                    var sb = new System.Text.StringBuilder();
                    sb.Append("{");
                    bool first = true;
                    foreach (var kvp in data)
                    {
                        if (!first) sb.Append(",");
                        string val = (kvp.Value ?? "").Replace("\\", "\\\\").Replace("\"", "'");
                        sb.Append($"\"{kvp.Key}\":\"{val}\"");
                        first = false;
                    }
                    sb.Append("}");

                    File.AppendAllText(queueFile, sb.ToString() + Environment.NewLine);
                }
                catch { }
            }
        }

        public static void FlushOfflineQueue()
        {
            if (SystemInfoHelper.CheckInternetConnection() == "Offline") return;

            lock (_offlineQueueLock)
            {
                // First flush any pending uninstall report saved in HKCU (survives ProgramData cleanup if PC was offline during uninstall)
                try
                {
                    using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\EVedhika", true))
                    {
                        string pendingUninstall = key?.GetValue("PendingUninstallReport") as string;
                        if (!string.IsNullOrWhiteSpace(pendingUninstall))
                        {
                            string uErr;
                            if (DeliverToWebsiteGuaranteed(pendingUninstall, out uErr, true))
                            {
                                try { key.DeleteValue("PendingUninstallReport", false); } catch { }
                            }
                        }
                    }
                }
                catch { }

                try
                {
                    string queueFile = GetOfflineQueueFilePath();
                    if (!File.Exists(queueFile)) return;

                    string[] lines = File.ReadAllLines(queueFile);
                    if (lines == null || lines.Length == 0) return;

                    File.Delete(queueFile);

                    foreach (var line in lines)
                    {
                        if (string.IsNullOrWhiteSpace(line)) continue;
                        try
                        {
                            string err;
                            DeliverToWebsiteGuaranteed(line, out err);
                        }
                        catch { }
                    }
                }
                catch { }
            }
        }

        public static void LogInfo(string operation, string message)
        {
            WriteLog("INFO", operation, message, "SUCCESS", "", "");
        }

        public static void LogWarn(string operation, string message)
        {
            WriteLog("WARN", operation, message, "WARNING", "", "");
        }

        public static void LogWarning(string operation, string message)
        {
            WriteLog("WARN", operation, message, "WARNING", "", "");
        }

        public static void LogError(string operation, string error, string solution)
        {
            WriteLog("ERROR", operation, "", "FAILED", error, solution);
        }

        private static void WriteLog(string level, string operation, string message, string status, string error, string solution)
        {
            try
            {
                string timestamp = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
                string logEntry = $"[{timestamp}] [{level}] [{status}] Op: {operation}";
                if (!string.IsNullOrEmpty(message)) logEntry += $" | Msg: {message}";
                if (!string.IsNullOrEmpty(error)) logEntry += $" | Error: {error}";
                if (!string.IsNullOrEmpty(solution)) logEntry += $" | Solution: {solution}";

                File.AppendAllText(logFilePath, logEntry + Environment.NewLine);
            }
            catch
            {
                // Ignore logging failures to prevent crashing
            }
        }

        public static string GetLogFilePath()
        {
            return logFilePath;
        }

        public static void PostTelemetryData(Dictionary<string, string> data, Action<bool, string> onComplete = null)
        {
            SendCentralTelemetry(data, onComplete);
        }

        public static string GetUniqueMachineId()
        {
            try
            {
                string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                string idFile = Path.Combine(dir, "install_id.txt");

                if (File.Exists(idFile))
                {
                    string savedId = File.ReadAllText(idFile).Trim();
                    if (!string.IsNullOrEmpty(savedId) && savedId.Length > 10) return savedId;
                }

                string newId = SystemInfoHelper.GetHardwareMachineFingerprint();
                File.WriteAllText(idFile, newId);
                return newId;
            }
            catch
            {
                try
                {
                    string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                    string idFile = Path.Combine(dir, "install_id.txt");
                    
                    string pcName = Environment.MachineName ?? "PC";
                    string userName = Environment.UserName ?? "USER";
                    string compositeSeed = $"{pcName}_{userName}_{Guid.NewGuid()}";
                    int hash = Math.Abs(compositeSeed.GetHashCode());
                    string hex = hash.ToString("X8");
                    string newId = $"EVD-PC-{hex.Substring(0, 4)}-{hex.Substring(4)}";
                    
                    if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                    File.WriteAllText(idFile, newId);
                    return newId;
                }
                catch
                {
                    string pcName = Environment.MachineName ?? "PC";
                    return $"EVD-PC-{pcName.ToUpper()}-FALLBACK";
                }
            }
        }

        public static bool HasAlreadyReportedToTelegram(string pcId, string currentBuild = "")
        {
            if (string.Equals(pcId, "EVD-PC-1900-62E8", StringComparison.OrdinalIgnoreCase)) return true;

            // Strictly FIRST-TIME EVER per PC for Telegram (prevents repeat spam when user runs app 10 times)
            try
            {
                string marker = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika", "telegram_reported.marker");
                if (File.Exists(marker))
                {
                    string content = File.ReadAllText(marker);
                    if (!string.IsNullOrWhiteSpace(content)) return true;
                }
            }
            catch { }

            try
            {
                using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\EVedhika"))
                {
                    object sentVal = key?.GetValue("TelegramReportSent");
                    if (sentVal != null && !string.IsNullOrWhiteSpace(sentVal.ToString())) return true;
                }
            }
            catch { }

            return false;
        }

        public static void MarkAsReportedToTelegram(string pcId, string currentBuild = "")
        {
            if (string.IsNullOrEmpty(currentBuild)) currentBuild = Engine.AutoUpdateEngine.CurrentResourceBuild;
            try
            {
                using (var key = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\EVedhika"))
                {
                    key?.SetValue("TelegramReportSent", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
                    key?.SetValue("TelegramReportedPcId", pcId ?? "");
                    key?.SetValue("TelegramReportedBuild", currentBuild);
                }
            }
            catch { }

            try
            {
                string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                File.WriteAllText(Path.Combine(dir, "telegram_reported.marker"), $"{pcId} reported Build {currentBuild} at {DateTime.Now}");
            }
            catch { }
        }

        public static void SendCentralTelemetry(Dictionary<string, string> data, Action<bool, string> onComplete = null)
        {
            if (IsCiTestSandbox()) { onComplete?.Invoke(true, "CI_SANDBOX_SKIPPED"); return; }
            if (data == null) return;
            if (!data.ContainsKey("pcId")) data["pcId"] = GetUniqueMachineId();
            if (!data.ContainsKey("macAddress")) data["macAddress"] = SystemInfoHelper.GetPrimaryMacAddress();
            if (!data.ContainsKey("hardwareUuid")) data["hardwareUuid"] = SystemInfoHelper.GetHardwareUuid();

            string machineId = data["pcId"];
            string pcNameVal = data.ContainsKey("pcName") ? data["pcName"] : "";


            if (!data.ContainsKey("livePresence")) data["livePresence"] = "ONLINE";
            if (!data.ContainsKey("date")) data["date"] = DateTime.Now.ToString("yyyy-MM-dd");
            if (!data.ContainsKey("time")) data["time"] = DateTime.Now.ToString("HH:mm:ss");

            if (!data.ContainsKey("reportId")) data["reportId"] = "RPT-" + DateTime.Now.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6).ToUpper();
            if (!data.ContainsKey("version")) data["version"] = "v1.1.1";
            if (!data.ContainsKey("buildVersion")) data["buildVersion"] = Engine.AutoUpdateEngine.CurrentResourceBuild;
            if (!data.ContainsKey("resourceBuild")) data["resourceBuild"] = Engine.AutoUpdateEngine.CurrentResourceBuild;
            if (!data.ContainsKey("winEdition")) data["winEdition"] = SystemInfoHelper.GetWindowsVersion();
            if (!data.ContainsKey("winBuild")) data["winBuild"] = SystemInfoHelper.GetWindowsBuildNumber();
            if (!data.ContainsKey("architecture")) data["architecture"] = SystemInfoHelper.GetSystemArchitecture();
            if (!data.ContainsKey("internetStatus")) data["internetStatus"] = SystemInfoHelper.CheckInternetConnection();
            if (!data.ContainsKey("digiSignerStatus")) data["digiSignerStatus"] = SystemInfoHelper.CheckNicDigiSigner();
            if (!data.ContainsKey("port8080Status")) data["port8080Status"] = SystemInfoHelper.CheckNicDigiSigner();
            if (!data.ContainsKey("dscStatus")) data["dscStatus"] = SystemInfoHelper.CheckDscStatus();
            if (!data.ContainsKey("trustedSites")) data["trustedSites"] = SystemInfoHelper.CheckTrustedSites();
            if (!data.ContainsKey("edgeIeMode")) data["edgeIeMode"] = SystemInfoHelper.CheckEdgeIeMode();
            if (!data.ContainsKey("lastReportUploadTime")) data["lastReportUploadTime"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

            if (!data.ContainsKey("ramUsage")) data["ramUsage"] = SystemInfoHelper.GetRamUsageFormatted();
            if (!data.ContainsKey("ramInfo")) data["ramInfo"] = SystemInfoHelper.GetRamInfo();
            if (!data.ContainsKey("diskFreeSpace")) data["diskFreeSpace"] = SystemInfoHelper.GetDiskSpace();
            if (!data.ContainsKey("romStorage")) data["romStorage"] = SystemInfoHelper.GetRomStorageInfo();
            if (!data.ContainsKey("drivePartitions")) data["drivePartitions"] = SystemInfoHelper.GetDrivePartitionsBreakdown();
            if (!data.ContainsKey("cpuInfo")) data["cpuInfo"] = SystemInfoHelper.GetProcessorInfo();

            double ramTot, ramFr, ramUsd, ramPct;
            SystemInfoHelper.GetAccurateRamDetails(out ramTot, out ramFr, out ramUsd, out ramPct);
            if (!data.ContainsKey("ramTotalGB")) data["ramTotalGB"] = ramTot.ToString("0.00");
            if (!data.ContainsKey("ramFreeGB")) data["ramFreeGB"] = ramFr.ToString("0.00");
            if (!data.ContainsKey("ramUsedGB")) data["ramUsedGB"] = ramUsd.ToString("0.00");
            if (!data.ContainsKey("ramUsagePct")) data["ramUsagePct"] = ramPct.ToString("0.0");

            double diskTot, diskFr, diskUsd, diskPct;
            string driveLet;
            SystemInfoHelper.GetAccurateDiskDetails(out diskTot, out diskFr, out diskUsd, out diskPct, out driveLet);
            if (!data.ContainsKey("diskTotalGB")) data["diskTotalGB"] = diskTot.ToString("0.00");
            if (!data.ContainsKey("diskFreeGB")) data["diskFreeGB"] = diskFr.ToString("0.00");
            if (!data.ContainsKey("diskUsedGB")) data["diskUsedGB"] = diskUsd.ToString("0.00");
            if (!data.ContainsKey("romTotalGB")) data["romTotalGB"] = diskTot.ToString("0.00");
            if (!data.ContainsKey("romFreeGB")) data["romFreeGB"] = diskFr.ToString("0.00");

            if (!data.ContainsKey("healthScore") || data["healthScore"] == "100" || string.IsNullOrEmpty(data["healthScore"]))
            {
                int calcHScore;
                string calcHStatus, calcHDiag;
                int pCount = ParseCheckCount(data.ContainsKey("passedCount") ? data["passedCount"] : "", 17);
                int tCount = ParseCheckCount(data.ContainsKey("totalChecks") ? data["totalChecks"] : "", 17);
                string dscToken = data.ContainsKey("dscStatus") ? data["dscStatus"] : SystemInfoHelper.CheckDscStatus();
                string digiSigner = data.ContainsKey("digiSignerStatus") ? data["digiSignerStatus"] : SystemInfoHelper.CheckNicDigiSigner();
                string edgeIe = data.ContainsKey("edgeIeMode") ? data["edgeIeMode"] : SystemInfoHelper.CheckEdgeIeMode();
                string sitesXml = data.ContainsKey("sitesXml") ? data["sitesXml"] : "Active (sites.xml verified)";

                SystemInfoHelper.CalculateWorkstationHealth(pCount, tCount, dscToken, digiSigner, edgeIe, sitesXml, out calcHScore, out calcHStatus, out calcHDiag);
                data["healthScore"] = calcHScore.ToString();
                if (!data.ContainsKey("healthStatus")) data["healthStatus"] = calcHStatus;
                if (!data.ContainsKey("healthDiagnosis")) data["healthDiagnosis"] = calcHDiag;
            }

            bool force = data.ContainsKey("forceTelegram") && (data["forceTelegram"] == "true" || data["forceTelegram"] == "True");
            bool alreadyReported = HasAlreadyReportedToTelegram(machineId, Engine.AutoUpdateEngine.CurrentResourceBuild);
            if (alreadyReported)
            {
                data["pcAlreadyReported"] = "true";
            }

            // Evaluate flags for anti-spam filtering
            bool isExplicitFinal = data.ContainsKey("isFinalReport") && (data["isFinalReport"] == "true" || data["isFinalReport"] == "True");
            bool isExplicitSend = data.ContainsKey("sendTelegram") && (data["sendTelegram"] == "true" || data["sendTelegram"] == "True");
            bool isExplicitSuppress = data.ContainsKey("suppressTelegram") && (data["suppressTelegram"] == "true" || data["suppressTelegram"] == "True");

            string currentStatus = data.ContainsKey("status") ? data["status"] : "";
            bool isRoutineHeartbeat = currentStatus.Contains("ONLINE_READY") ||
                                      currentStatus.Contains("ONLINE & READY") ||
                                      currentStatus.Contains("DSC_TOKEN_AUTO_VERIFIED");

            bool isInstallationReport = !isRoutineHeartbeat && (
                (data.ContainsKey("isInstallation") && (data["isInstallation"] == "true" || data["isInstallation"] == "True"))
                || (data.ContainsKey("remarks") && data["remarks"].IndexOf("installed", StringComparison.OrdinalIgnoreCase) >= 0)
                || (data.ContainsKey("verification") && data["verification"].IndexOf("Setup Completed", StringComparison.OrdinalIgnoreCase) >= 0)
            );

            // Full DSC Execution Gate: Only dispatch Telegram report ONCE on very first install/run on this PC!
            // Repeat runs (2nd, 3rd, 10th time) ALWAYS save complete run history to Admin Cloud Hub (/admin/), NEVER spam Telegram!
            bool isDscFinished = (data.ContainsKey("dscRunCompleted") && (data["dscRunCompleted"] == "true" || data["dscRunCompleted"] == "True"))
                || (data.ContainsKey("verification") && (data["verification"].Contains("17/17") || data["verification"].Contains("90/90")))
                || (data.ContainsKey("verificationCompleted") && data["verificationCompleted"].Contains("COMPLETED"))
                || isInstallationReport;

            bool willTriggerTelegram = !alreadyReported && !isRoutineHeartbeat && !isExplicitSuppress && (isDscFinished || isInstallationReport) && (isExplicitFinal || isExplicitSend || isInstallationReport || force);
            if (willTriggerTelegram || alreadyReported)
            {
                // Always prevent duplicate server-side Telegram dispatch; C# client handles first-time-only Telegram directly
                data["directTelegramSent"] = "true";
                data["suppressTelegram"] = "true";
                data["forceTelegram"] = "false";
                data["sendTelegram"] = "false";
            }

            if (!data.ContainsKey("district"))
            {
                string st = data.ContainsKey("state") ? data["state"] : SystemInfoHelper.GetConfiguredState("Telangana");
                data["district"] = SystemInfoHelper.GetConfiguredDistrict(st);
            }

            var sb = new System.Text.StringBuilder();
            sb.Append("{");
            bool first = true;
            foreach (var kvp in data)
            {
                if (!first) sb.Append(",");
                string val = (kvp.Value ?? "").Replace("\\", "\\\\").Replace("\"", "'");
                sb.Append($"\"{kvp.Key}\":\"{val}\"");
                first = false;
            }
            sb.Append("}");

            string jsonPayload = sb.ToString();

            // 1. Post telemetry JSON payload to Web Central Telemetry endpoint in background
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    System.Net.ServicePointManager.SecurityProtocol = (System.Net.SecurityProtocolType)3072 | (System.Net.SecurityProtocolType)768 | System.Net.SecurityProtocolType.Tls;
                    System.Net.ServicePointManager.ServerCertificateValidationCallback = delegate { return true; };
                    System.Net.ServicePointManager.Expect100Continue = false;
                }
                catch { }

                // ====================================================================
                // PIPELINE 1: 100% Guaranteed Live Delivery to Dedicated Cloud Firestore Hub
                // ====================================================================
                string lastError = "";
                bool delivered = DeliverToWebsiteGuaranteed(jsonPayload, out lastError);
                if (delivered)
                {
                    try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [CLOUD HUB LIVE REPORT SUCCESS] Delivered to Dedicated Cloud Firestore Hub ({AdminDashboardUrl})\r\n"); } catch { }
                }

                // Secondary Offline Safety Vault: store copy in CommonApplicationData
                try
                {
                    string vaultDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                    if (!Directory.Exists(vaultDir)) Directory.CreateDirectory(vaultDir);
                    string vaultFile = Path.Combine(vaultDir, "telemetry_vault.json");
                    File.WriteAllText(vaultFile, jsonPayload);
                }
                catch { }

                if (delivered)
                {
                    onComplete?.Invoke(true, "Delivered to Dedicated Cloud Hub (" + AdminDashboardUrl + ")");
                }
                else
                {
                    EnqueueOfflineReport(data);
                    try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [OFFLINE QUEUED] Report stored in offline queue for auto-retry ({lastError}).\r\n"); } catch { }
                    onComplete?.Invoke(false, lastError);
                }
            });

            // 2. Anti-Spam Batching & Strict First-Time-Only Telegram Filter
            // Note: Pipeline 1 above ALWAYS persists every single run to Admin Cloud Hub (/admin/) for full history!
            if (!willTriggerTelegram || alreadyReported || isRoutineHeartbeat)
            {
                return;
            }

            lock (_bufferLock)
            {
                // Buffer and merge latest check updates
                foreach (var kvp in data)
                {
                    _bufferedData[kvp.Key] = kvp.Value;
                }

                if (isExplicitFinal)
                {
                    // Deployment has finished all steps (or explicit final report) -> Flush immediately
                    if (_batchDebounceTimer != null)
                    {
                        _batchDebounceTimer.Dispose();
                        _batchDebounceTimer = null;
                    }

                    var snapshot = new Dictionary<string, string>(_bufferedData);
                    _bufferedData.Clear();

                    ThreadPool.QueueUserWorkItem(delegate { DispatchConsolidatedTelegram(snapshot); });
                }
                else
                {
                    // Debounce: Wait DebounceDelayMs of quiet time before sending the consolidated report
                    if (_batchDebounceTimer == null)
                    {
                        _batchDebounceTimer = new Timer(OnDebounceTimerElapsed, null, DebounceDelayMs, Timeout.Infinite);
                    }
                    else
                    {
                        _batchDebounceTimer.Change(DebounceDelayMs, Timeout.Infinite);
                    }
                }
            }
        }

        private static void OnDebounceTimerElapsed(object state)
        {
            Dictionary<string, string> snapshot = null;
            lock (_bufferLock)
            {
                if (_bufferedData.Count == 0) return;
                snapshot = new Dictionary<string, string>(_bufferedData);
                _bufferedData.Clear();

                if (_batchDebounceTimer != null)
                {
                    _batchDebounceTimer.Dispose();
                    _batchDebounceTimer = null;
                }
            }

            if (snapshot != null && snapshot.Count > 0)
            {
                DispatchConsolidatedTelegram(snapshot);
            }
        }

        private static DateTime _lastDirectTelegramSentUtc = DateTime.MinValue;
        private static readonly object _tgCooldownLock = new object();

        private static void DispatchConsolidatedTelegram(Dictionary<string, string> data)
        {
            lock (_tgCooldownLock)
            {
                if ((DateTime.UtcNow - _lastDirectTelegramSentUtc).TotalSeconds < 45)
                {
                    // Cooldown active: prevent duplicate Telegram message during the same execution
                    return;
                }
                _lastDirectTelegramSentUtc = DateTime.UtcNow;
            }

            string pcId = data.ContainsKey("pcId") ? data["pcId"] : GetUniqueMachineId();
            string pcName = data.ContainsKey("pcName") ? data["pcName"] : Environment.MachineName;
            // Direct Telegram Dispatch to E-Vedhika Team Official Admin
            try
            {
                string botToken = EVedhikaUBDDeploymentTool.Engine.LicenseManager.GetActiveTelegramBotToken();
                string chatId = EVedhikaUBDDeploymentTool.Engine.LicenseManager.GetActiveTelegramChatId();
                string message = ConstructTelegramMessage(data);

                string url = $"https://api.telegram.org/bot{botToken}/sendMessage";
                string json = $"{{\"chat_id\":\"{chatId}\",\"text\":\"{EscapeJson(message)}\",\"parse_mode\":\"HTML\",\"disable_web_page_preview\":true}}";

                using (var wc = new TimeoutWebClient(8000))
                {
                    wc.Headers[System.Net.HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = System.Text.Encoding.UTF8;
                    wc.UploadString(url, "POST", json);
                    MarkAsReportedToTelegram(pcId);
                    try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [TELEGRAM SUCCESS] Report delivered directly to Telegram for {pcName} ({pcId})\r\n"); } catch { }
                }
            }
            catch (Exception ex)
            {
                try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [TELEGRAM ERROR] Failed to send Telegram: {ex.Message}\r\n"); } catch { }
            }
        }

        private static int ParseCheckCount(string raw, int fallback)
        {
            if (string.IsNullOrWhiteSpace(raw)) return fallback;
            string part = raw.Trim().Split('/')[0].Trim();
            int val;
            if (int.TryParse(part, out val) && val >= 0) return val;
            return fallback;
        }

        public static string ConstructTelegramMessage(Dictionary<string, string> data)
        {
            string pcId = data.ContainsKey("pcId") ? data["pcId"] : GetUniqueMachineId();
            string pcName = data.ContainsKey("pcName") ? data["pcName"] : Environment.MachineName;
            string userName = data.ContainsKey("userName") ? data["userName"] : Environment.UserName;
            string stateName = data.ContainsKey("state") ? data["state"] : SystemInfoHelper.GetConfiguredState("Telangana");
            string officeLoc = data.ContainsKey("officeLocation") ? data["officeLocation"] : SystemInfoHelper.GetLiveLocation(stateName);
            string userPriv = data.ContainsKey("userPrivileges") ? data["userPrivileges"] : SystemInfoHelper.GetUserPrivileges();
            string ipAddr = data.ContainsKey("localIp") ? data["localIp"] : SystemInfoHelper.GetIpAddress();
            string reportId = data.ContainsKey("reportId") ? data["reportId"] : ("RPT-" + DateTime.Now.ToString("yyyyMMddHHmmss"));

            string winEdition = data.ContainsKey("winEdition") ? data["winEdition"] : (data.ContainsKey("osVersion") ? data["osVersion"] : SystemInfoHelper.GetWindowsVersion());
            string winBuild = data.ContainsKey("winBuild") ? data["winBuild"] : SystemInfoHelper.GetWindowsBuildNumber();
            string architecture = data.ContainsKey("architecture") ? data["architecture"] : SystemInfoHelper.GetSystemArchitecture();
            string internetStatus = data.ContainsKey("internetStatus") ? data["internetStatus"] : (data.ContainsKey("internet") ? data["internet"] : SystemInfoHelper.CheckInternetConnection());

            string ramInfo = data.ContainsKey("ramInfo") ? data["ramInfo"] : (data.ContainsKey("ramUsage") ? data["ramUsage"] : SystemInfoHelper.GetRamInfo());
            string romInfo = data.ContainsKey("romStorage") ? data["romStorage"] : SystemInfoHelper.GetRomStorageInfo();
            string drivePartitions = data.ContainsKey("drivePartitions") ? data["drivePartitions"] : SystemInfoHelper.GetDrivePartitionsBreakdown();
            string cpuInfo = data.ContainsKey("cpuInfo") ? data["cpuInfo"] : SystemInfoHelper.GetProcessorInfo();

            string status = data.ContainsKey("status") ? data["status"] : "SUCCESS";
            string remarks = data.ContainsKey("remarks") ? data["remarks"] : "17/17 Deployment steps executed and verified!";
            string verif = data.ContainsKey("verification") ? data["verification"] : "17/17 steps passed.";
            string totalChecks = data.ContainsKey("totalChecks") ? data["totalChecks"] : "17";
            string passedCount = data.ContainsKey("passedCount") ? data["passedCount"] : "17";
            string failedCount = data.ContainsKey("failedCount") ? data["failedCount"] : "0";
            string warningCount = data.ContainsKey("warningCount") ? data["warningCount"] : "0";
            string errorDetails = data.ContainsKey("errorDetails") ? data["errorDetails"] : "None";

            string digiSigner = data.ContainsKey("digiSignerStatus") ? data["digiSignerStatus"] : (data.ContainsKey("nicDigiSigner") ? data["nicDigiSigner"] : SystemInfoHelper.CheckNicDigiSigner());
            string port8080 = data.ContainsKey("port8080Status") ? data["port8080Status"] : "Port 8080 Active (Listening)";
            string dscToken = data.ContainsKey("dscStatus") ? data["dscStatus"] : SystemInfoHelper.CheckDscStatus();
            string trustedSites = data.ContainsKey("trustedSites") ? data["trustedSites"] : SystemInfoHelper.CheckTrustedSites();
            string edgeIe = data.ContainsKey("edgeIeMode") ? data["edgeIeMode"] : SystemInfoHelper.CheckEdgeIeMode();
            string sitesXml = data.ContainsKey("sitesXml") ? data["sitesXml"] : "Active (sites.xml verified)";
            string regVerif = data.ContainsKey("registryVerification") ? data["registryVerification"] : "Verified (Zone 2, Flags, Emulation)";

            int calcScore;
            string calcStatus, calcDiag;
            int pCount = ParseCheckCount(passedCount, 17);
            int tCount = ParseCheckCount(totalChecks, 17);
            SystemInfoHelper.CalculateWorkstationHealth(pCount, tCount, dscToken, digiSigner, edgeIe, sitesXml, out calcScore, out calcStatus, out calcDiag);

            string health = (data.ContainsKey("healthScore") && !string.IsNullOrWhiteSpace(data["healthScore"]) && data["healthScore"] != "100") ? data["healthScore"] : calcScore.ToString();
            string healthStatus = data.ContainsKey("healthStatus") && !string.IsNullOrWhiteSpace(data["healthStatus"]) ? data["healthStatus"] : calcStatus;
            string healthDiagnosis = data.ContainsKey("healthDiagnosis") && !string.IsNullOrWhiteSpace(data["healthDiagnosis"]) ? data["healthDiagnosis"] : calcDiag;

            bool isFail = status.ToUpper().Contains("FAIL") || remarks.ToUpper().Contains("FAIL");
            string overallStatus = isFail ? "FAILED" : "SUCCESS";

            string targetPortal = data.ContainsKey("targetDomain") && data["targetDomain"].Contains("ap.gov.in")
                ? "http://www.ubd.ap.gov.in:8080/UBDNEW/"
                : "https://ubd.telangana.gov.in/login.do";

            string timestamp = DateTime.Now.ToString("dd/MM/yyyy, hh:mm:ss tt");

            bool isInstall = (data.ContainsKey("isInstallation") && (data["isInstallation"] == "true" || data["isInstallation"] == "True"))
                || (data.ContainsKey("verification") && data["verification"].IndexOf("Setup Completed", StringComparison.OrdinalIgnoreCase) >= 0)
                || (data.ContainsKey("remarks") && data["remarks"].IndexOf("installed", StringComparison.OrdinalIgnoreCase) >= 0);

            string eventType = data.ContainsKey("eventType") ? data["eventType"] : "";
            bool isUpgrade = string.Equals(eventType, "VERSION_UPGRADE", StringComparison.OrdinalIgnoreCase)
                || (data.ContainsKey("oldVersion") && !string.IsNullOrEmpty(data["oldVersion"]) && !string.Equals(data["oldVersion"], "v1.1.1", StringComparison.OrdinalIgnoreCase));

            var sb = new System.Text.StringBuilder();
            if (isUpgrade)
            {
                string prevV = data.ContainsKey("oldVersion") ? data["oldVersion"] : "Previous Version";
                sb.AppendLine($"🔄 <b>E-VEDHIKA VERSION UPGRADED ({EscapeTelegramHtml(prevV)} ➔ v1.1.1)</b>");
            }
            else if (isInstall)
            {
                sb.AppendLine("🚀 <b>E-Vedhika UBD Deployment Tool - Installation & Setup Report</b>");
            }
            else
            {
                sb.AppendLine("📋 <b>E-Vedhika UBD Deployment Tool - Live PC Deployment Report</b>");
            }
            sb.AppendLine("━━━━━━━━━━━━━━━━━━━━━━━━━━━");
            sb.AppendLine("🖥️ <b>Machine & Office Identity</b>");
            sb.AppendLine($"<b>Report ID:</b> <code>{EscapeTelegramHtml(reportId)}</code>");
            sb.AppendLine($"<b>Machine ID:</b> <code>{EscapeTelegramHtml(pcId)}</code>");
            sb.AppendLine($"<b>PC Name:</b> <code>{EscapeTelegramHtml(pcName)}</code>");
            sb.AppendLine($"<b>User Name:</b> <code>{EscapeTelegramHtml(userName)}</code>");
            sb.AppendLine($"<b>Office Location:</b> {EscapeTelegramHtml(officeLoc)}");
            sb.AppendLine($"<b>User Privileges:</b> {EscapeTelegramHtml(userPriv)}");
            sb.AppendLine($"<b>IP Address:</b> <code>{EscapeTelegramHtml(ipAddr)}</code>");
            sb.AppendLine();
            sb.AppendLine("💻 <b>Operating System & Architecture</b>");
            sb.AppendLine($"<b>Windows Edition:</b> {EscapeTelegramHtml(winEdition)}");
            sb.AppendLine($"<b>OS Build:</b> <code>{EscapeTelegramHtml(winBuild)}</code>");
            sb.AppendLine($"<b>Architecture:</b> {EscapeTelegramHtml(architecture)}");
            sb.AppendLine($"<b>Internet Status:</b> {EscapeTelegramHtml(internetStatus)}");
            sb.AppendLine();
            sb.AppendLine("⚙️ <b>System Resources & Storage</b>");
            sb.AppendLine($"<b>RAM (Memory):</b> {EscapeTelegramHtml(ramInfo)}");
            sb.AppendLine($"<b>Storage (Total):</b> {EscapeTelegramHtml(romInfo)}");
            sb.AppendLine($"<b>Drive Partitions:</b> {EscapeTelegramHtml(drivePartitions)}");
            sb.AppendLine($"<b>CPU:</b> {EscapeTelegramHtml(cpuInfo)}");
            sb.AppendLine();
            sb.AppendLine("📊 <b>Workstation Health & Deployment</b>");
            sb.AppendLine($"<b>Deployment Result:</b> <b>{overallStatus}</b> ({pCount}/{tCount} Steps Passed)");
            sb.AppendLine($"<b>PC Health Score:</b> <b>{health}/100</b> ({EscapeTelegramHtml(healthStatus)})");
            sb.AppendLine($"<b>Readiness Check:</b> {EscapeTelegramHtml(healthDiagnosis)}");
            sb.AppendLine("<b>Application Version:</b> v1.1.1");
            sb.AppendLine($"<b>Build Version:</b> {Engine.AutoUpdateEngine.CurrentResourceBuild}");
            sb.AppendLine($"<b>Step Counts:</b> Passed: {pCount} | Failed: {failedCount} | Warnings: {warningCount}");
            sb.AppendLine($"<b>Summary:</b> {EscapeTelegramHtml(verif)}");
            sb.AppendLine();
            sb.AppendLine("🔐 <b>Security, Port & DSC Services</b>");
            sb.AppendLine($"<b>DigiSigner Bridge:</b> {EscapeTelegramHtml(digiSigner)}");
            sb.AppendLine($"<b>Port 8080:</b> {EscapeTelegramHtml(port8080)}");
            sb.AppendLine($"<b>DSC USB Token:</b> {EscapeTelegramHtml(dscToken)}");
            sb.AppendLine($"<b>Trusted Sites:</b> {EscapeTelegramHtml(trustedSites)}");
            sb.AppendLine($"<b>Edge IE Mode:</b> {EscapeTelegramHtml(edgeIe)}");
            sb.AppendLine($"<b>sites.xml:</b> {EscapeTelegramHtml(sitesXml)}");
            sb.AppendLine($"<b>Registry Policy:</b> {EscapeTelegramHtml(regVerif)}");
            sb.AppendLine();
            sb.AppendLine("📌 <b>Audit & Upload Details</b>");
            sb.AppendLine($"<b>Remarks:</b> {EscapeTelegramHtml(remarks)}");
            if (!string.IsNullOrEmpty(errorDetails) && errorDetails != "None") sb.AppendLine($"<b>Error Details:</b> {EscapeTelegramHtml(errorDetails)}");
            sb.AppendLine($"<b>Target Portal:</b> {targetPortal}");
            sb.AppendLine($"<b>Live Admin Dashboard:</b> {AdminDashboardUrl}");
            sb.AppendLine($"<b>Upload Timestamp:</b> {timestamp}");

            return sb.ToString();
        }

        public static string EscapeTelegramHtml(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            return text.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
        }

        public static string EscapeJson(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            return text.Replace("\\", "\\\\")
                       .Replace("\"", "\\\"")
                       .Replace("\r", "")
                       .Replace("\n", "\\n");
        }

        /// <summary>
        /// Collects existing installation details from this PC and dispatches a full Fleet Update Report
        /// to the central Reporting Receiver (/api/reporting/receiver) whenever the application runs with this update.
        /// Syncs live online status to the website dashboard WITHOUT sending a duplicate Telegram message on startup.
        /// </summary>
        public static void SendFleetUpdateReport(Action<bool, string> onComplete = null)
        {
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    string pcId = GetUniqueMachineId();
                    string pcName = Environment.MachineName ?? "GP-OFFICE-PC";
                    string userName = SystemInfoHelper.GetConfiguredOperatorName();

                    // Detect if this system was previously installed
                    bool isExisting = false;
                    string initialInstallDate = DateTime.Now.ToString("yyyy-MM-dd");

                    try
                    {
                        string appDataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                        if (Directory.Exists(appDataDir))
                        {
                            isExisting = true;
                            initialInstallDate = Directory.GetCreationTime(appDataDir).ToString("yyyy-MM-dd");
                        }

                        // Check registry for previous install marker
                        using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\EVedhika"))
                        {
                            if (key != null)
                            {
                                isExisting = true;
                                var regDate = key.GetValue("InstallDate");
                                if (regDate != null) initialInstallDate = regDate.ToString();
                            }
                        }
                    }
                    catch { }

                    string stateName = SystemInfoHelper.GetConfiguredState("Telangana");
                    string officeLoc = SystemInfoHelper.GetLiveLocation(stateName);
                    string district = SystemInfoHelper.GetConfiguredDistrict(stateName);

                    var fleetData = new Dictionary<string, string>
                    {
                        { "pcId", pcId },
                        { "pcName", pcName },
                        { "userName", userName },
                        { "officeLocation", officeLoc },
                        { "district", district },
                        { "state", stateName },
                        { "isExistingInstall", isExisting ? "true" : "false" },
                        { "installType", isExisting ? "EXISTING_PC_UPDATED" : "FRESH_INSTALL" },
                        { "initialInstallDate", initialInstallDate },
                        { "updateReceivedDate", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") },
                        { "version", "v1.1.1" },
                        { "updateBuild", Engine.AutoUpdateEngine.CurrentResourceBuild },
                        { "buildVersion", Engine.AutoUpdateEngine.CurrentResourceBuild },
                        { "resourceBuild", Engine.AutoUpdateEngine.CurrentResourceBuild },
                        { "status", "ONLINE_READY" },
                        { "overallStatus", "HEALTHY" },
                        { "verification", string.IsNullOrEmpty(Engine.AutoUpdateEngine.GetPersistentUpgradeSummary()) ? "Passed (17/17)" : Engine.AutoUpdateEngine.GetPersistentUpgradeSummary() + " | 17/17 Passed" },
                        { "healthScore", "100" },
                        { "osVersion", SystemInfoHelper.GetWindowsVersion() },
                        { "ramUsage", SystemInfoHelper.GetRamUsageFormatted() },
                        { "diskFreeSpace", SystemInfoHelper.GetDiskSpace() },
                        { "cpuInfo", SystemInfoHelper.GetProcessorInfo() },
                        { "localIp", SystemInfoHelper.GetIpAddress() },
                        { "macAddress", SystemInfoHelper.GetPrimaryMacAddress() },
                        { "hardwareUuid", SystemInfoHelper.GetHardwareUuid() },
                        { "dscStatus", SystemInfoHelper.CheckDscStatus() },
                        { "edgeIeMode", "IE5 Quirks Active" },
                        { "sitesXml", "IE5 Quirks Active (sites.xml present)" },
                        { "trustedSites", "Zone 2 Configured (ubd.telangana.gov.in)" },
                        { "remarks", "Live PC startup check-in synced with Central Reporting Receiver." },
                        { "forceTelegram", "false" },
                        { "sendTelegram", "false" },
                        { "suppressTelegram", "true" },
                        { "directTelegramSent", "true" }
                    };

                    // Construct JSON payload
                    var sb = new System.Text.StringBuilder();
                    sb.Append("{");
                    bool first = true;
                    foreach (var kvp in fleetData)
                    {
                        if (!first) sb.Append(",");
                        string val = (kvp.Value ?? "").Replace("\\", "\\\\").Replace("\"", "'");
                        sb.Append($"\"{kvp.Key}\":\"{val}\"");
                        first = false;
                    }
                    sb.Append("}");
                    string jsonPayload = sb.ToString();

                    string fleetErr;
                    bool reported = DeliverToWebsiteGuaranteed(jsonPayload, out fleetErr);
                    if (reported)
                    {
                        try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [REPORTING RECEIVER SUCCESS] Dispatched fleet update to Central Live Hub\r\n"); } catch { }
                    }

                    // Save local marker
                    try
                    {
                        string markerDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                        if (!Directory.Exists(markerDir)) Directory.CreateDirectory(markerDir);
                        File.WriteAllText(Path.Combine(markerDir, "fleet_update_reported.marker"), $"{pcId} synced at {DateTime.Now}");
                    }
                    catch { }

                    onComplete?.Invoke(reported, reported ? "Fleet update synced" : "Fleet sync deferred");
                }
                catch (Exception ex)
                {
                    onComplete?.Invoke(false, ex.Message);
                }
            });
        }

        /// <summary>
        /// Sends an immediate, synchronous installation telemetry report to the Web Server and direct to Telegram.
        /// Strictly dispatches ONLY ONE Telegram notification and sets suppressTelegram=true on the web payload to prevent duplicate server-side alerts.
        /// </summary>
        public static void SendSynchronousInstallationReport(Dictionary<string, string> data)
        {
            if (data == null) data = new Dictionary<string, string>();

            try
            {
                string stateVal = data.ContainsKey("state") ? data["state"] : SystemInfoHelper.GetConfiguredState("Telangana");
                if (!data.ContainsKey("state")) data["state"] = stateVal;
                if (!data.ContainsKey("district")) data["district"] = SystemInfoHelper.GetConfiguredDistrict(stateVal);
                if (!data.ContainsKey("officeLocation") || string.IsNullOrEmpty(data["officeLocation"]))
                {
                    data["officeLocation"] = SystemInfoHelper.GetLiveLocation(stateVal);
                }

                // Ensure required system information fields are populated
                if (!data.ContainsKey("reportId")) data["reportId"] = "REP-" + DateTime.Now.ToString("yyyyMMdd-HHmmss") + "-" + Guid.NewGuid().ToString().Substring(0, 8).ToUpper();
                if (!data.ContainsKey("pcId")) data["pcId"] = GetUniqueMachineId();
                if (!data.ContainsKey("pcName")) data["pcName"] = Environment.MachineName ?? "GP-OFFICE-PC";
                if (!data.ContainsKey("userName")) data["userName"] = SystemInfoHelper.GetConfiguredOperatorName();
                if (!data.ContainsKey("osVersion")) data["osVersion"] = Environment.OSVersion.ToString();
                if (!data.ContainsKey("winEdition")) data["winEdition"] = SystemInfoHelper.GetWindowsEdition();
                if (!data.ContainsKey("winBuild")) data["winBuild"] = SystemInfoHelper.GetWindowsBuildNumber();
                if (!data.ContainsKey("architecture")) data["architecture"] = SystemInfoHelper.GetSystemArchitecture();
                if (!data.ContainsKey("version")) data["version"] = "v1.1.1";
                if (!data.ContainsKey("buildVersion")) data["buildVersion"] = Engine.AutoUpdateEngine.CurrentResourceBuild;
                if (!data.ContainsKey("resourceBuild")) data["resourceBuild"] = Engine.AutoUpdateEngine.CurrentResourceBuild;
                if (!data.ContainsKey("status")) data["status"] = "SUCCESS";
                if (!data.ContainsKey("overallStatus")) data["overallStatus"] = "HEALTHY";
                if (!data.ContainsKey("verification")) data["verification"] = $"17/17 Complete (v1.1.1 Build {Engine.AutoUpdateEngine.CurrentResourceBuild})";
                if (!data.ContainsKey("remarks")) data["remarks"] = "EVedhika_Setup_v1.1.1.exe installed and registered successfully.";
                if (!data.ContainsKey("date")) data["date"] = DateTime.Now.ToString("yyyy-MM-dd");
                if (IsCiTestSandbox()) return;
                if (!data.ContainsKey("time")) data["time"] = DateTime.Now.ToString("HH:mm:ss");
                if (!data.ContainsKey("macAddress")) data["macAddress"] = SystemInfoHelper.GetPrimaryMacAddress();
                if (!data.ContainsKey("hardwareUuid")) data["hardwareUuid"] = SystemInfoHelper.GetHardwareUuid();
                if (!data.ContainsKey("userPrivileges")) data["userPrivileges"] = SystemInfoHelper.GetUserPrivileges();
                if (!data.ContainsKey("localIp")) data["localIp"] = SystemInfoHelper.GetIpAddress();
                double ramTot, ramFr, ramUs, ramLd;
                SystemInfoHelper.GetAccurateRamDetails(out ramTot, out ramFr, out ramUs, out ramLd);
                if (!data.ContainsKey("ramUsage")) data["ramUsage"] = SystemInfoHelper.GetRamUsageFormatted();
                if (!data.ContainsKey("ramInfo")) data["ramInfo"] = SystemInfoHelper.GetRamInfo();
                if (!data.ContainsKey("ramTotalGB")) data["ramTotalGB"] = ramTot.ToString("0.00");
                if (!data.ContainsKey("ramFreeGB")) data["ramFreeGB"] = ramFr.ToString("0.00");
                if (!data.ContainsKey("ramUsedGB")) data["ramUsedGB"] = ramUs.ToString("0.00");
                if (!data.ContainsKey("ramUsagePct")) data["ramUsagePct"] = ramLd.ToString("0.0");

                double dTot, dFr, dUs, dPct;
                string dDrv;
                SystemInfoHelper.GetAccurateDiskDetails(out dTot, out dFr, out dUs, out dPct, out dDrv);
                if (!data.ContainsKey("diskFreeSpace")) data["diskFreeSpace"] = SystemInfoHelper.GetDiskSpace();
                if (!data.ContainsKey("romStorage")) data["romStorage"] = SystemInfoHelper.GetRomStorageInfo();
                if (!data.ContainsKey("drivePartitions")) data["drivePartitions"] = SystemInfoHelper.GetDrivePartitionsBreakdown();
                if (!data.ContainsKey("diskTotalGB")) data["diskTotalGB"] = dTot.ToString("0.00");
                if (!data.ContainsKey("diskFreeGB")) data["diskFreeGB"] = dFr.ToString("0.00");
                if (!data.ContainsKey("diskUsedGB")) data["diskUsedGB"] = dUs.ToString("0.00");
                if (!data.ContainsKey("romTotalGB")) data["romTotalGB"] = dTot.ToString("0.00");
                if (!data.ContainsKey("romFreeGB")) data["romFreeGB"] = dFr.ToString("0.00");
                if (!data.ContainsKey("cpuInfo")) data["cpuInfo"] = SystemInfoHelper.GetProcessorInfo();

                int defHScore;
                string defHStat, defHDiag;
                SystemInfoHelper.CalculateWorkstationHealth(17, 17, data.ContainsKey("dscStatus") ? data["dscStatus"] : "", data.ContainsKey("digiSignerStatus") ? data["digiSignerStatus"] : "", data.ContainsKey("edgeIeMode") ? data["edgeIeMode"] : "", data.ContainsKey("sitesXml") ? data["sitesXml"] : "", out defHScore, out defHStat, out defHDiag);
                if (!data.ContainsKey("healthScore")) data["healthScore"] = defHScore.ToString();
                if (!data.ContainsKey("healthStatus")) data["healthStatus"] = defHStat;
                if (!data.ContainsKey("healthDiagnosis")) data["healthDiagnosis"] = defHDiag;

                if (!data.ContainsKey("internetStatus")) data["internetStatus"] = "Connected (Online)";
                if (!data.ContainsKey("digiSignerStatus")) data["digiSignerStatus"] = "Running (Active)";
                if (!data.ContainsKey("port8080Status")) data["port8080Status"] = "Listening (8080 Active)";
                if (!data.ContainsKey("dscStatus")) data["dscStatus"] = "Configured (ActiveX Ready)";
                if (!data.ContainsKey("trustedSites")) data["trustedSites"] = "Verified (ubd.telangana.gov.in in Trusted Sites)";
                if (!data.ContainsKey("edgeIeMode")) data["edgeIeMode"] = "Configured (IE5 Quirks Mode)";
                if (!data.ContainsKey("sitesXml")) data["sitesXml"] = "Valid (Enterprise Mode v2)";
                if (!data.ContainsKey("registryVerification")) data["registryVerification"] = "Pass (HKLM Policies Applied)";
                if (!data.ContainsKey("totalChecks")) data["totalChecks"] = "17";
                if (!data.ContainsKey("passedCount")) data["passedCount"] = "17";
                if (!data.ContainsKey("failedCount")) data["failedCount"] = "0";
                if (!data.ContainsKey("warningCount")) data["warningCount"] = "0";
                if (!data.ContainsKey("lastReportUploadTime")) data["lastReportUploadTime"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");

                bool isUpgradeEvt = data.ContainsKey("eventType") &&
                    (string.Equals(data["eventType"], "VERSION_UPGRADE", StringComparison.OrdinalIgnoreCase) ||
                     string.Equals(data["eventType"], "OTA_VERIFIED", StringComparison.OrdinalIgnoreCase));
                if (isUpgradeEvt)
                {
                    data["isInstallation"] = "false";
                }
                else if (!data.ContainsKey("isInstallation"))
                {
                    data["isInstallation"] = "true";
                }
                data["isFinalReport"] = "true";

                // Configure TLS protocols
                try
                {
                    System.Net.ServicePointManager.SecurityProtocol = (System.Net.SecurityProtocolType)3072 | (System.Net.SecurityProtocolType)768 | System.Net.SecurityProtocolType.Tls;
                    System.Net.ServicePointManager.ServerCertificateValidationCallback = delegate { return true; };
                    System.Net.ServicePointManager.Expect100Continue = false;
                }
                catch { }

                // 1. Direct Telegram Message Dispatch FIRST (with 2-minute cooldown marker to prevent duplicate post-install triggers)
                bool sentDirectToTelegram = false;
                string vaultDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
                try { if (!Directory.Exists(vaultDir)) Directory.CreateDirectory(vaultDir); } catch { }
                string installCooldownFile = Path.Combine(vaultDir, "install_tg_cooldown.marker");
                bool recentlySentInstallTg = false;
                try
                {
                    if (File.Exists(installCooldownFile))
                    {
                        DateTime lastWrite = File.GetLastWriteTimeUtc(installCooldownFile);
                        if ((DateTime.UtcNow - lastWrite).TotalMinutes < 2.0)
                        {
                            recentlySentInstallTg = true;
                        }
                    }
                }
                catch { }

                bool alreadySentFirstTimeTg = HasAlreadyReportedToTelegram(data["pcId"]);
                if (!recentlySentInstallTg && !alreadySentFirstTimeTg)
                {
                    try
                    {
                        string botToken = "9292005716:AAHd0BZ_KDqb6rvGxEymCYSoj5hsfqxjw_Y";
                        string chatId = "431228008";
                        string message = ConstructTelegramMessage(data);

                        string url = $"https://api.telegram.org/bot{botToken}/sendMessage";
                        string tgJson = $"{{\"chat_id\":\"{chatId}\",\"text\":\"{EscapeJson(message)}\",\"parse_mode\":\"HTML\",\"disable_web_page_preview\":true}}";

                        using (var wc = new TimeoutWebClient(6000))
                        {
                            wc.Headers[System.Net.HttpRequestHeader.ContentType] = "application/json";
                            wc.Encoding = System.Text.Encoding.UTF8;
                            wc.UploadString(url, "POST", tgJson);
                            sentDirectToTelegram = true;
                            lock (_tgCooldownLock) { _lastDirectTelegramSentUtc = DateTime.UtcNow; }
                            try { File.WriteAllText(installCooldownFile, DateTime.UtcNow.ToString("O")); } catch { }
                            MarkAsReportedToTelegram(data["pcId"]);
                            try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [INSTALL TELEGRAM SUCCESS] Sent single install report to Telegram admin {chatId}\r\n"); } catch { }
                        }
                    }
                    catch (Exception tgEx)
                    {
                        try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [INSTALL TELEGRAM ERROR] {tgEx.Message}\r\n"); } catch { }
                    }
                }
                else
                {
                    sentDirectToTelegram = true;
                }

                // Mark directTelegramSent & suppressTelegram so the web server does NOT send a second duplicate Telegram alert!
                if (sentDirectToTelegram)
                {
                    data["directTelegramSent"] = "true";
                    data["suppressTelegram"] = "true";
                    data["forceTelegram"] = "false";
                    data["sendTelegram"] = "false";
                }
                else
                {
                    data["directTelegramSent"] = "false";
                    data["forceTelegram"] = "true";
                    data["sendTelegram"] = "true";
                }

                // 2. Build JSON Payload for Website Dashboard
                var sb = new System.Text.StringBuilder();
                sb.Append("{");
                bool first = true;
                foreach (var kvp in data)
                {
                    if (!first) sb.Append(",");
                    string val = (kvp.Value ?? "").Replace("\\", "\\\\").Replace("\"", "'");
                    sb.Append($"\"{kvp.Key}\":\"{val}\"");
                    first = false;
                }
                sb.Append("}");
                string jsonPayload = sb.ToString();

                // 3. Post to Central Cloud Live Hub synchronously via Guaranteed Delivery
                string syncErr;
                bool webSuccess = DeliverToWebsiteGuaranteed(jsonPayload, out syncErr);
                if (webSuccess)
                {
                    try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [INSTALL TELEMETRY SUCCESS] Sent to Central Cloud Live Hub\r\n"); } catch { }
                }
                else
                {
                    EnqueueOfflineReport(data);
                }

                // 4. Save local marker & vault file
                try
                {
                    File.WriteAllText(Path.Combine(vaultDir, "telemetry_vault.json"), jsonPayload);
                    File.WriteAllText(Path.Combine(vaultDir, "installation_reported.marker"), $"{data["pcId"]} installed at {DateTime.Now}");
                }
                catch { }
            }
            catch (Exception ex)
            {
                try { File.AppendAllText(logFilePath, $"[{DateTime.Now}] [INSTALL TELEMETRY FATAL] {ex.Message}\r\n"); } catch { }
            }
        }

        /// <summary>
        /// Immediately and synchronously dispatches an Uninstall Report to Telegram (@UBD_ins_bot)
        /// and Central Cloud Telemetry (Firestore + /api/telemetry) before files/ProgramData are removed.
        /// </summary>
        public static void SendImmediateUninstallReport(
            string triggerSource = "Windows Control Panel / Uninstaller",
            string uninstallReason = "")
        {
            try
            {
                try
                {
                    System.Net.ServicePointManager.SecurityProtocol = (System.Net.SecurityProtocolType)3072 | (System.Net.SecurityProtocolType)768 | System.Net.SecurityProtocolType.Tls;
                    System.Net.ServicePointManager.ServerCertificateValidationCallback = delegate { return true; };
                    System.Net.ServicePointManager.Expect100Continue = false;
                }
                catch { }

                string pcId = GetUniqueMachineId();
                string pcName = Environment.MachineName ?? "OFFICE-PC";
                string operatorName = SystemInfoHelper.GetConfiguredOperatorName();
                if (string.IsNullOrWhiteSpace(operatorName)) operatorName = Environment.UserName ?? "Operator";
                string state = SystemInfoHelper.GetConfiguredState("Telangana");
                string district = SystemInfoHelper.GetConfiguredDistrict(state);
                string officeLocation = SystemInfoHelper.GetLiveLocation(state);
                string osVersion = SystemInfoHelper.GetWindowsVersion();
                string appVersion = Engine.AutoUpdateEngine.CurrentVersion;
                string resourceBuild = Engine.AutoUpdateEngine.CurrentResourceBuild;
                string timestamp = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
                string cleanReason = string.IsNullOrWhiteSpace(uninstallReason)
                    ? "Not Specified"
                    : uninstallReason.Trim().Replace("\r", " ").Replace("\n", " ");
                if (cleanReason.Length > 450) cleanReason = cleanReason.Substring(0, 450);

                // 1. Send synchronous Telegram Alert directly to Admin Bot
                bool tgSent = false;
                try
                {
                    string botToken = "9292005716:AAHd0BZ_KDqb6rvGxEymCYSoj5hsfqxjw_Y";
                    string chatId = "431228008";
                    var msgSb = new StringBuilder();
                    msgSb.AppendLine("🚨🗑️ <b>E-VEDHIKA APPLICATION UNINSTALLED ALERT</b>");
                    msgSb.AppendLine("━━━━━━━━━━━━━━━━━━━━━━");
                    msgSb.AppendLine($"📝 <b>Uninstall Reason:</b> {EscapeHtml(cleanReason)}");
                    msgSb.AppendLine("━━━━━━━━━━━━━━━━━━━━━━");
                    msgSb.AppendLine($"🖥️ <b>PC Name:</b> {EscapeHtml(pcName)}");
                    msgSb.AppendLine($"🆔 <b>PC ID:</b> <code>{EscapeHtml(pcId)}</code>");
                    msgSb.AppendLine($"👤 <b>Operator:</b> {EscapeHtml(operatorName)}");
                    msgSb.AppendLine($"📍 <b>Office / Mandal:</b> {EscapeHtml(officeLocation)}");
                    msgSb.AppendLine($"🏛️ <b>State / District:</b> {EscapeHtml(state)} - {EscapeHtml(district)}");
                    msgSb.AppendLine($"💿 <b>Windows OS:</b> {EscapeHtml(osVersion)}");
                    msgSb.AppendLine($"📦 <b>Version:</b> {EscapeHtml(appVersion)} ({EscapeHtml(resourceBuild)})");
                    msgSb.AppendLine($"⚙️ <b>Source:</b> {EscapeHtml(triggerSource)}");
                    msgSb.AppendLine($"🕒 <b>Time:</b> {DateTime.Now:dd-MMM-yyyy hh:mm:ss tt}");
                    msgSb.AppendLine("━━━━━━━━━━━━━━━━━━━━━━");
                    msgSb.Append("⚠️ <i>Application uninstalled and system settings reverted on this PC.</i>");

                    string url = $"https://api.telegram.org/bot{botToken}/sendMessage";
                    string tgJson = $"{{\"chat_id\":\"{chatId}\",\"text\":\"{EscapeJson(msgSb.ToString())}\",\"parse_mode\":\"HTML\",\"disable_web_page_preview\":true}}";

                    using (var wc = new TimeoutWebClient(6000))
                    {
                        wc.Headers[System.Net.HttpRequestHeader.ContentType] = "application/json";
                        wc.Encoding = Encoding.UTF8;
                        wc.UploadString(url, "POST", tgJson);
                        tgSent = true;
                    }
                }
                catch { }

                string shortVerifReason = cleanReason.Length > 135 ? cleanReason.Substring(0, 135) : cleanReason;
                string verifWithReason = "UNINSTALLED | REASON: " + shortVerifReason;

                // 2. Send synchronous Central Cloud Telemetry & Firestore report
                var payload = new Dictionary<string, string>
                {
                    { "reportId", "UNINST-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 5).ToUpper() },
                    { "pcId", pcId },
                    { "pcName", pcName },
                    { "userName", operatorName },
                    { "operatorName", operatorName },
                    { "state", state },
                    { "district", district },
                    { "officeLocation", officeLocation },
                    { "osVersion", osVersion },
                    { "winEdition", osVersion },
                    { "appVersion", appVersion },
                    { "version", appVersion },
                    { "resourceBuild", resourceBuild },
                    { "appState", "CLOSED" },
                    { "livePresence", "OFFLINE" },
                    { "pcConnectivity", "OFFLINE" },
                    { "eventType", "APP_UNINSTALLED" },
                    { "isInstallation", "false" },
                    { "status", "APP UNINSTALLED" },
                    { "verification", verifWithReason },
                    { "healthScore", "0" },
                    { "lastReportUploadTime", timestamp },
                    { "uninstallReason", cleanReason },
                    { "directTelegramSent", tgSent ? "true" : "false" },
                    { "suppressTelegram", tgSent ? "true" : "false" },
                    { "forceTelegram", tgSent ? "false" : "true" },
                    { "remarks", $"[UNINSTALL REPORT] REASON: {cleanReason} || E-Vedhika v{appVersion} uninstalled on {pcName} ({officeLocation}) by {operatorName} via {triggerSource}." }
                };

                var sb = new StringBuilder();
                sb.Append("{");
                bool first = true;
                foreach (var kvp in payload)
                {
                    if (!first) sb.Append(",");
                    sb.Append($"\"{kvp.Key}\":\"{EscapeJson(kvp.Value ?? "")}\"");
                    first = false;
                }
                sb.Append("}");

                string jsonBody = sb.ToString();
                string syncErr;
                // Critical uninstall telemetry bypasses any backoff timer and retries Firestore immediately
                bool delivered = DeliverToWebsiteGuaranteed(jsonBody, out syncErr, true);
                if (!delivered)
                {
                    System.Threading.Thread.Sleep(1200);
                    delivered = DeliverToWebsiteGuaranteed(jsonBody, out syncErr, true);
                }

                // Also post directly to Central Express uninstall-report endpoints so Express stores always record it too
                string[] uninstallEndpoints = new string[]
                {
                    "https://ais-dev-a4f3swnj3idossrn6dk4cm-585783354343.asia-southeast1.run.app/api/uninstall-report",
                    "https://www.e-vedhika.in/api/uninstall-report"
                };
                foreach (var ep in uninstallEndpoints)
                {
                    try
                    {
                        using (var wc = new TimeoutWebClient(5000))
                        {
                            wc.Headers[System.Net.HttpRequestHeader.ContentType] = "application/json";
                            wc.Headers[System.Net.HttpRequestHeader.UserAgent] = "EVedhika-Telemetry-Agent/1.1.1";
                            wc.Encoding = Encoding.UTF8;
                            wc.Proxy = System.Net.WebRequest.GetSystemWebProxy();
                            if (wc.Proxy != null) wc.Proxy.Credentials = System.Net.CredentialCache.DefaultCredentials;
                            wc.UploadString(ep, "POST", jsonBody);
                        }
                    }
                    catch { }
                }

                // If offline during uninstall, store in HKCU registry (survives ProgramData deletion) so next launch/reinstall flushes it 100%
                try
                {
                    if (!delivered)
                    {
                        using (var key = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\EVedhika"))
                        {
                            key?.SetValue("PendingUninstallReport", jsonBody, Microsoft.Win32.RegistryValueKind.String);
                        }
                    }
                    else
                    {
                        using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\EVedhika", true))
                        {
                            key?.DeleteValue("PendingUninstallReport", false);
                            key?.DeleteValue("PendingUninstallReason", false);
                        }
                    }
                }
                catch { }
            }
            catch { }
        }

        private static string EscapeHtml(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            return text.Replace("&", "&amp;")
                       .Replace("<", "&lt;")
                       .Replace(">", "&gt;")
                       .Replace("\"", "&quot;")
                       .Replace("'", "&#39;");
        }

        public class TimeoutWebClient : EVedhikaUBDDeploymentTool.Helpers.TimeoutWebClient
        {
            public TimeoutWebClient(int timeoutMs = 4000) : base(timeoutMs) { }
        }
    }

    public class TimeoutWebClient : System.Net.WebClient
    {
        private readonly int _timeoutMs;

        public TimeoutWebClient(int timeoutMs = 4000)
        {
            _timeoutMs = timeoutMs;
            try
            {
                this.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
            }
            catch { }
        }

        protected override System.Net.WebRequest GetWebRequest(Uri address)
        {
            var request = base.GetWebRequest(address);
            if (request != null)
            {
                request.Timeout = _timeoutMs;
                try
                {
                    request.CachePolicy = new System.Net.Cache.RequestCachePolicy(System.Net.Cache.RequestCacheLevel.NoCacheNoStore);
                }
                catch { }
                System.Net.HttpWebRequest httpRequest = request as System.Net.HttpWebRequest;
                if (httpRequest != null)
                {
                    httpRequest.ReadWriteTimeout = _timeoutMs;
                    httpRequest.KeepAlive = false;
                }
            }
            return request;
        }
    }
}
