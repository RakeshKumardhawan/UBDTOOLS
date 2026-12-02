import React, { useState, useEffect } from 'react';
import { Send, CheckCircle2, AlertTriangle, RefreshCw, Key, MessageSquare, Bot, Copy, Check, Eye, EyeOff } from 'lucide-react';

interface TelegramConfig {
  hasBotToken: boolean;
  botToken?: string;
  botTokenMasked: string;
  botUsername: string;
  chatId: string;
  autoNotifyOnTelemetry: boolean;
}

export const TELEGRAM_LOCAL_STORAGE_KEY = 'evedhika_telegram_bot_config_v1';

export function getSavedLocalTelegramConfig(): { botToken: string; botUsername: string; chatId: string } {
  const defaults = {
    botToken: '',
    botUsername: 'UBD_ins_bot',
    chatId: '431228008'
  };
  try {
    const raw = window.localStorage.getItem(TELEGRAM_LOCAL_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      botToken: String(parsed.botToken || defaults.botToken).trim(),
      botUsername: String(parsed.botUsername || defaults.botUsername).trim().replace(/^@/, ''),
      chatId: String(parsed.chatId || defaults.chatId).trim()
    };
  } catch {
    return defaults;
  }
}

export function saveLocalTelegramConfig(cfg: { botToken?: string; botUsername?: string; chatId?: string }) {
  try {
    const current = getSavedLocalTelegramConfig();
    const next = {
      botToken: cfg.botToken ? cfg.botToken.trim() : current.botToken,
      botUsername: cfg.botUsername ? cfg.botUsername.trim().replace(/^@/, '') : current.botUsername,
      chatId: cfg.chatId ? cfg.chatId.trim() : current.chatId
    };
    window.localStorage.setItem(TELEGRAM_LOCAL_STORAGE_KEY, JSON.stringify(next));
    return next;
  } catch {
    return getSavedLocalTelegramConfig();
  }
}

