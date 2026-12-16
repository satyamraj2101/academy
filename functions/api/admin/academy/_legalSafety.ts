// The accuracy and legal-safety pass (Q6, N8): a CLM lesson must never state law as advice, never invent a case, a clause or a statute, and never make a claim that depends on
// the country without saying so. This pass reads the words of a script or a lesson and flags what looks like one of those. It uses no AI call, so it is free, the same every
// time, and can be tested. A flag goes to a person (who may dismiss it with a reason, Q10), never straight to a rewrite. Pure functions only.

export type LegalKind = 'advice' | 'citation' | 'jurisdiction';
export interface LegalFlag { kind: LegalKind; level: 'block' | 'warn'; where: string; quote: string; text: string }

const ADVICE: RegExp[] = [
  /\b(?:the )?(?:law|legislation|statute|regulations?|courts?) (?:requires|mandates|obliges|obligates|forbids|prohibits|says that you)\b/i,
  /\b(?:is|are|would be|will be) (?:strictly )?(?:illegal|unlawful|against the law)\b/i,
  /\b(?:is|are) (?:always|never) (?:legally )?(?:enforceable|valid|binding|legal|lawful)\b/i,
  /\byou (?:are|will be) (?:legally )?(?:required|obliged|liable|bound) (?:by law|to)\b/i,
  /\byou (?:must|have to|need to) (?:by law|legally)\b|\blegally (?:required|obliged|must)\b/i,
  /\bguaranteed? (?:to be )?(?:enforceable|valid|compliant|legal)\b/i,
  /\byou (?:can|could) (?:not )?be (?:sued|prosecuted|fined|jailed)\b/i,
  /\b(?:always|never) sign\b/i,
];
const CASE = /\b[A-Z][\w.&'-]*(?: [A-Z][\w.&'-]*){0,3} v\.? [A-Z][\w.&'-]*(?: [A-Z][\w.&'-]*){0,3}\b/g;
const CITES: RegExp[] = [
  /\[\d{4}\]\s+[A-Z]{2,6}\s+\d+/g,                                  // [2019] UKSC 12
  /\b\d+\s+U\.?S\.?C\.?\s+§?\s*\d+/g,                              // 15 U.S.C. § 7001
  /\b\d+\s+U\.S\.\s+\d+/g,                                         // 410 U.S. 113
  /\b(?:Section|Sec\.|Article)\s+\d+(?:\([a-z0-9]+\))*\s+of\s+(?:the\s+)?[A-Z][\w ]{2,40}/g,   // Section 12(3) of the Contract Act
  /\b[A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,3} Act,? (?:of )?\d{4}\b/g,                     // Companies Act 2013
];
const JURIS: RegExp[] = [
  /\b(?:under|in|according to) (?:the )?(?:US|U\.S\.|USA|American|EU|European|UK|English|Indian|German|French|Australian|Canadian|Singapore|California|New York) (?:law|courts?)\b/i,
  /\b(?:GDPR|CCPA|HIPAA|SOX|eIDAS|ESIGN|UETA)\b/,
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9§]+/g, ' ').trim();

/**
 * `parts`: the words to read, each with where they come from ("scene 3", "lesson text"). `ground`: everything the lesson material says (plan record, lesson text, glossary):
 * a case or statute that the material itself names is allowed, one that it never mentions is flagged as possibly invented.
 */
export function legalFlags(parts: { where: string; text: string }[], ground = ''): LegalFlag[] {
  const g = norm(ground);
  const out: LegalFlag[] = [];
  const seen = new Set<string>();
  const add = (f: LegalFlag) => { const k = `${f.kind}|${f.where}|${norm(f.quote)}`; if (!seen.has(k)) { seen.add(k); out.push(f); } };
  for (const { where, text } of parts) {
    const t = String(text || '').replace(/\bC L M\b/g, 'CLM');
    if (!t.trim()) continue;
    for (const re of ADVICE) { const m = t.match(re); if (m) { add({ kind: 'advice', level: 'block', where, quote: m[0], text: `${where}: states law as advice or as certain ("${m[0]}"). Say what a clause usually does, not what the law requires.` }); break; } }
    const cites = [...(t.match(CASE) || []).filter(c => !/^(?:A|The|This|That|It|If|So|And|But|Or) v\b/.test(c)), ...CITES.flatMap(re => t.match(re) || [])];
    for (const c of cites) if (!g.includes(norm(c))) add({ kind: 'citation', level: 'block', where, quote: c, text: `${where}: names "${c}", which the lesson material never mentions. Check it is real, or take it out. A lesson must not invent a case, a clause or a statute.` });
    for (const re of JURIS) { const m = t.match(re); if (m && !g.includes(norm(m[0]))) add({ kind: 'jurisdiction', level: 'warn', where, quote: m[0], text: `${where}: "${m[0]}" depends on the country. Say which country this is about, or leave it out.` }); }
  }
  return out;
}

/** The scenes of a script as text to read. */
export function scriptParts(script: any): { where: string; text: string }[] {
  const scenes: any[] = Array.isArray(script?.scenes) ? script.scenes : [];
  return scenes.map((sc, i) => ({ where: `Scene ${i + 1}`, text: [sc?.spoken, sc?.narration, sc?.slide?.title, ...(Array.isArray(sc?.slide?.bullets) ? sc.slide.bullets.map((b: any) => b?.text ?? b) : [])].filter(x => typeof x === 'string').join(' . ') }));
}

/** Adds the legal flags to a review as flags the person must answer (the same shape as the writer's own flags), without repeating any already there. */
export function withLegalFlags(review: any, flags: LegalFlag[]): any {
  const rv = review && typeof review === 'object' ? { ...review } : {};
  const have = new Set((Array.isArray(rv.flags) ? rv.flags : []).map((f: any) => f?.text));
  rv.flags = [...(Array.isArray(rv.flags) ? rv.flags : []), ...flags.filter(f => !have.has(f.text)).map(f => ({ level: f.level === 'block' ? 'block' : 'warn', text: f.text, kind: `legal-${f.kind}` }))];
  rv.legal = { checkedAt: new Date().toISOString(), flags: flags.length, blocking: flags.filter(f => f.level === 'block').length };
  return rv;
}
