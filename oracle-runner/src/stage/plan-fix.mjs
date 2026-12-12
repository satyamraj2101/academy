// Fixes to a video plan that need no AI. The planner is a small model, and about half of its first plans broke a rule that code can put right
// (two quizzes side by side, an objective that no quiz or recap checks): sending those back for another try costs a call each time and, three tries
// later, the whole job. Code does them in a moment, and says what it did. Anything that needs real understanding (a missing topic, a wrong order of
// ideas) is NOT touched here: it goes back to the planner as before.

/** A short lesson cannot honestly teach as many things as a long one: fewer objectives and scenes are asked of it, and padding is not. */
export const THIN_CHARS = 1200;          // under this much lesson text the lesson is "short"
export const SHORT_CHARS = 700;          // under this it is "very short": the video will be short too

export const objectiveFloor = (chars) => (chars < THIN_CHARS ? 2 : 3);

/** The number of scenes to ask for: [min, max] shown to the planner (planProblems itself accepts 8 to 16). */
export function sceneRange(chars) {
  if (chars < SHORT_CHARS) return [8, 9];
  if (chars < THIN_CHARS) return [8, 11];
  return [10, 14];
}

/** How ready the lesson text is for a video, with a plain sentence for the creator. level: "ok" | "short" | "very-short" | "too-little". */
export function lessonReadiness(chars) {
  const n = Number(chars) || 0;
  if (n < 120) return { level: 'too-little', chars: n, message: `The lesson has only ${n} characters of text. Write the lesson first: there is nothing to make a video from.` };
  if (n < SHORT_CHARS) return { level: 'very-short', chars: n, message: `The lesson text is very short (${n} characters). The video will be short and may repeat itself. Add more text for a fuller video.` };
  if (n < THIN_CHARS) return { level: 'short', chars: n, message: `The lesson text is short (${n} characters), so the video will be a little shorter. More text gives a fuller video.` };
  return { level: 'ok', chars: n, message: '' };
}

const isQuiz = (s) => s?.kind === 'quiz';

/**
 * Puts right what code can: quizzes that touch (the later one moves down past the next teaching scene), and objectives that are taught but checked
 * nowhere (the recap checks them). Works on a copy. Returns { plan, notes } where notes says what was done, in plain words.
 */
export function repairPlan(plan) {
  const out = JSON.parse(JSON.stringify(plan || {})), notes = [];
  const sc = out.scenes;
  if (!Array.isArray(sc) || sc.length < 4) return { plan: out, notes };

  // 1. two quizzes next to each other. First the second quiz moves later, past a teaching scene (never past the recap). When the pair sits right before the recap
  //    there is nothing later to move past, so the FIRST quiz moves earlier instead, past one scene that does not teach anything it asks about.
  for (let guard = 0; guard < 12; guard++) {
    const at = sc.findIndex((s, i) => i > 0 && isQuiz(s) && isQuiz(sc[i - 1]));
    if (at < 0) break;
    let j = at + 1;
    while (j < sc.length - 1 && isQuiz(sc[j])) j++;                     // the next scene that is not a quiz, and not the recap (the last one)
    if (j < sc.length - 1 && !isQuiz(sc[j]) && sc[j]?.kind !== 'recap') {
      const [moved] = sc.splice(at, 1);                                  // the quiz leaves its place ...
      sc.splice(j, 0, moved);                                            // ... and lands after that teaching scene
      notes.push(`moved the quiz at scene ${at + 1} after scene ${j + 1}, so that two quizzes are not side by side`);
      continue;
    }
    const first = sc[at - 1], before = sc[at - 2];
    const asks = new Set(first.objectives || []);
    const teachesWhatItAsks = (before?.objectives || []).some(k => asks.has(k));
    // the quiz must still come after at least two teaching scenes, must not land next to another quiz, and must not jump above what it asks about
    if (!before || before.kind === 'hook' || isQuiz(before) || teachesWhatItAsks || at - 2 < 3 || isQuiz(sc[at - 3])) break;
    sc[at - 2] = first; sc[at - 1] = before;
    notes.push(`moved the quiz at scene ${at} before scene ${at - 1}, so that two quizzes are not side by side`);
  }

  // 2. numbers that point at an objective that does not exist are dropped
  const total = Array.isArray(out.objectives) ? out.objectives.length : 0;
  for (const s of sc) if (Array.isArray(s.objectives)) s.objectives = [...new Set(s.objectives.map(Number).filter(k => Number.isInteger(k) && k >= 1 && k <= total))];

  // 3. an objective taught by a scene but checked by no quiz or recap: the recap checks it (a recap may check every objective of the lesson)
  const recap = sc[sc.length - 1];
  if (total && recap?.kind === 'recap') {
    const taught = new Set(), checked = new Set();
    for (const s of sc) for (const k of (s.objectives || [])) ((s.kind === 'quiz' || s.kind === 'recap') ? checked : taught).add(k);
    const add = [];
    for (let k = 1; k <= total; k++) if (taught.has(k) && !checked.has(k)) add.push(k);
    if (add.length) { recap.objectives = [...new Set([...(recap.objectives || []), ...add])].sort((a, b) => a - b); notes.push(`the recap now checks objective${add.length > 1 ? 's' : ''} ${add.join(', ')}, which no quiz asked about`); }
  }
  return { plan: out, notes };
}
