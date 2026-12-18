// Illustrated objects for the learning screens: a contract with a seal, a pen, a calendar, coins, a shield, two people, a magnifier, a clock,
// a checklist, a handshake, a gavel, a light bulb, a target, a gift and a graduation cap. Drawn in vector with soft gradients, a highlight and a
// shadow, in the SpotCLM palette, so a screen shows real things and not only boxes of text. Every prop is drawn in a 200 x 200 box.
//   prop(name, cx, cy, size, { t, tilt }) -> SVG, centred on (cx, cy), `size` px across
//   PROP_DEFS -> the gradients the props use (put once in a frame's <defs>)
//   propFor(text) -> the prop that fits a term or a step best (by its words)

export const PROP_DEFS = `
  <linearGradient id="pgBlue" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5BC8F5"/><stop offset="1" stop-color="#1460C8"/></linearGradient>
  <linearGradient id="pgNavy" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1F4FA8"/><stop offset="1" stop-color="#0D1F4A"/></linearGradient>
  <linearGradient id="pgPaper" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#E9F0FA"/></linearGradient>
  <linearGradient id="pgGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FCD34D"/><stop offset="1" stop-color="#D97706"/></linearGradient>
  <linearGradient id="pgGreen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6EE7B7"/><stop offset="1" stop-color="#059669"/></linearGradient>
  <linearGradient id="pgRose" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FDA4AF"/><stop offset="1" stop-color="#E11D48"/></linearGradient>
  <linearGradient id="pgSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E0F2FE"/><stop offset="1" stop-color="#BAE6FD"/></linearGradient>
  <linearGradient id="pgSkin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F5C9A0"/><stop offset="1" stop-color="#D99B6C"/></linearGradient>
  <linearGradient id="pgSkin2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A86B45"/><stop offset="1" stop-color="#7A4A2C"/></linearGradient>
  <linearGradient id="pgShine" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.7"/><stop offset="0.5" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>
  <radialGradient id="pgShadow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#0D1F4A" stop-opacity="0.22"/><stop offset="1" stop-color="#0D1F4A" stop-opacity="0"/></radialGradient>
  <filter id="pgDrop" x="-30%" y="-30%" width="160%" height="170%"><feGaussianBlur in="SourceAlpha" stdDeviation="5"/><feOffset dy="6"/><feComponentTransfer><feFuncA type="linear" slope="0.18"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;

const shadow = (w = 120, y = 186) => `<ellipse cx="100" cy="${y}" rx="${w / 2}" ry="10" fill="url(#pgShadow)"/>`;
const lines = (x, y, w, n, gap = 14, col = '#9FB3D1') => Array.from({ length: n }, (_, i) => `<rect x="${x}" y="${y + i * gap}" width="${i === n - 1 ? w * 0.6 : w}" height="5" rx="2.5" fill="${col}"/>`).join('');

const P = {
  contract: () => `${shadow(130)}<g filter="url(#pgDrop)"><rect x="46" y="22" width="108" height="150" rx="8" fill="url(#pgPaper)" stroke="#C9D6EA" stroke-width="2"/>
    <rect x="60" y="38" width="60" height="8" rx="4" fill="#0D1F4A"/>${lines(60, 60, 80, 5)}
    <path d="M62 146 c10 -14 18 8 28 -4 s14 -10 22 2" fill="none" stroke="#1460C8" stroke-width="3" stroke-linecap="round"/>
    <circle cx="134" cy="146" r="22" fill="url(#pgGold)"/><circle cx="134" cy="146" r="15" fill="none" stroke="#FFFFFF" stroke-opacity="0.8" stroke-width="2.5"/><path d="M127 146 l5 6 l10 -12" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M124 164 l-6 20 l10 -6 l6 8 l4 -20" fill="#D97706"/><path d="M46 22 h40 l-40 40z" fill="url(#pgShine)"/></g>`,
  pen: () => `${shadow(90)}<g filter="url(#pgDrop)" transform="rotate(35 100 100)"><rect x="88" y="20" width="24" height="120" rx="10" fill="url(#pgNavy)"/><rect x="88" y="40" width="24" height="10" fill="#5BC8F5"/>
    <path d="M88 140 h24 l-12 34z" fill="url(#pgGold)"/><path d="M98 160 h4 l-2 14z" fill="#0D1F4A"/><rect x="92" y="24" width="5" height="100" rx="2.5" fill="#FFFFFF" fill-opacity="0.35"/><rect x="108" y="30" width="6" height="40" rx="3" fill="#C0CEE6"/></g>`,
  calendar: () => `${shadow(130)}<g filter="url(#pgDrop)"><rect x="34" y="40" width="132" height="128" rx="16" fill="url(#pgPaper)" stroke="#C9D6EA" stroke-width="2"/><path d="M34 56 a16 16 0 0 1 16 -16 h100 a16 16 0 0 1 16 16 v20 h-132z" fill="url(#pgRose)"/>
    <rect x="62" y="28" width="10" height="26" rx="5" fill="#0D1F4A"/><rect x="128" y="28" width="10" height="26" rx="5" fill="#0D1F4A"/>
    ${[0, 1, 2].map(r => [0, 1, 2, 3].map(c => `<rect x="${50 + c * 26}" y="${88 + r * 24}" width="18" height="16" rx="4" fill="${r === 1 && c === 2 ? '#1460C8' : '#DCE6F5'}"/>`).join('')).join('')}
    <circle cx="111" cy="120" r="17" fill="none" stroke="#E11D48" stroke-width="3.5"/></g>`,
  coins: () => `${shadow(140)}<g filter="url(#pgDrop)">${[0, 1, 2, 3].map(i => `<ellipse cx="78" cy="${160 - i * 16}" rx="40" ry="13" fill="#D97706"/><rect x="38" y="${146 - i * 16}" width="80" height="14" fill="#D97706"/><ellipse cx="78" cy="${146 - i * 16}" rx="40" ry="13" fill="url(#pgGold)"/>`).join('')}
    <circle cx="134" cy="104" r="40" fill="#D97706"/><circle cx="130" cy="100" r="40" fill="url(#pgGold)"/><circle cx="130" cy="100" r="29" fill="none" stroke="#FFFFFF" stroke-opacity="0.7" stroke-width="3"/>
    <text x="130" y="114" font-family="Inter" font-size="40" font-weight="800" fill="#FFFFFF" text-anchor="middle">$</text></g>`,
  shield: () => `${shadow(120)}<g filter="url(#pgDrop)"><path d="M100 20 l64 24 v46 c0 44 -30 72 -64 88 c-34 -16 -64 -44 -64 -88 v-46z" fill="url(#pgBlue)"/><path d="M100 20 l64 24 v46 c0 44 -30 72 -64 88z" fill="#0D1F4A" fill-opacity="0.12"/>
    <path d="M72 98 l20 22 l38 -44" fill="none" stroke="#FFFFFF" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 20 l-64 24 v20 l64 -24z" fill="url(#pgShine)"/></g>`,
  lock: () => `${shadow(120)}<g filter="url(#pgDrop)"><path d="M66 86 v-22 a34 34 0 0 1 68 0 v22" fill="none" stroke="#7C8DA8" stroke-width="14"/><rect x="44" y="82" width="112" height="92" rx="18" fill="url(#pgGold)"/>
    <circle cx="100" cy="120" r="12" fill="#7A3E06"/><rect x="95" y="124" width="10" height="26" rx="5" fill="#7A3E06"/><rect x="52" y="88" width="40" height="10" rx="5" fill="#FFFFFF" fill-opacity="0.5"/></g>`,
  people: () => `${shadow(160)}<g filter="url(#pgDrop)"><circle cx="70" cy="70" r="26" fill="url(#pgSkin)"/><path d="M44 66 a26 26 0 0 1 52 -4 c-12 -10 -36 -10 -52 4z" fill="#3B2314"/><path d="M28 176 a42 46 0 0 1 84 0z" fill="url(#pgBlue)"/>
    <circle cx="132" cy="76" r="24" fill="url(#pgSkin2)"/><path d="M108 70 a24 24 0 0 1 48 0 c-6 -14 -40 -16 -48 0z" fill="#111827"/><path d="M92 176 a40 44 0 0 1 80 0z" fill="url(#pgGreen)"/></g>`,
  handshake: () => `${shadow(160)}<g filter="url(#pgDrop)"><path d="M10 88 l40 -14 l26 50 l-34 16z" fill="url(#pgNavy)"/><path d="M190 88 l-40 -14 l-26 50 l34 16z" fill="url(#pgBlue)"/>
    <path d="M52 80 c18 -10 40 -14 58 -4 l30 14 c8 4 4 16 -6 14 l-22 -6 l26 22 c6 6 -2 16 -10 10 l-8 -6 c6 6 -2 16 -10 10 l-6 -4 c4 6 -4 14 -10 8 l-30 -26 z" fill="url(#pgSkin)"/>
    <path d="M148 86 c-10 -6 -26 -10 -40 -4 l-22 12 c-8 4 -2 14 6 12 l16 -6" fill="url(#pgSkin2)"/></g>`,
  magnifier: () => `${shadow(120)}<g filter="url(#pgDrop)"><rect x="40" y="30" width="96" height="124" rx="8" fill="url(#pgPaper)" stroke="#C9D6EA" stroke-width="2"/>${lines(54, 48, 68, 6, 16)}
    <rect x="126" y="126" width="18" height="54" rx="9" fill="url(#pgNavy)" transform="rotate(-45 135 153)"/><circle cx="112" cy="104" r="38" fill="#E0F2FE" fill-opacity="0.55" stroke="url(#pgBlue)" stroke-width="10"/>
    <rect x="96" y="98" width="34" height="6" rx="3" fill="#1460C8"/><path d="M92 86 a26 26 0 0 1 22 -10" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/></g>`,
  clock: (t = 0) => `${shadow(130)}<g filter="url(#pgDrop)"><circle cx="100" cy="98" r="70" fill="url(#pgBlue)"/><circle cx="100" cy="98" r="56" fill="url(#pgPaper)"/>
    ${Array.from({ length: 12 }, (_, k) => { const a = (k / 12) * 2 * Math.PI; return `<circle cx="${(100 + 46 * Math.sin(a)).toFixed(1)}" cy="${(98 - 46 * Math.cos(a)).toFixed(1)}" r="${k % 3 ? 2.5 : 4}" fill="#0D1F4A"/>`; }).join('')}
    <path d="M100 98 V62" stroke="#0D1F4A" stroke-width="6" stroke-linecap="round" transform="rotate(${(t * 30) % 360} 100 98)"/><path d="M100 98 l26 14" stroke="#1460C8" stroke-width="6" stroke-linecap="round"/><circle cx="100" cy="98" r="6" fill="#E11D48"/></g>`,
  checklist: () => `${shadow(130)}<g filter="url(#pgDrop)"><rect x="44" y="30" width="112" height="146" rx="12" fill="url(#pgPaper)" stroke="#C9D6EA" stroke-width="2"/><rect x="74" y="20" width="52" height="20" rx="8" fill="url(#pgNavy)"/>
    ${[0, 1, 2].map(i => `<rect x="58" y="${60 + i * 36}" width="22" height="22" rx="6" fill="${i < 2 ? '#059669' : '#DCE6F5'}"/>${i < 2 ? `<path d="M63 ${71 + i * 36} l5 5 l9 -10" fill="none" stroke="#FFFFFF" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<rect x="90" y="${68 + i * 36}" width="${i === 2 ? 36 : 52}" height="6" rx="3" fill="#9FB3D1"/>`).join('')}</g>`,
  gavel: () => `${shadow(140)}<g filter="url(#pgDrop)"><rect x="40" y="152" width="96" height="20" rx="6" fill="#7A4A2C"/><rect x="50" y="144" width="76" height="12" rx="5" fill="#A86B45"/>
    <g transform="rotate(-35 110 80)"><rect x="104" y="70" width="14" height="100" rx="7" fill="#A86B45"/><rect x="70" y="40" width="82" height="40" rx="10" fill="#7A4A2C"/><rect x="62" y="44" width="12" height="32" rx="5" fill="#D97706"/><rect x="148" y="44" width="12" height="32" rx="5" fill="#D97706"/></g></g>`,
  bulb: (t = 0) => `${shadow(100)}<g filter="url(#pgDrop)"><circle cx="100" cy="82" r="${(60 + 4 * Math.sin(t * 3)).toFixed(1)}" fill="#FCD34D" fill-opacity="0.25"/><path d="M100 30 a46 46 0 0 1 26 84 v16 h-52 v-16 a46 46 0 0 1 26 -84z" fill="url(#pgGold)"/>
    <rect x="74" y="134" width="52" height="12" rx="5" fill="#7C8DA8"/><rect x="78" y="150" width="44" height="12" rx="5" fill="#94A3B8"/><rect x="88" y="166" width="24" height="10" rx="5" fill="#7C8DA8"/>
    <path d="M88 112 l12 -30 l12 30" fill="none" stroke="#FFFFFF" stroke-width="4" stroke-linejoin="round"/><path d="M76 60 a30 30 0 0 1 20 -16" fill="none" stroke="#FFFFFF" stroke-width="6" stroke-linecap="round" stroke-opacity="0.8"/></g>`,
  target: () => `${shadow(130)}<g filter="url(#pgDrop)"><circle cx="96" cy="104" r="68" fill="url(#pgRose)"/><circle cx="96" cy="104" r="50" fill="#FFFFFF"/><circle cx="96" cy="104" r="32" fill="url(#pgRose)"/><circle cx="96" cy="104" r="14" fill="#FFFFFF"/>
    <path d="M96 104 L170 34" stroke="#0D1F4A" stroke-width="6" stroke-linecap="round"/><path d="M170 34 l-4 -20 l18 6 l6 18z" fill="url(#pgBlue)"/></g>`,
  gift: () => `${shadow(130)}<g filter="url(#pgDrop)"><rect x="42" y="86" width="116" height="88" rx="10" fill="url(#pgBlue)"/><rect x="34" y="66" width="132" height="28" rx="8" fill="url(#pgNavy)"/><rect x="90" y="66" width="20" height="108" fill="url(#pgGold)"/>
    <path d="M100 66 c-10 -30 -46 -30 -40 -6 c4 12 26 8 40 6z M100 66 c10 -30 46 -30 40 -6 c-4 12 -26 8 -40 6z" fill="url(#pgGold)"/></g>`,
  cap: () => `${shadow(150)}<g filter="url(#pgDrop)"><path d="M60 100 v34 c0 16 80 16 80 0 v-34z" fill="url(#pgNavy)"/><path d="M100 50 l86 36 l-86 36 l-86 -36z" fill="url(#pgBlue)"/><path d="M100 50 l86 36 l-86 36z" fill="#0D1F4A" fill-opacity="0.15"/>
    <path d="M100 86 l60 10 v44" fill="none" stroke="url(#pgGold)" stroke-width="5" stroke-linecap="round"/><circle cx="160" cy="146" r="9" fill="url(#pgGold)"/></g>`,
  folder: () => `${shadow(150)}<g filter="url(#pgDrop)"><path d="M30 56 a10 10 0 0 1 10 -10 h44 l14 16 h62 a10 10 0 0 1 10 10 v92 a10 10 0 0 1 -10 10 h-120 a10 10 0 0 1 -10 -10z" fill="url(#pgNavy)"/>
    <rect x="48" y="60" width="96" height="60" rx="6" fill="url(#pgPaper)"/>${lines(60, 74, 70, 3, 12)}<path d="M30 92 h140 v72 a10 10 0 0 1 -10 10 h-120 a10 10 0 0 1 -10 -10z" fill="url(#pgBlue)"/></g>`,
  money: () => `${shadow(150)}<g filter="url(#pgDrop)"><rect x="30" y="62" width="130" height="78" rx="10" fill="#059669" transform="rotate(-8 95 101)"/><rect x="40" y="70" width="130" height="78" rx="10" fill="url(#pgGreen)"/>
    <circle cx="105" cy="109" r="24" fill="#FFFFFF" fill-opacity="0.85"/><text x="105" y="121" font-family="Inter" font-size="32" font-weight="800" fill="#059669" text-anchor="middle">$</text><rect x="50" y="80" width="20" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.6"/></g>`,
  doc: () => P.contract(),
  check: () => `${shadow(120)}<g filter="url(#pgDrop)"><circle cx="100" cy="96" r="70" fill="url(#pgGreen)"/><path d="M66 98 l24 26 l46 -54" fill="none" stroke="#FFFFFF" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/><path d="M50 66 a60 60 0 0 1 46 -36" fill="none" stroke="#FFFFFF" stroke-width="8" stroke-opacity="0.5" stroke-linecap="round"/></g>`,
};
export const PROPS = Object.keys(P);

