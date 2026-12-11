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
    const action = type === 'empty' ? 'drop' : ['move', 'drop', 'rewrite'].includes(r?.action) ? r.action : 'rewrite';       // a scene that adds nothing is removed, whatever the reviewer wrote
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
export const MAX_ROUNDS = 2;
/** The problems a finished script has that are real (an audit finding the final checks already put right by themselves does not count). */
export const countOf = (issues) => issues.filter(x => !x.autoFixed).length;

/**
 * The combined set of changes for a list of issues. Pure. `plan.scenes[i]` describes scene i (0-based); issue numbers are 1-based.
 * Order of work: moves first, then drops, then rewrites. A change that would make the plan worse (a new plan problem, a quiz before its teaching) is not
 * made, and the REASON is kept: the issue is rewritten instead if that can help, and the refusal is listed.
 * A scene that adds nothing IS removed, and if it was the only scene teaching an objective, that objective goes to the scene before it, which is rewritten
 * to teach it (a merge), unless that would break a plan rule.
 *   frozen: Set of 0-based scenes that must not change (a revision may only touch the scenes the creator commented on)
 *   planOk: (plan) => [problems], the plan rules (planProblems)
 * Returns { plan, order, dropped, moved, rewrites: Map(newIndex -> [notes]), open: [{...issue, reason}], refused: [{type, scenes, why}], notes },
 * where `order[newIndex] = oldIndex` and `plan` is the plan in the new order.
 */
