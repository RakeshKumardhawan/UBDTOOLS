import {
  db,
  auth,
  ADMIN_EMAIL,
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDocs,
  query,
  where,
  limit,
  serverTimestamp,
  OperationType,
  handleFirestoreError,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID
} from '../firebase';

const FIRESTORE_QUOTA_CONSOLE_URL = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/firestore/databases/${FIRESTORE_DATABASE_ID}/data?openUpgradeDialog=true`;

let lastPostsQuotaExceeded = false;
let lastPostsQuotaMessage = '';

export function getPostsQuotaNotice(): {
  quotaExceeded: boolean;
  message: string;
  consoleUrl: string;
} {
  return {
    quotaExceeded: lastPostsQuotaExceeded,
    message: lastPostsQuotaMessage,
    consoleUrl: FIRESTORE_QUOTA_CONSOLE_URL
  };
}

export interface AdminPostItem {
  id: string;
  slug?: string;
  title: string;
  content: string;
  date: string;
  time?: string;
  importance: 'High' | 'Normal' | 'Low';
  category?: string;
  author?: string;
  sendTelegram?: boolean;
  pollQuestion?: string;
  pollOptions?: string[];
  editedAt?: string;
  source?: 'firestore' | 'server' | 'static';
}

export interface PostInputPayload {
  title: string;
  content: string;
  importance: 'High' | 'Normal' | 'Low';
  category: string;
  author?: string;
  date?: string;
  sendTelegram?: boolean;
  pollQuestion?: string;
  pollOptions?: string[];
}

export type EngagementType = 'LIKE' | 'REACTION' | 'POLL_VOTE' | 'COMMENT';

export interface PostEngagementItem {
  id: string;
  engagementId: string;
  postId: string;
  postTitle?: string;
  type: EngagementType;
  deviceId: string;
  userName?: string;
  officeLocation?: string;
  emoji?: string;
  pollOptionIndex?: number;
  pollOptionText?: string;
  commentText?: string;
  createdAtMs: number;
  createdAtIso?: string;
}

export interface PostEngagementStats {
  likesCount: number;
  userLiked: boolean;
  reactionCounts: Record<string, number>;
  totalReactions: number;
  userReaction: string | null;
  pollCounts: number[];
  totalVotes: number;
  userVoteIndex: number | null;
  comments: PostEngagementItem[];
}

export const ALLOWED_REACTION_EMOJIS = ['👍', '❤️', '🔥', '👏', '🙏'] as const;

const DELETED_IDS_CACHE_KEY = 'evedhika_deleted_post_ids_v1';
const DEVICE_ID_CACHE_KEY = 'evedhika_engagement_device_id_v1';
const USER_PROFILE_CACHE_KEY = 'evedhika_engagement_user_profile_v1';
const POSTS_UPDATED_EVENT = 'evedhika:posts-updated';
const ENGAGEMENTS_UPDATED_EVENT = 'evedhika:engagements-updated';

export function sanitizePostDocId(raw: string | number): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 128);
  return cleaned || `post-${Date.now()}`;
}

export function getBrowserDeviceId(): string {
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_CACHE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,48}$/.test(existing)) {
      return existing;
    }
    const rand = Math.random().toString(36).slice(2, 10);
    const created = `dev_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
    window.localStorage.setItem(DEVICE_ID_CACHE_KEY, created);
    return created;
  } catch {
    return `dev_${Date.now().toString(36)}`;
  }
}

export function getSavedEngagementProfile(): { userName: string; officeLocation: string } {
  try {
    const raw = window.localStorage.getItem(USER_PROFILE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        userName: String(parsed?.userName || '').trim(),
        officeLocation: String(parsed?.officeLocation || '').trim()
      };
    }
  } catch {}
  return { userName: '', officeLocation: '' };
}

export function saveEngagementProfile(userName: string, officeLocation: string) {
  try {
    window.localStorage.setItem(
      USER_PROFILE_CACHE_KEY,
      JSON.stringify({
        userName: String(userName || '').trim().slice(0, 100),
        officeLocation: String(officeLocation || '').trim().slice(0, 160)
      })
    );
  } catch {}
}

