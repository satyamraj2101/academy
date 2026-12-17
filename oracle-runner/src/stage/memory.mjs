import { courseRulesBlock } from './course-rules.mjs';
// Course memory in a prompt (M2, M3, N6): the rules of the course and what people rejected before for this lesson. It travels on `source.rules`,
// next to `source.text`, so the plan, every scene, the quiz and both reviewers see it without each call site passing one more argument.
// The rules are guidance, never facts: they are not part of `source.text`, so the checks that compare a script with the lesson text ignore them.
export function rulesBlock(source) {
  const r = String(source?.rules || '').trim();
  const memory = r ? `\n\nCOURSE MEMORY (set by the course team; follow it${'. When you REVIEW, report any scene that breaks it'}):\n${r}` : '';
  // the rules read from the course plan (course-rules.mjs): hard rules, approved example names, facts to rely on. Writers follow them; reviewers report any scene that breaks one.
  const plan = source?.courseRules ? courseRulesBlock(source.courseRules, { moduleNo: Number(String(source.courseRules.here?.no || '').split('.')[0]) || 0 }) + '\nWhen you REVIEW, report any scene that breaks one of these rules, or states something that contradicts the facts above.' : '';
  return memory + plan;
}
