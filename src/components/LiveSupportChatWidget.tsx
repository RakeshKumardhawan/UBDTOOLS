import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  X,
  Send,
  Headphones,
  CheckCircle2,
  AlertTriangle,
  Volume2,
  VolumeX,
  PlusCircle,
  Minimize2,
  Clock,
  Info,
  LogOut
} from 'lucide-react';
import { DepartmentProfile } from '../types';
import { getDeviceHardwareIdentity } from '../utils/hardwareIdentity';
import {
  SupportChatSession,
  SupportChatMessage,
  SupportDeskStatus,
  SupportIssueCategory,
  SupportChatPriority,
  SUPPORT_CATEGORIES,
  USER_QUICK_PROMPTS,
  getCategoryMeta,
  formatChatTime,
  playSupportChime,
  startSupportChat,
  sendUserChatMessage,
  leaveWaitingQueueByUser,
  markSupportChatReadByUser,
  subscribeToUserChatSession,
  subscribeToChatMessages,
  subscribeToSupportDeskStatus
} from '../services/supportChatService';

const STORAGE_CHAT_ID_KEY = 'evedhika_live_support_chat_id';
const STORAGE_PROFILE_KEY = 'evedhika_live_support_operator_profile';

interface LiveSupportChatWidgetProps {
  selectedProfile?: DepartmentProfile;
}

