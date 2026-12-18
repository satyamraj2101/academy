import { CheckpointHint } from '../studyAids/StudyAidParts';
import type { StudyAids } from '../../lib/studyAids';
import { VideoButtonsOverlay } from './VideoButtons';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bird, BookOpen, Captions, Languages, MessageCircle, Minus, Plus, Check, CheckCircle2, ChevronLeft, ChevronRight, HelpCircle, List, Lock, Maximize, Minimize, Pause, Play, RotateCcw, RotateCw, Settings, Volume2, VolumeX, X } from 'lucide-react';
import {
  SPEEDS, WatchTracker, captionAt, chapterAt, clamp, formatSpeed, formatTime, hintFor, pct, posterOf, skipTo, timeAtPointer,
  type IVAnswer, type IVCheckpoint, type IVContent, type IVProgress,
} from '../../lib/interactiveVideo';
import { ASK_IN_QA, PLAYER_COMMAND, SEEK_VIDEO, clearVideoClock, setVideoClock, type PlayerCommand } from '../../lib/videoClock';
import { loadSpeed, saveSpeed } from '../../lib/playerPrefs';
import { CAPTION_STEPS, updateReadingPrefs, useReadingPrefs } from '../../lib/readingPrefs';
import { languageName, parseCaptionFile, pickTrack, trackChoices } from '../../lib/captionTracks';

export interface SavePayload { position: number; watched: [number, number][]; answers: Record<string, number> }

interface Props {
  content: IVContent;
  lessonId: string;
  /** Approved AI hints for the checkpoints. Absent or empty: no "Need a hint?". */
  studyAids?: StudyAids;
  initial: IVProgress | null;
  /** false for previews / not enrolled: the video still plays, nothing is saved. */
  tracking: boolean;
  onSave: (payload: SavePayload) => Promise<IVProgress | void>;
  /** Opens the next lesson. When given, the end card offers it. */
  onNext?: () => void;
  /** Why the next lesson is still closed (what is left to do). While set, the end card explains this instead of offering the next lesson. */
  nextLocked?: string;
  /** false for a visitor who has not enrolled (a free preview): only then is an enroll button shown (B6). */
  enrolled?: boolean;
  /** Where an enroll button goes. */
  enrollUrl?: string;
  /** Takes the student to the lesson's list of what is still open. */
  onShowChecklist?: () => void;
}

const SOUND_KEY = 'academy:video:sounds';
/** Other parts of the lesson page ask the player to open its next unanswered question with this event. */
export const OPEN_VIDEO_QUESTION = 'academy:open-video-question';

// Indoo AI's chirps in the browser: soft sine tones like the ones baked into the video (no noise).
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
const BAR_BTN = 'inline-flex items-center justify-center gap-1.5 h-11 min-w-11 px-2 rounded-control text-white/85 hover:text-white hover:bg-white/10 focus-visible:outline-sky-400 transition-colors';
// On a wide picture the menu opens above the control bar; on a phone the picture is too short for it, so it becomes a sheet above the bottom of the screen.
const MENU_PANEL = 'absolute bottom-full right-0 mb-2 w-80 max-h-[26rem] overflow-y-auto rounded-card bg-slate-900 p-1.5 ring-1 ring-white/10 shadow-floating z-20 @max-2xl:fixed @max-2xl:inset-x-3 @max-2xl:bottom-20 @max-2xl:right-auto @max-2xl:mb-0 @max-2xl:w-auto @max-2xl:max-h-[65vh]';
const OVER_PILL = 'rounded-full bg-slate-950/70 ring-1 ring-white/15 text-xs text-white/90';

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

const SHORTCUTS: [string, string[]][] = [['Play', ['Space']], ['Mute', ['M']], ['Captions', ['C']], ['Seek 5 s', ['←', '→']], ['Full screen', ['F']], ['Seek 10 s', ['J', 'L']], ['Key terms', ['T']]];

type Side = { open: boolean; pinned: boolean; tab: 'chapters' | 'terms' };