function buildEngagementDocId(prefix: string, postId: string, suffix: string): string {
  const safePost = sanitizePostDocId(postId).slice(0, 56);
  const safeSuffix = String(suffix || '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 48);
  return `${prefix}_${safePost}_${safeSuffix}`.slice(0, 124);
}

function normalizePollFields(
  pollQuestion?: string,
  pollOptions?: string[]
): { pollQuestion?: string; pollOptions?: string[] } {
  const cleanOptions = Array.isArray(pollOptions)
    ? pollOptions
        .map((opt) => String(opt || '').trim().slice(0, 160))
        .filter((opt) => opt.length > 0)
        .slice(0, 6)
    : [];
  const cleanQuestion = String(pollQuestion || '').trim().slice(0, 300);
  if (cleanOptions.length >= 2) {
    return {
      pollQuestion: cleanQuestion || 'మీ అభిప్రాయం / ఓటు నమోదు చేయండి (Cast Your Vote):',
      pollOptions: cleanOptions
    };
  }
  return {};
}

export function isSignedInAdmin(): boolean {
  const user = auth.currentUser;
  return Boolean(
    user &&
      user.email &&
      user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() &&
      user.emailVerified
  );
}

function getLocalDeletedIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(DELETED_IDS_CACHE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function addLocalDeletedId(id: string) {
  try {
    const set = getLocalDeletedIds();
    set.add(String(id));
    set.add(sanitizePostDocId(id));
    window.localStorage.setItem(DELETED_IDS_CACHE_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

function removeLocalDeletedId(id: string) {
  try {
    const set = getLocalDeletedIds();
    set.delete(String(id));
    set.delete(sanitizePostDocId(id));
    window.localStorage.setItem(DELETED_IDS_CACHE_KEY, JSON.stringify(Array.from(set)));
  } catch {}
}

export function notifyPostsChanged() {
  try {
    window.dispatchEvent(new CustomEvent(POSTS_UPDATED_EVENT));
  } catch {}
}

export function onPostsChangedEvent(handler: () => void): () => void {
  window.addEventListener(POSTS_UPDATED_EVENT, handler);
  return () => window.removeEventListener(POSTS_UPDATED_EVENT, handler);
}

export function notifyEngagementsChanged() {
  try {
    window.dispatchEvent(new CustomEvent(ENGAGEMENTS_UPDATED_EVENT));
  } catch {}
}

function onEngagementsChangedEvent(handler: () => void): () => void {
  window.addEventListener(ENGAGEMENTS_UPDATED_EVENT, handler);
  return () => window.removeEventListener(ENGAGEMENTS_UPDATED_EVENT, handler);
}

function parseRawPostItem(item: any, source: 'server' | 'static'): AdminPostItem {
  const poll = normalizePollFields(item.pollQuestion, item.pollOptions);
  return {
    id: String(item.id ?? item.slug ?? Date.now()),
    slug: item.slug ? String(item.slug) : String(item.id ?? ''),
    title: String(item.title || '').trim(),
    content: String(item.content || '').trim(),
    date: String(item.date || new Date().toISOString().slice(0, 10)),
    time: item.time ? String(item.time) : undefined,
    importance:
      item.importance === 'High' || item.importance === 'Low' ? item.importance : 'Normal',
    category: String(item.category || 'General Notice'),
    author: String(item.author || 'E-Vedhika Team'),
    sendTelegram: Boolean(item.sendTelegram),
    pollQuestion: poll.pollQuestion,
    pollOptions: poll.pollOptions,
    editedAt: item.editedAt ? String(item.editedAt) : undefined,
    source
  };
}

async function fetchServerOrStaticPosts(): Promise<AdminPostItem[]> {
  // 1. Try Express backend API first
  try {
    const res = await fetch(`/api/v1/posts/feed?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        const list = data.posts || data.feed || data.announcements || data.news || [];
        if (Array.isArray(list)) {
          return list.map((item: any) => parseRawPostItem(item, 'server'));
        }
      }
    }
  } catch {}

  // 2. Fallback for static deployments (GitHub Pages / CDN)
  const staticUrls = [
    `${import.meta.env.BASE_URL || '/'}admin/announcements.json?t=${Date.now()}`,
    `/admin/announcements.json?t=${Date.now()}`
  ];
  for (const url of staticUrls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const list = await res.json();
          if (Array.isArray(list)) {
            return list.map((item: any) => parseRawPostItem(item, 'static'));
          }
        }
      }
    } catch {}
  }

  return [];
}

function mergeServerAndFirestorePosts(
  basePosts: AdminPostItem[],
  fsDocs: Array<{ id: string; data: any }>
): AdminPostItem[] {
  const deletedIds = getLocalDeletedIds();
  const fsPublishedMap = new Map<string, AdminPostItem>();

  for (const d of fsDocs) {
    const data = d.data || {};
    const postId = String(data.postId || d.id);
    const slug = data.slug ? String(data.slug) : postId;
    if (data.status === 'DELETED') {
      deletedIds.add(postId);
      deletedIds.add(slug);
      continue;
    }
    if (data.status === 'PUBLISHED' && data.title && data.content) {
      const poll = normalizePollFields(data.pollQuestion, data.pollOptions);
      const item: AdminPostItem = {
        id: postId,
        slug,
        title: String(data.title),
        content: String(data.content),
        date: String(data.date || new Date().toISOString().slice(0, 10)),
        time: data.time ? String(data.time) : undefined,
        importance:
          data.importance === 'High' || data.importance === 'Low' ? data.importance : 'Normal',
        category: String(data.category || 'General Notice'),
        author: String(data.author || 'E-Vedhika Team'),
        sendTelegram: Boolean(data.sendTelegram),
        pollQuestion: poll.pollQuestion,
        pollOptions: poll.pollOptions,
        source: 'firestore'
      };
      fsPublishedMap.set(postId, item);
      if (slug) fsPublishedMap.set(slug, item);
    }
  }

  const seenKeys = new Set<string>();
  const merged: AdminPostItem[] = [];

  // 1. Add all published Firestore posts first (authoritative cloud source)
  for (const d of fsDocs) {
    const data = d.data || {};
    if (data.status !== 'PUBLISHED') continue;
    const postId = String(data.postId || d.id);
    if (deletedIds.has(postId)) continue;
    const item = fsPublishedMap.get(postId);
    if (!item) continue;
    if (!seenKeys.has(postId)) {
      seenKeys.add(postId);
      if (item.slug) seenKeys.add(item.slug);
      merged.push(item);
    }
  }

  // 2. Add non-deleted server/static posts not already overridden by Firestore
  for (const post of basePosts) {
    const idKey = String(post.id);
    const cleanIdKey = sanitizePostDocId(idKey);
    const slugKey = post.slug ? String(post.slug) : '';
    if (
      deletedIds.has(idKey) ||
      deletedIds.has(cleanIdKey) ||
      (slugKey && deletedIds.has(slugKey))
    ) {
      continue;
    }
    if (
      seenKeys.has(idKey) ||
      seenKeys.has(cleanIdKey) ||
      (slugKey && seenKeys.has(slugKey))
    ) {
      continue;
    }
    seenKeys.add(idKey);
    seenKeys.add(cleanIdKey);
    if (slugKey) seenKeys.add(slugKey);
    merged.push(post);
  }

  // Sort newest first by date, then numeric/id order
  merged.sort((a, b) => {
    const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
    if (dateCmp !== 0) return dateCmp;
    const numA = Number(String(a.id).replace(/\D/g, '')) || 0;
    const numB = Number(String(b.id).replace(/\D/g, '')) || 0;
    return numB - numA;
  });

  return merged;
}

const POSTS_FS_CACHE_KEY = 'evedhika_posts_fs_cache_v1';
const POSTS_FS_CACHE_TTL_MS = 10 * 60 * 1000; // 10-minute quota-saver cache
let memoryPostsFsDocs: Array<{ id: string; data: any }> | null = null;
let memoryPostsFsAt = 0;

function readCachedPostsFsDocs(): { savedAt: number; docs: Array<{ id: string; data: any }> } | null {
  if (memoryPostsFsDocs && Date.now() - memoryPostsFsAt < POSTS_FS_CACHE_TTL_MS) {
    return { savedAt: memoryPostsFsAt, docs: memoryPostsFsDocs };
  }
  try {
    const raw = localStorage.getItem(POSTS_FS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.docs)) {
      return { savedAt: Number(parsed.savedAt || 0), docs: parsed.docs };
    }
  } catch {}
  return null;
}

function writeCachedPostsFsDocs(docs: Array<{ id: string; data: any }>) {
  memoryPostsFsDocs = docs;
  memoryPostsFsAt = Date.now();
  try {
    localStorage.setItem(POSTS_FS_CACHE_KEY, JSON.stringify({ savedAt: memoryPostsFsAt, docs }));
  } catch {}
}

async function fetchFirestorePostsCached(forceRefresh = false): Promise<Array<{ id: string; data: any }>> {
  const cached = readCachedPostsFsDocs();
  if (!forceRefresh && cached && Date.now() - cached.savedAt < POSTS_FS_CACHE_TTL_MS) {
    return cached.docs;
  }
  try {
    const q = query(
      collection(db, 'admin_posts'),
      where('status', 'in', ['PUBLISHED', 'DELETED']),
      limit(40)
    );
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    lastPostsQuotaExceeded = false;
    lastPostsQuotaMessage = '';
    writeCachedPostsFsDocs(docs);
    return docs;
  } catch (err: any) {
    const errText = String(err?.message || err || '');
    if (/quota|resource-exhausted|429/i.test(errText)) {
      lastPostsQuotaExceeded = true;
      lastPostsQuotaMessage =
        'Firestore రోజువారీ ఉచిత రీడ్ కోటా (Free daily read units) పూర్తయింది — అందువల్ల క్లౌడ్ పోస్ట్‌లు & లైవ్ పోల్స్ తాత్కాలికంగా ఆగాయి. కోటా మళ్ళీ రీసెట్ అయిన తర్వాత ఆటోమేటిక్‌గా లోడ్ అవుతాయి.';
    }
    console.warn('[PostsFeed] Firestore read fallback to cache/server/static:', err);
    return cached?.docs || [];
  }
}

export async function fetchUnifiedPosts(): Promise<AdminPostItem[]> {
  const [basePosts, fsDocs] = await Promise.all([
    fetchServerOrStaticPosts(),
    fetchFirestorePostsCached(false)
  ]);

  return mergeServerAndFirestorePosts(basePosts, fsDocs);
}

export function subscribeUnifiedPosts(
  onUpdate: (posts: AdminPostItem[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let active = true;
  let cachedBasePosts: AdminPostItem[] = [];
  let cachedFsDocs: Array<{ id: string; data: any }> = readCachedPostsFsDocs()?.docs || [];

  const emitMerged = () => {
    if (!active) return;
    onUpdate(mergeServerAndFirestorePosts(cachedBasePosts, cachedFsDocs));
  };

  const refreshAll = async (forceFs = false) => {
    try {
      const [base, fs] = await Promise.all([
        fetchServerOrStaticPosts(),
        fetchFirestorePostsCached(forceFs)
      ]);
      if (!active) return;
      cachedBasePosts = base;
      cachedFsDocs = fs;
      emitMerged();
    } catch (err) {
      if (onError) onError(err);
    }
  };

  refreshAll(false);

  const unsubEvent = onPostsChangedEvent(() => {
    refreshAll(true);
  });

  return () => {
    active = false;
    unsubEvent();
  };
}

export async function publishUnifiedPost(input: PostInputPayload): Promise<{
  ok: boolean;
  post?: AdminPostItem;
  syncedCloud: boolean;
  syncedServer: boolean;
  error?: string;
}> {
  const postId = sanitizePostDocId(`post-${Date.now()}`);
  const cleanTitle = String(input.title || '').trim().slice(0, 300);
  const cleanContent = String(input.content || '').trim().slice(0, 12000);
  const cleanDate = String(input.date || new Date().toISOString().slice(0, 10)).slice(0, 32);
  const cleanTime = new Date().toLocaleTimeString().slice(0, 32);
  const cleanCategory = String(input.category || 'General Notice').trim().slice(0, 80);
  const cleanAuthor = String(input.author || 'E-Vedhika Team').trim().slice(0, 128);
  const cleanImportance: 'High' | 'Normal' | 'Low' =
    input.importance === 'High' || input.importance === 'Low' ? input.importance : 'Normal';
  const poll = normalizePollFields(input.pollQuestion, input.pollOptions);

  removeLocalDeletedId(postId);

  let syncedServer = false;
  let syncedCloud = false;
  let cloudError = '';

  // 1. Sync to Express Server (if running) + Telegram broadcast
  try {
    const res = await fetch('/api/v1/posts/feed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: postId,
        slug: postId,
        title: cleanTitle,
        content: cleanContent,
        importance: cleanImportance,
        category: cleanCategory,
        date: cleanDate,
        author: cleanAuthor,
        sendTelegram: Boolean(input.sendTelegram),
        ...(poll.pollOptions
          ? { pollQuestion: poll.pollQuestion, pollOptions: poll.pollOptions }
          : {})
      })
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        syncedServer = true;
      }
    }
  } catch {}

  // 2. Sync to Cloud Firestore (if signed in as verified Admin)
  if (isSignedInAdmin()) {
    const path = `admin_posts/${postId}`;
    try {
      const fsPayload: Record<string, any> = {
        postId,
        slug: postId,
        title: cleanTitle,
        content: cleanContent,
        date: cleanDate,
        time: cleanTime,
        importance: cleanImportance,
        category: cleanCategory,
        author: cleanAuthor,
        status: 'PUBLISHED',
        sendTelegram: Boolean(input.sendTelegram),
        updatedAt: serverTimestamp()
      };
      if (poll.pollOptions && poll.pollQuestion) {
        fsPayload.pollQuestion = poll.pollQuestion;
        fsPayload.pollOptions = poll.pollOptions;
      }
      await setDoc(doc(db, 'admin_posts', postId), fsPayload);
      syncedCloud = true;
    } catch (err: any) {
      cloudError = err?.message || 'Firestore write failed';
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch {}
    }
  }

  notifyPostsChanged();

  if (!syncedServer && !syncedCloud) {
    return {
      ok: false,
      syncedCloud,
      syncedServer,
      error: cloudError || 'Please sign in as Admin in the Admin Portal to publish live posts.'
    };
  }

  return {
    ok: true,
    syncedCloud,
    syncedServer,
    post: {
      id: postId,
      slug: postId,
      title: cleanTitle,
      content: cleanContent,
      date: cleanDate,
      time: cleanTime,
      importance: cleanImportance,
      category: cleanCategory,
      author: cleanAuthor,
      sendTelegram: Boolean(input.sendTelegram),
      pollQuestion: poll.pollQuestion,
      pollOptions: poll.pollOptions,
      source: syncedCloud ? 'firestore' : 'server'
    }
  };
}

export async function updateUnifiedPost(
  existingPost: AdminPostItem,
  updates: PostInputPayload
): Promise<{
  ok: boolean;
  post?: AdminPostItem;
  syncedCloud: boolean;
  syncedServer: boolean;
  error?: string;
}> {
  const rawId = String(existingPost.id);
  const docId = sanitizePostDocId(rawId);
  const cleanSlug = String(existingPost.slug || docId).slice(0, 140);
  const cleanTitle = String(updates.title || '').trim().slice(0, 300);
  const cleanContent = String(updates.content || '').trim().slice(0, 12000);
  const cleanDate = String(
    updates.date || existingPost.date || new Date().toISOString().slice(0, 10)
  ).slice(0, 32);
  const cleanTime = new Date().toLocaleTimeString().slice(0, 32);
  const cleanCategory = String(
    updates.category || existingPost.category || 'General Notice'
  )
    .trim()
    .slice(0, 80);
  const cleanAuthor = String(
    updates.author || existingPost.author || 'E-Vedhika Team'
  )
    .trim()
    .slice(0, 128);
  const cleanImportance: 'High' | 'Normal' | 'Low' =
    updates.importance === 'High' || updates.importance === 'Low' ? updates.importance : 'Normal';
  const poll = normalizePollFields(updates.pollQuestion, updates.pollOptions);

  removeLocalDeletedId(rawId);
  removeLocalDeletedId(docId);

  let syncedServer = false;
  let syncedCloud = false;
  let cloudError = '';

  // 1. Update on Express Server (PUT)
  try {
    const res = await fetch(`/api/v1/posts/feed/${encodeURIComponent(rawId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: cleanTitle,
        content: cleanContent,
        importance: cleanImportance,
        category: cleanCategory,
        date: cleanDate,
        author: cleanAuthor,
        sendTelegram: Boolean(updates.sendTelegram),
        pollQuestion: poll.pollQuestion || '',
        pollOptions: poll.pollOptions || []
      })
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        syncedServer = true;
      }
    }
  } catch {}

  // 2. Update/Upsert in Cloud Firestore (overrides legacy static posts globally too)
  if (isSignedInAdmin()) {
    const path = `admin_posts/${docId}`;
    try {
      const fsPayload: Record<string, any> = {
        postId: docId,
        slug: cleanSlug,
        title: cleanTitle,
        content: cleanContent,
        date: cleanDate,
        time: cleanTime,
        importance: cleanImportance,
        category: cleanCategory,
        author: cleanAuthor,
        status: 'PUBLISHED',
        sendTelegram: Boolean(updates.sendTelegram),
        pollQuestion: poll.pollQuestion || '',
        pollOptions: poll.pollOptions || [],
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, 'admin_posts', docId), fsPayload);
      syncedCloud = true;
    } catch (err: any) {
      cloudError = err?.message || 'Firestore update failed';
      try {
        handleFirestoreError(err, OperationType.UPDATE, path);
      } catch {}
    }
  }

  notifyPostsChanged();

  if (!syncedServer && !syncedCloud) {
    return {
      ok: false,
      syncedCloud,
      syncedServer,
      error: cloudError || 'Please sign in as Admin to edit posts.'
    };
  }

  return {
    ok: true,
    syncedCloud,
    syncedServer,
    post: {
      ...existingPost,
      id: rawId,
      slug: cleanSlug,
      title: cleanTitle,
      content: cleanContent,
      date: cleanDate,
      time: cleanTime,
      importance: cleanImportance,
      category: cleanCategory,
      author: cleanAuthor,
      sendTelegram: Boolean(updates.sendTelegram),
      pollQuestion: poll.pollQuestion,
      pollOptions: poll.pollOptions
    }
  };
}

export async function deleteUnifiedPost(post: AdminPostItem): Promise<{
  ok: boolean;
  syncedCloud: boolean;
  syncedServer: boolean;
  error?: string;
}> {
  const rawId = String(post.id);
  const docId = sanitizePostDocId(rawId);

  let syncedServer = false;
  let syncedCloud = false;
  let cloudError = '';

  // 1. Delete from Express Server & JSON files
  try {
    const res = await fetch(`/api/v1/posts/feed/${encodeURIComponent(rawId)}`, {
      method: 'DELETE'
    });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        syncedServer = true;
      }
    }
  } catch {}

  // 2. Delete from Cloud Firestore (hard-delete for post-* docs, or tombstone DELETED for legacy static docs)
  if (isSignedInAdmin()) {
    const path = `admin_posts/${docId}`;
    const isDynamicPost = docId.startsWith('post-');
    try {
      if (isDynamicPost) {
        await deleteDoc(doc(db, 'admin_posts', docId));
      } else {
        await setDoc(doc(db, 'admin_posts', docId), {
          postId: docId,
          slug: String(post.slug || docId).slice(0, 140),
          title: String(post.title || 'Deleted Post').slice(0, 300),
          content: '[DELETED_BY_ADMIN]',
          date: String(post.date || new Date().toISOString().slice(0, 10)).slice(0, 32),
          importance: 'Low',
          category: 'Archived',
          author: 'E-Vedhika Team',
          status: 'DELETED',
          sendTelegram: false,
          updatedAt: serverTimestamp()
        });
      }
      syncedCloud = true;
    } catch (err: any) {
      cloudError = err?.message || 'Firestore delete failed';
      try {
        handleFirestoreError(err, OperationType.DELETE, path);
      } catch {}
    }
  }

  if (syncedServer || syncedCloud) {
    addLocalDeletedId(rawId);
    if (post.slug) addLocalDeletedId(post.slug);
    notifyPostsChanged();
    return { ok: true, syncedCloud, syncedServer };
  }

  return {
    ok: false,
    syncedCloud,
    syncedServer,
    error: cloudError || 'Could not delete post. Please sign in as Admin.'
  };
}

// =========================================================================
// LIVE POST ENGAGEMENTS (LIKES, EMOJI REACTIONS, POLL VOTES & COMMENTS)
// =========================================================================

function extractCreatedAtMs(val: any): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (typeof val?.toMillis === 'function') return val.toMillis();
  if (typeof val?.seconds === 'number') return val.seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

function normalizeEngagementRecord(id: string, data: any): PostEngagementItem | null {
  if (!data || !data.postId || !data.type) return null;
  const type = String(data.type) as EngagementType;
  if (!['LIKE', 'REACTION', 'POLL_VOTE', 'COMMENT'].includes(type)) return null;
  const createdAtMs = extractCreatedAtMs(data.createdAt || data.createdAtMs);
  return {
    id,
    engagementId: String(data.engagementId || id),
    postId: String(data.postId),
    postTitle: data.postTitle ? String(data.postTitle) : undefined,
    type,
    deviceId: String(data.deviceId || 'unknown'),
    userName: data.userName ? String(data.userName) : undefined,
    officeLocation: data.officeLocation ? String(data.officeLocation) : undefined,
    emoji: data.emoji ? String(data.emoji) : undefined,
    pollOptionIndex:
      typeof data.pollOptionIndex === 'number' ? data.pollOptionIndex : undefined,
    pollOptionText: data.pollOptionText ? String(data.pollOptionText) : undefined,
    commentText: data.commentText ? String(data.commentText) : undefined,
    createdAtMs,
    createdAtIso: new Date(createdAtMs).toISOString()
  };
}

async function fetchServerEngagements(): Promise<PostEngagementItem[]> {
  try {
    const res = await fetch(`/api/v1/posts/engagements?t=${Date.now()}`, { cache: 'no-store' });
    if (res.ok) {
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const data = await res.json();
        const list = data.engagements || [];
        if (Array.isArray(list)) {
          return list
            .map((item: any) =>
              normalizeEngagementRecord(String(item.engagementId || item.id || ''), item)
            )
            .filter(Boolean) as PostEngagementItem[];
        }
      }
    }
  } catch {}
  return [];
}

