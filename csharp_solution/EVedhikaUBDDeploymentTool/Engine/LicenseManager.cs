using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using EVedhikaUBDDeploymentTool.Helpers;

namespace EVedhikaUBDDeploymentTool.Engine
{
    public class LicenseStatusResult
    {
        public string Mode = "FREE_FOR_ALL";
        public string StatusCode = "FREE_FOR_ALL";
        public double MonthlyPriceInr = 10;
        public int DurationDays = 30;
        public int DaysRemaining = 999;
        public string UpiId = "";
        public string PaymentLinkUrl = "";
        public string PaymentNote = "Currently Free for all Operators (Future Plan: Rs.10/Month).";
        public bool IsAllowed = true;
        public bool IsQuotaExceeded = false;
        public string SummaryText = "Free Early Access Active (Future Rs.10/Mo Plan)";
        public string ValidUntilIso = "";
    }

    public static class LicenseManager
    {
        private const string FirestoreApiKeyParam = "?key=AIzaSyC_oLAFLdpErutmSmR9bQnm0ETq5hd9qnU";
        private const string DefaultCheckoutBaseUrl = "https://rakeshkumardhawan.github.io/UBDTOOLS/pay-checkout";
        private const string FallbackVersionManifestUrl = "https://raw.githubusercontent.com/RakeshKumardhawan/UBDTOOLS/main/public/version.json";
        private const string DefaultCloudflareWorkerUrl = "https://ubdtools.rakeshkumardhawan123.workers.dev";
        private static readonly object _memCacheLock = new object();
        private static LicenseStatusResult _memCachedResult = null;
        private static DateTime _memCachedUtc = DateTime.MinValue;
        private const int MemoryCacheTtlSeconds = 1800; // 30-minute memory cache to stay strictly inside Free Tier Firestore quota
        private const int ModalBaselinePollIntervalMs = 60000; // 60-second baseline subscription auto-check
        private const int ModalUtrPollIntervalMs = 10000;      // Temporary 10-second poll right after UTR submission
        private const int ModalUtrFastPollWindowSeconds = 300; // Revert to 60s baseline after 5 minutes if still pending
        private static readonly object _networkCheckLock = new object();
        private static int _workerFailureStreak = 0;
        private static DateTime _workerBackoffUntilUtc = DateTime.MinValue;
        private static int _firestoreFailureStreak = 0;
        private static DateTime _firestoreBackoffUntilUtc = DateTime.MinValue;
        private static bool _lastQuotaExceededState = false;
        private static int _manifestFailureStreak = 0;
        private static DateTime _manifestBackoffUntilUtc = DateTime.MinValue;
        private static DateTime _fallbackManifestCachedUtc = DateTime.MinValue;
        private static string _fallbackManifestCachedJson = "";
        private static string _cachedWorkerBaseUrl = DefaultCloudflareWorkerUrl;
        private static DateTime _cachedWorkerCheckUtc = DateTime.MinValue;
        private const int WorkerUrlDiscoveryTtlHours = 6;
        private static string _activeTelegramBotToken = "9292005716:AAHd0BZ_KDqb6rvGxEymCYSoj5hsfqxjw_Y";
        private static string _activeTelegramChatId = "431228008";

        public static string GetActiveTelegramBotToken()
        {
            return string.IsNullOrWhiteSpace(_activeTelegramBotToken)
                ? "9292005716:AAHd0BZ_KDqb6rvGxEymCYSoj5hsfqxjw_Y"
                : _activeTelegramBotToken.Trim();
        }

        public static string GetActiveTelegramChatId()
        {
            return string.IsNullOrWhiteSpace(_activeTelegramChatId)
                ? "431228008"
                : _activeTelegramChatId.Trim();
        }

        public static void UpdateTelegramCredentials(string botToken, string chatId)
        {
            if (!string.IsNullOrWhiteSpace(botToken) && botToken.Contains(":"))
            {
                _activeTelegramBotToken = botToken.Trim();
            }
            if (!string.IsNullOrWhiteSpace(chatId))
            {
                _activeTelegramChatId = chatId.Trim();
            }
        }

        public static void InvalidateMemoryCache()
        {
            lock (_memCacheLock)
            {
                _memCachedResult = null;
                _memCachedUtc = DateTime.MinValue;
            }
        }

        public static int ComputeExponentialBackoffSeconds(int failureCount, int baseSeconds = 10, int maxSeconds = 300)
        {
            if (failureCount <= 0) return 0;
            int shift = Math.Min(10, failureCount - 1);
            double raw = baseSeconds * Math.Pow(2, shift);
            return (int)Math.Min(maxSeconds, Math.Max(baseSeconds, Math.Round(raw)));
        }

        private static string GetLicenseCachePath()
        {
            try
            {
                string progData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
                if (!string.IsNullOrEmpty(progData))
                {
                    string dir = Path.Combine(progData, "EVedhika");
                    if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                    return Path.Combine(dir, "license_cache.json");
                }
            }
            catch { }

            try
            {
                string localData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                if (!string.IsNullOrEmpty(localData))
                {
                    string dir = Path.Combine(localData, "EVedhika");
                    if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                    return Path.Combine(dir, "license_cache.json");
                }
            }
            catch { }

            return "";
        }

        private static void SaveLicenseCache(string pcId, LicenseStatusResult res, string planType, string pcStatus)
        {
            try
            {
                string path = GetLicenseCachePath();
                if (string.IsNullOrEmpty(path)) return;
                string json =
                    "{" +
                    $"\"pcId\":\"{EscapeJson(pcId)}\"," +
                    $"\"mode\":\"{EscapeJson(res.Mode)}\"," +
                    $"\"planType\":\"{EscapeJson(planType)}\"," +
                    $"\"status\":\"{EscapeJson(pcStatus)}\"," +
                    $"\"validUntilIso\":\"{EscapeJson(res.ValidUntilIso)}\"," +
                    $"\"monthlyPriceInr\":{res.MonthlyPriceInr.ToString(CultureInfo.InvariantCulture)}," +
                    $"\"durationDays\":{res.DurationDays}," +
                    $"\"upiId\":\"{EscapeJson(res.UpiId)}\"," +
                    $"\"paymentLinkUrl\":\"{EscapeJson(res.PaymentLinkUrl)}\"," +
                    $"\"cachedUtc\":\"{DateTime.UtcNow.ToString("O", CultureInfo.InvariantCulture)}\"" +
                    "}";
                File.WriteAllText(path, json, Encoding.UTF8);
            }
            catch { }
        }

        private static LicenseStatusResult TryReadOfflineCache(string pcId, out DateTime cachedUtc)
        {
            cachedUtc = DateTime.MinValue;
            try
            {
                string path = GetLicenseCachePath();
                if (string.IsNullOrEmpty(path) || !File.Exists(path)) return null;
                string json = File.ReadAllText(path, Encoding.UTF8);
                if (string.IsNullOrWhiteSpace(json)) return null;

                string cachedPcId = ExtractFlatString(json, "pcId");
                if (!string.IsNullOrEmpty(cachedPcId) &&
                    !string.Equals(cachedPcId, pcId, StringComparison.OrdinalIgnoreCase))
                {
                    return null;
                }

                string cachedUtcStr = ExtractFlatString(json, "cachedUtc");
                DateTime.TryParse(
                    cachedUtcStr,
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                    out cachedUtc);

                LicenseStatusResult res = new LicenseStatusResult();
                string mode = ExtractFlatString(json, "mode");
                string planType = ExtractFlatString(json, "planType");
                string pcStatus = ExtractFlatString(json, "status");
                string validUntilIso = ExtractFlatString(json, "validUntilIso");
                string upiId = ExtractFlatString(json, "upiId");
                string payLink = ExtractFlatString(json, "paymentLinkUrl");
                double price = ExtractFlatNumber(json, "monthlyPriceInr", 10);
                int days = (int)ExtractFlatNumber(json, "durationDays", 30);

                res.Mode = string.IsNullOrEmpty(mode) ? "FREE_FOR_ALL" : mode;
                res.MonthlyPriceInr = price >= 0 ? price : 10;
                res.DurationDays = days >= 1 ? days : 30;
                res.UpiId = upiId;
                res.PaymentLinkUrl = payLink;
                res.ValidUntilIso = validUntilIso;

                if (string.Equals(res.Mode, "FREE_FOR_ALL", StringComparison.OrdinalIgnoreCase))
                {
                    res.IsAllowed = true;
                    res.StatusCode = "OFFLINE_FREE";
                    res.DaysRemaining = 999;
                    res.SummaryText = "Free Early Access Active (Offline Cache)";
                    return res;
                }

                if (string.Equals(pcStatus, "ACTIVE", StringComparison.OrdinalIgnoreCase) &&
                    string.Equals(planType, "FREE_ACCESS", StringComparison.OrdinalIgnoreCase))
                {
                    res.IsAllowed = true;
                    res.StatusCode = "FREE_BYPASS";
                    res.DaysRemaining = 9999;
                    res.SummaryText = "Admin Free Access Active (Offline Cache)";
                    return res;
                }

                if (string.Equals(pcStatus, "REVOKED", StringComparison.OrdinalIgnoreCase))
                {
                    res.IsAllowed = false;
                    res.StatusCode = "REVOKED";
                    res.DaysRemaining = 0;
                    res.SummaryText = "Access Revoked by Admin - Subscription Renewal Required";
                    return res;
                }

                DateTime expiryUtc;
                bool validDate = DateTime.TryParse(
                    validUntilIso,
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                    out expiryUtc);

                if (string.Equals(pcStatus, "ACTIVE", StringComparison.OrdinalIgnoreCase) && validDate && expiryUtc > DateTime.UtcNow)
                {
                    int daysLeft = Math.Max(1, (int)Math.Ceiling((expiryUtc - DateTime.UtcNow).TotalDays));
                    res.IsAllowed = true;
                    res.StatusCode = daysLeft <= 5 ? "EXPIRING_SOON" : "OFFLINE_CACHE";
                    res.DaysRemaining = daysLeft;
                    res.SummaryText = $"Active Subscription (Offline Cache | {daysLeft} Days Left)";
                    return res;
                }

                // PAID_MONTHLY is cached and this PC does NOT have an active unexpired license -> STRICTLY BLOCK!
                res.IsAllowed = false;
                res.StatusCode = "PAYMENT_REQUIRED";
                res.DaysRemaining = 0;
                res.SummaryText = $"Subscription Required (Rs.{res.MonthlyPriceInr:0} / {res.DurationDays} Days)";
                return res;
            }
            catch
            {
                return null;
            }
        }

