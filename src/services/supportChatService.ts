import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  serverTimestamp,
  increment,
  writeBatch,
  Timestamp
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';

export type SupportIssueCategory =
  | 'DSC_TOKEN'
  | 'EDGE_IE_MODE'
  | 'ACTIVEX_SIGNING'
  | 'INSTALLATION'
  | 'PAYMENT_LICENSE'
  | 'GENERAL';

export type SupportChatStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
export type SupportChatPriority = 'NORMAL' | 'URGENT';
export type SupportSenderRole = 'USER' | 'ADMIN' | 'SYSTEM';
export type SupportDeskAvailability = 'ONLINE' | 'BUSY' | 'OFFLINE';

export interface SupportDeskStatus {
  availability: SupportDeskAvailability;
  statusMessage: string;
  activeChatId: string;
  waitingChatIds: string[];
  waitingCount: number;
  updatedAtMs: number;
}

export interface SupportChatSession {
  chatId: string;
  deviceId: string;
  pcName: string;
  operatorName: string;
  officeLocation: string;
  district: string;
  issueCategory: SupportIssueCategory;
  status: SupportChatStatus;
  priority: SupportChatPriority;
  lastMessageText: string;
  lastSenderRole: SupportSenderRole;
  unreadByAdmin: number;
  unreadByUser: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SupportChatMessage {
  messageId: string;
  chatId: string;
  senderRole: SupportSenderRole;
  senderName: string;
  text: string;
  createdAtMs: number;
}

export const SUPPORT_CATEGORIES: {
  id: SupportIssueCategory;
  icon: string;
  labelEn: string;
  labelTe: string;
  badgeClass: string;
}[] = [
  {
    id: 'DSC_TOKEN',
    icon: '🔑',
    labelEn: 'DSC / USB Token',
    labelTe: 'డిజిటల్ కీ (DSC)',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/40'
  },
  {
    id: 'EDGE_IE_MODE',
    icon: '🌐',
    labelEn: 'Edge IE Mode',
    labelTe: 'Edge IE మోడ్',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/40'
  },
  {
    id: 'ACTIVEX_SIGNING',
    icon: '✍️',
    labelEn: 'ActiveX / Signing',
    labelTe: 'ActiveX / సైనింగ్',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/40'
  },
  {
    id: 'INSTALLATION',
    icon: '⚙️',
    labelEn: 'Install / Update',
    labelTe: 'ఇన్‌స్టాల్ / అప్‌డేట్',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
  },
  {
    id: 'PAYMENT_LICENSE',
    icon: '💳',
    labelEn: 'Payment / License',
    labelTe: 'పేమెంట్ / లైసెన్స్',
    badgeClass: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
  },
  {
    id: 'GENERAL',
    icon: '❓',
    labelEn: 'General Help',
    labelTe: 'సాధారణ సహాయం',
    badgeClass: 'bg-slate-500/15 text-slate-300 border-slate-500/40'
  }
];

export const USER_QUICK_PROMPTS: string[] = [
  '🔑 USB DSC Token డిటెక్ట్ అవ్వడం లేదు, సహాయం కావాలి.',
  '🌐 UBD పోర్టల్ Edge IE Mode లో ఓపెన్ అవ్వడం లేదు.',
  '✍️ సర్టిఫికెట్ సైనింగ్ / ActiveX Error వస్తుంది.',
  '⚙️ Tool ఇన్‌స్టాలేషన్ లేదా అప్‌డేట్ లో సమస్య ఉంది.'
];

export const ADMIN_CANNED_REPLIES: { label: string; text: string }[] = [
  {
    label: '👋 మీ వంతు వచ్చింది',
    text: 'నమస్కారం! మీ వెయిటింగ్ లిస్ట్ వంతు వచ్చింది. దయచేసి మీ సమస్య వివరాలు చెప్పండి, ఇప్పుడే పరిష్కరిద్దాం.'
  },
  {
    label: '⏳ 2 నిమిషాలు ఆగండి',
    text: 'దయచేసి 2 నిమిషాలు వేచి ఉండండి, మీ సమస్యను చెక్ చేసి వెంటనే సమాధానం ఇస్తాను.'
  },
  {
    label: '🔑 DSC Fix',
    text: 'దయచేసి USB DSC Token ఒకసారి తీసి మళ్ళీ వేరే USB పోర్ట్ లో పెట్టి, Tool లో "DSC DigiSigner" -> Restart Service క్లిక్ చేయండి.'
  },
  {
    label: '🌐 Edge IE Fix',
    text: 'Microsoft Edge పూర్తిగా క్లోజ్ చేసి, E-Vedhika Tool లో "Repair IE Mode" లేదా "Deploy All" రన్ చేసి మళ్ళీ UBD పోర్టల్ ఓపెన్ చేయండి.'
  },
  {
    label: '✅ Resolved Check',
    text: 'దయచేసి ఇప్పుడు UBD పోర్టల్ చెక్ చేసి, సమస్య పరిష్కారమైందో లేదో చెప్పండి — తదుపరి యూజర్‌కు సహాయం చేయాలి.'
  }
];

export function getCategoryMeta(cat: string) {
  return SUPPORT_CATEGORIES.find((c) => c.id === cat) || SUPPORT_CATEGORIES[SUPPORT_CATEGORIES.length - 1];
}

function sanitizeId(raw: string, fallbackPrefix: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`;
}

export function generateSupportChatId(deviceId: string): string {
  const shortDev = sanitizeId(deviceId, 'PC').slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  return sanitizeId(`chat_${shortDev}_${Date.now()}_${rand}`, 'chat');
}

function generateMessageId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `msg_${Date.now()}_${rand}`;
}

function toMs(val: unknown): number {
  if (!val) return Date.now();
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as any).toMillis === 'function') {
    return (val as any).toMillis();
  }
  if (typeof val === 'number') return val;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export function formatChatTime(ms: number): string {
  try {
    const d = new Date(ms);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
    }
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return '';
  }
}

export function playSupportChime(kind: 'incoming' | 'sent' = 'incoming'): void {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const now = ctx.currentTime;
    if (kind === 'incoming') {
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.setValueAtTime(988, now + 0.09);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    } else {
      osc.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.03, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    }
    setTimeout(() => {
      try {
        ctx.close();
      } catch {}
    }, 350);
  } catch {}
}

function mapChatDoc(id: string, d: Record<string, any>): SupportChatSession {
  return {
    chatId: String(d.chatId || id),
    deviceId: String(d.deviceId || 'UNKNOWN-PC'),
    pcName: String(d.pcName || 'Operator PC'),
    operatorName: String(d.operatorName || 'Operator'),
    officeLocation: String(d.officeLocation || ''),
    district: String(d.district || ''),
    issueCategory: (d.issueCategory || 'GENERAL') as SupportIssueCategory,
    status: (d.status || 'OPEN') as SupportChatStatus,
    priority: (d.priority || 'NORMAL') as SupportChatPriority,
    lastMessageText: String(d.lastMessageText || ''),
    lastSenderRole: (d.lastSenderRole || 'USER') as SupportSenderRole,
    unreadByAdmin: typeof d.unreadByAdmin === 'number' ? d.unreadByAdmin : 0,
    unreadByUser: typeof d.unreadByUser === 'number' ? d.unreadByUser : 0,
    createdAtMs: toMs(d.createdAt),
    updatedAtMs: toMs(d.updatedAt)
  };
}

function mapMessageDoc(id: string, d: Record<string, any>): SupportChatMessage {
  return {
    messageId: String(d.messageId || id),
    chatId: String(d.chatId || ''),
    senderRole: (d.senderRole || 'USER') as SupportSenderRole,
    senderName: String(d.senderName || 'User'),
    text: String(d.text || ''),
    createdAtMs: toMs(d.createdAt)
  };
}

async function pingTelegramSupportAlert(payload: {
  operatorName: string;
  pcName: string;
  officeLocation: string;
  district: string;
  issueCategory: SupportIssueCategory;
  priority: SupportChatPriority;
  messageText: string;
  isNewTicket: boolean;
}) {
  try {
    await fetch('/api/support-chat/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  } catch {
    // Best-effort alert; Firestore real-time sync already delivers instantly
  }
}

export async function startSupportChat(params: {
  deviceId: string;
  pcName: string;
  operatorName: string;
  officeLocation: string;
  district: string;
  issueCategory: SupportIssueCategory;
  priority: SupportChatPriority;
  initialMessage: string;
}): Promise<string> {
  const cleanDeviceId = sanitizeId(params.deviceId, 'PC');
  const chatId = generateSupportChatId(cleanDeviceId);
  const messageId = generateMessageId();
  const cleanOperator = params.operatorName.trim().slice(0, 100) || 'Operator';
  const cleanPcName = params.pcName.trim().slice(0, 128) || 'E-Vedhika Web Client';
  const cleanOffice = params.officeLocation.trim().slice(0, 160);
  const cleanDistrict = params.district.trim().slice(0, 100);
  const cleanText = params.initialMessage.trim().slice(0, 1500);

  if (!cleanText) {
    throw new Error('Message text is required');
  }

  const chatPath = `support_chats/${chatId}`;
  const msgPath = `support_chats/${chatId}/messages/${messageId}`;

  try {
    // 1. Create parent chat session first so Master Gate exists() passes for subcollection
    await setDoc(doc(db, 'support_chats', chatId), {
      chatId,
      deviceId: cleanDeviceId,
      pcName: cleanPcName,
      operatorName: cleanOperator,
      officeLocation: cleanOffice,
      district: cleanDistrict,
      issueCategory: params.issueCategory,
      status: 'OPEN',
      priority: params.priority,
      lastMessageText: cleanText.slice(0, 500),
      lastSenderRole: 'USER',
      unreadByAdmin: 1,
      unreadByUser: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, chatPath);
  }

  try {
    // 2. Write opening user message
    await setDoc(doc(db, 'support_chats', chatId, 'messages', messageId), {
      messageId,
      chatId,
      senderRole: 'USER',
      senderName: cleanOperator,
      text: cleanText,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, msgPath);
  }

  pingTelegramSupportAlert({
    operatorName: cleanOperator,
    pcName: cleanPcName,
    officeLocation: cleanOffice,
    district: cleanDistrict,
    issueCategory: params.issueCategory,
    priority: params.priority,
    messageText: cleanText,
    isNewTicket: true
  });

  return chatId;
}

export async function sendUserChatMessage(params: {
  chatId: string;
  operatorName: string;
  pcName: string;
  officeLocation: string;
  district: string;
  issueCategory: SupportIssueCategory;
  priority: SupportChatPriority;
  text: string;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 1500);
  if (!cleanText) return;

  const cleanOperator = params.operatorName.trim().slice(0, 100) || 'Operator';
  const messageId = generateMessageId();

  try {
    await setDoc(doc(db, 'support_chats', params.chatId, 'messages', messageId), {
      messageId,
      chatId: params.chatId,
      senderRole: 'USER',
      senderName: cleanOperator,
      text: cleanText,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `support_chats/${params.chatId}/messages/${messageId}`);
  }

  try {
    await updateDoc(doc(db, 'support_chats', params.chatId), {
      operatorName: cleanOperator,
      officeLocation: params.officeLocation.trim().slice(0, 160),
      district: params.district.trim().slice(0, 100),
      issueCategory: params.issueCategory,
      priority: params.priority,
      lastMessageText: cleanText.slice(0, 500),
      lastSenderRole: 'USER',
      unreadByAdmin: increment(1),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `support_chats/${params.chatId}`);
  }

  if (params.priority === 'URGENT') {
    pingTelegramSupportAlert({
      operatorName: cleanOperator,
      pcName: params.pcName,
      officeLocation: params.officeLocation,
      district: params.district,
      issueCategory: params.issueCategory,
      priority: params.priority,
      messageText: cleanText,
      isNewTicket: false
    });
  }
}

export async function sendAdminChatMessage(params: {
  chatId: string;
  adminName: string;
  text: string;
  currentStatus: SupportChatStatus;
}): Promise<void> {
  const cleanText = params.text.trim().slice(0, 1500);
  if (!cleanText) return;

  const cleanAdmin = params.adminName.trim().slice(0, 100) || 'E-Vedhika Technician';
  const messageId = generateMessageId();
  const nextStatus: SupportChatStatus = params.currentStatus === 'OPEN' ? 'IN_PROGRESS' : params.currentStatus;

  try {
    await setDoc(doc(db, 'support_chats', params.chatId, 'messages', messageId), {
      messageId,
      chatId: params.chatId,
      senderRole: 'ADMIN',
      senderName: cleanAdmin,
      text: cleanText,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `support_chats/${params.chatId}/messages/${messageId}`);
  }

  try {
    await updateDoc(doc(db, 'support_chats', params.chatId), {
      status: nextStatus,
      lastMessageText: cleanText.slice(0, 500),
      lastSenderRole: 'ADMIN',
      unreadByAdmin: 0,
      unreadByUser: increment(1),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `support_chats/${params.chatId}`);
  }
}

export async function updateSupportChatStatusByAdmin(params: {
  chatId: string;
  status: SupportChatStatus;
  adminName: string;
  priority?: SupportChatPriority;
}): Promise<void> {
  const systemText =
    params.status === 'IN_PROGRESS'
      ? `👨‍💻 టెక్నీషియన్ (${params.adminName}) లైవ్ సపోర్ట్‌లో జాయిన్ అయ్యారు.`
      : params.status === 'RESOLVED'
        ? `✅ ఈ సపోర్ట్ టికెట్‌ను టెక్నీషియన్ (${params.adminName}) పరిష్కరించారు (Marked Resolved).`
        : `🔄 టికెట్ మళ్ళీ ఓపెన్ చేయబడింది (Reopened by ${params.adminName}).`;

  const messageId = generateMessageId();

  try {
    const updatePayload: Record<string, any> = {
      status: params.status,
      lastMessageText: systemText.slice(0, 500),
      lastSenderRole: 'SYSTEM',
      unreadByAdmin: 0,
      unreadByUser: increment(1),
      updatedAt: serverTimestamp()
    };
    if (params.priority) {
      updatePayload.priority = params.priority;
    }

    await updateDoc(doc(db, 'support_chats', params.chatId), updatePayload);
    await setDoc(doc(db, 'support_chats', params.chatId, 'messages', messageId), {
      messageId,
      chatId: params.chatId,
      senderRole: 'SYSTEM',
      senderName: 'Support System',
      text: systemText,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `support_chats/${params.chatId}`);
  }
}

export async function markSupportChatReadByUser(chatId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'support_chats', chatId), {
      unreadByUser: 0,
      updatedAt: serverTimestamp()
    });
  } catch {
    // Non-fatal if chat was resolved/deleted
  }
}

export async function markSupportChatReadByAdmin(chatId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'support_chats', chatId), {
      unreadByAdmin: 0,
      updatedAt: serverTimestamp()
    });
  } catch {
    // Non-fatal
  }
}

export async function deleteSupportChatByAdmin(chatId: string): Promise<void> {
  try {
    const msgsSnap = await getDocs(
      query(collection(db, 'support_chats', chatId, 'messages'), limit(200))
    );
    if (!msgsSnap.empty) {
      const batch = writeBatch(db);
      msgsSnap.forEach((m) => batch.delete(m.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'support_chats', chatId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `support_chats/${chatId}`);
  }
}

function isQuotaExceededError(err: unknown): boolean {
  const msg = String((err as any)?.code || (err as any)?.message || err || '');
  return /quota|resource-exhausted/i.test(msg);
}

const ADMIN_CHATS_CACHE_KEY = 'evedhika_admin_support_chats_cache_v1';

export function readCachedAdminSupportChats(): SupportChatSession[] {
  try {
    const raw = localStorage.getItem(ADMIN_CHATS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.chats) ? parsed.chats : [];
  } catch {
    return [];
  }
}

function writeCachedAdminSupportChats(chats: SupportChatSession[]): void {
  try {
    localStorage.setItem(ADMIN_CHATS_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), chats }));
  } catch {}
}

export function subscribeToUserChatSession(
  chatId: string,
  onUpdate: (chat: SupportChatSession | null) => void,
  onError?: (err: Error) => void
): () => void {
  const ref = doc(db, 'support_chats', chatId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(mapChatDoc(snap.id, snap.data() as Record<string, any>));
    },
    (err) => {
      if (isQuotaExceededError(err)) {
        console.warn('SupportChat session listener paused (daily free quota reached).');
        if (onError) onError(new Error('Daily free Firestore quota reached. Resets at midnight Pacific Time.'));
        return;
      }
      console.warn('SupportChat session listener error:', err);
      if (onError) onError(err);
    }
  );
}

export function subscribeToChatMessages(
  chatId: string,
  onUpdate: (messages: SupportChatMessage[]) => void,
  onError?: (err: Error) => void
): () => void {
  // Uses where('chatId', '==', chatId) so security rule resource.data.chatId == chatId passes cleanly without composite index
  const q = query(
    collection(db, 'support_chats', chatId, 'messages'),
    where('chatId', '==', chatId),
    limit(80)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => mapMessageDoc(d.id, d.data() as Record<string, any>))
        .sort((a, b) => {
          if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
          return a.messageId.localeCompare(b.messageId);
        });
      onUpdate(list);
    },
    (err) => {
      if (isQuotaExceededError(err)) {
        console.warn('SupportChat messages listener paused (daily free quota reached).');
        if (onError) onError(new Error('Daily free Firestore quota reached. Resets at midnight Pacific Time.'));
        return;
      }
      console.warn('SupportChat messages listener error:', err);
      if (onError) onError(err);
    }
  );
}

export async function leaveWaitingQueueByUser(chatId: string, operatorName: string): Promise<void> {
  const cleanName = operatorName.trim().slice(0, 100) || 'Operator';
  const note = '✅ నా సమస్య పరిష్కారమైంది — వెయిటింగ్ లిస్ట్ నుండి తప్పుకుంటున్నాను (Left Waiting List).';
  const messageId = generateMessageId();

  try {
    await setDoc(doc(db, 'support_chats', chatId, 'messages', messageId), {
      messageId,
      chatId,
      senderRole: 'USER',
      senderName: cleanName,
      text: note,
      createdAt: serverTimestamp()
    });
  } catch {
    // Non-fatal if already closed
  }

  try {
    await updateDoc(doc(db, 'support_chats', chatId), {
      status: 'RESOLVED',
      lastMessageText: note.slice(0, 500),
      lastSenderRole: 'USER',
      unreadByAdmin: 0,
      unreadByUser: 0,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `support_chats/${chatId}`);
  }
}

export async function saveSupportDeskStatusByAdmin(params: {
  availability: SupportDeskAvailability;
  statusMessage?: string;
  activeChatId?: string;
  waitingChatIds: string[];
}): Promise<void> {
  const cleanIds = params.waitingChatIds
    .map((id) => sanitizeId(id, 'chat'))
    .slice(0, 50);

  try {
    await setDoc(doc(db, 'app_settings', 'support_desk'), {
      policyId: 'support_desk',
      availability: params.availability,
      statusMessage: (params.statusMessage || '').trim().slice(0, 240),
      activeChatId: params.activeChatId ? sanitizeId(params.activeChatId, 'chat') : '',
      waitingChatIds: cleanIds,
      waitingCount: cleanIds.length,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'app_settings/support_desk');
  }
}

export function subscribeToSupportDeskStatus(
  onUpdate: (status: SupportDeskStatus) => void
): () => void {
  const defaultStatus: SupportDeskStatus = {
    availability: 'ONLINE',
    statusMessage: 'ఒక్కరే టెక్నీషియన్ ఉన్నారు — ఒకరి తర్వాత ఒకరికి వెయిటింగ్ లిస్ట్ ప్రకారం సహాయం అందుతుంది.',
    activeChatId: '',
    waitingChatIds: [],
    waitingCount: 0,
    updatedAtMs: Date.now()
  };

  return onSnapshot(
    doc(db, 'app_settings', 'support_desk'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(defaultStatus);
        return;
      }
      const d = snap.data() as Record<string, any>;
      onUpdate({
        availability: (d.availability || 'ONLINE') as SupportDeskAvailability,
        statusMessage: String(d.statusMessage || defaultStatus.statusMessage),
        activeChatId: String(d.activeChatId || ''),
        waitingChatIds: Array.isArray(d.waitingChatIds) ? d.waitingChatIds.map(String) : [],
        waitingCount: typeof d.waitingCount === 'number' ? d.waitingCount : 0,
        updatedAtMs: toMs(d.updatedAt)
      });
    },
    () => {
      onUpdate(defaultStatus);
    }
  );
}

export function subscribeToAllAdminSupportChats(
  onUpdate: (chats: SupportChatSession[]) => void,
  onError?: (err: Error) => void
): () => void {
  const cached = readCachedAdminSupportChats();
  if (cached.length > 0) {
    onUpdate(cached);
  }

  const q = query(
    collection(db, 'support_chats'),
    orderBy('updatedAt', 'desc'),
    limit(40)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapChatDoc(d.id, d.data() as Record<string, any>));
      writeCachedAdminSupportChats(list);
      onUpdate(list);
    },
    (err) => {
      if (isQuotaExceededError(err)) {
        console.warn('Admin SupportChats listener paused (daily free quota reached) — using cached chats.');
        if (onError) {
          onError(
            new Error(
              'Firestore daily free read quota reached — showing cached support chats. Quota resets automatically at midnight Pacific Time.'
            )
          );
        }
        return;
      }
      console.warn('Admin SupportChats listener notice:', err);
      if (onError) onError(err);
    }
  );
}