/** One prop, centred on (cx, cy), `size` px across. `t` moves the live parts (a clock's hand, a bulb's glow); `tilt` turns it a little. */
export function prop(name, cx, cy, size, { t = 0, tilt = 0, op = 1 } = {}) {
  const fn = P[name] || P.contract, k = size / 200;
  return `<g transform="translate(${(cx - size / 2).toFixed(1)} ${(cy - size / 2).toFixed(1)}) scale(${k.toFixed(4)})${tilt ? ` rotate(${tilt} 100 100)` : ''}"${op < 1 ? ` opacity="${op.toFixed(3)}"` : ''}>${fn(t)}</g>`;
}

// words that point to a prop (checked in this order, on the card's own words)
const KEYS = [
  [/sign|signature|execut|ink/, 'pen'], [/pay|price|fee|cost|money|invoice|amount|budget|value|spend/, 'coins'], [/date|deadline|renew|term\b|expir|calendar|period|day|month|year/, 'calendar'],
  [/risk|protect|secur|confiden|liabil|indemn|safe|complian/, 'shield'], [/lock|access|restrict/, 'lock'], [/part(y|ies)|people|team|stakeholder|counterpart|vendor|customer|buyer|seller|lender|borrower/, 'people'],
  [/negotiat|agree|deal|handshake|promise|relationship/, 'handshake'], [/review|check|search|find|read|analy|audit|look/, 'magnifier'], [/time|track|monitor|clock|wait|late|hour/, 'clock'],
  [/step|task|list|approv|workflow|process|stage/, 'checklist'], [/law|legal|court|enforce|dispute|governing|breach/, 'gavel'], [/idea|tip|why|matter|learn|insight/, 'bulb'],
  [/goal|aim|objective|target|purpose/, 'target'], [/store|repositor|archive|folder|file|record|organi/, 'folder'], [/contract|agreement|clause|document|template|draft|nda/, 'contract'],
];
/** The prop that fits a term or a step best, from its words; `fallback` when nothing matches. */
export function propFor(text, fallback = 'contract') {
  const s = String(text || '').toLowerCase();
  for (const [re, name] of KEYS) if (re.test(s)) return name;
  return fallback;
}
// the line icons of a steps card, mapped to the matching prop
export const ICON_PROP = { gift: 'gift', check: 'check', coins: 'coins', target: 'target', clock: 'clock', lock: 'lock', doc: 'contract', people: 'people', money: 'money', calendar: 'calendar' };
