// The checker that looks at a course package: on dev before it is sent, and again on prod when it arrives (PRODUCTION_PLAN 3.2). It reads only the package,
// so both sides get the same answer. Ships in BOTH builds: no studio imports.
//
// P13: findings come in two levels. Blocking ones must be fixed on dev before approval (a broken video, placeholder text, an invalid quiz, a missing
// asset-pack item). Warnings can be approved past by an admin with a one-line reason that goes into the approval log.

import type { CoursePackage } from './_publishPackage';
import { checkButtons, parseVideoContent } from '../../academy/_interactiveVideo';
import { legalFlags } from './_legalSafety';
import { mediaProblems } from '../../academy/_placeholderMedia';
import { rawMarkupIssues } from '../../academy/_lessonText';

export type Level = 'block' | 'warn';
export interface Finding { id: string; level: Level; area: 'course' | 'text' | 'quiz' | 'video' | 'assets' | 'media' | 'code'; text: string; lessons: string[] }

/** The lesson block types this code can show. A package that needs another one is refused with "deploy dev first". */
export const KNOWN_BLOCK_TYPES = new Set(['markdown', 'text', 'image', 'video', 'interactive_video', 'quiz', 'assignment', 'exercise', 'ppt', 'pdf', 'slides', 'code', 'embed']);
export const STARTER_MARK = 'Expand this lesson with the AI studio tab';
export const MIN_TEXT = 120;
export const SHORT_TEXT = 400;
/** The asset pack pieces without which a course is not sent (A5); the optional ones (trailer, certificate preview) only show as notes. */
export const REQUIRED_ASSETS = ['cover', 'share_image', 'description', 'outcomes', 'seo_title', 'meta_description'] as const;

