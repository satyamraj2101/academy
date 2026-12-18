import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { PlayerSkeleton, LessonAreaSkeleton } from '../../components/skeletons';
import { lessonQuery } from '../../lib/routeLoaders';
import { useQuery, useQueries, useMutation, useQueryClient } from '@tanstack/react-query';
import DOMPurify from 'dompurify';
import { Dialog, DialogPanel, DialogBackdrop, Menu as DropMenu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { useAcademy } from '../../academy/context';
import { academyAPI, APIError } from '../../academy/api';
import { HapticButton } from '../../components/HapticButton';
import { toast } from '../../lib/toast';
import { motion, AnimatePresence } from 'motion/react';
import { Flag,
  Loader2, ArrowLeft, CheckCircle2, PlayCircle, FileText, ChevronRight,
  ChevronLeft, ChevronDown, ChevronUp, StickyNote, X,
  AlertCircle, CheckCheck, Lightbulb, Menu, MessageCircle, Sun, Moon,
  Maximize, Minimize, MonitorPlay, Timer, ListChecks, Lock, Ellipsis, PanelLeftClose, PanelLeftOpen, ListTree, Keyboard, Compass
} from 'lucide-react';
import 'katex/dist/katex.min.css';
import { LESSON_PROSE, MarkdownSection, VideoSection, ImageSection, PptSection, QuizSection, AssignmentSection, InteractiveVideoSection, VIDEO_PROGRESS_KEY, type VideoProgressData } from './LessonSectionBlocks';
import { ExerciseSection, EXERCISE_PROGRESS_KEY, type ExerciseProgressData } from '../../components/exercises/ExerciseSection';
import { requirementsOf, lessonBlockers, progressParts, lessonPercent, lessonStatus, clock, lessonAvailable, firstOpenLesson, type LessonState } from '../../../functions/api/academy/_lessonCompletion';
import { courseProgress as courseProgressOf } from '../../../functions/api/academy/_courseCompletion';
import { ProgressRing } from '../../components/ProgressRing';
import { LessonChecklist, type ChecklistRow } from '../../components/LessonChecklist';
import { LessonReader, type ReaderItem } from '../../components/reader/LessonReader';
import { QuizRunner } from '../../components/quiz/QuizRunner';
import { setReadingUser } from '../../lib/readingPrefs';
import { parseContent, firstUnwatched, formatTime, type IVContent } from '../../lib/interactiveVideo';
import { OPEN_VIDEO_QUESTION } from '../../components/video/InteractiveVideoPlayer';
import { SUMMARY_BLOCK, summaryFileName, summaryHtml, summaryOf } from '../../../functions/api/academy/_lessonSummary';
import { DiscussionPanel, type AskMoment } from './DiscussionPanel';
import { LessonFeedback } from './LessonFeedback';
import { ASK_IN_QA, requestSeek, sendPlayerCommand } from '../../lib/videoClock';
import { SectionFrame } from '../../components/player/SectionFrame';
import { ShortcutsDialog } from '../../components/player/ShortcutsDialog';
import { LessonTour, START_LESSON_TOUR, tourSeen } from '../../components/player/LessonTour';
import { BookmarkList } from '../../components/player/BookmarkList';
import { finishFirstText, loadOutlineOpen, loadSpeed, nextUnlocksIn, saveOutlineOpen, saveSpeed, sectionMinutes, shortcutFor, type SectionKind } from '../../lib/playerPrefs';
import { AIAssistantPanel } from './AIAssistantPanel';
import { useStudyAids } from '../../components/studyAids/useStudyAids';
import { LastTimeCard, LessonRecap } from '../../components/studyAids/StudyAidParts';
import { onAskSoomy } from '../../lib/studyAids';
import { AskAboutThis } from '../../components/soomy/AskAboutThis';
import { SoomyBottomSheet } from '../../components/soomy/SoomyBottomSheet';
import { useIsDesktop, useSlashOpensSoomy } from '../../components/soomy/useSoomy';
import type { SoomySeed } from '../../components/soomy/SoomyChat';
import { useTheme } from '../../hooks/useTheme';
import { stripModulePrefix } from '../../lib/courseMeta';

// A lesson tool in the header: an icon, with its name beside it on wide screens.
function ToolButton({ icon: Icon, label, active, onClick, className = '' }: { icon: React.ComponentType<{ className?: string; strokeWidth?: number; 'aria-hidden'?: boolean }>; label: string; active: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      onClick={onClick} aria-pressed={active} aria-label={label} title={label}
      className={`inline-flex items-center justify-center gap-1.5 h-10 min-w-10 px-2.5 @4xl:px-3.5 rounded-full text-[13px] font-medium transition-colors ${active ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shadow-rest' : 'text-slate-600 dark:text-slate-400 hover:bg-white/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'} ${className}`}
    >
      <Icon className="w-[18px] h-[18px]" strokeWidth={1.5} aria-hidden={true} />
      <span className="hidden @4xl:inline">{label}</span>
    </button>
  );
}

const FRAME_KIND: Record<string, SectionKind> = { video: 'video', image: 'image', ppt: 'slides', quiz: 'quiz', assignment: 'assignment', exercise: 'exercise' };
const parseContentId = (content: string | null | undefined, key: string): string => { try { return String(JSON.parse(content || '{}')[key] || ''); } catch { return ''; } };

/** Scrolls the lesson's own scroll area so an element sits at the top, whatever else the page is doing. */
function scrollToId(id: string) {
  const el = document.getElementById(id);
  const box = el?.closest('.lesson-scroll') as HTMLElement | null;
  if (!el || !box) return;
  box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 12, behavior: 'smooth' });
}

/** "Module 1: Requirements" shown under a "Module 1" label would repeat itself: drop the leading label from the title. */

