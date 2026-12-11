// One review, one combined fix, one re-check, then stop.
//
// The old loop scored each scene on its own, rewrote the low ones without seeing the scenes around them, and only afterwards asked the whole-lesson
// questions (repeats, order, coverage), which were reported but never acted on. A rewrite that fixed one scene broke a neighbour, and every round found
// something new. This module changes the shape of the work:
//   1. COLLECT   every problem in the whole script from ONE look at one version of it (scene scores + whole-lesson review + exact plan checks)
//   2. PLAN      one combined set of changes: reorder first, then drop scenes that add nothing, then rewrite what is left, each scene with ALL of its issues
//   3. APPLY     the changes together; the result must pass the same structural checks as any script
//   4. RE-CHECK  once. If it is not better, the old version is kept. Either way it stops, and whatever is still wrong is listed as OPEN for a person.
// The functions here are pure or take their model calls as arguments, so they are tested with mock replies (no model is needed).

export const TEACHING = ['define', 'steps', 'anatomy', 'timeline', 'story'];
export const MAX_MOVES = 2, MAX_DROPS = 2, MAX_REWRITES = 6, MIN_SCENES = 8;
export const ISSUE_TYPES = ['order', 'repeat', 'empty', 'ahead', 'coverage', 'weak'];

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The lesson-level issues in a reviewer reply, as { type, scenes: [n], action, after, note }. Anything unusable is dropped. n is a scene number from 1. */
export function parseIssues(list, count) {
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    const type = String(r?.type || '').toLowerCase();
    const scenes = [...new Set((Array.isArray(r?.scenes) ? r.scenes : [r?.scene]).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= count))];
    if (!ISSUE_TYPES.includes(type) || !scenes.length || !clip(r?.note, 5)) continue;
    const action = ['move', 'drop', 'rewrite'].includes(r?.action) ? r.action : 'rewrite';
    const after = Number(r?.after);
    out.push({ type, scenes, action, ...(action === 'move' && Number.isInteger(after) && after >= 1 && after <= count ? { after } : {}), note: clip(r.note, 300) });
  }
  return out;
}

