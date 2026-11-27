import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { Bird, Captions, Check, CheckCircle2, List, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Settings, Volume2, VolumeX } from 'lucide-react';
import {
  SPEEDS, WatchTracker, chapterAt, clamp, formatSpeed, formatTime, hintFor, pct, skipTo, timeAtPointer,
  type IVAnswer, type IVCheckpoint, type IVContent, type IVProgress,
} from '../../lib/interactiveVideo';

export interface SavePayload { position: number; watched: [number, number][]; answers: Record<string, number> }

interface Props {
  content: IVContent;
  lessonId: string;
  initial: IVProgress | null;
  /** false for previews / not enrolled: the video still plays, nothing is saved. */
  tracking: boolean;
  onSave: (payload: SavePayload) => Promise<IVProgress | void>;
}

const SOUND_KEY = 'academy:video:sounds';
/** Other parts of the lesson page ask the player to open its next unanswered question with this event. */
export const OPEN_VIDEO_QUESTION = 'academy:open-video-question';

// Indoo's chirps in the browser: soft sine tones like the ones baked into the video (no noise).
function useChirp() {
  const [on, setOn] = useState(() => { try { return localStorage.getItem(SOUND_KEY) !== 'off'; } catch { return true; } });
  const ctx = useRef<AudioContext | null>(null);
  const chirp = useCallback((kind: 'curious' | 'happy' | 'oops') => {
    if (!on) return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx.current = ctx.current || new AC();
      const shapes: Record<string, [number, number][]> = { curious: [[940, 0], [1300, 0.16], [900, 0.3]], happy: [[1000, 0], [1560, 0.17]], oops: [[900, 0], [440, 0.34]] };
      const pts = shapes[kind], c = ctx.current, o = c.createOscillator(), g = c.createGain(), t0 = c.currentTime, end = pts[pts.length - 1][1] + 0.08;
      o.type = 'sine';
      pts.forEach(([f, t], i) => (i ? o.frequency.linearRampToValueAtTime(f, t0 + t) : o.frequency.setValueAtTime(f, t0)));
      g.gain.setValueAtTime(0.0001, t0); g.gain.linearRampToValueAtTime(0.1, t0 + 0.015); g.gain.linearRampToValueAtTime(0.0001, t0 + end);
      o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + end + 0.02);
    } catch { /* audio is a nicety; never break the lesson */ }
  }, [on]);
  const toggle = () => setOn(v => { const n = !v; try { localStorage.setItem(SOUND_KEY, n ? 'on' : 'off'); } catch { /* private mode */ } return n; });
  return { on, chirp, toggle };
}

function IndooFace({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 34 34" className={className} aria-hidden="true">
      <rect x="3" y="9" width="28" height="18" rx="9" fill="#e8f0fa" stroke="#9fb3cc" />
      <rect x="7" y="13" width="20" height="10" rx="5" fill="#0b1220" />
      <circle cx="13" cy="18" r="2.6" fill="#8fe3ff" /><circle cx="21" cy="18" r="2.6" fill="#8fe3ff" />
    </svg>
  );
}

// Control bar buttons: 40px targets on a navy bar, a focus ring that shows on it.
const BAR_BTN = 'inline-flex items-center justify-center gap-1.5 h-10 min-w-10 px-2 rounded-control text-white/85 hover:text-white hover:bg-white/10 focus-visible:outline-sky-400 transition-colors';
const MENU_PANEL = 'absolute bottom-full right-0 mb-2 max-h-80 overflow-y-auto rounded-card bg-slate-900 p-1.5 ring-1 ring-white/10 shadow-floating z-20';

/** A circular arrow with "10" inside it, the usual shape for a ten second skip. */
function SkipIcon({ dir }: { dir: -1 | 1 }) {
  const Icon = dir < 0 ? RotateCcw : RotateCw;
  return (
    <span className="relative inline-flex">
      <Icon className="w-[22px] h-[22px]" strokeWidth={1.5} aria-hidden="true" />
      <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center pt-px font-mono text-[8px] font-medium">10</span>
    </span>
  );
}