export const LiveSupportChatWidget: React.FC<LiveSupportChatWidgetProps> = ({ selectedProfile }) => {
  const [isOpen, setIsOpen] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('openSupport') === '1' || window.location.hash.includes('openSupport=1');
    } catch {
      return false;
    }
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  const [activeChatId, setActiveChatId] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_CHAT_ID_KEY) || '';
    } catch {
      return '';
    }
  });

  const savedProfile = (() => {
    try {
      const raw = localStorage.getItem(STORAGE_PROFILE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    return {};
  })();

  const [operatorName, setOperatorName] = useState<string>(savedProfile.operatorName || '');
  const [officeLocation, setOfficeLocation] = useState<string>(
    savedProfile.officeLocation || selectedProfile?.name || ''
  );
  const [district, setDistrict] = useState<string>(savedProfile.district || 'Telangana');
  const [issueCategory, setIssueCategory] = useState<SupportIssueCategory>(
    savedProfile.issueCategory || 'DSC_TOKEN'
  );
  const [priority, setPriority] = useState<SupportChatPriority>('NORMAL');
  const [draftText, setDraftText] = useState<string>('');
  const [needsTechnicianConfirmed, setNeedsTechnicianConfirmed] = useState<boolean>(false);

  const [deskStatus, setDeskStatus] = useState<SupportDeskStatus>({
    availability: 'ONLINE',
    statusMessage: 'ఒక్కరే టెక్నీషియన్ ఉన్నారు — ఒకరి తర్వాత ఒకరికి వెయిటింగ్ లిస్ట్ ప్రకారం సహాయం అందుతుంది.',
    activeChatId: '',
    waitingChatIds: [],
    waitingCount: 0,
    updatedAtMs: Date.now()
  });

  const [chatSession, setChatSession] = useState<SupportChatSession | null>(null);
  const [messages, setMessages] = useState<SupportChatMessage[]>([]);
  const [sending, setSending] = useState<boolean>(false);
  const [leavingQueue, setLeavingQueue] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevAdminMsgCountRef = useRef<number>(0);
  const prevStatusRef = useRef<string>('');

  // Listen to solo technician availability & waiting queue status ONLY when chat drawer is open or user has an active session (Quota-Saver)
  useEffect(() => {
    if (!isOpen && !activeChatId) return;
    const unsub = subscribeToSupportDeskStatus((status) => {
      setDeskStatus(status);
    });
    return () => unsub();
  }, [isOpen, activeChatId]);

  // Save operator profile locally
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_PROFILE_KEY,
        JSON.stringify({ operatorName, officeLocation, district, issueCategory })
      );
    } catch {}
  }, [operatorName, officeLocation, district, issueCategory]);

  // Listen to active chat session document & live messages
  useEffect(() => {
    if (!activeChatId) {
      setChatSession(null);
      setMessages([]);
      prevStatusRef.current = '';
      return;
    }

    const unsubSession = subscribeToUserChatSession(
      activeChatId,
      (session) => {
        if (!session) {
          setChatSession(null);
          setActiveChatId('');
          try {
            localStorage.removeItem(STORAGE_CHAT_ID_KEY);
          } catch {}
          return;
        }
        // Play chime when user's turn arrives (OPEN -> IN_PROGRESS)
        if (prevStatusRef.current === 'OPEN' && session.status === 'IN_PROGRESS') {
          if (soundEnabled) playSupportChime('incoming');
        }
        prevStatusRef.current = session.status;
        setChatSession(session);
      },
      () => {
        setErrorMsg('Live sync reconnecting...');
      }
    );

    const unsubMessages = subscribeToChatMessages(
      activeChatId,
      (list) => {
        const adminCount = list.filter((m) => m.senderRole === 'ADMIN').length;
        if (prevAdminMsgCountRef.current > 0 && adminCount > prevAdminMsgCountRef.current) {
          if (soundEnabled) playSupportChime('incoming');
        }
        prevAdminMsgCountRef.current = adminCount;
        setMessages(list);
        setErrorMsg('');
      },
      () => {
        setErrorMsg('Unable to stream messages right now.');
      }
    );

    return () => {
      unsubSession();
      unsubMessages();
    };
  }, [activeChatId, soundEnabled]);

  useEffect(() => {
    if (isOpen && messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, isOpen]);

  useEffect(() => {
    if (isOpen && activeChatId && chatSession && chatSession.unreadByUser > 0) {
      markSupportChatReadByUser(activeChatId);
    }
  }, [isOpen, activeChatId, chatSession?.unreadByUser]);

  // Compute user's live queue position if waiting (OPEN)
  const myQueuePosition = useMemo(() => {
    if (!chatSession || chatSession.status !== 'OPEN') return 0;
    const idx = deskStatus.waitingChatIds.indexOf(chatSession.chatId);
    if (idx >= 0) return idx + 1;
    // Newly joined before Admin next queue sync
    return Math.max(1, deskStatus.waitingCount + 1);
  }, [chatSession, deskStatus.waitingChatIds, deskStatus.waitingCount]);

  const handleStartNewTicketView = () => {
    setActiveChatId('');
    setChatSession(null);
    setMessages([]);
    setDraftText('');
    setErrorMsg('');
    setNeedsTechnicianConfirmed(false);
    prevAdminMsgCountRef.current = 0;
    prevStatusRef.current = '';
    try {
      localStorage.removeItem(STORAGE_CHAT_ID_KEY);
    } catch {}
  };

  const handleCreateChat = async (customText?: string) => {
    const textToSend = (customText ?? draftText).trim();
    if (!operatorName.trim()) {
      setErrorMsg('దయచేసి మీ పేరు (Operator Name) నమోదు చేయండి.');
      return;
    }
    if (!textToSend) {
      setErrorMsg('దయచేసి మీ సమస్యను సంక్షిప్తంగా రాయండి లేదా ఒక Quick Option ఎంచుకోండి.');
      return;
    }

    setSending(true);
    setErrorMsg('');
    try {
      const hw = getDeviceHardwareIdentity();
      const newChatId = await startSupportChat({
        deviceId: hw.hardwareId || hw.deviceInstallationId,
        pcName: hw.hardwareUuid || 'E-VEDHIKA-WEB-PC',
        operatorName: operatorName.trim(),
        officeLocation: officeLocation.trim() || selectedProfile?.name || 'Panchayat / Mandal Office',
        district: district.trim() || 'Telangana',
        issueCategory,
        priority,
        initialMessage: textToSend
      });
      setActiveChatId(newChatId);
      try {
        localStorage.setItem(STORAGE_CHAT_ID_KEY, newChatId);
      } catch {}
      setDraftText('');
      if (soundEnabled) playSupportChime('sent');
    } catch (err: any) {
      setErrorMsg(err?.message || 'వెయిటింగ్ లిస్టులో చేరడంలో లోపం జరిగింది. మళ్ళీ ప్రయత్నించండి.');
    } finally {
      setSending(false);
    }
  };

  const handleSendMessage = async (overrideText?: string) => {
    const textToSend = (overrideText ?? draftText).trim();
    if (!textToSend || !activeChatId || !chatSession) return;
    if (chatSession.status === 'RESOLVED') return;

    setSending(true);
    setErrorMsg('');
    try {
      await sendUserChatMessage({
        chatId: activeChatId,
        operatorName: operatorName.trim() || chatSession.operatorName,
        pcName: chatSession.pcName,
        officeLocation: officeLocation.trim() || chatSession.officeLocation,
        district: district.trim() || chatSession.district,
        issueCategory: chatSession.issueCategory,
        priority: chatSession.priority,
        text: textToSend
      });
      if (!overrideText) setDraftText('');
      if (soundEnabled) playSupportChime('sent');
    } catch (err: any) {
      setErrorMsg(err?.message || 'మెసేజ్ పంపడంలో సమస్య వచ్చింది.');
    } finally {
      setSending(false);
    }
  };

  const handleLeaveQueue = async () => {
    if (!activeChatId || !chatSession) return;
    setLeavingQueue(true);
    setErrorMsg('');
    try {
      await leaveWaitingQueueByUser(activeChatId, operatorName || chatSession.operatorName);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to leave waiting list right now.');
    } finally {
      setLeavingQueue(false);
    }
  };

  const unreadCount = chatSession?.unreadByUser || 0;
  const categoryMeta = getCategoryMeta(chatSession?.issueCategory || issueCategory);

  const availabilityBadge =
    deskStatus.availability === 'ONLINE'
      ? {
          dot: 'bg-emerald-400',
          label: 'ONLINE',
          text: '🟢 టెక్నీషియన్ అందుబాటులో ఉన్నారు',
          pillClass: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
        }
      : deskStatus.availability === 'BUSY'
        ? {
            dot: 'bg-amber-400',
            label: 'BUSY • QUEUE',
            text: '🟡 వేరొక యూజర్‌కు సహాయం చేస్తున్నారు (Waiting List)',
            pillClass: 'bg-amber-500/20 border-amber-400/40 text-amber-300'
          }
        : {
            dot: 'bg-rose-400',
            label: 'OFFLINE',
            text: '🔴 ప్రస్తుతం ఆఫ్‌లైన్ — మెసేజ్ వదిలి వెళ్ళండి',
            pillClass: 'bg-rose-500/20 border-rose-400/40 text-rose-300'
          };

  return (
    <div className="fixed bottom-12 right-4 z-40 flex flex-col items-end font-sans">
      {/* Floating Chat Drawer */}
      {isOpen && (
        <div className="mb-3 w-[385px] max-w-[calc(100vw-1.5rem)] h-[560px] max-h-[calc(100vh-6rem)] bg-[#0A0E17] border border-cyan-500/40 rounded-2xl shadow-[0_20px_60px_rgba(0,0,0,0.75)] flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-200">
          {/* Header */}
          <div className="px-4 py-3 bg-gradient-to-r from-[#0D1729] via-[#0F1E34] to-[#0B2229] border-b border-cyan-500/30 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-500 to-emerald-500 flex items-center justify-center shrink-0 shadow-md">
                <Headphones className="w-5 h-5 text-slate-950" />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-[#0D1729] ${availabilityBadge.dot}`}
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="text-xs font-extrabold tracking-wide text-white truncate">
                    SUPPORT WAITING LIST
                  </h3>
                  <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${availabilityBadge.pillClass}`}>
                    {availabilityBadge.label}
                  </span>
                </div>
                <p className="text-[10px] text-cyan-200/80 truncate">
                  {chatSession
                    ? chatSession.status === 'IN_PROGRESS'
                      ? '🟢 మీ వంతు వచ్చింది — టెక్నీషియన్ లైవ్‌లో ఉన్నారు!'
                      : chatSession.status === 'RESOLVED'
                        ? '✅ టికెట్ పరిష్కారమైంది (Closed)'
                        : `⏳ వెయిటింగ్ లిస్ట్ నంబర్: #${myQueuePosition}`
                    : availabilityBadge.text}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setSoundEnabled((prev) => !prev)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-slate-800/80 transition cursor-pointer"
                title={soundEnabled ? 'Mute notification chime' : 'Enable notification chime'}
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition cursor-pointer"
                title="Minimize support chat"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body */}
          {!activeChatId || !chatSession ? (
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 custom-scrollbar bg-[#070A12]">
              {/* Solo Technician Fair-Queue Notice */}
              <div className="rounded-xl bg-amber-950/35 border border-amber-500/35 p-3 text-[11px] text-amber-100 leading-relaxed space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-amber-300 inline-flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0" />
                    <span>సింగిల్ టెక్నీషియన్ వెయిటింగ్ లిస్ట్</span>
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-900 border border-amber-500/40 text-[10px] font-mono font-bold text-amber-200">
                    Queue: {deskStatus.waitingCount}
                  </span>
                </div>
                <p className="text-[11px] text-slate-200">
                  {deskStatus.statusMessage ||
                    'ఒక్కరే టెక్నీషియన్ ఉన్నారు — ఒకరి తర్వాత ఒకరికి వెయిటింగ్ లిస్ట్ ప్రకారం సహాయం అందుతుంది.'}
                </p>
                <p className="text-[10px] text-amber-200/80">
                  💡 చాలా సమస్యలు Tool లోని <b>Repair Engine</b> లేదా <b>Deploy All</b> తో 1 నిమిషంలో పరిష్కారమవుతాయి. తప్పనిసరిగా సహాయం అవసరం అయితేనే వెయిటింగ్ లిస్టులో చేరండి.
                </p>
              </div>

              {!needsTechnicianConfirmed ? (
                <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-4 text-center space-y-3">
                  <p className="text-xs font-bold text-white">
                    మీకు నిజంగానే టెక్నీషియన్ సహాయం అవసరమా?
                  </p>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    మీ సమస్య స్వయంగా పరిష్కారం కాకపోతేనే వెయిటింగ్ లిస్టులో టోకెన్ తీసుకోండి. మీ వంతు రాగానే టెక్నీషియన్ నేరుగా ఇక్కడే రిప్లై ఇస్తారు.
                  </p>
                  <button
                    type="button"
                    onClick={() => setNeedsTechnicianConfirmed(true)}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
                  >
                    <Clock className="w-4 h-4" />
                    <span>అవును, సహాయం కావాలి — వెయిటింగ్ లిస్టులో చేరండి</span>
                  </button>
                </div>
              ) : (
                <>
                  {/* Operator Info */}
                  <div className="grid grid-cols-1 gap-2">
                    <div>
                      <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                        మీ పేరు (Operator Name) *
                      </label>
                      <input
                        type="text"
                        value={operatorName}
                        onChange={(e) => setOperatorName(e.target.value)}
                        placeholder="ఉదా: రమేష్ (GP ఆపరేటర్)"
                        maxLength={100}
                        className="w-full px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-white placeholder-slate-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                          ఆఫీస్ / పంచాయతీ
                        </label>
                        <input
                          type="text"
                          value={officeLocation}
                          onChange={(e) => setOfficeLocation(e.target.value)}
                          placeholder="GP / Mandal Office"
                          maxLength={160}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900/90 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-white placeholder-slate-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1">
                          జిల్లా (District)
                        </label>
                        <input
                          type="text"
                          value={district}
                          onChange={(e) => setDistrict(e.target.value)}
                          placeholder="District"
                          maxLength={100}
                          className="w-full px-2.5 py-2 rounded-xl bg-slate-900/90 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-white placeholder-slate-500"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Issue Category Selector */}
                  <div>
                    <label className="block text-[10px] font-mono uppercase text-slate-400 mb-1.5">
                      సమస్య రకం (Issue Category)
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {SUPPORT_CATEGORIES.map((cat) => {
                        const active = issueCategory === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setIssueCategory(cat.id)}
                            className={`px-2.5 py-1.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-1.5 ${
                              active
                                ? 'bg-cyan-500/20 border-cyan-400 text-white shadow-sm'
                                : 'bg-slate-900/70 border-slate-800 text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            <span className="text-sm">{cat.icon}</span>
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold truncate">{cat.labelEn}</div>
                              <div className="text-[9px] text-slate-400 truncate">{cat.labelTe}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Priority Toggle */}
                  <div className="flex items-center justify-between gap-2 bg-slate-900/70 border border-slate-800 rounded-xl px-3 py-2">
                    <span className="text-[11px] text-slate-300 font-semibold">Priority:</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPriority('NORMAL')}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition ${
                          priority === 'NORMAL'
                            ? 'bg-cyan-600 text-white'
                            : 'bg-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        NORMAL
                      </button>
                      <button
                        type="button"
                        onClick={() => setPriority('URGENT')}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-mono font-bold cursor-pointer transition ${
                          priority === 'URGENT'
                            ? 'bg-rose-600 text-white shadow-md'
                            : 'bg-slate-800 text-rose-300/80 hover:text-white'
                        }`}
                      >
                        🚨 URGENT
                      </button>
                    </div>
                  </div>

                  {/* Quick Starters */}
                  <div>
                    <div className="text-[10px] font-mono uppercase text-slate-400 mb-1">
                      Quick Templates (క్లిక్ చేసి ఎంచుకోండి):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {USER_QUICK_PROMPTS.map((tpl, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => setDraftText(tpl)}
                          className="text-[10px] px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-200 text-left transition cursor-pointer"
                        >
                          {tpl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Message Box */}
                  <textarea
                    rows={2}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    maxLength={1500}
                    placeholder="మీ సమస్యను ఇక్కడ స్పష్టంగా రాయండి..."
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/90 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-white placeholder-slate-500 resize-none"
                  />

                  {errorMsg && (
                    <div className="p-2 rounded-xl bg-rose-950/60 border border-rose-500/40 text-[11px] text-rose-200 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => handleCreateChat()}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{sending ? 'వెయిటింగ్ లిస్టులో చేరుతోంది...' : '⏳ వెయిటింగ్ లిస్టులో చేరండి (Join Queue)'}</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              {/* Active Ticket Status Strip */}
              <div className="px-3 py-2 bg-[#0D1322] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`px-2 py-0.5 rounded-md border text-[10px] font-bold truncate ${categoryMeta.badgeClass}`}>
                    {categoryMeta.icon} {categoryMeta.labelEn}
                  </span>
                  {chatSession.priority === 'URGENT' && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-600/30 border border-rose-500/50 text-[9px] font-mono font-bold text-rose-200">
                      URGENT
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleStartNewTicketView}
                  className="text-[10px] font-mono text-cyan-300 hover:text-white inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800/80 hover:bg-slate-700 cursor-pointer transition shrink-0"
                  title="Start a new support request"
                >
                  <PlusCircle className="w-3 h-3" />
                  <span>New</span>
                </button>
              </div>

              {/* Live Waiting List Token Banner (Only while status === OPEN) */}
              {chatSession.status === 'OPEN' && (
                <div className="px-3 py-2.5 bg-gradient-to-r from-amber-950/75 to-orange-950/55 border-b border-amber-500/40 shrink-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500 text-slate-950 font-mono text-xs font-black">
                        🎫 టోకెన్ #{myQueuePosition}
                      </span>
                      <span className="text-[11px] font-bold text-amber-200">
                        వెయిటింగ్ లిస్టులో ఉన్నారు
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={leavingQueue}
                      onClick={handleLeaveQueue}
                      className="text-[10px] font-mono px-2 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-amber-400/40 text-amber-200 inline-flex items-center gap-1 cursor-pointer transition"
                      title="Leave waiting list if your issue is already resolved"
                    >
                      <LogOut className="w-3 h-3" />
                      <span>{leavingQueue ? '...' : 'Leave Queue'}</span>
                    </button>
                  </div>
                  <p className="text-[10px] text-amber-100/90 leading-relaxed">
                    {myQueuePosition > 1
                      ? `మీ ముందు ${myQueuePosition - 1} మంది వెయిటింగ్‌లో ఉన్నారు. ఒక్కరే టెక్నీషియన్ ఉన్నందున ఒకరి తర్వాత ఒకరికి సహాయం అందుతుంది — మీ వంతు రాగానే ఇక్కడ నోటిఫికేషన్ వస్తుంది.`
                      : 'మీరే తదుపరి నంబర్ (#1)! టెక్నీషియన్ త్వరలోనే మీ చాట్‌లో జాయిన్ అవుతారు.'}
                  </p>
                </div>
              )}

              {/* Live Connected Banner (status === IN_PROGRESS) */}
              {chatSession.status === 'IN_PROGRESS' && (
                <div className="px-3 py-2 bg-emerald-950/60 border-b border-emerald-500/40 flex items-center gap-2 text-[11px] font-bold text-emerald-200 shrink-0">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                  <span>🟢 మీ వంతు వచ్చింది — టెక్నీషియన్ ఇప్పుడు మీతో కనెక్ట్ అయ్యారు!</span>
                </div>
              )}

              {/* Messages Stream */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5 custom-scrollbar bg-[#070A12]">
                {messages.length === 0 ? (
                  <div className="text-center py-8 text-xs text-slate-400">
                    Connecting live chat stream...
                  </div>
                ) : (
                  messages.map((m) => {
                    if (m.senderRole === 'SYSTEM') {
                      return (
                        <div key={m.messageId} className="flex justify-center">
                          <div className="px-3 py-1 rounded-full bg-slate-800/90 border border-slate-700 text-[10px] text-cyan-200 text-center max-w-[92%]">
                            {m.text}
                          </div>
                        </div>
                      );
                    }
                    const isUser = m.senderRole === 'USER';
                    return (
                      <div key={m.messageId} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                        <div className="flex items-center gap-1.5 mb-0.5 px-1">
                          <span className={`text-[9px] font-mono font-bold ${isUser ? 'text-cyan-300' : 'text-emerald-300'}`}>
                            {isUser ? 'మీరు (You)' : `👨‍💻 ${m.senderName}`}
                          </span>
                          <span className="text-[9px] text-slate-500">{formatChatTime(m.createdAtMs)}</span>
                        </div>
                        <div
                          className={`max-w-[85%] px-3 py-2 rounded-2xl text-xs whitespace-pre-wrap break-words leading-relaxed shadow-sm ${
                            isUser
                              ? 'bg-gradient-to-br from-cyan-600 to-sky-700 text-white rounded-br-sm'
                              : 'bg-slate-800/95 border border-emerald-500/30 text-slate-100 rounded-bl-sm'
                          }`}
                        >
                          {m.text}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {errorMsg && (
                <div className="px-3 py-1.5 bg-rose-950/70 border-t border-rose-500/40 text-[10px] text-rose-200 flex items-center gap-1.5 shrink-0">
                  <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
                  <span className="truncate">{errorMsg}</span>
                </div>
              )}

              {/* Composer OR Resolved Banner */}
              {chatSession.status === 'RESOLVED' ? (
                <div className="p-3 bg-emerald-950/40 border-t border-emerald-500/30 space-y-2 shrink-0">
                  <div className="flex items-center gap-2 text-emerald-300 text-xs font-bold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>ఈ టికెట్ ముగిసింది (Support Closed)</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleStartNewTicketView}
                    className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>మళ్ళీ సహాయం కావాలంటే వెయిటింగ్ లిస్టులో చేరండి</span>
                  </button>
                </div>
              ) : (
                <div className="p-2.5 bg-[#0C1220] border-t border-slate-800 space-y-1 shrink-0">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-[10px] text-slate-400">
                      {chatSession.status === 'OPEN'
                        ? 'వెయిట్ చేస్తూ అదనపు వివరాలు పంపవచ్చు'
                        : 'లైవ్ చాట్ యాక్టివ్‌లో ఉంది'}
                    </span>
                    <span className="text-[9px] font-mono text-slate-500">
                      {draftText.length}/1500
                    </span>
                  </div>
                  <div className="flex items-end gap-2">
                    <textarea
                      rows={1}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      maxLength={1500}
                      placeholder="మీ మెసేజ్ ఇక్కడ టైప్ చేయండి..."
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          handleSendMessage();
                        }
                      }}
                      className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-white placeholder-slate-500 resize-none max-h-24"
                    />
                    <button
                      type="button"
                      disabled={sending || !draftText.trim()}
                      onClick={() => handleSendMessage()}
                      className="p-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white shadow-md cursor-pointer transition shrink-0"
                      title="Send message"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`group relative flex items-center gap-2.5 px-4 py-3 rounded-full shadow-[0_10px_30px_rgba(6,182,212,0.35)] border transition-all cursor-pointer ${
          isOpen
            ? 'bg-slate-900 border-cyan-500/60 text-cyan-200 hover:bg-slate-800'
            : 'bg-gradient-to-r from-cyan-600 via-teal-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 border-cyan-300/40 text-white'
        }`}
        aria-label="Open Live Support Waiting List"
      >
        <span className="relative flex items-center justify-center">
          {isOpen ? <X className="w-5 h-5" /> : <MessageSquare className="w-5 h-5" />}
          {!isOpen && (
            <span className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full ring-2 ring-teal-700 ${availabilityBadge.dot}`} />
          )}
        </span>
        <span className="text-xs font-extrabold tracking-wide whitespace-nowrap">
          {isOpen
            ? 'Close Support'
            : chatSession && chatSession.status === 'OPEN'
              ? `⏳ Waiting #${myQueuePosition}`
              : chatSession && chatSession.status === 'IN_PROGRESS'
                ? '🟢 Live Chat Active'
                : '💬 Need Help?'}
        </span>

        {!isOpen && unreadCount > 0 && (
          <span className="absolute -top-2 -right-1 min-w-[22px] h-[22px] px-1.5 rounded-full bg-rose-600 border-2 border-[#07090F] text-[11px] font-mono font-black text-white flex items-center justify-center shadow-lg animate-bounce">
            {unreadCount}
          </span>
        )}
      </button>
    </div>
  );
};
