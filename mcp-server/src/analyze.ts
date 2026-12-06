// Checking a course the way a careful reviewer would, from facts already fetched. Pure: no network, so every rule is tested.
// Severity: "blocker" would stop a good course going live or breaks what a learner sees; "warning" is worth fixing; "info" is for awareness.

export type Severity = 'blocker' | 'warning' | 'info';
export interface Finding { severity: Severity; where: string; text: string; fix?: string }

export const MIN_LESSON_TEXT = 120;
const PLACEHOLDERS = [/Draft this lesson's full content in the Course Builder/i, /Expand this lesson with the AI studio/i, /^>\s*\S[^\n]*\n*$/];

export const sectionJson = (s: any): any => { try { return typeof s?.content === 'string' ? JSON.parse(s.content) : s?.content; } catch { return null; } };
export const markdownOf = (sections: any[]): string => (sections || []).filter(s => s.section_type === 'markdown').map(s => String(s.content || '')).join('\n\n');
const plain = (md: string) => md.replace(/[#>*_`\[\]()-]/g, ' ').replace(/\s+/g, ' ').trim();

/** Lesson text that is only the starter a new lesson gets: a summary line and a note to write the rest. */
export function isStarterText(md: string): boolean {
  const t = String(md || '').trim();
  if (!t) return false;
  if (/Draft this lesson's full content in the Course Builder|Expand this lesson with the AI studio/i.test(t)) return true;
  return plain(t).length < 400 && PLACEHOLDERS[2].test(t);
}

export interface QuizFacts { id: string; title: string; questions?: any[] }
export interface CourseFacts {
  course: any;
  structure: { id: string; title: string; lessons?: { id: string; title: string; sections?: any[] }[] }[];
  quizzes?: QuizFacts[];                               // with `questions` only when fetched in depth
  assignmentIds?: Set<string> | string[];
  checklist?: { items: { id: string; label: string; ok: boolean; required: boolean; detail: string; lessons: string[] }[]; canPublish: boolean } | null;
  reviews?: { lessonId?: string; lesson_id?: string; state: 'none' | 'reviewed' | 'stale' }[];
  drafts?: { lesson_id: string; status: string; version: number; error?: string | null }[];
  plan?: { summary?: { lessons: number; complete: number; percent: number; drift: number; extra: number; planned: number; orphans: number } } | null;
}

export function checkQuiz(quiz: QuizFacts, where: string): Finding[] {
  const out: Finding[] = [];
  const qs = quiz.questions;
  if (!qs) return out;
  if (!qs.length) out.push({ severity: 'blocker', where, text: `The quiz "${quiz.title}" has no questions.`, fix: 'add_quiz_question' });
  qs.forEach((q, i) => {
    const n = `${where}, question ${i + 1}`;
    let options: string[] = [];
    try { options = Array.isArray(q.options) ? q.options : JSON.parse(q.options || '[]'); } catch { options = []; }
    const type = q.question_type || 'mcq';
    if (!String(q.question_text || '').trim()) out.push({ severity: 'blocker', where: n, text: 'The question has no text.' });
    if (type === 'short_answer') return;
    if (options.length < 2) out.push({ severity: 'blocker', where: n, text: 'The question needs at least two options.' });
    if (new Set(options.map(o => String(o).trim().toLowerCase())).size !== options.length) out.push({ severity: 'warning', where: n, text: 'Two options are the same.' });
    if (type === 'multi_select') {
      let right: string[] = [];
      try { right = JSON.parse(q.correct_answer || '[]'); } catch { right = []; }
      if (!right.length || right.some(r => !options.includes(r))) out.push({ severity: 'blocker', where: n, text: 'The correct answers are empty or are not among the options.' });
    } else if (!q.correct_answer || !options.includes(q.correct_answer)) out.push({ severity: 'blocker', where: n, text: 'The correct answer is empty or does not match any option exactly.', fix: 'update_quiz_question' });
    if (!String(q.explanation || '').trim()) out.push({ severity: 'info', where: n, text: 'No explanation is shown after the answer.' });
  });
  return out;
}

export function analyzeCourse(f: CourseFacts): { findings: Finding[]; counts: Record<Severity, number>; ok: boolean; summary: Record<string, number> } {
  const out: Finding[] = [];
  const c = f.course || {};
  const quizById = new Map((f.quizzes || []).map(q => [q.id, q]));
  const assignments = new Set(Array.isArray(f.assignmentIds) ? f.assignmentIds : f.assignmentIds ? [...f.assignmentIds] : []);
  const review = new Map((f.reviews || []).map(r => [r.lessonId ?? r.lesson_id ?? '', r.state]));
  const draftBy = new Map<string, { status: string; error?: string | null }>();
  for (const d of [...(f.drafts || [])].sort((a, b) => a.version - b.version)) draftBy.set(d.lesson_id, d);
  const seenQuiz = new Set<string>();

  if (!String(c.title || '').trim()) out.push({ severity: 'blocker', where: 'course', text: 'The course has no title.' });
  if (!String(c.description || '').trim()) out.push({ severity: 'warning', where: 'course', text: 'The course has no description, so the catalog shows nothing under the title.' });
  if (!f.structure.length) out.push({ severity: 'blocker', where: 'course', text: 'The course has no modules.', fix: 'create_module' });

  let lessons = 0, withVideo = 0, written = 0;
  for (const m of f.structure) {
    const mw = `module "${m.title}"`;
    if (!String(m.title || '').trim()) out.push({ severity: 'blocker', where: mw, text: 'The module has no title.' });
    const ls = m.lessons || [];
    if (!ls.length) out.push({ severity: 'blocker', where: mw, text: 'The module has no lessons.', fix: 'create_lesson' });
    const titles = new Map<string, number>();
    let moduleHasQuiz = false;
    for (const l of ls) {
      lessons++;
      const lw = `lesson "${l.title}" (${mw})`;
      titles.set(l.title.trim().toLowerCase(), (titles.get(l.title.trim().toLowerCase()) || 0) + 1);
      const sections = l.sections || [];
      if (!sections.length) { out.push({ severity: 'blocker', where: lw, text: 'The lesson has no content blocks.', fix: 'set_lesson_content' }); continue; }
      const md = markdownOf(sections), chars = plain(md).length;
      if (chars < MIN_LESSON_TEXT) out.push({ severity: 'blocker', where: lw, text: `The lesson text is only ${chars} characters; a lesson needs at least ${MIN_LESSON_TEXT}.`, fix: 'set_lesson_content' });
      else if (isStarterText(md)) out.push({ severity: 'warning', where: lw, text: 'The lesson still has its starter text (a summary and a note to write the rest).', fix: 'set_lesson_content' });
      else written++;
      for (const s of sections) {
        if (s.section_type === 'quiz') {
          moduleHasQuiz = true;
          const id = sectionJson(s)?.quizId;
          if (!id || !quizById.has(id)) out.push({ severity: 'blocker', where: lw, text: `A quiz block points to a quiz that does not exist (${id || 'no id'}). Learners would see an empty block.`, fix: 'attach_quiz_to_lesson' });
          else { seenQuiz.add(id); out.push(...checkQuiz(quizById.get(id)!, `quiz "${quizById.get(id)!.title}" (${lw})`)); }
        } else if (s.section_type === 'assignment') {
          const id = sectionJson(s)?.assignmentId;
          if (!id || (assignments.size && !assignments.has(id))) out.push({ severity: 'blocker', where: lw, text: `An assignment block points to an assignment that does not exist (${id || 'no id'}).` });
        } else if (s.section_type === 'interactive_video') {
          const v = sectionJson(s);
          if (!v?.src) out.push({ severity: 'blocker', where: lw, text: 'A video block has no video file.' });
          else { withVideo++; if (!v.scriptSrc && !draftBy.get(l.id)) out.push({ severity: 'info', where: lw, text: 'The video has no saved script, so its words cannot be edited or translated until it is made again once.' }); }
        }
      }
      const st = review.get(l.id);
      if (f.reviews && st !== 'reviewed') out.push({ severity: 'warning', where: lw, text: st === 'stale' ? 'The lesson changed after it was reviewed; review it again.' : 'The lesson has not been reviewed.', fix: 'mark_lesson_reviewed' });
      const d = draftBy.get(l.id);
      if (d?.status === 'failed') out.push({ severity: 'warning', where: lw, text: `The last video script failed: ${d.error || 'no reason given'}`, fix: 'write_video_script' });
      if (d?.status === 'review') out.push({ severity: 'info', where: lw, text: 'A video script is waiting to be reviewed and approved.', fix: 'approve_video_script' });
    }
    for (const [t, n] of titles) if (t && n > 1) out.push({ severity: 'warning', where: mw, text: `Two lessons are both called "${t}".` });
    if (ls.length && !moduleHasQuiz && !(f.quizzes || []).some(q => (q as any).module_id && (q as any).module_id === m.id)) out.push({ severity: 'info', where: mw, text: 'The module has no quiz.', fix: 'create_quiz' });
  }
  for (const q of f.quizzes || []) if (!seenQuiz.has(q.id)) out.push({ severity: 'info', where: `quiz "${q.title}"`, text: 'The quiz is not shown in any lesson.', fix: 'attach_quiz_to_lesson' });
  if (lessons && !withVideo) out.push({ severity: 'info', where: 'course', text: 'No lesson has a video yet.' });

  if (f.checklist && !f.checklist.canPublish) for (const i of f.checklist.items.filter(x => x.required && !x.ok)) out.push({ severity: 'blocker', where: 'publishing', text: `${i.label}: ${i.detail}` });
  if (f.plan?.summary) {
    const s = f.plan.summary;
    if (s.drift) out.push({ severity: 'warning', where: 'plan', text: `${s.drift} title, description or order difference between the plan and the course.`, fix: 'sync_plan' });
    if (s.extra) out.push({ severity: 'warning', where: 'plan', text: `${s.extra} module or lesson exists only in the course, not in the plan.`, fix: 'sync_plan' });
    if (s.planned) out.push({ severity: 'warning', where: 'plan', text: `${s.planned} planned lesson is not in the course yet.`, fix: 'sync_plan' });
    if (s.orphans) out.push({ severity: 'warning', where: 'plan', text: `${s.orphans} plan item points to something that was deleted from the course.`, fix: 'sync_plan' });
  } else if (f.plan === null) out.push({ severity: 'info', where: 'plan', text: 'This course has no plan, so progress cannot be tracked against one.', fix: 'adopt_course' });

  const counts = { blocker: 0, warning: 0, info: 0 } as Record<Severity, number>;
  for (const x of out) counts[x.severity]++;
  const order: Record<Severity, number> = { blocker: 0, warning: 1, info: 2 };
  out.sort((a, b) => order[a.severity] - order[b.severity]);
  return { findings: out, counts, ok: counts.blocker === 0, summary: { modules: f.structure.length, lessons, lessonsWritten: written, lessonsWithVideo: withVideo, quizzes: (f.quizzes || []).length } };
}

/** A lesson as a learner reads it, as plain text, so a reviewer can judge it without the site. */
export function renderLesson(l: { title: string; sections?: any[] }, quizzes: Map<string, QuizFacts> = new Map()): string {
  const parts = [`# ${l.title}`];
  for (const s of l.sections || []) {
    const j = sectionJson(s);
    switch (s.section_type) {
      case 'markdown': parts.push(String(s.content || '').trim()); break;
      case 'interactive_video': parts.push(`[Video: ${j?.title || 'lesson video'}${j?.duration ? `, ${Math.round(j.duration / 60 * 10) / 10} min` : ''}, ${(j?.checkpoints || []).length} question(s) inside${(j?.audioTracks || []).length ? `, voices: ${j.audioTracks.map((t: any) => t.label).join(', ')}` : ''}]`); break;
      case 'quiz': {
        const q = quizzes.get(j?.quizId);
        parts.push(q ? `[Quiz: ${q.title}]\n${(q.questions || []).map((x, i) => `${i + 1}. ${x.question_text}`).join('\n')}` : `[Quiz ${j?.quizId || ''}: not found]`); break;
      }
      case 'assignment': parts.push('[Assignment]'); break;
      case 'exercise': parts.push('[Exercise]'); break;
      case 'image': case 'video': case 'ppt': parts.push(`[${s.section_type}]`); break;
      default: parts.push(`[${s.section_type}]`);
    }
  }
  return parts.join('\n\n');
}
