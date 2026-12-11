import { verifyAdminRequest, corsResponse, corsOptionsResponse, errorResponse, hasPermission, logAdminAction } from '../middleware';
import { runAi, type AiEnv } from './_aiText';
import { documentOutline } from '../../../../oracle-runner/src/discovery/structure.mjs';
import { chunkText, retrieve } from '../../../../oracle-runner/src/discovery/chunk.mjs';
import { cleanDoc, cleanOps, cleanLine, describeOp, digest, parseJsonLoose, readiness, type DResource, type Op } from './_discovery';

interface Env extends AiEnv { DB?: D1Database }

export const onRequestOptions: PagesFunction = async () => corsOptionsResponse();

const ID = /^[\w-]{1,80}$/;

const INTERVIEW = `You are a course discovery interviewer. A creator is planning a course and has written part of a plan. Your job is to ask the questions whose answers would most improve a lesson-by-lesson video course made from this plan.
Ask only about what is missing, vague or contradictory in the plan you are given. Never ask something the plan already answers. Cover, in this order of priority: who the learner is and what they already know; what a learner must be able to do afterwards; the real examples, cases or numbers the creator can vouch for; what must be covered or avoided; how the creator will know the learner got it; what source material exists.
Each question must be specific to THIS course (name the module, lesson or term it is about when it concerns one), short, and answerable in a few sentences.
Reply with ONLY JSON: {"questions":[{"q":"the question, ending with a question mark","why":"one short sentence on what it improves","area":"brief|requirements|outline|resources"}]} with 3 to 5 questions.`;

const OUTLINE = `You are a curriculum designer. From the creator's brief, requirements, notes and source material, propose the outline of a course: modules, each with lessons, in a sensible teaching order (nothing uses a term that a later lesson explains).
Use only what the plan and the source material support; do not invent facts, numbers or names. Every lesson needs a title and a summary of one or two plain sentences, and two to four learning objectives that start with a verb and describe something a learner can do. Add two to five key points when the material gives them. Respect the requested number of modules when one is given, and each module holds 2 to 5 lessons. Cover everything under "must cover". No exclamation marks, no marketing words.
Reply with ONLY JSON: {"modules":[{"title":"","description":"","objectives":["..."],"lessons":[{"title":"","summary":"","objectives":["..."],"keyPoints":["..."]}]}]}`;

const FILL = `You are reading a document a course creator wrote or collected, to fill in the planning form of a new video course. Take only what the document states or clearly implies. Never invent. Leave a field empty when the document does not give it.
Reply with ONLY JSON:
{"brief":{"topic":"the course subject in a few words","audience":"who it is for, if the document says","level":"Beginner|Intermediate|Advanced|Expert, if it can be told","goal":"what a learner can do afterwards, one sentence","duration":"if stated","tone":"if stated"},"requirements":{"must":["topics that must be covered"],"avoid":["things to avoid"],"examples":["real examples or scenarios the document gives"],"facts":["specific facts, rules, numbers the document states"]},"glossary":[{"term":"","definition":"as the document defines it"}],"notes":[{"title":"","text":"anything else the planner should know, such as constraints, open questions or the document's own structure"}]}
At most 12 must items, 8 avoid, 8 examples, 15 facts, 25 glossary terms and 5 notes. Plain sentences.`;

const FILL_LESSON = `You are completing the plan of ONE lesson of a video course. You are given the lesson as it stands, what the creator just answered, and the passages of their documents about it.
Use only the passages and the creator's answers. Never invent a fact, number, name or quotation. Give: summary (one or two sentences), objectives (2 to 4, each starting with a verb), keyPoints (3 to 5 concrete points), example (one situation from the material; if it gives none, a short everyday one starting with "Illustration:"), mistake (what learners get wrong; if the material names none, start with "Likely:"), include (what the video must show or leave out).
In "questions", ask at most 3 short questions whose answers only the creator has and that would most improve this lesson. Ask nothing the material already answers.
Reply with ONLY JSON: {"summary":"","objectives":[""],"keyPoints":[""],"example":"","mistake":"","include":"","questions":[""]}`;

