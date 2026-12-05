import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Send, Star, Clock, CheckCircle2 } from 'lucide-react';
import { academyAPI } from '../../academy/api';
import { toast } from '../../lib/toast';
import { useVideoClock } from '../../lib/videoClock';
import { chapterAt, formatTime, type IVContent } from '../../lib/interactiveVideo';
import { FEEDBACK_CATEGORIES, MAX_FEEDBACK } from '../../../functions/api/admin/academy/_videoWorkflow';

const LABEL: Record<(typeof FEEDBACK_CATEGORIES)[number], { title: string; hint: string }> = {
  wrong: { title: 'Something is wrong', hint: 'A fact, an example or an answer that is not right' },
  unclear: { title: 'Hard to understand', hint: 'Too fast, too complicated or not explained' },
  typo: { title: 'Spelling or wording', hint: 'A typo or a sentence that reads oddly' },
  audio_video: { title: 'Sound or picture', hint: 'Audio, captions or the picture have a problem' },
  idea: { title: 'An idea', hint: 'Something that would make this lesson better' },
  love: { title: 'I liked this', hint: 'Tell us what worked, so we keep it' },
};

const STATUS: Record<string, string> = { new: 'Received', in_revision: 'Being improved', done: 'Fixed, thank you', dismissed: 'Seen' };

interface Item { id: string; category: string; message: string; status: string; video_time?: number | null; created_at: string }

/** "Tell us what to fix": the learner chooses what it is about, writes a few words, and the moment of the video they were watching is attached. */
export function LessonFeedback({ lessonId, contents }: { lessonId: string; /** The lesson's videos, so the chapter being watched can be named. */ contents: IVContent[] }) {
  const queryClient = useQueryClient();
  const clock = useVideoClock();
  const onThisLesson = clock.lessonId === lessonId && (clock.time > 0 || clock.playing);
  const content = contents.find(c => c.videoId === clock.videoId) || contents[0];
  const chapter = onThisLesson && content ? chapterAt(content.chapters, clock.time) : undefined;

  const [category, setCategory] = useState<keyof typeof LABEL | ''>('');
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState(0);
  const [attach, setAttach] = useState(true);

  const { data } = useQuery({ queryKey: ['feedback', lessonId], queryFn: () => academyAPI.feedback.list(lessonId) as Promise<{ feedback: Item[] }>, enabled: !!lessonId });
  const send = useMutation({
    mutationFn: () => academyAPI.feedback.create({
      lessonId, category, message: message.trim(), ...(rating ? { rating } : {}),
      ...(attach && onThisLesson ? { videoTime: clock.time, ...(clock.videoId ? { videoId: clock.videoId } : {}), ...(chapter?.id ? { chapterId: chapter.id } : {}) } : {}),
    }),
    onSuccess: () => { setMessage(''); setCategory(''); setRating(0); queryClient.invalidateQueries({ queryKey: ['feedback', lessonId] }); toast.success('Thank you', 'Your feedback reached the course team.'); },
    onError: (e: any) => toast.error('Could not send', e?.message || 'Please try again in a moment.'),
  });
  const ready = !!category && message.trim().length > 0 && !send.isPending;

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 pt-4 pb-3 pr-12 border-b border-slate-200 dark:border-slate-800">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Help us improve this lesson</h2>
        <p className="mt-0.5 text-xs text-slate-500">Your feedback goes straight to the people who write the course. We use it to fix and improve the lesson.</p>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        <fieldset>
          <legend className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">What is it about?</legend>
          <div className="grid grid-cols-2 gap-2">
            {FEEDBACK_CATEGORIES.map(k => (
              <button key={k} type="button" onClick={() => setCategory(k)} aria-pressed={category === k}
                className={`text-left rounded-lg border px-3 py-2 min-h-[44px] transition-colors ${category === k ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40' : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'}`}>
                <span className="block text-[13px] font-medium text-slate-900 dark:text-white">{LABEL[k].title}</span>
                <span className="block text-[11px] leading-snug text-slate-500">{LABEL[k].hint}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div>
          <label htmlFor="fb-message" className="text-xs font-medium text-slate-700 dark:text-slate-300">What did you notice?</label>
          <textarea id="fb-message" value={message} onChange={e => setMessage(e.target.value)} maxLength={MAX_FEEDBACK} rows={5}
            placeholder="For example: in the third step the example does not match what is said."
            className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-600" />
          <p className="mt-0.5 text-right text-[11px] text-slate-400 tabular-nums">{message.length} / {MAX_FEEDBACK}</p>
        </div>

        {onThisLesson && (
          <label className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input type="checkbox" checked={attach} onChange={e => setAttach(e.target.checked)} className="mt-0.5" />
            <span className="min-w-0"><span className="flex items-center gap-1 font-medium"><Clock className="w-3.5 h-3.5" aria-hidden="true" /> Attach the moment I am watching: {formatTime(clock.time)}</span>{chapter && <span className="block truncate text-slate-500">in “{chapter.title}”</span>}</span>
          </label>
        )}

        <div>
          <p className="text-xs font-medium text-slate-700 dark:text-slate-300">How is this lesson overall? <span className="font-normal text-slate-400">(optional)</span></p>
          <div className="mt-1 flex gap-1" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map(n => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => setRating(rating === n ? 0 : n)} className="p-1">
                <Star className={`w-6 h-6 ${n <= rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>

        <button type="button" onClick={() => send.mutate()} disabled={!ready} className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-50">
          {send.isPending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />} Send feedback
        </button>

        {!!data?.feedback?.length && (
          <div>
            <h3 className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">What you sent before</h3>
            <ul className="space-y-1.5">
              {data.feedback.map(f => (
                <li key={f.id} className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs">
                  <p className="text-slate-700 dark:text-slate-200 line-clamp-3">{f.message}</p>
                  <p className="mt-1 flex items-center gap-1 text-slate-500">{f.status === 'done' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />}{LABEL[f.category as keyof typeof LABEL]?.title || f.category} · {STATUS[f.status] || f.status}{f.video_time != null ? ` · ${formatTime(f.video_time)}` : ''}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
