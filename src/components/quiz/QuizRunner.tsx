import { WhyExplanation } from '../studyAids/StudyAidParts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Award, Check, CheckCircle2, ClipboardList, Clock, Loader2, Pencil, XCircle } from 'lucide-react';
import { academyAPI } from '../../academy/api';
import { HapticButton } from '../HapticButton';
import { toast } from '../../lib/toast';
import { isAnswered, answeredCount, type QuizAnswer } from '../../lib/quizFlow';

type Answers = Record<string, QuizAnswer>;
interface Result { score: number; passed: boolean; credentialId?: string | null; review?: any[]; bestScore?: number; pointsAwarded?: number; certificateNote?: string | null }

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
}

const LETTERS = 'ABCDEFGH';
const card = 'rounded-card border border-slate-200 bg-white shadow-rest dark:border-slate-800 dark:bg-slate-900';

/**
 * A quiz taken one question at a time: a progress line, Back and Next, and a summary of every answer before it is submitted. It runs on its
 * own page and also inside a lesson, so a learner never has to leave the lesson to take the quiz.
 */
export function QuizRunner({ quizId, onBack, backLabel = 'Back', onReturn, returnLabel = 'Return to course', onSubmitted }: Props) {
  const [quiz, setQuiz] = useState<any>(null);
  const [questions, setQuestions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [answers, setAnswers] = useState<Answers>({});
  const [step, setStep] = useState(0); // 0..n-1 is a question, n is the summary
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<Date | null>(null);
  const [timeLeft, setTimeLeft] = useState<number | null>(null);
  const [started, setStarted] = useState(false);
  // The best score from every earlier attempt: a retake can only improve it.
  const [priorBest, setPriorBest] = useState<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    academyAPI.quizzes.get(quizId).then((res: any) => { if (alive) { setQuiz(res.quiz); setQuestions(res.questions || []); setPriorBest((res.attempts || []).length ? Number(res.bestScore ?? Math.max(...res.attempts.map((a: any) => Number(a.score) || 0))) : null); } })
      .catch((e: any) => { if (alive) setError(e.message || 'Failed to load quiz'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [quizId]);

  const n = questions.length;
  const onSummary = step >= n && n > 0;
  const q = questions[step];
  const done = answeredCount(questions, answers);
  const allAnswered = n > 0 && done === n;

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

  // Each new question or the summary starts at its heading, so a keyboard or screen reader user lands on what changed.
  useEffect(() => { if (started && !result) headingRef.current?.focus({ preventScroll: true }); }, [step, started, result]);

  const setAnswer = (id: string, value: QuizAnswer) => { if (!result) setAnswers(a => ({ ...a, [id]: value })); };
  const toggle = (id: string, opt: string) => setAnswers(a => {
    const cur = Array.isArray(a[id]) ? [...(a[id] as string[])] : [];
    const at = cur.indexOf(opt);
    if (at === -1) cur.push(opt); else cur.splice(at, 1);
    return { ...a, [id]: cur };
  });

  // A to H picks an option on a single-choice question.
  const onKey = (e: React.KeyboardEvent) => {
    if (!q || q.question_type === 'short_answer' || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).tagName === 'TEXTAREA') return;
    const i = e.key.length === 1 ? LETTERS.indexOf(e.key.toUpperCase()) : -1;
    if (i >= 0 && i < q.options.length) { e.preventDefault(); if (q.question_type === 'multi_select') toggle(q.id, q.options[i]); else setAnswer(q.id, q.options[i]); }
  };

  const reset = () => { setResult(null); setAnswers({}); setSessionId(null); setExpiresAt(null); setStarted(false); setStep(0); setTimeLeft(null); };
  const answerText = (a: QuizAnswer | undefined) => (Array.isArray(a) ? a.join(', ') : a || '');

  if (loading) return <div className="flex justify-center py-24"><Loader2 className="h-8 w-8 animate-spin text-slate-500" aria-label="Loading the quiz" /></div>;
  if (error || !quiz) return <p className="py-24 text-center font-medium text-red-500">{error || 'This quiz could not be loaded.'}</p>;

  return (
    <div className="mx-auto w-full max-w-3xl" onKeyDown={onKey}>
      <div className="mb-8 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <button onClick={onBack} className="mb-4 inline-flex min-h-[44px] items-center gap-2 rounded-control pr-3 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-white">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />{backLabel}
          </button>
          <h1 className="text-3xl font-medium tracking-tight text-slate-900 dark:text-white">{quiz.title}</h1>
          {quiz.description && <p className="mt-2 text-slate-600 dark:text-slate-400">{quiz.description}</p>}
        </div>
        {started && timeLeft !== null && !result && (
          <div role="timer" aria-label="Time left" className="flex shrink-0 items-center gap-2 rounded-full bg-slate-100 px-4 py-2 font-mono text-sm font-medium tabular-nums text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <Clock className="h-4 w-4" aria-hidden="true" />{Math.floor(timeLeft / 60)}:{String(timeLeft % 60).padStart(2, '0')}
          </div>
        )}
      </div>

      {/* The result */}
      {result && (
        <>
          <div className={`${card} mb-8 p-8 text-center`}>
            <h2 className={`mb-2 text-2xl font-medium ${result.passed ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-white'}`}>{result.passed ? 'You passed' : 'Not passed yet'}</h2>
            <p className="mb-6 text-slate-600 dark:text-slate-400">This attempt <span className="tabular text-slate-900 dark:text-white">{result.score}%</span>, required <span className="tabular">{quiz.passing_score}%</span>{result.bestScore !== undefined && <> · Best score kept <span className="tabular text-slate-900 dark:text-white">{result.bestScore}%</span></>}</p>
            {!!result.pointsAwarded && <p className="mb-4 inline-flex rounded-full bg-emerald-50 px-3 py-1 text-sm font-medium text-emerald-800 dark:bg-emerald-400/15 dark:text-emerald-200">+{result.pointsAwarded} points</p>}
            {result.certificateNote && <p className="mx-auto mb-6 max-w-md text-sm text-slate-600 dark:text-slate-400">{result.certificateNote}</p>}
            {result.credentialId && (
              <div className="mx-auto mb-6 flex max-w-md items-center justify-center gap-3 rounded-control border border-slate-200 px-5 py-4 dark:border-slate-700">
                <Award className="h-5 w-5 shrink-0 text-slate-500" strokeWidth={1.5} aria-hidden="true" />
                <div className="text-left"><p className="text-sm font-medium text-slate-900 dark:text-white">Certificate earned</p><p className="font-mono text-xs text-slate-500">{result.credentialId}</p></div>
              </div>
            )}
            <div className="flex flex-wrap justify-center gap-3">
              <HapticButton onClick={() => onReturn(quiz)} className="min-h-[44px] rounded-control bg-indigo-600 px-6 font-medium text-white hover:bg-indigo-700">{returnLabel}</HapticButton>
              <HapticButton onClick={reset} className="min-h-[44px] rounded-control border border-slate-200 bg-white px-6 font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">{result.passed ? 'Retake to improve your score' : 'Try again'}</HapticButton>
            </div>
          </div>
          {result.review && result.review.length > 0 && (
            <div className="mb-12 space-y-4">
              <h2 className="text-lg font-medium text-slate-900 dark:text-white">Answer review</h2>
              {result.review.map((r, i) => (
                <div key={r.questionId} className={`rounded-card border p-5 ${r.pendingGrading ? 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/40' : r.correct ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-800/50 dark:bg-emerald-900/10' : 'border-red-200 bg-red-50 dark:border-red-800/50 dark:bg-red-900/10'}`}>
                  <div className="flex items-start gap-3">
                    {r.pendingGrading ? <Clock className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" aria-hidden="true" /> : r.correct ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" aria-hidden="true" /> : <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" aria-hidden="true" />}
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 dark:text-slate-200">{i + 1}. {r.questionText}</p>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Your answer: <span className="font-medium">{answerText(r.userAnswer) || '(none)'}</span></p>
                      {r.pendingGrading ? <p className="mt-1 text-xs text-slate-500">Awaiting instructor grading.</p>
                        : !r.correct && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Correct answer: <span className="font-medium">{answerText(r.correctAnswer)}</span></p>}
                      {r.explanation && <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{r.explanation}</p>}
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
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-slate-100 text-indigo-600 dark:bg-slate-800 dark:text-indigo-400"><ClipboardList className="h-9 w-9" strokeWidth={1.5} aria-hidden="true" /></div>
          <h2 className="mb-4 text-2xl font-medium text-slate-900 dark:text-white">Ready to start?</h2>
          <ul className="mx-auto mb-8 flex max-w-sm flex-col items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <li>{n} question{n === 1 ? '' : 's'}, one at a time</li>
            {quiz.time_limit_minutes && <li>{quiz.time_limit_minutes} minutes</li>}
            {quiz.max_attempts && <li>{quiz.max_attempts} attempts at most</li>}
            <li>Pass mark {quiz.passing_score}%</li>
            <li>You can retake it. Your best score is kept.{priorBest !== null ? ` Best so far: ${priorBest}%.` : ''}</li>
          </ul>
          <HapticButton onClick={start} disabled={submitting || n === 0} className="mx-auto flex min-h-[48px] min-w-[200px] items-center justify-center gap-3 rounded-control bg-indigo-600 px-8 text-base font-medium text-white transition-colors hover:bg-indigo-700 disabled:opacity-60">
            {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : 'Start quiz'}
          </HapticButton>
        </div>
      )}

      {/* Taking it: one question, or the summary */}
      {started && !result && (
        <div>
          <div className="mb-6">
            <div className="mb-2 flex items-baseline justify-between text-sm">
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">{onSummary ? 'Review your answers' : `Question ${step + 1} of ${n}`}</span>
              <span className="font-mono text-xs tabular-nums text-slate-500">{done} of {n} answered</span>
            </div>
            <div className="flex gap-1" role="progressbar" aria-label="Quiz progress" aria-valuemin={0} aria-valuemax={n} aria-valuenow={done}>
              {questions.map((qq, i) => (
                <button key={qq.id} onClick={() => setStep(i)} aria-label={`Go to question ${i + 1}${isAnswered(qq, answers[qq.id]) ? ', answered' : ''}`} aria-current={i === step ? 'step' : undefined}
                  className="group flex h-6 flex-1 items-center">
                  <span className={`h-1.5 w-full rounded-full transition-colors ${i === step ? 'bg-indigo-600 dark:bg-indigo-400' : isAnswered(qq, answers[qq.id]) ? 'bg-emerald-500 dark:bg-emerald-400' : 'bg-slate-200 group-hover:bg-slate-300 dark:bg-slate-700'}`} />
                </button>
              ))}
            </div>
          </div>

          {!onSummary && q && (
            <section key={q.id} className={`${card} p-5 sm:p-8`} aria-labelledby="quiz-q">
              <h2 id="quiz-q" ref={headingRef} tabIndex={-1} className="mb-6 text-xl font-medium leading-snug text-slate-900 outline-none dark:text-white sm:text-2xl">{q.question_text}</h2>
              {q.question_type === 'short_answer' ? (
                <textarea value={(answers[q.id] as string) || ''} onChange={e => setAnswer(q.id, e.target.value)} rows={5} placeholder="Type your answer" aria-labelledby="quiz-q"
                  className="w-full rounded-control border border-slate-200 bg-slate-50 px-4 py-3 text-slate-800 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200" />
              ) : (
                <div className="space-y-3" role={q.question_type === 'multi_select' ? 'group' : 'radiogroup'} aria-labelledby="quiz-q">
                  {q.options.map((opt: string, i: number) => {
                    const multi = q.question_type === 'multi_select';
                    const on = multi ? Array.isArray(answers[q.id]) && (answers[q.id] as string[]).includes(opt) : answers[q.id] === opt;
                    return (
                      <button key={i} role={multi ? 'checkbox' : 'radio'} aria-checked={on} onClick={() => (multi ? toggle(q.id, opt) : setAnswer(q.id, opt))}
                        className={`flex min-h-[52px] w-full items-center gap-4 rounded-control border px-4 py-3 text-left transition-colors ${on ? 'border-indigo-600 bg-indigo-50 ring-1 ring-indigo-600 dark:border-indigo-400 dark:bg-indigo-400/15 dark:ring-indigo-400' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/50'}`}>
                        <span aria-hidden="true" className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-mono text-sm ${on ? 'bg-indigo-600 text-white dark:bg-indigo-400 dark:text-slate-950' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{on && multi ? <Check className="h-4 w-4" strokeWidth={2.5} /> : LETTERS[i]}</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">{opt}</span>
                      </button>
                    );
                  })}
                  {q.question_type === 'multi_select' && <p className="pt-1 text-sm text-slate-500">Select all that apply.</p>}
                </div>
              )}
            </section>
          )}

          {onSummary && (
            <section className={`${card} p-5 sm:p-8`} aria-labelledby="quiz-sum">
              <h2 id="quiz-sum" ref={headingRef} tabIndex={-1} className="mb-1 text-xl font-medium text-slate-900 outline-none dark:text-white sm:text-2xl">Check your answers</h2>
              <p className="mb-6 text-slate-600 dark:text-slate-400">{allAnswered ? 'Every question is answered. Change anything you like, then submit.' : `${n - done} question${n - done === 1 ? ' is' : 's are'} still open. Answer ${n - done === 1 ? 'it' : 'them'} to submit.`}</p>
              <ol className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                {questions.map((qq, i) => {
                  const a = answers[qq.id], ok = isAnswered(qq, a);
                  return (
                    <li key={qq.id} className="flex items-start gap-4 py-4">
                      <span className="mt-0.5 w-6 shrink-0 text-right font-mono text-sm tabular-nums text-slate-500">{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-slate-900 dark:text-white">{qq.question_text}</p>
                        <p className={`mt-1 text-sm ${ok ? 'text-slate-600 dark:text-slate-400' : 'font-medium text-amber-700 dark:text-amber-300'}`}>{ok ? answerText(a) : 'Not answered yet'}</p>
                      </div>
                      <button onClick={() => setStep(i)} aria-label={`${ok ? 'Change' : 'Answer'} question ${i + 1}`} className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-control px-3 text-sm font-medium text-indigo-700 transition-colors hover:bg-slate-100 dark:text-indigo-300 dark:hover:bg-slate-800">
                        <Pencil className="h-4 w-4" aria-hidden="true" />{ok ? 'Change' : 'Answer'}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}

          <div className="mt-6 flex items-center justify-between gap-3">
            <button onClick={() => setStep(s => Math.max(0, s - 1))} disabled={step === 0}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-control border border-slate-200 bg-white px-5 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />Previous
            </button>
            {onSummary ? (
              <HapticButton onClick={() => submit()} disabled={submitting || !allAnswered}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-control bg-indigo-600 px-6 font-medium text-white transition-colors hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800">
                {submitting ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : 'Submit quiz'}
              </HapticButton>
            ) : (
              <button onClick={() => setStep(s => s + 1)} disabled={!isAnswered(q, answers[q?.id])}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-control bg-indigo-600 px-6 font-medium text-white transition-colors hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800">
                {step === n - 1 ? 'Review answers' : 'Next'}<ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