export function CoursePlayerComponent() {
  const { courseId, lessonId } = useParams();
  const navigate = useNavigate();
  const { user, loading: userLoading } = useAcademy();
  const queryClient = useQueryClient();

  const [collapsedModules, setCollapsedModules] = useState<Set<string>>(new Set());
  const [sidePanel, setSidePanel] = useState<'none' | 'notes' | 'discussion' | 'ai' | 'feedback'>('none');
  const [soomySeed, setSoomySeed] = useState<SoomySeed | null>(null);
  const isDesktop = useIsDesktop();
  useSlashOpensSoomy(() => setSidePanel('ai'));
  const askAbout = (selection: string) => { setSoomySeed({ question: 'Can you explain this part?', selection, nonce: Date.now() }); setSidePanel('ai'); };
  const [notes, setNotes] = useState('');
  const [selectedAnswer, setSelectedAnswer] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  // The minimum time on a lesson before Mark complete opens: seconds left, and the whole length (for the small ring).
  const [gate, setGate] = useState({ left: 1, total: 1 });
  const engagedEnough = gate.left <= 0;
  const [toolsOpen, setToolsOpen] = useState(false);
  // At 1280 px and up the outline is a column the learner can fold away; below that it is a drawer.
  const [outlineOpen, setOutlineOpen] = useState(loadOutlineOpen);
  const toggleOutline = () => setOutlineOpen(o => { saveOutlineOpen(!o); return !o; });
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // The guided tour: once by itself on a learner's first lesson, then from More > Take the tour.
  const [tourOpen, setTourOpen] = useState(false);
  const [bookmarkSignal, setBookmarkSignal] = useState(0);
  const [theaterMode, setTheaterMode] = useState(false);
  const [autoplayCountdown, setAutoplayCountdown] = useState<number | null>(null);
  const [readFraction, setReadFraction] = useState(0);
  // A quiz opens inside the lesson, over the page, so the learner never leaves the player to take it.
  const [quizOpen, setQuizOpen] = useState<string | null>(null);
  // "Ask in Q&A" in the player opens the panel with the video's current moment attached.
  const [qaAsk, setQaAsk] = useState<AskMoment | null>(null);
  // Approved AI study aids for this lesson (recap, recall questions, hints, "Last time"). None approved = nothing shown.
  const studyAids = useStudyAids(lessonId);
  // "Still confused? Ask Soomy": the quiz explanation hands its question over here; the panel opens with the question typed in the box, not sent.
  useEffect(() => onAskSoomy(d => { setSoomySeed({ question: d.question, nonce: Date.now() }); setSidePanel('ai'); }), []);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (d.lessonId !== lessonId) return;
      setQaAsk(a => ({ time: Number(d.time) || 0, videoId: d.videoId ?? null, nonce: (a?.nonce ?? 0) + 1 }));
      setSidePanel('discussion');
    };
    window.addEventListener(ASK_IN_QA, on);
    return () => window.removeEventListener(ASK_IN_QA, on);
  }, [lessonId]);
  const openQuiz = useCallback((id: string) => { document.querySelectorAll('video').forEach(v => v.pause()); setQuizOpen(id); }, []);
  useEffect(() => setQuizOpen(null), [lessonId]);
  // The learner's own text and caption sizes and caption language.
  useEffect(() => { setReadingUser(user?.id); }, [user?.id]);
  const { theme, toggleTheme } = useTheme();

  const notesTimerRef = useRef<any>(null);
  const autoplayTimerRef = useRef<any>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Auth is enforced by <ProtectedRoute> at the route level (App.tsx).

  // Queries
  const { data: lessonData, isLoading: lessonLoading, error: lessonError } = useQuery({
    ...lessonQuery(lessonId!),
    enabled: !!lessonId && !!user,
  });

  const { data: courseData, isLoading: courseLoading } = useQuery({
    queryKey: ['course', courseId],
    queryFn: () => academyAPI.courses.get(courseId!),
    enabled: !!courseId && !!user,
  });

  const { data: courseProgress } = useQuery({
    queryKey: ['course-progress', courseId],
    queryFn: () => academyAPI.courses.progress(courseId!) as Promise<{ tracking: boolean; lessons: Record<string, { percent: number; completed: boolean; remaining: number }> }>,
    enabled: !!courseId && !!user,
  });

  const { data: notesData } = useQuery({
    queryKey: ['lessonNotes', lessonId],
    queryFn: () => academyAPI.lessons.getNotes(lessonId!),
    enabled: !!lessonId && !!user,
  });

  const { data: kcData, isLoading: kcLoading } = useQuery({
    queryKey: ['knowledgeCheck', lessonId],
    queryFn: () => academyAPI.lessons.getKnowledgeCheck(lessonId!),
    enabled: !!lessonId && !!user,
  });

  // Sync notes and answers on load
  useEffect(() => {
    if (notesData?.notes) setNotes(notesData.notes);
    else setNotes('');
  }, [notesData]);

  useEffect(() => {
    if (kcData?.userResponse) {
      setSelectedAnswer(kcData.userResponse.selected_answer);
    } else {
      setSelectedAnswer('');
    }
  }, [kcData, lessonId]);

  // Mutations
  const markCompleteMutation = useMutation({
    mutationFn: () => academyAPI.lessons.markComplete(lessonId!) as Promise<{ credentialId?: string | null; pointsAwarded?: number; courseComplete?: boolean; certificate?: { state: string; message: string } | null }>,
    // Nothing on screen changes until the server confirms, so there is nothing to roll back if it refuses: the lesson stays open and
    // the reason is shown. Points appear only from the server's answer.
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['lesson', lessonId] });
      queryClient.invalidateQueries({ queryKey: ['course', courseId] });
      queryClient.invalidateQueries({ queryKey: ['course-progress', courseId] });
      queryClient.invalidateQueries({ queryKey: ['academy', 'enrollments'] });
      queryClient.invalidateQueries({ queryKey: ['academy', 'certificates'] });
      queryClient.invalidateQueries({ queryKey: ['academy', 'gamification'] });
      const pts = res?.pointsAwarded ? `+${res.pointsAwarded} points` : undefined;
      if (res?.courseComplete) {
        toast.success(res.credentialId ? 'Course complete: certificate earned' : 'Course complete', res.credentialId || res.certificate?.message || pts);
      } else {
        toast.success('Lesson complete', pts);
      }

      // The countdown (and the "Up next" card that shows it) lives on a plain video lesson. Elsewhere there is nothing on screen to
      // explain a sudden jump, so the student opens the next lesson themselves from the checklist or the bar below.
      if (nextLessonInfo && lessonData?.lesson?.content_type === 'video' && lessonData?.lesson?.video_url) {
        setAutoplayCountdown(5);
      }
    },
    onError: (err: any) => toast.error(err.message)
  });

  const saveNotesMutation = useMutation({
    mutationFn: (newNotes: string) => academyAPI.lessons.saveNotes(lessonId!, newNotes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['lessonNotes', lessonId] });
    }
  });

  const submitKcMutation = useMutation({
    mutationFn: () => academyAPI.lessons.submitKnowledgeCheck(kcData!.check!.id, selectedAnswer),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['knowledgeCheck', lessonId] });
    },
    onError: (err: any) => toast.error(err.message)
  });

  // Notes debouncer
  const handleNotesChange = useCallback((value: string) => {
    setNotes(value);
    if (notesTimerRef.current) clearTimeout(notesTimerRef.current);
    notesTimerRef.current = setTimeout(() => {
      saveNotesMutation.mutate(value);
    }, 1000);
  }, [saveNotesMutation]);

  // Video progress persistence via localStorage
  useEffect(() => {
    const handleMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      try {
        const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        if (data.event === 'timeupdate' && lessonId) {
          localStorage.setItem(`spotclm_vid_time_${lessonId}`, data.currentTime);
        }
      } catch (err) {}
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [lessonId]);

  // Mobile Swipe to Open/Close Sidebar
  const touchStartX = useRef<number | null>(null);
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchEndX - touchStartX.current;
    if (diff > 50 && !mobileMenuOpen) {
      setMobileMenuOpen(true);
    } else if (diff < -50 && mobileMenuOpen) {
      setMobileMenuOpen(false);
    }
    touchStartX.current = null;
  };

  // Require a minimum dwell time on the lesson before "Mark complete" unlocks, so it cannot be clicked the instant the page loads.
  // Video lessons get a longer minimum from their length; everything else a short floor. Plain embedded videos report no play
  // events, so time is the only measure there (interactive videos are gated on real watch time by the server). The time left is
  // always shown ("Available in 0:45"), never a silent disabled button.
  const gateLesson = (lessonData as any)?.lesson;
  useEffect(() => {
    const durationMinutes = gateLesson?.video_duration_minutes;
    const total = gateLesson?.completed ? 0 : gateLesson?.content_type === 'video' && durationMinutes
      ? Math.min(Math.max(durationMinutes * 60 * 0.6, 20), 600)
      : 12;
    const t0 = Date.now();
    setGate({ left: total, total });
    if (total <= 0) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil(total - (Date.now() - t0) / 1000));
      setGate({ left, total });
      if (left === 0) window.clearInterval(id);
    }, 500);
    return () => window.clearInterval(id);
  }, [lessonId, gateLesson?.content_type, gateLesson?.video_duration_minutes, gateLesson?.completed]);


  const lesson = lessonData?.lesson;
  // The first lesson a learner opens shows the tour once the page has settled; the event lets other screens start it too.
  const lessonReady = !!lesson && !lessonLoading;
  useEffect(() => {
    if (!lessonReady || tourSeen()) return;
    const t = window.setTimeout(() => setTourOpen(true), 900);
    return () => window.clearTimeout(t);
  }, [lessonReady]);
  useEffect(() => {
    const start = () => setTourOpen(true);
    window.addEventListener(START_LESSON_TOUR, start);
    return () => window.removeEventListener(START_LESSON_TOUR, start);
  }, []);
  const course = courseData?.course;
  const modules = courseData?.modules || [];
  const knowledgeCheck = kcData?.check;
  const checkResult = kcData?.userResponse ? { 
    isCorrect: kcData.userResponse.is_correct, 
    correctAnswer: kcData.check?.correct_answer, 
    explanation: kcData.check?.explanation 
  } : submitKcMutation.data;

  // Embedded quiz/assignment blocks (from either the `sections` model or the
  // `blocks` JSON model) must each be completed before Mark Complete unlocks —
  // otherwise a student could skip an in-lesson quiz/assignment entirely.
  let embeddedLessonBlocks: any[] = lesson?.sections?.length ? lesson.sections : [];
  if (!embeddedLessonBlocks.length && lesson?.content_type === 'blocks' && lesson?.content_body) {
    try { embeddedLessonBlocks = JSON.parse(lesson.content_body); } catch { embeddedLessonBlocks = []; }
  }
  // What this lesson asks of the student, and what they have done so far. The rules themselves live in _lessonCompletion.ts, shared with the server,
  // which refuses to complete a lesson with anything still open.
  const req = useMemo(() => requirementsOf(embeddedLessonBlocks), [lesson]); // eslint-disable-line react-hooks/exhaustive-deps

  const embeddedQuizQueries = useQueries({
    queries: req.quizIds.map((quizId: string) => ({
      queryKey: ['quiz-preview', quizId],
      queryFn: () => academyAPI.quizzes.get(quizId) as Promise<{ quiz: any; attempts: any[] }>,
      enabled: !!quizId,
    })),
  });
  const embeddedAssignmentQueries = useQueries({
    queries: req.assignmentIds.map((assignmentId: string) => ({
      queryKey: ['assignment', assignmentId],
      queryFn: () => academyAPI.assignments.get(assignmentId) as Promise<{ assignment: any; submission: any }>,
      enabled: !!assignmentId,
    })),
  });
  const hasInteractiveVideo = req.videos.length > 0;
  const videoProgressQuery = useQuery({
    queryKey: VIDEO_PROGRESS_KEY(lessonId || ''),
    queryFn: () => academyAPI.lessons.videoProgress.get(lessonId!) as Promise<VideoProgressData>,
    enabled: !!lessonId && hasInteractiveVideo,
  });
  const exerciseProgressQuery = useQuery({
    queryKey: EXERCISE_PROGRESS_KEY(lessonId || ''),
    queryFn: () => academyAPI.lessons.exerciseProgress.get(lessonId!) as Promise<ExerciseProgressData>,
    enabled: !!lessonId && req.exercises.length > 0,
  });

  const checkingProgress = (hasInteractiveVideo && videoProgressQuery.isLoading) || (req.exercises.length > 0 && exerciseProgressQuery.isLoading)
    || embeddedQuizQueries.some(q => q.isLoading) || embeddedAssignmentQueries.some(q => q.isLoading) || kcLoading;
  const lessonState: LessonState = {
    videos: Object.fromEntries((videoProgressQuery.data?.videos || []).map(v => [v.videoId, { completed: !!v.completed, watchedFraction: v.watchedFraction || 0, answeredIds: Object.keys(v.answers || {}) }])),
    completedExerciseIds: (exerciseProgressQuery.data?.exercises || []).filter(e => e.completed).map(e => e.exerciseId),
    passedQuizIds: req.quizIds.filter((_id: string, i: number) => (embeddedQuizQueries[i]?.data?.attempts || []).some((a: any) => a.passed)),
    submittedAssignmentIds: req.assignmentIds.filter((_id: string, i: number) => !!embeddedAssignmentQueries[i]?.data?.submission),
    knowledgeCheck: knowledgeCheck ? (checkResult ? 'answered' : 'open') : 'none',
  };
  const blockers = checkingProgress ? [] : lessonBlockers(req, lessonState);

  const allLessons = modules.flatMap((m: any) => m.lessons || []);
  const currentIndex = allLessons.findIndex((l: any) => l.id === lessonId);
  const prevLessonInfo = currentIndex > 0 ? allLessons[currentIndex - 1] : null;
  const nextLessonInfo = currentIndex !== -1 && currentIndex < allLessons.length - 1 ? allLessons[currentIndex + 1] : null;
  const curModuleIndex = modules.findIndex((m: any) => (m.lessons || []).some((l: any) => l.id === lessonId));
  const curModule = curModuleIndex >= 0 ? modules[curModuleIndex] : null;

  // Keyboard shortcuts: space and the arrows drive the video, N jumps to the next section, B bookmarks, / opens Ask Soomy, ? lists them.
  // Only while the picture itself is not focused (it handles its own keys) and never while typing.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('[data-video-stage]')) return;
      const act = shortcutFor(e);
      if (!act) return;
      const hasIv = !!document.querySelector('[data-video-stage]');
      const plain = document.querySelector<HTMLVideoElement>('.lesson-scroll video');
      if (act === 'toggle' || act === 'back' || act === 'forward') {
        if (hasIv && lessonId) sendPlayerCommand(act === 'toggle' ? { lessonId, cmd: 'toggle' } : { lessonId, cmd: 'skip', seconds: act === 'back' ? -5 : 5 });
        else if (plain) { if (act === 'toggle') { if (plain.paused) void plain.play().catch(() => undefined); else plain.pause(); } else plain.currentTime = Math.max(0, plain.currentTime + (act === 'back' ? -5 : 5)); }
        else if (act === 'forward' && nextLessonInfo && lesson?.completed) navigate(`/course-player/${courseId}/lesson/${nextLessonInfo.id}`);
        else if (act === 'back' && prevLessonInfo) navigate(`/course-player/${courseId}/lesson/${prevLessonInfo.id}`);
        else return;
      } else if (act === 'next-section') {
        const box = document.querySelector('.lesson-scroll');
        if (!box) return;
        const top = box.getBoundingClientRect().top;
        const next = Array.from(box.querySelectorAll<HTMLElement>('[data-section],#lesson-read')).find(el => el.getBoundingClientRect().top - top > 24);
        if (next) box.scrollTo({ top: box.scrollTop + next.getBoundingClientRect().top - top - 12, behavior: 'smooth' });
        else box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
      } else if (act === 'bookmark') { setSidePanel('notes'); setBookmarkSignal(n => n + 1); }
      else if (act === 'panel') setSidePanel(p => (p === 'ai' ? 'none' : 'ai'));
      else if (act === 'help') setShortcutsOpen(o => !o);
      e.preventDefault();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [nextLessonInfo, prevLessonInfo, navigate, courseId, lessonId, lesson?.completed]);

  // Autoplay Effect
  useEffect(() => {
    if (autoplayCountdown === null) return;
    if (autoplayCountdown === 0) {
      setAutoplayCountdown(null);
      if (nextLessonInfo) {
        navigate(`/course-player/${courseId}/lesson/${nextLessonInfo.id}`);
      }
      return;
    }
    autoplayTimerRef.current = setTimeout(() => {
      setAutoplayCountdown(prev => prev! - 1);
    }, 1000);
    return () => clearTimeout(autoplayTimerRef.current);
  }, [autoplayCountdown, nextLessonInfo, navigate, courseId]);

  if (courseLoading || userLoading) return <PlayerSkeleton />;


  // Mark Complete stays disabled until the student has done every piece of the lesson (see the rules above) and has spent a little time on it,
  // so a lesson cannot be completed (and a certificate cannot be earned) by clicking through.
  const status = lessonStatus({ completed: !!lesson?.completed, checking: checkingProgress, blockers: blockers.length, waitSeconds: gate.left });
  const canMarkComplete = status === 'ready';
  const blockerText = blockers.map(b => b.message).join(' ');
  const markCompleteBlockedReason = checkingProgress
    ? 'Checking your progress'
    : blockers.length
    ? blockers[0].message + (blockers.length > 1 ? ` ${blockers.length - 1} more to go.` : '')
    : !engagedEnough
    ? nextUnlocksIn(gate.left)
    : '';
  // Why the next lesson is still closed. Empty once this lesson is complete.
  const nextLockedReason = lesson?.completed ? '' : (blockerText || 'Mark this lesson complete first.');

  const goNext = () => { if (nextLessonInfo) navigate(`/course-player/${courseId}/lesson/${nextLessonInfo.id}`); else navigate(`/courses/${courseId}/review`); };
  const totalLessons = allLessons.length;
  const completedLessons = allLessons.filter((l: any) => l.completed).length;
  const courseProg = courseProgressOf({ total: totalLessons, done: completedLessons });
  const progressPercent = courseProg.percent;

  const toggleModule = (modId: string) => {
    setCollapsedModules(prev => {
      const next = new Set(prev);
      next.has(modId) ? next.delete(modId) : next.add(modId);
      return next;
    });
  };

  // Video logic
  let videoSrc = '';
  if (lesson?.video_url) {
    const savedTime = localStorage.getItem(`spotclm_vid_time_${lessonId}`) || '0';
    if (lesson.video_url.includes('youtube.com') || lesson.video_url.includes('youtu.be')) {
      const vidId = lesson.video_url.split('v=')[1]?.split('&')[0] || lesson.video_url.split('/').pop();
      videoSrc = `https://www.youtube.com/embed/${vidId}?start=${Math.floor(Number(savedTime))}`;
    } else if (lesson.video_url.includes('cloudflarestream.com')) {
      videoSrc = lesson.video_url + (lesson.video_url.includes('?') ? '&' : '?') + `startTime=${savedTime}s`;
    } else {
      videoSrc = lesson.video_url;
    }
  }

  // Sanitized content
  const cleanContent = DOMPurify.sanitize(lesson?.content_body || '');

  let blocks: any[] = [];
  if (lesson?.content_type === 'blocks' && lesson?.content_body) {
    try {
      blocks = JSON.parse(lesson.content_body);
    } catch {}
  }

  // How the lesson is laid out: the video first, then the notes, then the checks.
  const sectionsList: any[] = Array.isArray(lesson?.sections) ? lesson.sections : [];
  const ivSections = sectionsList.filter((x: any) => x.section_type === 'interactive_video');
  const readSections = sectionsList.filter((x: any) => x.section_type !== 'interactive_video' && x.section_type !== SUMMARY_BLOCK);
  // X13: the lesson offers a one-page summary, built here from the lesson's own text when the learner asks for it.
  const offersSummary = sectionsList.some((x: any) => x.section_type === SUMMARY_BLOCK);
  const downloadSummary = () => {
    const sum = summaryOf(lesson?.title || 'Lesson', readSections.filter((x: any) => x.section_type === 'markdown').map((x: any) => String(x.content || '')));
    const url = URL.createObjectURL(new Blob([summaryHtml(sum, course?.title || '')], { type: 'text/html' }));
    const a = document.createElement('a'); a.href = url; a.download = summaryFileName(lesson?.title || 'lesson'); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const ivContents = ivSections.map((x: any) => parseContent(x.content || '')).filter(Boolean) as IVContent[];
  const ivProgress = ivContents.map(c => ({ c, p: videoProgressQuery.data?.videos.find(v => v.videoId === c.videoId) }));
  const totalCheckpoints = ivContents.reduce((n, c) => n + c.checkpoints.length, 0);
  const answeredCheckpoints = ivProgress.reduce((n, { c, p }) => n + c.checkpoints.filter(cp => p?.answers && p.answers[cp.sceneId]).length, 0);
  const hasTopVideo = lesson?.content_type === 'video' && !!videoSrc;
  const hasWatch = hasTopVideo || ivSections.length > 0;
  const hasRead = readSections.length > 0 || (sectionsList.length === 0 && (blocks.length > 0 || !!cleanContent));
  const hasCheck = !!knowledgeCheck || totalCheckpoints > 0;
  const watchDone = ivSections.length > 0 ? ivProgress.length > 0 && ivProgress.every(({ p }) => !!p?.completed) : !!lesson?.completed;
  const checkDone = (!knowledgeCheck || !!checkResult) && answeredCheckpoints >= totalCheckpoints;

  // The notes: text to read, and the exercises, quizzes and assignments the author placed between the chapters.
  const readerItems: ReaderItem[] = [];
  if (readSections.length > 0) {
    for (const x of readSections) {
      if (x.section_type === 'markdown') { readerItems.push({ key: x.id, kind: 'text', content: String(x.content || '') }); continue; }
      const anchorId = x.section_type === 'exercise' ? (parseContentId(x.content, 'exerciseId') && `ex-${parseContentId(x.content, 'exerciseId')}`)
        : x.section_type === 'quiz' ? (parseContentId(x.content, 'quizId') && `quiz-${parseContentId(x.content, 'quizId')}`)
        : x.section_type === 'assignment' ? (parseContentId(x.content, 'assignmentId') && `asn-${parseContentId(x.content, 'assignmentId')}`) : undefined;
      readerItems.push({
        key: x.id, kind: 'block', anchorId: anchorId || undefined,
        node: (
          <SectionFrame kind={FRAME_KIND[x.section_type as string] || 'image'} title={x.title || undefined} minutes={sectionMinutes(FRAME_KIND[x.section_type as string] || 'image')}>
            {x.section_type === 'video' && <VideoSection content={x.content} />}
            {x.section_type === 'image' && <ImageSection content={x.content} />}
            {x.section_type === 'ppt' && <PptSection content={x.content} />}
            {x.section_type === 'quiz' && <QuizSection content={x.content} onOpen={openQuiz} />}
            {x.section_type === 'assignment' && <AssignmentSection content={x.content} />}
            {x.section_type === 'exercise' && <ExerciseSection content={x.content} lessonId={lessonId!} />}
          </SectionFrame>
        ),
      });
    }
  } else if (lesson?.content_type === 'blocks' && blocks.length > 0) {
    for (const b of blocks) {
      if (b.type === 'markdown') readerItems.push({ key: b.id, kind: 'text', content: String(b.content || '') });
      else readerItems.push({ key: b.id, kind: 'block', node: <>{b.type === 'video' && <VideoSection content={b.content} />}{b.type === 'image' && <ImageSection content={b.content} />}{b.type === 'ppt' && <PptSection content={b.content} />}</> });
    }
  } else if (cleanContent) {
    readerItems.push({ key: 'legacy', kind: 'block', node: <div className={LESSON_PROSE} dangerouslySetInnerHTML={{ __html: cleanContent }} /> });
  }
  const hasReadableText = readerItems.some(i => i.kind === 'text');
  const readMinutes = sectionMinutes('reading', { text: readerItems.filter(i => i.kind === 'text').map(i => (i as any).content).join(' ') });

  // The lesson's own ring, and the list of what is left.
  // A finished lesson counts its notes as read (the ring and the checklist must not say "0 read" on a complete lesson).
  const parts = progressParts(req, lessonState, hasReadableText ? (lesson?.completed ? 1 : readFraction) : null);
  const lessonPct = lessonPercent(parts, !!lesson?.completed, { ready: status === 'ready', waitFraction: gate.total > 0 ? 1 - gate.left / gate.total : 1 });
  const firstUndone = (prefix: string, ids: string[], done: string[]) => { const id = ids.find(i => !done.includes(i)); return id ? `${prefix}-${id}` : null; };
  // The first stretch of a required video that has not been played yet (a seek or a resume can leave a few seconds out).
  const unwatchedGap = (() => {
    for (const { c, p } of ivProgress) {
      if (p?.completed || !req.videos.some(v => v.videoId === c.videoId && v.watchRequired)) continue;
      const at = firstUnwatched(p?.watched || [], c.duration);
      if (at !== null) return { videoId: c.videoId, at };
    }
    return null;
  })();
  const checklistRows: ChecklistRow[] = parts.map(p => {
    const isDone = p.done >= p.total - 1e-9;
    const base = { key: p.key, label: p.label, done: isDone, fraction: p.total ? p.done / p.total : 0 };
    switch (p.key) {
      case 'video': {
        // Never round up to 100% while the gate is still shut: show how far it is and send the student to the part not played yet.
        const shown = isDone ? 100 : Math.min(99, Math.floor(base.fraction * 100));
        const gap = isDone ? null : unwatchedGap;
        return { ...base, detail: gap ? `${shown}% watched · from ${formatTime(gap.at)} not played yet` : `${shown}% watched`,
          actionLabel: gap ? 'Watch the rest' : 'Watch',
          onAction: () => { scrollToId('lesson-watch'); if (gap) window.setTimeout(() => requestSeek({ lessonId: lessonId!, videoId: gap.videoId, time: gap.at }), 350); } };
      }
      case 'questions': return { ...base, detail: `${Math.round(p.done)} of ${p.total} answered`, actionLabel: 'Answer', onAction: () => { scrollToId('lesson-watch'); window.setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_VIDEO_QUESTION, { detail: { lessonId } })), 350); } };
      case 'notes': return { ...base, recommended: true, detail: `${Math.round(p.done * 100)}% read`, actionLabel: 'Read', onAction: () => scrollToId('lesson-read') };
      case 'exercises': return { ...base, detail: `${Math.round(p.done)} of ${p.total} finished`, actionLabel: 'Open', onAction: () => scrollToId(firstUndone('ex', req.exercises.map(e => e.exerciseId), lessonState.completedExerciseIds) || 'lesson-read') };
      case 'quizzes': return { ...base, detail: `${Math.round(p.done)} of ${p.total} passed`, actionLabel: 'Start', onAction: () => scrollToId(firstUndone('quiz', req.quizIds, lessonState.passedQuizIds) || 'lesson-read') };
      case 'assignments': return { ...base, detail: `${Math.round(p.done)} of ${p.total} submitted`, actionLabel: 'Open', onAction: () => scrollToId(firstUndone('asn', req.assignmentIds, lessonState.submittedAssignmentIds) || 'lesson-read') };
      default: return { ...base, detail: isDone ? 'Answered' : 'Not answered yet', actionLabel: 'Answer', onAction: () => scrollToId('lesson-check') };
    }
  });
  const flatLessons = allLessons.map((l: any) => ({ id: l.id as string, title: String(l.title || 'the lesson before it'), completed: !!l.completed, isPreview: !!l.is_preview }));
  const lockedBecause = lessonId ? finishFirstText(flatLessons, lessonId) : null;
  const ringFor = (l: any) => (l.id === lessonId ? lessonPct : l.completed ? 100 : courseProgress?.lessons?.[l.id]?.percent ?? 0);

  const renderSidebar = () => (
    <div className="flex flex-col h-full">
      <div className="p-4 border-b border-[color:var(--glass-line)] flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(`/courses/${course?.id}`)} aria-label="Back to the course page" className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-control border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0">
            <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
          </button>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold tracking-tight"><span className="text-indigo-600 dark:text-white">Spot</span><span className="text-sky-700 dark:text-indigo-400">CLM</span> <span className="font-normal text-slate-500">Academy</span></p>
            <h3 className="mt-0.5 font-medium text-sm text-slate-900 dark:text-white truncate">{course?.title}</h3>
          </div>
        </div>
        <div>
          <div className="flex justify-between items-baseline text-xs mb-2">
            <span className="tabular text-slate-900 dark:text-white">{courseProg.label}</span>
            <span className="tabular text-slate-500">{progressPercent}%</span>
          </div>
          <div role="progressbar" aria-label="Your progress in this course" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPercent} className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div className="h-full rounded-full bg-gradient-to-r from-sky-500 to-indigo-600 transition-[width] duration-700 dark:from-sky-400 dark:to-sky-300" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto pb-4">
        {modules.map((mod: any, i: number) => {
          const modLessons = mod.lessons || [];
          const modCompleted = modLessons.filter((l: any) => l.completed).length;
          const isCollapsed = collapsedModules.has(mod.id);
          return (
            <div key={mod.id} className="border-b border-[color:var(--glass-line)] last:border-0">
              <button
                onClick={() => toggleModule(mod.id)}
                className="w-full px-4 py-2.5 hover:bg-white/50 dark:hover:bg-white/5 border-b border-[color:var(--glass-line)] flex items-center justify-between gap-2 transition-colors"
              >
                <div className="text-left">
                  <h4 className="font-mono text-xs text-slate-500 mb-0.5">Module {i + 1}</h4>
                  <p className="font-medium text-sm text-slate-900 dark:text-white leading-tight line-clamp-1">{stripModulePrefix(mod.title)}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className={`tabular text-xs ${modCompleted === modLessons.length && modLessons.length > 0 ? 'text-slate-900 dark:text-white' : 'text-slate-500'}`}>
                    {modCompleted}/{modLessons.length}
                  </span>
                  {isCollapsed ? <ChevronDown className="w-4 h-4 text-slate-400" /> : <ChevronUp className="w-4 h-4 text-slate-400" />}
                </div>
              </button>
              <AnimatePresence initial={false}>
                {!isCollapsed && (
                  <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden">
                    {modLessons.map((l: any) => {
                      const isActive = l.id === lessonId;
                      const locked = !isActive && !lessonAvailable(flatLessons, l.id);
                      const pct = ringFor(l);
                      return (
                        <button
                          key={l.id}
                          disabled={locked}
                          title={locked ? (finishFirstText(flatLessons, l.id)?.sentence || 'Opens when you finish the lessons before it') : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => { navigate(`/course-player/${courseId}/lesson/${l.id}`); setMobileMenuOpen(false); }}
                          onPointerEnter={() => { if (!locked) void queryClient.prefetchQuery(lessonQuery(l.id)); }}
                          onFocus={() => { if (!locked) void queryClient.prefetchQuery(lessonQuery(l.id)); }}
                          className={`w-full text-left px-4 py-2.5 flex items-center gap-3 transition-colors border-l-2 disabled:cursor-not-allowed ${
 isActive ? 'bg-white dark:bg-slate-800/70 border-indigo-600 dark:border-indigo-400' : locked ? 'border-transparent opacity-60' : 'hover:bg-white/70 dark:hover:bg-slate-800/40 border-transparent'
 }`}
                        >
                          <ProgressRing percent={pct} size={24} stroke={3} locked={locked} label={`${l.title}: progress`} />
                          <div className="flex-1 min-w-0">
                            <p className={`text-sm truncate leading-tight ${isActive ? 'font-medium text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>{l.title}</p>
                            <p className="font-mono text-xs text-slate-500 mt-0.5">
                              {locked ? 'Locked' : l.completed ? 'Complete' : pct > 0 ? `${pct}% done` : (l.video_duration_minutes ? `${l.video_duration_minutes} min` : 'Not started')}
                              {!locked && !l.completed && pct > 0 && l.video_duration_minutes ? ` · ${l.video_duration_minutes} min` : ''}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div 
      className="player-shell flex h-[100dvh] overflow-hidden"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <Helmet><title>{`${lesson?.title || allLessons.find((l: any) => l.id === lessonId)?.title || 'Lesson'} | SpotCLM Academy`}</title></Helmet>

      {/* Desktop Sidebar */}
      {!theaterMode && (
        <div className={`${outlineOpen ? 'hidden xl:flex' : 'hidden'} w-72 2xl:w-80 glass-pane border-r border-[color:var(--glass-line)] overflow-hidden flex-col shrink-0 transition-colors duration-300 ease-in-out`} id="lesson-outline" data-tour="outline">
          {renderSidebar()}
        </div>
      )}

      {/* Mobile Sidebar Drawer */}
      <Dialog open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} aria-label="Lesson list" className="relative z-50 xl:hidden">
        <DialogBackdrop className="fixed inset-0 bg-black/50" />
        <div className="fixed inset-0 flex">
          <DialogPanel className="relative mr-auto flex w-full max-w-xs flex-col bg-[color:var(--glass-bg-strong)] backdrop-blur-xl">
            <div className="absolute right-0 top-0 -mr-12 pt-4">
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="ml-1 flex h-10 w-10 items-center justify-center rounded-full focus:outline-none">
                <X className="h-6 w-6 text-white" aria-hidden="true" />
              </button>
            </div>
            {renderSidebar()}
          </DialogPanel>
        </div>
      </Dialog>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-full overflow-clip relative min-w-0">
        {/* Header: where you are, how far along, and the lesson tools */}
        <header className="@container relative shrink-0 h-14 flex items-center gap-2 pl-2 pr-2 sm:gap-3 sm:pl-4 sm:pr-4 glass-bar">
          <button onClick={() => navigate(`/courses/${course?.id || courseId}`)} aria-label="Back to the course page" className="sm:hidden inline-flex items-center justify-center h-11 w-11 shrink-0 rounded-control text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
            <ArrowLeft className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button onClick={() => setMobileMenuOpen(true)} aria-label="Open lesson list" className="hidden sm:inline-flex xl:hidden items-center justify-center h-11 w-11 shrink-0 rounded-control text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
            <Menu className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />
          </button>
          <button onClick={toggleOutline} aria-label={outlineOpen ? 'Hide the outline' : 'Show the outline'} aria-expanded={outlineOpen} aria-controls="lesson-outline" title={outlineOpen ? 'Hide the outline' : 'Show the outline'} className="hidden xl:inline-flex items-center justify-center h-11 w-11 shrink-0 rounded-control text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
            {outlineOpen ? <PanelLeftClose className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" /> : <PanelLeftOpen className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" />}
          </button>
          <nav aria-label="Where you are" data-tour="where" className="min-w-0 flex-1 flex items-center gap-2.5 text-sm">
            <span className="sm:hidden truncate font-medium text-slate-900 dark:text-white">{course?.title}</span>
            {!outlineOpen && <span className="hidden xl:block truncate max-w-[14rem] text-slate-500">{course?.title}</span>}
            {!outlineOpen && curModule && <ChevronRight className="hidden xl:block w-3.5 h-3.5 shrink-0 text-slate-400" strokeWidth={1.5} aria-hidden="true" />}
            {curModule && (
              <span className="hidden min-w-0 items-center gap-2.5 sm:flex">
                <span className="shrink-0 rounded-full bg-indigo-50 px-2.5 py-1 font-mono text-xs font-medium text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-300">Module {curModuleIndex + 1}</span>
                <span className="truncate font-medium text-slate-900 dark:text-white" title={stripModulePrefix(curModule.title)}>{stripModulePrefix(curModule.title)}</span>
              </span>
            )}
          </nav>
          {lesson && (
            <button data-tour="lesson-progress-chip" onClick={() => scrollToId('lesson-progress')} aria-label={`This lesson: ${lessonPct}% done. Show what is left.`} title="Show what is left in this lesson" className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border border-slate-200 pl-1 pr-1 @3xl:pr-3.5 text-xs text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-900">
              <ProgressRing percent={lessonPct} size={30} stroke={3} decorative />
              <span className="hidden @3xl:block whitespace-nowrap">{currentIndex >= 0 && <>Lesson <span className="tabular font-medium text-slate-900 dark:text-white">{currentIndex + 1}</span> of {totalLessons} · </>}<span className="tabular font-medium text-slate-900 dark:text-white">{lessonPct}%</span> done</span>
            </button>
          )}
          {/* Wide: the three learning tools in one group, everything else under More. Phones: one "Tools" button that opens a sheet. */}
          <div role="toolbar" aria-label="Lesson tools" data-tour="tools" className="hidden shrink-0 items-center gap-0.5 rounded-full bg-slate-100 p-0.5 dark:bg-slate-900 sm:flex">
            <ToolButton icon={Lightbulb} label="Ask Soomy" active={sidePanel === 'ai'} onClick={() => setSidePanel(sidePanel === 'ai' ? 'none' : 'ai')} />
            <ToolButton icon={StickyNote} label="Notes" active={sidePanel === 'notes'} onClick={() => setSidePanel(sidePanel === 'notes' ? 'none' : 'notes')} />
            <ToolButton icon={MessageCircle} label="Q&A" active={sidePanel === 'discussion'} onClick={() => setSidePanel(sidePanel === 'discussion' ? 'none' : 'discussion')} />
          </div>
          <DropMenu as="div" className="relative hidden shrink-0 sm:block" data-tour="more">
            <MenuButton aria-label="More lesson options" title="More" className={`inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors data-[open]:bg-slate-100 dark:data-[open]:bg-slate-800 ${sidePanel === 'feedback' || theaterMode ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'}`}>
              <Ellipsis className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" /><span className="hidden @4xl:inline">More</span>
            </MenuButton>
            <MenuItems anchor="bottom end" className="z-50 [--anchor-gap:8px] w-64 origin-top-right rounded-card border border-slate-200 bg-white p-1.5 shadow-floating outline-none focus:outline-none focus-visible:outline-none dark:border-slate-800 dark:bg-slate-900">
              {([
                { icon: Flag, label: 'Feedback', hint: 'Tell us what to improve', on: () => setSidePanel(sidePanel === 'feedback' ? 'none' : 'feedback'), cls: '' },
                { icon: theaterMode ? Minimize : Maximize, label: theaterMode ? 'Leave theater view' : 'Theater view', hint: 'Hide the outline, widen the video', on: () => setTheaterMode(!theaterMode), cls: 'hidden lg:flex' },
                { icon: theme === 'dark' ? Sun : Moon, label: theme === 'dark' ? 'Light mode' : 'Dark mode', hint: 'Change the colour theme', on: toggleTheme, cls: '' },
                { icon: Keyboard, label: 'Keyboard shortcuts', hint: 'Play, seek and move between lessons', on: () => setShortcutsOpen(true), cls: 'hidden xl:flex' },
                { icon: Compass, label: 'Take the tour', hint: 'What each part of this page does', on: () => setTourOpen(true), cls: '' },
              ] as const).map(t => (
                <MenuItem key={t.label}>
                  <button type="button" onClick={t.on} className={`${t.cls || 'flex'} w-full items-start gap-3 rounded-control px-3 py-2.5 text-left data-[focus]:bg-slate-100 dark:data-[focus]:bg-slate-800`}>
                    <t.icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-slate-500" strokeWidth={1.5} aria-hidden={true} />
                    <span><span className="block text-sm font-medium text-slate-900 dark:text-white">{t.label}</span><span className="block text-xs text-slate-500">{t.hint}</span></span>
                  </button>
                </MenuItem>
              ))}
            </MenuItems>
          </DropMenu>
          {lesson && (
            <button
              disabled={!lesson.completed} onClick={goNext}
              title={!lesson.completed ? (!canMarkComplete && markCompleteBlockedReason ? markCompleteBlockedReason : 'Finish this lesson to open the next one') : undefined}
              className={`hidden sm:inline-flex h-11 shrink-0 items-center gap-1.5 rounded-control px-3.5 text-sm font-medium transition-colors ${lesson.completed ? 'bg-indigo-600 text-white hover:bg-indigo-700' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 cursor-not-allowed'}`}
            >
              {!lesson.completed && status === 'waiting' ? nextUnlocksIn(gate.left) : nextLessonInfo ? 'Next' : 'Finish'}
              {lesson.completed ? <ChevronRight className="w-4 h-4" strokeWidth={1.5} aria-hidden="true" /> : <Lock className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />}
            </button>
          )}
          <button onClick={() => setToolsOpen(true)} aria-haspopup="dialog" className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-control px-2.5 text-[13px] font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 sm:hidden">
            <Ellipsis className="h-[18px] w-[18px]" strokeWidth={1.5} aria-hidden="true" /> Tools
          </button>
          <div className="absolute inset-x-0 -bottom-px h-1.5 bg-slate-200/70 dark:bg-slate-800" aria-hidden="true">
            <div className="h-full bg-indigo-500 dark:bg-indigo-400 transition-[width] duration-700" style={{ width: `${progressPercent}%` }} />
          </div>
        </header>

        {lessonLoading ? (
          <LessonAreaSkeleton />
        ) : (lessonError as any)?.status === 423 ? (
          <div className="flex-1 overflow-y-auto px-6 pt-24 text-center">
            <div className="mx-auto flex max-w-md flex-col items-center">
              <ProgressRing percent={0} size={64} stroke={4} locked label="Locked lesson" />
              <h2 className="mt-5 text-xl font-medium text-slate-900 dark:text-white">Not open yet</h2>
              <p className="mt-2 text-slate-600 dark:text-slate-400">{lockedBecause ? lockedBecause.sentence : 'This lesson opens as soon as you complete the ones before it.'}</p>
              {firstOpenLesson(flatLessons) && (
                <button onClick={() => navigate(`/course-player/${courseId}/lesson/${firstOpenLesson(flatLessons)}`)} className="mt-6 inline-flex h-11 items-center rounded-control bg-indigo-600 px-5 text-sm font-medium text-white transition-colors hover:bg-indigo-700">{lockedBecause ? `Go to "${lockedBecause.title}"` : "Go to the lesson you're on"}</button>
              )}
            </div>
          </div>
        ) : lessonError || !lesson ? (
          <div className="flex-1 pt-32 text-center px-6">
            <AlertCircle className="w-12 h-12 text-red-400 mx-auto mb-4" />
            <h2 className="text-xl font-medium mb-2">We couldn't load this lesson</h2>
            <p className="text-slate-500 mb-6">{(lessonError as Error)?.message || 'Check your connection and refresh the page to try again.'}</p>
            <button onClick={() => navigate('/dashboard')} className="px-6 py-2.5 bg-indigo-600 text-white rounded-control font-medium">Back to your dashboard</button>
          </div>
        ) : (
          <>
            {/* Lesson Area */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950 scroll-smooth lesson-scroll">
          {lesson.content_type === 'video' && videoSrc && (
            <div id="lesson-watch" data-section="video" className="scroll-mt-16 mx-auto w-full bg-slate-900 aspect-video relative flex items-center justify-center xl:mt-6 xl:rounded-card xl:overflow-hidden" style={{ maxWidth: 'min(90rem, max(36rem, calc((100dvh - 11rem) * 16 / 9)))' }}>
              {lesson.video_url.includes('youtube.com') || lesson.video_url.includes('youtu.be') || lesson.video_url.includes('cloudflarestream.com') ? (
                <iframe
                  ref={iframeRef}
                  src={videoSrc}
                  title={`Video: ${lesson.title}`}
                  className="w-full h-full absolute inset-0"
                  allowFullScreen
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                />
              ) : (
                <video src={videoSrc} controls className="w-full h-full absolute inset-0" onLoadedMetadata={e => { e.currentTarget.playbackRate = loadSpeed(); }} onRateChange={e => saveSpeed(e.currentTarget.playbackRate)} onTimeUpdate={(e) => {
                  localStorage.setItem(`spotclm_vid_time_${lessonId}`, String(e.currentTarget.currentTime));
                }} />
              )}
              
            </div>
          )}
          <div className="mx-auto w-full max-w-[1600px] px-4 pb-24 pt-6 sm:px-6 sm:pt-8 sm:pb-16 lg:px-10">
            <div className="mb-6">
              {currentIndex >= 0 && <p className="mb-2 font-mono text-xs text-slate-500">{curModule ? `Module ${curModuleIndex + 1} · ` : ''}Lesson {currentIndex + 1} of {totalLessons}</p>}
              <h1 className="text-2xl lg:text-[1.75rem] font-medium tracking-tight text-slate-900 dark:text-white leading-tight text-balance">{lesson.title}</h1>
              <p className="mt-2 flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400">
                {hasWatch ? <MonitorPlay className="w-4 h-4 self-center" aria-hidden="true" /> : <FileText className="w-4 h-4 self-center" aria-hidden="true" />}
                <span>{hasWatch ? 'Video lesson' : 'Reading'}</span>
                {(lesson.video_duration_minutes || (!hasWatch && readMinutes)) ? <><span aria-hidden="true">·</span><span>{lesson.video_duration_minutes || readMinutes} min</span></> : null}
              </p>
            </div>

            {!lesson.completed && <LastTimeCard aids={studyAids} />}

            {/* 1. Watch: the lesson's own video comes first, sized to fit the screen. */}
            {ivSections.length > 0 && (
              <section id="lesson-watch" aria-label="Lesson video" className="scroll-mt-16 space-y-6">
                {ivSections.map((section: any, i: number) => (
                  <div key={section.id} className="mx-auto w-full" style={{ maxWidth: 'min(90rem, max(36rem, calc((100dvh - 12rem) * 16 / 9)))' }}>
                    <SectionFrame kind="video" title={ivContents[i]?.title || section.title || lesson.title} minutes={sectionMinutes('video', { videoMinutes: ivContents[i] ? Math.round(ivContents[i].duration / 60) : lesson.video_duration_minutes })} bare>
                    <InteractiveVideoSection content={section.content} lessonId={lessonId!} onNext={nextLessonInfo ? () => navigate(`/course-player/${courseId}/lesson/${nextLessonInfo.id}`) : undefined} nextLocked={nextLockedReason || undefined} onShowChecklist={() => scrollToId('lesson-progress')} />
                    </SectionFrame>
                  </div>
                ))}
              </section>
            )}

            {/* 2. What is left in this lesson, and how far along it is. */}
            {(checklistRows.length > 0 || lesson.completed) && (
              <div className={hasWatch ? 'mt-8' : ''}>
                <LessonChecklist
                  percent={lessonPct} rows={checklistRows} completed={!!lesson.completed} checking={checkingProgress}
                  ready={status === 'ready'} canClick={canMarkComplete} waitSeconds={blockers.length === 0 ? gate.left : 0}
                  next={nextLessonInfo ? { title: nextLessonInfo.title, onGo: () => navigate(`/course-player/${courseId}/lesson/${nextLessonInfo.id}`) } : undefined}
                />
              </div>
            )}

            {/* 3. Read: the written lesson, laid out as a place to read. */}
            {hasRead && readerItems.length > 0 && (
              <div className="mt-10">
                <LessonReader
                  lessonId={lessonId!} items={readerItems} onProgress={setReadFraction}
                  footer={lesson.pdf_url || offersSummary ? (
                    <div className="p-5 bg-white dark:bg-slate-900 rounded-card border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 flex-wrap">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-control"><FileText className="w-5 h-5" strokeWidth={1.5} aria-hidden="true" /></div>
                        <div>
                          <h3 className="font-medium text-slate-900 dark:text-white text-sm">Lesson resources</h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400">{lesson.pdf_url && offersSummary ? 'The companion PDF guide, and a one-page summary to print or keep.' : lesson.pdf_url ? 'Download the companion PDF guide.' : 'A one-page summary of this lesson to print or keep.'}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {offersSummary && <button type="button" onClick={downloadSummary} className="inline-flex items-center min-h-[44px] px-4 font-medium text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:shadow-sm transition-colors text-slate-700 dark:text-slate-300">Download summary</button>}
                        {lesson.pdf_url && <a href={lesson.pdf_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] px-4 font-medium text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:shadow-sm transition-colors text-slate-700 dark:text-slate-300">Download PDF</a>}
                      </div>
                    </div>
                  ) : undefined}
                />
              </div>
            )}

            {/* 4. Check: the video's questions and the lesson's Knowledge Check, in one place. */}
            {hasCheck && (
              <div className="mt-10"><SectionFrame kind="check" id="lesson-check" title="Check your understanding" minutes={sectionMinutes('check')} bare>
              <section aria-label="Check your understanding" className="overflow-hidden rounded-card border border-slate-200 bg-white shadow-rest dark:border-slate-800 dark:bg-slate-900">
                <div className="space-y-4 px-5 py-6 sm:px-8">

                {totalCheckpoints > 0 && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-control border border-slate-200 dark:border-slate-800 p-4">
                    <div className="flex items-center gap-3">
                      {answeredCheckpoints >= totalCheckpoints
                        ? <CheckCircle2 className="w-6 h-6 text-slate-500 shrink-0" strokeWidth={1.5} aria-hidden="true" />
                        : <span aria-hidden="true" className="w-6 h-6 shrink-0 rounded-full border border-slate-400" />}
                      <div>
                        <p className="font-medium text-slate-900 dark:text-white">Questions in the video</p>
                        <p className="text-sm text-slate-600 dark:text-slate-400">{answeredCheckpoints} of {totalCheckpoints} answered</p>
                      </div>
                    </div>
                    {answeredCheckpoints < totalCheckpoints && (
                      <button
                        onClick={() => {
                          document.getElementById('lesson-watch')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          window.setTimeout(() => window.dispatchEvent(new CustomEvent(OPEN_VIDEO_QUESTION, { detail: { lessonId } })), 350);
                        }}
                        className="inline-flex items-center min-h-[44px] px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium"
                      >
                        Answer in the video
                      </button>
                    )}
                  </div>
                )}

                {knowledgeCheck && (
                  <div className="rounded-control border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
                    <p className="font-medium text-slate-900 dark:text-white mb-5 text-lg leading-snug">{knowledgeCheck.question_text}</p>
                    <div className="space-y-3 mb-6">
                      {(knowledgeCheck.options || []).map((option: string) => {
                        const isSelected = selectedAnswer === option;
                        const isCorrect = checkResult && option === checkResult.correctAnswer;
                        const isWrong = checkResult && isSelected && !checkResult.isCorrect;

                        return (
                          <button
                            key={option}
                            disabled={!!checkResult}
                            onClick={() => !checkResult && setSelectedAnswer(option)}
                            aria-pressed={isSelected}
                            className={`w-full text-left px-4 py-3 min-h-[48px] rounded-control border transition-colors font-medium text-sm flex items-center gap-3 ${
 isCorrect ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-900 dark:text-emerald-200' :
 isWrong ? 'border-rose-400 bg-rose-50 dark:bg-rose-900/20 text-rose-800 dark:text-rose-300' :
 isSelected ? 'border-indigo-600 dark:border-indigo-400 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white' :
 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
 }`}
                          >
                            <span aria-hidden="true" className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
 isCorrect ? 'border-emerald-500 bg-emerald-500' :
 isWrong ? 'border-rose-400 bg-rose-400' :
 isSelected ? 'border-indigo-600 bg-indigo-600' : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800'
 }`}>
                              {(isCorrect || isSelected) && <span className="w-2 h-2 rounded-full bg-white" />}
                            </span>
                            <span className="flex-1">{option}</span>
                          </button>
                        );
                      })}
                    </div>

                    {checkResult ? (
                      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} aria-live="polite" className={`p-4 rounded-control flex gap-3 ${checkResult.isCorrect ? 'bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800' : 'bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800'}`}>
                        {checkResult.isCorrect ? <CheckCheck className="w-6 h-6 text-emerald-600 shrink-0" aria-hidden="true" /> : <AlertCircle className="w-6 h-6 text-rose-600 shrink-0" aria-hidden="true" />}
                        <div>
                          <p className={`font-medium ${checkResult.isCorrect ? 'text-emerald-900 dark:text-emerald-300' : 'text-rose-800 dark:text-rose-300'}`}>
                            {checkResult.isCorrect ? 'Correct' : 'Not quite right'}
                          </p>
                          {checkResult.explanation && <p className="text-sm text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">{checkResult.explanation}</p>}
                        </div>
                      </motion.div>
                    ) : (
                      <div className="flex justify-end">
                        <HapticButton
                          disabled={!selectedAnswer || submitKcMutation.isPending}
                          onClick={() => submitKcMutation.mutate()}
                          className="px-6 min-h-[48px] bg-slate-900 dark:bg-white hover:opacity-90 disabled:opacity-50 text-white dark:text-slate-900 font-medium rounded-control transition-opacity flex items-center justify-center gap-2"
                        >
                          {submitKcMutation.isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Submit answer'}
                        </HapticButton>
                      </div>
                    )}
                  </div>
                )}
                </div>
              </section>
              </SectionFrame></div>
            )}

            {/* 5. Recap: three points and two practice questions, only when an author approved them. */}
            <LessonRecap aids={studyAids} lessonId={lessonId!} />
          </div>
        </div>

        {/* "Up next": always in view, above the action bar, with a way to cancel */}
        <AnimatePresence>
          {autoplayCountdown !== null && nextLessonInfo && (
            <motion.div role="alertdialog" aria-live="polite" aria-label="Up next" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
              className="absolute inset-x-3 bottom-[4.5rem] z-40 mx-auto flex max-w-xl items-center gap-4 rounded-card border border-slate-200 bg-white p-4 shadow-floating dark:border-slate-700 dark:bg-slate-900">
              <ProgressRing percent={Math.round(((5 - autoplayCountdown) / 5) * 100)} size={40} stroke={4} decorative />
              <div className="min-w-0 flex-1">
                <p className="text-xs text-slate-500">Lesson complete. Up next in {autoplayCountdown} seconds</p>
                <p className="truncate text-sm font-medium text-slate-900 dark:text-white">{nextLessonInfo.title}</p>
              </div>
              <HapticButton onClick={() => setAutoplayCountdown(0)} className="inline-flex h-10 items-center rounded-control bg-indigo-600 px-4 text-sm font-medium text-white hover:bg-indigo-700">Play now</HapticButton>
              <HapticButton onClick={() => setAutoplayCountdown(null)} className="inline-flex h-10 items-center rounded-control border border-slate-200 px-4 text-sm font-medium text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Cancel</HapticButton>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Actions: one slim row. A locked "Mark complete" explains itself in the same row. */}
        <div className="shrink-0 glass-bar border-t border-[color:var(--glass-line)]">
          {!lesson.completed && !canMarkComplete && markCompleteBlockedReason && (
            <p aria-hidden="true" className="sm:hidden flex items-center gap-1.5 px-4 py-1.5 text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800"><Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />{markCompleteBlockedReason}</p>
          )}
          <div data-tour="actions" className="page-frame page-frame--wide flex min-h-14 items-center gap-2 pb-[env(safe-area-inset-bottom)] sm:gap-3">
            <button
              disabled={!prevLessonInfo}
              onClick={() => prevLessonInfo && navigate(`/course-player/${courseId}/lesson/${prevLessonInfo.id}`)}
              aria-label="Previous lesson"
              className={`hidden sm:inline-flex items-center gap-1.5 h-11 px-2.5 sm:px-3 rounded-control text-sm font-medium transition-colors ${prevLessonInfo ? 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800' : 'text-slate-300 dark:text-slate-700 cursor-not-allowed'}`}
            >
              <ChevronLeft className="w-4 h-4" strokeWidth={1.5} /> <span className="hidden sm:inline">Previous</span>
            </button>

            <div className="min-w-0 flex-1 text-xs text-slate-500">
              <p id="mark-complete-hint" className="sr-only">{!lesson.completed && !canMarkComplete ? markCompleteBlockedReason : ''}</p>
              {!lesson.completed && !canMarkComplete && markCompleteBlockedReason ? (
                <p aria-hidden="true" className="hidden sm:flex items-center gap-1.5 truncate"><Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} /><span className="truncate">{markCompleteBlockedReason}</span></p>
              ) : currentIndex >= 0 ? (
                <p className="hidden sm:block font-mono tabular">Lesson {currentIndex + 1} of {totalLessons}</p>
              ) : null}
            </div>

            {lesson.completed ? (
              <span className="inline-flex items-center gap-1.5 px-1 text-sm font-medium text-slate-700 dark:text-slate-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.5} /> Completed
              </span>
            ) : (
              <HapticButton
                onClick={() => markCompleteMutation.mutate()}
                disabled={markCompleteMutation.isPending || !canMarkComplete}
                title={markCompleteBlockedReason || undefined}
                aria-describedby={!canMarkComplete ? 'mark-complete-hint' : undefined}
                className="inline-flex flex-1 sm:flex-none justify-center items-center gap-1.5 h-11 px-4 rounded-control text-sm font-medium whitespace-nowrap bg-indigo-600 hover:bg-indigo-700 text-white transition-colors disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed"
              >
                {markCompleteMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : status === 'waiting' ? <><ProgressRing percent={Math.round((1 - gate.left / gate.total) * 100)} size={18} stroke={2.5} decorative /> {nextUnlocksIn(gate.left)}</> : <><CheckCircle2 className="w-4 h-4" strokeWidth={1.5} /> Mark complete</>}
              </HapticButton>
            )}

            <HapticButton
              disabled={!lesson.completed}
              title={!lesson.completed ? 'Finish this lesson to open the next one' : undefined}
              onClick={goNext}
              className={`hidden sm:inline-flex items-center gap-1.5 h-11 px-4 rounded-control text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${!lesson.completed ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed' : 'bg-indigo-600 hover:bg-indigo-700 text-white'}`}
            >
              <span className="hidden sm:inline">{nextLessonInfo ? 'Next lesson' : 'Finish course'}</span><span className="sm:hidden">{nextLessonInfo ? 'Next' : 'Finish'}</span> {lesson.completed ? <ChevronRight className="w-4 h-4" strokeWidth={1.5} /> : <Lock className="w-3.5 h-3.5" strokeWidth={1.5} aria-hidden="true" />}
            </HapticButton>
          </div>
          {/* Phones: one 56 px bar with a label under every icon */}
          <nav aria-label="Lesson navigation" className="sm:hidden grid grid-cols-4 border-t border-slate-200 dark:border-slate-800 pb-[env(safe-area-inset-bottom)]">
            {([
              { label: 'Previous', icon: ChevronLeft, off: !prevLessonInfo, on: () => prevLessonInfo && navigate(`/course-player/${courseId}/lesson/${prevLessonInfo.id}`), pressed: undefined },
              { label: 'Outline', icon: ListTree, off: false, on: () => setMobileMenuOpen(true), pressed: undefined },
              { label: 'Ask Soomy', icon: Lightbulb, off: false, on: () => setSidePanel(p => (p === 'ai' ? 'none' : 'ai')), pressed: sidePanel === 'ai' },
              { label: nextLessonInfo ? 'Next' : 'Finish', icon: lesson.completed ? ChevronRight : Lock, off: !lesson.completed, on: goNext, pressed: undefined },
            ] as const).map(b => (
              <button key={b.label} onClick={b.on} disabled={b.off} aria-pressed={b.pressed}
                title={b.label === 'Next' && b.off ? (markCompleteBlockedReason || 'Finish this lesson to open the next one') : undefined}
                className={`flex h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium transition-colors disabled:text-slate-300 dark:disabled:text-slate-600 ${b.pressed ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-700 dark:text-slate-300'}`}>
                <b.icon className="h-5 w-5" strokeWidth={1.5} aria-hidden={true} />{b.label}
              </button>
            ))}
          </nav>
        </div>
            {quizOpen && (
              <div className="absolute inset-x-0 bottom-0 top-14 z-30 overflow-y-auto bg-slate-50 dark:bg-slate-950">
                <div className="page-frame page-frame--wide py-8">
                  <QuizRunner
                    quizId={quizOpen} backLabel="Back to the lesson" returnLabel="Back to the lesson"
                    onBack={() => setQuizOpen(null)}
                    onReturn={() => { queryClient.invalidateQueries({ queryKey: ['quiz-preview', quizOpen] }); queryClient.invalidateQueries({ queryKey: ['course-progress', courseId] }); setQuizOpen(null); }}
                    onSubmitted={() => { queryClient.invalidateQueries({ queryKey: ['quiz-preview', quizOpen] }); queryClient.invalidateQueries({ queryKey: ['course-progress', courseId] }); }}
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <LessonTour open={tourOpen} onClose={() => setTourOpen(false)} />

      {/* Phone tools sheet: every tool with its name */}
      <Dialog open={toolsOpen} onClose={() => setToolsOpen(false)} aria-label="Lesson tools" className="relative z-50 sm:hidden">
        <DialogBackdrop className="fixed inset-0 bg-black/50" />
        <div className="fixed inset-x-0 bottom-0">
          <DialogPanel className="rounded-t-2xl bg-[color:var(--glass-bg-strong)] backdrop-blur-xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:bg-slate-900">
            <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-medium text-slate-900 dark:text-white">Lesson tools</h2><button onClick={() => setToolsOpen(false)} aria-label="Close tools" className="inline-flex h-10 w-10 items-center justify-center rounded-control text-slate-500"><X className="h-5 w-5" /></button></div>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {([
                { icon: Lightbulb, label: 'Ask Soomy', hint: 'Ask a question about this lesson', on: () => setSidePanel('ai') },
                { icon: StickyNote, label: 'Notes', hint: 'Your private notes for this lesson', on: () => setSidePanel('notes') },
                { icon: MessageCircle, label: 'Q&A', hint: 'Questions and answers from learners', on: () => setSidePanel('discussion') },
                { icon: Flag, label: 'Feedback', hint: 'Tell us what to improve', on: () => setSidePanel('feedback') },
                { icon: theme === 'dark' ? Sun : Moon, label: theme === 'dark' ? 'Light mode' : 'Dark mode', hint: 'Change the colour theme', on: () => toggleTheme() },
                { icon: Compass, label: 'Take the tour', hint: 'What each part of this page does', on: () => setTourOpen(true) },
              ] as const).map(t => (
                <li key={t.label}>
                  <button onClick={() => { t.on(); setToolsOpen(false); }} className="flex min-h-[56px] w-full items-center gap-4 text-left">
                    <t.icon className="h-5 w-5 shrink-0 text-slate-500" strokeWidth={1.5} aria-hidden={true} />
                    <span><span className="block text-sm font-medium text-slate-900 dark:text-white">{t.label}</span><span className="block text-xs text-slate-500">{t.hint}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          </DialogPanel>
        </div>
      </Dialog>

      {/* Side Panels */}
      <div className="flex shrink-0 z-40 lg:z-10 absolute lg:relative inset-0 lg:inset-auto pointer-events-none lg:pointer-events-auto">
        {/* Mobile Backdrop */}
        <AnimatePresence>
          {sidePanel !== 'none' && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="lg:hidden absolute inset-0 bg-slate-900/50 backdrop-blur-sm pointer-events-auto z-40"
              onClick={() => setSidePanel('none')}
            />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {sidePanel === 'notes' && (
            <motion.div initial={{ width: 0, opacity: 0 }} animate={{ width: 380, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="absolute right-0 lg:static h-full w-full max-w-[23.75rem] border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pointer-events-auto z-50 shadow-floating lg:shadow-none">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <StickyNote className="w-4 h-4 text-slate-500" />
                  <h4 className="font-medium text-sm text-slate-900 dark:text-white">My notes</h4>
                </div>
                <div className="flex items-center gap-2">
                  {saveNotesMutation.isPending && <span className="text-xs text-slate-500">Saving</span>}
                  {saveNotesMutation.isSuccess && !saveNotesMutation.isPending && <span className="text-xs text-slate-500">Saved</span>}
                  <button onClick={() => setSidePanel('none')} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"><X className="w-5 h-5 lg:w-4 lg:h-4" /></button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto">
              <div className="p-4">
                <textarea className="w-full h-full min-h-[240px] resize-none bg-transparent text-sm text-slate-700 dark:text-slate-300 leading-relaxed outline-none placeholder-slate-400 dark:placeholder-slate-600 font-mono" placeholder={`Notes for "${lesson?.title || 'this lesson'}"\n\nYour notes save as you type.`} value={notes} onChange={e => handleNotesChange(e.target.value)} />
              </div>
              <BookmarkList userId={user?.id} lessonId={lessonId!} hasVideo={ivSections.length > 0} addSignal={bookmarkSignal} />
              </div>
            </motion.div>
          )}
          {sidePanel === 'discussion' && (
            <motion.div initial={{ width: 0, opacity: 0 }} animate={{ width: 380, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="absolute right-0 lg:static h-full w-full max-w-[23.75rem] border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pointer-events-auto z-50 shadow-floating lg:shadow-none relative">
              <button onClick={() => setSidePanel('none')} className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 z-10"><X className="w-5 h-5 lg:w-4 lg:h-4" /></button>
              <DiscussionPanel lessonId={lessonId!} hasVideo={ivSections.length > 0} ask={qaAsk} />
            </motion.div>
          )}
          {sidePanel === 'feedback' && (
            <motion.div initial={{ width: 0, opacity: 0 }} animate={{ width: 380, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="absolute right-0 lg:static h-full w-full max-w-[23.75rem] border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pointer-events-auto z-50 shadow-floating lg:shadow-none relative">
              <button onClick={() => setSidePanel('none')} aria-label="Close feedback" className="absolute top-4 right-4 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 z-10"><X className="w-5 h-5 lg:w-4 lg:h-4" /></button>
              <LessonFeedback lessonId={lessonId!} contents={ivContents} />
            </motion.div>
          )}
          {sidePanel === 'ai' && isDesktop && (
            <motion.div initial={{ width: 0, opacity: 0 }} animate={{ width: 448, opacity: 1 }} exit={{ width: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="absolute right-0 lg:static h-full w-full max-w-[28rem] border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden pointer-events-auto z-50 shadow-floating lg:shadow-none relative">
              <button onClick={() => setSidePanel('none')} aria-label="Close Ask Soomy" className="absolute top-1 right-1 inline-flex h-11 w-11 items-center justify-center text-white/70 hover:text-white z-10"><X className="w-5 h-5" /></button>
              <AIAssistantPanel lessonId={lessonId!} lessonTitle={lesson?.title || ''} courseId={courseId!} seed={soomySeed} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <AskAboutThis onAsk={askAbout} />
      <SoomyBottomSheet open={sidePanel === 'ai' && !isDesktop} onClose={() => setSidePanel('none')}>
        <AIAssistantPanel lessonId={lessonId!} lessonTitle={lesson?.title || ''} courseId={courseId!} seed={soomySeed} />
      </SoomyBottomSheet>
    </div>
  );
}