function mergeEngagements(
  serverItems: PostEngagementItem[],
  fsItems: PostEngagementItem[]
): PostEngagementItem[] {
  const byId = new Map<string, PostEngagementItem>();
  for (const item of serverItems) {
    byId.set(item.engagementId, item);
  }
  for (const item of fsItems) {
    byId.set(item.engagementId, item);
  }
  return Array.from(byId.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

const ENGAGEMENTS_FS_CACHE_KEY = 'evedhika_engagements_fs_cache_v1';
const ENGAGEMENTS_FS_CACHE_TTL_MS = 10 * 60 * 1000; // 10-minute quota-saver cache
let memoryEngagementsFs: PostEngagementItem[] | null = null;
let memoryEngagementsFsAt = 0;

function readCachedEngagementsFs(): { savedAt: number; items: PostEngagementItem[] } | null {
  if (memoryEngagementsFs && Date.now() - memoryEngagementsFsAt < ENGAGEMENTS_FS_CACHE_TTL_MS) {
    return { savedAt: memoryEngagementsFsAt, items: memoryEngagementsFs };
  }
  try {
    const raw = localStorage.getItem(ENGAGEMENTS_FS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.items)) {
      return { savedAt: Number(parsed.savedAt || 0), items: parsed.items };
    }
  } catch {}
  return null;
}

function writeCachedEngagementsFs(items: PostEngagementItem[]) {
  memoryEngagementsFs = items;
  memoryEngagementsFsAt = Date.now();
  try {
    localStorage.setItem(ENGAGEMENTS_FS_CACHE_KEY, JSON.stringify({ savedAt: memoryEngagementsFsAt, items }));
  } catch {}
}

async function fetchFirestoreEngagementsCached(forceRefresh = false): Promise<PostEngagementItem[]> {
  const cached = readCachedEngagementsFs();
  if (!forceRefresh && cached && Date.now() - cached.savedAt < ENGAGEMENTS_FS_CACHE_TTL_MS) {
    return cached.items;
  }
  try {
    const q = query(
      collection(db, 'post_engagements'),
      where('type', 'in', ['LIKE', 'REACTION', 'POLL_VOTE', 'COMMENT']),
      limit(150)
    );
    const snap = await getDocs(q);
    const items = snap.docs
      .map((d) => normalizeEngagementRecord(d.id, d.data()))
      .filter(Boolean) as PostEngagementItem[];
    writeCachedEngagementsFs(items);
    return items;
  } catch (err: any) {
    const errText = String(err?.message || err || '');
    if (/quota|resource-exhausted|429/i.test(errText)) {
      lastPostsQuotaExceeded = true;
      lastPostsQuotaMessage =
        'Firestore రోజువారీ ఉచిత రీడ్ కోటా (Free daily read units) పూర్తయింది — లైక్స్, పోల్స్ & కామెంట్స్ లోడ్ కావడం తాత్కాలికంగా ఆగింది.';
    }
    console.warn('[PostEngagements] Firestore read fallback to cache/server:', err);
    return cached?.items || [];
  }
}

export function subscribePostEngagements(
  onUpdate: (engagements: PostEngagementItem[]) => void,
  onError?: (err: unknown) => void
): () => void {
  let active = true;
  let serverCache: PostEngagementItem[] = [];
  let fsCache: PostEngagementItem[] = readCachedEngagementsFs()?.items || [];

  const emit = () => {
    if (!active) return;
    onUpdate(mergeEngagements(serverCache, fsCache));
  };

  const refreshAll = async (forceFs = false) => {
    try {
      const [srv, fs] = await Promise.all([
        fetchServerEngagements(),
        fetchFirestoreEngagementsCached(forceFs)
      ]);
      if (!active) return;
      serverCache = srv;
      fsCache = fs;
      emit();
    } catch (err) {
      if (onError) onError(err);
    }
  };

  refreshAll(false);

  const unsubEvent = onEngagementsChangedEvent(() => {
    refreshAll(true);
  });

  return () => {
    active = false;
    unsubEvent();
  };
}

async function persistEngagement(
  engagementId: string,
  payload: Record<string, any>
): Promise<{ ok: boolean; error?: string }> {
  let syncedCloud = false;
  let syncedServer = false;
  let lastError = '';

  // 1. Write to Cloud Firestore (live real-time propagation in ~1s to Admin & all users)
  try {
    await setDoc(doc(db, 'post_engagements', engagementId), {
      ...payload,
      createdAt: serverTimestamp()
    });
    syncedCloud = true;
  } catch (err: any) {
    lastError = err?.message || 'Cloud sync failed';
    console.warn('[PostEngagements] Firestore write warning:', err);
  }

  // 2. Mirror to Express backend (if running)
  try {
    const res = await fetch('/api/v1/posts/engagements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...payload,
        createdAtMs: Date.now()
      })
    });
    if (res.ok) {
      syncedServer = true;
    }
  } catch {}

  notifyEngagementsChanged();

  if (!syncedCloud && !syncedServer) {
    return { ok: false, error: lastError || 'Failed to save reaction' };
  }
  return { ok: true };
}

