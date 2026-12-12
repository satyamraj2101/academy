// Turns a one-line warning on a script into what is wrong, where, why it matters, and the instruction that would fix it.
// Everything comes from the review already saved with the draft, so older drafts get details too. Pure functions.
import type { DraftReview, Flag, Scene } from './videoWorkflowApi';

export interface IssueTarget { /** Scene number, from 1. */ n: number; problem: string; where: string; prompt: string; alsoSee: number[] }
export interface Issue {
  what: string; why: string;
  /** The scenes to change. Empty when the fix is for the whole script. */
  targets: IssueTarget[];
  /** The instruction for the whole script, used when there is no single scene to change. */
  notePrompt: string;
}

const DIMENSION: Record<string, string> = {
  accuracy: 'a claim is not supported by the lesson text', clarity: 'a beginner may not follow it on the first hearing',
  concreteness: 'there is no clear everyday example', flow: 'it does not link to the scene before it', focus: 'some sentences add nothing',
};

/** Scene numbers named in a sentence ("#5", "scene 6"), in the order they appear, that exist in this script. */
export function sceneNumbers(text: string, count: number): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(?:#|\bscenes?\s+#?)(\d{1,2})/gi)) { const n = Number(m[1]); if (n >= 1 && n <= count && !out.includes(n)) out.push(n); }
  return out;
}

const part = (s: Scene | undefined) => (s?.quiz ? 'the question, its options and explanation' : s?.card?.type ? `the spoken words and the "${s.card.type}" card` : 'the spoken words');

/** What a flag means, in plain words. A blocking flag also says why the script cannot be approved yet. */
export function describeIssue(flag: Flag, review: DraftReview, scenes: Scene[]): Issue {
  const i = describeBase(flag, review, scenes);
  return flag.level === 'block' ? { ...i, why: 'The writer tried several times and could not make this scene match its own card. The script is kept so no work is lost, but it cannot be approved until you rewrite this scene or dismiss the flag.' } : i;
}

function describeBase(flag: Flag, review: DraftReview, scenes: Scene[]): Issue {
  const text = flag.text;
  const target = (n: number, problem: string, prompt: string, alsoSee: number[] = []): IssueTarget => ({ n, problem, prompt, alsoSee, where: `Scene ${n}: ${part(scenes[n - 1])}` });
  const whole = (what: string, why: string, notePrompt: string): Issue => ({ what, why, targets: [], notePrompt });

  if (/rates \d+ scenes? low/i.test(text)) {
    const targets = sceneNumbers(text, scenes.length).map(n => {
      const r = review.scenes?.find(x => x.n === n);
      const low = Object.entries(r?.scores || {}).filter(([, v]) => v <= 3);
      const problem = low.map(([k, v]) => `${k} ${v} of 5: ${DIMENSION[k] || 'scored low'}`).join('; ') || (r?.issues || []).join('; ') || 'scored low by the reviewer';
      return target(n, problem, r?.fix || `Improve this scene. ${problem}.`);
    });
    return { what: 'A second AI model scored these scenes 3 out of 5 or lower.', why: 'A score of 3 or less means the scene needs fixing before students see it.', targets, notePrompt: '' };
  }

  const repeat = text.match(/^repeats:\s*(.+)$/is), order = text.match(/^order:\s*(.+)$/is);
  if (repeat || order) {
    const detail = (repeat || order)![1].trim();
    const [first, ...rest] = sceneNumbers(detail, scenes.length);
    const why = repeat ? 'Repeating an idea makes the video longer without teaching anything new. In a recap this is expected: mark it as expected.' : 'A beginner loses the thread when a term is used before it is explained.';
    const ask = repeat
      ? `The reviewer says: "${detail}" Remove the repeated idea, or add something new such as a different example.`
      : `The reviewer says: "${detail}" Explain each term before it is used.`;
    return first ? { what: detail, why, targets: [target(first, detail, ask, rest)], notePrompt: '' } : whole(detail, why, ask);
  }

  if (/^objectives? .* not fully taught or checked/i.test(text)) {
    const bad = (review.lesson?.coverage || []).filter(c => !c.taught || !c.checked);
    const lines = bad.map(c => `Objective ${c.objective} is ${!c.taught ? 'not fully taught' : 'not checked by a question'}${c.note ? ` (${c.note})` : ''}.`).join(' ') || text;
    return whole(lines, 'Every objective promised to the student has to be taught and then checked.', `${lines} Teach each of these fully and check it with a quiz question or the recap.`);
  }
  if (/^short:/i.test(text)) return whole(text, 'The target length is 5 to 6 minutes. A very short video usually skips explanation or examples.', 'The video is too short. Add explanation and one everyday example to the thinnest scenes, using only the lesson text.');
  if (/fewer than 2 quiz/i.test(text)) return whole(text, 'Questions during the video check that students are following.', 'Add quiz questions so that the video has at least 2.');
  if (/fewer than 3 learning objectives/i.test(text)) return whole(text, 'Very few objectives usually means the lesson text is thin.', 'Cover at least 3 learning objectives, using only the lesson text.');
  if (/reviewed by our own model on Modal/i.test(text)) return whole(text, 'The free reviewers were used up, so our own model on Modal did the review. It is independent of the writer; it cost a little GPU time.', '');
  if (/same model family as the writer/i.test(text)) return whole(text, 'The reviewer is the same kind of model as the writer, and such a reviewer tends to score a little too kindly. The check happened, but read the script yourself.', '');
  if (/not reviewed|review incomplete/i.test(text)) return whole(text, 'No second model checked all of this script, so read it yourself before approving.', '');

  const named = sceneNumbers(text, scenes.length);
  if (named.length) return { what: text, why: 'The writer could not fully check this on its own.', targets: named.map(n => target(n, text, `Please fix this: ${text}`)), notePrompt: '' };
  return whole(text, 'The writer could not fully check this on its own.', `Please fix this: ${text}`);
}

export interface Shot { time: number; start: number; end: number }
/** Where to look in the video for a scene: late in the scene, when its card is fully drawn. */
export function shotFor(chapters: { id: string; start: number; end: number }[], sceneId: string | undefined): Shot | null {
  const c = chapters.find(x => x.id === sceneId);
  return c ? { start: c.start, end: c.end, time: Math.round((c.start + (c.end - c.start) * 0.8) * 10) / 10 } : null;
}
