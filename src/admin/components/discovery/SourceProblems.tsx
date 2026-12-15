import { AlertTriangle } from 'lucide-react';
import { sourceProblems } from '../../../../functions/api/admin/academy/_edgeCases';
import type { ResourceMeta } from './discoveryApi';

/** Documents the planning cannot really use, said before it uses them (E7): which file, why, and the one thing to do. */
export function SourceProblems({ resources }: { resources: ResourceMeta[] }) {
  const problems = sourceProblems(resources.map(r => ({ id: r.id, name: r.name, kind: r.kind, size: r.size, mime: r.mime, chars: r.chars, extracted: r.extracted })));
  if (!problems.length) return null;
  const left = problems.filter(p => p.leftOut).length;
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alert" aria-label="Documents that cannot be read">
      <p className="font-medium flex items-center gap-2"><AlertTriangle className="w-4 h-4" aria-hidden /> {left ? `${left} document${left === 1 ? '' : 's'} cannot be read, so the plan will not use ${left === 1 ? 'it' : 'them'}` : 'Some documents are almost empty'}</p>
      <ul className="mt-1 space-y-1">{problems.map(p => <li key={p.id}><span className="font-medium">{p.name}</span>: {p.why} {p.fix}</li>)}</ul>
    </div>
  );
}
