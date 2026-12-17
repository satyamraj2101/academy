import { WhyExplanation } from '../studyAids/StudyAidParts';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, Award, Check, CheckCircle2, ClipboardList, Clock, Loader2, Pencil, XCircle } from 'lucide-react';
import { academyAPI } from '../../academy/api';
import { HapticButton } from '../HapticButton';
import { ScoreRing } from './ScoreRing';
import { toast } from '../../lib/toast';
import { isAnswered, answeredCount, optionIndexForKey, pageSize, paginate, positionLabel, breakdown, attemptsLeft, retryPolicyText, type QuizAnswer } from '../../lib/quizFlow';

type Answers = Record<string, QuizAnswer>;
interface Result { score: number; passed: boolean; credentialId?: string | null; review?: any[]; bestScore?: number; pointsAwarded?: number; certificateNote?: string | null }
/** What "Check" found out about one question. `pending` is a written answer an instructor will grade; `skipped` is a check that could not be made. */
interface Feedback { correct?: boolean; correctAnswer?: string | string[]; explanation?: string | null; pending?: boolean; skipped?: boolean }

/** What an extension (Phase 3: "Still confused? Ask Soomy") gets to build on under an explanation. */
export interface ExplanationContext { questionId: string; questionText: string; userAnswer: QuizAnswer | undefined; correctAnswer?: string | string[]; explanation: string | null; correct: boolean | null }

interface Props {
  quizId: string;
  /** Leaves the quiz without finishing (the back arrow). */
  onBack: () => void;
  backLabel?: string;
  /** What "return" does after a finished attempt. */
  onReturn: (quiz: any) => void;
  returnLabel?: string;
  /** Called after an attempt is submitted, so the page that opened the quiz can refresh what it knows. */
  onSubmitted?: (result: Result) => void;
  /** Extension point: rendered under a question's explanation (inline feedback and the results review). Nothing is rendered by default. */
  renderExplanationExtra?: (ctx: ExplanationContext) => ReactNode;
}

const LETTERS = 'ABCDEFGH';
const card = 'rounded-card border border-line bg-surface shadow-rest';
const btnPrimary = 'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control bg-primary px-6 font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-muted';
const btnSecondary = 'inline-flex min-h-[48px] items-center justify-center gap-2 rounded-control border border-strong bg-surface px-5 font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-40';
const answerText = (a: QuizAnswer | undefined) => (Array.isArray(a) ? a.join(', ') : a || '');

function useWide(): boolean {
  const query = '(min-width: 1024px)';
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(query).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    const on = () => setWide(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);
  return wide;
}

/** "Why?": opens the author's explanation. Not rendered when the question has none. */
function Why({ explanation, extra }: { explanation?: string | null; extra?: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!explanation) return null;
  return (
    <div className="mt-3">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="min-h-[44px] rounded-control text-sm font-medium text-link underline-offset-2 hover:underline">Why?</button>
      {open && <div className="mt-1 text-sm text-body"><p>{explanation}</p>{extra}</div>}
    </div>
  );
}

/**
 * A quiz taken a screen at a time. On a phone it shows one question per screen; on a wide screen a short quiz with no per-question feedback shows
 * up to five. When the quiz allows it, "Check" tells the learner right away whether the answer is right, with the right answer and the author's
 * explanation if there is one. It runs on its own page and also inside a lesson, so a learner never has to leave the lesson to take it.
 */