export async function togglePostLike(
  post: { id: string | number; title?: string },
  liked: boolean,
  profile?: { userName?: string; officeLocation?: string }
): Promise<{ ok: boolean; error?: string }> {
  const cleanPostId = sanitizePostDocId(post.id);
  const deviceId = getBrowserDeviceId();
  const engagementId = buildEngagementDocId('like', cleanPostId, deviceId);
  const saved = getSavedEngagementProfile();
  const userName = String(profile?.userName || saved.userName || 'Operator').trim().slice(0, 100);
  const officeLocation = String(profile?.officeLocation || saved.officeLocation || '')
    .trim()
    .slice(0, 160);

  const payload: Record<string, any> = {
    engagementId,
    postId: cleanPostId,
    postTitle: String(post.title || '').trim().slice(0, 300),
    type: 'LIKE',
    deviceId,
    userName,
    emoji: liked ? 'LIKED' : 'UNLIKED'
  };
  if (officeLocation) payload.officeLocation = officeLocation;

  return persistEngagement(engagementId, payload);
}

export async function setPostReaction(
  post: { id: string | number; title?: string },
  emoji: string,
  profile?: { userName?: string; officeLocation?: string }
): Promise<{ ok: boolean; error?: string }> {
  const cleanPostId = sanitizePostDocId(post.id);
  const deviceId = getBrowserDeviceId();
  const engagementId = buildEngagementDocId('react', cleanPostId, deviceId);
  const saved = getSavedEngagementProfile();
  const userName = String(profile?.userName || saved.userName || 'Operator').trim().slice(0, 100);
  const officeLocation = String(profile?.officeLocation || saved.officeLocation || '')
    .trim()
    .slice(0, 160);

  const payload: Record<string, any> = {
    engagementId,
    postId: cleanPostId,
    postTitle: String(post.title || '').trim().slice(0, 300),
    type: 'REACTION',
    deviceId,
    userName,
    emoji: String(emoji || '👍').slice(0, 16)
  };
  if (officeLocation) payload.officeLocation = officeLocation;

  return persistEngagement(engagementId, payload);
}

