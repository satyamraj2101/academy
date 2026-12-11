import { ModalAccountSelect } from '../../components/builder/ModalAccountSelect';
import { modalAccountBody } from '../../modalAccount';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, ArrowLeft, ArrowRight, CheckCircle2, BookOpen, ChevronDown, RefreshCw, Check, Plus, X } from 'lucide-react';
import { adminFetch } from '../../hooks/useD1Query';
import { useGeminiModels } from '../../hooks/useGeminiModels';
import { toast } from '../../../lib/toast';
import { PromptImprover, type Applied } from '../../components/PromptImprover';
import { CloudCourseBuild, RecentBuilds } from '../../components/builder/CloudCourseBuild';
import { InfoTip, WizardGuide } from '../../components/builder/InfoTip';
import {
  PATHS, briefStrength, estimateCourse, loadDraft, saveDraft, clearDraft,
  type FieldKey, type PathKey,
} from '../../components/builder/courseWizardInfo';

interface OutlineLesson { title: string; summary: string }
interface OutlineQuizQuestion { question_text: string; options: string[]; correct_answer: string; explanation?: string }
interface OutlineQuiz { title: string; passing_score: number; questions: OutlineQuizQuestion[] }
interface OutlineAssignment { prompt_text: string; submission_type: 'text' | 'file' | 'both'; max_score: number }
interface OutlineModule { title: string; description: string; lessons: OutlineLesson[]; quiz?: OutlineQuiz; assignment?: OutlineAssignment; skipQuiz?: boolean; skipAssignment?: boolean }
interface Outline {
  title: string;
  description: string;
  level: string;
  category: string;
  modules: OutlineModule[];
}

const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'Expert'];
const TONES = ['Professional & concise', 'Conversational & friendly', 'Rigorous & academic', 'Practical & example-driven'];

const INPUT = 'w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-base sm:text-sm text-slate-800 focus:outline-none focus:border-indigo-500';
const CARD = 'bg-white rounded-xl border border-slate-200 shadow-sm p-4 sm:p-6';

