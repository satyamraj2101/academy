// Course memory in a prompt (M2, M3, N6): the rules of the course and what people rejected before for this lesson. It travels on `source.rules`,
// next to `source.text`, so the plan, every scene, the quiz and both reviewers see it without each call site passing one more argument.
// The rules are guidance, never facts: they are not part of `source.text`, so the checks that compare a script with the lesson text ignore them.
export function rulesBlock(source) {
  const r = String(source?.rules || '').trim();
  return r ? `\n\nCOURSE MEMORY (set by the course team; follow it${'. When you REVIEW, report any scene that breaks it'}):\n${r}` : '';
}
