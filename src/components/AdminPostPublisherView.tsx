import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Send,
  Globe,
  Monitor,
  CheckCircle2,
  Trash2,
  Check,
  Sparkles,
  Megaphone,
  RefreshCw,
  Radio,
  Layers,
  Share2,
  Eye,
  Database,
  Pencil,
  X,
  Save,
  AlertTriangle,
  PlusCircle,
  BarChart2,
  Heart,
  MessageSquare,
  Smile,
  Activity,
  Plus,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { useToast } from './Toast';
import { BroadcastReaderModal } from './BroadcastReaderModal';
import {
  AdminPostItem,
  PostEngagementItem,
  subscribeUnifiedPosts,
  fetchUnifiedPosts,
  publishUnifiedPost,
  updateUnifiedPost,
  deleteUnifiedPost,
  subscribePostEngagements,
  deletePostEngagement,
  computePostStats,
  getBrowserDeviceId,
  ALLOWED_REACTION_EMOJIS,
  getPostsQuotaNotice
} from '../utils/postsFeedService';

export type PostItem = AdminPostItem;

interface AdminPostPublisherViewProps {
  onOpenPost?: (slug: string) => void;
  embeddedInAdmin?: boolean;
}

function formatRelativeTime(ms: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(ms).toLocaleDateString();
}