export async function castPollVote(
  post: { id: string | number; title?: string },
  optionIndex: number,
  optionText: string,
  profile?: { userName?: string; officeLocation?: string }
): Promise<{ ok: boolean; error?: string }> {
  const cleanPostId = sanitizePostDocId(post.id);
  const deviceId = getBrowserDeviceId();
  const engagementId = buildEngagementDocId('vote', cleanPostId, deviceId);
  const saved = getSavedEngagementProfile();
  const userName = String(profile?.userName || saved.userName || 'Operator').trim().slice(0, 100);
  const officeLocation = String(profile?.officeLocation || saved.officeLocation || '')
    .trim()
    .slice(0, 160);

  const safeIdx = Math.max(0, Math.min(5, Math.floor(optionIndex)));
  const payload: Record<string, any> = {
    engagementId,
    postId: cleanPostId,
    postTitle: String(post.title || '').trim().slice(0, 300),
    type: 'POLL_VOTE',
    deviceId,
    userName,
    pollOptionIndex: safeIdx,
    pollOptionText: String(optionText || `Option ${safeIdx + 1}`).trim().slice(0, 160)
  };
  if (officeLocation) payload.officeLocation = officeLocation;

  return persistEngagement(engagementId, payload);
}

export async function addPostComment(
  post: { id: string | number; title?: string },
  commentText: string,
  userName?: string,
  officeLocation?: string
): Promise<{ ok: boolean; error?: string }> {
  const cleanComment = String(commentText || '').trim().slice(0, 1000);
  if (!cleanComment) {
    return { ok: false, error: 'దయచేసి మీ కామెంట్ నమోదు చేయండి.' };
  }
  const cleanPostId = sanitizePostDocId(post.id);
  const deviceId = getBrowserDeviceId();
  const rand = Math.random().toString(36).slice(2, 6);
  const engagementId = buildEngagementDocId('cmt', cleanPostId, `${Date.now().toString(36)}_${rand}`);
  const cleanName = String(userName || 'Operator').trim().slice(0, 100) || 'Operator';
  const cleanOffice = String(officeLocation || '').trim().slice(0, 160);
  saveEngagementProfile(cleanName, cleanOffice);

  const payload: Record<string, any> = {
    engagementId,
    postId: cleanPostId,
    postTitle: String(post.title || '').trim().slice(0, 300),
    type: 'COMMENT',
    deviceId,
    userName: cleanName,
    commentText: cleanComment
  };
  if (cleanOffice) payload.officeLocation = cleanOffice;

  return persistEngagement(engagementId, payload);
}