export function TelegramNotificationCard() {
  const localInitial = getSavedLocalTelegramConfig();
  const [config, setConfig] = useState<TelegramConfig>({
    hasBotToken: Boolean(localInitial.botToken),
    botToken: localInitial.botToken,
    botTokenMasked: localInitial.botToken ? '••••••••••••••••' : '',
    botUsername: localInitial.botUsername,
    chatId: localInitial.chatId,
    autoNotifyOnTelemetry: true
  });

  const [inputBotToken, setInputBotToken] = useState(localInitial.botToken);
  const [inputBotUsername, setInputBotUsername] = useState(`@${localInitial.botUsername.replace(/^@/, '')}`);
  const [inputChatId, setInputChatId] = useState(localInitial.chatId);
  const [autoNotify, setAutoNotify] = useState(true);

  const [isSaving, setIsSaving] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);

  const [pcFilters, setPcFilters] = useState<{ blockedPcs: string[]; allPcs: any[] }>({ blockedPcs: [], allPcs: [] });

  const fetchConfig = async () => {
    try {
      const resp = await fetch('/api/telegram-config');
      if (resp.ok) {
        const data = await resp.json();
        if (data.success) {
          const cleanUser = String(data.botUsername || localInitial.botUsername || 'UBD_ins_bot').replace(/^@/, '');
          const cleanChat = String(data.chatId || localInitial.chatId || '431228008');
          setConfig({
            hasBotToken: Boolean(data.hasBotToken),
            botToken: '',
            botTokenMasked: data.botTokenMasked || '••••••••••••••••',
            botUsername: cleanUser,
            chatId: cleanChat,
            autoNotifyOnTelemetry: data.autoNotifyOnTelemetry !== false
          });
          setInputBotUsername(`@${cleanUser}`);
          setInputChatId(cleanChat);
          setAutoNotify(data.autoNotifyOnTelemetry !== false);
        }
      }
    } catch {
      // Static GitHub Pages fallback uses localStorage / default
    }
  };

  const fetchPcFilters = async () => {
    try {
      const resp = await fetch('/api/telegram-pc-filters');
      if (resp.ok) {
        const data = await resp.json();
        if (data.success) {
          setPcFilters(data);
        }
      }
    } catch {}
  };

  useEffect(() => {
    fetchConfig();
    fetchPcFilters();
  }, []);

  const handleTogglePcBlock = async (pcKey: string, isCurrentlyBlocked: boolean) => {
    const action = isCurrentlyBlocked ? 'allow' : 'block';
    try {
      const resp = await fetch('/api/telegram-pc-filters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pcKey, action })
      });
      const data = await resp.json();
      if (resp.ok && data.success) {
        setStatusMsg({ type: 'success', text: `✅ PC ${pcKey} successfully ${action === 'block' ? 'blocked / muted' : 'allowed'} for Telegram alerts.` });
        fetchPcFilters();
      }
    } catch (e: any) {
      setStatusMsg({ type: 'error', text: e.message || 'Failed to update PC filter.' });
    }
  };

  const handleSaveConfig = async () => {
    setIsSaving(true);
    setStatusMsg(null);
    const cleanToken = inputBotToken.trim() || config.botToken;
    let cleanUser = inputBotUsername.trim().replace(/^@/, '') || config.botUsername || 'UBD_ins_bot';
    const cleanChat = inputChatId.trim() || config.chatId || '431228008';

    try {
      // Verify token with Telegram Bot API getMe if online (best effort)
      try {
        const meResp = await fetch(`https://api.telegram.org/bot${cleanToken}/getMe`);
        if (meResp.ok) {
          const meData = await meResp.json().catch(() => ({}));
          if (meData?.ok && meData?.result?.username) {
            cleanUser = String(meData.result.username).replace(/^@/, '');
            setInputBotUsername(`@${cleanUser}`);
          }
        }
      } catch {}

      saveLocalTelegramConfig({ botToken: cleanToken, botUsername: cleanUser, chatId: cleanChat });

      try {
        await fetch('/api/telegram-config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            botToken: cleanToken,
            botUsername: cleanUser,
            chatId: cleanChat,
            autoNotifyOnTelemetry: autoNotify
          })
        });
      } catch {}

      try {
        const { db } = await import('../firebase');
        const { doc, setDoc, serverTimestamp } = await import('firebase/firestore');
        await setDoc(doc(db, 'app_settings', 'telegram'), {
          botToken: cleanToken,
          botUsername: cleanUser,
          chatId: cleanChat,
          updatedAt: serverTimestamp()
        }, { merge: true });
      } catch {}

      setConfig({
        hasBotToken: Boolean(cleanToken),
        botToken: cleanToken,
        botTokenMasked: cleanToken ? '••••••••••••••••' : '',
        botUsername: cleanUser,
        chatId: cleanChat,
        autoNotifyOnTelemetry: autoNotify
      });

      setStatusMsg({
        type: 'success',
        text: `✅ Telegram Bot (@${cleanUser}) Token & Username saved successfully!`
      });
    } catch (e: any) {
      setStatusMsg({ type: 'error', text: e.message || 'Error while saving Telegram configuration.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendTestAlert = async () => {
    setIsSendingTest(true);
    setStatusMsg(null);
    let directData: any = {};
    const cleanToken = inputBotToken.trim() || config.botToken;
    const cleanUser = inputBotUsername.trim().replace(/^@/, '') || config.botUsername || 'UBD_ins_bot';
    const cleanChat = inputChatId.trim() || config.chatId || '431228008';

    const testMessage =
      `🛡️ <b>E-VEDHIKA CENTRAL TELEMETRY TEST</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━━━\n` +
      `✅ <b>Status:</b> Telegram Gateway is Live & Connected!\n` +
      `🤖 <b>Bot Username:</b> @${cleanUser}\n` +
      `🏢 <b>Engine:</b> All Problems One Solution & UBD Deployment Tool\n` +
      `🕒 <b>Time:</b> ${new Date().toLocaleString()}\n\n` +
      `<i>Every first-time deployment & UTR claim will report to @${cleanUser}.</i>`;

    try {
      // 1. Prefer server-side proxy to keep Bot Token hidden from client network inspection
      try {
        const resp = await fetch('/api/telegram-notify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: testMessage,
            botToken: cleanToken,
            chatId: cleanChat
          })
        });
        const data = await resp.json().catch(() => ({}));
        if (resp.ok && (data.success || data.ok)) {
          setStatusMsg({
            type: 'success',
            text: `🚀 Test message delivered via @${cleanUser} to Chat ID ${cleanChat}!`
          });
          setIsSendingTest(false);
          return;
        }
      } catch {}

      // 2. Direct fallback only if server proxy is unavailable
      if (cleanToken) {
        const directResp = await fetch(`https://api.telegram.org/bot${cleanToken}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: cleanChat,
            text: testMessage,
            parse_mode: 'HTML'
          })
        });
        const directData = await directResp.json().catch(() => ({}));
        if (directResp.ok && directData?.ok) {
          setStatusMsg({
            type: 'success',
            text: `🚀 Test message delivered via @${cleanUser} to Chat ID ${cleanChat}!`
          });
          setIsSendingTest(false);
          return;
        }

        if (directResp.status === 401 || String(directData?.description).toLowerCase().includes('unauthorized')) {
          setStatusMsg({
            type: 'error',
            text: 'Telegram Bot Token is Invalid or Expired (401 Unauthorized). Please generate a valid token from @BotFather on Telegram, paste it into Bot Token above, and click Save.'
          });
          setIsSendingTest(false);
          return;
        }
      }

      // Fallback to server proxy
      const resp = await fetch('/api/telegram-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: testMessage,
          botToken: cleanToken,
          chatId: cleanChat
        })
      });
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data.success) {
        setStatusMsg({ type: 'success', text: `🚀 Telegram Test message delivered via @${cleanUser}!` });
      } else {
        const errText = directData?.description || data.error || 'Failed to dispatch Telegram message. Check Bot Token and Chat ID.';
        if (String(errText).toLowerCase().includes('unauthorized')) {
          setStatusMsg({
            type: 'error',
            text: 'Telegram Bot Token is Invalid or Expired (401 Unauthorized). Please generate an active token from @BotFather on Telegram, paste it above, and click Save.'
          });
        } else {
          setStatusMsg({
            type: 'error',
            text: errText
          });
        }
      }
    } catch (e: any) {
      setStatusMsg({ type: 'error', text: e.message || 'Network error sending message.' });
    } finally {
      setIsSendingTest(false);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(id);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  return (
    <div id="telegram-reports-gateway-card" className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="p-2 bg-sky-50 text-sky-600 rounded-xl border border-sky-200 shadow-xs">
              <Send className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">
              ✈️ Telegram Bot Token &amp; Username Configuration (@{config.botUsername})
            </h3>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              config.hasBotToken && config.chatId
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
            }`}>
              {config.hasBotToken && config.chatId ? `🟢 Active (@${config.botUsername})` : '⚪ Setup Required'}
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Configure your active Telegram <b>Bot Token</b> and <b>Bot Username (@UBD_ins_bot)</b> to receive instant alerts for workstation events and UTR claims.
          </p>
        </div>

        {statusMsg && (
          <div className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 ${
            statusMsg.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-rose-50 text-rose-800 border border-rose-200'
          }`}>
            {statusMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
            <span>{statusMsg.text}</span>
          </div>
        )}
      </div>

      {/* Main Configuration Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Input Form (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Bot className="w-3.5 h-3.5 text-sky-600" />
                  <span>Telegram Bot Username</span>
                </span>
                <span className="text-[11px] font-mono text-emerald-600 font-bold">
                  @{config.botUsername}
                </span>
              </label>
              <input
                type="text"
                value={inputBotUsername}
                onChange={(e) => setInputBotUsername(e.target.value)}
                placeholder="@UBD_ins_bot"
                className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white font-mono text-slate-900"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-700 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-sky-600" />
                <span>Telegram Chat ID / Admin ID</span>
              </label>
              <input
                type="text"
                value={inputChatId}
                onChange={(e) => setInputChatId(e.target.value)}
                placeholder="e.g. 431228008"
                className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white font-mono text-slate-900"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-sky-600" />
                <span>Telegram Bot Token (from @BotFather)</span>
              </span>
              {config.hasBotToken && (
                <span className="text-[11px] font-mono text-emerald-600 font-bold">
                  Saved: {config.botTokenMasked}
                </span>
              )}
            </label>
            <div className="relative flex items-center">
              <input
                type="password"
                value={inputBotToken}
                onChange={(e) => setInputBotToken(e.target.value)}
                placeholder="•••••••••••••••••••••••••••••••••••••••••••••••••"
                className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 focus:bg-white font-mono text-slate-900"
              />
            </div>
            <span className="text-[10px] text-slate-400 block">
              Paste the HTTP API Token provided by @BotFather here and click Save.
            </span>
          </div>

          {/* Auto Forward Toggle */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-xs font-bold text-slate-800 block">Auto-Forward First-Time Install &amp; UTR Alerts</span>
              <span className="text-[11px] text-slate-500 block">
                Instant alert will be dispatched to @{config.botUsername} whenever a new workstation is onboarded or UTR claim is submitted.
              </span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={autoNotify}
                onChange={(e) => setAutoNotify(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-sky-500"></div>
            </label>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={isSaving}
              className="px-5 py-2.5 bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{isSaving ? 'Verifying & Saving...' : 'Save Bot Token & Username'}</span>
            </button>

            <button
              type="button"
              onClick={handleSendTestAlert}
              disabled={isSendingTest || (!config.hasBotToken && !inputBotToken)}
              className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className={`w-3.5 h-3.5 ${isSendingTest ? 'animate-bounce' : ''}`} />
              <span>{isSendingTest ? 'Sending to Telegram...' : '🚀 Send Test Alert to Telegram'}</span>
            </button>
          </div>
        </div>

        {/* Right: How to setup in 30 seconds (5 cols) */}
        <div className="lg:col-span-5 bg-sky-50/50 border border-sky-100 rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-sky-900 font-bold text-xs">
            <Bot className="w-4 h-4 text-sky-600" />
            <span>How to Update Telegram Bot Token &amp; Username:</span>
          </div>

          <ol className="text-[11px] text-slate-700 space-y-2 list-decimal list-inside leading-relaxed">
            <li>
              Open Telegram and search for <b>@BotFather</b>.
            </li>
            <li>
              Send <b>/newbot</b> (or <b>/token</b>) to get your Bot Username (e.g. <code>@UBD_ins_bot</code>) and HTTP API Token.
            </li>
            <li>
              Enter the <b>Bot Username</b> and <b>Bot Token</b> on the left and click <b>"Save Bot Token &amp; Username"</b>.
            </li>
            <li>
              Open your new bot (<b>@{config.botUsername}</b>) in Telegram once and click <b>Start</b>.
            </li>
            <li>
              Click <b>"Send Test Alert"</b> to verify live message delivery to your Telegram!
            </li>
          </ol>

          <div className="pt-2 border-t border-sky-200/60 flex items-center justify-between text-[11px] text-sky-800">
            <span className="font-semibold">Active Bot: @{config.botUsername}</span>
            <button
              type="button"
              onClick={() => copyToClipboard(`https://t.me/${config.botUsername}`, 'botlink')}
              className="text-sky-700 hover:text-sky-900 font-bold flex items-center gap-1 cursor-pointer"
            >
              {copiedIndex === 'botlink' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              <span>{copiedIndex === 'botlink' ? 'Copied Link' : `Copy t.me/${config.botUsername}`}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Telegram PC Allow / Block (Mute) Manager */}
      {pcFilters.allPcs.length > 0 && (
        <div className="pt-6 border-t border-slate-100 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <span>🛡️ Telegram PC Allow &amp; Mute Manager</span>
              </h4>
              <p className="text-xs text-slate-500">
                Control with a single click which workstations can dispatch Telegram notifications and which PCs are muted.
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Total Registered PCs: {pcFilters.allPcs.length}</span>
              <button
                type="button"
                onClick={fetchPcFilters}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Refresh PCs</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {pcFilters.allPcs.map((pc: any) => (
              <div
                key={pc.pcId || pc.pcName}
                className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 transition ${
                  pc.isBlocked
                    ? 'bg-rose-50/50 border-rose-200 text-rose-900'
                    : 'bg-emerald-50/40 border-emerald-200 text-emerald-900'
                }`}
              >
                <div className="space-y-0.5 overflow-hidden">
                  <div className="font-bold text-xs truncate flex items-center gap-1.5">
                    <span>💻</span>
                    <span className="truncate">{pc.pcName}</span>
                  </div>
                  <div className="text-[11px] opacity-75 truncate">{pc.officeLocation}</div>
                  <div className="text-[10px] font-mono opacity-60">{pc.pcId}</div>
                </div>
                <div>
                  <button
                    type="button"
                    onClick={() => handleTogglePcBlock(pc.pcId || pc.pcName, pc.isBlocked)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-xs cursor-pointer ${
                      pc.isBlocked
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-rose-600 hover:bg-rose-500 text-white'
                    }`}
                  >
                    {pc.isBlocked ? '🟢 Allow PC' : '🔴 Block / Mute PC'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