/** The same issues from the older free-text lists ("scene 5 repeats scene 2: ..."), for a reviewer that did not give the structured list. */
export function issuesFromText({ repeats = [], order = [] }, count) {
  const first = (t) => { const m = /scene\s+#?(\d{1,2})/i.exec(t); const n = m ? Number(m[1]) : 0; return n >= 1 && n <= count ? n : 0; };
  const out = [];
  for (const t of repeats) { const n = first(String(t)); if (n) out.push({ type: 'repeat', scenes: [n], action: 'rewrite', note: clip(t, 300) }); }
  for (const t of order) { const n = first(String(t)); if (n) out.push({ type: 'order', scenes: [n], action: 'rewrite', note: clip(t, 300) }); }
  return out;
}

/** Coverage gaps from the reviewer's per-objective list, pointed at the scenes of the plan that claim the objective. */
export function coverageIssues(coverage, plan) {
  const out = [];
  for (const c of coverage || []) {
    if (!c || (c.taught !== false && c.checked !== false)) continue;
    const k = Number(c.objective);
    if (!Number.isInteger(k)) continue;
    const claims = plan.scenes.map((s, i) => (s.objectives || []).includes(k) ? { s, i } : null).filter(Boolean);
    const target = c.taught === false ? claims.filter(x => TEACHING.includes(x.s.kind)) : claims.filter(x => ['quiz', 'recap'].includes(x.s.kind));
    const what = c.taught === false ? 'is named but not actually taught' : 'is taught but never checked';
    for (const x of target.slice(0, 1)) out.push({ type: 'coverage', scenes: [x.i + 1], action: 'rewrite', note: `objective ${k} (${clip(plan.objectives?.[k - 1], 80)}) ${what}${c.note ? `: ${clip(c.note, 160)}` : ''}` });
    if (!target.length) out.push({ type: 'coverage', scenes: [], action: 'rewrite', note: `objective ${k} (${clip(plan.objectives?.[k - 1], 80)}) ${what} and no scene of the plan claims it` });
  }
  return out;
}

/** Exact check, no model: a quiz asks about an objective that no teaching scene before it has taught. */
export function assessedBeforeTaught(plan) {
  const out = [];
  plan.scenes.forEach((s, i) => {
    if (s.kind !== 'quiz') return;
    for (const k of s.objectives || []) {
      const at = plan.scenes.findIndex(x => TEACHING.includes(x.kind) && (x.objectives || []).includes(k));
      if (at === -1 || at < i) continue;
      out.push({ type: 'ahead', scenes: [i + 1], action: 'move', after: at + 1, note: `the quiz in scene ${i + 1} checks objective ${k} (${clip(plan.objectives?.[k - 1], 80)}) before scene ${at + 1} has taught it` });
    }
  });
  return out;
}

/**
 * Everything wrong with one version of the script, from one look: the scene scores, the whole-lesson review and the exact plan check, as ONE list.
 * `rows` are the scene scores (review.mjs), `lesson` the whole-lesson review (or null when it could not be read).
 * A scene's low scores become one "weak" issue, so the scene is later rewritten ONCE with everything that is wrong with it.
 */
export function mergeIssues({ rows = [], lesson = null, plan, needsRewrite }) {
  const count = plan.scenes.length, out = [];
  for (const r of rows) if (needsRewrite(r)) out.push({ type: 'weak', scenes: [r.n], action: 'rewrite', note: clip([r.fix, ...(r.issues || [])].filter(Boolean).join(' '), 400), scores: r.scores });
  if (lesson) {
    const structured = lesson.issues || [];
    out.push(...structured, ...(structured.length ? [] : issuesFromText(lesson, count)), ...coverageIssues(lesson.coverage, plan));
  }
  out.push(...assessedBeforeTaught(plan));
  // the same finding from two sources (the reviewer and the exact check) is listed once
  const seen = new Set();
  return out.filter(x => { const key = `${x.type}|${x.scenes.join(',')}|${x.after || ''}`; if (seen.has(key)) return false; seen.add(key); return true; });
}

const problemsOf = (planOk, plan) => new Set(planOk(plan));
const permute = (plan, order) => ({ ...plan, scenes: order.map(i => plan.scenes[i]) });

/**
 * The combined set of changes for a list of issues. Pure. `plan.scenes[i]` describes scene i (0-based); issue numbers are 1-based.
 * Order of work: moves first, then drops, then rewrites. A change that would make the plan worse (a new plan problem, a quiz before its teaching,
 * an objective no longer taught) is not made; the issue is rewritten instead if that can help, or listed as open.
 *   frozen: Set of 0-based scenes that must not change (a revision may only touch the scenes the creator commented on)
 *   planOk: (plan) => [problems], the plan rules (planProblems)
 * Returns { order, dropped, moved, rewrites: Map(newIndex -> [notes]), open: [{...issue, reason}], notes }, where `order[newIndex] = oldIndex`.
 */
export function planFixes({ issues, plan, frozen = new Set(), planOk = () => [] }) {
  const N = plan.scenes.length, last = N - 1;
  let order = [...Array(N).keys()];
  const open = [], notes = [], moved = [], dropped = [];
  const rewriteOld = new Map();          // old index -> notes
  const addRewrite = (i, note) => { if (!rewriteOld.has(i)) rewriteOld.set(i, []); if (!rewriteOld.get(i).includes(note)) rewriteOld.get(i).push(note); };
  const planOf = (ord) => permute(plan, ord);
  const quality = (ord) => problemsOf(planOk, planOf(ord)).size + assessedBeforeTaught(planOf(ord)).length;
  const toRewrite = [];                  // issues that fall back to a rewrite of their scenes

  // 1. MOVES
  for (const is of issues.filter(x => x.action === 'move')) {
    const from = is.scenes[0] - 1;
    const fail = (why) => { toRewrite.push({ ...is, action: 'rewrite', note: `${is.note} (${why})` }); };
    if (moved.length >= MAX_MOVES) { fail('too many moves already'); continue; }
    if (!is.after) { fail('no place given to move it to'); continue; }
    if (frozen.has(from)) { open.push({ ...is, reason: 'this scene was not commented on in this revision' }); continue; }
    if (from === 0 || from === last || is.after - 1 === from) { fail('this scene cannot be moved'); continue; }
    const without = order.filter(i => i !== from), at = without.indexOf(is.after - 1);
    if (at === -1) { fail('the scene to follow was dropped or moved'); continue; }
    const cand = [...without.slice(0, at + 1), from, ...without.slice(at + 1)];
    if (cand[0] !== 0 || cand[cand.length - 1] !== last || quality(cand) > quality(order)) { fail('moving it would break the plan'); continue; }
    order = cand; moved.push({ from, after: is.after - 1 });
    notes.push(`scene ${is.scenes[0]} was moved to follow scene ${is.after}`);
    addRewrite(from, `this scene was moved to a new place in the video (see the scenes now before and after it): link to the scene before it in one short phrase, and use no term that is only explained later`);
  }

  // 2. DROPS: scenes that add nothing, only when everything they teach is still taught elsewhere
  for (const is of issues.filter(x => x.action === 'drop')) {
    const i = is.scenes[0] - 1, s = plan.scenes[i];
    const fail = (why) => { toRewrite.push({ ...is, action: 'rewrite', note: `${is.note} (${why})` }); };
    if (dropped.length >= MAX_DROPS) { fail('too many drops already'); continue; }
    if (frozen.has(i)) { open.push({ ...is, reason: 'this scene was not commented on in this revision' }); continue; }
    if (!order.includes(i)) { continue; }                 // already gone
    if (i === 0 || i === last || s.kind === 'quiz' || s.kind === 'hook' || s.kind === 'recap') { fail('this scene cannot be taken out'); continue; }
    if (order.length - 1 < MIN_SCENES) { fail('the video would be too short'); continue; }
    const cand = order.filter(x => x !== i);
    const stillTaught = (s.objectives || []).every(k => cand.some(x => TEACHING.includes(plan.scenes[x].kind) && (plan.scenes[x].objectives || []).includes(k)));
    if (TEACHING.includes(s.kind) && !stillTaught) { fail('it is the only scene that teaches one of the objectives'); continue; }
    if (quality(cand) > quality(order)) { fail('taking it out would break the plan'); continue; }
    order = cand; dropped.push(i);
    notes.push(`scene ${is.scenes[0]} was taken out (${clip(is.note, 120)})`);
  }

  // 3. REWRITES: every scene named by any issue, with ALL its issues together
  for (const is of [...issues.filter(x => x.action === 'rewrite'), ...toRewrite]) {
    if (!is.scenes.length) { open.push({ ...is, reason: 'no single scene to change' }); continue; }
    for (const n of is.scenes) {
      const i = n - 1;
      if (!order.includes(i)) continue;                   // dropped: the issue is solved
      if (frozen.has(i)) { open.push({ ...is, reason: 'this scene was not commented on in this revision' }); continue; }
      addRewrite(i, `[${is.type}] ${is.note}`);
    }
  }
  // moves/drops that were refused and could not be rewritten keep their notes; capped rewrites go to open
  const ranked = [...rewriteOld.entries()].sort((a, b) => b[1].length - a[1].length || a[0] - b[0]);
  const keep = new Set(ranked.slice(0, MAX_REWRITES).map(([i]) => i));
  for (const [i, ns] of ranked) if (!keep.has(i)) open.push({ type: 'weak', scenes: [order.indexOf(i) + 1], action: 'rewrite', note: ns.join(' '), reason: 'more scenes than one pass changes' });
  const rewrites = new Map();
  for (const i of keep) if (order.includes(i)) rewrites.set(order.indexOf(i), rewriteOld.get(i));
  return { order, dropped, moved, rewrites, open, notes, changed: moved.length > 0 || dropped.length > 0 || rewrites.size > 0 };
}

/** The scenes around scene i (0-based), as the rewrite needs them: what is already taught, what comes next, and how the neighbours start and end. */
export function neighbourContext(plan, scenes, i) {
  const say = (sc) => sc ? (sc.quiz ? `(a quiz question: ${clip(sc.quiz.question, 120)})` : clip(sc.narration, 400)) : '';
  const sents = (t) => String(t).split(/(?<=[.!?])\s+/).filter(Boolean);
  const before = scenes[i - 1], after = scenes[i + 1];
  const taught = plan.scenes.slice(0, i).map((s, k) => ({ s, k })).filter(x => x.s.kind !== 'quiz' && x.s.kind !== 'bridge').map(x => `${x.k + 1}. ${clip(x.s.topic, 90)}`);
  const later = plan.scenes.slice(i + 1).map((s, k) => `${i + k + 2}. [${s.kind}] ${clip(s.topic, 90)}`);
  return [
    `THE SCENES AROUND THIS ONE (so your rewrite fits with them and creates no new problem):`,
    before ? `- the scene before ends with: "${clip(sents(say(before)).slice(-1)[0], 200)}"` : '- this is the first scene',
    after ? `- the scene after starts with: "${clip(sents(say(after))[0], 200)}"` : '- this is the last scene',
    `- ALREADY TAUGHT before this scene (use these freely, never teach them again): ${taught.join(' ') || 'nothing yet'}`,
    `- TAUGHT LATER (do not use a term, step or fact that only these scenes explain): ${later.join(' ') || 'nothing'}`,
  ].join('\n');
}

/** What a rewritten scene is told: every issue of the scene at once, and its neighbours. */
export function rewriteInstruction(notes, plan, scenes, i) {
  return `- The reviewer read the WHOLE script and found ALL of these problems with this scene. Fix every one of them together in this one rewrite, and keep what is already good:\n${notes.map(n => `  * ${n}`).join('\n')}\n${neighbourContext(plan, scenes, i)}`;
}

/**
 * The whole procedure. Model calls are passed in, so a test can use mock replies:
 *   collect(plan, scenes) -> { rows, lesson, issues, by }       one look at one version
 *   rewrite(i, instruction, plan, scenes) -> scene | null        one rewritten scene (already checked on its own)
 *   rebuild(plan, scenes) -> { problems: [] }                    the whole-script checks
 * Returns { plan, scenes, first, final, open, changes, kept, rounds }: `final` is the collected review of the version that is returned.
 */
export async function reviewAndFix({ plan, scenes, frozen = new Set(), collect, rewrite, rebuild, planOk = () => [], onProgress }) {
  const first = await collect(plan, scenes);
  const fix = planFixes({ issues: first.issues, plan, frozen, planOk });
  const base = { plan, scenes, first, changes: { moved: [], dropped: [], rewritten: [] }, kept: true };
  if (!fix.changed) return { ...base, final: first, open: first.issues.map(x => ({ ...x, reason: fix.open.find(o => o.note === x.note)?.reason || 'nothing in the plan could change it' })), rounds: 1 };

  // apply: the order first, then the rewrites, all at once
  const plan2 = permute(plan, fix.order), scenes2 = fix.order.map(i => scenes[i]);
  onProgress?.(`Fixing ${fix.rewrites.size} scene${fix.rewrites.size === 1 ? '' : 's'} together${fix.moved.length ? `, moving ${fix.moved.length}` : ''}${fix.dropped.length ? `, removing ${fix.dropped.length}` : ''}`);
  const jobs = [...fix.rewrites.entries()];
  let next = 0, failed = 0;
  await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, async () => {
    for (;;) {
      const k = next++; if (k >= jobs.length) return;
      const [i, ns] = jobs[k];
      const fresh = await rewrite(i, rewriteInstruction(ns, plan2, scenes2, i), plan2, scenes2);
      if (fresh && !fresh._unresolved) scenes2[i] = fresh; else failed++;
    }
  }));
  const keepOld = (why, collected) => ({ ...base, final: collected || first, open: (collected || first).issues.map(x => ({ ...x, reason: why })), rounds: 1, kept: false, note: why });
  const built = rebuild(plan2, scenes2);
  if (built.problems.length) return { ...keepOld('the combined fix broke a structural check, so the earlier version was kept'), built: null };

  // the one re-check
  onProgress?.('Checking the fixed script once');
  const second = await collect(plan2, scenes2);
  if (second.issues.length > first.issues.length) return keepOld(`the fixed version had more problems (${second.issues.length}) than before (${first.issues.length}), so the earlier version was kept`);
  const rewritten = [...fix.rewrites.keys()].map(i => i + 1);
  return {
    plan: plan2, scenes: scenes2, first, final: second, built,
    open: second.issues.map(x => ({ ...x, reason: 'still found after the one combined fix' })).concat(fix.open.filter(o => !second.issues.some(x => x.note === o.note)).map(x => ({ ...x, reason: x.reason }))),
    changes: { moved: fix.moved, dropped: fix.dropped.map(i => i + 1), rewritten, failed, notes: fix.notes }, kept: true, rounds: 2,
  };
}