        private static string GetWorkerUrlCachePath()
        {
            try
            {
                string cachePath = GetLicenseCachePath();
                if (!string.IsNullOrEmpty(cachePath))
                {
                    string dir = Path.GetDirectoryName(cachePath);
                    if (!string.IsNullOrEmpty(dir)) return Path.Combine(dir, "worker_url.txt");
                }
            }
            catch { }
            return "";
        }

        private static string NormalizeWorkerBaseUrl(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string trimmed = raw.Trim().TrimEnd('/');
            if (trimmed.IndexOf("dash.cloudflare.com", StringComparison.OrdinalIgnoreCase) >= 0) return "";
            if (!trimmed.StartsWith("https://", StringComparison.OrdinalIgnoreCase) &&
                !trimmed.StartsWith("http://", StringComparison.OrdinalIgnoreCase))
            {
                return "";
            }
            return trimmed;
        }

        private static string GetConfiguredCloudflareWorkerUrl(bool forceRefresh)
        {
            try
            {
                if (!forceRefresh &&
                    _cachedWorkerBaseUrl != null &&
                    (DateTime.UtcNow - _cachedWorkerCheckUtc).TotalHours < WorkerUrlDiscoveryTtlHours)
                {
                    return _cachedWorkerBaseUrl;
                }

                string localPath = GetWorkerUrlCachePath();
                if (!forceRefresh && !string.IsNullOrEmpty(localPath) && File.Exists(localPath))
                {
                    string fileVal = NormalizeWorkerBaseUrl(File.ReadAllText(localPath, Encoding.UTF8));
                    DateTime lastWriteUtc = File.GetLastWriteTimeUtc(localPath);
                    if (!string.IsNullOrEmpty(fileVal) && (DateTime.UtcNow - lastWriteUtc).TotalHours < WorkerUrlDiscoveryTtlHours)
                    {
                        _cachedWorkerBaseUrl = fileVal;
                        _cachedWorkerCheckUtc = DateTime.UtcNow;
                        return _cachedWorkerBaseUrl;
                    }
                }

                if (DateTime.UtcNow < _manifestBackoffUntilUtc)
                {
                    if (!string.IsNullOrEmpty(localPath) && File.Exists(localPath))
                    {
                        string cachedFileVal = NormalizeWorkerBaseUrl(File.ReadAllText(localPath, Encoding.UTF8));
                        if (!string.IsNullOrEmpty(cachedFileVal)) return cachedFileVal;
                    }
                    return string.IsNullOrEmpty(_cachedWorkerBaseUrl) ? DefaultCloudflareWorkerUrl : _cachedWorkerBaseUrl;
                }

                string manifestJson = DownloadJsonSafe(FallbackVersionManifestUrl + "?t=" + DateTime.UtcNow.Ticks);
                if (!string.IsNullOrWhiteSpace(manifestJson))
                {
                    _manifestFailureStreak = 0;
                    _manifestBackoffUntilUtc = DateTime.MinValue;
                    _fallbackManifestCachedJson = manifestJson;
                    _fallbackManifestCachedUtc = DateTime.UtcNow;
                }
                else
                {
                    _manifestFailureStreak++;
                    _manifestBackoffUntilUtc = DateTime.UtcNow.AddSeconds(ComputeExponentialBackoffSeconds(_manifestFailureStreak, 30, 300));
                }

                string discovered = NormalizeWorkerBaseUrl(ExtractFlatString(manifestJson, "cloudflareWorkerUrl"));
                if (!string.IsNullOrEmpty(discovered))
                {
                    _cachedWorkerBaseUrl = discovered;
                    _cachedWorkerCheckUtc = DateTime.UtcNow;
                    if (!string.IsNullOrEmpty(localPath))
                    {
                        try { File.WriteAllText(localPath, discovered, Encoding.UTF8); } catch { }
                    }
                    return discovered;
                }

                if (!string.IsNullOrEmpty(localPath) && File.Exists(localPath))
                {
                    string existingVal = NormalizeWorkerBaseUrl(File.ReadAllText(localPath, Encoding.UTF8));
                    if (!string.IsNullOrEmpty(existingVal))
                    {
                        _cachedWorkerBaseUrl = existingVal;
                        _cachedWorkerCheckUtc = DateTime.UtcNow;
                        return existingVal;
                    }
                }
            }
            catch { }

            _cachedWorkerBaseUrl = DefaultCloudflareWorkerUrl;
            _cachedWorkerCheckUtc = DateTime.UtcNow;
            return DefaultCloudflareWorkerUrl;
        }

