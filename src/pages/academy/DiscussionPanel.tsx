import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { academyAPI } from '../../academy/api';
import { useAcademy } from '../../academy/context';
import { HapticButton } from '../../components/HapticButton';
import { toast } from '../../lib/toast';
import { Loader2, Send, MessageCircle, ShieldCheck, ArrowBigUp, Reply, Award, Play, X, Clock } from 'lucide-react';
import { formatTime } from '../../lib/interactiveVideo';
import { useVideoClock, requestSeek } from '../../lib/videoClock';
import { nearMoment, orderThreads, type ThreadOrder } from '../../../functions/api/academy/_discussions';

interface Discussion {
  id: string;
  parent_id: string | null;
  message: string;
  created_at: string;
  user_id: string;
  user_name: string;
  user_role: string;
  upvote_count: number;
  upvoted_by_me: number | boolean;
  is_best_answer: number | boolean;
  /** Seconds into the lesson video this post is about, if it is tied to a moment. */
  video_time?: number | null;
  video_id?: string | null;
}

/** Set when the learner chose "Ask in Q&A" in the player: the moment to attach. `nonce` changes each time so asking twice works. */
export interface AskMoment { time: number; videoId?: string | null; nonce: number }

export function DiscussionPanel({ lessonId, hasVideo = false, ask = null }: { lessonId: string; /** The lesson has a video, so a question can be tied to a moment in it. */ hasVideo?: boolean; ask?: AskMoment | null }) {
  const queryClient = useQueryClient();
  const { user } = useAcademy();
  const [message, setMessage] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  // The moment this question is about (optional). The clock is where the video is right now.
  const clock = useVideoClock();
  const onThisLesson = clock.lessonId === lessonId;
  const [attach, setAttach] = useState<{ time: number; videoId: string | null } | null>(null);
  const [order, setOrder] = useState<ThreadOrder>('newest');
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!ask) return;
    setAttach({ time: ask.time, videoId: ask.videoId ?? null });
    composerRef.current?.focus();
  }, [ask?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data, isLoading } = useQuery({
    queryKey: ['discussions', lessonId],
    queryFn: () => academyAPI.discussions.list(lessonId) as Promise<{ discussions: Discussion[] }>,
    enabled: !!lessonId,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['discussions', lessonId] });

  const postMutation = useMutation({
    mutationFn: () => academyAPI.discussions.create(lessonId, message, undefined, attach ? { videoTime: attach.time, ...(attach.videoId ? { videoId: attach.videoId } : {}) } : undefined),
    onSuccess: () => { setMessage(''); setAttach(null); invalidate(); },
    onError: (err: any) => toast.error(err.message),
  });

  const replyMutation = useMutation({
    mutationFn: (parentId: string) => academyAPI.discussions.create(lessonId, replyText, parentId),
    onSuccess: () => { setReplyText(''); setReplyingTo(null); invalidate(); },
    onError: (err: any) => toast.error(err.message),
  });

  const upvoteMutation = useMutation({
    mutationFn: (discussionId: string) => academyAPI.discussions.upvote(discussionId),
    onSuccess: invalidate,
    onError: (err: any) => toast.error(err.message),
  });

  const bestAnswerMutation = useMutation({
    mutationFn: (discussionId: string) => academyAPI.discussions.markBestAnswer(discussionId),
    onSuccess: invalidate,
    onError: (err: any) => toast.error(err.message),
  });

  const discussions = data?.discussions || [];
  const allThreads = discussions.filter(d => !d.parent_id);
  const threads = useMemo(() => orderThreads(allThreads, order), [allThreads.length, order, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const timedCount = allThreads.filter(t => t.video_time !== null && t.video_time !== undefined).length;
  const nearIds = useMemo(() => new Set(onThisLesson ? nearMoment(allThreads, clock.time).map(t => t.id) : []), [data, onThisLesson, Math.floor(clock.time / 5)]); // eslint-disable-line react-hooks/exhaustive-deps
  const repliesByParent = new Map<string, Discussion[]>();
  for (const d of discussions) {
    if (d.parent_id) {
      if (!repliesByParent.has(d.parent_id)) repliesByParent.set(d.parent_id, []);
      repliesByParent.get(d.parent_id)!.push(d);
    }
  }

  const isInstructor = user?.role === 'admin' || user?.role === 'superadmin';

  const renderPost = (d: Discussion, isReply: boolean) => (
    <div key={d.id} className={`rounded-lg p-3 border ${d.is_best_answer ? 'bg-emerald-50 dark:bg-emerald-900/10 border-emerald-300 dark:border-emerald-800' : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'}`}>
      <div className="flex items-center gap-2 mb-1.5">
        <div className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-medium text-[11px] shrink-0">
          {d.user_name?.charAt(0) || '?'}
        </div>
        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{d.user_name}</span>
        {(d.user_role === 'admin' || d.user_role === 'superadmin') && (
          <span className="flex items-center gap-0.5 text-[11px] font-semibold text-slate-500"><ShieldCheck className="w-3 h-3" /> Instructor</span>
        )}
        {!!d.is_best_answer && (
          <span className="flex items-center gap-0.5 text-[11px] font-semibold text-emerald-600"><Award className="w-3 h-3" /> Best Answer</span>
        )}
        <span className="text-[11px] text-slate-400 ml-auto">{new Date(d.created_at).toLocaleDateString()}</span>
      </div>
      {hasVideo && !isReply && d.video_time !== null && d.video_time !== undefined && (
        <button onClick={() => requestSeek({ lessonId, time: d.video_time!, videoId: d.video_id })} aria-label={`Play the video from ${formatTime(d.video_time)}`}
          className="mb-1.5 inline-flex min-h-[32px] items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 font-mono text-xs tabular-nums text-indigo-700 transition-colors hover:bg-indigo-100 dark:bg-indigo-400/15 dark:text-indigo-200 dark:hover:bg-indigo-400/25">
          <Play className="h-3 w-3" fill="currentColor" aria-hidden="true" />{formatTime(d.video_time)}
          {nearIds.has(d.id) && <span className="font-sans text-[11px] text-emerald-700 dark:text-emerald-300">near now</span>}
        </button>
      )}
      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed whitespace-pre-wrap">{d.message}</p>
      <div className="flex items-center gap-3 mt-2">
        <button
          onClick={() => upvoteMutation.mutate(d.id)}
          disabled={upvoteMutation.isPending}
          className={`flex items-center gap-1 text-xs font-medium transition-colors ${d.upvoted_by_me ? 'text-indigo-600' : 'text-slate-400 hover:text-indigo-600'}`}
        >
          <ArrowBigUp className="w-3.5 h-3.5" /> {d.upvote_count || 0}
        </button>
        {!isReply && (
          <button
            onClick={() => { setReplyingTo(replyingTo === d.id ? null : d.id); setReplyText(''); }}
            className="flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-indigo-600 transition-colors"
          >
            <Reply className="w-3.5 h-3.5" /> Reply
          </button>
        )}
        {isReply && isInstructor && (
          <button
            onClick={() => bestAnswerMutation.mutate(d.id)}
            disabled={bestAnswerMutation.isPending}
            className={`flex items-center gap-1 text-xs font-medium transition-colors ${d.is_best_answer ? 'text-emerald-600' : 'text-slate-400 hover:text-emerald-600'}`}
          >
            <Award className="w-3.5 h-3.5" /> {d.is_best_answer ? 'Unmark' : 'Mark Best Answer'}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
        <MessageCircle className="w-4 h-4 text-slate-500" />
        <div>
          <h4 className="font-medium text-sm text-slate-900 dark:text-white">Lesson Q&amp;A</h4>
          <p className="text-xs text-slate-500">Visible to all learners in this course</p>
        </div>
      </div>
      {timedCount > 0 && (
        <div role="group" aria-label="Order questions" className="flex items-center gap-1 border-b border-slate-200 px-4 py-2 dark:border-slate-800">
          {([['newest', 'Newest first'], ['time', 'By video time']] as const).map(([k, label]) => (
            <button key={k} onClick={() => setOrder(k)} aria-pressed={order === k}
              className={`min-h-[36px] rounded-control px-3 text-xs font-medium transition-colors ${order === k ? 'bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-white' : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'}`}>{label}</button>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {isLoading && <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-slate-500" /></div>}
        {!isLoading && threads.length === 0 && (
          <p className="text-sm text-slate-500 text-center py-8">No questions yet.{hasVideo ? ' Pause the video where you are stuck and ask about that moment.' : ''}</p>
        )}
        {threads.map(thread => (
          <div key={thread.id} className="space-y-2">
            {renderPost(thread, false)}
            {(repliesByParent.get(thread.id) || []).length > 0 && (
              <div className="pl-6 space-y-2 border-l-2 border-slate-200 dark:border-slate-700 ml-3">
                {repliesByParent.get(thread.id)!.map(reply => renderPost(reply, true))}
              </div>
            )}
            {replyingTo === thread.id && (
              <div className="pl-6 ml-3 flex gap-2">
                <textarea
                  autoFocus
                  value={replyText}
                  onChange={e => setReplyText(e.target.value)}
                  placeholder="Write a reply..."
                  rows={2}
                  className="flex-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:border-indigo-500"
                />
                <HapticButton
                  onClick={() => replyText.trim() && replyMutation.mutate(thread.id)}
                  aria-label="Send reply"
                  disabled={!replyText.trim() || replyMutation.isPending}
                  className="px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white shrink-0 transition-colors"
                >
                  {replyMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                </HapticButton>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="p-4 border-t border-slate-200 dark:border-slate-800">
        {hasVideo && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
            {attach ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 py-1 pl-2.5 pr-1 font-mono tabular-nums text-indigo-700 dark:bg-indigo-400/15 dark:text-indigo-200"><Clock className="h-3 w-3" aria-hidden="true" />About {formatTime(attach.time)}
                  <button onClick={() => setAttach(null)} aria-label="Remove the video time" className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-indigo-100 dark:hover:bg-indigo-400/25"><X className="h-3 w-3" aria-hidden="true" /></button>
                </span>
                {onThisLesson && <button onClick={() => setAttach({ time: clock.time, videoId: clock.videoId })} className="min-h-[32px] rounded-control px-2 text-slate-600 underline-offset-2 hover:underline dark:text-slate-400">Use where the video is now ({formatTime(clock.time)})</button>}
              </>
            ) : onThisLesson ? (
              <button onClick={() => setAttach({ time: clock.time, videoId: clock.videoId })} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-control border border-slate-200 px-3 font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />Ask about {formatTime(clock.time)} in the video
              </button>
            ) : <span className="text-slate-500">Play the video to tie a question to a moment.</span>}
          </div>
        )}
        <div className="flex gap-2">
          <textarea
            ref={composerRef}
            value={message}
            onChange={e => setMessage(e.target.value)}
            placeholder="Ask a question about this lesson..." aria-label="Your question. Visible to all learners in this course."
            rows={2}
            className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:border-indigo-500"
          />
          <HapticButton
            onClick={() => message.trim() && postMutation.mutate()}
            aria-label="Send question"
            disabled={!message.trim() || postMutation.isPending}
            className="px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white shrink-0 transition-colors"
          >
            {postMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </HapticButton>
        </div>
      </div>
    </div>
  );
}