export const AdminPostPublisherView: React.FC<AdminPostPublisherViewProps> = ({
  onOpenPost,
  embeddedInAdmin = false
}) => {
  const { showSuccess, showError, showInfo } = useToast();
  const [posts, setPosts] = useState<AdminPostItem[]>([]);
  const [engagements, setEngagements] = useState<PostEngagementItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copiedId, setCopiedId] = useState<string | number | null>(null);

  // Edit & Delete State
  const [editingPost, setEditingPost] = useState<AdminPostItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);

  // Live Activity Stream Filter
  const [activityFilter, setActivityFilter] = useState<
    'ALL' | 'POLL_VOTE' | 'COMMENT' | 'LIKE' | 'REACTION'
  >('ALL');
  const [deletingEngagementId, setDeletingEngagementId] = useState<string | null>(null);

  // Form State
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [importance, setImportance] = useState<'High' | 'Normal' | 'Low'>('High');
  const [category, setCategory] = useState('Software Update');
  const [sendTelegram, setSendTelegram] = useState(true);

  // Live Poll Builder State
  const [includePoll, setIncludePoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['అవును (Yes)', 'కాదు (No)']);

  const formCardRef = useRef<HTMLDivElement | null>(null);
  const currentDeviceId = useMemo(() => getBrowserDeviceId(), []);

  const directLinkUrl = `${window.location.origin}/?tab=admin/post`;
  const directFeedUrl = `${window.location.origin}/api/v1/posts/feed`;

  const [selectedReaderPost, setSelectedReaderPost] = useState<AdminPostItem | null>(null);

  const [quotaNotice, setQuotaNotice] = useState<{ quotaExceeded: boolean; message: string; consoleUrl: string }>(
    () => getPostsQuotaNotice()
  );

  const handleManualRefresh = async () => {
    setIsLoading(true);
    try {
      const fresh = await fetchUnifiedPosts();
      setPosts(fresh);
      setQuotaNotice(getPostsQuotaNotice());
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const unsubPosts = subscribeUnifiedPosts(
      (list) => {
        setPosts(list);
        setQuotaNotice(getPostsQuotaNotice());
        setIsLoading(false);
      },
      () => {
        setQuotaNotice(getPostsQuotaNotice());
        setIsLoading(false);
      }
    );

    const unsubEngagements = subscribePostEngagements((list) => {
      setEngagements(list);
      setQuotaNotice(getPostsQuotaNotice());
    });

    return () => {
      unsubPosts();
      unsubEngagements();
    };
  }, []);

  // Global Engagement Totals for KPI Strip
  const globalStats = useMemo(() => {
    let totalLikes = 0;
    let totalReactions = 0;
    let totalPollVotes = 0;
    let totalComments = 0;
    const activePollPosts = posts.filter(
      (p) => Array.isArray(p.pollOptions) && p.pollOptions.length >= 2
    ).length;

    for (const e of engagements) {
      if (e.type === 'LIKE' && e.emoji !== 'UNLIKED') totalLikes += 1;
      else if (e.type === 'REACTION') totalReactions += 1;
      else if (e.type === 'POLL_VOTE') totalPollVotes += 1;
      else if (e.type === 'COMMENT') totalComments += 1;
    }

    return {
      totalPosts: posts.length,
      activePollPosts,
      totalLikes,
      totalReactions,
      totalPollVotes,
      totalComments
    };
  }, [posts, engagements]);

  const filteredLiveActivity = useMemo(() => {
    return engagements
      .filter((e) => {
        if (e.type === 'LIKE' && e.emoji === 'UNLIKED') return false;
        if (activityFilter === 'ALL') return true;
        return e.type === activityFilter;
      })
      .slice(0, 60);
  }, [engagements, activityFilter]);

  const resetForm = () => {
    setEditingPost(null);
    setTitle('');
    setContent('');
    setImportance('High');
    setCategory('Software Update');
    setSendTelegram(true);
    setIncludePoll(false);
    setPollQuestion('');
    setPollOptions(['అవును (Yes)', 'కాదు (No)']);
  };

  const fillLatestR92Template = () => {
    setEditingPost(null);
    setTitle(
      '🚀 కొత్త అప్‌డేట్ v1.1.1 (Build 2026.12.R94): Watchdata PROXKey 0xC0000225 పర్మనెంట్ ఫిక్స్, ఇన్‌-యాప్ UBD బ్రౌజర్ & మినీ HUD!'
    );
    setCategory('Software Update');
    setImportance('High');
    setSendTelegram(true);
    setContent(
      [
        'అందరికీ నమస్కారం! E-Vedhika UBD Deployment Tool (v1.1.1 - Resource Build 2026.12.R94) కొత్త అప్‌డేట్ విడుదల చేయబడింది. Watchdata PROXKey సహా అన్ని USB టోకెన్లలో సైనింగ్ ఎర్రర్స్ రాకుండా ఈ క్రింది ప్రధాన మార్పులు చేయబడ్డాయి:',
        '',
        '1. 🔧 USB DSC సైనింగ్ -1073741275 (0xC0000225) ఎర్రర్ పర్మనెంట్ ఫిక్స్ (v2.0.7.0):',
        'కొత్త Hardware CryptoAPI CSP & CNG KSP డైరెక్ట్ డిస్కవరీ, RSA మాడ్యులస్ మ్యాచింగ్, క్లోన్డ్-సర్టిఫికెట్ రీబైండింగ్ మరియు డైరెక్ట్ హార్డ్‌వేర్ PKCS#7/CMS సైనింగ్ ఫోల్‌బ్యాక్ జతచేయబడ్డాయి — కాబట్టి Windows Certificate Store లో ప్రొవైడర్ లోపం ఉన్నా నేరుగా USB టోకెన్ తో సైన్ అవుతుంది.',
        '',
        '2. 🌐 ఇన్‌-యాప్ UBD లైవ్ బ్రౌజర్ (No Edge Switch):',
        'వేరే Microsoft Edge బ్రౌజర్‌కు వెళ్లకుండానే నేరుగా E-Vedhika యాప్ లోపల ఉన్న "UBD Live Browser" ట్యాబ్‌లోనే Telangana & AP UBD పోర్టల్స్ (IE5 Quirks Mode & ActiveX సపోర్ట్‌తో) ఓపెన్ అవుతాయి.',
        '',
        '3. 🚦 మినీ ట్రాఫిక్ లైట్ HUD (Always-on-Top Mini Bar):',
        'స్క్రీన్ పైభాగంలో చిన్న ఫ్లోటింగ్ బార్ (SYS | DSC | UBD) ఉంటుంది. దీని నుండే ఒక్క క్లిక్‌తో 1-Click Fix లేదా UBD పోర్టల్‌ను వెంటనే ఓపెన్ చేయవచ్చు.',
        '',
        '4. 🔐 ఆటోమేటిక్ Windows PIN ప్రాంప్ట్ ఫ్రంట్-బ్రింగర్ & ProxKey గార్డ్:',
        'UBD లో టోకెన్ రీడ్/సైన్ చేసేటప్పుడు Windows Security PIN బాక్స్ ఆటోమేటిక్‌గా స్క్రీన్ ముందుకు వస్తుంది మరియు పాత (AES)/WOW6432Node CSP ఎంట్రీలు శుభ్రం చేయబడతాయి.',
        '',
        '5. ⚡ జీరో-క్లిక్ ఆటో స్టార్టప్ & OTA అప్‌డేట్:',
        'కంప్యూటర్ ఆన్ అవ్వగానే E-Vedhika ఆటోమేటిక్‌గా రన్ అవుతుంది. మీ పాత టూల్ లోనే ఆటోమేటిక్‌గా 2026.12.R94 అప్‌డేట్ అవుతుంది.'
      ].join('\n')
    );
    setIncludePoll(true);
    setPollQuestion('కొత్త 2026.12.R94 (Watchdata 0xC0000225 Fix & In-App UBD Browser) అప్‌డేట్ మీకు ఎలా ఉపయోగపడుతోంది?');
    setPollOptions([
      'సూపర్! చాలా ఈజీగా & ఫాస్ట్‌గా సైన్ అవుతోంది',
      'బాగుంది - DSC టోకెన్ సరిగా పని చేస్తోంది',
      'ఇంకా సహాయం కావాలి (Support Chat)'
    ]);
    showInfo('v1.1.1 (Build 2026.12.R94) అప్‌డేట్ వివరాలు ఫారమ్‌లో నింపబడ్డాయి — ఇప్పుడు Publish బటన్ నొక్కండి!', 'Template Loaded');
  };

  const startEditPost = (post: AdminPostItem) => {
    setEditingPost(post);
    setTitle(post.title);
    setContent(post.content);
    setImportance(post.importance || 'Normal');
    setCategory(post.category || 'General Notice');
    setSendTelegram(Boolean(post.sendTelegram));
    if (Array.isArray(post.pollOptions) && post.pollOptions.length >= 2) {
      setIncludePoll(true);
      setPollQuestion(post.pollQuestion || '');
      setPollOptions([...post.pollOptions]);
    } else {
      setIncludePoll(false);
      setPollQuestion('');
      setPollOptions(['అవును (Yes)', 'కాదు (No)']);
    }
    setConfirmDeleteId(null);
    setTimeout(() => {
      formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const handleAddPollOption = () => {
    if (pollOptions.length >= 6) return;
    setPollOptions((prev) => [...prev, '']);
  };

  const handleUpdatePollOption = (idx: number, val: string) => {
    setPollOptions((prev) => prev.map((o, i) => (i === idx ? val : o)));
  };

  const handleRemovePollOption = (idx: number) => {
    if (pollOptions.length <= 2) return;
    setPollOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      showError(
        'దయచేసి శీర్షిక (Title) మరియు వివరాలు (Content) రెండింటినీ పూర్తి చేయండి.',
        'Validation Error'
      );
      return;
    }

    const cleanedPollOptions = includePoll
      ? pollOptions.map((o) => o.trim()).filter((o) => o.length > 0).slice(0, 6)
      : [];

    if (includePoll && cleanedPollOptions.length < 2) {
      showError(
        'లైవ్ పోల్ (Live Poll) కోసం కనీసం 2 ఆప్షన్లు (Options) తప్పనిసరిగా నమోదు చేయండి.',
        'Poll Validation Error'
      );
      return;
    }

    setIsSubmitting(true);

    try {
      const payload = {
        title,
        content,
        importance,
        category,
        date: editingPost?.date || new Date().toISOString().slice(0, 10),
        author: editingPost?.author || 'E-Vedhika Team',
        sendTelegram,
        pollQuestion: includePoll ? pollQuestion.trim() || title.trim() : '',
        pollOptions: includePoll ? cleanedPollOptions : []
      };

      if (editingPost) {
        showInfo('పోస్ట్ & పోల్ మార్పులు సేవ్ చేయబడుతున్నాయి...', 'Updating Post');
        const result = await updateUnifiedPost(editingPost, payload);

        if (result.ok && result.post) {
          setPosts((prev) =>
            prev.map((p) => (String(p.id) === String(editingPost.id) ? result.post! : p))
          );
          showSuccess(
            'పోస్ట్ / పోల్ విజయవంతంగా అప్‌డేట్ (Edit) చేయబడింది! అందరికీ వెంటనే లైవ్ అయింది.',
            'Post Updated Live'
          );
          resetForm();
        } else {
          showError(result.error || 'పోస్ట్ అప్‌డేట్ చేయడంలో లోపం జరిగింది.', 'Update Error');
        }
      } else {
        showInfo('వెబ్‌సైట్ మరియు C# అప్లికేషన్‌కి పోస్ట్ ప్రచురించబడుతోంది...', 'Publishing Post');
        const result = await publishUnifiedPost(payload);

        if (result.ok && result.post) {
          setPosts((prev) => [
            result.post!,
            ...prev.filter((p) => String(p.id) !== String(result.post!.id))
          ]);
          showSuccess(
            includePoll
              ? 'కొత్త పోస్ట్ & లైవ్ పోల్ (Live Poll) ప్రచురించబడింది! యూజర్ల ఓట్లు & కామెంట్స్ ఇక్కడ లైవ్‌లో వస్తాయి.'
              : 'కొత్త పోస్ట్ విజయవంతంగా ప్రచురించబడింది! వెబ్‌సైట్ & C# యాప్‌లో ప్రత్యక్షంగా కనిపిస్తుంది.',
            includePoll ? 'Live Poll Published' : 'Post Published Live'
          );
          resetForm();
        } else {
          showError(result.error || 'పోస్ట్ ప్రచురించడంలో లోపం జరిగింది.', 'Publish Error');
        }
      }
    } catch (err: any) {
      showError(`Error saving post: ${err?.message || err}`, 'Save Failed');
    } finally {
      setIsSubmitting(false);
    }
  };

  const executeDeletePost = async (post: AdminPostItem) => {
    const idStr = String(post.id);
    setDeletingId(idStr);
    try {
      const result = await deleteUnifiedPost(post);
      if (result.ok) {
        setPosts((prev) => prev.filter((p) => String(p.id) !== idStr));
        if (editingPost && String(editingPost.id) === idStr) {
          resetForm();
        }
        setConfirmDeleteId(null);
        showSuccess('పోస్ట్ శాశ్వతంగా తొలగించబడింది (Deleted Permanently).', 'Post Deleted');
      } else {
        showError(result.error || 'పోస్ట్ తొలగించడంలో లోపం జరిగింది.', 'Delete Error');
      }
    } catch (err: any) {
      showError(`పోస్ట్ తొలగించడంలో లోపం: ${err?.message || err}`, 'Delete Error');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteEngagement = async (engagementId: string) => {
    setDeletingEngagementId(engagementId);
    try {
      const res = await deletePostEngagement(engagementId);
      if (res.ok) {
        setEngagements((prev) => prev.filter((e) => e.engagementId !== engagementId));
        showSuccess('యాక్టివిటీ / కామెంట్ తొలగించబడింది.', 'Removed');
      }
    } finally {
      setDeletingEngagementId(null);
    }
  };

  const copyToClipboard = (text: string, id: string | number) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div
      className={`${
        embeddedInAdmin
          ? 'p-4 sm:p-6 max-w-[1440px] mx-auto'
          : 'p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto overflow-y-auto h-full custom-scrollbar'
      } space-y-6`}
    >
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 border border-slate-800 text-white shadow-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="p-3 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-300">
            <Megaphone className="w-8 h-8" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl sm:text-2xl font-bold font-syne tracking-tight">
                ADMIN POSTS, LIVE POLLS &amp; REAL-TIME ENGAGEMENT HUB
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1">
                <Radio className="w-3 h-3 animate-pulse text-emerald-400" />
                Live Cloud Sync (~1s)
              </span>
            </div>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              కొత్త పోస్ట్ లేదా <b>లైవ్ పోల్ (Live Poll)</b> ప్రచురించండి, పాత పోస్ట్‌లను Edit / Delete చేయండి — యూజర్లు చేసే <b>ఓట్లు, లైక్స్, ఎమోజీ రియాక్షన్స్ &amp; కామెంట్స్</b> అన్నీ ఇక్కడ లైవ్‌లో ప్రత్యక్షంగా వస్తాయి!
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => copyToClipboard(directFeedUrl, 'feed')}
            className="px-3 py-2 rounded-xl bg-indigo-900/80 hover:bg-indigo-800 text-amber-300 text-xs font-semibold flex items-center gap-2 border border-indigo-500/40 transition-all cursor-pointer font-mono"
            title="Copy API Feed Endpoint: /api/v1/posts/feed"
          >
            {copiedId === 'feed' ? (
              <Check className="w-4 h-4 text-emerald-400" />
            ) : (
              <Globe className="w-4 h-4 text-amber-300" />
            )}
            <span>{copiedId === 'feed' ? 'Feed URL Copied!' : 'Copy Feed URL'}</span>
          </button>

          <button
            type="button"
            onClick={() => copyToClipboard(directLinkUrl, 'link')}
            className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center gap-2 border border-slate-700 transition-all cursor-pointer"
          >
            {copiedId === 'link' ? (
              <Check className="w-4 h-4 text-emerald-400" />
            ) : (
              <Share2 className="w-4 h-4 text-indigo-400" />
            )}
            <span>{copiedId === 'link' ? 'Link Copied!' : 'Publisher URL'}</span>
          </button>

          {onOpenPost && (
            <button
              type="button"
              onClick={() => onOpenPost('ubd_monitoring')}
              className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-2 transition-all cursor-pointer shadow-xs border border-amber-500/40"
            >
              <Database className="w-4 h-4" />
              <span>UBD Setting Manager</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleManualRefresh}
            className="px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 transition-all cursor-pointer shadow-xs"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Live Engagement KPI Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-xl bg-slate-900 border border-slate-800 p-3.5 text-white">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>POSTS / POLLS</span>
            <Megaphone className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black mt-1 text-white">
            {globalStats.totalPosts}{' '}
            <span className="text-xs font-mono font-bold text-amber-300">
              ({globalStats.activePollPosts} Polls)
            </span>
          </div>
        </div>

        <div className="rounded-xl bg-slate-900 border border-cyan-500/30 p-3.5 text-white">
          <div className="flex items-center justify-between text-[11px] font-mono text-cyan-300">
            <span>LIVE POLL VOTES</span>
            <BarChart2 className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-2xl font-black mt-1 text-cyan-300">
            {globalStats.totalPollVotes}
          </div>
        </div>

        <div className="rounded-xl bg-slate-900 border border-rose-500/30 p-3.5 text-white">
          <div className="flex items-center justify-between text-[11px] font-mono text-rose-300">
            <span>LIVE LIKES</span>
            <Heart className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black mt-1 text-rose-300">
            {globalStats.totalLikes}
          </div>
        </div>

        <div className="rounded-xl bg-slate-900 border border-amber-500/30 p-3.5 text-white">
          <div className="flex items-center justify-between text-[11px] font-mono text-amber-300">
            <span>EMOJI REACTIONS</span>
            <Smile className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black mt-1 text-amber-300">
            {globalStats.totalReactions}
          </div>
        </div>

        <div className="rounded-xl bg-slate-900 border border-emerald-500/30 p-3.5 text-white col-span-2 sm:col-span-1">
          <div className="flex items-center justify-between text-[11px] font-mono text-emerald-300">
            <span>LIVE COMMENTS</span>
            <MessageSquare className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black mt-1 text-emerald-300">
            {globalStats.totalComments}
          </div>
        </div>
      </div>

      {/* Main Grid: Post/Poll Form (7 cols) + Live Activity Stream & Preview (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Post & Live Poll Creation / Edit Form (7 cols) */}
        <div
          ref={formCardRef}
          className={`lg:col-span-7 rounded-2xl p-6 shadow-sm space-y-5 border-2 transition-colors ${
            editingPost
              ? 'bg-amber-50/95 border-amber-400 text-slate-900'
              : 'bg-white border-slate-200 text-slate-900'
          }`}
        >
          <div className="border-b border-slate-200 pb-3 flex items-center justify-between gap-2 flex-wrap">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              {editingPost ? (
                <>
                  <Pencil className="w-5 h-5 text-amber-600" />
                  <span>పోస్ట్ / పోల్ ఎడిట్ చేయండి (Edit Post #{editingPost.id})</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-5 h-5 text-indigo-600" />
                  <span>కొత్త పోస్ట్ లేదా లైవ్ పోల్ ప్రచురించండి (Create Post / Live Poll)</span>
                </>
              )}
            </h2>

            {editingPost ? (
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Cancel Edit</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={fillLatestR92Template}
                  className="px-3 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-700" />
                  <span>✨ R94 Update Post నింపండి (1-Click)</span>
                </button>
                <span className="text-[11px] font-mono font-medium text-slate-500">
                  Target: Website + Polls + C# App
                </span>
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Title Input */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                పోస్ట్ శీర్షిక (Post Title) *
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={300}
                placeholder="ఉదాహరణ: UBD Portal కొత్త అప్‌డేట్ పై మీ అభిప్రాయం తెలుపండి"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 text-xs font-medium text-slate-900 outline-none transition-all"
                required
              />
            </div>

            {/* Category & Importance Options */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  వర్గం (Category)
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 text-xs font-semibold text-slate-800 bg-white outline-none cursor-pointer"
                >
                  <option value="Software Update">Software Update (అప్‌డేట్)</option>
                  <option value="Live Poll / Survey">📊 Live Poll / Survey (లైవ్ పోల్)</option>
                  <option value="Portal Notice">Portal Notice (పోర్టల్ నోటీసు)</option>
                  <option value="ActiveX / DSC Guide">ActiveX / DSC Guide (గైడ్)</option>
                  <option value="Maintenance Alert">Maintenance Alert (మెయింటెనెన్స్)</option>
                  <option value="General Notice">General Notice (సాధారణ సమాచారం)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  ప్రాధాన్యత (Importance Level)
                </label>
                <select
                  value={importance}
                  onChange={(e) => setImportance(e.target.value as 'High' | 'Normal' | 'Low')}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 text-xs font-semibold text-slate-800 bg-white outline-none cursor-pointer"
                >
                  <option value="High">🔴 Urgent / High Priority (అత్యవసరం)</option>
                  <option value="Normal">🟡 Normal Notice (సాధారణ నోటీసు)</option>
                  <option value="Low">🟢 Low / Info Only (సమాచారం కోసం)</option>
                </select>
              </div>
            </div>

            {/* Content Input */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                పూర్తి వివరాలు (Post Content &amp; Details) *
              </label>
              <textarea
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={4}
                maxLength={12000}
                placeholder="పోస్ట్‌కు సంబంధించిన పూర్తి సమాచారం మరియు వివరాలను ఇక్కడ నమోదు చేయండి..."
                className="w-full p-3.5 rounded-xl border border-slate-300 bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 text-xs text-slate-800 outline-none leading-relaxed transition-all resize-y"
                required
              />
            </div>

            {/* LIVE POLL BUILDER BOX */}
            <div className="rounded-xl border-2 border-indigo-200 bg-indigo-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label className="flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includePoll}
                    onChange={(e) => {
                      setIncludePoll(e.target.checked);
                      if (e.target.checked && pollOptions.length < 2) {
                        setPollOptions(['అవును (Yes)', 'కాదు (No)']);
                      }
                    }}
                    className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <BarChart2 className="w-4 h-4 text-indigo-600" />
                  <span className="text-xs font-black text-indigo-950">
                    📊 లైవ్ పోల్ యాడ్ చేయండి (Attach Interactive Live Poll)
                  </span>
                </label>

                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-600 text-white">
                  {includePoll ? 'POLL ENABLED' : 'OPTIONAL'}
                </span>
              </div>

              {includePoll && (
                <div className="space-y-3 pt-2 border-t border-indigo-200">
                  <div>
                    <label className="block text-[11px] font-bold text-indigo-900 mb-1">
                      పోల్ ప్రశ్న (Poll Question)
                    </label>
                    <input
                      type="text"
                      value={pollQuestion}
                      onChange={(e) => setPollQuestion(e.target.value)}
                      maxLength={300}
                      placeholder="ఉదాహరణ: Watchdata ProxKey ఆటో-ఫిక్స్ మీ కంప్యూటర్‌లో సరిగా పనిచేసిందా?"
                      className="w-full px-3 py-2 rounded-lg border border-indigo-300 bg-white text-xs text-slate-900 outline-none focus:border-indigo-600"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-indigo-900">
                        పోల్ ఆప్షన్లు (Options — 2 to 6):
                      </span>
                      {pollOptions.length < 6 && (
                        <button
                          type="button"
                          onClick={handleAddPollOption}
                          className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Option</span>
                        </button>
                      )}
                    </div>

                    {pollOptions.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-md bg-indigo-200 text-indigo-900 font-mono text-[11px] font-black flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={opt}
                          onChange={(e) => handleUpdatePollOption(idx, e.target.value)}
                          maxLength={160}
                          placeholder={`Option ${idx + 1}...`}
                          className="flex-1 px-3 py-1.5 rounded-lg border border-indigo-300 bg-white text-xs text-slate-900 outline-none focus:border-indigo-600"
                        />
                        {pollOptions.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemovePollOption(idx)}
                            className="p-1.5 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 cursor-pointer"
                            title="Remove Option"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Delivery Channels */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <span className="font-bold text-slate-800 block mb-1">
                డెలివరీ ఛానెల్స్ (Delivery Targets):
              </span>

              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input type="checkbox" checked readOnly className="rounded text-indigo-600" />
                <Globe className="w-3.5 h-3.5 text-blue-600" />
                <span>Web Dashboard (Live Likes, Reactions, Polls &amp; Comments Enabled)</span>
              </label>

              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input type="checkbox" checked readOnly className="rounded text-indigo-600" />
                <Monitor className="w-3.5 h-3.5 text-indigo-600" />
                <span>C# WinForms Desktop Tool (tabLiveUpdates - Live Posts Feed)</span>
              </label>

              {!editingPost && (
                <label className="flex items-center gap-2 font-medium text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendTelegram}
                    onChange={(e) => setSendTelegram(e.target.checked)}
                    className="rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <Send className="w-3.5 h-3.5 text-sky-500" />
                  <span>Instant Telegram Channel Alert (అధికారుల టెలిగ్రామ్‌కి ఆటో మేసేజ్)</span>
                </label>
              )}
            </div>

            {/* Submit & Cancel Buttons */}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={isSubmitting}
                className={`flex-1 py-3 px-4 rounded-xl text-white font-bold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-60 ${
                  editingPost
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800'
                }`}
              >
                {isSubmitting ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : editingPost ? (
                  <Save className="w-4 h-4" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {isSubmitting
                    ? editingPost
                      ? 'మార్పులు సేవ్ అవుతున్నాయి...'
                      : 'పోస్ట్ ప్రచురించబడుతోంది...'
                    : editingPost
                      ? '💾 SAVE EDITED POST / POLL LIVE'
                      : includePoll
                        ? '📊 PUBLISH POST + LIVE POLL NOW'
                        : '🚀 PUBLISH NEW POST LIVE NOW'}
                </span>
              </button>

              {editingPost && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="py-3 px-4 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Right Column: LIVE USER ACTIVITY FEED (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="bg-slate-900 rounded-2xl p-5 border border-emerald-500/30 text-white shadow-xl flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3 flex-wrap">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-emerald-400 animate-pulse" />
                <div>
                  <h3 className="text-sm font-black text-white tracking-tight">
                    LIVE USER ACTIVITY STREAM
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    యూజర్ల ఓట్లు, లైక్స్, రియాక్షన్స్ &amp; కామెంట్స్ లైవ్‌లో ఇక్కడ వస్తాయి
                  </p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono font-bold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                LIVE
              </span>
            </div>

            {/* Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5 py-3 border-b border-slate-800/80">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'POLL_VOTE', label: '📊 Votes' },
                  { id: 'COMMENT', label: '💬 Comments' },
                  { id: 'LIKE', label: '❤️ Likes' },
                  { id: 'REACTION', label: '🔥 Reactions' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActivityFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold transition cursor-pointer ${
                    activityFilter === tab.id
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Live Stream List */}
            <div className="flex-1 overflow-y-auto max-h-[480px] space-y-2.5 pt-3 pr-1 custom-scrollbar">
              {filteredLiveActivity.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs space-y-1.5">
                  <Activity className="w-6 h-6 mx-auto text-slate-600" />
                  <p className="font-bold text-slate-300">
                    ఇంకా యూజర్ యాక్టివిటీ రాలేదు (Waiting for Live Activity...)
                  </p>
                  <p className="text-[11px] text-slate-500">
                    ఏ యూజర్ అయినా పోల్ ఓటు, లైక్, రియాక్షన్ లేదా కామెంట్ చేసిన 1–2 సెకన్లలో ఇక్కడ లైవ్‌లో కనిపిస్తుంది.
                  </p>
                </div>
              ) : (
                filteredLiveActivity.map((item) => (
                  <div
                    key={item.engagementId}
                    className="p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 transition space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                            item.type === 'POLL_VOTE'
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                              : item.type === 'COMMENT'
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : item.type === 'LIKE'
                                  ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {item.type === 'POLL_VOTE'
                            ? '📊 POLL VOTE'
                            : item.type === 'COMMENT'
                              ? '💬 COMMENT'
                              : item.type === 'LIKE'
                                ? '❤️ LIKED'
                                : `${item.emoji || '👍'} REACTION`}
                        </span>
                        <span className="text-xs font-bold text-white">
                          {item.userName || 'Operator'}
                        </span>
                        {item.officeLocation && (
                          <span className="text-[10px] text-slate-400">
                            ({item.officeLocation})
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] font-mono text-slate-500">
                          {formatRelativeTime(item.createdAtMs)}
                        </span>
                        <button
                          type="button"
                          disabled={deletingEngagementId === item.engagementId}
                          onClick={() => handleDeleteEngagement(item.engagementId)}
                          className="p-1 rounded bg-slate-800 hover:bg-rose-900 text-slate-400 hover:text-rose-200 cursor-pointer"
                          title="Delete this activity/comment"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {item.type === 'POLL_VOTE' && (
                      <p className="text-xs text-cyan-200 font-semibold">
                        Voted: &ldquo;{item.pollOptionText || `Option ${(item.pollOptionIndex ?? 0) + 1}`}&rdquo;
                      </p>
                    )}

                    {item.type === 'COMMENT' && item.commentText && (
                      <p className="text-xs text-slate-200 bg-slate-900/90 border border-slate-800 rounded-lg p-2 leading-relaxed whitespace-pre-wrap">
                        {item.commentText}
                      </p>
                    )}

                    {item.postTitle && (
                      <div className="text-[10px] text-slate-500 truncate font-mono">
                        Post: {item.postTitle}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Active Published Posts & Live Poll Results List */}
      <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-4 text-slate-900">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3 flex-wrap gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-indigo-600" />
              <span>
                ప్రస్తుతం యాక్టివ్‌గా ఉన్న పోస్ట్‌లు &amp; పోల్స్ (Active Posts &amp; Live Polls — {posts.length})
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              ప్రతి పోస్ట్ యొక్క <b>Live Poll Results, Likes, Reactions &amp; Comments</b> ఇక్కడే చూడవచ్చు — అలాగే Edit / Delete చేయవచ్చు.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {editingPost && (
              <button
                type="button"
                onClick={resetForm}
                className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-100 text-indigo-800 hover:bg-indigo-200 flex items-center gap-1.5 cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>New Post</span>
              </button>
            )}
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Live Cloud Sync
            </span>
          </div>
        </div>

        {quotaNotice.quotaExceeded && (
          <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">
                  ⚠️ Cloud Firestore Daily Free Read Quota Exceeded (50,000 reads/day)
                </p>
                <p className="text-amber-900 leading-relaxed">
                  {quotaNotice.message} Quota resets daily at midnight Pacific Time (12:30 PM / 1:30 PM IST).
                </p>
              </div>
            </div>
            <a
              href={quotaNotice.consoleUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] whitespace-nowrap shrink-0 text-center"
            >
              Open Firebase Quota / Upgrade ↗
            </a>
          </div>
        )}

        {isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-400">
            <RefreshCw className="w-6 h-6 animate-spin text-indigo-600" />
            <span className="text-xs">Loading live announcements &amp; polls...</span>
          </div>
        ) : posts.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            ప్రస్తుతం ఎటువంటి పోస్ట్‌లు లేవు. పైన ఉన్న ఫారమ్ ద్వారా కొత్త పోస్ట్ లేదా లైవ్ పోల్ ప్రచురించవచ్చు.
          </div>
        ) : (
          <div className="space-y-3">
            {posts.map((post) => {
              const idStr = String(post.id);
              const isEditingThis = editingPost && String(editingPost.id) === idStr;
              const isConfirmingDelete = confirmDeleteId === idStr;
              const isDeletingThis = deletingId === idStr;
              const hasPoll = Array.isArray(post.pollOptions) && post.pollOptions.length >= 2;
              const stats = computePostStats(post, engagements, currentDeviceId);
              const isExpanded = expandedPostId === idStr;

              return (
                <div
                  key={idStr}
                  className={`rounded-xl border p-4 transition-all space-y-3 ${
                    isEditingThis
                      ? 'bg-amber-50 border-amber-400'
                      : 'bg-slate-50/70 border-slate-200 hover:border-indigo-300'
                  }`}
                >
                  {/* Top Row: Meta + Title + Actions */}
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            post.importance === 'High'
                              ? 'bg-red-100 text-red-700 border border-red-200'
                              : post.importance === 'Low'
                                ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                                : 'bg-blue-100 text-blue-700 border border-blue-200'
                          }`}
                        >
                          {post.importance === 'High'
                            ? '🔴 High Priority'
                            : post.importance === 'Low'
                              ? '🟢 Info'
                              : '🔵 Normal'}
                        </span>

                        <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-white text-slate-700 border border-slate-200">
                          {post.category || 'General Notice'}
                        </span>

                        {hasPoll && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-300 inline-flex items-center gap-1">
                            <BarChart2 className="w-3 h-3" />
                            LIVE POLL ({stats.totalVotes} Votes)
                          </span>
                        )}

                        <span className="text-[11px] font-mono text-slate-500">
                          #{idStr} • {post.date}
                        </span>
                      </div>

                      <h4 className="font-bold text-slate-900 text-sm">{post.title}</h4>
                      <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                        {post.content}
                      </p>

                      {/* Live Engagement Pill Counters */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <span className="px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold inline-flex items-center gap-1">
                          <Heart className="w-3 h-3 fill-rose-500 text-rose-500" />
                          {stats.likesCount} Likes
                        </span>

                        <span className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold inline-flex items-center gap-1">
                          <MessageSquare className="w-3 h-3" />
                          {stats.comments.length} Comments
                        </span>

                        {ALLOWED_REACTION_EMOJIS.map((emoji) => {
                          const count = stats.reactionCounts[emoji] || 0;
                          if (count === 0) return null;
                          return (
                            <span
                              key={emoji}
                              className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold"
                            >
                              {emoji} {count}
                            </span>
                          );
                        })}

                        {(hasPoll || stats.comments.length > 0) && (
                          <button
                            type="button"
                            onClick={() => setExpandedPostId(isExpanded ? null : idStr)}
                            className="px-2.5 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            {isExpanded ? (
                              <>
                                <ChevronUp className="w-3 h-3" />
                                <span>Hide Live Details</span>
                              </>
                            ) : (
                              <>
                                <ChevronDown className="w-3 h-3" />
                                <span>
                                  {hasPoll ? 'View Live Poll & Comments' : 'View Live Comments'}
                                </span>
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      {isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1.5 bg-rose-50 border border-rose-300 px-2.5 py-1.5 rounded-xl">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          <span className="text-[11px] font-bold text-rose-800">Delete?</span>
                          <button
                            type="button"
                            disabled={isDeletingThis}
                            onClick={() => executeDeletePost(post)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-60"
                          >
                            {isDeletingThis ? 'Deleting...' : 'Yes, Delete'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeletingThis}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-[11px] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setSelectedReaderPost(post)}
                            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center gap-1 transition-all cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Read</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => startEditPost(post)}
                            className="px-2.5 py-1.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 border border-amber-300 font-bold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const postUrl =
                                post.slug || (idStr && idStr.includes('ubd'))
                                  ? `https://www.e-vedhika.in/home/post/${post.slug || idStr}`
                                  : `https://www.e-vedhika.in/?postId=${idStr}`;
                              copyToClipboard(postUrl, `row-${idStr}`);
                              showSuccess('పోస్ట్ పబ్లిక్ లింక్ కాపీ అయింది!', 'Link Copied');
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            {copiedId === `row-${idStr}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Share2 className="w-3.5 h-3.5 text-slate-600" />
                            )}
                            <span>{copiedId === `row-${idStr}` ? 'Copied' : 'Link'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(idStr)}
                            className="px-2.5 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 font-semibold text-xs flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Live Poll Results Bar (Always visible if hasPoll & expanded or has votes) */}
                  {(isExpanded || hasPoll) && (hasPoll || stats.comments.length > 0) && (
                    <div className="pt-3 border-t border-slate-200/80 grid grid-cols-1 lg:grid-cols-2 gap-4">
                      {hasPoll && post.pollOptions && (
                        <div className="rounded-xl bg-white border border-indigo-200 p-3.5 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                              <BarChart2 className="w-4 h-4 text-indigo-600" />
                              {post.pollQuestion || 'Live Poll Results'}
                            </span>
                            <span className="text-[11px] font-mono font-bold text-indigo-700">
                              {stats.totalVotes} Total Votes
                            </span>
                          </div>

                          <div className="space-y-2">
                            {post.pollOptions.map((opt, idx) => {
                              const count = stats.pollCounts[idx] || 0;
                              const pct =
                                stats.totalVotes > 0
                                  ? Math.round((count / stats.totalVotes) * 100)
                                  : 0;
                              return (
                                <div key={idx} className="space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-semibold text-slate-800">{opt}</span>
                                    <span className="font-mono font-bold text-indigo-700">
                                      {count} ({pct}%)
                                    </span>
                                  </div>
                                  <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-cyan-500 transition-all duration-300"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {(isExpanded || stats.comments.length > 0) && (
                        <div className="rounded-xl bg-white border border-slate-200 p-3.5 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                              <MessageSquare className="w-4 h-4 text-emerald-600" />
                              Live User Comments ({stats.comments.length})
                            </span>
                          </div>

                          {stats.comments.length === 0 ? (
                            <p className="text-[11px] text-slate-400">
                              ఈ పోస్ట్‌పై ఇంకా కామెంట్స్ రాలేదు.
                            </p>
                          ) : (
                            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                              {stats.comments.map((cmt) => (
                                <div
                                  key={cmt.engagementId}
                                  className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs flex items-start justify-between gap-2"
                                >
                                  <div className="space-y-0.5 min-w-0">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-slate-900">
                                        {cmt.userName || 'Operator'}
                                      </span>
                                      {cmt.officeLocation && (
                                        <span className="text-[10px] text-slate-500">
                                          • {cmt.officeLocation}
                                        </span>
                                      )}
                                      <span className="text-[10px] font-mono text-slate-400">
                                        • {formatRelativeTime(cmt.createdAtMs)}
                                      </span>
                                    </div>
                                    <p className="text-slate-700 whitespace-pre-wrap">
                                      {cmt.commentText}
                                    </p>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={deletingEngagementId === cmt.engagementId}
                                    onClick={() => handleDeleteEngagement(cmt.engagementId)}
                                    className="p-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 shrink-0 cursor-pointer"
                                    title="Delete comment"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Full Reading, Interactive Poll, Reactions & Comments Modal */}
      {selectedReaderPost && (
        <BroadcastReaderModal
          post={selectedReaderPost}
          onClose={() => setSelectedReaderPost(null)}
        />
      )}
    </div>
  );
};
