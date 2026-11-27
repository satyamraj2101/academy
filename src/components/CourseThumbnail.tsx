// A course with its own picture shows it. A course without one gets a cover drawn for it: the brand navy with one line drawing of what the
// course is about (a contract and its lifecycle, an approval flow, two systems joined, or a report), the category in small type, and
// the SpotCLM name. The drawing is chosen from the category and title, and its details from the same text, so a course always has
// the same cover and a catalogue of covers still reads as separate courses. Nothing here needs an image file.
function seeded(seed: string, n: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619) >>> 0;
  return Array.from({ length: n }, () => { h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0; return h % 1000; });
}

type Motif = 'lifecycle' | 'workflow' | 'integration' | 'analytics';
function motifFor(text: string): Motif {
  const t = text.toLowerCase();
  if (/integrat|connect|\bapi\b|system|salesforce|sap|monday|leah|ironclad|icertis|sirion|docusign/.test(t)) return 'integration';
  if (/workflow|approval|negotiat|process|automation|routing/.test(t)) return 'workflow';
  if (/report|analytic|measure|metric|insight|dashboard|success/.test(t)) return 'analytics';
  return 'lifecycle';
}

const NAVY = '#0a255c', SKY = '#38bdf8';

function Cover({ title, category }: { title: string; category?: string | null }) {
  const text = `${category || ''} ${title}`;
  const motif = motifFor(text);
  const r = seeded(`${category || ''}|${title}`, 10);
  const lit = 2 + (r[0] % 3); // how many lifecycle stops are lit
  const label = (category || 'Course').slice(0, 28);
  return (
    <svg aria-hidden="true" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full" style={{ background: NAVY }}>
      <rect width="320" height="180" fill={NAVY} />

      {motif === 'lifecycle' && (
        <g>
          <rect x="34" y="26" width="96" height="128" rx="8" fill="#fff" />
          <rect x="48" y="42" width="40" height="6" rx="3" fill={NAVY} />
          {[0, 1, 2, 3, 4].map(i => <rect key={i} x="48" y={62 + i * 14} width={56 + (r[i + 1] % 28)} height="4" rx="2" fill="#cbd5e1" />)}
          <path d="M48 138 C 58 126, 66 146, 76 134 S 92 128, 104 136" fill="none" stroke={NAVY} strokeWidth="2" strokeLinecap="round" />
          <line x1="164" y1="90" x2="288" y2="90" stroke="#fff" strokeOpacity="0.28" strokeWidth="1.5" />
          <line x1="164" y1="90" x2={164 + (124 / 4) * (lit - 1)} y2="90" stroke={SKY} strokeWidth="1.5" />
          {[0, 1, 2, 3, 4].map(i => (
            <circle key={i} cx={164 + i * 31} cy="90" r={i < lit ? 7 : 5.5} fill={i < lit ? SKY : NAVY} stroke={i < lit ? SKY : '#fff'} strokeOpacity={i < lit ? 1 : 0.45} strokeWidth="1.5" />
          ))}
        </g>
      )}

      {motif === 'workflow' && (
        <g fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="30" y="72" width="64" height="36" rx="8" fill="#fff" fillOpacity="0.1" />
          <path d="M94 90 H132" />
          <path d="M132 90 L152 70 L172 90 L152 110 Z" fill="#fff" fillOpacity="0.1" />
          <path d="M172 90 H196 V54 H224" /><path d="M196 90 V126 H224" />
          <rect x="224" y="38" width="66" height="32" rx="8" fill={SKY} stroke={SKY} />
          <rect x="224" y="110" width="66" height="32" rx="8" fill="#fff" fillOpacity="0.1" />
          <path d="M240 54 h30" stroke={NAVY} strokeOpacity="0.9" />
          <path d="M240 126 h30" /><path d="M46 90 h32" />
        </g>
      )}

      {motif === 'integration' && (
        <g fill="none" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="34" y="52" width="76" height="76" rx="12" fill="#fff" fillOpacity="0.1" />
          <rect x="210" y="52" width="76" height="76" rx="12" fill="#fff" fillOpacity="0.1" />
          <path d="M52 76 h40 M52 90 h30 M52 104 h38" strokeOpacity="0.5" />
          <path d="M228 76 h40 M228 90 h30 M228 104 h38" strokeOpacity="0.5" />
          <path d="M118 90 H202" strokeDasharray="3 6" strokeOpacity="0.5" />
          <circle cx="160" cy="90" r="14" fill={SKY} stroke={SKY} />
          <path d="M154 90 h12 m-5 -5 l5 5 l-5 5" stroke={NAVY} />
        </g>
      )}

      {motif === 'analytics' && (
        <g>
          <line x1="40" y1="140" x2="286" y2="140" stroke="#fff" strokeOpacity="0.35" strokeWidth="1.5" />
          {[0, 1, 2, 3, 4, 5, 6].map(i => {
            const h = 30 + (r[i] % 70), last = i === 6;
            return <rect key={i} x={46 + i * 35} y={140 - h} width="22" height={h} rx="4" fill={last ? SKY : '#fff'} fillOpacity={last ? 1 : 0.22 + (i % 3) * 0.08} />;
          })}
          <path d="M57 98 L92 84 L127 92 L162 70 L197 74 L232 56 L267 38" fill="none" stroke="#fff" strokeOpacity="0.9" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}

      <circle cx="18" cy="161" r="3" fill={SKY} />
      <text x="28" y="164.5" fill="#fff" fillOpacity="0.7" fontSize="9.5" style={{ fontFamily: 'var(--font-mono)' }}>{label}</text>
      <text x="304" y="164.5" textAnchor="end" fill="#fff" fillOpacity="0.55" fontSize="10" fontWeight="600">SpotCLM</text>
    </svg>
  );
}

interface CourseThumbnailProps {
  imageUrl?: string | null;
  title: string;
  category?: string | null;
  /** Classes for the <img> only. */
  imageClassName?: string;
  /** Kept for existing callers; the cover scales with its parent instead. */
  iconClassName?: string;
}

/**
 * Fills its nearest `relative` parent. The parent owns the size, radius and overflow,
 * so this works for a 64px list thumbnail and a full-width card header alike.
 * The image is decorative: the course title is always rendered next to it.
 */
export function CourseThumbnail({ imageUrl, title, category, imageClassName = '' }: CourseThumbnailProps) {
  if (imageUrl) {
    return (
      <img
        src={imageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        className={`absolute inset-0 w-full h-full object-cover ${imageClassName}`}
      />
    );
  }
  return <Cover title={title} category={category} />;
}
