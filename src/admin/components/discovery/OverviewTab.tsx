import { LEVELS, type DiscoveryDoc } from './discoveryApi';
import { CARD, Field, INPUT, LinesField } from './ui';
import { WorldSection } from './WorldSection';

interface Props { doc: DiscoveryDoc; update: (fn: (d: DiscoveryDoc) => DiscoveryDoc) => void }

/** The brief and the requirements: the answers every lesson is written against. */
export function OverviewTab({ doc, update }: Props) {
  const b = doc.brief, q = doc.requirements;
  const setBrief = (patch: Partial<DiscoveryDoc['brief']>) => update(d => ({ ...d, brief: { ...d.brief, ...patch } }));
  const setReq = (patch: Partial<DiscoveryDoc['requirements']>) => update(d => ({ ...d, requirements: { ...d.requirements, ...patch } }));
  return (
    <div className="grid grid-cols-1 2xl:grid-cols-2 gap-5 items-start">
      <section className={`${CARD} space-y-4`} aria-labelledby="d-brief">
        <div>
          <h2 id="d-brief" className="text-base font-medium text-slate-900">The brief</h2>
          <p className="text-xs text-slate-500">Who the course is for and what it should achieve. Every lesson is written against these answers.</p>
        </div>
        <Field label="Topic" help="The subject of the course, in a few words." htmlFor="d-topic">
          <input id="d-topic" className={INPUT} value={b.topic} onChange={e => setBrief({ topic: e.target.value })} placeholder="Contract redlining fundamentals" />
        </Field>
        <Field label="Audience" help="Their job, experience and market. What do they already know?" htmlFor="d-audience">
          <textarea id="d-audience" rows={2} className={INPUT} value={b.audience} onChange={e => setBrief({ audience: e.target.value })} placeholder="In-house counsel at mid-size software companies who have never used a contract management tool" />
        </Field>
        <Field label="Goal" help="After the whole course, what can a learner do that they could not do before?" htmlFor="d-goal">
          <textarea id="d-goal" rows={2} className={INPUT} value={b.goal} onChange={e => setBrief({ goal: e.target.value })} placeholder="Identify and negotiate the ten riskiest clauses in a vendor contract without outside help" />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Field label="Level" htmlFor="d-level">
            <select id="d-level" className={INPUT} value={LEVELS.includes(b.level as any) ? b.level : 'Beginner'} onChange={e => setBrief({ level: e.target.value })}>{LEVELS.map(l => <option key={l}>{l}</option>)}</select>
          </Field>
          <Field label="Duration" htmlFor="d-duration"><input id="d-duration" className={INPUT} value={b.duration} onChange={e => setBrief({ duration: e.target.value })} placeholder="4 weeks" /></Field>
          <Field label="Tone of the teacher" htmlFor="d-tone"><input id="d-tone" className={INPUT} value={b.tone} onChange={e => setBrief({ tone: e.target.value })} placeholder="Calm, practical, direct" /></Field>
        </div>
      </section>

      <section className={`${CARD} space-y-4`} aria-labelledby="d-req">
        <div>
          <h2 id="d-req" className="text-base font-medium text-slate-900">Requirements</h2>
          <p className="text-xs text-slate-500">What the course must and must not do. The video engine reads these for every lesson.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <LinesField label="Must cover" help="Topics, terms, frameworks or standards. One per line." value={q.must} onChange={v => setReq({ must: v })} placeholder="Indemnity&#10;Limitation of liability" />
          <LinesField label="Must avoid" help="Claims, brand names or advice the videos must never make." value={q.avoid} onChange={v => setReq({ avoid: v })} placeholder="Giving legal advice" />
          <LinesField label="Real examples" help="Situations, industries or cases your learners recognise." value={q.examples} onChange={v => setReq({ examples: v })} />
          <LinesField label="Facts to rely on" help="Definitions, numbers or statements you vouch for. The videos may state these as true." value={q.facts} onChange={v => setReq({ facts: v })} />
        </div>
      </section>
      <div className="2xl:col-span-2"><WorldSection doc={doc} update={update} /></div>
    </div>
  );
}