const ALIGN = `You are a careful course editor. You are given a course discovery plan: a brief, requirements, modules and lessons (each with an id in square brackets), notes, a glossary and the creator's source material.
Check that the plan is aligned and complete enough for a team to make a short teaching video for every lesson from it. Look for: lessons without a clear summary, objective or key points; objectives that are not things a learner can do; modules or lessons in the wrong teaching order or overlapping; a term used before it is explained; a mismatch between the audience, the level and the content; requirements or source material that no lesson uses; a goal that no lesson serves; missing glossary terms.
Rules: never invent facts, numbers, names, laws or quotations. Only propose text you can build from the plan, the notes or the source material. When something is missing and you cannot fill it from them, report it as a finding with no fix, so the creator can answer it. Write plain sentences, no exclamation marks, no marketing words.
Reply with ONLY JSON:
{"summary":"two sentences on how aligned the plan is","findings":[{"severity":"gap|conflict|order|tip","text":"what is wrong or missing, naming the lesson","lessonId":"an id from the plan or empty","fix":null or one operation}]}
An operation is one of:
{"op":"set_lesson","lessonId":"id","field":"summary|objectives|keyPoints|mistake|example|include","value":"text, or an array of strings for objectives and keyPoints"}
{"op":"set_module","moduleId":"id","field":"description|objectives","value":"text or array"}
{"op":"add_lesson","moduleId":"id","title":"","summary":"","afterLessonId":"optional id"}
{"op":"rename","kind":"module|lesson","id":"id","title":""}
{"op":"move_lesson","lessonId":"id","toModuleId":"id","index":0}
{"op":"add_requirement","list":"must|avoid|examples|facts","text":""}
{"op":"add_glossary","term":"","definition":""}
Give at most 12 findings, the most useful first. Use the ids exactly as given.`;