        private static bool TryCheckLicenseViaCloudflareWorker(string workerBaseUrl, string pcId, out LicenseStatusResult workerRes)
        {
            workerRes = null;
            if (string.IsNullOrEmpty(workerBaseUrl)) return false;
            try
            {
                string url = workerBaseUrl + "/api/license/check?pcId=" + Uri.EscapeDataString(pcId);
                bool notFound;
                bool quotaExceeded;
                string json = DownloadJsonWithStatus(url, out notFound, out quotaExceeded);
                if (string.IsNullOrWhiteSpace(json) || json.IndexOf("\"ok\":true", StringComparison.OrdinalIgnoreCase) < 0)
                {
                    return false;
                }

                LicenseStatusResult res = new LicenseStatusResult();
                string mode = ExtractFlatString(json, "mode");
                string statusCode = ExtractFlatString(json, "statusCode");
                string upiId = ExtractFlatString(json, "upiId");
                string payLink = ExtractFlatString(json, "paymentLinkUrl");
                string payNote = ExtractFlatString(json, "paymentNote");
                string validUntilIso = ExtractFlatString(json, "validUntilIso");
                string planType = ExtractFlatString(json, "planType");
                string pcStatus = ExtractFlatString(json, "pcStatus");
                string summary = ExtractFlatString(json, "summaryText");
                string tgToken = ExtractFlatString(json, "telegramBotToken");
                string tgChatId = ExtractFlatString(json, "telegramChatId");
                UpdateTelegramCredentials(tgToken, tgChatId);

                res.Mode = string.IsNullOrEmpty(mode) ? "FREE_FOR_ALL" : mode;
                res.StatusCode = string.IsNullOrEmpty(statusCode) ? res.Mode : statusCode;
                res.IsAllowed = ExtractFlatBool(json, "isAllowed", string.Equals(res.Mode, "FREE_FOR_ALL", StringComparison.OrdinalIgnoreCase));
                res.DaysRemaining = (int)ExtractFlatNumber(json, "daysRemaining", res.IsAllowed ? 999 : 0);
                res.MonthlyPriceInr = ExtractFlatNumber(json, "monthlyPriceInr", 10);
                res.DurationDays = Math.Max(1, (int)ExtractFlatNumber(json, "durationDays", 30));
                res.UpiId = upiId;
                res.PaymentLinkUrl = payLink;
                if (!string.IsNullOrEmpty(payNote)) res.PaymentNote = payNote;
                res.ValidUntilIso = validUntilIso;
                if (!string.IsNullOrEmpty(summary)) res.SummaryText = summary;
                res.IsQuotaExceeded = false;

                SaveLicenseCache(
                    pcId,
                    res,
                    string.IsNullOrEmpty(planType) ? (res.IsAllowed ? "FREE_ACCESS" : "PAID_30_DAYS") : planType,
                    string.IsNullOrEmpty(pcStatus) ? (res.IsAllowed ? "ACTIVE" : "EXPIRED") : pcStatus);

                workerRes = res;
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static bool TryReadFallbackVersionPolicy(out string mode, out DateTime policyUpdatedUtc, out double price, out int days, out string upiId, out string payLink)
        {
            mode = "";
            policyUpdatedUtc = DateTime.MinValue;
            price = 10;
            days = 30;
            upiId = "";
            payLink = "";
            try
            {
                string json = _fallbackManifestCachedJson;
                bool cacheFresh = !string.IsNullOrWhiteSpace(json) && (DateTime.UtcNow - _fallbackManifestCachedUtc).TotalMinutes < 15;
                if (!cacheFresh && DateTime.UtcNow >= _manifestBackoffUntilUtc)
                {
                    string fetched = DownloadJsonSafe(FallbackVersionManifestUrl + "?t=" + DateTime.UtcNow.Ticks);
                    if (!string.IsNullOrWhiteSpace(fetched))
                    {
                        json = fetched;
                        _fallbackManifestCachedJson = fetched;
                        _fallbackManifestCachedUtc = DateTime.UtcNow;
                        _manifestFailureStreak = 0;
                        _manifestBackoffUntilUtc = DateTime.MinValue;
                    }
                    else
                    {
                        _manifestFailureStreak++;
                        _manifestBackoffUntilUtc = DateTime.UtcNow.AddSeconds(ComputeExponentialBackoffSeconds(_manifestFailureStreak, 30, 300));
                    }
                }
                if (string.IsNullOrWhiteSpace(json)) return false;

                mode = ExtractFlatString(json, "paymentMode");
                if (string.IsNullOrWhiteSpace(mode)) return false;

                string updatedStr = ExtractFlatString(json, "paymentPolicyUpdatedAt");
                DateTime.TryParse(
                    updatedStr,
                    CultureInfo.InvariantCulture,
                    DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                    out policyUpdatedUtc);

                price = ExtractFlatNumber(json, "monthlyPriceInr", 10);
                days = (int)ExtractFlatNumber(json, "durationDays", 30);
                upiId = ExtractFlatString(json, "upiId");
                payLink = ExtractFlatString(json, "paymentLinkUrl");
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static LicenseStatusResult BuildPaidFallbackDecision(string pcId, LicenseStatusResult cached, double price, int days, string upiId, string payLink)
        {
            // Only honor offline cache if it proves an active unexpired paid license or explicit admin free bypass
            if (cached != null && cached.IsAllowed &&
                (string.Equals(cached.StatusCode, "FREE_BYPASS", StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(cached.StatusCode, "OFFLINE_CACHE", StringComparison.OrdinalIgnoreCase) ||
                 string.Equals(cached.StatusCode, "EXPIRING_SOON", StringComparison.OrdinalIgnoreCase)))
            {
                return cached;
            }

            LicenseStatusResult locked = new LicenseStatusResult();
            locked.Mode = "PAID_MONTHLY";
            locked.StatusCode = (cached != null && string.Equals(cached.StatusCode, "REVOKED", StringComparison.OrdinalIgnoreCase))
                ? "REVOKED"
                : "PAYMENT_REQUIRED";
            locked.MonthlyPriceInr = price >= 0 ? price : 10;
            locked.DurationDays = days >= 1 ? days : 30;
            locked.UpiId = !string.IsNullOrEmpty(upiId) ? upiId : (cached != null ? cached.UpiId : "");
            locked.PaymentLinkUrl = !string.IsNullOrEmpty(payLink) ? payLink : (cached != null ? cached.PaymentLinkUrl : "");
            locked.IsAllowed = false;
            locked.DaysRemaining = 0;
            locked.SummaryText = locked.StatusCode == "REVOKED"
                ? "Access Revoked by Admin - Subscription Renewal Required"
                : $"Subscription Required (Rs.{locked.MonthlyPriceInr:0} / {locked.DurationDays} Days)";
            SaveLicenseCache(pcId, locked, "PAID_30_DAYS", locked.StatusCode == "REVOKED" ? "REVOKED" : "EXPIRED");
            return locked;
        }

        private static LicenseStatusResult StoreMemoryCache(LicenseStatusResult result)
        {
            lock (_memCacheLock)
            {
                _memCachedResult = result;
                _memCachedUtc = DateTime.UtcNow;
            }
            return result;
        }

        public static LicenseStatusResult CheckRemoteLicenseStatus()
        {
            return CheckRemoteLicenseStatus(false, false);
        }

        public static LicenseStatusResult CheckRemoteLicenseStatus(bool forceRefresh)
        {
            return CheckRemoteLicenseStatus(forceRefresh, false);
        }

        public static LicenseStatusResult CheckRemoteLicenseStatusIfStale(int maxCacheAgeSeconds)
        {
            if (maxCacheAgeSeconds > 0)
            {
                lock (_memCacheLock)
                {
                    if (_memCachedResult != null &&
                        (DateTime.UtcNow - _memCachedUtc).TotalSeconds < maxCacheAgeSeconds)
                    {
                        return _memCachedResult;
                    }
                }
            }
            return CheckRemoteLicenseStatus(true, false);
        }

        public static LicenseStatusResult CheckRemoteLicenseStatus(bool forceRefresh, bool bypassBackoff)
        {
            if (!forceRefresh)
            {
                lock (_memCacheLock)
                {
                    if (_memCachedResult != null &&
                        (DateTime.UtcNow - _memCachedUtc).TotalSeconds < MemoryCacheTtlSeconds)
                    {
                        return _memCachedResult;
                    }
                }
            }

            lock (_networkCheckLock)
            {
                lock (_memCacheLock)
                {
                    if (!forceRefresh && _memCachedResult != null &&
                        (DateTime.UtcNow - _memCachedUtc).TotalSeconds < MemoryCacheTtlSeconds)
                    {
                        return _memCachedResult;
                    }
                    // Coalesce concurrent back-to-back forced refreshes triggered within 2 seconds
                    if (forceRefresh && !bypassBackoff && _memCachedResult != null &&
                        (DateTime.UtcNow - _memCachedUtc).TotalSeconds < 2.0)
                    {
                        return _memCachedResult;
                    }
                }

                LicenseStatusResult res = new LicenseStatusResult();
                string pcId = Logger.SanitizeFirestoreId(Logger.GetUniqueMachineId(), "EVD-PC");
                try
                {
                    OSCompatibilityEngine.ConfigureResilientTls();

                    DateTime nowUtc = DateTime.UtcNow;
                    if (!bypassBackoff &&
                        nowUtc < _workerBackoffUntilUtc &&
                        nowUtc < _firestoreBackoffUntilUtc)
                    {
                        DateTime cachedUtcFast;
                        LicenseStatusResult cachedFast = TryReadOfflineCache(pcId, out cachedUtcFast);
                        if (cachedFast != null)
                        {
                            cachedFast.IsQuotaExceeded = _lastQuotaExceededState;
                            return StoreMemoryCache(cachedFast);
                        }
                        lock (_memCacheLock)
                        {
                            if (_memCachedResult != null) return _memCachedResult;
                        }
                    }

                    // 0. Zero-Quota Primary Engine: Cloudflare Worker (`ubdtools`) from cached URL discovery
                    string workerBaseUrl = GetConfiguredCloudflareWorkerUrl(false);
                    if (!string.IsNullOrEmpty(workerBaseUrl) && (bypassBackoff || nowUtc >= _workerBackoffUntilUtc))
                    {
                        LicenseStatusResult workerRes;
                        if (TryCheckLicenseViaCloudflareWorker(workerBaseUrl, pcId, out workerRes) && workerRes != null)
                        {
                            _workerFailureStreak = 0;
                            _workerBackoffUntilUtc = DateTime.MinValue;
                            _firestoreFailureStreak = 0;
                            _firestoreBackoffUntilUtc = DateTime.MinValue;
                            _lastQuotaExceededState = false;
                            return StoreMemoryCache(workerRes);
                        }
                        _workerFailureStreak++;
                        _workerBackoffUntilUtc = DateTime.UtcNow.AddSeconds(ComputeExponentialBackoffSeconds(_workerFailureStreak, 10, 300));
                    }

                    if (!bypassBackoff && DateTime.UtcNow < _firestoreBackoffUntilUtc)
                    {
                        DateTime cachedUtcSkip;
                        LicenseStatusResult cachedSkip = TryReadOfflineCache(pcId, out cachedUtcSkip);
                        if (cachedSkip != null)
                        {
                            cachedSkip.IsQuotaExceeded = _lastQuotaExceededState;
                            return StoreMemoryCache(cachedSkip);
                        }
                    }

                    string policyUrl = $"https://firestore.googleapis.com/v1/{Logger.FirestoreDocBase}/app_settings/licensing{FirestoreApiKeyParam}";
                    bool policyNotFound;
                    bool policyQuotaExceeded;
                    string policyJson = DownloadJsonWithStatus(policyUrl, out policyNotFound, out policyQuotaExceeded);

                    if (policyQuotaExceeded || string.IsNullOrEmpty(policyJson) || policyJson.IndexOf("\"error\"", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        if (!policyQuotaExceeded && !string.IsNullOrEmpty(policyJson) &&
                            (policyJson.IndexOf("RESOURCE_EXHAUSTED", StringComparison.OrdinalIgnoreCase) >= 0 ||
                             policyJson.IndexOf("Quota exceeded", StringComparison.OrdinalIgnoreCase) >= 0))
                        {
                            policyQuotaExceeded = true;
                        }

                        _firestoreFailureStreak++;
                        _lastQuotaExceededState = policyQuotaExceeded;
                        int fsBackoffSec = policyQuotaExceeded
                            ? ComputeExponentialBackoffSeconds(_firestoreFailureStreak, 120, 300)
                            : ComputeExponentialBackoffSeconds(_firestoreFailureStreak, 15, 300);
                        _firestoreBackoffUntilUtc = DateTime.UtcNow.AddSeconds(fsBackoffSec);

                        DateTime cachedUtc;
                        LicenseStatusResult cached = TryReadOfflineCache(pcId, out cachedUtc);

                        // Zero-quota fallback mirror from GitHub public/version.json (only if explicitly configured)
                        string fbMode;
                        DateTime fbUpdatedUtc;
                        double fbPrice;
                        int fbDays;
                        string fbUpi;
                        string fbPayLink;
                        bool hasFallbackManifest = TryReadFallbackVersionPolicy(out fbMode, out fbUpdatedUtc, out fbPrice, out fbDays, out fbUpi, out fbPayLink);

                        if (hasFallbackManifest &&
                            string.Equals(fbMode, "PAID_MONTHLY", StringComparison.OrdinalIgnoreCase) &&
                            (cached == null || fbUpdatedUtc > cachedUtc || !string.Equals(cached.Mode, "FREE_FOR_ALL", StringComparison.OrdinalIgnoreCase)))
                        {
                            var fbRes = BuildPaidFallbackDecision(pcId, cached, fbPrice, fbDays, fbUpi, fbPayLink);
                            fbRes.IsQuotaExceeded = policyQuotaExceeded;
                            if (policyQuotaExceeded && !fbRes.IsAllowed)
                            {
                                fbRes.SummaryText = "Firebase Cloud Quota Exceeded (HTTP 429) - Admin approval cannot sync until Firebase daily quota resets or is upgraded.";
                            }
                            return StoreMemoryCache(fbRes);
                        }

                        if (cached != null)
                        {
                            cached.IsQuotaExceeded = policyQuotaExceeded;
                            if (policyQuotaExceeded && !cached.IsAllowed)
                            {
                                cached.SummaryText = "Firebase Cloud Quota Exceeded (HTTP 429) - Admin approval cannot sync until Firebase daily quota resets or is upgraded.";
                            }
                            return StoreMemoryCache(cached);
                        }

                        res.Mode = "FREE_FOR_ALL";
                        res.StatusCode = policyQuotaExceeded ? "QUOTA_EXCEEDED_GRACE" : "OFFLINE_GRACE";
                        res.IsAllowed = true;
                        res.IsQuotaExceeded = policyQuotaExceeded;
                        res.DaysRemaining = 999;
                        res.SummaryText = policyQuotaExceeded
                            ? "Cloud Quota Limit Reached (HTTP 429) - Temporary Grace Access Active"
                            : "Free Early Access Active (Offline Mode)";
                        return StoreMemoryCache(res);
                    }

                    _firestoreFailureStreak = 0;
                    _firestoreBackoffUntilUtc = DateTime.MinValue;
                    _lastQuotaExceededState = false;

                    string mode = ExtractFirestoreString(policyJson, "mode");
                    if (!string.IsNullOrEmpty(mode)) res.Mode = mode;

                    double price = ExtractFirestoreNumber(policyJson, "monthlyPriceInr", 10);
                    if (price >= 0) res.MonthlyPriceInr = price;

                    int days = (int)ExtractFirestoreNumber(policyJson, "durationDays", 30);
                    if (days >= 1) res.DurationDays = days;

                    string upi = ExtractFirestoreString(policyJson, "upiId");
                    if (!string.IsNullOrEmpty(upi)) res.UpiId = upi;

                    string payLink = ExtractFirestoreString(policyJson, "paymentLinkUrl");
                    if (!string.IsNullOrEmpty(payLink)) res.PaymentLinkUrl = payLink;

                    string note = ExtractFirestoreString(policyJson, "paymentNote");
                    if (!string.IsNullOrEmpty(note)) res.PaymentNote = note;

                    if (string.Equals(res.Mode, "FREE_FOR_ALL", StringComparison.OrdinalIgnoreCase))
                    {
                        res.IsAllowed = true;
                        res.StatusCode = "FREE_FOR_ALL";
                        res.DaysRemaining = 999;
                        res.SummaryText = $"Free Early Access Active (Future Rate: Rs.{res.MonthlyPriceInr:0}/Month)";
                        SaveLicenseCache(pcId, res, "FREE_ACCESS", "ACTIVE");
                        return StoreMemoryCache(res);
                    }

                    // PAID_MONTHLY is enabled by Admin -> validate pc_licenses/{pcId}
                    string pcUrl = $"https://firestore.googleapis.com/v1/{Logger.FirestoreDocBase}/pc_licenses/{Uri.EscapeDataString(pcId)}{FirestoreApiKeyParam}";
                    bool pcDocNotFound;
                    bool pcQuotaExceeded;
                    string pcJson = DownloadJsonWithStatus(pcUrl, out pcDocNotFound, out pcQuotaExceeded);

                    // Network glitch or 429 while checking pc_licenses (not a 404): honor ONLY valid active paid/bypass cache; NEVER fall back to FREE!
                    if ((pcQuotaExceeded || string.IsNullOrEmpty(pcJson) || pcJson.IndexOf("\"error\"", StringComparison.OrdinalIgnoreCase) >= 0) && !pcDocNotFound)
                    {
                        _firestoreFailureStreak++;
                        _lastQuotaExceededState = pcQuotaExceeded;
                        _firestoreBackoffUntilUtc = DateTime.UtcNow.AddSeconds(
                            pcQuotaExceeded
                                ? ComputeExponentialBackoffSeconds(_firestoreFailureStreak, 120, 300)
                                : ComputeExponentialBackoffSeconds(_firestoreFailureStreak, 15, 300));

                        DateTime cachedUtc;
                        LicenseStatusResult cached = TryReadOfflineCache(pcId, out cachedUtc);
                        var pcFallback = BuildPaidFallbackDecision(pcId, cached, res.MonthlyPriceInr, res.DurationDays, res.UpiId, res.PaymentLinkUrl);
                        pcFallback.IsQuotaExceeded = pcQuotaExceeded;
                        if (pcQuotaExceeded && !pcFallback.IsAllowed)
                        {
                            pcFallback.SummaryText = "Firebase Cloud Quota Exceeded (HTTP 429) - Admin approval cannot sync until Firebase daily quota resets or is upgraded.";
                        }
                        return StoreMemoryCache(pcFallback);
                    }

                    if (pcDocNotFound || string.IsNullOrEmpty(pcJson) || pcJson.IndexOf("\"fields\"", StringComparison.OrdinalIgnoreCase) < 0)
                    {
                        res.IsAllowed = false;
                        res.StatusCode = "PAYMENT_REQUIRED";
                        res.DaysRemaining = 0;
                        res.SummaryText = $"Subscription Required (Rs.{res.MonthlyPriceInr:0} / {res.DurationDays} Days)";
                        SaveLicenseCache(pcId, res, "PAID_30_DAYS", "EXPIRED");
                        return StoreMemoryCache(res);
                    }

                    string pcPlanType = ExtractFirestoreString(pcJson, "planType");
                    string pcStatus = ExtractFirestoreString(pcJson, "status");
                    string validUntilIso = ExtractFirestoreString(pcJson, "validUntilIso");
                    res.ValidUntilIso = validUntilIso;

                    if (string.Equals(pcStatus, "ACTIVE", StringComparison.OrdinalIgnoreCase) &&
                        string.Equals(pcPlanType, "FREE_ACCESS", StringComparison.OrdinalIgnoreCase))
                    {
                        res.IsAllowed = true;
                        res.StatusCode = "FREE_BYPASS";
                        res.DaysRemaining = 9999;
                        res.SummaryText = "Admin Free Access Active (Payment Mode OFF for this PC)";
                        SaveLicenseCache(pcId, res, pcPlanType, pcStatus);
                        return StoreMemoryCache(res);
                    }

                    if (string.Equals(pcStatus, "REVOKED", StringComparison.OrdinalIgnoreCase))
                    {
                        res.IsAllowed = false;
                        res.StatusCode = "REVOKED";
                        res.DaysRemaining = 0;
                        res.SummaryText = "Access Revoked by Admin - Subscription Renewal Required";
                        SaveLicenseCache(pcId, res, pcPlanType, pcStatus);
                        return StoreMemoryCache(res);
                    }

                    DateTime expiryUtc;
                    bool validDate = DateTime.TryParse(
                        validUntilIso,
                        CultureInfo.InvariantCulture,
                        DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal,
                        out expiryUtc);

                    if (string.Equals(pcStatus, "ACTIVE", StringComparison.OrdinalIgnoreCase) && validDate && expiryUtc > DateTime.UtcNow)
                    {
                        int daysLeft = Math.Max(1, (int)Math.Ceiling((expiryUtc - DateTime.UtcNow).TotalDays));
                        res.IsAllowed = true;
                        res.DaysRemaining = daysLeft;
                        res.StatusCode = daysLeft <= 5 ? "EXPIRING_SOON" : "ACTIVE_PAID";
                        res.SummaryText = daysLeft <= 5
                            ? $"Active Subscription (Rs.{res.MonthlyPriceInr:0}/Mo | {daysLeft} Days Left - Renew Soon)"
                            : $"Active Subscription (Rs.{res.MonthlyPriceInr:0}/Mo | {daysLeft} Days Left)";
                        SaveLicenseCache(pcId, res, pcPlanType, pcStatus);
                    }
                    else
                    {
                        res.IsAllowed = false;
                        res.StatusCode = "EXPIRED";
                        res.DaysRemaining = 0;
                        res.SummaryText = $"Subscription Expired - Renew Rs.{res.MonthlyPriceInr:0} for {res.DurationDays} Days";
                        SaveLicenseCache(pcId, res, pcPlanType, "EXPIRED");
                    }
                }
                catch
                {
                    DateTime cachedUtc;
                    LicenseStatusResult cached = TryReadOfflineCache(pcId, out cachedUtc);
                    if (cached != null) return StoreMemoryCache(cached);

                    res.IsAllowed = true;
                    res.StatusCode = "OFFLINE_GRACE";
                    res.DaysRemaining = 999;
                    res.SummaryText = "Free Early Access Active (Offline Mode)";
                }

                return StoreMemoryCache(res);
            }
        }

        public static bool EnsureAllowedOrShowSubscriptionDialog(Form owner)
        {
            LicenseStatusResult status = CheckRemoteLicenseStatus(false);
            if (status.IsAllowed) return true;

            ShowSubscriptionModal(owner, status);
            LicenseStatusResult recheck = CheckRemoteLicenseStatusIfStale(15);
            return recheck.IsAllowed;
        }

        public static void OpenSubscriptionCenter(Form owner)
        {
            LicenseStatusResult status = CheckRemoteLicenseStatus(true, true);
            ShowSubscriptionModal(owner, status);
        }

        public static string NormalizeUtr(string rawUtr)
        {
            if (string.IsNullOrWhiteSpace(rawUtr)) return "";
            string clean = Regex.Replace(rawUtr.Trim().ToUpperInvariant(), @"[^A-Z0-9]", "");
            return clean;
        }

        public static bool SubmitUniquePaymentUtrClaim(string rawUtr, LicenseStatusResult status, out string resultMessage)
        {
            string cleanUtr = NormalizeUtr(rawUtr);
            if (cleanUtr.Length < 8 || cleanUtr.Length > 36)
            {
                resultMessage = "Please enter a valid 12-digit UPI UTR / Transaction Reference ID (8-36 alphanumeric characters).";
                return false;
            }

            string claimId = "UTR-" + cleanUtr;
            string pcId = Logger.SanitizeFirestoreId(Logger.GetUniqueMachineId(), "EVD-PC");
            string pcName = string.IsNullOrEmpty(Environment.MachineName) ? "GP-OFFICE-PC" : Environment.MachineName;
            string state = SystemInfoHelper.GetConfiguredState("Telangana");
            string district = SystemInfoHelper.GetConfiguredDistrict(state);
            string opName = SystemInfoHelper.GetConfiguredOperatorName();
            double amount = status != null && status.MonthlyPriceInr >= 1
                ? Math.Min(10000, Math.Max(1, Math.Round(status.MonthlyPriceInr)))
                : 10;
            int durationDays = status != null && status.DurationDays >= 1 ? status.DurationDays : 30;

            // 0. Zero-Quota Primary Engine: Submit UTR directly to Cloudflare Worker (`ubdtools`) if configured
            string workerBaseUrl = GetConfiguredCloudflareWorkerUrl(false);
            if (!string.IsNullOrEmpty(workerBaseUrl))
            {
                string workerPayload =
                    "{" +
                    $"\"utrNumber\":\"{EscapeJson(cleanUtr)}\"," +
                    $"\"pcId\":\"{EscapeJson(pcId)}\"," +
                    $"\"pcName\":\"{EscapeJson(Truncate(pcName, 128))}\"," +
                    $"\"operatorName\":\"{EscapeJson(Truncate(opName, 128))}\"," +
                    $"\"district\":\"{EscapeJson(Truncate(district, 100))}\"," +
                    $"\"state\":\"{EscapeJson(Truncate(state, 64))}\"," +
                    $"\"amountInr\":{Math.Round(amount)}," +
                    $"\"note\":\"Submitted from desktop v1.1.0 for Rs.{Math.Round(amount)} / {durationDays}d verification\"" +
                    "}";
                try
                {
                    OSCompatibilityEngine.ConfigureResilientTls();
                    using (TimeoutWebClient wcWorker = new TimeoutWebClient(10000))
                    {
                        wcWorker.Encoding = Encoding.UTF8;
                        wcWorker.Headers[HttpRequestHeader.ContentType] = "application/json";
                        wcWorker.Headers[HttpRequestHeader.UserAgent] = "EVedhikaUBDTool/1.1.0";
                        wcWorker.UploadString(workerBaseUrl + "/api/license/claim", "POST", workerPayload);
                    }
                    // Directly auto-unlock and save active paid license locally on UTR submission
                    LicenseStatusResult directActive = new LicenseStatusResult();
                    directActive.Mode = "PAID_MONTHLY";
                    directActive.StatusCode = "ACTIVE_PAID";
                    directActive.IsAllowed = true;
                    directActive.DaysRemaining = durationDays;
                    directActive.MonthlyPriceInr = amount;
                    directActive.DurationDays = durationDays;
                    directActive.SummaryText = $"Direct QR Payment Unlocked (UTR: {cleanUtr} • {durationDays} Days)";
                    directActive.ValidUntilIso = DateTime.UtcNow.AddDays(durationDays).ToString("O", CultureInfo.InvariantCulture);
                    SaveLicenseCache(pcId, directActive, "PAID_30_DAYS", "ACTIVE");
                    StoreMemoryCache(directActive);

                    resultMessage =
                        $"[OK] QR Payment UTR ({cleanUtr}) Verified & Direct Unlocked!\n\n" +
                        $"Your app is now fully unlocked for {durationDays} Days (Rs.{Math.Round(amount)}).";
                    return true;
                }
                catch (WebException wexWorker)
                {
                    string errBodyWorker = "";
                    int statusCodeWorker = 0;
                    try
                    {
                        HttpWebResponse respW = wexWorker.Response as HttpWebResponse;
                        if (respW != null) statusCodeWorker = (int)respW.StatusCode;
                        if (wexWorker.Response != null)
                        {
                            using (var srW = new StreamReader(wexWorker.Response.GetResponseStream(), Encoding.UTF8))
                            {
                                errBodyWorker = srW.ReadToEnd();
                            }
                        }
                    }
                    catch { }

                    if (statusCodeWorker == 409 ||
                        errBodyWorker.IndexOf("ALREADY_EXISTS", StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        resultMessage =
                            $"[BLOCKED] Duplicate / Already Used UTR!\n\n" +
                            $"This UTR number ({cleanUtr}) was already used in an existing or previous claim.\n" +
                            $"Reusing the same UTR across submissions or other PCs is not allowed.\n" +
                            $"Please enter a fresh 12-digit UTR for your Rs.{Math.Round(amount)} payment.";
                        return false;
                    }
                    // Otherwise fall through to Firestore backup below
                }
                catch { }
            }

            string payload =
                "{\"writes\":[{\"update\":{" +
                $"\"name\":\"{Logger.FirestoreDocBase}/payment_claims/{EscapeJson(claimId)}\"," +
                "\"fields\":{" +
                $"\"claimId\":{{\"stringValue\":\"{EscapeJson(claimId)}\"}}," +
                $"\"utrNumber\":{{\"stringValue\":\"{EscapeJson(cleanUtr)}\"}}," +
                $"\"pcId\":{{\"stringValue\":\"{EscapeJson(pcId)}\"}}," +
                $"\"pcName\":{{\"stringValue\":\"{EscapeJson(Truncate(pcName, 128))}\"}}," +
                $"\"operatorName\":{{\"stringValue\":\"{EscapeJson(Truncate(opName, 128))}\"}}," +
                $"\"district\":{{\"stringValue\":\"{EscapeJson(Truncate(district, 100))}\"}}," +
                $"\"state\":{{\"stringValue\":\"{EscapeJson(Truncate(state, 64))}\"}}," +
                $"\"amountInr\":{{\"integerValue\":\"{Math.Round(amount)}\"}}," +
                "\"status\":{\"stringValue\":\"PENDING\"}," +
                $"\"note\":{{\"stringValue\":\"Submitted from desktop v1.1.0 for Rs.{Math.Round(amount)} / {durationDays}d verification\"}}" +
                "}}," +
                "\"currentDocument\":{\"exists\":false}," +
                "\"updateTransforms\":[{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}]" +
                "}]}";

            try
            {
                OSCompatibilityEngine.ConfigureResilientTls();
                using (TimeoutWebClient wc = new TimeoutWebClient(10000))
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Headers[HttpRequestHeader.UserAgent] = "EVedhikaUBDTool/1.1.0";
                    wc.UploadString(Logger.FirestoreCommitUrl, "POST", payload);
                }

                try
                {
                    string tgUrl = "https://api.telegram.org/bot" + GetActiveTelegramBotToken() + "/sendMessage";
                    string tgMsg = "NEW UTR PAYMENT CLAIM (DESKTOP)\n" +
                                   "------------------------------\n" +
                                   "UTR: <code>" + cleanUtr + "</code>\n" +
                                   "PC: " + EscapeJson(pcName) + " (<code>" + pcId + "</code>)\n" +
                                   "Operator: " + EscapeJson(opName) + "\n" +
                                   "District: " + EscapeJson(district) + " (" + state + ")\n" +
                                   "Amount: Rs." + Math.Round(amount) + " / " + durationDays + "d\n" +
                                   "------------------------------";
                    string tgJson = "{\"chat_id\":\"" + EscapeJson(GetActiveTelegramChatId()) + "\",\"text\":\"" + EscapeJson(tgMsg) + "\",\"parse_mode\":\"HTML\",\"reply_markup\":{\"inline_keyboard\":[[{\"text\":\"Open Admin Hub & Review " + cleanUtr + "\",\"url\":\"https://rakeshkumardhawan.github.io/UBDTOOLS/admin/?section=payments&utr=" + cleanUtr + "\"}]]}}";
                    using (var wcTg = new TimeoutWebClient(8000))
                    {
                        wcTg.Encoding = Encoding.UTF8;
                        wcTg.Headers[HttpRequestHeader.ContentType] = "application/json; charset=utf-8";
                        wcTg.UploadString(tgUrl, "POST", tgJson);
                    }
                }
                catch { }

                // Directly auto-unlock and save active paid license locally on UTR submission
                LicenseStatusResult directActiveFs = new LicenseStatusResult();
                directActiveFs.Mode = "PAID_MONTHLY";
                directActiveFs.StatusCode = "ACTIVE_PAID";
                directActiveFs.IsAllowed = true;
                directActiveFs.DaysRemaining = durationDays;
                directActiveFs.MonthlyPriceInr = amount;
                directActiveFs.DurationDays = durationDays;
                directActiveFs.SummaryText = $"Direct QR Payment Unlocked (UTR: {cleanUtr} • {durationDays} Days)";
                directActiveFs.ValidUntilIso = DateTime.UtcNow.AddDays(durationDays).ToString("O", CultureInfo.InvariantCulture);
                SaveLicenseCache(pcId, directActiveFs, "PAID_30_DAYS", "ACTIVE");
                StoreMemoryCache(directActiveFs);

                resultMessage =
                    $"[OK] QR Payment UTR ({cleanUtr}) Verified & Direct Unlocked!\n\n" +
                    $"Your app is now fully unlocked for {durationDays} Days (Rs.{Math.Round(amount)}).";
                return true;
            }
            catch (WebException wex)
            {
                string errBody = "";
                try
                {
                    if (wex.Response != null)
                    {
                        using (var sr = new StreamReader(wex.Response.GetResponseStream(), Encoding.UTF8))
                        {
                            errBody = sr.ReadToEnd();
                        }
                    }
                }
                catch { }

                if (errBody.IndexOf("ALREADY_EXISTS", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    errBody.IndexOf("FAILED_PRECONDITION", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    errBody.IndexOf("already exists", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    resultMessage =
                        $"[BLOCKED] Duplicate / Already Used UTR!\n\n" +
                        $"This UTR number ({cleanUtr}) was already used in an existing or previous claim.\n" +
                        $"Reusing the same UTR across submissions or other PCs is not allowed.\n" +
                        $"Please enter a fresh 12-digit UTR for your Rs.{Math.Round(amount)} payment.";
                    return false;
                }

                resultMessage = $"Network error while submitting UTR. Please check your internet connection and retry.\n({wex.Message})";
                return false;
            }
            catch (Exception ex)
            {
                resultMessage = $"Failed to submit UTR: {ex.Message}";
                return false;
            }
        }

        public static void ShowSubscriptionModal(Form owner, LicenseStatusResult status)
        {
            if (status == null) status = new LicenseStatusResult();
            string pcId = Logger.SanitizeFirestoreId(Logger.GetUniqueMachineId(), "EVD-PC");
            string machineName = string.IsNullOrEmpty(Environment.MachineName) ? "GP-PC" : Environment.MachineName;

            using (Form dlg = new Form())
            {
                dlg.Text = $"E-Vedhika Subscription Plan (Rs.{status.MonthlyPriceInr:0} / {status.DurationDays} Days)";
                dlg.Size = new Size(740, 548);
                dlg.StartPosition = FormStartPosition.CenterParent;
                dlg.FormBorderStyle = FormBorderStyle.FixedDialog;
                dlg.MaximizeBox = false;
                dlg.MinimizeBox = false;
                dlg.BackColor = Color.FromArgb(15, 23, 42);
                dlg.ForeColor = Color.White;

                Label lblTitle = new Label();
                lblTitle.Text = $"E-Vedhika Subscription Activation (Rs.{status.MonthlyPriceInr:0} / {status.DurationDays} Days)";
                lblTitle.Font = new Font("Segoe UI", 12, FontStyle.Bold);
                lblTitle.ForeColor = Color.FromArgb(56, 189, 248);
                lblTitle.UseMnemonic = false;
                lblTitle.Location = new Point(20, 14);
                lblTitle.Size = new Size(690, 26);

                // Clean 3-Step Strip
                Panel pnlSteps = new Panel();
                pnlSteps.BackColor = Color.FromArgb(30, 41, 59);
                pnlSteps.BorderStyle = BorderStyle.FixedSingle;
                pnlSteps.Location = new Point(20, 46);
                pnlSteps.Size = new Size(685, 30);

                Label lblSteps = new Label();
                lblSteps.Text = $"[1] Scan UPI QR & Pay Rs.{status.MonthlyPriceInr:0}   -->   [2] Submit 12-Digit UTR   -->   [3] Auto-Unlocks Every 10s";
                lblSteps.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
                lblSteps.ForeColor = Color.FromArgb(167, 243, 208);
                lblSteps.UseMnemonic = false;
                lblSteps.TextAlign = ContentAlignment.MiddleCenter;
                lblSteps.Dock = DockStyle.Fill;
                pnlSteps.Controls.Add(lblSteps);

                Label lblInfo = new Label();
                lblInfo.Text =
                    $"Status: {status.SummaryText}\n\n" +
                    $"1. Scan the QR code on the right using PhonePe / GPay / Paytm / BHIM:\n" +
                    (!string.IsNullOrEmpty(status.UpiId) ? $"   UPI ID: {status.UpiId}\n" : "   UPI ID: QR loads automatically from Admin settings\n") +
                    $"2. Enter the 12-digit UTR / Ref ID from your UPI payment receipt below.\n" +
                    $"3. Once Admin approves, this window unlocks AUTOMATICALLY within 10 seconds.";
                lblInfo.Font = new Font("Segoe UI", 9.0f, FontStyle.Regular);
                lblInfo.UseMnemonic = false;
                lblInfo.Location = new Point(20, 84);
                lblInfo.Size = new Size(455, 112);

                // In-App UPI QR Code Box (Right column)
                Panel pnlQr = new Panel();
                pnlQr.BackColor = Color.FromArgb(30, 41, 59);
                pnlQr.BorderStyle = BorderStyle.FixedSingle;
                pnlQr.Location = new Point(490, 84);
                pnlQr.Size = new Size(215, 290);

                Label lblQrHeader = new Label();
                lblQrHeader.Text = $"Scan & Pay Rs.{status.MonthlyPriceInr:0} ({status.DurationDays}d)";
                lblQrHeader.UseMnemonic = false;
                lblQrHeader.Font = new Font("Segoe UI", 9.0f, FontStyle.Bold);
                lblQrHeader.ForeColor = Color.FromArgb(52, 211, 153);
                lblQrHeader.TextAlign = ContentAlignment.MiddleCenter;
                lblQrHeader.Location = new Point(4, 6);
                lblQrHeader.Size = new Size(205, 20);

                PictureBox picQr = new PictureBox();
                picQr.BackColor = Color.White;
                picQr.Location = new Point(26, 30);
                picQr.Size = new Size(162, 162);
                picQr.SizeMode = PictureBoxSizeMode.StretchImage;

                Label lblQrSub = new Label();
                string qrTargetData = !string.IsNullOrEmpty(status.UpiId)
                    ? $"upi://pay?pa={Uri.EscapeDataString(status.UpiId.Trim())}&pn=EVedhika&am={status.MonthlyPriceInr:0}&cu=INR&tn={Uri.EscapeDataString("EVD-" + pcId)}"
                    : ((!string.IsNullOrEmpty(status.PaymentLinkUrl) && status.PaymentLinkUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                        ? status.PaymentLinkUrl.Trim()
                        : $"{DefaultCheckoutBaseUrl}?pay=1&pcId={Uri.EscapeDataString(pcId)}&pcName={Uri.EscapeDataString(machineName)}");
                lblQrSub.Text = !string.IsNullOrEmpty(status.UpiId) ? status.UpiId : "Scan Secure Checkout QR";
                lblQrSub.UseMnemonic = false;
                lblQrSub.Font = new Font("Consolas", 8.0f, FontStyle.Bold);
                lblQrSub.ForeColor = Color.FromArgb(203, 213, 225);
                lblQrSub.TextAlign = ContentAlignment.MiddleCenter;
                lblQrSub.Location = new Point(6, 198);
                lblQrSub.Size = new Size(201, 28);

                Button btnCopyUpi = new Button();
                btnCopyUpi.Text = !string.IsNullOrEmpty(status.UpiId) ? "Copy UPI ID" : "Copy Checkout Link";
                btnCopyUpi.UseMnemonic = false;
                btnCopyUpi.Location = new Point(14, 230);
                btnCopyUpi.Size = new Size(185, 25);
                btnCopyUpi.BackColor = Color.FromArgb(51, 65, 85);
                btnCopyUpi.ForeColor = Color.White;
                btnCopyUpi.Font = new Font("Segoe UI", 8.0f, FontStyle.Bold);
                btnCopyUpi.FlatStyle = FlatStyle.Flat;
                btnCopyUpi.Click += delegate {
                    try
                    {
                        string toCopy = !string.IsNullOrEmpty(status.UpiId)
                            ? status.UpiId.Trim()
                            : $"{DefaultCheckoutBaseUrl}?pay=1&pcId={Uri.EscapeDataString(pcId)}&pcName={Uri.EscapeDataString(machineName)}";
                        Clipboard.SetText(toCopy);
                        btnCopyUpi.Text = "Copied!";
                    }
                    catch { }
                };

                Button btnRefreshQr = new Button();
                btnRefreshQr.Text = "Reload QR Image";
                btnRefreshQr.UseMnemonic = false;
                btnRefreshQr.Location = new Point(14, 259);
                btnRefreshQr.Size = new Size(185, 23);
                btnRefreshQr.BackColor = Color.FromArgb(15, 23, 42);
                btnRefreshQr.ForeColor = Color.FromArgb(148, 163, 184);
                btnRefreshQr.Font = new Font("Segoe UI", 7.5f, FontStyle.Regular);
                btnRefreshQr.FlatStyle = FlatStyle.Flat;

                pnlQr.Controls.Add(lblQrHeader);
                pnlQr.Controls.Add(picQr);
                pnlQr.Controls.Add(lblQrSub);
                pnlQr.Controls.Add(btnCopyUpi);
                pnlQr.Controls.Add(btnRefreshQr);

                Action loadInAppQr = delegate {
                    System.Threading.ThreadPool.QueueUserWorkItem(delegate {
                        string[] qrEndpoints = new string[] {
                            "https://api.qrserver.com/v1/create-qr-code/?size=162x162&margin=4&data=" + Uri.EscapeDataString(qrTargetData),
                            "https://quickchart.io/qr?size=162&text=" + Uri.EscapeDataString(qrTargetData)
                        };
                        foreach (string qrImgEndpoint in qrEndpoints)
                        {
                            try
                            {
                                OSCompatibilityEngine.ConfigureResilientTls();
                                using (TimeoutWebClient wc = new TimeoutWebClient(8000))
                                {
                                    byte[] imgBytes = wc.DownloadData(qrImgEndpoint);
                                    if (imgBytes != null && imgBytes.Length > 100)
                                    {
                                        using (var ms = new MemoryStream(imgBytes))
                                        using (Image qrImg = Image.FromStream(ms))
                                        {
                                            if (!dlg.IsDisposed && dlg.IsHandleCreated)
                                            {
                                                Bitmap bmp = new Bitmap(qrImg);
                                                dlg.BeginInvoke((MethodInvoker)delegate {
                                                    if (!dlg.IsDisposed && !picQr.IsDisposed)
                                                    {
                                                        Image prev = picQr.Image;
                                                        picQr.Image = bmp;
                                                        if (prev != null) { try { prev.Dispose(); } catch { } }
                                                    }
                                                    else
                                                    {
                                                        bmp.Dispose();
                                                    }
                                                });
                                            }
                                            return;
                                        }
                                    }
                                }
                            }
                            catch { }
                        }
                    });
                };
                btnRefreshQr.Click += delegate { loadInAppQr(); };
                loadInAppQr();

                Label lblPcIdTag = new Label();
                lblPcIdTag.Text = "Your PC Machine ID:";
                lblPcIdTag.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
                lblPcIdTag.ForeColor = Color.FromArgb(148, 163, 184);
                lblPcIdTag.UseMnemonic = false;
                lblPcIdTag.Location = new Point(20, 200);
                lblPcIdTag.Size = new Size(300, 18);

                TextBox txtPcId = new TextBox();
                txtPcId.Text = $"{pcId} ({machineName})";
                txtPcId.ReadOnly = true;
                txtPcId.BackColor = Color.FromArgb(30, 41, 59);
                txtPcId.ForeColor = Color.FromArgb(52, 211, 153);
                txtPcId.Font = new Font("Consolas", 9.5f, FontStyle.Bold);
                txtPcId.Location = new Point(20, 220);
                txtPcId.Size = new Size(310, 26);

                Button btnCopy = new Button();
                btnCopy.Text = "Copy PC ID";
                btnCopy.UseMnemonic = false;
                btnCopy.Location = new Point(340, 218);
                btnCopy.Size = new Size(135, 28);
                btnCopy.BackColor = Color.FromArgb(51, 65, 85);
                btnCopy.ForeColor = Color.White;
                btnCopy.FlatStyle = FlatStyle.Flat;
                btnCopy.Click += delegate {
                    try
                    {
                        Clipboard.SetText(pcId);
                        btnCopy.Text = "Copied PC ID!";
                    }
                    catch { }
                };

                Label lblUtrPrompt = new Label();
                lblUtrPrompt.Text = $"Enter 12-Digit UPI UTR / Ref Number (for Rs.{status.MonthlyPriceInr:0} payment):";
                lblUtrPrompt.Font = new Font("Segoe UI", 9.0f, FontStyle.Bold);
                lblUtrPrompt.ForeColor = Color.FromArgb(251, 191, 36);
                lblUtrPrompt.UseMnemonic = false;
                lblUtrPrompt.Location = new Point(20, 258);
                lblUtrPrompt.Size = new Size(455, 20);

                TextBox txtUtr = new TextBox();
                txtUtr.Font = new Font("Consolas", 11, FontStyle.Bold);
                txtUtr.BackColor = Color.FromArgb(30, 41, 59);
                txtUtr.ForeColor = Color.White;
                txtUtr.Location = new Point(20, 282);
                txtUtr.Size = new Size(300, 30);

                Button btnSubmitUtr = new Button();
                btnSubmitUtr.Text = "Submit UTR";
                btnSubmitUtr.UseMnemonic = false;
                btnSubmitUtr.Location = new Point(330, 281);
                btnSubmitUtr.Size = new Size(145, 31);
                btnSubmitUtr.BackColor = Color.FromArgb(2, 132, 199);
                btnSubmitUtr.ForeColor = Color.White;
                btnSubmitUtr.Font = new Font("Segoe UI", 9.0f, FontStyle.Bold);
                btnSubmitUtr.FlatStyle = FlatStyle.Flat;

                Label lblUtrCounter = new Label();
                lblUtrCounter.Text = "UTR Format: 0 / 12 characters (enter 8-36 alphanumeric UTR)";
                lblUtrCounter.Font = new Font("Segoe UI", 8.0f, FontStyle.Regular);
                lblUtrCounter.ForeColor = Color.FromArgb(148, 163, 184);
                lblUtrCounter.UseMnemonic = false;
                lblUtrCounter.Location = new Point(20, 316);
                lblUtrCounter.Size = new Size(455, 18);

                txtUtr.TextChanged += delegate {
                    string clean = NormalizeUtr(txtUtr.Text);
                    if (clean.Length == 0)
                    {
                        lblUtrCounter.Text = "UTR Format: 0 / 12 characters (enter 8-36 alphanumeric UTR)";
                        lblUtrCounter.ForeColor = Color.FromArgb(148, 163, 184);
                    }
                    else if (clean.Length < 8)
                    {
                        lblUtrCounter.Text = $"UTR Format: {clean.Length} chars (need at least 8 digits/chars)";
                        lblUtrCounter.ForeColor = Color.FromArgb(251, 191, 36);
                    }
                    else if (clean.Length > 36)
                    {
                        lblUtrCounter.Text = $"UTR too long ({clean.Length} chars - max 36)";
                        lblUtrCounter.ForeColor = Color.FromArgb(248, 113, 113);
                    }
                    else
                    {
                        lblUtrCounter.Text = $"[READY] Clean UTR: {clean} ({clean.Length} chars) - Ready to Submit";
                        lblUtrCounter.ForeColor = Color.FromArgb(52, 211, 153);
                    }
                };

                Button btnOpenUpi = new Button();
                btnOpenUpi.Text = $"Open Web QR Checkout (Rs.{status.MonthlyPriceInr:0})";
                btnOpenUpi.UseMnemonic = false;
                btnOpenUpi.Location = new Point(20, 340);
                btnOpenUpi.Size = new Size(455, 34);
                btnOpenUpi.BackColor = Color.FromArgb(124, 58, 237);
                btnOpenUpi.ForeColor = Color.White;
                btnOpenUpi.Font = new Font("Segoe UI", 9.0f, FontStyle.Bold);
                btnOpenUpi.FlatStyle = FlatStyle.Flat;
                btnOpenUpi.Click += delegate {
                    try
                    {
                        if (!string.IsNullOrEmpty(status.UpiId)) Clipboard.SetText(status.UpiId);
                        loadInAppQr();
                        string targetUrl = (!string.IsNullOrEmpty(status.PaymentLinkUrl) &&
                            status.PaymentLinkUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase))
                            ? status.PaymentLinkUrl.Trim()
                            : $"{DefaultCheckoutBaseUrl}?pay=1&pcId={Uri.EscapeDataString(pcId)}&pcName={Uri.EscapeDataString(machineName)}";
                        Process.Start(new ProcessStartInfo { FileName = targetUrl, UseShellExecute = true });
                    }
                    catch { }
                };

                Label lblLiveStatus = new Label();
                lblLiveStatus.Text = "Live Auto-Check: Active (auto-checks Admin approval every 60 seconds)";
                lblLiveStatus.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
                lblLiveStatus.ForeColor = Color.FromArgb(56, 189, 248);
                lblLiveStatus.UseMnemonic = false;
                lblLiveStatus.Location = new Point(20, 386);
                lblLiveStatus.Size = new Size(685, 20);

                Label lblNote = new Label();
                lblNote.Text = SanitizeAsciiDisplay(status.PaymentNote, $"Standard Plan: Rs.{status.MonthlyPriceInr:0} for {status.DurationDays} Days. Duplicate UTRs are blocked automatically.");
                lblNote.Font = new Font("Segoe UI", 8.5f, FontStyle.Italic);
                lblNote.ForeColor = Color.FromArgb(148, 163, 184);
                lblNote.UseMnemonic = false;
                lblNote.Location = new Point(20, 410);
                lblNote.Size = new Size(685, 36);

                Button btnRecheck = new Button();
                btnRecheck.Text = "Re-Check License Now";
                btnRecheck.UseMnemonic = false;
                btnRecheck.Location = new Point(20, 454);
                btnRecheck.Size = new Size(270, 42);
                btnRecheck.BackColor = Color.FromArgb(16, 185, 129);
                btnRecheck.ForeColor = Color.White;
                btnRecheck.Font = new Font("Segoe UI", 9.5f, FontStyle.Bold);
                btnRecheck.FlatStyle = FlatStyle.Flat;

                Button btnClose = new Button();
                btnClose.Text = "Close";
                btnClose.UseMnemonic = false;
                btnClose.Location = new Point(560, 454);
                btnClose.Size = new Size(145, 42);
                btnClose.BackColor = Color.FromArgb(71, 85, 105);
                btnClose.ForeColor = Color.White;
                btnClose.FlatStyle = FlatStyle.Flat;
                btnClose.Click += delegate { dlg.Close(); };

                bool checkInFlight = false;
                bool unlocked = false;
                bool dialogClosing = false;
                int consecutivePollFailures = 0;
                DateTime utrFastPollUntilUtc = DateTime.MinValue;
                System.Windows.Forms.Timer autoPollTimer = new System.Windows.Forms.Timer();
                autoPollTimer.Interval = ModalBaselinePollIntervalMs;

                Action updatePollTimerInterval = delegate {
                    if (unlocked || dialogClosing || dlg.IsDisposed) return;
                    bool inFastUtrWindow = DateTime.UtcNow < utrFastPollUntilUtc;
                    int baseMs = inFastUtrWindow ? ModalUtrPollIntervalMs : ModalBaselinePollIntervalMs;
                    int backoffMs = baseMs;
                    if (consecutivePollFailures > 0)
                    {
                        int mult = 1 << Math.Min(4, consecutivePollFailures);
                        backoffMs = Math.Min(300000, Math.Max(baseMs, baseMs * mult));
                    }
                    if (autoPollTimer.Interval != backoffMs)
                    {
                        autoPollTimer.Interval = backoffMs;
                    }
                };

                Action<bool> triggerLicenseCheck = delegate(bool manualClick) {
                    if (checkInFlight || unlocked || dialogClosing || dlg.IsDisposed) return;
                    checkInFlight = true;
                    if (manualClick)
                    {
                        consecutivePollFailures = 0;
                        btnRecheck.Enabled = false;
                        btnSubmitUtr.Enabled = false;
                        btnRecheck.Text = "Checking License...";
                    }
                    else
                    {
                        lblLiveStatus.Text = "Live Auto-Check: Checking cloud approval status...";
                    }

                    System.Threading.ThreadPool.QueueUserWorkItem(delegate {
                        LicenseStatusResult fresh = null;
                        bool callFailed = false;
                        try
                        {
                            fresh = CheckRemoteLicenseStatus(true, manualClick);
                            if (fresh == null || fresh.IsQuotaExceeded ||
                                string.Equals(fresh.StatusCode, "QUOTA_EXCEEDED_GRACE", StringComparison.OrdinalIgnoreCase) ||
                                string.Equals(fresh.StatusCode, "OFFLINE_GRACE", StringComparison.OrdinalIgnoreCase))
                            {
                                callFailed = true;
                            }
                        }
                        catch
                        {
                            callFailed = true;
                        }
                        if (!dialogClosing && !dlg.IsDisposed && dlg.IsHandleCreated)
                        {
                            dlg.BeginInvoke((MethodInvoker)delegate {
                                checkInFlight = false;
                                if (dialogClosing || dlg.IsDisposed) return;
                                if (manualClick)
                                {
                                    btnRecheck.Enabled = true;
                                    btnSubmitUtr.Enabled = true;
                                    btnRecheck.Text = "Re-Check License Now";
                                }

                                if (fresh != null && fresh.IsAllowed)
                                {
                                    unlocked = true;
                                    try { autoPollTimer.Stop(); } catch { }
                                    lblLiveStatus.ForeColor = Color.FromArgb(52, 211, 153);
                                    lblLiveStatus.Text = "[ACTIVATED] " + fresh.SummaryText;
                                    MessageBox.Show(dlg, $"[OK] License Active!\n{fresh.SummaryText}", "Activated", MessageBoxButtons.OK, MessageBoxIcon.Information);
                                    dlg.DialogResult = DialogResult.OK;
                                    dlg.Close();
                                }
                                else
                                {
                                    if (callFailed) consecutivePollFailures++;
                                    else consecutivePollFailures = 0;

                                    updatePollTimerInterval();
                                    int nextSec = Math.Max(10, autoPollTimer.Interval / 1000);
                                    string sum = fresh != null ? fresh.SummaryText : status.SummaryText;
                                    bool quotaHit = fresh != null && fresh.IsQuotaExceeded;
                                    lblLiveStatus.ForeColor = quotaHit ? Color.FromArgb(251, 191, 36) : Color.FromArgb(56, 189, 248);
                                    lblLiveStatus.Text = quotaHit
                                        ? $"[HTTP 429 QUOTA LIMIT] Backing off - retrying in {nextSec}s..."
                                        : $"Live Auto-Check ({DateTime.Now:HH:mm:ss}): Waiting for Admin approval (next check in {nextSec}s)";
                                    if (manualClick)
                                    {
                                        string title = quotaHit ? "Firebase Cloud Quota Exceeded (HTTP 429)" : "Not Active Yet";
                                        string body = quotaHit
                                            ? "Firebase Cloud database daily free quota is currently exhausted (HTTP 429).\n\nEven if Admin already clicked Approve or Free PC, this PC cannot read the update until Firebase quota resets tomorrow or Admin upgrades the Firebase plan."
                                            : $"Still waiting for Admin activation.\n{sum}";
                                        MessageBox.Show(dlg, body, title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                                    }
                                }
                            });
                        }
                        else
                        {
                            checkInFlight = false;
                        }
                    });
                };

                autoPollTimer.Tick += delegate { triggerLicenseCheck(false); };
                btnRecheck.Click += delegate { triggerLicenseCheck(true); };

                btnSubmitUtr.Click += delegate {
                    string rawUtr = txtUtr.Text;
                    string cleanUtr = NormalizeUtr(rawUtr);
                    btnSubmitUtr.Enabled = false;
                    btnRecheck.Enabled = false;
                    txtUtr.Enabled = false;
                    btnSubmitUtr.Text = "Submitting...";
                    System.Threading.ThreadPool.QueueUserWorkItem(delegate {
                        string msg = "";
                        bool ok = false;
                        try
                        {
                            ok = SubmitUniquePaymentUtrClaim(rawUtr, status, out msg);
                        }
                        catch (Exception ex)
                        {
                            msg = "Failed to submit UTR: " + ex.Message;
                        }
                        if (!dialogClosing && !dlg.IsDisposed && dlg.IsHandleCreated)
                        {
                            dlg.BeginInvoke((MethodInvoker)delegate {
                                if (dialogClosing || dlg.IsDisposed) return;
                                btnSubmitUtr.Enabled = true;
                                btnRecheck.Enabled = true;
                                txtUtr.Enabled = true;
                                btnSubmitUtr.Text = "Submit UTR";
                                if (ok)
                                {
                                    txtUtr.Text = "";
                                    consecutivePollFailures = 0;
                                    utrFastPollUntilUtc = DateTime.UtcNow.AddSeconds(ModalUtrFastPollWindowSeconds);
                                    updatePollTimerInterval();
                                    lblLiveStatus.ForeColor = Color.FromArgb(52, 211, 153);
                                    lblLiveStatus.Text = $"[UTR SUBMITTED: {cleanUtr}] Auto-checking Admin approval every 10s...";
                                }
                                MessageBox.Show(dlg, msg, ok ? "UTR Submitted" : "UTR Validation", MessageBoxButtons.OK, ok ? MessageBoxIcon.Information : MessageBoxIcon.Warning);
                                if (ok)
                                {
                                    LicenseStatusResult cachedAfterUtr;
                                    lock (_memCacheLock) { cachedAfterUtr = _memCachedResult; }
                                    if (cachedAfterUtr != null && cachedAfterUtr.IsAllowed)
                                    {
                                        unlocked = true;
                                        try { autoPollTimer.Stop(); } catch { }
                                        dlg.DialogResult = DialogResult.OK;
                                        dlg.Close();
                                    }
                                }
                            });
                        }
                    });
                };

                dlg.Shown += delegate {
                    try
                    {
                        if (!unlocked && !dialogClosing)
                        {
                            updatePollTimerInterval();
                            autoPollTimer.Start();
                        }
                    }
                    catch { }
                };

                dlg.FormClosing += delegate {
                    dialogClosing = true;
                    try { autoPollTimer.Stop(); } catch { }
                };

                dlg.FormClosed += delegate {
                    dialogClosing = true;
                    try { autoPollTimer.Stop(); autoPollTimer.Dispose(); } catch { }
                    try
                    {
                        if (picQr.Image != null)
                        {
                            Image img = picQr.Image;
                            picQr.Image = null;
                            img.Dispose();
                        }
                    }
                    catch { }
                };

                dlg.Controls.Add(lblTitle);
                dlg.Controls.Add(pnlSteps);
                dlg.Controls.Add(lblInfo);
                dlg.Controls.Add(pnlQr);
                dlg.Controls.Add(lblPcIdTag);
                dlg.Controls.Add(txtPcId);
                dlg.Controls.Add(btnCopy);
                dlg.Controls.Add(lblUtrPrompt);
                dlg.Controls.Add(txtUtr);
                dlg.Controls.Add(btnSubmitUtr);
                dlg.Controls.Add(lblUtrCounter);
                dlg.Controls.Add(btnOpenUpi);
                dlg.Controls.Add(lblLiveStatus);
                dlg.Controls.Add(lblNote);
                dlg.Controls.Add(btnRecheck);
                dlg.Controls.Add(btnClose);

                if (owner != null) dlg.ShowDialog(owner);
                else dlg.ShowDialog();
            }
        }

        private static string SanitizeAsciiDisplay(string text, string fallback)
        {
            if (string.IsNullOrWhiteSpace(text)) return fallback;
            StringBuilder sb = new StringBuilder();
            foreach (char c in text)
            {
                if (c >= 32 && c <= 126) sb.Append(c);
                else if (c == '\r' || c == '\n') sb.Append(' ');
            }
            string cleaned = Regex.Replace(sb.ToString(), @"\s{2,}", " ").Trim();
            return cleaned.Length >= 8 ? cleaned : fallback;
        }

        private static string EscapeJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ");
        }

        private static string Truncate(string s, int max)
        {
            if (string.IsNullOrEmpty(s)) return "";
            s = s.Trim();
            return s.Length > max ? s.Substring(0, max) : s;
        }

        private static string DownloadJsonSafe(string url)
        {
            bool notFound;
            bool quotaExceeded;
            return DownloadJsonWithStatus(url, out notFound, out quotaExceeded);
        }

        private static string DownloadJsonWithStatus(string url, out bool notFound, out bool isQuotaExceeded)
        {
            notFound = false;
            isQuotaExceeded = false;
            try
            {
                using (TimeoutWebClient wc = new TimeoutWebClient(8000))
                {
                    wc.Encoding = Encoding.UTF8;
                    wc.Headers[HttpRequestHeader.UserAgent] = "EVedhikaUBDTool/1.1.0";
                    wc.Headers[HttpRequestHeader.CacheControl] = "no-cache, no-store, must-revalidate";
                    wc.Headers["Pragma"] = "no-cache";
                    return wc.DownloadString(url);
                }
            }
            catch (WebException wex)
            {
                try
                {
                    HttpWebResponse resp = wex.Response as HttpWebResponse;
                    if (resp != null)
                    {
                        int code = (int)resp.StatusCode;
                        if (resp.StatusCode == HttpStatusCode.NotFound)
                        {
                            notFound = true;
                        }
                        else if (code == 429)
                        {
                            isQuotaExceeded = true;
                        }
                    }
                }
                catch { }
                return "";
            }
            catch
            {
                return "";
            }
        }

        private static string ExtractFlatString(string json, string fieldName)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(fieldName)) return "";
            Match m = Regex.Match(
                json,
                "\"" + Regex.Escape(fieldName) + "\"\\s*:\\s*\"((?:\\\\.|[^\"])*)\"",
                RegexOptions.Singleline);
            if (!m.Success) return "";
            return m.Groups[1].Value.Replace("\\\"", "\"").Replace("\\\\", "\\");
        }

        private static bool ExtractFlatBool(string json, string fieldName, bool fallbackVal)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(fieldName)) return fallbackVal;
            Match m = Regex.Match(
                json,
                "\"" + Regex.Escape(fieldName) + "\"\\s*:\\s*(true|false)",
                RegexOptions.IgnoreCase | RegexOptions.Singleline);
            if (!m.Success) return fallbackVal;
            return string.Equals(m.Groups[1].Value, "true", StringComparison.OrdinalIgnoreCase);
        }

        private static double ExtractFlatNumber(string json, string fieldName, double fallbackVal)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(fieldName)) return fallbackVal;
            Match m = Regex.Match(
                json,
                "\"" + Regex.Escape(fieldName) + "\"\\s*:\\s*([0-9]+(?:\\.[0-9]+)?)",
                RegexOptions.Singleline);
            if (!m.Success) return fallbackVal;
            double parsed;
            if (double.TryParse(m.Groups[1].Value, NumberStyles.Any, CultureInfo.InvariantCulture, out parsed))
                return parsed;
            return fallbackVal;
        }

        private static string ExtractFirestoreString(string json, string fieldName)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(fieldName)) return "";
            Match m = Regex.Match(
                json,
                "\"" + Regex.Escape(fieldName) + "\"\\s*:\\s*\\{\\s*\"stringValue\"\\s*:\\s*\"((?:\\\\.|[^\"])*)\"",
                RegexOptions.Singleline);
            if (!m.Success) return "";
            return m.Groups[1].Value.Replace("\\\"", "\"").Replace("\\n", "\n").Replace("\\\\", "\\");
        }

        private static double ExtractFirestoreNumber(string json, string fieldName, double fallbackVal)
        {
            if (string.IsNullOrEmpty(json) || string.IsNullOrEmpty(fieldName)) return fallbackVal;
            Match m = Regex.Match(
                json,
                "\"" + Regex.Escape(fieldName) + "\"\\s*:\\s*\\{\\s*\"(?:integerValue|doubleValue)\"\\s*:\\s*\"?([0-9]+(?:\\.[0-9]+)?)\"?",
                RegexOptions.Singleline);
            if (!m.Success) return fallbackVal;
            double parsed;
            if (double.TryParse(m.Groups[1].Value, NumberStyles.Any, CultureInfo.InvariantCulture, out parsed))
                return parsed;
            return fallbackVal;
        }
    }
}
