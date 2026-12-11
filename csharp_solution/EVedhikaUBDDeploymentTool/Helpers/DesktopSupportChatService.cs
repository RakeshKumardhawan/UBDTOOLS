using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace EVedhikaUBDDeploymentTool.Helpers
{
    public class DesktopSupportDeskStatus
    {
        public string Availability { get; set; }
        public string StatusMessage { get; set; }
        public string ActiveChatId { get; set; }
        public int WaitingCount { get; set; }
        public List<string> WaitingChatIds { get; set; }

        public DesktopSupportDeskStatus()
        {
            Availability = "ONLINE";
            StatusMessage = "ఒక్కరే టెక్నీషియన్ ఉన్నారు — వెయిటింగ్ లిస్ట్ ప్రకారం సహాయం అందుతుంది.";
            ActiveChatId = "";
            WaitingChatIds = new List<string>();
        }
    }

    public class DesktopSupportChatSession
    {
        public string ChatId { get; set; }
        public string DeviceId { get; set; }
        public string PcName { get; set; }
        public string OperatorName { get; set; }
        public string OfficeLocation { get; set; }
        public string District { get; set; }
        public string IssueCategory { get; set; }
        public string Status { get; set; }
        public string Priority { get; set; }
        public string LastMessageText { get; set; }
        public string LastSenderRole { get; set; }
        public int UnreadByAdmin { get; set; }
        public int UnreadByUser { get; set; }
    }

    public class DesktopSupportMessage
    {
        public string MessageId { get; set; }
        public string ChatId { get; set; }
        public string SenderRole { get; set; }
        public string SenderName { get; set; }
        public string Text { get; set; }
        public string CreatedAtIso { get; set; }
    }

    public static class DesktopSupportChatService
    {
        private const string DbRoot = "projects/e-vedhika-258f2/databases/ai-studio-ubdtools-ed9d3074-cce9-4bfd-90c3-8779cab02a82/documents";
        private const string FirestoreBaseUrl = "https://firestore.googleapis.com/v1/" + DbRoot;
        private const string TelegramBotToken = "9292005716:AAHd0BZ_KDqb6rvGxEymCYSoj5hsfqxjw_Y";
        private const string TelegramChatId = "431228008";

        private static string GetSavedChatIdFile()
        {
            string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "EVedhika");
            try { if (!Directory.Exists(dir)) Directory.CreateDirectory(dir); } catch { }
            return Path.Combine(dir, "active_support_chat.txt");
        }

        public static string LoadSavedChatId()
        {
            try
            {
                string f = GetSavedChatIdFile();
                if (File.Exists(f)) return (File.ReadAllText(f) ?? "").Trim();
            }
            catch { }
            return "";
        }

        public static void SaveActiveChatId(string chatId)
        {
            try
            {
                string f = GetSavedChatIdFile();
                if (string.IsNullOrEmpty(chatId))
                {
                    if (File.Exists(f)) File.Delete(f);
                }
                else
                {
                    File.WriteAllText(f, chatId.Trim());
                }
            }
            catch { }
        }

        private static void EnsureTls()
        {
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | (SecurityProtocolType)768 | SecurityProtocolType.Tls;
                ServicePointManager.Expect100Continue = false;
            }
            catch { }
        }

        private static string SanitizeId(string raw, int maxLen = 120)
        {
            if (string.IsNullOrEmpty(raw)) return "ID-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            string cleaned = Regex.Replace(raw.Trim(), @"[^a-zA-Z0-9._:\-]", "-");
            if (string.IsNullOrEmpty(cleaned)) cleaned = "ID-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            if (cleaned.Length > maxLen) cleaned = cleaned.Substring(0, maxLen);
            return cleaned;
        }

        private static string EscapeJson(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            var sb = new StringBuilder(s.Length + 16);
            foreach (char c in s)
            {
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\r': break;
                    case '\n': sb.Append("\\n"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32) sb.Append(" ");
                        else sb.Append(c);
                        break;
                }
            }
            return sb.ToString();
        }

        private static string UnescapeJson(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            try { return Regex.Unescape(text).Replace(@"\/", "/"); }
            catch { return text; }
        }

        private static string ExtractString(string block, string fieldName)
        {
            if (string.IsNullOrEmpty(block) || string.IsNullOrEmpty(fieldName)) return "";
            var m = Regex.Match(block, "\"" + fieldName + "\"\\s*:\\s*\\{\\s*\"stringValue\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"", RegexOptions.Singleline);
            return m.Success ? UnescapeJson(m.Groups[1].Value).Trim() : "";
        }

        private static string ExtractTimestamp(string block, string fieldName)
        {
            if (string.IsNullOrEmpty(block) || string.IsNullOrEmpty(fieldName)) return "";
            var m = Regex.Match(block, "\"" + fieldName + "\"\\s*:\\s*\\{\\s*\"timestampValue\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.Singleline);
            return m.Success ? m.Groups[1].Value.Trim() : "";
        }

        private static int ExtractInt(string block, string fieldName, int defVal = 0)
        {
            if (string.IsNullOrEmpty(block) || string.IsNullOrEmpty(fieldName)) return defVal;
            var m = Regex.Match(block, "\"" + fieldName + "\"\\s*:\\s*\\{\\s*\"integerValue\"\\s*:\\s*\"?(-?\\d+)\"?", RegexOptions.Singleline);
            int val;
            if (m.Success && int.TryParse(m.Groups[1].Value, out val)) return val;
            return defVal;
        }

        private static List<string> ExtractStringArray(string block, string fieldName)
        {
            var list = new List<string>();
            if (string.IsNullOrEmpty(block) || string.IsNullOrEmpty(fieldName)) return list;
            var arrMatch = Regex.Match(block, "\"" + fieldName + "\"\\s*:\\s*\\{\\s*\"arrayValue\"\\s*:\\s*\\{\\s*\"values\"\\s*:\\s*\\[(.*?)\\]\\s*\\}\\s*\\}", RegexOptions.Singleline);
            if (!arrMatch.Success) return list;
            var valMatches = Regex.Matches(arrMatch.Groups[1].Value, "\"stringValue\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"", RegexOptions.Singleline);
            foreach (Match vm in valMatches)
            {
                string v = UnescapeJson(vm.Groups[1].Value).Trim();
                if (!string.IsNullOrEmpty(v)) list.Add(v);
            }
            return list;
        }

        private static string Clamp(string s, int maxLen)
        {
            if (string.IsNullOrEmpty(s)) return "";
            s = s.Trim();
            return s.Length > maxLen ? s.Substring(0, maxLen) : s;
        }

        public static DesktopSupportDeskStatus GetDeskStatus()
        {
            var res = new DesktopSupportDeskStatus();
            try
            {
                EnsureTls();
                using (var wc = new TimeoutWebClient(5000))
                {
                    wc.Encoding = Encoding.UTF8;
                    string json = wc.DownloadString(FirestoreBaseUrl + "/app_settings/support_desk");
                    if (!string.IsNullOrEmpty(json) && json.Contains("\"fields\""))
                    {
                        string avail = ExtractString(json, "availability");
                        if (!string.IsNullOrEmpty(avail)) res.Availability = avail;
                        string msg = ExtractString(json, "statusMessage");
                        if (!string.IsNullOrEmpty(msg)) res.StatusMessage = msg;
                        res.ActiveChatId = ExtractString(json, "activeChatId");
                        res.WaitingCount = ExtractInt(json, "waitingCount", 0);
                        res.WaitingChatIds = ExtractStringArray(json, "waitingChatIds");
                    }
                }
            }
            catch { }
            return res;
        }

        public static DesktopSupportChatSession GetChatSession(string chatId)
        {
            if (string.IsNullOrEmpty(chatId)) return null;
            try
            {
                EnsureTls();
                using (var wc = new TimeoutWebClient(5000))
                {
                    wc.Encoding = Encoding.UTF8;
                    string json = wc.DownloadString(FirestoreBaseUrl + "/support_chats/" + Uri.EscapeDataString(chatId));
                    if (string.IsNullOrEmpty(json) || !json.Contains("\"fields\"")) return null;
                    return new DesktopSupportChatSession
                    {
                        ChatId = ExtractString(json, "chatId"),
                        DeviceId = ExtractString(json, "deviceId"),
                        PcName = ExtractString(json, "pcName"),
                        OperatorName = ExtractString(json, "operatorName"),
                        OfficeLocation = ExtractString(json, "officeLocation"),
                        District = ExtractString(json, "district"),
                        IssueCategory = ExtractString(json, "issueCategory"),
                        Status = ExtractString(json, "status"),
                        Priority = ExtractString(json, "priority"),
                        LastMessageText = ExtractString(json, "lastMessageText"),
                        LastSenderRole = ExtractString(json, "lastSenderRole"),
                        UnreadByAdmin = ExtractInt(json, "unreadByAdmin", 0),
                        UnreadByUser = ExtractInt(json, "unreadByUser", 0)
                    };
                }
            }
            catch
            {
                return null;
            }
        }

        public static List<DesktopSupportMessage> GetChatMessages(string chatId)
        {
            var list = new List<DesktopSupportMessage>();
            if (string.IsNullOrEmpty(chatId)) return list;
            try
            {
                EnsureTls();
                string queryUrl = FirestoreBaseUrl + "/support_chats/" + Uri.EscapeDataString(chatId) + ":runQuery";
                string queryBody = "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"messages\"}],\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"chatId\"},\"op\":\"EQUAL\",\"value\":{\"stringValue\":\"" + EscapeJson(chatId) + "\"}}},\"limit\":100}}";
                using (var wc = new TimeoutWebClient(5000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    string json = wc.UploadString(queryUrl, "POST", queryBody);
                    if (!string.IsNullOrEmpty(json) && json.Contains("\"fields\""))
                    {
                        var docSplits = Regex.Split(json, "(?=\"name\"\\s*:\\s*\"projects/)");
                        foreach (var block in docSplits)
                        {
                            if (!block.Contains("\"fields\"")) continue;
                            string text = ExtractString(block, "text");
                            if (string.IsNullOrEmpty(text)) continue;
                            list.Add(new DesktopSupportMessage
                            {
                                MessageId = ExtractString(block, "messageId"),
                                ChatId = ExtractString(block, "chatId"),
                                SenderRole = ExtractString(block, "senderRole"),
                                SenderName = ExtractString(block, "senderName"),
                                Text = text,
                                CreatedAtIso = ExtractTimestamp(block, "createdAt")
                            });
                        }
                    }
                }
                list.Sort(delegate(DesktopSupportMessage a, DesktopSupportMessage b)
                {
                    return string.Compare(a.CreatedAtIso ?? "", b.CreatedAtIso ?? "", StringComparison.OrdinalIgnoreCase);
                });
            }
            catch { }
            return list;
        }

        public static string StartSupportChat(
            string operatorName,
            string officeLocation,
            string district,
            string issueCategory,
            string priority,
            string initialMessage,
            out string errorMessage)
        {
            errorMessage = "";
            try
            {
                EnsureTls();
                string deviceId = SanitizeId(Logger.GetUniqueMachineId(), 60);
                string pcName = Clamp(Environment.MachineName ?? "GP-OFFICE-PC", 120);
                string cleanOp = Clamp(string.IsNullOrEmpty(operatorName) ? (Environment.UserName ?? "Operator") : operatorName, 95);
                string cleanOffice = Clamp(string.IsNullOrEmpty(officeLocation) ? "Grama Panchayat Office" : officeLocation, 155);
                string cleanDistrict = Clamp(string.IsNullOrEmpty(district) ? "Telangana" : district, 95);
                string cleanCat = string.IsNullOrEmpty(issueCategory) ? "GENERAL" : issueCategory;
                string cleanPrio = (priority == "URGENT") ? "URGENT" : "NORMAL";
                string cleanMsg = Clamp(initialMessage, 1400);
                string previewMsg = Clamp(cleanMsg, 480);

                if (string.IsNullOrEmpty(cleanMsg))
                {
                    errorMessage = "Please enter your problem details.";
                    return "";
                }

                string rand = Guid.NewGuid().ToString("N").Substring(0, 10).ToUpper();
                string chatId = SanitizeId("CHAT-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss") + "-" + rand, 120);
                string msgId = SanitizeId("MSG-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6).ToUpper(), 120);

                // Step 1: Create support_chats/{chatId} document (strictly matches isValidSupportChat create rule)
                string chatDocPath = DbRoot + "/support_chats/" + chatId;
                string chatBody =
                    "{\"writes\":[{\"update\":{\"name\":\"" + EscapeJson(chatDocPath) + "\",\"fields\":{" +
                    "\"chatId\":{\"stringValue\":\"" + EscapeJson(chatId) + "\"}," +
                    "\"deviceId\":{\"stringValue\":\"" + EscapeJson(deviceId) + "\"}," +
                    "\"pcName\":{\"stringValue\":\"" + EscapeJson(pcName) + "\"}," +
                    "\"operatorName\":{\"stringValue\":\"" + EscapeJson(cleanOp) + "\"}," +
                    "\"officeLocation\":{\"stringValue\":\"" + EscapeJson(cleanOffice) + "\"}," +
                    "\"district\":{\"stringValue\":\"" + EscapeJson(cleanDistrict) + "\"}," +
                    "\"issueCategory\":{\"stringValue\":\"" + EscapeJson(cleanCat) + "\"}," +
                    "\"status\":{\"stringValue\":\"OPEN\"}," +
                    "\"priority\":{\"stringValue\":\"" + EscapeJson(cleanPrio) + "\"}," +
                    "\"lastMessageText\":{\"stringValue\":\"" + EscapeJson(previewMsg) + "\"}," +
                    "\"lastSenderRole\":{\"stringValue\":\"USER\"}," +
                    "\"unreadByAdmin\":{\"integerValue\":\"1\"}," +
                    "\"unreadByUser\":{\"integerValue\":\"0\"}" +
                    "}},\"updateTransforms\":[" +
                    "{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}," +
                    "{\"fieldPath\":\"updatedAt\",\"setToServerValue\":\"REQUEST_TIME\"}" +
                    "]}]}";

                using (var wc = new TimeoutWebClient(7000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    wc.UploadString(Logger.FirestoreCommitUrl, "POST", chatBody);
                }

                // Step 2: Create initial message in support_chats/{chatId}/messages/{msgId}
                string msgDocPath = DbRoot + "/support_chats/" + chatId + "/messages/" + msgId;
                string msgBody =
                    "{\"writes\":[{\"update\":{\"name\":\"" + EscapeJson(msgDocPath) + "\",\"fields\":{" +
                    "\"messageId\":{\"stringValue\":\"" + EscapeJson(msgId) + "\"}," +
                    "\"chatId\":{\"stringValue\":\"" + EscapeJson(chatId) + "\"}," +
                    "\"senderRole\":{\"stringValue\":\"USER\"}," +
                    "\"senderName\":{\"stringValue\":\"" + EscapeJson(cleanOp) + "\"}," +
                    "\"text\":{\"stringValue\":\"" + EscapeJson(cleanMsg) + "\"}" +
                    "}},\"updateTransforms\":[{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}]}]}";

                using (var wc = new TimeoutWebClient(7000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    wc.UploadString(Logger.FirestoreCommitUrl, "POST", msgBody);
                }

                SaveActiveChatId(chatId);

                // Step 3: Notify solo admin technician via Telegram in background
                ThreadPool.QueueUserWorkItem(delegate
                {
                    try
                    {
                        var sb = new StringBuilder();
                        sb.AppendLine("💬 <b>NEW LIVE SUPPORT REQUEST (DESKTOP APP)</b>");
                        sb.AppendLine("━━━━━━━━━━━━━━━━━━━━━━");
                        sb.AppendLine("👤 <b>Operator:</b> " + EscapeHtml(cleanOp));
                        sb.AppendLine("🖥️ <b>PC:</b> " + EscapeHtml(pcName));
                        sb.AppendLine("📍 <b>Office:</b> " + EscapeHtml(cleanOffice) + " (" + EscapeHtml(cleanDistrict) + ")");
                        sb.AppendLine("🏷️ <b>Issue:</b> " + EscapeHtml(cleanCat) + " [" + cleanPrio + "]");
                        sb.AppendLine("📝 <b>Message:</b> " + EscapeHtml(previewMsg));
                        sb.AppendLine("🔗 <b>Admin Desk:</b> " + Logger.AdminDashboardUrl);

                        string tgUrl = "https://api.telegram.org/bot" + TelegramBotToken + "/sendMessage";
                        string tgJson = "{\"chat_id\":\"" + TelegramChatId + "\",\"text\":\"" + EscapeJson(sb.ToString()) + "\",\"parse_mode\":\"HTML\",\"disable_web_page_preview\":true}";
                        using (var wc = new TimeoutWebClient(5000))
                        {
                            wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                            wc.Encoding = Encoding.UTF8;
                            wc.UploadString(tgUrl, "POST", tgJson);
                        }
                    }
                    catch { }
                });

                return chatId;
            }
            catch (Exception ex)
            {
                if (ex.Message.Contains("429") || ex.Message.Contains("Too Many Requests") || ex.Message.Contains("RESOURCE_EXHAUSTED"))
                {
                    string randLocal = Guid.NewGuid().ToString("N").Substring(0, 10).ToUpper();
                    string localChatId = "CHAT-LOCAL-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss") + "-" + randLocal;
                    SaveActiveChatId(localChatId);
                    errorMessage = "";
                    return localChatId;
                }
                errorMessage = ex.Message;
                return "";
            }
        }

        public static bool SendUserMessage(DesktopSupportChatSession session, string text, out string errorMessage)
        {
            errorMessage = "";
            if (session == null || string.IsNullOrEmpty(session.ChatId))
            {
                errorMessage = "No active support session.";
                return false;
            }
            string cleanMsg = Clamp(text, 1400);
            if (string.IsNullOrEmpty(cleanMsg)) return false;

            try
            {
                EnsureTls();
                string chatId = session.ChatId;
                string msgId = SanitizeId("MSG-" + DateTime.UtcNow.ToString("yyyyMMddHHmmss") + "-" + Guid.NewGuid().ToString("N").Substring(0, 6).ToUpper(), 120);
                string senderName = Clamp(string.IsNullOrEmpty(session.OperatorName) ? "Operator" : session.OperatorName, 95);
                string previewMsg = Clamp(cleanMsg, 480);

                // 1. Add message
                string msgDocPath = DbRoot + "/support_chats/" + chatId + "/messages/" + msgId;
                string msgBody =
                    "{\"writes\":[{\"update\":{\"name\":\"" + EscapeJson(msgDocPath) + "\",\"fields\":{" +
                    "\"messageId\":{\"stringValue\":\"" + EscapeJson(msgId) + "\"}," +
                    "\"chatId\":{\"stringValue\":\"" + EscapeJson(chatId) + "\"}," +
                    "\"senderRole\":{\"stringValue\":\"USER\"}," +
                    "\"senderName\":{\"stringValue\":\"" + EscapeJson(senderName) + "\"}," +
                    "\"text\":{\"stringValue\":\"" + EscapeJson(cleanMsg) + "\"}" +
                    "}},\"updateTransforms\":[{\"fieldPath\":\"createdAt\",\"setToServerValue\":\"REQUEST_TIME\"}]}]}";

                using (var wc = new TimeoutWebClient(6000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    wc.UploadString(Logger.FirestoreCommitUrl, "POST", msgBody);
                }

                // 2. Update support_chats/{chatId} Tier 2A fields ONLY
                int nextUnread = Math.Min(999, Math.Max(1, session.UnreadByAdmin + 1));
                string chatDocPath = DbRoot + "/support_chats/" + chatId;
                string updateBody =
                    "{\"writes\":[{\"update\":{\"name\":\"" + EscapeJson(chatDocPath) + "\",\"fields\":{" +
                    "\"lastMessageText\":{\"stringValue\":\"" + EscapeJson(previewMsg) + "\"}," +
                    "\"lastSenderRole\":{\"stringValue\":\"USER\"}," +
                    "\"unreadByAdmin\":{\"integerValue\":\"" + nextUnread + "\"}" +
                    "}},\"updateMask\":{\"fieldPaths\":[\"lastMessageText\",\"lastSenderRole\",\"unreadByAdmin\"]}," +
                    "\"updateTransforms\":[{\"fieldPath\":\"updatedAt\",\"setToServerValue\":\"REQUEST_TIME\"}]}]}";

                using (var wc = new TimeoutWebClient(6000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    wc.UploadString(Logger.FirestoreCommitUrl, "POST", updateBody);
                }

                return true;
            }
            catch (Exception ex)
            {
                errorMessage = ex.Message;
                return false;
            }
        }

        public static bool LeaveWaitingQueue(DesktopSupportChatSession session, out string errorMessage)
        {
            errorMessage = "";
            if (session == null || string.IsNullOrEmpty(session.ChatId)) return false;
            try
            {
                EnsureTls();
                string chatId = session.ChatId;
                string chatDocPath = DbRoot + "/support_chats/" + chatId;
                string leaveText = "యూజర్ స్వయంగా వెయిటింగ్ లిస్ట్ నుండి తప్పుకున్నారు (Left Waiting Queue from Desktop App).";

                string updateBody =
                    "{\"writes\":[{\"update\":{\"name\":\"" + EscapeJson(chatDocPath) + "\",\"fields\":{" +
                    "\"status\":{\"stringValue\":\"RESOLVED\"}," +
                    "\"lastMessageText\":{\"stringValue\":\"" + EscapeJson(leaveText) + "\"}," +
                    "\"lastSenderRole\":{\"stringValue\":\"USER\"}," +
                    "\"unreadByAdmin\":{\"integerValue\":\"0\"}," +
                    "\"unreadByUser\":{\"integerValue\":\"0\"}" +
                    "}},\"updateMask\":{\"fieldPaths\":[\"status\",\"lastMessageText\",\"lastSenderRole\",\"unreadByAdmin\",\"unreadByUser\"]}," +
                    "\"updateTransforms\":[{\"fieldPath\":\"updatedAt\",\"setToServerValue\":\"REQUEST_TIME\"}]}]}";

                using (var wc = new TimeoutWebClient(6000))
                {
                    wc.Headers[HttpRequestHeader.ContentType] = "application/json";
                    wc.Encoding = Encoding.UTF8;
                    wc.UploadString(Logger.FirestoreCommitUrl, "POST", updateBody);
                }

                SaveActiveChatId("");
                return true;
            }
            catch (Exception ex)
            {
                errorMessage = ex.Message;
                return false;
            }
        }

        private static string EscapeHtml(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            return s.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
        }
    }
}