export function InteractiveVideoPlayer({ content, lessonId, studyAids, initial, tracking, onSave, onNext, nextLocked, onShowChecklist, enrolled = true, enrollUrl }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const sideListRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const tracker = useRef(new WatchTracker(initial?.watched || []));
  const lastT = useRef(0);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const answersRef = useRef<Record<string, IVAnswer>>(initial?.answers || {});
  const resumedRef = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);

  const [progress, setProgress] = useState<IVProgress | null>(initial);
  const [answers, setAnswers] = useState<Record<string, IVAnswer>>(initial?.answers || {});
  const [now, setNow] = useState(0);
  const [quiz, setQuiz] = useState<{ cp: IVCheckpoint; resume: boolean } | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [resumedAt, setResumedAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [userMuted, setUserMuted] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [rate, setRate] = useState(() => loadSpeed());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ccOpen, setCcOpen] = useState(false);
  // Captions are drawn into the picture. The button switches to a copy of the same video without them, and back, at the same moment.
  // Captions: new videos carry what is said as timed text and the player draws it (one video file, the button shows or hides it).
  // Older videos made a second copy without captions in the picture; the button still swaps to that copy for them.
  const overlayCaptions = !!(content.captions?.length || content.captionTracks?.length);
  const canToggleCaptions = overlayCaptions || !!content.srcPlain;
  const [captionsOn, setCaptionsOn] = useState(() => { try { return localStorage.getItem('iv-captions') !== 'off'; } catch { return true; } });
  const swapRef = useRef<{ t: number; play: boolean } | null>(null);
  // Caption language and size are the learner's own and are remembered. A language the video does not have falls back to its default track.
  const prefs = useReadingPrefs();
  const choices = useMemo(() => trackChoices(languageName(content.captionsLang || 'en'), content.captionTracks), [content.captionTracks, content.captionsLang]);
  const track = pickTrack(choices, prefs.captionLang);
  const [loadedTracks, setLoadedTracks] = useState<Record<string, IVContent['captions']>>({});
  const [trackFailed, setTrackFailed] = useState<string | null>(null);
  useEffect(() => {
    if (track.isDefault || !track.src || loadedTracks[track.lang!]) return;
    let alive = true;
    fetch(track.src).then(r => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).then(text => {
      const cues = parseCaptionFile(text);
      if (!alive) return;
      if (cues) { setLoadedTracks(m => ({ ...m, [track.lang!]: cues })); setTrackFailed(null); } else setTrackFailed(track.lang);
    }).catch(() => { if (alive) setTrackFailed(track.lang); });
    return () => { alive = false; };
  }, [track.lang, track.src, track.isDefault]); // eslint-disable-line react-hooks/exhaustive-deps
  // Spoken language: another audio file can replace the video's own sound. It plays in step with the picture (see the tick below).
  const audioChoices = useMemo(() => trackChoices(languageName(content.audioLang || 'en'), content.audioTracks), [content.audioTracks, content.audioLang]);
  const audioTrack = pickTrack(audioChoices, prefs.audioLang);
  const altAudio = audioTrack.isDefault ? null : audioTrack;
  const muted = userMuted || prefs.volume === 0;
  useEffect(() => {
    const v = videoRef.current, a = audioRef.current;
    if (v) { v.volume = prefs.volume / 100; v.muted = userMuted || !!altAudio; }
    if (a) { a.volume = prefs.volume / 100; a.muted = userMuted; }
  }, [prefs.volume, userMuted, altAudio?.lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const activeCaptions = track.isDefault ? content.captions : loadedTracks[track.lang!] || content.captions;
  const captionScale = CAPTION_STEPS[prefs.captionStep] ?? 1;
  const activeSrc = !overlayCaptions && canToggleCaptions && !captionsOn ? content.srcPlain! : content.src;
  const [side, setSide] = useState<Side>({ open: false, pinned: false, tab: 'chapters' });
  const [ended, setEnded] = useState(false);
  const [chapterNote, setChapterNote] = useState<{ title: string; terms: number } | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const { on: soundsOn, chirp, toggle: toggleSounds } = useChirp();

  const dur = content.duration;
  // The key terms every scene teaches, for the "Key terms" tab. Captions are part of the picture, and there is deliberately no transcript.
  const allTerms = useMemo(() => content.chapters.flatMap(c => (c.terms || []).map(t => ({ ...t, chapter: c }))), [content.chapters]);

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
    if (v) v.playbackRate = rate; // the speed the learner chose last time, on every lesson
    if (v && swapRef.current) { // the captions button swapped the file: carry on from the same moment, at the same speed
      const { t, play } = swapRef.current; swapRef.current = null;
      v.currentTime = t; if (play) void v.play().catch(() => undefined);
      return;
    }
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
      setVideoClock({ lessonId, videoId: content.videoId, time: t, playing: isPlaying });
      const a = audioRef.current;
      if (a) { // the other language follows the picture
        if (a.playbackRate !== v.playbackRate) a.playbackRate = v.playbackRate;
        if (Math.abs(a.currentTime - t) > 0.35) a.currentTime = t;
        if (isPlaying && a.paused) void a.play().catch(() => undefined);
        else if (!isPlaying && !a.paused) a.pause();
      }
      if (isPlaying && !quiz) {
        for (const cp of content.checkpoints) {
          if (!answersRef.current[cp.sceneId] && lastT.current < cp.pauseAt && t >= cp.pauseAt && t - cp.pauseAt < 1.5) { v.pause(); setQuiz({ cp, resume: true }); break; }
        }
      }
      lastT.current = t;
    }, tickMs);
    const saveId = window.setInterval(() => { if (!v.paused) void save(); }, 10000);
    const flush = () => { tracker.current.tick(v.currentTime, false); void save(); };
    const onSeek = () => tracker.current.seek();
    v.addEventListener('pause', flush); v.addEventListener('ended', flush); v.addEventListener('seeking', onSeek);
    window.addEventListener('pagehide', flush);
    return () => { clearVideoClock(lessonId); clearInterval(id); clearInterval(saveId); v.removeEventListener('pause', flush); v.removeEventListener('ended', flush); v.removeEventListener('seeking', onSeek); window.removeEventListener('pagehide', flush); flush(); };
  }, [content, quiz, save]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  // The settings panel closes on any press outside it, and on Escape.
  useEffect(() => {
    if (!settingsOpen && !ccOpen) return;
    const closeAll = () => { setSettingsOpen(false); setCcOpen(false); };
    const close = (e: Event) => { if (!(e.target as HTMLElement).closest?.('[data-iv-menu]')) closeAll(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAll(); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [settingsOpen, ccOpen]);

  // The chapters and key terms sidebar: it slides in when the pointer touches the right edge, and stays when it is opened on purpose.
  const peekSide = () => { window.clearTimeout(closeTimer.current); setSide(s => (s.open ? s : { ...s, open: true })); };
  const leaveSide = () => { if (side.pinned) return; closeTimer.current = window.setTimeout(() => setSide(s => (s.pinned ? s : { ...s, open: false })), 350); };
  const toggleSide = (tab?: Side['tab']) => setSide(s => (s.open && s.pinned && (!tab || tab === s.tab) ? { ...s, open: false, pinned: false } : { open: true, pinned: true, tab: tab && (tab !== 'terms' || allTerms.length) ? tab : s.tab }));
  const closeSide = () => { window.clearTimeout(closeTimer.current); setSide(s => ({ ...s, open: false, pinned: false })); };

  const jump = (t: number) => { const v = videoRef.current; if (!v) return; v.currentTime = t; setNow(t); setHint(null); setEnded(false); setSettingsOpen(false); setCcOpen(false); void v.play().catch(() => undefined); };
  const seek = (t: number) => { const v = videoRef.current; if (!v) return; v.currentTime = clamp(t, 0, dur); setNow(v.currentTime); if (t < dur - 0.5) setEnded(false); };
  const skip = (d: number) => seek(skipTo(videoRef.current?.currentTime ?? now, d, dur));
  const togglePlay = () => { const v = videoRef.current; if (!v) return; if (v.paused || v.ended) void v.play().catch(() => undefined); else v.pause(); };
  const toggleMute = () => setUserMuted(m => !m);
  const toggleCaptions = () => {
    const v = videoRef.current;
    if (!v || !canToggleCaptions) return;
    if (!overlayCaptions) swapRef.current = { t: v.currentTime, play: !v.paused && !v.ended };
    const next = !captionsOn;
    setCaptionsOn(next);
    try { localStorage.setItem('iv-captions', next ? 'on' : 'off'); } catch { /* the choice just is not remembered */ }
  };
  const setSpeed = (r: number) => { const v = videoRef.current; if (v) v.playbackRate = r; saveSpeed(r); };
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
  // The video holds a few silent seconds for thinking. Once the student has answered there is nothing left to wait for, so playback goes straight to the answer.
  const closeQuiz = () => {
    const resume = quiz?.resume, cp = quiz?.cp, v = videoRef.current;
    setQuiz(null);
    if (!resume || !v) return;
    if (cp && cp.revealAt > v.currentTime && cp.revealAt < dur) { v.currentTime = cp.revealAt; lastT.current = cp.revealAt; setNow(cp.revealAt); }
    void v.play().catch(() => undefined);
  };
  // "Watch this part again": back to the start of the chapter the question is about, and the question comes round again.
  const rewatch = () => { if (!quiz) return; const from = chapterAt(content.chapters, Math.max(0, quiz.cp.pauseAt - 0.5))?.start ?? 0; setQuiz(null); jump(from); };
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

  // The page's keyboard shortcuts (space, arrows) when focus is not on the picture itself.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<PlayerCommand>).detail;
      if (!d || d.lessonId !== lessonId || quiz) return;
      if (d.cmd === 'toggle') togglePlay(); else if (d.cmd === 'skip') skip(d.seconds);
    };
    window.addEventListener(PLAYER_COMMAND, on);
    return () => window.removeEventListener(PLAYER_COMMAND, on);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // A timestamp clicked in the Q&A panel: jump there and play, and bring the picture into view.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (d.lessonId !== lessonId || (d.videoId && d.videoId !== content.videoId) || !Number.isFinite(d.time)) return;
      jump(clamp(d.time, 0, dur));
      stageRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    };
    window.addEventListener(SEEK_VIDEO, on);
    return () => window.removeEventListener(SEEK_VIDEO, on);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Ask in Q&A at the moment the picture is on. The page opens the panel with the time attached.
  const askInQa = () => {
    const t = videoRef.current?.currentTime ?? now;
    window.dispatchEvent(new CustomEvent(ASK_IN_QA, { detail: { lessonId, videoId: content.videoId, time: t } }));
    setQaNudge(false);
  };
  // A gentle nudge: if the learner pauses for a while, offer to ask about this very moment. Once per visit, easy to dismiss.
  const [qaNudge, setQaNudge] = useState(false);
  const nudgedRef = useRef(false);
  useEffect(() => {
    if (playing || quiz || ended || nudgedRef.current || now < 3) return;
    const t = window.setTimeout(() => { nudgedRef.current = true; setQaNudge(true); }, 9000);
    return () => clearTimeout(t);
  }, [playing, quiz, ended, now < 3]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (playing || quiz) setQaNudge(false); }, [playing, quiz]);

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
    else if (k === 'c' && canToggleCaptions) toggleCaptions();
    else if (k === 'f') toggleFullscreen();
    else if (k === 't' && allTerms.length) toggleSide('terms');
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
  const quizNumber = quiz ? content.checkpoints.findIndex(c => c.sceneId === quiz.cp.sceneId) + 1 : 0;
  const quizRef = useRef<HTMLButtonElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const rewatchRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (quiz) { quizRef.current?.focus(); closeSide(); } }, [quiz]); // a question has the picture to itself
  // After a right answer the next step is Continue; after a wrong one it is to watch that part again.
  useEffect(() => { if (quizAnswer) (quizAnswer.correct ? continueRef : rewatchRef).current?.focus(); }, [quizAnswer]);
  // A to F, or 1 to 6, picks an option: the question can be answered without leaving the keyboard.
  const onQuizKey = (e: React.KeyboardEvent) => {
    if (!quiz || quizAnswer || e.ctrlKey || e.metaKey || e.altKey) return;
    const i = 'abcdef'.indexOf(e.key.toLowerCase()) >= 0 && e.key.length === 1 ? 'abcdef'.indexOf(e.key.toLowerCase()) : Number(e.key) - 1;
    if (Number.isInteger(i) && i >= 0 && i < quiz.cp.options.length) { e.preventDefault(); answer(quiz.cp, i); }
  };

  const watchedRanges = tracker.current.snapshot();
  const here = chapterAt(content.chapters, now);
  const termsHere = here?.terms || [];

  // A quiet cue when a new chapter begins, so a beginner always knows where they are, and how many key terms it brings.
  const shownChapter = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!playing || !here || shownChapter.current === here.id) return;
    shownChapter.current = here.id;
    setChapterNote({ title: `${content.chapters.indexOf(here) + 1}. ${here.title}`, terms: (here.terms || []).length });
    const t = window.setTimeout(() => setChapterNote(null), 5000);
    return () => clearTimeout(t);
  }, [playing, here?.id]);

  // What the end card offers: answer what is left, or carry on to the lesson's notes.
  const unanswered = content.checkpoints.filter(cp => !answers[cp.sceneId]).length;
  const notesTarget = () => document.getElementById('lesson-read') || document.getElementById('lesson-check');
  // The notes are drawn after the video in the same page, so whether they exist is read when the end card opens, not while this first renders.
  const [hasNotes, setHasNotes] = useState(false);
  useEffect(() => { if (ended) setHasNotes(!!notesTarget()); }, [ended]);
  const goToNotes = () => {
    setEnded(false);
    // The end card sits in the page on a phone, so closing it moves everything below the picture. Measure after it has gone.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const target = notesTarget();
      if (!target) return;
      const box = target.closest('.lesson-scroll') as HTMLElement | null;
      if (box) box.scrollTo({ top: box.scrollTop + target.getBoundingClientRect().top - box.getBoundingClientRect().top - 12, behavior: 'smooth' });
      else target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));
  };
  const primaryBtn = 'inline-flex h-11 items-center justify-center rounded-control bg-white px-4 text-sm font-medium text-slate-950 hover:bg-white/90 transition-colors focus-visible:outline-sky-400 @max-2xl:w-full';
  const quietBtn = 'inline-flex h-11 items-center justify-center gap-1.5 rounded-control px-3 text-sm text-white/80 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-sky-400 @max-2xl:w-full @max-2xl:ring-1 @max-2xl:ring-inset @max-2xl:ring-white/15';
  // On a wide picture a panel (the question, the end card) floats over it. On a phone the picture is too short for that, so the
  // same panel sits just under the picture instead, where nothing is cut off and every button can be reached.
  const PANEL_WRAP = 'bg-slate-900 max-h-[70%] overflow-auto border-t border-white/10 p-3 @2xl:absolute @2xl:inset-x-0 @2xl:top-0 @2xl:bottom-16 @2xl:max-h-none @2xl:flex @2xl:border-0 @2xl:bg-slate-950/80 @2xl:p-6';
  // The quiz card is larger than the end card and lets the picture show through, so the learner keeps the scene in mind while they think.
  const QUIZ_WRAP = 'bg-slate-900 max-h-[85%] overflow-auto border-t border-white/10 p-3 @2xl:absolute @2xl:inset-x-0 @2xl:top-0 @2xl:bottom-16 @2xl:max-h-none @2xl:flex @2xl:border-0 @2xl:bg-slate-950/40 @2xl:p-6';
  const QUIZ_CARD = 'w-full text-white @2xl:m-auto @2xl:max-w-2xl @2xl:rounded-card @2xl:bg-slate-900/90 @2xl:p-7 @2xl:shadow-floating @2xl:ring-1 @2xl:ring-white/15 @2xl:backdrop-blur-md';
  const PANEL_CARD = 'w-full text-white @2xl:m-auto @2xl:max-w-md @2xl:rounded-card @2xl:bg-slate-900 @2xl:p-5 @2xl:shadow-floating @2xl:ring-1 @2xl:ring-white/10';

  return (
    <div className="rounded-card overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
      <div
        ref={stageRef} data-video-stage data-lesson-id={lessonId} role="group" tabIndex={0} onKeyDown={onStageKey} aria-label={`${content.title}. Press space to play or pause.`}
        aria-keyshortcuts="Space K ArrowLeft ArrowRight J L M F T"
        className={`@container relative bg-black outline-offset-[-3px] ${fullscreen ? 'flex flex-col h-full w-full' : ''}`}
      >
        <div className={`group/stage relative overflow-hidden bg-black ${fullscreen ? 'flex-1 min-h-0' : 'aspect-video'}`}>
          <video
            ref={videoRef} src={activeSrc} poster={posterOf(content)} playsInline preload="metadata" className="w-full h-full object-contain"
            onLoadedMetadata={onLoaded} aria-label={content.title} onClick={togglePlay}
            onPlay={() => { setPlaying(true); setEnded(false); }} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setEnded(true); }}
            onRateChange={e => setRate(e.currentTarget.playbackRate)}
          />
          {altAudio && <audio ref={audioRef} key={altAudio.lang} src={altAudio.src} preload="auto" onLoadedMetadata={e => { const v = videoRef.current; if (v) e.currentTarget.currentTime = v.currentTime; }} />}
          {overlayCaptions && captionsOn && !quiz && !ended && (() => {
            const cue = captionAt(activeCaptions, now);
            return cue ? (
              <div aria-live="off" className="pointer-events-none absolute inset-x-0 bottom-[76px] z-[6] flex justify-center px-4 sm:px-10">
                <p style={{ fontSize: `calc(var(--cap) * ${captionScale})` }} className="max-w-[min(54rem,94%)] rounded-lg bg-[#0D1F4A]/90 px-4 py-2 text-center font-semibold leading-snug text-white [--cap:15px] sm:[--cap:19px]">
                  {cue.who === 'lily' && <span className="mr-2 rounded-full bg-sky-400 px-2 py-0.5 align-middle text-xs font-bold text-slate-950 sm:text-xs">Lily</span>}{cue.text}
                </p>
              </div>
            ) : null;
          })()}

          {!quiz && !ended && !side.open && <VideoButtonsOverlay buttons={content.buttons} now={now} enrolled={enrolled} enrollUrl={enrollUrl} />}

          {!playing && !quiz && !side.open && !ended && (
            <button onClick={togglePlay} aria-label="Play video" className="absolute inset-0 m-auto h-16 w-16 rounded-full bg-slate-950/70 hover:bg-slate-950/85 ring-1 ring-white/20 text-white inline-flex items-center justify-center transition-colors focus-visible:outline-sky-400">
              <Play className="w-7 h-7 translate-x-0.5" fill="currentColor" aria-hidden="true" />
            </button>
          )}
          {resumedAt !== null && !quiz && (
            <button onClick={() => { jump(0); setResumedAt(null); }} className={`absolute top-3 left-3 ${OVER_PILL} px-3 min-h-[44px] hover:bg-slate-950/90 focus-visible:outline-sky-400`}>
              Resumed at {formatTime(resumedAt)}. Start over
            </button>
          )}
          {chapterNote && playing && !quiz && resumedAt === null && (chapterNote.terms > 0 ? (
            <button onClick={() => toggleSide('terms')} className={`absolute top-3 left-3 z-10 flex max-w-[60%] items-center gap-2 ${OVER_PILL} px-3 py-1.5 hover:bg-slate-950/85 focus-visible:outline-sky-400 transition-colors`}>
              <span className="truncate">{chapterNote.title}</span>
              <span className="shrink-0 text-indigo-400">{chapterNote.terms} key term{chapterNote.terms === 1 ? '' : 's'}</span>
            </button>
          ) : (
            <p aria-hidden="true" className={`pointer-events-none absolute top-3 left-3 max-w-[60%] truncate ${OVER_PILL} px-3 py-1`}>{chapterNote.title}</p>
          ))}
          {!tracking && !playing && !quiz && (
            <p className={`pointer-events-none absolute top-3 left-3 ${OVER_PILL} px-3 py-1 text-white/80`}>Preview: progress is not saved</p>
          )}

          {/* Top right: the key terms of this part, and Indoo AI. Shown when paused or when the pointer is over the picture. */}
          {!quiz && !side.open && !ended && (
            <div className={`absolute top-3 right-3 z-10 flex items-center gap-2 transition-opacity duration-150 ${playing ? 'opacity-0' : 'opacity-100'} group-hover/stage:opacity-100 focus-within:opacity-100`}>
              {termsHere.length > 0 && (
                <button onClick={() => toggleSide('terms')} aria-label={`Key terms in this part: ${termsHere.length}`} className={`inline-flex h-11 items-center gap-1.5 px-3 ${OVER_PILL} hover:bg-slate-950/85 focus-visible:outline-sky-400 transition-colors`}>
                  <BookOpen className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Key terms<span className="font-mono tabular-nums text-indigo-400">{termsHere.length}</span>
                </button>
              )}
              <button onClick={askInQa} aria-label="Ask in Q&A at this moment" className={`inline-flex h-11 items-center gap-1.5 px-3 ${OVER_PILL} hover:bg-slate-950/85 focus-visible:outline-sky-400 transition-colors`}>
                <MessageCircle className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Ask in Q&amp;A
              </button>
              <button onClick={askIndoo} aria-label="Ask Indoo AI for a hint" className={`inline-flex h-11 items-center gap-2 pl-1.5 pr-3 ${OVER_PILL} hover:bg-slate-950/85 focus-visible:outline-sky-400 transition-colors`}>
                <IndooFace className="h-6 w-6" />Ask Indoo AI
              </button>
            </div>
          )}
          {qaNudge && !hint && !quiz && !playing && (
            <div role="status" className="absolute bottom-3 left-3 z-10 flex max-w-[min(26rem,85%)] items-center gap-3 rounded-card bg-slate-900 p-3 pr-1 text-sm text-white shadow-floating ring-1 ring-white/10">
              <MessageCircle className="h-5 w-5 shrink-0 text-sky-300" strokeWidth={1.5} aria-hidden="true" />
              <p className="min-w-0 flex-1 leading-snug text-white/90">Stuck on something at <span className="font-mono tabular-nums">{formatTime(now)}</span>? Ask it in Q&amp;A.</p>
              <button onClick={askInQa} className="h-11 shrink-0 rounded-control bg-white px-3 text-sm font-medium text-slate-950 transition-colors hover:bg-white/90 focus-visible:outline-sky-400">Ask</button>
              <button onClick={() => setQaNudge(false)} aria-label="Dismiss" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-white/60 transition-colors hover:bg-white/10 hover:text-white"><X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></button>
            </div>
          )}
          {hint && !quiz && (
            <div role="status" className="absolute left-3 bottom-3 z-10 max-w-[min(26rem,85%)] flex items-start gap-3 rounded-card bg-slate-900 ring-1 ring-white/10 p-3 pr-1 text-sm text-white shadow-floating">
              <IndooFace className="h-8 w-8 shrink-0" />
              <div className="min-w-0 pt-0.5"><p className="mb-0.5 text-xs text-white/50">Indoo AI says</p><p className="leading-relaxed text-white/90">{hint}</p></div>
              <button onClick={() => setHint(null)} aria-label="Close hint" className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-white/60 hover:bg-white/10 hover:text-white transition-colors"><X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></button>
            </div>
          )}

          {/* Chapters and key terms: tucked away at the right edge. Touch the edge to peek, or open it from the bar to keep it. */}
          {!side.open && (
            <button
              onPointerEnter={e => { if (e.pointerType === 'mouse') peekSide(); }} onClick={() => toggleSide('chapters')}
              aria-label="Open chapters and key terms" aria-expanded={false} aria-controls="iv-side"
              className={`absolute right-0 top-1/2 z-10 inline-flex h-16 w-6 -translate-y-1/2 items-center justify-center rounded-l-control bg-slate-950/70 text-white/80 ring-1 ring-white/15 hover:bg-slate-950/90 focus-visible:outline-sky-400 transition-[opacity,background-color] duration-150 ${playing ? 'opacity-0' : 'opacity-100'} group-hover/stage:opacity-100 focus-visible:opacity-100`}
            >
              <ChevronLeft className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />
            </button>
          )}
          <aside
            id="iv-side" aria-label="Chapters and key terms" inert={!side.open}
            onPointerEnter={() => window.clearTimeout(closeTimer.current)} onPointerLeave={leaveSide}
            onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); closeSide(); } }}
            className={`absolute inset-y-0 right-0 z-20 flex w-full flex-col bg-slate-950/95 text-white ring-1 ring-white/10 transition-transform duration-200 ease-out sm:w-80 ${side.open ? 'translate-x-0' : 'translate-x-full'}`}
          >
            <div className="flex h-12 shrink-0 items-center gap-1 border-b border-white/10 pl-2 pr-1" role="tablist" aria-label="Side panel">
              {(['chapters', ...(allTerms.length ? ['terms'] : [])] as Side['tab'][]).map(tab => (
                <button key={tab} role="tab" aria-selected={side.tab === tab} onClick={() => setSide(s => ({ ...s, tab, pinned: true }))}
                  className={`h-11 rounded-control px-3 text-sm transition-colors focus-visible:outline-sky-400 ${side.tab === tab ? 'bg-white/10 text-white' : 'text-white/60 hover:text-white'}`}>
                  {tab === 'chapters' ? 'Chapters' : 'Key terms'}
                </button>
              ))}
              <button onClick={closeSide} aria-label="Close" className="ml-auto inline-flex h-11 w-11 items-center justify-center rounded-control text-white/60 hover:bg-white/10 hover:text-white transition-colors focus-visible:outline-sky-400"><X className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /></button>
            </div>

            <div ref={sideListRef} className="min-h-0 flex-1 overflow-y-auto py-1.5">
              {side.tab === 'chapters' ? (
                <ul role="list">
                  {content.chapters.map((c, i) => {
                    const prev = content.chapters[i - 1];
                    const stop = c.station && c.station !== prev?.station ? content.stations.find(st => st.id === c.station)?.name : null;
                    const done = now >= c.end - 0.25, on = here?.id === c.id;
                    return (
                      <Fragment key={c.id}>
                        {stop && <li role="presentation" className="px-4 pb-1 pt-3 text-xs text-white/40">{stop}</li>}
                        <li>
                          <button onClick={() => jump(c.start)} aria-current={on ? 'step' : undefined} aria-label={`Jump to chapter ${i + 1}: ${c.title}${done && !on ? ', watched' : ''}`}
                            className={`flex h-10 w-full items-center gap-3 px-4 text-left text-sm transition-colors hover:bg-white/10 focus-visible:outline-sky-400 ${on ? 'bg-white/10 text-white' : 'text-white/80'}`}>
                            <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs tabular-nums ${on ? 'bg-sky-300 text-slate-950' : done ? 'bg-sky-300/20 text-sky-200' : 'text-white/70 ring-1 ring-inset ring-white/30'}`}>{i + 1}</span>
                            <span className="flex-1 truncate">{c.title}</span>
                            <span className="font-mono text-xs tabular-nums text-white/50">{formatTime(c.start)}</span>
                          </button>
                        </li>
                      </Fragment>
                    );
                  })}
                </ul>
              ) : (
                <ul role="list" className="px-1.5">
                  {content.chapters.filter(c => (c.terms || []).length).map(c => {
                    const reached = now >= c.start - 0.25, on = here?.id === c.id;
                    return (
                      <Fragment key={c.id}>
                        <li role="presentation" className="px-2.5 pb-1 pt-3 text-xs text-white/40"><span className="font-mono tabular-nums">{content.chapters.indexOf(c) + 1}.</span> {c.title}</li>
                        {(c.terms || []).map(t => (
                          <li key={t.term}>
                            <button onClick={() => jump(c.start)} aria-label={`${t.term}. ${t.meaning}. Jump to where it is explained.`}
                              className={`block w-full rounded-control px-2.5 py-2 text-left transition-colors hover:bg-white/10 focus-visible:outline-sky-400 ${on ? 'bg-white/10' : ''} ${reached ? '' : 'opacity-60'}`}>
                              <span className="flex items-baseline justify-between gap-3"><span className={`text-sm font-medium ${on ? 'text-white' : 'text-white/90'}`}>{t.term}</span><span className="font-mono text-xs tabular-nums text-white/40">{formatTime(c.start)}</span></span>
                              <span className="mt-0.5 block text-[13px] leading-relaxed text-white/70">{t.meaning}</span>
                            </button>
                          </li>
                        ))}
                      </Fragment>
                    );
                  })}
                </ul>
              )}
            </div>

          </aside>
        </div>

        {/* The end: what was covered, and one clear next step. */}
        {ended && !quiz && (
          <div className={`z-20 ${PANEL_WRAP}`}>
            <div className={PANEL_CARD}>
              <p className="text-xs text-white/50">Video finished</p>
              <p className="mt-1 text-[17px] font-medium leading-snug">{content.title}</p>
              <ul className="mt-3 space-y-1.5 text-sm text-white/80 @2xl:mt-4" aria-label="Covered in this video">
                {content.chapters.slice(0, 6).map(c => (
                  <li key={c.id} className="flex items-start gap-3"><span aria-hidden="true" className="mt-px w-5 shrink-0 text-right font-mono text-xs tabular-nums text-sky-300">{content.chapters.indexOf(c) + 1}</span><span>{c.title}</span></li>
                ))}
              </ul>
              {allTerms.length > 0 && <p className="mt-3 text-xs text-white/50">{allTerms.length} key term{allTerms.length === 1 ? '' : 's'} in this video: {allTerms.slice(0, 4).map(t => t.term).join(', ')}{allTerms.length > 4 ? ' and more' : ''}</p>}
              <div className="mt-4 flex flex-col gap-2 @2xl:mt-5 @2xl:flex-row @2xl:flex-wrap @2xl:items-center">
                {unanswered > 0 ? (
                  <button onClick={() => { setEnded(false); openNextQuestion(); }} className={primaryBtn}>Answer {unanswered === 1 ? 'the question' : `${unanswered} questions`}</button>
                ) : hasNotes ? (
                  <button onClick={goToNotes} className={primaryBtn}>Continue to the notes</button>
                ) : onNext && !nextLocked ? (
                  <button onClick={onNext} className={primaryBtn}>Next lesson</button>
                ) : null}
                <button onClick={() => jump(0)} className={quietBtn}><RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Watch again</button>
                <button onClick={() => { setEnded(false); toggleSide('chapters'); }} className={quietBtn}>Review a chapter</button>
                {onNext && !nextLocked && unanswered === 0 && hasNotes && <button onClick={onNext} className={quietBtn}>Next lesson</button>}
              </div>
              {onNext && nextLocked && (
                <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-white/60">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                  <span>The next lesson opens when this one is complete. {nextLocked}{onShowChecklist && <> <button onClick={() => { setEnded(false); onShowChecklist(); }} className="underline underline-offset-2 hover:text-white focus-visible:outline-sky-400">See what is left</button></>}</span>
                </p>
              )}
            </div>
          </div>
        )}

        {/* Quiz time. The video only says it is quiz time and waits; the question, the options and what to say about the answer all come from the
            checkpoint data, so they can be edited later without making the video again. A right answer and a wrong one are handled differently:
            praise and carry on, or show the right option, explain, and invite the learner to watch that part again. */}
        {quiz && (
          <div className={`z-30 ${QUIZ_WRAP}`} role="dialog" aria-modal="true" aria-labelledby="iv-q" onKeyDown={onQuizKey}>
            <div className={QUIZ_CARD}>
              <div className="flex items-center justify-between gap-3 text-xs text-white/60">
                <span className="inline-flex items-center gap-2 text-sm font-medium text-white"><HelpCircle className="h-4 w-4 text-sky-300" strokeWidth={1.75} aria-hidden="true" />Quiz time</span>
                <span className="font-mono tabular-nums">Question {quizNumber} of {content.checkpoints.length}</span>
              </div>
              <p id="iv-q" className="mt-3 text-xl font-medium leading-snug @2xl:mt-4 @2xl:text-2xl">{quiz.cp.question}</p>
              <div className="mt-4 space-y-2.5 @2xl:mt-5" role="group" aria-label="Answer options">
                {quiz.cp.options.map((opt, i) => {
                  const picked = quizAnswer?.choice === i, right = !!quizAnswer && i === quiz.cp.answer;
                  const state = !quizAnswer ? 'ring-white/20 hover:bg-white/10 hover:ring-white/40' : right ? 'ring-emerald-400/80 bg-emerald-400/15' : picked ? 'ring-rose-400/80 bg-rose-400/15' : 'ring-white/10 opacity-45';
                  const key = right ? 'bg-emerald-400 text-slate-950' : picked ? 'bg-rose-400 text-slate-950' : 'bg-white/10 text-white/80';
                  return (
                    <button key={i} ref={i === 0 ? quizRef : undefined} disabled={!!quizAnswer} onClick={() => answer(quiz.cp, i)}
                      className={`flex min-h-[52px] w-full items-center gap-3.5 rounded-control px-3.5 py-2.5 text-left text-base ring-1 ring-inset transition-colors focus-visible:outline-sky-400 ${state}`}>
                      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-sm ${key}`}>{right ? <Check className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" /> : picked ? <X className="h-4 w-4" strokeWidth={2.25} aria-hidden="true" /> : 'ABCDEF'[i]}</span>
                      <span className="text-white">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {!quizAnswer && studyAids && <CheckpointHint aids={studyAids} sceneId={quiz.cp.sceneId} answerText={quiz.cp.options[quiz.cp.answer]} lessonId={lessonId} />}

              {!quizAnswer && (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-white/55">Take your time. The video waits.<span className="@max-2xl:hidden"> Press A, B or C to answer.</span></p>
                  <button onClick={rewatch} className="inline-flex h-10 items-center gap-1.5 rounded-control px-2 text-sm text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-sky-400">
                    <RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />Watch this part again
                  </button>
                </div>
              )}

              {quizAnswer?.correct && (
                <div aria-live="polite" className="mt-4 rounded-control bg-emerald-400/10 p-4 ring-1 ring-inset ring-emerald-400/40">
                  <p className="flex items-center gap-2 text-base font-medium text-emerald-300"><CheckCircle2 className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />Correct. Well done.</p>
                  {quiz.cp.explanation && <p className="mt-1.5 leading-relaxed text-white/85">{quiz.cp.explanation}</p>}
                  <div className="mt-4 flex justify-end">
                    <button ref={continueRef} onClick={closeQuiz} className="h-11 rounded-control bg-white px-6 text-sm font-medium text-slate-950 transition-colors hover:bg-white/90 focus-visible:outline-sky-400 @max-2xl:w-full">Continue</button>
                  </div>
                </div>
              )}

              {quizAnswer && !quizAnswer.correct && (
                <div aria-live="polite" className="mt-4 rounded-control bg-amber-300/10 p-4 ring-1 ring-inset ring-amber-300/40">
                  <p className="text-base font-medium text-amber-200">Not quite.</p>
                  <p className="mt-1 leading-relaxed text-white/90">The right answer is <b className="font-semibold text-white">{'ABCDEF'[quiz.cp.answer]}: {quiz.cp.options[quiz.cp.answer]}</b>.</p>
                  {quiz.cp.explanation && <p className="mt-1.5 leading-relaxed text-white/80">{quiz.cp.explanation}</p>}
                  <p className="mt-3 text-sm text-white/70">This one is worth another look. Watch the part again, then carry on.</p>
                  <div className="mt-3 flex flex-col gap-2 @2xl:flex-row-reverse @2xl:justify-start">
                    <button ref={rewatchRef} onClick={rewatch} className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-white px-5 text-sm font-medium text-slate-950 transition-colors hover:bg-white/90 focus-visible:outline-sky-400">
                      <RotateCcw className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />Watch this part again
                    </button>
                    <button ref={continueRef} onClick={closeQuiz} className="h-11 rounded-control px-4 text-sm text-white/80 ring-1 ring-inset ring-white/25 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-sky-400">Continue anyway</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Control bar: sits under the picture, so it never covers the picture or its captions. One timeline on its top edge, one row of controls. */}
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
            {content.chapters.length > 1 && (
              <button onClick={() => toggleSide('chapters')} aria-expanded={side.open && side.pinned} aria-controls="iv-side" className={`${BAR_BTN} ml-1 max-w-[16rem] text-[13px] max-md:hidden`}>
                <span className="truncate">{here ? `${content.chapters.indexOf(here) + 1}. ${here.title}` : 'Chapters'}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-white/50" strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}

            <div className="ml-auto flex items-center gap-0.5">
              {content.chapters.length > 1 && (
                <button onClick={() => toggleSide('chapters')} aria-label="Chapters and key terms" aria-expanded={side.open && side.pinned} aria-controls="iv-side" className={`${BAR_BTN} md:hidden`}>
                  <List className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />
                </button>
              )}
              <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} className={`${BAR_BTN} max-sm:hidden`}>
                {muted ? <VolumeX className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" /> : <Volume2 className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />}
              </button>

              <div className="relative" data-iv-menu>
                <button onClick={() => { setCcOpen(o => !o); setSettingsOpen(false); }} aria-haspopup="menu" aria-expanded={ccOpen} aria-label={`Captions and audio. Captions ${captionsOn && canToggleCaptions ? 'on' : 'off'}`} title="Captions and audio (C turns captions on or off)" className={`${BAR_BTN} relative`}>
                  <Captions className={`w-5 h-5 ${captionsOn && canToggleCaptions ? '' : 'opacity-60'}`} strokeWidth={1.5} aria-hidden="true" />
                  {captionsOn && canToggleCaptions && <span aria-hidden="true" className="absolute bottom-2 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-sky-400" />}
                </button>
                {ccOpen && (
                  <div role="menu" aria-label="Captions and audio" className={MENU_PANEL}>
                    <p className="px-3 pt-1.5 pb-1 text-xs text-white/50">Captions</p>
                    {canToggleCaptions && (
                      <button role="switch" aria-checked={captionsOn} onClick={toggleCaptions} className="flex h-10 w-full items-center gap-3 rounded-control px-3 text-left text-sm text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-sky-400">
                        <Captions className="h-4 w-4 shrink-0 text-white/60" strokeWidth={1.5} aria-hidden="true" />
                        <span className="flex-1">Show captions</span>
                        <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${captionsOn ? 'bg-indigo-500' : 'bg-white/20'}`}><span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${captionsOn ? 'translate-x-4' : ''}`} /></span>
                      </button>
                    )}
                    {overlayCaptions && (
                      <div className="px-1.5 pt-1">
                        <div className="flex items-center justify-between gap-2 px-1.5 pb-2">
                          <span className="text-sm text-white/90">Size</span>
                          <span className="flex items-center gap-1" role="group" aria-label="Caption size">
                            <button onClick={() => updateReadingPrefs({ captionStep: prefs.captionStep - 1 })} disabled={prefs.captionStep <= 0} aria-label="Smaller captions" className="inline-flex h-11 w-11 items-center justify-center rounded-control text-white/85 transition-colors hover:bg-white/10 focus-visible:outline-sky-400 disabled:opacity-35"><Minus className="h-4 w-4" aria-hidden="true" /></button>
                            <span className="w-12 text-center font-mono text-xs tabular-nums text-white/70" aria-live="polite">{Math.round(captionScale * 100)}%</span>
                            <button onClick={() => updateReadingPrefs({ captionStep: prefs.captionStep + 1 })} disabled={prefs.captionStep >= CAPTION_STEPS.length - 1} aria-label="Larger captions" className="inline-flex h-11 w-11 items-center justify-center rounded-control text-white/85 transition-colors hover:bg-white/10 focus-visible:outline-sky-400 disabled:opacity-35"><Plus className="h-4 w-4" aria-hidden="true" /></button>
                          </span>
                        </div>
                        <div role="radiogroup" aria-label="Caption language">
                          <p className="flex items-center gap-1.5 px-1.5 pb-1 text-sm text-white/90"><Languages className="h-4 w-4 text-white/60" strokeWidth={1.5} aria-hidden="true" />Caption language</p>
                          {choices.map(c => (
                            <button key={c.lang || 'default'} role="radio" aria-checked={c === track} onClick={() => updateReadingPrefs({ captionLang: c.isDefault ? null : c.lang })}
                              className={`flex h-11 w-full items-center gap-2.5 rounded-control px-3 text-left text-sm transition-colors focus-visible:outline-sky-400 ${c === track ? 'bg-white/10 text-white' : 'text-white/75 hover:bg-white/10'}`}>
                              <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center">{c === track && <Check className="h-4 w-4 text-sky-300" strokeWidth={2} />}</span>
                              <span className="flex-1 truncate">{c.label}{c.isDefault ? ' (original)' : ''}</span>
                            </button>
                          ))}
                          {choices.length === 1 && <p className="px-3 pt-1 text-xs text-white/45">More caption languages can be added to this video.</p>}
                          {trackFailed && track.lang === trackFailed && <p role="status" className="px-3 pt-1 text-xs text-amber-200">That language could not be loaded, so the original captions are shown.</p>}
                        </div>
                      </div>
                    )}
                    <div className="mt-2 border-t border-white/10 px-1.5 pb-2 pt-2.5">
                      <p className="px-1.5 pb-1.5 text-xs text-white/50">Audio</p>
                      <div className="flex items-center gap-3 px-1.5 pb-2">
                        <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-white/85 transition-colors hover:bg-white/10 focus-visible:outline-sky-400">
                          {muted ? <VolumeX className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" /> : <Volume2 className="h-4 w-4" strokeWidth={1.5} aria-hidden="true" />}
                        </button>
                        <input type="range" min={0} max={100} step={5} value={userMuted ? 0 : prefs.volume} aria-label="Volume" aria-valuetext={`${userMuted ? 0 : prefs.volume}%`}
                          onChange={e => { const n = Number(e.target.value); setUserMuted(false); updateReadingPrefs({ volume: n }); }} className="h-2 min-w-0 flex-1 cursor-pointer accent-sky-400" />
                        <span className="w-9 text-right font-mono text-xs tabular-nums text-white/70">{userMuted ? 0 : prefs.volume}%</span>
                      </div>
                      <div role="radiogroup" aria-label="Spoken language">
                        <p className="flex items-center gap-1.5 px-1.5 pb-1 text-sm text-white/90"><Languages className="h-4 w-4 text-white/60" strokeWidth={1.5} aria-hidden="true" />Spoken language</p>
                        {audioChoices.map(c => (
                          <button key={c.lang || 'default'} role="radio" aria-checked={c === audioTrack} onClick={() => updateReadingPrefs({ audioLang: c.isDefault ? null : c.lang })}
                            className={`flex h-11 w-full items-center gap-2.5 rounded-control px-3 text-left text-sm transition-colors focus-visible:outline-sky-400 ${c === audioTrack ? 'bg-white/10 text-white' : 'text-white/75 hover:bg-white/10'}`}>
                            <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center">{c === audioTrack && <Check className="h-4 w-4 text-sky-300" strokeWidth={2} />}</span>
                            <span className="flex-1 truncate">{c.label}{c.isDefault ? ' (original)' : ''}</span>
                          </button>
                        ))}
                        {audioChoices.length === 1 && <p className="px-3 pt-1 text-xs text-white/45">More spoken languages can be added to this video.</p>}
                      </div>
                    </div>
                  </div>
                )}
              </div>
              <div className="relative" data-iv-menu>
                <button onClick={() => { setSettingsOpen(o => !o); setCcOpen(false); }} aria-haspopup="menu" aria-expanded={settingsOpen} aria-label={`Settings. Speed ${formatSpeed(rate)}`} className={`${BAR_BTN} text-[13px] tabular-nums`}>
                  <Settings className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />
                  {rate !== 1 && <span className="font-mono text-indigo-400">{formatSpeed(rate)}</span>}
                </button>
                {settingsOpen && (
                  <div role="menu" aria-label="Video settings" className={MENU_PANEL}>
                    <p className="px-3 pt-1.5 pb-1 text-xs text-white/50">Speed</p>
                    <div className="px-1.5 pb-2 grid grid-cols-5 gap-1" role="group" aria-label="Playback speed">
                      {SPEEDS.map(sp => (
                        <button key={sp} onClick={() => setSpeed(sp)} aria-pressed={sp === rate} className={`h-11 rounded-lg font-mono text-[13px] tabular-nums transition-colors focus-visible:outline-sky-400 ${sp === rate ? 'bg-white text-slate-950' : 'text-white/80 hover:bg-white/10'}`}>
                          {formatSpeed(sp)}
                        </button>
                      ))}
                    </div>
                    <div className="border-t border-white/10 pt-1.5">
                      <button role="switch" aria-checked={soundsOn} onClick={toggleSounds} className="w-full h-10 px-3 rounded-control flex items-center gap-3 text-left text-sm text-white/90 hover:bg-white/10 focus-visible:outline-sky-400 transition-colors">
                        <Bird className="w-4 h-4 shrink-0 text-white/60" strokeWidth={1.5} aria-hidden="true" />
                        <span className="flex-1">Indoo AI chirps</span>
                        <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${soundsOn ? 'bg-indigo-500' : 'bg-white/20'}`}>
                          <span className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform ${soundsOn ? 'translate-x-4' : ''}`} />
                        </span>
                      </button>
                    </div>
                    <div className="border-t border-white/10 mt-1.5 px-3 pt-2.5 pb-2">
                      <p className="text-xs text-white/50 mb-2">Keyboard</p>
                      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] text-white/80">
                        {SHORTCUTS.filter(([what]) => what !== 'Key terms' || allTerms.length > 0).map(([what, keys]) => (
                          <li key={what} className="flex items-center justify-between gap-3">
                            <span>{what}</span>
                            <span className="flex gap-1">{keys.map(k => <kbd key={k} className="inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-white/10 px-1.5 font-mono text-xs ring-1 ring-white/10">{k}</kbd>)}</span>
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