/** A label with its info button, then the control. Defined at module level so typing never remounts the control. */
function Field({ id, label, field, required, children }: { id: string; label: string; field: FieldKey; required?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="inline text-xs font-medium text-slate-500">
        {label}{required && <span className="text-rose-500" aria-hidden> *</span>}
      </label>
      <InfoTip field={field} />
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Steps({ path, current }: { path: PathKey; current: number }) {
  const labels = path === 'outline'
    ? ['Describe the course', 'Review the outline', 'Edit in the course builder']
    : ['Describe the course', 'Build in the cloud', 'Review and plan videos'];
  return (
    <ol className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Progress">
      {labels.map((l, i) => (
        <li key={l} aria-current={i === current ? 'step' : undefined} className={`flex items-center gap-1.5 ${i === current ? 'text-slate-900 font-medium' : i < current ? 'text-slate-600' : 'text-slate-400'}`}>
          <span className={`w-5 h-5 rounded-full border flex items-center justify-center text-[11px] tabular-nums ${i === current ? 'border-indigo-600 text-indigo-700' : i < current ? 'border-slate-300 bg-slate-100' : 'border-slate-200'}`}>
            {i < current ? <Check className="w-3 h-3" aria-hidden /> : i + 1}
          </span>
          {l}
        </li>
      ))}
    </ol>
  );
}

function Strength({ topic, audience, goal }: { topic: string; audience: string; goal: string }) {
  const s = briefStrength({ topic, audience, goal });
  return (
    <div aria-live="polite">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-500">Brief strength</span>
        <span className="text-slate-700">{s.label}</span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-slate-100" role="progressbar" aria-label="Brief strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={s.score}>
        <div className={`h-full rounded-full transition-all ${s.score >= 100 ? 'bg-emerald-500' : s.score >= 50 ? 'bg-indigo-500' : 'bg-slate-400'}`} style={{ width: `${s.score}%` }} />
      </div>
      {s.tips.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-slate-500 list-disc pl-4">{s.tips.map(t => <li key={t}>{t}</li>)}</ul>
      )}
    </div>
  );
}

export default function CourseWizardPage() {
  const navigate = useNavigate();
  const { models, selectedModel, setSelectedModel } = useGeminiModels();

  // The brief is kept in this browser while it is typed, so a refresh or an accidental navigation does not lose it.
  const restored = useMemo(() => loadDraft(), []);
  const [wasRestored, setWasRestored] = useState(!!restored && !!(restored.topic || restored.audience || restored.goal));

  const [step, setStep] = useState<'brief' | 'preview' | 'build'>('brief');
  const [generating, setGenerating] = useState(false);
  const [creating, setCreating] = useState(false);
  const [outline, setOutline] = useState<Outline | null>(null);

  const [path, setPath] = useState<PathKey>(restored?.path === 'outline' ? 'outline' : 'cloud');
  const [topic, setTopic] = useState(restored?.topic ?? '');
  const [audience, setAudience] = useState(restored?.audience ?? '');
  const [level, setLevel] = useState(LEVELS.includes(restored?.level ?? '') ? restored!.level! : 'Beginner');
  const [goal, setGoal] = useState(restored?.goal ?? '');
  const [numModules, setNumModules] = useState(restored?.numModules && restored.numModules >= 2 && restored.numModules <= 10 ? restored.numModules : 4);
  const [duration, setDuration] = useState(restored?.duration ?? '4 weeks');
  const [tone, setTone] = useState(TONES.includes(restored?.tone ?? '') ? restored!.tone! : TONES[0]);

  const [priceUsd, setPriceUsd] = useState('0');
  const [priceInr, setPriceInr] = useState('0');
  const [bannerUrl, setBannerUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');

  // Building the whole course in the cloud (lessons, quizzes, assignments), instead of only an outline.
  const [source, setSource] = useState<'topic' | 'document' | 'transcript'>(restored?.source ?? 'topic');
  const [sourceText, setSourceText] = useState('');
  const [sourceFile, setSourceFile] = useState<{ url: string; name: string } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [withVideos, setWithVideos] = useState(restored?.withVideos ?? true);
  const [queueing, setQueueing] = useState(false);
  const [buildJobId, setBuildJobId] = useState<string | null>(null);

  useEffect(() => {
    saveDraft({ topic, audience, goal, level, numModules, duration, tone, path, source, withVideos });
  }, [topic, audience, goal, level, numModules, duration, tone, path, source, withVideos]);

  const hasSource = !!sourceText.trim() || !!sourceFile;
  const missing = [
    !topic.trim() && 'a topic',
    path === 'outline' && !audience.trim() && 'a target audience',
    path === 'outline' && !goal.trim() && 'a goal',
    path === 'cloud' && source !== 'topic' && !hasSource && 'the document or its text',
  ].filter(Boolean) as string[];
  const canGenerate = path === 'outline' && missing.length === 0;
  const canBuild = path === 'cloud' && (source === 'topic' ? !!topic.trim() : hasSource);
  const estimate = estimateCourse(numModules);

  const startFresh = () => {
    clearDraft();
    setWasRestored(false);
    setTopic(''); setAudience(''); setGoal(''); setLevel('Beginner'); setNumModules(4); setDuration('4 weeks'); setTone(TONES[0]);
    setSource('topic'); setSourceText(''); setSourceFile(null); setWithVideos(true);
  };

  const uploadSource = async (file: File) => {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await adminFetch('/academy/upload', { method: 'POST', body: fd }) as { url: string };
      setSourceFile({ url: res.url.startsWith('http') ? res.url : window.location.origin + res.url, name: file.name });
    } catch (e: any) { toast.error('Upload failed', e.message); } finally { setUploading(false); }
  };

  const buildInCloud = async () => {
    if (!canBuild) { toast.error(source === 'topic' ? 'Write a topic first.' : 'Add the document or paste its text first.'); return; }
    setQueueing(true);
    try {
      const payload: Record<string, unknown> = { topic, audience, level, goal, duration, tone, numModules, price_usd: Number(priceUsd) || 0, price_inr: Number(priceInr) || 0 };
      if (source !== 'topic') { if (sourceText.trim()) payload.text = sourceText; else if (sourceFile) { payload.source_url = sourceFile.url; payload.name = sourceFile.name; } }
      const type = source === 'topic' ? 'course_from_prompt' : source === 'document' ? 'course_from_document' : 'course_from_transcript';
      const res = await adminFetch('/academy/ai-jobs', { method: 'POST', body: JSON.stringify({ ...modalAccountBody(), type, payload }) }) as { id: string };
      setBuildJobId(res.id);
      setStep('build');
    } catch (e: any) { toast.error('Could not start the build', e.message); } finally { setQueueing(false); }
  };

  // The improver hands back the brief's fields; the level and tone boxes only accept their listed choices.
  const applyBrief = (r: Applied) => {
    const f = r.improvedFields;
    if (!f) return;
    setTopic(f.topic ?? ''); setAudience(f.audience ?? ''); setGoal(f.goal ?? ''); if (f.duration) setDuration(f.duration);
    const lv = LEVELS.find(l => l.toLowerCase() === (f.level || '').toLowerCase()); if (lv) setLevel(lv);
    const tn = TONES.find(t => t.toLowerCase() === (f.tone || '').toLowerCase()); if (tn) setTone(tn);
  };

  const generate = async () => {
    if (!canGenerate) {
      toast.error(`Add ${missing.join(' and ')} first. The outline is only as good as the brief.`);
      return;
    }
    setGenerating(true);
    try {
      const data = await adminFetch('/academy/gemini-generate-course', {
        method: 'POST',
        body: JSON.stringify({ topic, audience, level, goal, numModules, duration, tone, model: selectedModel }),
      }) as Outline & { success: boolean };
      setOutline(data);
      setStep('preview');
    } catch (e: any) {
      toast.error(e.message || 'Failed to generate course outline');
    } finally {
      setGenerating(false);
    }
  };

  const createCourse = async () => {
    if (!outline) return;
    setCreating(true);
    try {
      const courseRes = await adminFetch('/academy/courses', {
        method: 'POST',
        body: JSON.stringify({
          title: outline.title,
          description: outline.description,
          level: outline.level,
          duration,
          category: outline.category,
          status: 'draft',
          price_usd: Math.round((Number(priceUsd) || 0) * 100),
          price_inr: Math.round((Number(priceInr) || 0) * 100),
          banner_url: bannerUrl || undefined,
          thumbnail_url: thumbnailUrl || undefined,
        }),
      }) as { id: string };

      for (const mod of outline.modules) {
        const modRes = await adminFetch('/academy/modules', {
          method: 'POST',
          body: JSON.stringify({ course_id: courseRes.id, title: mod.title, description: mod.description }),
        }) as { id: string };

        let lastLessonId: string | null = null;
        for (const lesson of mod.lessons) {
          const lessonRes = await adminFetch('/academy/lessons', {
            method: 'POST',
            body: JSON.stringify({ module_id: modRes.id, title: lesson.title, content_type: 'blocks' }),
          }) as { id: string };
          lastLessonId = lessonRes.id;

          await adminFetch(`/academy/lessons/${lessonRes.id}/sections`, {
            method: 'PUT',
            body: JSON.stringify({ sections: [{ section_type: 'markdown', content: `> ${lesson.summary}\n\n*Use the AI Studio tab in this course to draft full lesson content.*`, is_mandatory: true }] }),
          });
        }

        // Attach the generated quiz/assignment to the module's last lesson so
        // students hit them right after working through that module's content.
        const quiz = mod.skipQuiz ? undefined : mod.quiz;
        const assignment = mod.skipAssignment ? undefined : mod.assignment;
        if (lastLessonId && (quiz || assignment)) {
          const extraSections: Array<{ section_type: string; content: string; is_mandatory: boolean }> = [];

          if (quiz && quiz.questions?.length) {
            const quizRes = await adminFetch('/academy/quizzes', {
              method: 'POST',
              body: JSON.stringify({ course_id: courseRes.id, module_id: modRes.id, title: quiz.title, passing_score: quiz.passing_score, max_attempts: 3 }),
            }) as { id: string };

            for (const q of quiz.questions) {
              await adminFetch('/academy/quiz-questions', {
                method: 'POST',
                body: JSON.stringify({ quiz_id: quizRes.id, question_text: q.question_text, question_type: 'mcq', options: q.options, correct_answer: q.correct_answer, explanation: q.explanation, points: 1 }),
              });
            }

            extraSections.push({ section_type: 'quiz', content: JSON.stringify({ quizId: quizRes.id }), is_mandatory: true });
          }

          if (assignment) {
            const assignmentRes = await adminFetch('/academy/assignments', {
              method: 'POST',
              body: JSON.stringify({ lesson_id: lastLessonId, prompt_text: assignment.prompt_text, submission_type: assignment.submission_type, max_score: assignment.max_score }),
            }) as { id: string };

            extraSections.push({ section_type: 'assignment', content: JSON.stringify({ assignmentId: assignmentRes.id }), is_mandatory: true });
          }

          if (extraSections.length) {
            await adminFetch(`/academy/lessons/${lastLessonId}/sections`, {
              method: 'PUT',
              body: JSON.stringify({
                sections: [
                  { section_type: 'markdown', content: `> ${mod.lessons[mod.lessons.length - 1]?.summary || ''}\n\n*Use the AI Studio tab in this course to draft full lesson content.*`, is_mandatory: true },
                  ...extraSections,
                ],
              }),
            });
          }
        }
      }

      clearDraft();
      toast.success('Course created. Opening the course builder.');
      navigate(`/admin/academy/courses/${courseRes.id}`);
    } catch (e: any) {
      toast.error(e.message || 'Failed to create course from outline');
      setCreating(false);
    }
  };

  const patchModule = (idx: number, patch: Partial<OutlineModule>) => {
    if (!outline) return;
    const modules = [...outline.modules];
    modules[idx] = { ...modules[idx], ...patch };
    setOutline({ ...outline, modules });
  };
  const updateModuleField = (idx: number, field: 'title' | 'description', val: string) => patchModule(idx, { [field]: val });

  const patchLessons = (mIdx: number, fn: (l: OutlineLesson[]) => OutlineLesson[]) => {
    if (!outline) return;
    patchModule(mIdx, { lessons: fn(outline.modules[mIdx].lessons) });
  };
  const updateLessonField = (mIdx: number, lIdx: number, field: 'title' | 'summary', val: string) =>
    patchLessons(mIdx, ls => ls.map((l, i) => (i === lIdx ? { ...l, [field]: val } : l)));
  const removeLesson = (mIdx: number, lIdx: number) => patchLessons(mIdx, ls => (ls.length > 1 ? ls.filter((_, i) => i !== lIdx) : ls));
  const addLesson = (mIdx: number) => patchLessons(mIdx, ls => [...ls, { title: 'New lesson', summary: 'What this lesson covers' }]);
  const removeModule = (mIdx: number) => { if (outline && outline.modules.length > 1) setOutline({ ...outline, modules: outline.modules.filter((_, i) => i !== mIdx) }); };

  const totals = useMemo(() => {
    if (!outline) return { modules: 0, lessons: 0, quizzes: 0, assignments: 0 };
    return {
      modules: outline.modules.length,
      lessons: outline.modules.reduce((n, m) => n + m.lessons.length, 0),
      quizzes: outline.modules.filter(m => m.quiz?.questions?.length && !m.skipQuiz).length,
      assignments: outline.modules.filter(m => m.assignment && !m.skipAssignment).length,
    };
  }, [outline]);

  const stepIndex = step === 'brief' ? 0 : 1;
  const pathInfo = PATHS[path];

  return (
    <div className="w-full max-w-[1400px] mx-auto space-y-6 pb-16">
      <div className="flex items-center gap-3">
        <button
          onClick={() => navigate('/admin/academy/courses')}
          aria-label="Back to courses"
          className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 min-w-0"><span className="truncate">AI course wizard</span></h1>
          <p className="text-sm text-slate-500 mt-0.5">Describe the course, choose how it is built, and review the result before learners see anything.</p>
        </div>
      </div>

      <Steps path={path} current={stepIndex} />

      {step === 'brief' && (
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        <div className={`${CARD} space-y-5`}>
          {wasRestored && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
              <span>Restored the brief you were writing.</span>
              <button type="button" onClick={startFresh} className="font-medium text-slate-800 underline underline-offset-2 min-h-[32px]">Start fresh</button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Field id="wz-topic" label="Topic" field="topic" required>
            <input id="wz-topic" value={topic} onChange={e => setTopic(e.target.value)} placeholder="Contract redlining fundamentals" className={INPUT} />
          </Field>

            <Field id="wz-audience" label="Target audience" field="audience" required={path === 'outline'}>
            <input id="wz-audience" value={audience} onChange={e => setAudience(e.target.value)} placeholder="In-house legal counsel new to CLM tools" className={INPUT} />
          </Field>

          </div>

          <Field id="wz-goal" label="Primary goal" field="goal" required={path === 'outline'}>
            <textarea id="wz-goal" value={goal} onChange={e => setGoal(e.target.value)} rows={2} placeholder="Learners can identify and negotiate the ten riskiest clauses in a vendor contract" className={INPUT} />
          </Field>

          <Strength topic={topic} audience={audience} goal={goal} />

          <PromptImprover kind="course_brief" fields={{ topic, audience, level, goal, duration, tone }} onApply={applyBrief} />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field id="wz-level" label="Level" field="level">
              <select id="wz-level" value={level} onChange={e => setLevel(e.target.value)} className={INPUT}>
                {LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </Field>
            <Field id="wz-modules" label="Modules" field="modules">
              <input id="wz-modules" type="number" min={2} max={10} value={numModules}
                onChange={e => setNumModules(Math.min(10, Math.max(2, Number(e.target.value) || 2)))} className={INPUT} />
            </Field>
            <Field id="wz-duration" label="Approximate duration" field="duration">
              <input id="wz-duration" value={duration} onChange={e => setDuration(e.target.value)} placeholder="4 weeks" className={INPUT} />
            </Field>
            <Field id="wz-tone" label="Tone and style" field="tone">
              <select id="wz-tone" value={tone} onChange={e => setTone(e.target.value)} className={INPUT}>
                {TONES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </Field>
          </div>

          <fieldset className="border-t border-slate-200 pt-5">
            <legend className="text-sm font-medium text-slate-900">How should it be built</legend>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="How should it be built">
              {(['cloud', 'outline'] as const).map(k => {
                const p = PATHS[k];
                const on = path === k;
                return (
                  <label key={k} className={`block rounded-xl border p-4 cursor-pointer min-h-[44px] focus-within:outline focus-within:outline-2 focus-within:outline-indigo-600 ${on ? 'border-indigo-600 bg-slate-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                    <input type="radio" name="path" value={k} checked={on} onChange={() => setPath(k)} className="sr-only" />
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900">{p.name}</span>
                      <span className="text-xs text-slate-500 shrink-0 text-right">{p.time}</span>
                    </span>
                    <span className="mt-1 block text-xs leading-relaxed text-slate-600">{p.summary}</span>
                    <span className="mt-2 block text-xs text-slate-400">Best when: {p.bestFor}</span>
                  </label>
                );
              })}
            </div>

            <div className="mt-4 rounded-lg border border-slate-200 p-4 text-xs text-slate-600 space-y-2" aria-live="polite">
              <p className="font-medium text-slate-800">What you get with {pathInfo.name.toLowerCase()}</p>
              <ul className="space-y-1">
                {pathInfo.youGet.map(g => <li key={g} className="flex gap-2"><Check className="w-3.5 h-3.5 mt-0.5 text-emerald-600 shrink-0" aria-hidden />{g}</li>)}
              </ul>
              <p><span className="text-slate-500">Your part: </span>{pathInfo.youDo}</p>
              <p className="tabular-nums"><span className="text-slate-500">For {estimate.modules} modules: </span>
                {estimate.lessonsMin} to {estimate.lessonsMax} lessons, {estimate.quizzes} quizzes and {estimate.assignments} assignments.</p>
              <p className="text-slate-500">Either way the course is saved as a draft. Learners cannot see it until you publish.</p>
            </div>
          </fieldset>

          {path === 'outline' && (
            <>
              <div>
                <label htmlFor="wz-model" className="inline text-xs font-medium text-slate-500">Gemini model</label>
                <InfoTip field="model" />
                <div className="mt-2 relative max-w-xs">
                  <select id="wz-model" value={selectedModel} onChange={e => setSelectedModel(e.target.value)}
                    className="w-full appearance-none bg-slate-50 border border-slate-200 rounded-lg pl-3 pr-8 py-2 text-sm font-medium text-slate-700 focus:outline-none focus:border-indigo-500">
                    {models.map(m => <option key={m.name} value={m.name}>{m.displayName}</option>)}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden />
                </div>
              </div>

              <button
                onClick={generate}
                disabled={generating || !canGenerate}
                className="w-full flex items-center justify-center gap-2 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl font-medium text-sm shadow-sm transition-colors"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                {generating ? 'Designing the outline' : 'Generate the outline'}
              </button>
            </>
          )}

          {path === 'cloud' && (
            <>
              <fieldset>
                <legend className="inline text-xs font-medium text-slate-500">Start from</legend>
                <InfoTip field="source" />
                <div className="mt-2 flex flex-wrap gap-2">
                  {([['topic', 'The topic above'], ['document', 'A document'], ['transcript', 'A transcript']] as const).map(([v, label]) => (
                    <label key={v} className={`min-h-[40px] inline-flex items-center gap-2 px-3 rounded-lg border text-sm cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-indigo-600 ${source === v ? 'border-indigo-600 bg-slate-50 text-slate-900' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                      <input type="radio" name="source" value={v} checked={source === v} onChange={() => setSource(v)} className="sr-only" /> {label}
                    </label>
                  ))}
                </div>
              </fieldset>

              {source !== 'topic' && (
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-2 min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm text-slate-700 cursor-pointer">
                    {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    {sourceFile ? `File: ${sourceFile.name}` : 'Choose a file (PDF, DOCX, PPTX, TXT, MD, SRT or VTT)'}
                    <input type="file" className="sr-only" accept=".pdf,.docx,.pptx,.txt,.md,.srt,.vtt" disabled={uploading} onChange={e => { const f = e.target.files?.[0]; if (f) uploadSource(f); e.target.value = ''; }} />
                  </label>
                  <textarea
                    value={sourceText} onChange={e => setSourceText(e.target.value)} rows={5} aria-label="Or paste the text"
                    placeholder={source === 'document' ? 'Or paste the document text here' : 'Or paste the transcript here'}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 text-sm text-slate-800 focus:outline-none focus:border-indigo-500"
                  />
                  <p className="text-xs text-slate-500">The course is built from this text. The topic above is used as its focus.</p>
                </div>
              )}

              <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="checkbox" checked={withVideos} onChange={e => setWithVideos(e.target.checked)} className="mt-1" />
                <span>Plan a video for each lesson afterwards <InfoTip field="videos" /></span>
              </label>

              <ModalAccountSelect />

              <button
                onClick={buildInCloud}
                disabled={queueing || uploading || !canBuild}
                className="w-full flex items-center justify-center gap-2 py-3 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl font-medium text-sm transition-colors"
              >
                {queueing ? <Loader2 className="w-4 h-4 animate-spin" /> : null} Build the full course
              </button>
            </>
          )}

          {missing.length > 0 && (
            <p className="text-xs text-slate-500 -mt-2">To continue, add {missing.join(' and ')}.</p>
          )}
        </div>
        <aside aria-label="About this wizard" className="space-y-4 xl:sticky xl:top-4"><WizardGuide defaultOpen /></aside>
        </div>
      )}

      {step === 'brief' && <RecentBuilds onOpen={(id) => { setBuildJobId(id); setStep('build'); }} />}

      {step === 'build' && buildJobId && (
        <CloudCourseBuild jobId={buildJobId} withVideos={withVideos} onBack={() => { setStep('brief'); setBuildJobId(null); }} />
      )}

      {step === 'preview' && outline && (
        <div className="space-y-4">
          <div className={`${CARD} space-y-4`}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" aria-hidden /> Outline ready. Edit anything before the course is created.
              </span>
              <button
                onClick={() => { setStep('brief'); }}
                className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-800 min-h-[32px]"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden /> Back to the brief
              </button>
            </div>
            <input
              value={outline.title}
              aria-label="Course title"
              onChange={e => setOutline({ ...outline, title: e.target.value })}
              className="w-full text-lg font-semibold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-indigo-500 focus:outline-none pb-1"
            />
            <textarea
              value={outline.description}
              aria-label="Course description"
              onChange={e => setOutline({ ...outline, description: e.target.value })}
              rows={2}
              className="w-full text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500"
            />
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              {([['Modules', totals.modules], ['Lessons', totals.lessons], ['Quizzes', totals.quizzes], ['Assignments', totals.assignments]] as const).map(([k, v]) => (
                <div key={k} className="rounded-lg border border-slate-200 px-3 py-2">
                  <dt className="text-slate-500">{k}</dt>
                  <dd className="mt-0.5 text-lg font-medium text-slate-900 tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500">
              <span>{outline.level}</span><span aria-hidden>·</span><span>{outline.category}</span><span aria-hidden>·</span><span>{duration}</span>
            </div>
          </div>

          {outline.modules.map((mod, mIdx) => (
            <div key={mIdx} className={`${CARD} !p-4 sm:!p-5 space-y-3`}>
              <div className="flex items-start gap-2">
                <span className="shrink-0 w-6 h-6 rounded-full bg-slate-100 text-slate-700 text-xs font-medium flex items-center justify-center mt-0.5 tabular-nums">{mIdx + 1}</span>
                <div className="flex-1 min-w-0 space-y-2">
                  <input
                    value={mod.title}
                    aria-label={`Module ${mIdx + 1} title`}
                    onChange={e => updateModuleField(mIdx, 'title', e.target.value)}
                    className="w-full font-medium text-slate-900 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-indigo-500 focus:outline-none"
                  />
                  <input
                    value={mod.description}
                    aria-label={`Module ${mIdx + 1} description`}
                    onChange={e => updateModuleField(mIdx, 'description', e.target.value)}
                    className="w-full text-xs text-slate-500 bg-transparent border-b border-transparent hover:border-slate-200 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                {outline.modules.length > 1 && (
                  <button type="button" onClick={() => removeModule(mIdx)} aria-label={`Remove module ${mIdx + 1}`}
                    className="shrink-0 p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100"><X className="w-4 h-4" aria-hidden /></button>
                )}
              </div>
              <div className="pl-8 space-y-2">
                {mod.lessons.map((lesson, lIdx) => (
                  <div key={lIdx} className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-start gap-2">
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <input
                        value={lesson.title}
                        aria-label={`Module ${mIdx + 1} lesson ${lIdx + 1} title`}
                        onChange={e => updateLessonField(mIdx, lIdx, 'title', e.target.value)}
                        className="w-full text-sm font-medium text-slate-800 bg-transparent focus:outline-none"
                      />
                      <input
                        value={lesson.summary}
                        aria-label={`Module ${mIdx + 1} lesson ${lIdx + 1} summary`}
                        onChange={e => updateLessonField(mIdx, lIdx, 'summary', e.target.value)}
                        className="w-full text-xs text-slate-500 bg-transparent focus:outline-none"
                      />
                    </div>
                    {mod.lessons.length > 1 && (
                      <button type="button" onClick={() => removeLesson(mIdx, lIdx)} aria-label={`Remove lesson ${lIdx + 1} of module ${mIdx + 1}`}
                        className="shrink-0 p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-white"><X className="w-4 h-4" aria-hidden /></button>
                    )}
                  </div>
                ))}
                <button type="button" onClick={() => addLesson(mIdx)}
                  className="inline-flex items-center gap-1.5 min-h-[32px] text-xs font-medium text-slate-600 hover:text-slate-900">
                  <Plus className="w-3.5 h-3.5" aria-hidden /> Add a lesson
                </button>

                {(mod.quiz?.questions?.length || mod.assignment) && (
                  <div className="pt-2 space-y-1.5 text-xs text-slate-600">
                    {!!mod.quiz?.questions?.length && (
                      <label className="flex items-center gap-2 cursor-pointer min-h-[28px]">
                        <input type="checkbox" checked={!mod.skipQuiz} onChange={e => patchModule(mIdx, { skipQuiz: !e.target.checked })} />
                        <span>Quiz: {mod.quiz!.title} ({mod.quiz!.questions.length} questions)</span>
                        <InfoTip field="quiz" />
                      </label>
                    )}
                    {mod.assignment && (
                      <label className="flex items-center gap-2 cursor-pointer min-h-[28px]">
                        <input type="checkbox" checked={!mod.skipAssignment} onChange={e => patchModule(mIdx, { skipAssignment: !e.target.checked })} />
                        <span>Assignment ({mod.assignment.submission_type}, {mod.assignment.max_score} points)</span>
                        <InfoTip field="assignment" />
                      </label>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}

          <div className={`${CARD} space-y-4`}>
            <h3 className="text-sm font-medium text-slate-800">Pricing and images</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field id="wz-usd" label="Price (USD)" field="priceUsd">
                <input id="wz-usd" type="number" min={0} value={priceUsd} onChange={e => setPriceUsd(e.target.value)} className={INPUT} />
              </Field>
              <Field id="wz-inr" label="Price (INR)" field="priceInr">
                <input id="wz-inr" type="number" min={0} value={priceInr} onChange={e => setPriceInr(e.target.value)} className={INPUT} />
              </Field>
            </div>
            <Field id="wz-banner" label="Banner image address (optional)" field="banner">
              <input id="wz-banner" value={bannerUrl} onChange={e => setBannerUrl(e.target.value)} placeholder="Paste an image address, or set this later in the course builder" className={INPUT} />
            </Field>
            <Field id="wz-thumb" label="Thumbnail image address (optional)" field="thumbnail">
              <input id="wz-thumb" value={thumbnailUrl} onChange={e => setThumbnailUrl(e.target.value)} placeholder="Paste an image address, or set this later in the course builder" className={INPUT} />
            </Field>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-1.5">
            <p className="font-medium text-slate-800">What happens when you create it</p>
            <ul className="list-disc pl-4 space-y-1">
              <li>The course is saved as a draft. Learners cannot see it.</li>
              <li>Each lesson starts as its summary. Fill it in with the AI studio tab or write it yourself.</li>
              <li>The course builder opens next. Video planning, the publish checklist and the feedback inbox are there.</li>
            </ul>
          </div>

          <button
            onClick={createCourse}
            disabled={creating}
            className="w-full flex items-center justify-center gap-2 py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-medium text-sm shadow-sm transition-colors sticky bottom-4"
          >
            {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />}
            {creating ? 'Creating the course and curriculum' : 'Create this course'}
            {!creating && <ArrowRight className="w-4 h-4" />}
          </button>
        </div>
      )}
    </div>
  );
}
