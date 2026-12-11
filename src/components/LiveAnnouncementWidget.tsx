import React, { useState, useEffect, useMemo } from 'react';
import {
  Megaphone,
  PlusCircle,
  Radio,
  Calendar,
  ArrowRight,
  Volume2,
  Eye,
  Heart,
  MessageSquare,
  BarChart2,
  Check
} from 'lucide-react';
import { NavigationTab } from '../types';
import { BroadcastReaderModal, BroadcastPost } from './BroadcastReaderModal';
import {
  PostEngagementItem,
  subscribeUnifiedPosts,
  subscribePostEngagements,
  computePostStats,
  getBrowserDeviceId,
  togglePostLike,
  setPostReaction,
  castPollVote,
  ALLOWED_REACTION_EMOJIS,
  getPostsQuotaNotice
} from '../utils/postsFeedService';
import { useToast } from './Toast';

interface LiveAnnouncementWidgetProps {
  setActiveTab: (tab: NavigationTab) => void;
  onOpenPost?: (slug: string) => void;
}

export const LiveAnnouncementWidget: React.FC<LiveAnnouncementWidgetProps> = ({
  setActiveTab
}) => {
  const { showSuccess } = useToast();
  const [posts, setPosts] = useState<BroadcastPost[]>([]);
  const [engagements, setEngagements] = useState<PostEngagementItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedPost, setSelectedPost] = useState<BroadcastPost | null>(null);
  const currentDeviceId = useMemo(() => getBrowserDeviceId(), []);

  const knownPostIdsRef = React.useRef<Set<string>>(new Set());
  const initialLoadDoneRef = React.useRef(false);

  const [quotaNotice, setQuotaNotice] = useState(() => getPostsQuotaNotice());

  useEffect(() => {
    const unsubPosts = subscribeUnifiedPosts(
      (list) => {
        if (!initialLoadDoneRef.current) {
          list.forEach((p) => knownPostIdsRef.current.add(p.id));
          initialLoadDoneRef.current = true;
        } else {
          const brandNew = list.filter((p) => !knownPostIdsRef.current.has(p.id));
          if (brandNew.length > 0) {
            brandNew.forEach((p) => knownPostIdsRef.current.add(p.id));
            const newest = brandNew[0];
            const isPoll = Array.isArray(newest.pollOptions) && newest.pollOptions.length >= 2;
            showSuccess(
              isPoll
                ? `📊 కొత్త Live Poll వచ్చింది: ${newest.title}`
                : `📢 కొత్త Admin నోటీసు వచ్చింది: ${newest.title}`
            );
          }
        }
        setPosts(list);
        setQuotaNotice(getPostsQuotaNotice());
        setIsLoading(false);
      },
      () => {
        setQuotaNotice(getPostsQuotaNotice());
        setIsLoading(false);
      }
    );

    const unsubEng = subscribePostEngagements((list) => {
      setEngagements(list);
      setQuotaNotice(getPostsQuotaNotice());
    });

    return () => {
      unsubPosts();
      unsubEng();
    };
  }, [showSuccess]);

  const latestPost = posts[0];

  return (
    <div className="rounded-2xl p-5 border border-indigo-500/30 bg-gradient-to-r from-indigo-950/60 via-slate-900/80 to-indigo-950/60 shadow-lg text-white space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-indigo-500/20 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-indigo-600/30 border border-indigo-400/30 text-amber-300">
            <Megaphone className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-syne font-bold text-sm tracking-wide text-amber-300">
                LIVE OFFICIAL ANNOUNCEMENTS, POLLS &amp; BROADCASTS
              </h3>
              <span className="px-2 py-0.5 rounded-full text-[9px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 flex items-center gap-1">
                <Radio className="w-2.5 h-2.5 animate-pulse text-emerald-400" />
                Live Sync Active
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              అడ్మిన్ పోస్ట్‌లు &amp; లైవ్ పోల్స్ — ఇక్కడే ఓటు వేయండి, లైక్ / రియాక్షన్ ఇవ్వండి మరియు కామెంట్ చేయండి.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('posts')}
          className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 border border-indigo-400/40 shadow-sm transition-all cursor-pointer whitespace-nowrap"
        >
          <PlusCircle className="w-3.5 h-3.5 text-amber-300" />
          <span>కొత్త పోస్ట్ / పోల్ (Admin)</span>
          <ArrowRight className="w-3 h-3 text-indigo-200" />
        </button>
      </div>

      {quotaNotice.quotaExceeded && (
        <div className="px-3 py-2 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-200 text-[11px] flex flex-wrap items-center justify-between gap-2">
          <span>⚠️ Firestore రోజువారీ రీడ్ కోటా పూర్తవడంతో పాత సేవ్ చేసిన పోస్ట్‌లు కనిపిస్తున్నాయి.</span>
          <a
            href={quotaNotice.consoleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-bold text-amber-300 hover:text-white"
          >
            Quota Details ↗
          </a>
        </div>
      )}

      {isLoading ? (
        <div className="py-4 text-xs text-slate-400 text-center animate-pulse">
          Loading live announcements &amp; polls...
        </div>
      ) : !latestPost ? (
        <div className="py-3 text-xs text-slate-400 text-center">
          ప్రస్తుతం ఎటువంటి పోస్ట్‌లు లేవు. అడ్మిన్ ప్యానెల్ ద్వారా కొత్త పోస్ట్ లేదా లైవ్ పోల్ ప్రచురించవచ్చు.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 max-h-[540px] overflow-y-auto pr-1 custom-scrollbar">
          {posts.map((post) => {
            const hasPoll = Array.isArray(post.pollOptions) && post.pollOptions.length >= 2;
            const stats = computePostStats(post, engagements, currentDeviceId);

            return (
              <div
                key={post.id}
                className="p-4 rounded-xl bg-slate-950/85 border border-slate-800 hover:border-indigo-400/80 transition-all space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  {/* Top Badges */}
                  <div className="flex items-center justify-between gap-2 text-[10px] flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded font-bold font-mono ${
                          post.importance === 'High'
                            ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                            : 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                        }`}
                      >
                        {post.importance === 'High' ? '🔴 HIGH PRIORITY' : '🔵 NOTICE'}
                      </span>
                      {hasPoll && (
                        <span className="px-2 py-0.5 rounded font-bold font-mono bg-cyan-500/20 text-cyan-200 border border-cyan-400/30 inline-flex items-center gap-1">
                          <BarChart2 className="w-3 h-3" />
                          LIVE POLL
                        </span>
                      )}
                    </div>
                    <span className="text-slate-400 font-mono flex items-center gap-1">
                      <Calendar className="w-3 h-3" />
                      {post.date}
                    </span>
                  </div>

                  {/* Title & Content (Click opens full modal) */}
                  <div
                    onClick={() => setSelectedPost(post)}
                    className="cursor-pointer group space-y-1"
                  >
                    <h4 className="text-xs sm:text-sm font-bold text-amber-200 line-clamp-2 font-syne group-hover:text-amber-300 transition-colors">
                      {post.title}
                    </h4>
                    <p className="text-[11px] text-slate-300 line-clamp-2 leading-relaxed">
                      {post.content}
                    </p>
                  </div>

                  {/* Inline Interactive Live Poll */}
                  {hasPoll && post.pollOptions && (
                    <div className="p-2.5 rounded-xl bg-indigo-950/50 border border-indigo-500/30 space-y-1.5">
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="font-bold text-cyan-200 line-clamp-1">
                          📊 {post.pollQuestion || 'Live Poll'}
                        </span>
                        <span className="text-[10px] font-mono text-indigo-300 shrink-0">
                          {stats.totalVotes} votes
                        </span>
                      </div>

                      <div className="space-y-1">
                        {post.pollOptions.map((opt, idx) => {
                          const count = stats.pollCounts[idx] || 0;
                          const pct =
                            stats.totalVotes > 0
                              ? Math.round((count / stats.totalVotes) * 100)
                              : 0;
                          const selected = stats.userVoteIndex === idx;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                const res = await castPollVote(post, idx, opt);
                                if (res.ok) {
                                  showSuccess(`మీ ఓటు ("${opt}") నమోదైంది!`, 'Poll Vote');
                                }
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded-lg border text-[11px] relative overflow-hidden cursor-pointer transition ${
                                selected
                                  ? 'border-cyan-400 bg-cyan-950/60 text-white font-bold'
                                  : 'border-slate-700/80 bg-slate-900/90 hover:border-indigo-400 text-slate-200'
                              }`}
                            >
                              <div
                                className={`absolute inset-y-0 left-0 transition-all duration-300 ${
                                  selected ? 'bg-cyan-500/25' : 'bg-indigo-500/15'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                              <div className="relative z-10 flex items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5 truncate">
                                  {selected && <Check className="w-3 h-3 text-cyan-300 shrink-0" />}
                                  <span className="truncate">{opt}</span>
                                </span>
                                <span className="font-mono text-[10px] text-cyan-200 shrink-0">
                                  {pct}%
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Live Engagement Bar + Open Reader Footer */}
                <div className="pt-2 border-t border-slate-800/80 space-y-2">
                  <div className="flex items-center justify-between gap-1.5 flex-wrap">
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePostLike(post, !stats.userLiked);
                        }}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold border inline-flex items-center gap-1 cursor-pointer transition ${
                          stats.userLiked
                            ? 'bg-rose-600/30 border-rose-400 text-rose-200'
                            : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        <Heart
                          className={`w-3 h-3 ${
                            stats.userLiked ? 'fill-rose-400 text-rose-400' : 'text-rose-300'
                          }`}
                        />
                        <span>{stats.likesCount}</span>
                      </button>

                      {ALLOWED_REACTION_EMOJIS.map((emoji) => {
                        const count = stats.reactionCounts[emoji] || 0;
                        const active = stats.userReaction === emoji;
                        return (
                          <button
                            key={emoji}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPostReaction(post, emoji);
                            }}
                            className={`px-1.5 py-1 rounded-lg text-[10px] border cursor-pointer transition inline-flex items-center gap-0.5 ${
                              active
                                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                : 'bg-slate-900 hover:bg-slate-800 border-slate-800 text-slate-300'
                            }`}
                            title={`React ${emoji}`}
                          >
                            <span>{emoji}</span>
                            {count > 0 && <span className="font-mono">{count}</span>}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedPost(post)}
                      className="px-2 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <MessageSquare className="w-3 h-3" />
                      <span>{stats.comments.length} Comments</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-between text-[10px]">
                    <button
                      type="button"
                      onClick={() => setSelectedPost(post)}
                      className="text-indigo-400 font-bold hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>పూర్తి వివరాలు &amp; కామెంట్స్</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPost(post)}
                      className="text-amber-300 font-bold flex items-center gap-1 bg-amber-500/10 hover:bg-amber-500/20 px-2 py-0.5 rounded border border-amber-500/20 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3 text-amber-400" />
                      <span>వినండి</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Reading, Live Poll, Reactions & Comments Modal */}
      {selectedPost && (
        <BroadcastReaderModal
          post={selectedPost}
          onClose={() => setSelectedPost(null)}
        />
      )}
    </div>
  );
};
