import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Headphones,
  Search,
  Send,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Trash2,
  RotateCcw,
  Sparkles,
  UserCheck,
  MessageSquare,
  Volume2,
  VolumeX,
  Laptop,
  Lock,
  Play,
  RefreshCw,
  CheckCheck
} from 'lucide-react';
import {
  SupportChatSession,
  SupportChatMessage,
  SupportDeskAvailability,
  SupportDeskStatus,
  ADMIN_CANNED_REPLIES,
  getCategoryMeta,
  formatChatTime,
  playSupportChime,
  sendAdminChatMessage,
  updateSupportChatStatusByAdmin,
  markSupportChatReadByAdmin,
  deleteSupportChatByAdmin,
  saveSupportDeskStatusByAdmin,
  subscribeToChatMessages,
  subscribeToSupportDeskStatus
} from '../services/supportChatService';

interface AdminSupportChatDeskProps {
  chats: SupportChatSession[];
  adminName: string;
  isFirebaseAuthenticated: boolean;
  onRequestGoogleLogin?: () => void;
  onInspectPc?: (pcId: string) => void;
  listenerError?: string;
}

export const AdminSupportChatDesk: React.FC<AdminSupportChatDeskProps> = ({
  chats,
  adminName,
  isFirebaseAuthenticated,
  onRequestGoogleLogin,
  onInspectPc,
  listenerError
}) => {
  const [filterTab, setFilterTab] = useState<'WAITING' | 'IN_PROGRESS' | 'RESOLVED' | 'ALL'>('WAITING');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedChatId, setSelectedChatId] = useState<string>('');
  const [messages, setMessages] = useState<SupportChatMessage[]>([]);
  const [replyText, setReplyText] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [updatingStatus, setUpdatingStatus] = useState<boolean>(false);
  const [savingDesk, setSavingDesk] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [actionError, setActionError] = useState<string>('');

  const [deskStatus, setDeskStatus] = useState<SupportDeskStatus>({
    availability: 'ONLINE',
    statusMessage: 'ఒక్కరే టెక్నీషియన్ ఉన్నారు — ఒకరి తర్వాత ఒకరికి వెయిటింగ్ లిస్ట్ ప్రకారం సహాయం అందుతుంది.',
    activeChatId: '',
    waitingChatIds: [],
    waitingCount: 0,
    updatedAtMs: Date.now()
  });
  const [customStatusMsg, setCustomStatusMsg] = useState<string>(
    'ఒక్కరే టెక్నీషియన్ ఉన్నారు — ఒకరి తర్వాత ఒకరికి వెయిటింగ్ లిస్ట్ ప్రకారం సహాయం అందుతుంది.'
  );

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevUserMsgCountRef = useRef<number>(0);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  // Subscribe to solo technician availability document
  useEffect(() => {
    const unsub = subscribeToSupportDeskStatus((st) => {
      setDeskStatus(st);
      if (st.statusMessage) setCustomStatusMsg(st.statusMessage);
    });
    return () => unsub();
  }, []);

  // Strict FIFO Waiting List (OPEN tickets ordered oldest-first so everyone gets fair turn #1, #2, #3...)
  const waitingQueue = useMemo(() => {
    return chats
      .filter((c) => c.status === 'OPEN')
      .sort((a, b) => a.createdAtMs - b.createdAtMs);
  }, [chats]);

  const waitingPositionMap = useMemo(() => {
    const map = new Map<string, number>();
    waitingQueue.forEach((c, idx) => map.set(c.chatId, idx + 1));
    return map;
  }, [waitingQueue]);

  const inProgressChats = useMemo(
    () => chats.filter((c) => c.status === 'IN_PROGRESS'),
    [chats]
  );

  const selectedChat = useMemo(
    () => chats.find((c) => c.chatId === selectedChatId) || null,
    [chats, selectedChatId]
  );

  // Auto-select currently IN_PROGRESS chat or #1 waiting user
  useEffect(() => {
    if (!selectedChatId && chats.length > 0) {
      const preferred = inProgressChats[0] || waitingQueue[0] || chats[0];
      if (preferred) setSelectedChatId(preferred.chatId);
    } else if (selectedChatId && !chats.some((c) => c.chatId === selectedChatId)) {
      const fallback = inProgressChats[0] || waitingQueue[0] || chats[0];
      setSelectedChatId(fallback?.chatId || '');
    }
  }, [chats, selectedChatId, inProgressChats, waitingQueue]);

  // Subscribe to selected conversation messages
  useEffect(() => {
    if (!selectedChatId || !isFirebaseAuthenticated) {
      setMessages([]);
      prevUserMsgCountRef.current = 0;
      return;
    }

    prevUserMsgCountRef.current = 0;
    const unsub = subscribeToChatMessages(
      selectedChatId,
      (list) => {
        const userCount = list.filter((m) => m.senderRole === 'USER').length;
        if (prevUserMsgCountRef.current > 0 && userCount > prevUserMsgCountRef.current) {
          if (soundEnabledRef.current) playSupportChime('incoming');
        }
        prevUserMsgCountRef.current = userCount;
        setMessages(list);
      },
      (err) => {
        setActionError(err.message || 'Unable to load conversation messages.');
      }
    );

    return () => unsub();
  }, [selectedChatId, isFirebaseAuthenticated]);

  // Auto-clear admin unread badge when opening a chat with unread messages
  useEffect(() => {
    if (selectedChat && selectedChat.unreadByAdmin > 0 && isFirebaseAuthenticated) {
      markSupportChatReadByAdmin(selectedChat.chatId);
    }
  }, [selectedChat?.chatId, selectedChat?.unreadByAdmin, isFirebaseAuthenticated]);

  useEffect(() => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, selectedChatId]);

  const kpis = useMemo(() => {
    const waitingCount = waitingQueue.length;
    const inProgressCount = inProgressChats.length;
    const urgentCount = chats.filter((c) => c.priority === 'URGENT' && c.status !== 'RESOLVED').length;
    const resolvedCount = chats.filter((c) => c.status === 'RESOLVED').length;
    return { waitingCount, inProgressCount, urgentCount, resolvedCount };
  }, [chats, waitingQueue.length, inProgressChats.length]);

  const filteredChats = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const baseList =
      filterTab === 'WAITING'
        ? waitingQueue
        : filterTab === 'IN_PROGRESS'
          ? inProgressChats
          : filterTab === 'RESOLVED'
            ? chats.filter((c) => c.status === 'RESOLVED')
            : chats;

    if (!q) return baseList;
    return baseList.filter(
      (c) =>
        c.operatorName.toLowerCase().includes(q) ||
        c.officeLocation.toLowerCase().includes(q) ||
        c.district.toLowerCase().includes(q) ||
        c.pcName.toLowerCase().includes(q) ||
        c.deviceId.toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
    );
  }, [chats, waitingQueue, inProgressChats, filterTab, searchTerm]);

  const syncDeskAvailability = async (
    nextAvail: SupportDeskAvailability,
    overrideActiveId?: string,
    excludeFromWaitingId?: string
  ) => {
    setSavingDesk(true);
    setActionError('');
    try {
      const remainingWaitingIds = waitingQueue
        .filter((c) => c.chatId !== excludeFromWaitingId)
        .map((c) => c.chatId);

      await saveSupportDeskStatusByAdmin({
        availability: nextAvail,
        statusMessage: customStatusMsg,
        activeChatId: overrideActiveId !== undefined ? overrideActiveId : deskStatus.activeChatId,
        waitingChatIds: remainingWaitingIds
      });
    } catch (err: any) {
      setActionError(err?.message || 'Unable to update solo technician status.');
    } finally {
      setSavingDesk(false);
    }
  };

  // One-click: Serve the next #1 person in the Waiting List!
  const handleCallNextInQueue = async (resolveCurrentFirst = false) => {
    setUpdatingStatus(true);
    setActionError('');
    try {
      if (resolveCurrentFirst && selectedChat && selectedChat.status !== 'RESOLVED') {
        await updateSupportChatStatusByAdmin({
          chatId: selectedChat.chatId,
          status: 'RESOLVED',
          adminName
        });
      }

      const nextWaiting = waitingQueue.find((c) => c.chatId !== (resolveCurrentFirst ? selectedChat?.chatId : ''));
      if (!nextWaiting) {
        await syncDeskAvailability('ONLINE', '');
        return;
      }

      await updateSupportChatStatusByAdmin({
        chatId: nextWaiting.chatId,
        status: 'IN_PROGRESS',
        adminName
      });
      setSelectedChatId(nextWaiting.chatId);
      setFilterTab('IN_PROGRESS');

      await syncDeskAvailability('BUSY', nextWaiting.chatId, nextWaiting.chatId);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to call next waiting user.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSendReply = async (customText?: string) => {
    if (!selectedChat) return;
    const text = (customText ?? replyText).trim();
    if (!text) return;

    setSending(true);
    setActionError('');
    try {
      const wasWaiting = selectedChat.status === 'OPEN';
      await sendAdminChatMessage({
        chatId: selectedChat.chatId,
        adminName,
        text,
        currentStatus: selectedChat.status
      });
      if (!customText) setReplyText('');
      if (wasWaiting) {
        await syncDeskAvailability('BUSY', selectedChat.chatId, selectedChat.chatId);
      }
      if (soundEnabled) playSupportChime('sent');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to send reply.');
    } finally {
      setSending(false);
    }
  };

  const handleChangeStatus = async (nextStatus: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED') => {
    if (!selectedChat) return;
    setUpdatingStatus(true);
    setActionError('');
    try {
      await updateSupportChatStatusByAdmin({
        chatId: selectedChat.chatId,
        status: nextStatus,
        adminName
      });
      if (nextStatus === 'IN_PROGRESS') {
        await syncDeskAvailability('BUSY', selectedChat.chatId, selectedChat.chatId);
      } else if (nextStatus === 'RESOLVED') {
        const stillActive = inProgressChats.find((c) => c.chatId !== selectedChat.chatId);
        await syncDeskAvailability(stillActive ? 'BUSY' : 'ONLINE', stillActive?.chatId || '');
      }
    } catch (err: any) {
      setActionError(err?.message || 'Status update failed.');
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleConfirmDelete = async (chatId: string) => {
    setDeleting(true);
    setActionError('');
    try {
      await deleteSupportChatByAdmin(chatId);
      setConfirmDeleteId(null);
      if (selectedChatId === chatId) setSelectedChatId('');
    } catch (err: any) {
      setActionError(err?.message || 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  if (!isFirebaseAuthenticated) {
    return (
      <div className="max-w-3xl mx-auto p-6">
        <div className="rounded-2xl bg-[#0D1322] border border-amber-500/40 p-6 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6 text-amber-300" />
          </div>
          <h2 className="text-base font-black text-white">
            Google Admin Sign-In Required for Support Waiting List
          </h2>
          <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
            Sign in with your Admin Google account to manage the solo technician waiting list and reply to operators one by one.
          </p>
          {onRequestGoogleLogin && (
            <button
              type="button"
              onClick={onRequestGoogleLogin}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-emerald-600 hover:from-cyan-500 hover:to-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              🔐 Sign in with Google Admin
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto p-3 sm:p-5 space-y-4">
      {/* Solo Technician Availability & Next-in-Queue Control Panel */}
      <div className="rounded-2xl bg-[#0D1322] border border-slate-800 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-emerald-500 to-cyan-500 flex items-center justify-center shadow-lg shrink-0">
              <Headphones className="w-6 h-6 text-slate-950" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-black text-white tracking-tight">
                  ⏳ SOLO TECHNICIAN WAITING LIST &amp; LIVE CHAT
                </h2>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-[10px] font-mono font-bold text-amber-300">
                  1-BY-1 FAIR QUEUE
                </span>
              </div>
              <p className="text-xs text-slate-400">
                మీరు ఒక్కరే కాబట్టి ఒకరి తర్వాత ఒకరికి (FIFO వెయిటింగ్ లిస్ట్ ప్రకారం) సులభంగా సహాయం చేయండి.
              </p>
            </div>
          </div>

          {/* One-Click Serve Next Waiting User Button */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={updatingStatus || waitingQueue.length === 0}
              onClick={() => handleCallNextInQueue(false)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-40 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1.5 shadow-lg cursor-pointer transition"
            >
              <Play className="w-4 h-4 fill-slate-950" />
              <span>
                {waitingQueue.length > 0
                  ? `▶️ తదుపరి యూజర్‌ను పిలవండి (#1 of ${waitingQueue.length})`
                  : '⏳ వెయిటింగ్ లిస్ట్ ఖాళీగా ఉంది'}
              </span>
            </button>

            <button
              type="button"
              disabled={savingDesk}
              onClick={() => syncDeskAvailability(deskStatus.availability)}
              className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-300 text-xs font-mono font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
              title="Sync exact Waiting List queue numbers (#1, #2, #3...) to all waiting users"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${savingDesk ? 'animate-spin' : ''}`} />
              <span>Sync Queue</span>
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="p-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 cursor-pointer"
              title={soundEnabled ? 'Mute incoming alert chime' : 'Enable incoming alert chime'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
            </button>
          </div>
        </div>

        {/* Availability Toggle + Public Status Message + KPIs */}
        <div className="pt-3 border-t border-slate-800/80 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-mono text-slate-400">Your Live Status:</span>
            {(
              [
                { id: 'ONLINE', label: '🟢 Online (Available)', activeCls: 'bg-emerald-600 text-white border-emerald-400' },
                { id: 'BUSY', label: '🟡 Busy (1-on-1)', activeCls: 'bg-amber-600 text-white border-amber-400' },
                { id: 'OFFLINE', label: '🔴 Offline (Queue Only)', activeCls: 'bg-rose-600 text-white border-rose-400' }
              ] as const
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                disabled={savingDesk}
                onClick={() => syncDeskAvailability(st.id)}
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition ${
                  deskStatus.availability === st.id
                    ? `${st.activeCls} shadow-md`
                    : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="px-3 py-1.5 rounded-xl bg-amber-950/50 border border-amber-500/30 text-xs font-mono">
              <span className="text-amber-300 font-bold">{kpis.waitingCount}</span>
              <span className="text-slate-400 ml-1.5">Waiting</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-cyan-950/50 border border-cyan-500/30 text-xs font-mono">
              <span className="text-cyan-300 font-bold">{kpis.inProgressCount}</span>
              <span className="text-slate-400 ml-1.5">Active</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-rose-950/50 border border-rose-500/30 text-xs font-mono">
              <span className="text-rose-300 font-bold">{kpis.urgentCount}</span>
              <span className="text-slate-400 ml-1.5">Urgent</span>
            </div>
            <div className="px-3 py-1.5 rounded-xl bg-emerald-950/50 border border-emerald-500/30 text-xs font-mono">
              <span className="text-emerald-300 font-bold">{kpis.resolvedCount}</span>
              <span className="text-slate-400 ml-1.5">Done</span>
            </div>
          </div>
        </div>

        {/* Editable Operator Notice */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <input
            type="text"
            value={customStatusMsg}
            onChange={(e) => setCustomStatusMsg(e.target.value)}
            maxLength={240}
            placeholder="యూజర్లకు కనిపించే స్టేటస్ మెసేజ్ (ఉదా: మధ్యాహ్నం 2 గంటలకు అందుబాటులో ఉంటాను)..."
            className="flex-1 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-slate-200 placeholder-slate-500"
          />
          <button
            type="button"
            disabled={savingDesk}
            onClick={() => syncDeskAvailability(deskStatus.availability)}
            className="px-3.5 py-2 rounded-xl bg-cyan-700 hover:bg-cyan-600 text-white text-xs font-bold cursor-pointer transition shrink-0"
          >
            💾 Update Notice
          </button>
        </div>
      </div>

      {(listenerError || actionError) && (
        <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-4 py-2.5 text-xs text-rose-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          <span>{listenerError || actionError}</span>
        </div>
      )}

      {/* Main 2-Pane Split Desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[580px]">
        {/* Left Pane: FIFO Waiting List & Ticket Queue */}
        <div className="lg:col-span-4 rounded-2xl bg-[#0D1322] border border-slate-800 flex flex-col overflow-hidden max-h-[660px]">
          <div className="p-3 border-b border-slate-800 space-y-2.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search operator, GP, district, PC ID..."
                className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 focus:outline-none text-xs text-white placeholder-slate-500"
              />
            </div>

            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'WAITING', label: `Wait (${kpis.waitingCount})` },
                  { id: 'IN_PROGRESS', label: `Live (${kpis.inProgressCount})` },
                  { id: 'RESOLVED', label: `Done (${kpis.resolvedCount})` },
                  { id: 'ALL', label: 'All' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`py-1.5 rounded-lg text-[10px] font-mono font-bold transition cursor-pointer ${
                    filterTab === tab.id
                      ? 'bg-cyan-600 text-white shadow'
                      : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80 custom-scrollbar">
            {filteredChats.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <MessageSquare className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-xs font-semibold text-slate-400">
                  {filterTab === 'WAITING'
                    ? 'వెయిటింగ్ లిస్టులో ఎవరూ లేరు!'
                    : 'No support tickets in this filter.'}
                </p>
                <p className="text-[11px] text-slate-500">
                  సహాయం కావాల్సిన యూజర్లు వెయిటింగ్ లిస్టులో చేరగానే ఇక్కడ #1, #2, #3 క్రమంలో కనిపిస్తారు.
                </p>
              </div>
            ) : (
              filteredChats.map((chat) => {
                const isSelected = chat.chatId === selectedChatId;
                const cat = getCategoryMeta(chat.issueCategory);
                const queuePos = waitingPositionMap.get(chat.chatId);
                return (
                  <button
                    key={chat.chatId}
                    type="button"
                    onClick={() => {
                      setSelectedChatId(chat.chatId);
                      setConfirmDeleteId(null);
                    }}
                    className={`w-full text-left p-3 transition cursor-pointer ${
                      isSelected
                        ? 'bg-cyan-950/45 border-l-4 border-l-cyan-400'
                        : 'hover:bg-slate-900/70 border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {queuePos !== undefined && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 text-[10px] font-mono font-black shrink-0">
                              #{queuePos}
                            </span>
                          )}
                          <span className="text-xs font-extrabold text-white truncate">
                            {chat.operatorName}
                          </span>
                          {chat.priority === 'URGENT' && chat.status !== 'RESOLVED' && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-[9px] font-mono font-black text-white">
                              URGENT
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">
                          🏢 {chat.officeLocation || 'Office'} {chat.district ? `• ${chat.district}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatChatTime(chat.updatedAtMs)}
                        </span>
                        {chat.unreadByAdmin > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-[10px] font-mono font-black text-white flex items-center justify-center animate-pulse">
                            {chat.unreadByAdmin}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-[11px] text-slate-300 truncate mt-1.5">
                      {chat.lastSenderRole === 'ADMIN' ? '↪ You: ' : ''}
                      {chat.lastMessageText || 'Joined Waiting List'}
                    </p>

                    <div className="flex items-center justify-between gap-2 mt-2">
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${cat.badgeClass}`}>
                        {cat.icon} {cat.labelEn}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${
                          chat.status === 'RESOLVED'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : chat.status === 'IN_PROGRESS'
                              ? 'bg-cyan-500/20 text-cyan-300'
                              : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {chat.status === 'OPEN' ? 'WAITING' : chat.status}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Active 1-on-1 Conversation Workspace */}
        <div className="lg:col-span-8 rounded-2xl bg-[#0D1322] border border-slate-800 flex flex-col overflow-hidden max-h-[660px]">
          {!selectedChat ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center">
                <Headphones className="w-7 h-7 text-cyan-400" />
              </div>
              <h3 className="text-sm font-bold text-white">Select a User from the Waiting List</h3>
              <p className="text-xs text-slate-400 max-w-sm">
                Click "▶️ తదుపరి యూజర్‌ను పిలవండి" above to assist waiting operators one by one without stress.
              </p>
            </div>
          ) : (
            <>
              {/* Selected Ticket Header */}
              <div className="p-3.5 bg-[#0A0F1D] border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {waitingPositionMap.has(selectedChat.chatId) && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-mono font-black">
                        WAITING #{waitingPositionMap.get(selectedChat.chatId)}
                      </span>
                    )}
                    <h3 className="text-sm font-black text-white">{selectedChat.operatorName}</h3>
                    <span
                      className={`px-2 py-0.5 rounded-md border text-[10px] font-bold ${
                        getCategoryMeta(selectedChat.issueCategory).badgeClass
                      }`}
                    >
                      {getCategoryMeta(selectedChat.issueCategory).icon}{' '}
                      {getCategoryMeta(selectedChat.issueCategory).labelEn}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-400 font-mono">
                    <span>🏢 {selectedChat.officeLocation || 'N/A'}</span>
                    {selectedChat.district && <span>📍 {selectedChat.district}</span>}
                    <span className="inline-flex items-center gap-1 text-cyan-300">
                      <Laptop className="w-3 h-3" />
                      {selectedChat.pcName} ({selectedChat.deviceId})
                    </span>
                  </div>
                </div>

                {/* Solo Admin Action Buttons */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {onInspectPc && (
                    <button
                      type="button"
                      onClick={() => onInspectPc(selectedChat.deviceId)}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-cyan-500/40 text-cyan-300 text-[11px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer transition"
                      title="Open this machine in PC Horoscope"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>PC Horoscope</span>
                    </button>
                  )}

                  {selectedChat.status === 'OPEN' && (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleChangeStatus('IN_PROGRESS')}
                      className="px-2.5 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Start Helping</span>
                    </button>
                  )}

                  {selectedChat.status !== 'RESOLVED' ? (
                    <>
                      <button
                        type="button"
                        disabled={updatingStatus}
                        onClick={() => handleChangeStatus('RESOLVED')}
                        className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Resolve</span>
                      </button>

                      {waitingQueue.some((c) => c.chatId !== selectedChat.chatId) && (
                        <button
                          type="button"
                          disabled={updatingStatus}
                          onClick={() => handleCallNextInQueue(true)}
                          className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-amber-500 hover:from-emerald-400 hover:to-amber-400 text-slate-950 text-[11px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition shadow"
                          title="Finish this chat and immediately call the next #1 waiting user"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          <span>Resolve &amp; Next</span>
                        </button>
                      )}
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={updatingStatus}
                      onClick={() => handleChangeStatus('OPEN')}
                      className="px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reopen</span>
                    </button>
                  )}

                  {confirmDeleteId === selectedChat.chatId ? (
                    <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-500/50 rounded-xl px-2 py-1">
                      <span className="text-[10px] text-rose-200 font-bold">Delete?</span>
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => handleConfirmDelete(selectedChat.chatId)}
                        className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selectedChat.chatId)}
                      className="p-1.5 rounded-xl bg-rose-950/60 hover:bg-rose-800 border border-rose-500/30 text-rose-300 cursor-pointer transition"
                      title="Delete support ticket"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Conversation Thread */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 custom-scrollbar bg-[#070A12]">
                {messages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <Clock className="w-4 h-4 animate-spin" />
                    <span>Loading live conversation...</span>
                  </div>
                ) : (
                  messages.map((m) => {
                    if (m.senderRole === 'SYSTEM') {
                      return (
                        <div key={m.messageId} className="flex justify-center">
                          <div className="px-3.5 py-1 rounded-full bg-slate-800/90 border border-slate-700 text-[11px] text-cyan-200">
                            {m.text}
                          </div>
                        </div>
                      );
                    }
                    const isAdminMsg = m.senderRole === 'ADMIN';
                    return (
                      <div key={m.messageId} className={`flex flex-col ${isAdminMsg ? 'items-end' : 'items-start'}`}>
                        <div className="flex items-center gap-2 mb-0.5 px-1">
                          <span className={`text-[10px] font-mono font-bold ${isAdminMsg ? 'text-emerald-300' : 'text-amber-300'}`}>
                            {isAdminMsg ? `👨‍💻 ${m.senderName} (Admin)` : `👤 ${m.senderName}`}
                          </span>
                          <span className="text-[10px] text-slate-500">{formatChatTime(m.createdAtMs)}</span>
                        </div>
                        <div
                          className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs whitespace-pre-wrap break-words leading-relaxed shadow-sm ${
                            isAdminMsg
                              ? 'bg-gradient-to-br from-emerald-600 to-teal-700 text-white rounded-br-sm'
                              : 'bg-slate-800/95 border border-slate-700 text-slate-100 rounded-bl-sm'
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

              {/* Canned Replies + Composer */}
              <div className="p-3 bg-[#0A0F1D] border-t border-slate-800 space-y-2.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] font-mono text-slate-400 mr-1">Quick Replies:</span>
                  {ADMIN_CANNED_REPLIES.map((tpl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={sending}
                      onClick={() => handleSendReply(tpl.text)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-emerald-950/70 border border-slate-700 hover:border-emerald-500/50 text-[11px] text-emerald-200 transition cursor-pointer"
                      title={tpl.text}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    maxLength={1500}
                    placeholder="యూజర్‌కు సమాధానం రాయండి... (Enter to send, Shift+Enter for new line)"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendReply();
                      }
                    }}
                    className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-400 focus:outline-none text-xs text-white placeholder-slate-500 resize-none"
                  />
                  <button
                    type="button"
                    disabled={sending || !replyText.trim()}
                    onClick={() => handleSendReply()}
                    className="px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 disabled:opacity-40 text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-lg cursor-pointer transition shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span>Reply</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