const names = (ls: Record<string, any>[]) => ls.slice(0, 6).map(l => l.title);
const words = (s: unknown) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length;
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export function checkPackage(pkg: CoursePackage): Finding[] {
  const out: Finding[] = [];
  const add = (f: Finding) => out.push(f);
  const c = pkg.course || {};
  const lessons = pkg.lessons || [], blocks = pkg.blocks || [], quizzes = pkg.quizzes || [];
  const byLesson = new Map<string, any[]>();
  for (const b of blocks) (byLesson.get(b.lesson_id) || byLesson.set(b.lesson_id, []).get(b.lesson_id)!).push(b);

  // course basics
  const missing = [!String(c.title || '').trim() && 'a title', words(c.description) < 5 && 'a description', !String(c.level || '').trim() && 'a level', !String(c.category || '').trim() && 'a category'].filter(Boolean) as string[];
  if (missing.length) add({ id: 'basics', level: 'block', area: 'course', text: `The course needs ${missing.join(', ')}.`, lessons: [] });
  if (!lessons.length) add({ id: 'lessons', level: 'block', area: 'course', text: 'The course has no lessons.', lessons: [] });
  const paid = Number(c.price_usd) > 0 || Number(c.price_inr) > 0;
  if (!paid) add({ id: 'price-zero', level: 'warn', area: 'course', text: 'The price is zero: learners get this course free.', lessons: [] });
  // A7, A11: a paid course shows one free lesson with a video to anyone who has not paid, so the visitor can see what is being sold. Free courses need none.
  if (paid && lessons.length) {
    const hasVideo = (l: any) => !!String(l.video_url || '').trim() || (byLesson.get(l.id) || []).some(b => b.section_type === 'interactive_video' || b.section_type === 'video');
    const previews = lessons.filter(l => !!l.is_preview && hasVideo(l));
    if (!previews.length) add({ id: 'no-preview', level: 'block', area: 'course', text: lessons.some(l => !!l.is_preview) ? 'The lesson marked as a free preview has no video. A paid course needs one free preview lesson with a video.' : 'A paid course needs one free preview lesson with a video. Open the first lesson in the builder and switch on "Free preview" (it is on by default for the first lesson with a video).', lessons: names(lessons.filter(l => !!l.is_preview)) });
  }
  if (!c.has_certification) add({ id: 'certificate', level: 'warn', area: 'course', text: 'Learners will not get a certificate.', lessons: [] });

  // lesson text: real, long enough, no starter text (N7)
  const textOf = (l: any) => [plain(String(l.content_body || '')), ...(byLesson.get(l.id) || []).filter(b => b.section_type === 'markdown' || b.section_type === 'text').map(b => String(b.content || ''))].join(' ').trim();
  const starter = lessons.filter(l => (byLesson.get(l.id) || []).some(b => String(b.content || '').includes(STARTER_MARK)) || String(l.content_body || '').includes(STARTER_MARK));
  if (starter.length) add({ id: 'starter-text', level: 'block', area: 'text', text: `${starter.length} lesson${starter.length === 1 ? ' still has' : 's still have'} the starter text from the plan ("Expand this lesson ..."). Write the lesson, or draft it from its script.`, lessons: names(starter) });
  const noText = lessons.filter(l => !starter.includes(l) && textOf(l).length < MIN_TEXT);
  if (noText.length) add({ id: 'no-text', level: 'block', area: 'text', text: `${noText.length} lesson${noText.length === 1 ? ' has' : 's have'} less than ${MIN_TEXT} characters of text. Every lesson needs written text with its video.`, lessons: names(noText) });
  const short = lessons.filter(l => !starter.includes(l) && !noText.includes(l) && textOf(l).length < SHORT_TEXT);
  if (short.length) add({ id: 'short-text', level: 'warn', area: 'text', text: `${short.length} lesson${short.length === 1 ? ' has' : 's have'} short text (under ${SHORT_TEXT} characters).`, lessons: names(short) });
  // Preview check: text that would show raw markup to a learner (escaped line breaks, unknown callout or tag, a leftover template word)
  const rawText = (l: any) => [String(l.content_body || ''), ...(byLesson.get(l.id) || []).filter(b => b.section_type === 'markdown' || b.section_type === 'text').map(b => String(b.content || ''))].join('\n');
  const rough = lessons.map(l => ({ l, issues: rawMarkupIssues(rawText(l)) })).filter(x => x.issues.length);
  if (rough.length) add({ id: 'raw-markup', level: 'warn', area: 'text', text: `${rough.length} lesson${rough.length === 1 ? ' shows' : 's show'} raw markup to learners: ${rough[0].issues[0]}.`, lessons: names(rough.map(x => x.l)) });
  // Q6, N8: the legal-safety pass over the lesson text itself (a lesson never states law as advice and never invents a case or a statute)
  const ground = [c.title, c.description, c.long_description].filter(Boolean).join(' ');
  const legal = lessons.map(l => ({ l, f: legalFlags([{ where: 'Text', text: textOf(l) }], ground) })).filter(x => x.f.length);
  const legalBlock = legal.filter(x => x.f.some(f => f.level === 'block')), legalWarn = legal.filter(x => !x.f.some(f => f.level === 'block'));
  if (legalBlock.length) add({ id: 'legal-text', level: 'block', area: 'text', text: `${legalBlock.length} lesson${legalBlock.length === 1 ? ' states' : 's state'} law as advice, or name a case or statute that may be invented: ${legalBlock.slice(0, 2).map(x => `"${x.f[0].quote}"`).join(', ')}. A person must check each one.`, lessons: names(legalBlock.map(x => x.l)) });
  if (legalWarn.length) add({ id: 'legal-country', level: 'warn', area: 'text', text: `${legalWarn.length} lesson${legalWarn.length === 1 ? ' makes' : 's make'} a claim that depends on the country without saying which.`, lessons: names(legalWarn.map(x => x.l)) });
  const seen = new Map<string, number>(); for (const l of lessons) seen.set(String(l.title).trim().toLowerCase(), (seen.get(String(l.title).trim().toLowerCase()) || 0) + 1);
  const dup = lessons.filter(l => (seen.get(String(l.title).trim().toLowerCase()) || 0) > 1);
  if (dup.length) add({ id: 'dup-titles', level: 'warn', area: 'text', text: 'Some lessons share a title.', lessons: [...new Set(names(dup))] });

  // B5, B7, B8: every timed button on every video points at something that exists, comes before the video ends, and the enroll button sits only where a visitor can see it
  const mediaSet = new Set((pkg.media || []).map(m => m.key)), quizSet = new Set(quizzes.map(q => String(q.id)));
  const buttonProblems: { text: string; level: 'block' | 'warn'; lesson: string }[] = [];
  for (const l of lessons) {
    const blocksOf = byLesson.get(l.id) || [];
    const anchors = new Set<string>();
    for (const b of blocksOf) { try { const j = JSON.parse(String(b.content)); if (j?.exerciseId) anchors.add(`ex-${j.exerciseId}`); if (j?.assignmentId) anchors.add(`asn-${j.assignmentId}`); if (j?.quizId) anchors.add(`quiz-${j.quizId}`); } catch { /* text */ } }
    for (const b of blocksOf.filter(x => x.section_type === 'interactive_video')) {
      const v = parseVideoContent(String(b.content)); if (!v?.buttons?.length) continue;
      for (const pr of checkButtons(v, { mediaKeys: mediaSet, quizIds: quizSet, anchors, isPreview: !!l.is_preview })) buttonProblems.push({ ...pr, lesson: l.title });
    }
  }
  for (const level of ['block', 'warn'] as const) { const list = buttonProblems.filter(p => p.level === level); if (list.length) add({ id: `buttons-${level}`, level, area: 'video', text: `${list.length} video button problem${list.length === 1 ? '' : 's'}: ${list[0].text}${list.length > 1 ? ` (and ${list.length - 1} more)` : ''}`, lessons: [...new Set(list.map(p => p.lesson))].slice(0, 6) }); }

  // Placeholder media never reaches students: joke and sample videos, and video lessons or blocks with nothing in them.
  const placeholder = lessons.map(l => ({ l, p: mediaProblems({ title: l.title, content_type: l.content_type, video_url: l.video_url, content_body: l.content_body, blocks: byLesson.get(l.id) || [] }) })).filter(x => x.p.length);
  if (placeholder.length) add({ id: 'placeholder-media', level: 'block', area: 'media', text: `${placeholder.length} lesson${placeholder.length === 1 ? ' has' : 's have'} placeholder or empty media. ${placeholder[0].p[0]}`, lessons: names(placeholder.map(x => x.l)) });

  // videos: a file, a duration, and the file travels with the package
  const mediaKeys = new Set((pkg.media || []).map(m => m.key));
  const noVideo = lessons.filter(l => !(byLesson.get(l.id) || []).some(b => b.section_type === 'interactive_video' || b.section_type === 'video') && !l.video_url);
  if (noVideo.length) add({ id: 'no-video', level: 'warn', area: 'video', text: `${noVideo.length} lesson${noVideo.length === 1 ? ' has' : 's have'} no video.`, lessons: names(noVideo) });
  const brokenVideo: string[] = [];
  for (const l of lessons) for (const b of byLesson.get(l.id) || []) {
    if (b.section_type !== 'interactive_video') continue;
    let v: any = null; try { v = JSON.parse(b.content); } catch { /* unreadable */ }
    const key = typeof v?.src === 'string' ? (/\/api\/assets\/(.+)$/.exec(v.src)?.[1] || '') : '';
    if (!v || !v.src || (Array.isArray(v.chapters) && !v.chapters.length && !v.duration) || (key && !mediaKeys.has(decodeURIComponent(key)))) brokenVideo.push(l.title);
  }
  if (brokenVideo.length) add({ id: 'broken-video', level: 'block', area: 'video', text: `${brokenVideo.length} lesson video${brokenVideo.length === 1 ? ' is' : 's are'} broken: no file, no chapters, or the file is not in the package.`, lessons: [...new Set(brokenVideo)].slice(0, 6) });
  // Q9: every published video has captions: timed text for the player, or a captioned picture with a plain copy for the captions button
  const noCaptions: string[] = [];
  for (const l of lessons) for (const b of byLesson.get(l.id) || []) {
    if (b.section_type !== 'interactive_video') continue;
    let v: any = null; try { v = JSON.parse(b.content); } catch { continue; }
    if (v && v.src && !((Array.isArray(v.captions) && v.captions.length) || v.captionsSrc || v.srcPlain)) noCaptions.push(l.title);
  }
  if (noCaptions.length) add({ id: 'no-captions', level: 'block', area: 'video', text: `${noCaptions.length} video${noCaptions.length === 1 ? ' has' : 's have'} no captions. Every published video needs them: make the video again, or add a caption file.`, lessons: [...new Set(noCaptions)].slice(0, 6) });
  const noHash = (pkg.media || []).filter(m => !m.sha256);
  if (noHash.length) add({ id: 'media-unhashed', level: 'warn', area: 'media', text: `${noHash.length} file${noHash.length === 1 ? ' has' : 's have'} no recorded size and checksum, so prod cannot verify ${noHash.length === 1 ? 'it' : 'them'} after copying.`, lessons: [] });

  // quizzes: valid, and every module has one
  const badQuiz: string[] = [];
  const moduleIds = new Set((pkg.modules || []).map(m => m.id));
  for (const q of quizzes) {
    const bad = !q.questions?.length || q.questions.some((x: any) => {
      let opts: unknown[] = []; try { opts = typeof x.options === 'string' ? JSON.parse(x.options || '[]') : x.options || []; } catch { return true; }
      if (!String(x.question_text || '').trim()) return true;
      if (x.question_type === 'short_answer') return false;
      if (!Array.isArray(opts) || opts.length < 2) return true;
      let right: unknown[] = [String(x.correct_answer ?? '')];
      if (x.question_type === 'multi_select') { try { right = JSON.parse(String(x.correct_answer)); } catch { return true; } }
      return !right.length || right.some(r => !opts.map(String).includes(String(r)));
    }) || (q.module_id && !moduleIds.has(q.module_id));
    if (bad) badQuiz.push(q.title);
  }
  if (badQuiz.length) add({ id: 'bad-quiz', level: 'block', area: 'quiz', text: `${badQuiz.length} quiz${badQuiz.length === 1 ? ' has' : 'zes have'} a question without text, with fewer than two options, or whose right answer is not one of the options.`, lessons: badQuiz.slice(0, 6) });
  const noQuiz = (pkg.modules || []).filter(m => !quizzes.some(q => q.module_id === m.id && q.questions?.length));
  if (noQuiz.length) add({ id: 'no-quiz', level: 'warn', area: 'quiz', text: `${noQuiz.length} module${noQuiz.length === 1 ? ' has' : 's have'} no quiz.`, lessons: names(noQuiz) });

  // asset pack (A5): the required pieces block the send, the optional ones are notes
  const have = new Set((pkg.assets || []).filter(a => a.status === 'approved').map(a => a.kind));
  const lacking = REQUIRED_ASSETS.filter(k => !have.has(k));
  if (lacking.length) add({ id: 'assets', level: 'block', area: 'assets', text: `The asset pack is not approved: missing ${lacking.join(', ')}.`, lessons: [] });
  for (const k of ['trailer', 'certificate_preview']) if (!have.has(k)) add({ id: `asset-${k}`, level: 'warn', area: 'assets', text: `Optional: no ${k.replace('_', ' ')}.`, lessons: [] });
  const thumbs = (pkg.assets || []).filter(a => a.kind === 'lesson_thumb' && a.status === 'approved').length;
  if (lessons.length && thumbs < lessons.length) add({ id: 'lesson-thumbs', level: 'warn', area: 'assets', text: `${lessons.length - thumbs} lesson${lessons.length - thumbs === 1 ? ' has' : 's have'} no thumbnail.`, lessons: [] });
  return out;
}

export const blocking = (f: Finding[]) => f.filter(x => x.level === 'block');
export const warnings = (f: Finding[]) => f.filter(x => x.level === 'warn');