export function planFixes({ issues: all, plan, frozen = new Set(), planOk = () => [] }) {
  // a finding the final checks already put right by themselves never causes a change on its own; it is only added to a rewrite that happens anyway
  const issues = all.filter(x => !x.autoFixed), soft = all.filter(x => x.autoFixed);
  const N = plan.scenes.length, last = N - 1;
  let order = [...Array(N).keys()], objAdd = new Map();
  const open = [], notes = [], moved = [], dropped = [], refused = [];
  const rewriteOld = new Map();          // old index -> notes
  const addRewrite = (i, note) => { if (!rewriteOld.has(i)) rewriteOld.set(i, []); if (!rewriteOld.get(i).includes(note)) rewriteOld.get(i).push(note); };
  const planOf = (ord, add = objAdd) => ({ ...plan, scenes: ord.map(i => add.has(i) ? { ...plan.scenes[i], objectives: [...new Set([...(plan.scenes[i].objectives || []), ...add.get(i)])] } : plan.scenes[i]) });
  const planSet = (ord, add) => problemsOf(planOk, planOf(ord, add));
  const asSet = (ord, add) => new Set([...planSet(ord, add), ...assessedBeforeTaught(planOf(ord, add)).map(x => x.note)]);
  const worse = (cand, add) => { const now = asSet(order, objAdd); return [...asSet(cand, add)].filter(x => !now.has(x)); };   // the problems a change would ADD
  const toRewrite = [];                  // issues that fall back to a rewrite of their scenes
  const frozenWhy = 'this scene was not commented on in this revision';

  // 1. MOVES
  for (const is of issues.filter(x => x.action === 'move')) {
    const from = is.scenes[0] - 1;
    const fail = (why) => { refused.push({ type: is.type, scenes: is.scenes, why }); toRewrite.push({ ...is, action: 'rewrite', note: `${is.note} (${why})` }); };
    if (moved.length >= MAX_MOVES) { fail('rule: at most 2 scenes are moved in one pass'); continue; }
    if (!is.after) { fail('no place was given to move it to'); continue; }
    if (frozen.has(from)) { open.push({ ...is, reason: frozenWhy }); continue; }
    if (from === 0 || from === last || is.after - 1 === from) { fail('rule: the opening and the closing scene stay where they are'); continue; }
    const without = order.filter(i => i !== from), at = without.indexOf(is.after - 1);
    if (at === -1) { fail('the scene it should follow was removed or moved'); continue; }
    const cand = [...without.slice(0, at + 1), from, ...without.slice(at + 1)];
    const bad = worse(cand, objAdd);
    if (cand[0] !== 0 || cand[cand.length - 1] !== last || bad.length) { fail(`moving it would break a plan rule: ${bad[0] || 'the opening or closing scene would change'}`); continue; }
    order = cand; moved.push({ from, after: is.after - 1 });
    notes.push(`scene ${is.scenes[0]} was moved to follow scene ${is.after}`);
    addRewrite(from, 'this scene was moved to a new place in the video (see the scenes now before and after it): link to the scene before it in one short phrase, and use no term that is only explained later');
  }

  // 2. DROPS (and merges): a scene that adds nothing is removed unless that breaks a plan rule
  for (const is of issues.filter(x => x.action === 'drop')) {
    const i = is.scenes[0] - 1, s = plan.scenes[i];
    const fail = (why) => { refused.push({ type: is.type, scenes: is.scenes, why }); toRewrite.push({ ...is, action: 'rewrite', note: `${is.note} (${why})` }); };
    if (dropped.length >= MAX_DROPS) { fail('rule: at most 2 scenes are removed in one pass'); continue; }
    if (frozen.has(i)) { open.push({ ...is, reason: frozenWhy }); continue; }
    if (!order.includes(i)) continue;                      // already gone
    if (i === 0 || i === last || ['quiz', 'hook', 'recap'].includes(s.kind)) { fail(`rule: a ${s.kind} scene (the opening, a quiz or the recap) is never removed`); continue; }
    if (order.length - 1 < MIN_SCENES) { fail(`rule: a plan has at least ${MIN_SCENES} scenes`); continue; }
    const cand = order.filter(x => x !== i), pos = order.indexOf(i);
    // what only this scene taught goes to the scene before it (a merge), and that scene is rewritten to teach it
    const taughtElsewhere = (k) => cand.some(x => TEACHING.includes(plan.scenes[x].kind) && ((plan.scenes[x].objectives || []).includes(k) || (objAdd.get(x) || []).includes(k)));
    const orphans = TEACHING.includes(s.kind) ? (s.objectives || []).filter(k => !taughtElsewhere(k)) : [];
    const add = new Map(objAdd);
    let heir = -1;
    if (orphans.length) {
      for (let p = pos - 1; p >= 0; p--) if (!['quiz', 'bridge', 'recap'].includes(plan.scenes[order[p]].kind)) { heir = order[p]; break; }
      if (heir === -1) { fail('it is the only scene that teaches an objective and no earlier scene can take it over'); continue; }
      if (frozen.has(heir)) { fail('the scene before it would have to take over its teaching, and it may not change in this revision'); continue; }
      add.set(heir, [...(add.get(heir) || []), ...orphans]);
    }
    const bad = worse(cand, add);
    if (bad.length) { fail(`removing it would break a plan rule: ${bad[0]}`); continue; }
    order = cand; objAdd = add; dropped.push(i);
    notes.push(`scene ${is.scenes[0]} was taken out (${clip(is.note, 120)})`);
    if (heir !== -1) addRewrite(heir, `the scene after this one was removed because it repeated this one or added nothing; this scene now also has to teach, in its own words and without repeating itself: ${orphans.map(k => clip(plan.objectives?.[k - 1], 100)).join(' / ')}`);
  }

  // 3. REWRITES: every scene named by any issue, with ALL its issues together
  for (const is of [...issues.filter(x => x.action === 'rewrite'), ...toRewrite]) {
    if (!is.scenes.length) { open.push({ ...is, reason: 'no single scene to change' }); continue; }
    for (const n of is.scenes) {
      const i = n - 1;
      if (!order.includes(i)) continue;                   // removed: the issue is solved
      if (frozen.has(i)) { open.push({ ...is, reason: frozenWhy }); continue; }
      addRewrite(i, `[${is.type}] ${is.note}`);
    }
  }
  for (const is of soft) for (const n of is.scenes) if (rewriteOld.has(n - 1) && order.includes(n - 1)) addRewrite(n - 1, `[${is.type}] ${is.note}`);
  const ranked = [...rewriteOld.entries()].filter(([i]) => order.includes(i)).sort((a, b) => b[1].length - a[1].length || a[0] - b[0]);
  const keep = new Set(ranked.slice(0, MAX_REWRITES).map(([i]) => i));
  for (const [i, ns] of ranked) if (!keep.has(i)) open.push({ type: 'weak', scenes: [order.indexOf(i) + 1], action: 'rewrite', note: ns.join(' '), reason: `rule: at most ${MAX_REWRITES} scenes are rewritten in one pass` });
  const rewrites = new Map();
  for (const i of keep) rewrites.set(order.indexOf(i), rewriteOld.get(i));
  return { plan: planOf(order), order, dropped, moved, rewrites, open, refused, notes, changed: moved.length > 0 || dropped.length > 0 || rewrites.size > 0 };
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
 * The whole procedure, at most MAX_ROUNDS rounds of "change everything together, then look again". A round is kept when the new version has no more
 * problems than before, and a further round is made only while the number of problems strictly falls. Model calls are passed in (tests use mock replies):
 *   collect(plan, scenes) -> { rows, lesson, issues, by }       one look at one version (issues may carry autoFixed: true)
 *   rewrite(i, instruction, plan, scenes) -> scene | null        one rewritten scene (already checked on its own)
 *   rebuild(plan, scenes) -> { problems: [] }                    the whole-script checks
 * Returns { plan, scenes, first, final, open, changes, kept, rounds, built }: `final` is the review of the version that is returned.
 */
export async function reviewAndFix({ plan, scenes, frozen = new Set(), collect, rewrite, rebuild, planOk = () => [], onProgress }) {
  const first = await collect(plan, scenes);
  let cur = { plan, scenes, frozen, review: first, built: null };
  const changes = { moved: [], dropped: [], rewritten: [], refused: [], notes: [], failed: 0 };
  let rounds = 1, note = '', refusedAll = [];
  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const fix = planFixes({ issues: cur.review.issues, plan: cur.plan, frozen: cur.frozen, planOk });
    refusedAll = fix.refused;
    if (!fix.changed) { cur.openExtra = fix.open; break; }
    const plan2 = fix.plan, scenes2 = fix.order.map(i => cur.scenes[i]);
    onProgress?.(`Fixing ${fix.rewrites.size} scene${fix.rewrites.size === 1 ? '' : 's'} together${fix.moved.length ? `, moving ${fix.moved.length}` : ''}${fix.dropped.length ? `, removing ${fix.dropped.length}` : ''}${round > 1 ? ` (round ${round})` : ''}`);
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
    const built = rebuild(plan2, scenes2);
    if (built.problems.length) { note = 'the combined fix broke a structural check, so the earlier version was kept'; break; }
    onProgress?.('Checking the fixed script');
    const review = await collect(plan2, scenes2);
    const before = countOf(cur.review.issues), after = countOf(review.issues);
    if (after > before) { note = `the fixed version had more problems (${after}) than before (${before}), so the earlier version was kept`; break; }
    // kept: the order of the frozen scenes follows the scenes
    const frozen2 = new Set(); fix.order.forEach((old, k) => { if (cur.frozen.has(old)) frozen2.add(k); });
    changes.moved.push(...fix.moved); changes.dropped.push(...fix.dropped.map(i => i + 1)); changes.rewritten.push(...[...fix.rewrites.keys()].map(i => i + 1)); changes.notes.push(...fix.notes); changes.failed += failed;
    cur = { plan: plan2, scenes: scenes2, frozen: frozen2, review, built, openExtra: fix.open };
    rounds = round + 1;
    if (!(after < before)) break;                       // a further round only while the problems strictly fall
  }
  changes.refused = refusedAll;
  const why = (x) => x.reason || refusedAll.find(r => r.type === x.type)?.why || 'still found after the combined fixes';
  const seen = new Set(), open = [];
  for (const x of [...cur.review.issues.filter(i => !i.autoFixed).map(i => ({ ...i, reason: note || i.reason || why(i) })), ...(cur.openExtra || [])]) {
    const key = `${x.type}|${x.scenes.join(',')}|${x.note}`; if (!seen.has(key)) { seen.add(key); open.push(x); }
  }
  return { plan: cur.plan, scenes: cur.scenes, first, final: cur.review, built: cur.built, open, changes, kept: !note || !!cur.built, note, rounds };
}