const CAPTIONS_KEY = 'academy:video:captions';
const SHORTCUTS: [string, string[]][] = [['Play', ['Space']], ['Mute', ['M']], ['Seek 5 s', ['←', '→']], ['Captions', ['C']], ['Seek 10 s', ['J', 'L']], ['Full screen', ['F']]];

export function InteractiveVideoPlayer({ content, lessonId, initial, tracking, onSave }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const tracker = useRef(new WatchTracker(initial?.watched || []));
  const lastT = useRef(0);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const answersRef = useRef<Record<string, IVAnswer>>(initial?.answers || {});
  const resumedRef = useRef(false);

  const [progress, setProgress] = useState<IVProgress | null>(initial);
  const [answers, setAnswers] = useState<Record<string, IVAnswer>>(initial?.answers || {});
  const [now, setNow] = useState(0);
  const [quiz, setQuiz] = useState<{ cp: IVCheckpoint; resume: boolean } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [menu, setMenu] = useState<'chapters' | 'settings' | null>(null);
  const [ccOn, setCcOn] = useState(() => { try { return localStorage.getItem(CAPTIONS_KEY) === 'on'; } catch { return false; } });
  const [chapterNote, setChapterNote] = useState<string | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const { on: soundsOn, chirp, toggle: toggleSounds } = useChirp();

  const dur = content.duration;
  const hasCaptions = !!content.captionsSrc;

  const save = useCallback(async () => {
    if (!tracking) return;
    if (savingRef.current) { pendingRef.current = true; return; }
    savingRef.current = true;
    try {
      const v = videoRef.current;
      const choices = Object.fromEntries(Object.entries(answersRef.current).map(([k, a]) => [k, a.choice]));
      const next = await onSave({ position: v?.currentTime ?? lastT.current, watched: tracker.current.snapshot(), answers: choices });
      if (next) setProgress(next);
    } catch { /* offline or rejected: the next save carries everything again */ }
    finally {
      savingRef.current = false;
      if (pendingRef.current) { pendingRef.current = false; void save(); }
    }
  }, [onSave, tracking]);

  // Keep the lesson's progress (and the Mark Complete gate) in step with what the server confirmed.
  useEffect(() => { if (initial) setProgress(initial); }, [initial]);

  useEffect(() => { if (resumedAt === null) return; const t = window.setTimeout(() => setResumedAt(null), 7000); return () => clearTimeout(t); }, [resumedAt]);

  // Resume where the student left off.
  const onLoaded = () => {
    const v = videoRef.current;
    const p = initial?.position ?? 0;
    if (!v || resumedRef.current || p < 3 || p > content.duration - 4) return;
    resumedRef.current = true;
    v.currentTime = p;
    setNow(p);
    setResumedAt(p);
  };

  // Watch tracking, question pauses, and the periodic save.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const tickMs = 200;
    const id = window.setInterval(() => {
      const t = v.currentTime, isPlaying = !v.paused && !v.seeking && !v.ended;
      tracker.current.tick(t, isPlaying);
      setNow(t);
      if (isPlaying && !quiz) {
        for (const cp of content.checkpoints) {
          if (!answersRef.current[cp.sceneId] && lastT.current < cp.pauseAt && t >= cp.pauseAt && t - cp.pauseAt < 1.5) { v.pause(); setQuiz({ cp, resume: true }); break; }
        }
      }
      lastT.current = t;
    }, tickMs);
    const saveId = window.setInterval(() => { if (!v.paused) void save(); }, 10000);
    const flush = () => { tracker.current.tick(v.currentTime, false); void save(); };
    v.addEventListener('pause', flush); v.addEventListener('ended', flush);
    window.addEventListener('pagehide', flush);
    return () => { clearInterval(id); clearInterval(saveId); v.removeEventListener('pause', flush); v.removeEventListener('ended', flush); window.removeEventListener('pagehide', flush); flush(); };
  }, [content, quiz, save]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // An open menu closes on any press outside it, and on Escape.
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.('[data-iv-menu]')) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [menu]);

  const toggleCaptions = () => setCcOn(v => { const n = !v; try { localStorage.setItem(CAPTIONS_KEY, n ? 'on' : 'off'); } catch { /* private mode */ } return n; });
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const apply = () => { for (const t of Array.from(v.textTracks)) t.mode = ccOn && hasCaptions ? 'showing' : 'disabled'; };
    apply();
    v.textTracks.addEventListener('addtrack', apply);
    return () => v.textTracks.removeEventListener('addtrack', apply);
  }, [ccOn, hasCaptions, content.captionsSrc]);

  const jump = (t: number) => { const v = videoRef.current; if (!v) return; v.currentTime = t; setNow(t); setHint(null); setMenu(null); void v.play().catch(() => undefined); };
  const seek = (t: number) => { const v = videoRef.current; if (!v) return; v.currentTime = clamp(t, 0, dur); setNow(v.currentTime); };
  const skip = (d: number) => seek(skipTo(videoRef.current?.currentTime ?? now, d, dur));
  const togglePlay = () => { const v = videoRef.current; if (!v) return; if (v.paused || v.ended) void v.play().catch(() => undefined); else v.pause(); };
  const toggleMute = () => { const v = videoRef.current; if (v) v.muted = !v.muted; };
  const setSpeed = (r: number) => { const v = videoRef.current; if (v) v.playbackRate = r; };
  const toggleFullscreen = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void stageRef.current?.requestFullscreen(); };
  const askIndoo = () => { setHint(hintFor(chapterAt(content.chapters, videoRef.current?.currentTime ?? 0))); chirp('curious'); };
  const answer = (cp: IVCheckpoint, choice: number) => {
    if (answersRef.current[cp.sceneId]) return;
    const a: IVAnswer = { choice, correct: choice === cp.answer };
    answersRef.current = { ...answersRef.current, [cp.sceneId]: a };
    setAnswers(answersRef.current);
    chirp(a.correct ? 'happy' : 'oops');
    void save();
  };
  const closeQuiz = () => { const resume = quiz?.resume; setQuiz(null); if (resume) void videoRef.current?.play().catch(() => undefined); };
  const openNextQuestion = useCallback(() => {
    const next = content.checkpoints.find(cp => !answersRef.current[cp.sceneId]);
    if (!next) return;
    videoRef.current?.pause();
    setQuiz({ cp: next, resume: false });
  }, [content.checkpoints]);

  // "Answer in the video" in the lesson's Check step lands here.
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent).detail?.lessonId === lessonId) openNextQuestion(); };
    window.addEventListener(OPEN_VIDEO_QUESTION, on);
    return () => window.removeEventListener(OPEN_VIDEO_QUESTION, on);
  }, [lessonId, openNextQuestion]);

  // Keyboard: only while the picture itself has focus, so it never fights typing or buttons.
  const onStageKey = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t !== e.currentTarget && t.tagName !== 'VIDEO') return;
    const k = e.key.toLowerCase();
    let handled = true;
    if (k === ' ' || k === 'k') togglePlay();
    else if (k === 'arrowleft') skip(-5);
    else if (k === 'arrowright') skip(5);
    else if (k === 'j') skip(-10);
    else if (k === 'l') skip(10);
    else if (k === 'm') toggleMute();
    else if (k === 'f') toggleFullscreen();
    else if (k === 'c' && hasCaptions) toggleCaptions();
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };

  // Scrubber: press or drag anywhere on the track; arrow keys when it has focus.
  const timeFromPointer = (e: React.PointerEvent) => {
    const r = trackRef.current?.getBoundingClientRect();
    return r ? timeAtPointer(e.clientX, r.left, r.width, dur) : 0;
  };
  const onTrackDown = (e: React.PointerEvent) => { draggingRef.current = true; e.currentTarget.setPointerCapture(e.pointerId); const t = timeFromPointer(e); seek(t); setHoverT(t); };
  const onTrackMove = (e: React.PointerEvent) => { const t = timeFromPointer(e); setHoverT(t); if (draggingRef.current) seek(t); };
  const onTrackUp = () => { draggingRef.current = false; };
  const onTrackKey = (e: React.KeyboardEvent) => {
    let handled = true;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') skip(-5);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') skip(5);
    else if (e.key === 'PageDown') skip(-30);
    else if (e.key === 'PageUp') skip(30);
    else if (e.key === 'Home') seek(0);
    else if (e.key === 'End') seek(dur);
    else handled = false;
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };

  const quizAnswer = quiz ? answers[quiz.cp.sceneId] : undefined;
  const quizRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (quiz) quizRef.current?.focus(); }, [quiz]);

  const watchedRanges = tracker.current.snapshot();
  const here = chapterAt(content.chapters, now);

  // A quiet cue when a new chapter begins, so a beginner always knows where they are.
  const shownChapter = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!playing || !here || shownChapter.current === here.id) return;
    shownChapter.current = here.id;
    setChapterNote(here.title);
    const t = window.setTimeout(() => setChapterNote(null), 3500);
    return () => clearTimeout(t);
  }, [playing, here?.id]);

  return (
    <div className="rounded-card overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div
        ref={stageRef} data-video-stage role="group" tabIndex={0} onKeyDown={onStageKey} aria-label={`${content.title}. Press space to play or pause.`}
        aria-keyshortcuts="Space K ArrowLeft ArrowRight J L M F C"
        className={`bg-black outline-offset-[-3px] ${fullscreen ? 'flex flex-col h-full w-full' : ''}`}
      >
        <div className={`relative bg-black ${fullscreen ? 'flex-1 min-h-0' : 'aspect-video'}`}>
          <video
            ref={videoRef} src={content.src} playsInline preload="metadata" className="w-full h-full object-contain"
            onLoadedMetadata={onLoaded} aria-label={content.title} onClick={togglePlay}
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
            onVolumeChange={e => setMuted(e.currentTarget.muted || e.currentTarget.volume === 0)}
            onRateChange={e => setRate(e.currentTarget.playbackRate)}
          >
            {content.captionsSrc && <track kind="captions" src={content.captionsSrc} srcLang="en" label="English" />}
          </video>
          {!playing && !quiz && (
            <button onClick={togglePlay} aria-label="Play video" className="absolute inset-0 m-auto h-16 w-16 rounded-full bg-slate-950/70 hover:bg-slate-950/85 ring-1 ring-white/20 text-white inline-flex items-center justify-center transition-colors focus-visible:outline-sky-400">
              <Play className="w-7 h-7 translate-x-0.5" fill="currentColor" aria-hidden="true" />
            </button>
          )}
          {resumedAt !== null && !quiz && (
            <button onClick={() => { jump(0); setResumedAt(null); }} className="absolute top-3 left-3 text-xs font-medium bg-slate-950/80 ring-1 ring-white/15 text-white rounded-full px-3 min-h-[36px] hover:bg-slate-950/90 focus-visible:outline-sky-400">
              Resumed at {formatTime(resumedAt)}. Start over
            </button>
          )}
          {chapterNote && playing && !quiz && resumedAt === null && (
            <p aria-hidden="true" className="pointer-events-none absolute top-3 left-3 max-w-[70%] truncate rounded-full bg-slate-950/70 ring-1 ring-white/15 px-3 py-1 text-xs text-white/90">{chapterNote}</p>
          )}
          {!tracking && !playing && !quiz && (
            <p className="pointer-events-none absolute top-3 left-3 rounded-full bg-slate-950/70 ring-1 ring-white/15 px-3 py-1 text-xs text-white/80">Preview: progress is not saved</p>
          )}
          {hint && !quiz && (
            <div role="status" className="absolute left-3 bottom-3 max-w-[min(26rem,85%)] bg-white text-slate-800 rounded-card shadow-floating p-3 flex gap-3 items-start text-sm">
              <IndooFace className="w-9 h-9 shrink-0" />
              <div className="min-w-0"><p className="text-xs font-medium text-slate-500 mb-0.5">Indoo says</p>{hint}</div>
              <button onClick={() => setHint(null)} aria-label="Close hint" className="text-slate-500 hover:text-slate-800 text-xl leading-none min-h-[44px] min-w-[44px] -mt-3 -mr-3">×</button>
            </div>
          )}
          {quiz && (
            <div className="absolute inset-0 bg-slate-950/80 flex p-3 sm:p-6 overflow-auto" role="dialog" aria-modal="true" aria-labelledby="iv-q">
              {/* m-auto centres the card when it fits and lets it scroll from its top edge when it does not */}
              <div className="m-auto bg-white dark:bg-slate-900 rounded-card p-4 sm:p-6 w-full max-w-lg shadow-floating">
                <p className="text-xs font-medium text-slate-500 mb-1">Quick check</p>
                <p id="iv-q" className="text-lg font-medium text-slate-900 dark:text-white mb-4">{quiz.cp.question}</p>
                <div className="space-y-2" role="group" aria-label="Answer options">
                  {quiz.cp.options.map((opt, i) => {
                    const picked = quizAnswer?.choice === i, right = !!quizAnswer && i === quiz.cp.answer;
                    const state = !quizAnswer ? 'border-slate-200 dark:border-slate-700 hover:border-indigo-500' : right ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/30' : picked ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/30' : 'border-slate-200 dark:border-slate-700 opacity-60';
                    return (
                      <button key={i} ref={i === 0 ? quizRef : undefined} disabled={!!quizAnswer} onClick={() => answer(quiz.cp, i)}
                        className={`w-full text-left flex items-center gap-3 rounded-control border px-3 py-2.5 min-h-[48px] transition-colors ${state}`}>
                        <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-sm font-medium text-white ${right ? 'bg-emerald-600' : picked ? 'bg-rose-600' : 'bg-indigo-600'}`}>{'ABCDEF'[i]}</span>
                        <span className="text-slate-800 dark:text-slate-100">{opt}</span>
                      </button>
                    );
                  })}
                </div>
                {quizAnswer && (
                  <div className="mt-4" aria-live="polite">
                    <p className={`text-sm font-medium ${quizAnswer.correct ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>{quizAnswer.correct ? 'Correct.' : 'Not quite. The right answer is highlighted.'}</p>
                    {quiz.cp.explanation && <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{quiz.cp.explanation}</p>}
                    <button onClick={closeQuiz} className="mt-3 px-4 min-h-[44px] rounded-control bg-indigo-600 hover:bg-indigo-700 text-white font-medium text-sm transition-colors">Continue</button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Control bar: sits under the picture, so it never covers captions or the watermark. One timeline on its top edge, one row of controls. */}
        <div className="relative bg-slate-950 text-white">
          <div
            ref={trackRef} role="slider" tabIndex={0} aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(now)}
            aria-valuetext={`${formatTime(now)} of ${formatTime(dur)}${here ? `, ${here.title}` : ''}`}
            onPointerDown={onTrackDown} onPointerMove={onTrackMove} onPointerUp={onTrackUp} onPointerCancel={onTrackUp}
            onPointerLeave={() => { if (!draggingRef.current) setHoverT(null); }} onKeyDown={onTrackKey}
            className="group relative h-5 flex items-center cursor-pointer touch-none select-none focus-visible:outline-sky-400"
          >
            <div className="relative w-full h-[3px] group-hover:h-[5px] group-focus-visible:h-[5px] transition-[height] duration-150 bg-white/20">
              {watchedRanges.map(([a, b], i) => (
                <span key={i} className="absolute inset-y-0 bg-white/30" style={{ left: `${pct(a, dur)}%`, width: `${pct(b, dur) - pct(a, dur)}%` }} />
              ))}
              <span className="absolute inset-y-0 left-0 bg-indigo-400" style={{ width: `${pct(now, dur)}%` }} />
              {content.chapters.slice(1).map(c => (
                <span key={c.id} aria-hidden="true" className="absolute inset-y-0 w-0.5 -ml-px bg-slate-950" style={{ left: `${pct(c.start, dur)}%` }} />
              ))}
              {content.checkpoints.map(cp => {
                const done = !!answers[cp.sceneId];
                return (
                  <span key={cp.sceneId} title={done ? 'Question answered' : 'Question here'} className={`absolute top-1/2 h-2.5 w-2.5 -ml-[5px] -mt-[5px] rotate-45 rounded-[2px] ring-2 ring-slate-950 ${done ? 'bg-emerald-400' : 'bg-amber-300'}`} style={{ left: `${pct(cp.pauseAt, dur)}%` }} />
                );
              })}
              <span aria-hidden="true" className="absolute top-1/2 h-3 w-3 -ml-1.5 -mt-1.5 rounded-full bg-white shadow scale-0 group-hover:scale-100 group-focus-visible:scale-100 transition-transform duration-150" style={{ left: `${pct(now, dur)}%` }} />
            </div>
            {hoverT !== null && (
              <div aria-hidden="true" className="absolute bottom-full mb-2 -translate-x-1/2 pointer-events-none whitespace-nowrap rounded-control bg-slate-900 ring-1 ring-white/10 px-2.5 py-1 text-xs" style={{ left: `${clamp(pct(hoverT, dur), 8, 92)}%` }}>
                <span className="font-mono tabular-nums">{formatTime(hoverT)}</span>{chapterAt(content.chapters, hoverT) ? <span className="text-white/60"> · {chapterAt(content.chapters, hoverT)!.title}</span> : null}
              </div>
            )}
          </div>

          <div className="h-11 px-2 sm:px-3 flex items-center gap-0.5">
            <button onClick={togglePlay} aria-label={playing ? 'Pause' : 'Play'} className={BAR_BTN}>
              {playing ? <Pause className="w-5 h-5" strokeWidth={1.5} fill="currentColor" aria-hidden="true" /> : <Play className="w-5 h-5" strokeWidth={1.5} fill="currentColor" aria-hidden="true" />}
            </button>
            <button onClick={() => skip(-10)} aria-label="Back 10 seconds" className={`${BAR_BTN} max-sm:hidden`}><SkipIcon dir={-1} /></button>
            <button onClick={() => skip(10)} aria-label="Forward 10 seconds" className={`${BAR_BTN} max-sm:hidden`}><SkipIcon dir={1} /></button>
            <p className="px-2 font-mono text-[13px] tabular-nums text-white/60 whitespace-nowrap"><span className="text-white">{formatTime(now)}</span> / {formatTime(dur)}</p>
            {progress?.completed && <span className="hidden sm:inline-flex items-center gap-1 pl-1 text-xs text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" /> Complete</span>}

            <div className="ml-auto flex items-center gap-0.5">
              {content.chapters.length > 1 && (
                <div className="relative" data-iv-menu>
                  <button onClick={() => setMenu(m => (m === 'chapters' ? null : 'chapters'))} aria-haspopup="menu" aria-expanded={menu === 'chapters'} aria-label={`Chapters. Now at ${here?.title ?? 'the start'}`} className={`${BAR_BTN} text-[13px]`}>
                    <List className="w-[18px] h-[18px]" strokeWidth={1.5} aria-hidden="true" />
                    <span className="hidden md:block max-w-[10rem] truncate">{here?.title ?? 'Chapters'}</span>
                  </button>
                  {menu === 'chapters' && (
                    <div role="menu" aria-label="Chapters" className={`${MENU_PANEL} w-80`}>
                      <p className="px-3 pt-1.5 pb-1 text-xs text-white/50">In this video</p>
                      {content.chapters.map((c, i) => {
                        const prev = content.chapters[i - 1];
                        const stop = c.station && c.station !== prev?.station ? content.stations.find(st => st.id === c.station)?.name : null;
                        const done = now >= c.end - 0.25, on = here?.id === c.id;
                        return (
                          <Fragment key={c.id}>
                            {stop && <p className="px-3 pt-2 pb-0.5 text-[11px] text-white/40">{stop}</p>}
                            <button role="menuitem" onClick={() => jump(c.start)} aria-current={on ? 'step' : undefined} aria-label={`Jump to ${c.title}${done && !on ? ', watched' : ''}`}
                              className={`w-full h-10 px-3 rounded-control flex items-center gap-3 text-left text-sm hover:bg-white/10 focus-visible:outline-sky-400 transition-colors ${on ? 'bg-white/10 text-white' : 'text-white/80'}`}>
                              <span className="w-4 shrink-0 flex justify-center" aria-hidden="true">
                                {done && !on ? <Check className="w-4 h-4 text-indigo-400" strokeWidth={1.5} /> : <span className={`h-2 w-2 rounded-full ${on ? 'bg-indigo-400' : 'ring-1 ring-inset ring-white/40'}`} />}
                              </span>
                              <span className="flex-1 truncate">{c.title}</span>
                              <span className="font-mono text-xs tabular-nums text-white/50">{formatTime(c.start)}</span>
                            </button>
                          </Fragment>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <button onClick={askIndoo} aria-label="Ask Indoo for a hint" title="Ask Indoo for a hint" className={`${BAR_BTN} text-[13px]`}>
                <IndooFace className="h-5 w-5" />
                <span className="hidden lg:block">Ask Indoo</span>
              </button>

              {hasCaptions && (
                <button onClick={toggleCaptions} aria-pressed={ccOn} aria-label="Captions" title="Captions (C)" className={`${BAR_BTN} ${ccOn ? '!text-indigo-400' : ''}`}>
                  <Captions className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />
                </button>
              )}

              <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} className={`${BAR_BTN} max-sm:hidden`}>
                {muted ? <VolumeX className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" /> : <Volume2 className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />}
              </button>

              <div className="relative" data-iv-menu>
                <button onClick={() => setMenu(m => (m === 'settings' ? null : 'settings'))} aria-haspopup="menu" aria-expanded={menu === 'settings'} aria-label={`Settings. Speed ${formatSpeed(rate)}`} className={`${BAR_BTN} text-[13px] tabular-nums`}>
                  <Settings className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />
                  {rate !== 1 && <span className="font-mono text-indigo-400">{formatSpeed(rate)}</span>}
                </button>
                {menu === 'settings' && (
                  <div role="menu" aria-label="Video settings" className={`${MENU_PANEL} w-72`}>
                    <p className="px-3 pt-1.5 pb-1 text-xs text-white/50">Speed</p>
                    <div className="px-1.5 pb-2 grid grid-cols-5 gap-1" role="group" aria-label="Playback speed">
                      {SPEEDS.map(sp => (
                        <button key={sp} onClick={() => setSpeed(sp)} aria-pressed={sp === rate} className={`h-8 rounded-lg font-mono text-[13px] tabular-nums transition-colors focus-visible:outline-sky-400 ${sp === rate ? 'bg-white text-slate-950' : 'text-white/80 hover:bg-white/10'}`}>
                          {formatSpeed(sp)}
                        </button>
                      ))}
                    </div>
                    <div className="border-t border-white/10 pt-1.5">
                      <button role="switch" aria-checked={soundsOn} onClick={toggleSounds} className="w-full h-10 px-3 rounded-control flex items-center gap-3 text-left text-sm text-white/90 hover:bg-white/10 focus-visible:outline-sky-400 transition-colors">
                        <Bird className="w-4 h-4 shrink-0 text-white/60" strokeWidth={1.5} aria-hidden="true" />
                        <span className="flex-1">Indoo's chirps</span>
                        <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${soundsOn ? 'bg-indigo-500' : 'bg-white/20'}`}>
                          <span className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${soundsOn ? 'translate-x-4' : ''}`} />
                        </span>
                      </button>
                    </div>
                    <div className="border-t border-white/10 mt-1.5 px-3 pt-2.5 pb-2">
                      <p className="text-xs text-white/50 mb-2">Keyboard</p>
                      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] text-white/80">
                        {SHORTCUTS.filter(([what]) => what !== 'Captions' || hasCaptions).map(([what, keys]) => (
                          <li key={what} className="flex items-center justify-between gap-3">
                            <span>{what}</span>
                            <span className="flex gap-1">{keys.map(k => <kbd key={k} className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-white/10 px-1.5 font-mono text-[11px] ring-1 ring-white/10">{k}</kbd>)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>

              <button onClick={toggleFullscreen} aria-label={fullscreen ? 'Exit full screen' : 'Full screen'} className={BAR_BTN}>
                {fullscreen ? <Minimize className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" /> : <Maximize className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
