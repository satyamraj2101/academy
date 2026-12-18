// X13: what the one-page summary download will hold, built from this lesson's text as it stands in the editor.
import { summaryOf, PAGE_WORDS } from '../../../../functions/api/academy/_lessonSummary';

export function SummaryBlockPreview({ blocks, title = 'This lesson' }: { blocks: { type: string; content: string }[]; title?: string }) {
  const s = summaryOf(title, blocks.filter(b => b.type === 'markdown').map(b => b.content));
  return (
    <div className="space-y-2">
      <p className="text-xs text-slate-500">Learners get a "Download summary" button under the lesson text. The page is made from the lesson's text when they press it, so it always matches the approved text once the course is published. It does not count toward finishing the lesson.</p>
      {!s.parts.length ? <p className="text-sm text-amber-700">The lesson has no text to summarise yet. Add text blocks with headings and bullet points.</p> : (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800 space-y-2">
          {s.parts.map((p, i) => (
            <div key={i}>{p.heading && <p className="font-medium">{p.heading}</p>}<ul className="list-disc pl-5">{p.points.map((x, j) => <li key={j}>{x}</li>)}</ul></div>
          ))}
          {s.terms.length > 0 && <p><span className="font-medium">Key terms:</span> {s.terms.join(' · ')}</p>}
        </div>
      )}
      {s.cut && <p className="text-xs text-amber-700">The lesson has more than one page holds (about {PAGE_WORDS} words), so the summary keeps the first points of each part. Short bullet points under each heading give the best page.</p>}
    </div>
  );
}