export function QuizRunner({ quizId, onBack, backLabel = 'Back', onReturn, returnLabel = 'Return to course', onSubmitted, renderExplanationExtra }: Props) {
  const [quiz, setQuiz] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [instant, setInstant] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState<Answers>({});
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const [checking, setChecking] = useState<string | null>(null);
  const [step, setStep] = useState(0); // 0..pages-1 is a screen of questions, pages is the summary
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [onlyMistakes, setOnlyMistakes] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [started, setStarted] = useState(false);
  // The best score from every earlier attempt: a retake can only improve it.
  const [priorBest, setPriorBest] = useState<number | null>(null);
  const [attemptsUsed, setAttemptsUsed] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);
  const wide = useWide();

  useEffect(() => {
    let alive = true;
    setLoading(true);
    academyAPI.quizzes.get(quizId).then((res: any) => {
      if (!alive) return;
      setQuiz(res.quiz); setQuestions(res.questions || []); setInstant(!!res.instantFeedback);
      const attempts = res.attempts || [];
      setAttemptsUsed(attempts.length);
      setPriorBest(attempts.length ? Number(res.bestScore ?? Math.max(...attempts.map((a: any) => Number(a.score) || 0))) : null);
    })
      .catch((e: any) => { if (alive) setError(e.message || 'Failed to load quiz'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [quizId]);

  const n = questions.length;
  const size = pageSize({ wide, questionCount: n, instantFeedback: instant });
  const pages = useMemo(() => paginate(questions, size), [questions, size]);
  const onSummary = step >= pages.length && n > 0;
  const page = pages[Math.min(step, pages.length - 1)] || [];
  const done = answeredCount(questions, answers);
  const allAnswered = n > 0 && done === n;
  // On a screen, Next waits until every question there is answered, and checked too when feedback is instant.
  const pageReady = page.length > 0 && page.every(qq => isAnswered(qq, answers[qq.id]) && (!instant || !!feedback[qq.id]));
  const lastPage = step === pages.length - 1;
  const policy = retryPolicyText({ maxAttempts: quiz?.max_attempts, used: attemptsUsed, best: priorBest });
  const noAttemptsLeft = attemptsLeft(quiz?.max_attempts, attemptsUsed) === 0;

  const start = async () => {
    try {
      setSubmitting(true);
      const res: any = await academyAPI.quizzes.start(quizId);
      setSessionId(res.sessionId);
      if (res.expiresAt) setExpiresAt(new Date(res.expiresAt));
      setStarted(true); setStep(0);
    } catch (e: any) { toast.error(e.message || 'Failed to start quiz'); } finally { setSubmitting(false); }
  };

  const submit = async (force = false) => {
    if (!sessionId) return;
    if (!allAnswered && !force) return;
    try {
      setSubmitting(true);
      const res: any = await academyAPI.quizzes.submit(quizId, answers as any, sessionId);
      const best = Math.max(Number(res.bestScore) || 0, res.score, priorBest ?? 0);
      const r: Result = { score: res.score, passed: res.passed, credentialId: res.credentialId, review: res.review, bestScore: best, pointsAwarded: res.pointsAwarded, certificateNote: !res.credentialId && res.certificate?.state && res.certificate.state !== 'issued' && res.certificate.state !== 'have' ? res.certificate.message : null };
      setResult(r);
      setPriorBest(best);
      setAttemptsUsed(u => u + 1);
      if (res.credentialId) toast.success('Certificate earned');
      onSubmitted?.(r);
    } catch (e: any) { toast.error(e.message || 'Failed to submit quiz'); } finally { setSubmitting(false); }
  };

  // The clock: when time runs out whatever is answered is submitted.
  const submitRef = useRef(submit); submitRef.current = submit;
  useEffect(() => {
    if (!started || !expiresAt || result) return;
    const id = setInterval(() => {
      const left = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
      setTimeLeft(left);
      if (left === 0) { clearInterval(id); void submitRef.current(true); }
    }, 1000);
    return () => clearInterval(id);
  }, [started, expiresAt, result]);

  // Each new screen or the summary starts at its heading, so a keyboard or screen reader user lands on what changed.
  useEffect(() => { if (started && !result) headingRef.current?.focus({ preventScroll: true }); }, [step, started, result]);
  // If the window is resized so there are fewer screens, stay on a real one.
  useEffect(() => { setStep(s => Math.min(s, pages.length)); }, [pages.length]);

  const locked = (id: string) => !!feedback[id];
  const setAnswer = (id: string, value: QuizAnswer) => { if (!result && !locked(id)) setAnswers(a => ({ ...a, [id]: value })); };
  const toggle = (id: string, opt: string) => { if (locked(id)) return; setAnswers(a => {
    const cur = Array.isArray(a[id]) ? [...(a[id] as string[])] : [];
    const at = cur.indexOf(opt);
    if (at === -1) cur.push(opt); else cur.splice(at, 1);
    return { ...a, [id]: cur };
  }); };

  const check = async (qq: any) => {
    if (!sessionId || !isAnswered(qq, answers[qq.id]) || locked(qq.id)) return;
    if (qq.question_type === 'short_answer') { setFeedback(f => ({ ...f, [qq.id]: { pending: true } })); return; }
    try {
      setChecking(qq.id);
      const r: any = await academyAPI.quizzes.check(quizId, qq.id, answers[qq.id], sessionId);
      setFeedback(f => ({ ...f, [qq.id]: r.pendingGrading ? { pending: true } : { correct: !!r.correct, correctAnswer: r.correctAnswer, explanation: r.explanation } }));
    } catch {
      // A check that fails must not trap the learner: the answer stands and the result comes with the submit.
      setFeedback(f => ({ ...f, [qq.id]: { skipped: true } }));
      toast.error('Could not check that answer. It is saved, and you will see the result when you submit.');
    } finally { setChecking(null); }
  };

  // A to H picks an option on the question the learner is working on: the one with focus, else the first one not yet checked.
  const onKey = (e: React.KeyboardEvent) => {
    if (!started || result || onSummary || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
    const owner = (e.target as HTMLElement).closest?.('[data-qid]') as HTMLElement | null;
    const q = (owner && page.find(p => p.id === owner.dataset.qid)) || page.find(p => !locked(p.id)) || page[0];
    if (!q || q.question_type === 'short_answer' || locked(q.id)) return;
    const i = optionIndexForKey(e.key, q.options.length);
    if (i >= 0) { e.preventDefault(); if (q.question_type === 'multi_select') toggle(q.id, q.options[i]); else setAnswer(q.id, q.options[i]); }
  };

  const reset = () => { setResult(null); setAnswers({}); setFeedback({}); setOnlyMistakes(false); setSessionId(null); setExpiresAt(null); setStarted(false); setStep(0); setTimeLeft(null); };
  const showMistakes = () => { setOnlyMistakes(true); requestAnimationFrame(() => reviewRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })); };

  if (loading) return <div className="flex justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-muted" aria-label="Loading the quiz" /></div>;
  if (error || !quiz) return <p className="py-24 text-center font-medium text-danger">{error || 'This quiz could not be loaded.'}</p>;

  const stats = result?.review ? breakdown(result.review) : null;
  const reviewRows = (result?.review || []).map((r, i) => ({ r, i })).filter(({ r }) => !onlyMistakes || (!r.pendingGrading && !r.correct));

  return (
    <div className="mx-auto w-full max-w-3xl" onKeyDown={onKey}>
      <div className="mb-8 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <button onClick={onBack} className="mb-4 inline-flex min-h-[44px] items-center gap-2 rounded-control pr-3 text-sm font-medium text-muted transition-colors hover:text-ink">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />{backLabel}
          </button>
          <h1 className="text-3xl font-medium tracking-tight text-ink">{quiz.title}</h1>
          {quiz.description && <p className="mt-2 text-body">{quiz.description}</p>}
        </div>
        {started && timeLeft !== null && !result && (
          <div role="timer" aria-label="Time left" className="flex shrink-0 items-center gap-2 rounded-full bg-surface-2 px-4 py-2 font-mono text-sm font-medium tabular-nums text-body">
            <Clock className="h-4 w-4" aria-hidden="true" />{Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
          </div>
        )}
      </div>

      {/* The result */}
      {result && (
        <>
          <div className={`${card} mb-8 p-6 text-center sm:p-8`}>
            <ScoreRing score={result.score} passed={result.passed} />
            <h2 className={`mb-2 mt-4 text-2xl font-medium ${result.passed ? 'text-success' : 'text-ink'}`}>{result.passed ? 'You passed' : 'Not passed yet'}</h2>
            <p className="mb-4 text-body">This attempt <span className="tabular text-ink">{result.score}%</span>, required <span className="tabular">{quiz.passing_score}%</span>{result.bestScore !== undefined && <> · Best score kept <span className="tabular text-ink">{result.bestScore}%</span></>}</p>
            {stats && stats.total > 0 && (
              <ul aria-label="Breakdown" className="mx-auto mb-5 flex max-w-md flex-wrap justify-center gap-2 text-sm">
                <li className="inline-flex items-center gap-1.5 rounded-full bg-success-tint px-3 py-1 font-medium text-success"><CheckCircle2 className="h-4 w-4" aria-hidden="true" />{stats.correct} correct</li>
                <li className="inline-flex items-center gap-1.5 rounded-full bg-danger-tint px-3 py-1 font-medium text-danger"><XCircle className="h-4 w-4" aria-hidden="true" />{stats.wrong} not quite</li>
                {stats.pending > 0 && <li className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 font-medium text-body"><Clock className="h-4 w-4" aria-hidden="true" />{stats.pending} awaiting grading</li>}
              </ul>
            )}
            {!!result.pointsAwarded && <p className="mb-4 inline-flex rounded-full bg-success-tint px-3 py-1 text-sm font-medium text-success">+{result.pointsAwarded} points</p>}
            {result.certificateNote && <p className="mx-auto mb-4 max-w-md text-sm text-body">{result.certificateNote}</p>}
            {result.credentialId && (
              <div className="mx-auto mb-5 flex max-w-md items-center justify-center gap-3 rounded-control border border-line px-5 py-4">
                <Award className="h-5 w-5 shrink-0 text-muted" strokeWidth={1.5} aria-hidden="true" />
                <div className="text-left"><p className="text-sm font-medium text-ink">Certificate earned</p><p className="font-mono text-xs text-muted">{result.credentialId}</p></div>
              </div>
            )}
            <p className="mx-auto mb-6 max-w-md text-sm text-muted">{policy}</p>
            <div className="flex flex-wrap justify-center gap-3">
              <HapticButton onClick={() => onReturn(quiz)} className={btnPrimary}>{returnLabel}</HapticButton>
              {stats && stats.wrong > 0 && <button type="button" onClick={showMistakes} className={btnSecondary}>Review mistakes ({stats.wrong})</button>}
              {!noAttemptsLeft && <HapticButton onClick={reset} className={btnSecondary}>{result.passed ? 'Retake to improve your score' : 'Try again'}</HapticButton>}
            </div>
          </div>
          {result.review && result.review.length > 0 && (
            <div ref={reviewRef} className="mb-12 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-medium text-ink">{onlyMistakes ? 'Your mistakes' : 'Answer review'}</h2>
                {onlyMistakes && <button type="button" onClick={() => setOnlyMistakes(false)} className="min-h-[44px] rounded-control px-2 text-sm font-medium text-link hover:underline">Show all answers</button>}
              </div>
              {reviewRows.map(({ r, i }) => (
                <div key={r.questionId} className={`rounded-card border p-5 ${r.pendingGrading ? 'border-line bg-surface-2' : r.correct ? 'border-success bg-success-tint' : 'border-danger bg-danger-tint'}`}>
                  <div className="flex items-start gap-3">
                    {r.pendingGrading ? <Clock className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" /> : r.correct ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />}
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{i + 1}. {r.questionText}</p>
                      <p className="mt-1 text-sm font-medium text-ink">{r.pendingGrading ? 'Awaiting instructor grading' : r.correct ? 'Correct' : 'Not quite'}</p>
                      <p className="mt-1 text-sm text-body">Your answer: <span className="font-medium">{answerText(r.userAnswer) || '(none)'}</span></p>
                      {!r.pendingGrading && !r.correct && <p className="mt-1 text-sm text-body">Right answer: <span className="font-medium">{answerText(r.correctAnswer)}</span></p>}
                      <Why explanation={r.explanation} extra={renderExplanationExtra?.({ questionId: r.questionId, questionText: r.questionText, userAnswer: r.userAnswer, correctAnswer: r.correctAnswer, explanation: r.explanation ?? null, correct: r.correct })} />
                      {!r.pendingGrading && <WhyExplanation aid={r.aiExplanation} questionText={r.questionText} />}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Before starting */}
      {!started && !result && (
        <div className={`${card} p-8 text-center sm:p-12`}>
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-surface-2 text-primary"><ClipboardList className="h-9 w-9" strokeWidth={1.5} aria-hidden="true" /></div>
          <h2 className="mb-4 text-2xl font-medium text-ink">Ready to start?</h2>
          <ul className="mx-auto mb-4 flex max-w-sm flex-col items-center gap-1.5 text-body">
            <li>{n} question{n === 1 ? '' : 's'}{size > 1 ? `, up to ${size} at a time` : ', one at a time'}</li>
            {quiz.time_limit_minutes && <li>{quiz.time_limit_minutes} minutes</li>}
            <li>Pass mark {quiz.passing_score}%</li>
            <li>{instant ? 'You see the answer after each question.' : 'You see the answers after you submit.'}</li>
          </ul>
          <p className="mx-auto mb-8 max-w-sm text-sm text-muted">{policy}</p>
          <HapticButton onClick={start} disabled={submitting || n === 0 || noAttemptsLeft} className="mx-auto flex min-h-[48px] min-w-[200px] items-center justify-center gap-3 rounded-control bg-primary px-8 text-base font-medium text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-60">
            {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : 'Start quiz'}
          </HapticButton>
        </div>
      )}

      {/* Taking it: a screen of questions, or the summary */}
      {started && !result && (
        <div>
          <div className="mb-6">
            <div className="mb-2 flex items-baseline justify-between text-sm">
              <span className="font-mono tabular-nums text-body">{onSummary ? 'Review your answers' : positionLabel(step, size, n)}</span>
              <span className="font-mono text-xs tabular-nums text-muted">{done} of {n} answered</span>
            </div>
            <div className="flex gap-1" role="progressbar" aria-label="Quiz progress" aria-valuemin={0} aria-valuemax={n} aria-valuenow={done}>
              {questions.map((qq, i) => (
                <button key={qq.id} onClick={() => setStep(Math.floor(i / size))} aria-label={`Go to question ${i + 1}${isAnswered(qq, answers[qq.id]) ? ', answered' : ''}`} aria-current={Math.floor(i / size) === step ? 'step' : undefined}
                  className="group flex h-6 flex-1 items-center">
                  <span className={`h-1.5 w-full rounded-full transition-colors ${Math.floor(i / size) === step ? 'bg-primary' : isAnswered(qq, answers[qq.id]) ? 'bg-success' : 'bg-line group-hover:bg-strong'}`} />
                </button>
              ))}
            </div>
          </div>

          {!onSummary && (
            <div className="space-y-6">
              {page.map((q, pi) => {
                const fb = feedback[q.id];
                const multi = q.question_type === 'multi_select';
                const given = answers[q.id];
                const rightSet = new Set(Array.isArray(fb?.correctAnswer) ? fb!.correctAnswer : fb?.correctAnswer ? [fb.correctAnswer] : []);
                const headingId = `quiz-q-${q.id}`;
                return (
                  <section key={q.id} data-qid={q.id} className={`${card} p-5 sm:p-8`} aria-labelledby={headingId}>
                    <h2 id={headingId} ref={pi === 0 ? headingRef : undefined} tabIndex={-1} className="mb-6 text-xl font-medium leading-snug text-ink outline-none sm:text-2xl">{q.question_text}</h2>
                    {q.question_type === 'short_answer' ? (
                      <textarea value={(given as string) || ''} onChange={e => setAnswer(q.id, e.target.value)} rows={5} placeholder="Type your answer" aria-labelledby={headingId} disabled={!!fb}
                        className="w-full rounded-control border border-strong bg-surface px-4 py-3 text-ink focus:border-primary focus:outline-none disabled:opacity-70" />
                    ) : (
                      <div className="space-y-3" role={multi ? 'group' : 'radiogroup'} aria-labelledby={headingId}>
                        {q.options.map((opt: string, i: number) => {
                          const on = multi ? Array.isArray(given) && given.includes(opt) : given === opt;
                          const graded = !!fb && fb.correct !== undefined;
                          const isRight = graded && rightSet.has(opt);
                          const isWrongPick = graded && on && !isRight;
                          const tone = isRight ? 'border-success bg-success-tint' : isWrongPick ? 'border-danger bg-danger-tint' : on ? 'border-primary bg-surface-2 ring-1 ring-primary' : 'border-strong hover:bg-surface-2';
                          return (
                            <button key={i} role={multi ? 'checkbox' : 'radio'} aria-checked={on} disabled={!!fb} onClick={() => (multi ? toggle(q.id, opt) : setAnswer(q.id, opt))}
                              className={`flex min-h-[56px] w-full items-center gap-4 rounded-control border px-4 py-3 text-left transition-colors disabled:cursor-default ${tone}`}>
                              <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-sm ${isRight ? 'bg-success text-surface' : isWrongPick ? 'bg-danger text-surface' : on ? 'bg-primary text-on-primary' : 'bg-surface-2 text-body'}`}>
                                {isRight ? <Check className="h-4 w-4" strokeWidth={2.5} /> : isWrongPick ? <XCircle className="h-4 w-4" strokeWidth={2.5} /> : on && multi ? <Check className="h-4 w-4" strokeWidth={2.5} /> : LETTERS[i]}
                              </span>
                              <span className="flex-1 font-medium text-ink">{opt}</span>
                              {isRight && <span className="shrink-0 text-xs font-medium text-success">{on ? 'Your answer' : 'Right answer'}</span>}
                              {isWrongPick && <span className="shrink-0 text-xs font-medium text-danger">Your answer</span>}
                            </button>
                          );
                        })}
                        {multi && !fb && <p className="pt-1 text-sm text-muted">Select all that apply.</p>}
                      </div>
                    )}

                    {instant && !fb && (
                      <div className="mt-6">
                        <button type="button" onClick={() => check(q)} disabled={!isAnswered(q, given) || checking === q.id} className={btnPrimary}>
                          {checking === q.id ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Checking" /> : 'Check'}
                        </button>
                      </div>
                    )}

                    <div aria-live="polite">
                      {fb && fb.correct !== undefined && (
                        <div className={`mt-6 rounded-control border p-4 ${fb.correct ? 'border-success bg-success-tint' : 'border-danger bg-danger-tint'}`}>
                          <p className={`flex items-center gap-2 font-medium ${fb.correct ? 'text-success' : 'text-danger'}`}>
                            {fb.correct ? <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> : <XCircle className="h-5 w-5" aria-hidden="true" />}
                            {fb.correct ? 'Correct' : 'Not quite'}
                          </p>
                          {!fb.correct && <p className="mt-1 text-sm text-body">The right answer: <span className="font-medium text-ink">{answerText(fb.correctAnswer)}</span></p>}
                          <Why explanation={fb.explanation} extra={renderExplanationExtra?.({ questionId: q.id, questionText: q.question_text, userAnswer: given, correctAnswer: fb.correctAnswer, explanation: fb.explanation ?? null, correct: fb.correct ?? null })} />
                        </div>
                      )}
                      {fb?.pending && <p className="mt-6 rounded-control border border-line bg-surface-2 p-4 text-sm text-body">Answer saved. An instructor will grade this one.</p>}
                      {fb?.skipped && <p className="mt-6 rounded-control border border-line bg-surface-2 p-4 text-sm text-body">Answer saved. You will see the result when you submit.</p>}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {onSummary && (
            <section className={`${card} p-5 sm:p-8`} aria-labelledby="quiz-sum">
              <h2 id="quiz-sum" ref={headingRef} tabIndex={-1} className="mb-1 text-xl font-medium text-ink outline-none sm:text-2xl">Check your answers</h2>
              <p className="mb-6 text-body">{allAnswered ? 'Every question is answered. Change anything you like, then submit.' : `${n - done} question${n - done === 1 ? ' is' : 's are'} still open. Answer ${n - done === 1 ? 'it' : 'them'} to submit.`}</p>
              <ol className="divide-y divide-line border-y border-line">
                {questions.map((qq, i) => {
                  const a = answers[qq.id], ok = isAnswered(qq, a);
                  return (
                    <li key={qq.id} className="flex items-start gap-4 py-4">
                      <span className="mt-0.5 w-6 shrink-0 text-right font-mono text-sm tabular-nums text-muted">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-ink">{qq.question_text}</p>
                        <p className={`mt-1 text-sm ${ok ? 'text-body' : 'font-medium text-warning'}`}>{ok ? answerText(a) : 'Not answered yet'}</p>
                      </div>
                      <button onClick={() => setStep(Math.floor(i / size))} aria-label={`${ok ? 'Change' : 'Answer'} question ${i + 1}`} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-control px-3 text-sm font-medium text-link transition-colors hover:bg-surface-2">
                        <Pencil className="h-4 w-4" aria-hidden="true" />{ok ? (locked(qq.id) ? 'View' : 'Change') : 'Answer'}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          <div className="mt-6 flex items-center justify-between gap-3">
            <button onClick={() => setStep(s => Math.max(0, s - 1))} disabled={step === 0} className={btnSecondary}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />Previous
            </button>
            {onSummary ? (
              <HapticButton onClick={() => submit()} disabled={submitting || !allAnswered} className={btnPrimary}>
                {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : 'Submit quiz'}
              </HapticButton>
            ) : (
              <button onClick={() => setStep(s => s + 1)} disabled={!pageReady} className={btnPrimary}>
                {lastPage ? 'Review answers' : 'Next'}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