export async function deletePostEngagement(engagementId: string): Promise<{ ok: boolean }> {
  let deletedCloud = false;
  let deletedServer = false;

  if (isSignedInAdmin()) {
    try {
      await deleteDoc(doc(db, 'post_engagements', engagementId));
      deletedCloud = true;
    } catch (err) {
      console.warn('[PostEngagements] Admin delete cloud error:', err);
    }
  }

  try {
    const res = await fetch(`/api/v1/posts/engagements/${encodeURIComponent(engagementId)}`, {
      method: 'DELETE'
    });
    if (res.ok) deletedServer = true;
  } catch {}

  notifyEngagementsChanged();
  return { ok: deletedCloud || deletedServer };
}

export function computePostStats(
  post: { id: string | number; slug?: string; pollOptions?: string[] },
  allEngagements: PostEngagementItem[],
  currentDeviceId: string
): PostEngagementStats {
  const idRaw = String(post.id);
  const idSanitized = sanitizePostDocId(idRaw);
  const slugSanitized = post.slug ? sanitizePostDocId(post.slug) : '';

  const matching = allEngagements.filter(
    (e) =>
      e.postId === idSanitized ||
      e.postId === idRaw ||
      (slugSanitized && e.postId === slugSanitized)
  );

  let likesCount = 0;
  let userLiked = false;
  const reactionCounts: Record<string, number> = {};
  let totalReactions = 0;
  let userReaction: string | null = null;
  const optionCount = Array.isArray(post.pollOptions) ? post.pollOptions.length : 0;
  const pollCounts = new Array<number>(optionCount).fill(0);
  let totalVotes = 0;
  let userVoteIndex: number | null = null;
  const comments: PostEngagementItem[] = [];

  for (const item of matching) {
    if (item.type === 'LIKE') {
      if (item.emoji !== 'UNLIKED') {
        likesCount += 1;
        if (item.deviceId === currentDeviceId) userLiked = true;
      }
    } else if (item.type === 'REACTION' && item.emoji) {
      reactionCounts[item.emoji] = (reactionCounts[item.emoji] || 0) + 1;
      totalReactions += 1;
      if (item.deviceId === currentDeviceId) userReaction = item.emoji;
    } else if (item.type === 'POLL_VOTE' && typeof item.pollOptionIndex === 'number') {
      if (item.pollOptionIndex >= 0 && item.pollOptionIndex < optionCount) {
        pollCounts[item.pollOptionIndex] += 1;
        totalVotes += 1;
        if (item.deviceId === currentDeviceId) userVoteIndex = item.pollOptionIndex;
      }
    } else if (item.type === 'COMMENT' && item.commentText) {
      comments.push(item);
    }
  }

  comments.sort((a, b) => b.createdAtMs - a.createdAtMs);

  return {
    likesCount,
    userLiked,
    reactionCounts,
    totalReactions,
    userReaction,
    pollCounts,
    totalVotes,
    userVoteIndex,
    comments
  };
}