// POST /discovery-agent { id, action: 'interview' | 'align' | 'outline' }
//   outline   -> { modules: [...] }  a proposed outline from the brief, notes and resources (nothing is saved)
//   interview -> { questions: [{ q, why, area }] }
//   align     -> { summary, findings: [{ id, severity, text, lessonId?, op?, label? }], readiness }
export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  const auth = await verifyAdminRequest(request, env);
  if ('error' in auth) return auth.error;
  const { admin, db } = auth.context;
  if (!hasPermission(admin, 'academy')) return errorResponse('Forbidden', 403);
  let body: any; try { body = await request.json(); } catch { return errorResponse('Invalid JSON body', 400); }
  const id = typeof body?.id === 'string' && ID.test(body.id) ? body.id : '';
  const action = body?.action;
  if (!id || !['interview', 'align', 'outline', 'fill-brief', 'fill-lesson'].includes(action)) return errorResponse('Send { id, action: "interview" | "align" | "outline" | "fill-brief" }', 400);
  const row = await db.prepare('SELECT doc FROM academy_discovery WHERE id = ?').bind(id).first() as any;
  if (!row) return errorResponse('Discovery not found', 404);
  let doc; try { doc = cleanDoc(JSON.parse(row.doc)).doc; } catch { return errorResponse('The discovery is damaged', 500); }
  const { results } = await db.prepare('SELECT id, kind, name, url, mime, size, text, note FROM academy_discovery_resources WHERE discovery_id = ? ORDER BY created_at').bind(id).all();
  const resources = ((results || []) as any[]).map(r => ({ ...r, url: r.url || '', mime: r.mime || '', text: r.text || '', note: r.note || '' })) as DResource[];

  const empty = action !== 'fill-brief' && !doc.brief.topic && !doc.brief.audience && !doc.brief.goal && !doc.modules.length && !resources.length && !doc.notes.length;
  if (empty) return errorResponse('Write at least a topic, or add a note or a resource, so there is something to work from.', 409);
  const plan = digest(doc, resources);

  if (action === 'fill-lesson') {
    const lesson = cleanDoc({ modules: [{ title: 'm', lessons: [body?.lesson] }] }).doc.modules[0].lessons[0];
    const answers = (Array.isArray(body?.answers) ? body.answers : []).slice(0, 12).map((x: any) => `Q: ${cleanLine(x?.q, 400)}\nA: ${cleanLine(x?.a, 1500)}`).join('\n');
    // the lesson's own section when the document has one, else the passages that best match its title
    const own = (documentOutline(resources) as any)?.modules.flatMap((m: any) => m.items || []).find((i: any) => i.title.toLowerCase() === lesson.title.toLowerCase())?.source;
    const passages = own || retrieve(resources.filter(r => r.text.trim()).map(r => ({ id: r.id, name: r.name, chunks: chunkText(r.text, 4000) })), `${lesson.title} ${lesson.summary}`, { k: 4, maxChars: 12_000 }).text;
    const parse = (raw: string) => {
      const j = parseJsonLoose(raw);
      if (!j || typeof j !== 'object') return null;
      const f = cleanDoc({ modules: [{ title: 'm', lessons: [{ ...j, title: lesson.title }] }] }).doc.modules[0].lessons[0];
      const questions = (Array.isArray(j.questions) ? j.questions : []).map((q: unknown) => cleanLine(q, 300)).filter(Boolean).slice(0, 3);
      return f.summary || f.keyPoints.length || questions.length ? { fields: { summary: f.summary, objectives: f.objectives, keyPoints: f.keyPoints, example: f.example, mistake: f.mistake, include: f.include }, questions } : null;
    };
    const b = doc.brief;
    const out = await runAi(env, db, [{ role: 'system', content: FILL_LESSON }, { role: 'user', content: `COURSE: ${b.topic}\nAUDIENCE: ${b.audience}\n\nTHE LESSON SO FAR:\n${JSON.stringify({ title: lesson.title, summary: lesson.summary, objectives: lesson.objectives, keyPoints: lesson.keyPoints, example: lesson.example, mistake: lesson.mistake })}\n\nTHE CREATOR'S ANSWERS:\n${answers || '(none yet)'}\n\nPASSAGES:\n${String(passages || '(no document)').slice(0, 14_000)}` }], parse, { kind: 'discovery', workersDailyCap: 200, json: true });
    if ('unavailable' in out) return errorResponse(out.unavailable, 503);
    await logAdminAction(db, admin.email, 'academy.discovery.fill_lesson', 'discovery', id, { lesson: lesson.title, model: out.model }, request);
    return corsResponse({ ...out.result, model: out.model });
  }

  if (action === 'fill-brief') {
    const rid = typeof body?.resourceId === 'string' && ID.test(body.resourceId) ? body.resourceId : '';
    const r = resources.find(x => x.id === rid);
    if (!r || !r.text.trim()) return errorResponse('That document has no readable text to fill the form from.', 409);
    const parse = (raw: string) => {
      const j = parseJsonLoose(raw);
      if (!j || typeof j !== 'object') return null;
      const c = cleanDoc({ brief: j.brief, requirements: j.requirements, glossary: j.glossary, notes: (Array.isArray(j.notes) ? j.notes : []).map((n: any) => ({ title: n?.title, text: n?.text })) });
      return c.doc;
    };
    // the start of the document usually says what it is; a long one is sampled from its start, middle and end
    const t = r.text.length > 26_000 ? `${r.text.slice(0, 16_000)}

[...]

${r.text.slice(Math.floor(r.text.length / 2) - 3000, Math.floor(r.text.length / 2) + 3000)}

[...]

${r.text.slice(-4000)}` : r.text;
    const out = await runAi(env, db, [{ role: 'system', content: FILL }, { role: 'user', content: `DOCUMENT "${r.name}":
${t}` }], parse, { kind: 'discovery', workersDailyCap: 200, json: true });
    if ('unavailable' in out) return errorResponse(out.unavailable, 503);
    const d = out.result;
    await logAdminAction(db, admin.email, 'academy.discovery.fill_brief', 'discovery', id, { resource: r.name, model: out.model }, request);
    return corsResponse({ brief: d.brief, requirements: d.requirements, glossary: d.glossary, notes: d.notes, model: out.model, sampled: r.text.length > 26_000 });
  }


  if (action === 'interview') {
    const parse = (raw: string) => {
      const j = parseJsonLoose(raw);
      const seen = new Set<string>(), out: { q: string; why: string; area: string }[] = [];
      for (const x of Array.isArray(j?.questions) ? j.questions : []) {
        const q = cleanLine(typeof x === 'string' ? x : x?.q, 400);
        const k = q.toLowerCase().replace(/\W+/g, ' ');
        if (q.length < 12 || !/\?$/.test(q) || seen.has(k)) continue;
        seen.add(k);
        out.push({ q, why: cleanLine(x?.why, 200), area: ['brief', 'requirements', 'outline', 'resources'].includes(x?.area) ? x.area : 'brief' });
        if (out.length === 5) break;
      }
      return out.length ? out : null;
    };
    const out = await runAi(env, db, [{ role: 'system', content: INTERVIEW }, { role: 'user', content: `THE PLAN SO FAR:\n${plan}` }], parse, { kind: 'discovery', workersDailyCap: 200, json: true });
    if ('unavailable' in out) return errorResponse(out.unavailable, 503);
    await logAdminAction(db, admin.email, 'academy.discovery.interview', 'discovery', id, { questions: out.result.length, model: out.model }, request);
    return corsResponse({ questions: out.result, model: out.model });
  }

  if (action === 'outline') {
    const wanted = Number.isInteger(body?.modules) ? Math.min(Math.max(body.modules, 2), 10) : 0;
    const parseOutline = (raw: string) => {
      const j = parseJsonLoose(raw);
      const { doc: d } = cleanDoc({ modules: Array.isArray(j?.modules) ? j.modules : [] });
      return d.modules.length && d.modules.every(m => m.lessons.length) ? d.modules : null;
    };
    const ask = `${wanted ? `Propose exactly ${wanted} modules.
` : ''}${doc.modules.length ? `The plan already has modules; propose only NEW modules that are missing, not repeats of these: ${doc.modules.map(m => m.title).join('; ')}.
` : ''}THE PLAN SO FAR:
${plan}`;
    const out = await runAi(env, db, [{ role: 'system', content: OUTLINE }, { role: 'user', content: ask }], parseOutline, { kind: 'discovery', workersDailyCap: 200, json: true });
    if ('unavailable' in out) return errorResponse(out.unavailable, 503);
    await logAdminAction(db, admin.email, 'academy.discovery.outline', 'discovery', id, { modules: out.result.length, model: out.model }, request);
    return corsResponse({ modules: out.result, model: out.model });
  }

  const parse = (raw: string) => {
    const j = parseJsonLoose(raw);
    if (!j || !Array.isArray(j.findings)) return null;
    const findings = j.findings.slice(0, 12).map((f: any, i: number) => {
      const ops = cleanOps(f?.fix ? [f.fix] : [], doc);
      const op: Op | undefined = ops[0];
      const text = cleanLine(f?.text, 500);
      if (text.length < 8) return null;
      return {
        id: `f${i + 1}`, severity: ['gap', 'conflict', 'order', 'tip'].includes(f?.severity) ? f.severity : 'tip', text,
        ...(typeof f?.lessonId === 'string' && ID.test(f.lessonId) ? { lessonId: f.lessonId } : {}),
        ...(op ? { op, label: describeOp(op, doc) } : {}),
      };
    }).filter(Boolean);
    return findings.length || cleanLine(j.summary, 600) ? { summary: cleanLine(j.summary, 600), findings } : null;
  };
  const out = await runAi(env, db, [{ role: 'system', content: ALIGN }, { role: 'user', content: `THE PLAN:\n${plan}` }], parse, { kind: 'discovery', workersDailyCap: 200, json: true });
  if ('unavailable' in out) return errorResponse(out.unavailable, 503);
  await logAdminAction(db, admin.email, 'academy.discovery.align', 'discovery', id, { findings: out.result.findings.length, model: out.model }, request);
  return corsResponse({ ...out.result, model: out.model, readiness: readiness(doc) });
};
