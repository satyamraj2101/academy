// The three guides who teach in every course. They are shown as initials on token colours until the characters have portrait files.
const CAST = [
  { name: 'Soomy', initial: 'S', tone: 'bg-primary text-on-primary' },
  { name: 'Indoo', initial: 'I', tone: 'bg-sky text-navy' },
  { name: 'Lily', initial: 'L', tone: 'bg-success-tint text-success' },
];

export function CourseCast({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <span className="flex -space-x-2" aria-hidden="true">
        {CAST.map(c => (
          <span key={c.name} className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-bg text-xs font-semibold ${c.tone}`}>{c.initial}</span>
        ))}
      </span>
      <span className="text-sm text-body">Taught with <span className="font-medium text-ink">Soomy, Indoo and Lily</span></span>
    </span>
  );
}
