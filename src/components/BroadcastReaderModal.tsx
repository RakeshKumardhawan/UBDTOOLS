import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Volume2,
  VolumeX,
  Play,
  Pause,
  Calendar,
  User,
  Share2,
  Printer,
  Check,
  Megaphone,
  Heart,
  BarChart2,
  MessageSquare,
  Send
} from 'lucide-react';
import { useToast } from './Toast';
import {
  PostEngagementItem,
  subscribePostEngagements,
  computePostStats,
  getBrowserDeviceId,
  getSavedEngagementProfile,
  togglePostLike,
  setPostReaction,
  castPollVote,
  addPostComment,
  ALLOWED_REACTION_EMOJIS
} from '../utils/postsFeedService';

export interface BroadcastPost {
  id: number | string;
  slug?: string;
  title: string;
  content: string;
  date: string;
  time?: string;
  importance: 'High' | 'Normal' | 'Low';
  category?: string;
  author?: string;
  pollQuestion?: string;
  pollOptions?: string[];
}

interface BroadcastReaderModalProps {
  post: BroadcastPost | null;
  onClose: () => void;
}

export const BroadcastReaderModal: React.FC<BroadcastReaderModalProps> = ({ post, onClose }) => {
  const { showSuccess, showError } = useToast();
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [speechLang, setSpeechLang] = useState<'te-IN' | 'en-IN'>('te-IN');

  // Live Engagements State
  const [engagements, setEngagements] = useState<PostEngagementItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [operatorName, setOperatorName] = useState(() => getSavedEngagementProfile().userName);
  const [officeLocation, setOfficeLocation] = useState(
    () => getSavedEngagementProfile().officeLocation
  );
  const [isSendingComment, setIsSendingComment] = useState(false);
  const [isBusyAction, setIsBusyAction] = useState(false);

  const currentDeviceId = useMemo(() => getBrowserDeviceId(), []);

  useEffect(() => {
    const unsub = subscribePostEngagements((list) => {
      setEngagements(list);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }
    };
  }, [post]);

  const stats = useMemo(() => {
    if (!post) return null;
    return computePostStats(post, engagements, currentDeviceId);
  }, [post, engagements, currentDeviceId]);

  if (!post || !stats) return null;

  const hasPoll = Array.isArray(post.pollOptions) && post.pollOptions.length >= 2;

  const handleStartSpeech = () => {
    if (typeof window === 'undefined' || !window.speechSynthesis) {
      showError('మీ బ్రౌజర్‌లో వాయిస్ రీడర్ (Speech Synthesis) సపోర్ట్ లేదు.', 'Voice Reader');
      return;
    }

    window.speechSynthesis.cancel();

    const textToRead = `${post.title}. ${post.content}`;
    const utterance = new SpeechSynthesisUtterance(textToRead);
    utterance.lang = speechLang;
    utterance.rate = 0.95;

    utterance.onend = () => {
      setIsPlaying(false);
      setIsPaused(false);
    };

    utterance.onerror = () => {
      setIsPlaying(false);
      setIsPaused(false);
    };

    window.speechSynthesis.speak(utterance);
    setIsPlaying(true);
    setIsPaused(false);
  };

  const handlePauseSpeech = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      if (isPlaying && !isPaused) {
        window.speechSynthesis.pause();
        setIsPaused(true);
      } else if (isPaused) {
        window.speechSynthesis.resume();
        setIsPaused(false);
      }
    }
  };

  const handleStopSpeech = () => {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
      setIsPlaying(false);
      setIsPaused(false);
    }
  };

  const handleCopy = () => {
    const fullText = `📢 ${post.title}\n📅 ${post.date}\n\n${post.content}\n\n- E-Vedhika Official Broadcast`;
    navigator.clipboard.writeText(fullText);
    setCopied(true);
    showSuccess('పోస్ట్ పూర్తి సమాచారం కాపీ చేయబడింది!', 'కాపీ పూర్తయింది');
    setTimeout(() => setCopied(false), 2000);
  };

  const handlePrint = () => {
    window.print();
  };

  const handleLikeClick = async () => {
    if (isBusyAction) return;
    setIsBusyAction(true);
    try {
      const nextLiked = !stats.userLiked;
      await togglePostLike(post, nextLiked, {
        userName: operatorName || 'Operator',
        officeLocation
      });
    } finally {
      setIsBusyAction(false);
    }
  };

  const handleReactionClick = async (emoji: string) => {
    if (isBusyAction) return;
    setIsBusyAction(true);
    try {
      await setPostReaction(post, emoji, {
        userName: operatorName || 'Operator',
        officeLocation
      });
    } finally {
      setIsBusyAction(false);
    }
  };

  const handleVoteClick = async (idx: number, optionText: string) => {
    if (isBusyAction) return;
    setIsBusyAction(true);
    try {
      const res = await castPollVote(post, idx, optionText, {
        userName: operatorName || 'Operator',
        officeLocation
      });
      if (res.ok) {
        showSuccess(`మీ ఓటు ("${optionText}") లైవ్‌లో నమోదైంది!`, 'Poll Vote Saved');
      }
    } finally {
      setIsBusyAction(false);
    }
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim() || isSendingComment) return;
    setIsSendingComment(true);
    try {
      const res = await addPostComment(
        post,
        commentText,
        operatorName.trim() || 'Operator',
        officeLocation.trim()
      );
      if (res.ok) {
        setCommentText('');
        showSuccess('మీ కామెంట్ లైవ్‌లో అడ్మిన్ ప్యానెల్‌కు చేరింది!', 'Comment Posted');
      } else {
        showError(res.error || 'కామెంట్ పంపడంలో లోపం జరిగింది.', 'Comment Failed');
      }
    } finally {
      setIsSendingComment(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-3 sm:p-5">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-3xl w-full p-5 sm:p-7 space-y-5 text-white shadow-2xl relative max-h-[92vh] overflow-y-auto custom-scrollbar">
        {/* Modal Header */}
        <div className="flex items-start justify-between border-b border-slate-800 pb-4 gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-500/30 shrink-0">
              <Megaphone className="w-6 h-6 animate-pulse" />
            </div>
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase border ${
                    post.importance === 'High'
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  }`}
                >
                  {post.importance === 'High' ? '🔴 HIGH PRIORITY BROADCAST' : '🔵 OFFICIAL NOTICE'}
                </span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700">
                  {post.category || 'General Notice'}
                </span>
                {hasPoll && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-500/25 text-indigo-200 border border-indigo-400/40">
                    📊 LIVE POLL
                  </span>
                )}
              </div>
              <h2 className="text-base sm:text-xl font-black text-amber-200 font-syne leading-snug">
                {post.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              handleStopSpeech();
              onClose();
            }}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
            title="Close Modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Post Metadata Bar */}
        <div className="flex items-center justify-between text-xs font-mono text-slate-400 bg-slate-950 p-3 rounded-xl border border-slate-800/80 flex-wrap gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="flex items-center gap-1.5 text-slate-300">
              <Calendar className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                {post.date} {post.time ? `(${post.time})` : ''}
              </span>
            </span>
            <span>·</span>
            <span className="flex items-center gap-1.5 text-slate-300">
              <User className="w-3.5 h-3.5 text-amber-400" />
              <span>{post.author || 'Rakesh Dhawan (Admin)'}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
            <span className="text-emerald-400 font-bold">Live Synchronized</span>
          </div>
        </div>

        {/* Audio TTS Voice Reader Controller Box */}
        <div className="bg-gradient-to-r from-indigo-950 via-slate-950 to-indigo-950 p-4 rounded-xl border border-indigo-500/30 space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-amber-300 animate-bounce" />
              <h4 className="text-xs font-bold text-amber-200 uppercase tracking-wider font-mono">
                వాయిస్ రీడర్ (Audio Read Aloud - Voice Reader)
              </h4>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] font-mono">
              <span className="text-slate-400">భాష (Voice):</span>
              <button
                type="button"
                onClick={() => {
                  handleStopSpeech();
                  setSpeechLang('te-IN');
                }}
                className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                  speechLang === 'te-IN'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                తెలుగు
              </button>
              <button
                type="button"
                onClick={() => {
                  handleStopSpeech();
                  setSpeechLang('en-IN');
                }}
                className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                  speechLang === 'en-IN'
                    ? 'bg-amber-500 text-slate-950 font-bold'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                English
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1 flex-wrap">
            {!isPlaying ? (
              <button
                type="button"
                onClick={handleStartSpeech}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition-all shadow-md shadow-amber-500/20 flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>🔊 మొత్తంగా బిగ్గరగా వినండి (Read Aloud)</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handlePauseSpeech}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>{isPaused ? 'మళ్ళీ ప్రారంభించు (Resume)' : 'పాజ్ చేయి (Pause)'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleStopSpeech}
                  className="px-3.5 py-2 rounded-xl bg-rose-600/80 hover:bg-rose-500 text-white font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <VolumeX className="w-3.5 h-3.5" />
                  <span>ఆపివేయి (Stop)</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Full Text Body Prose */}
        <div className="p-5 bg-slate-950 rounded-xl border border-slate-800 space-y-4 text-xs sm:text-sm text-slate-200 leading-relaxed font-sans whitespace-pre-wrap selection:bg-amber-500 selection:text-slate-950">
          {post.content}
        </div>

        {/* INTERACTIVE LIVE POLL BOX */}
        {hasPoll && post.pollOptions && (
          <div className="p-4 sm:p-5 rounded-xl bg-indigo-950/60 border border-indigo-500/40 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h4 className="text-sm font-black text-cyan-200 flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-cyan-400" />
                <span>{post.pollQuestion || 'మీ ఓటు నమోదు చేయండి (Live Poll)'}</span>
              </h4>
              <span className="text-[11px] font-mono font-bold text-indigo-200 bg-indigo-900/70 px-2.5 py-0.5 rounded-full border border-indigo-400/30">
                {stats.totalVotes} Live Votes
              </span>
            </div>

            <div className="space-y-2">
              {post.pollOptions.map((opt, idx) => {
                const count = stats.pollCounts[idx] || 0;
                const pct =
                  stats.totalVotes > 0 ? Math.round((count / stats.totalVotes) * 100) : 0;
                const isSelected = stats.userVoteIndex === idx;

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={isBusyAction}
                    onClick={() => handleVoteClick(idx, opt)}
                    className={`w-full text-left p-3 rounded-xl border transition-all relative overflow-hidden cursor-pointer ${
                      isSelected
                        ? 'border-cyan-400 bg-cyan-950/70 ring-1 ring-cyan-400/50'
                        : 'border-slate-700 bg-slate-950/80 hover:border-indigo-400'
                    }`}
                  >
                    <div
                      className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                        isSelected ? 'bg-cyan-500/25' : 'bg-indigo-500/15'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                    <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-white flex items-center gap-2">
                        {isSelected ? (
                          <Check className="w-4 h-4 text-cyan-300 shrink-0" />
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-slate-500 shrink-0" />
                        )}
                        <span>{opt}</span>
                      </span>
                      <span className="font-mono font-bold text-cyan-200 shrink-0">
                        {count} ({pct}%)
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* LIVE LIKE & EMOJI REACTIONS BAR */}
        <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusyAction}
              onClick={handleLikeClick}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                stats.userLiked
                  ? 'bg-rose-600/30 border-rose-400 text-rose-200'
                  : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <Heart
                className={`w-4 h-4 ${
                  stats.userLiked ? 'fill-rose-400 text-rose-400' : 'text-rose-300'
                }`}
              />
              <span>{stats.userLiked ? 'Liked' : 'Like'}</span>
              <span className="font-mono text-rose-200">({stats.likesCount})</span>
            </button>

            <div className="flex flex-wrap items-center gap-1.5">
              {ALLOWED_REACTION_EMOJIS.map((emoji) => {
                const count = stats.reactionCounts[emoji] || 0;
                const active = stats.userReaction === emoji;
                return (
                  <button
                    key={emoji}
                    type="button"
                    disabled={isBusyAction}
                    onClick={() => handleReactionClick(emoji)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer flex items-center gap-1 ${
                      active
                        ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                    }`}
                  >
                    <span>{emoji}</span>
                    {count > 0 && <span className="font-mono text-[11px]">{count}</span>}
                  </button>
                );
              })}
            </div>
          </div>

          <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{stats.comments.length} Live Comments</span>
          </span>
        </div>

        {/* LIVE COMMENTS SECTION */}
        <div className="p-4 sm:p-5 rounded-xl bg-slate-950 border border-slate-800 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-emerald-300 uppercase tracking-wider flex items-center gap-2 font-mono">
              <MessageSquare className="w-4 h-4" />
              <span>యూజర్ కామెంట్స్ &amp; ఫీడ్‌బ్యాక్ (Live Comments — {stats.comments.length})</span>
            </h4>
          </div>

          <form onSubmit={handleCommentSubmit} className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={operatorName}
                onChange={(e) => setOperatorName(e.target.value)}
                maxLength={100}
                placeholder="మీ పేరు (Your Name — Optional)"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
              />
              <input
                type="text"
                value={officeLocation}
                onChange={(e) => setOfficeLocation(e.target.value)}
                maxLength={160}
                placeholder="గ్రామ పంచాయతీ / మండలం (GP / Mandal — Optional)"
                className="px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                maxLength={1000}
                placeholder="మీ అభిప్రాయం లేదా సందేహం ఇక్కడ రాయండి (Write a live comment)..."
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 text-xs text-white outline-none"
              />
              <button
                type="submit"
                disabled={isSendingComment || !commentText.trim()}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSendingComment ? 'Sending...' : 'Post'}</span>
              </button>
            </div>
          </form>

          {stats.comments.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-2">
              మొదటి కామెంట్ మీరే రాయండి! (Be the first to comment live)
            </p>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
              {stats.comments.map((cmt) => (
                <div
                  key={cmt.engagementId}
                  className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-amber-200">
                        {cmt.userName || 'Operator'}
                      </span>
                      {cmt.officeLocation && (
                        <span className="text-slate-400">({cmt.officeLocation})</span>
                      )}
                    </div>
                    <span className="font-mono text-slate-500 text-[10px]">
                      {new Date(cmt.createdAtMs).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {cmt.commentText}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Modal Actions Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 pt-4 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-all border border-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-400" />
              ) : (
                <Share2 className="w-4 h-4 text-amber-300" />
              )}
              <span>{copied ? 'కాపీ అయింది!' : 'కాపీ / షేర్ (Copy Text)'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition-all border border-slate-700 flex items-center gap-1.5 cursor-pointer hidden sm:flex"
            >
              <Printer className="w-4 h-4 text-slate-400" />
              <span>ప్రింట్ / PDF</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              handleStopSpeech();
              onClose();
            }}
            className="px-5 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-xs transition-all cursor-pointer"
          >
            పూర్తయింది (Close)
          </button>
        </div>
      </div>
    </div>
  );
};
