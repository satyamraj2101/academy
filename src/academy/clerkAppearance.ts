// How Clerk's sign-in screens look on this site. Clerk draws its own forms, so the site's colour, type and radius tokens
// (src/index.css, docs/design-system.md) are handed to it here, read from the page at the moment a form opens so light and dark
// both match. Borders and focus rings, which Clerk draws as faint shadows, are set in index.css (.clerk-embed). The forms sit inside the site's own dialog (AuthDialog.tsx), which supplies the heading and the switch between
// sign in and sign up, so Clerk's own card, heading and footer links are turned off.

/** Light theme values, used when the page has no tokens (tests, a page without the stylesheet). */
const FALLBACK: Record<string, string> = {
  '--surface': '#FFFFFF', '--surface-2': '#EEF3FA', '--line': '#D5DEEB', '--ink': '#0B1222', '--body': '#314158', '--muted': '#5B6B82',
  '--primary': '#0A255C', '--primary-hover': '#12357F', '--on-primary': '#FFFFFF', '--link': '#0070B8', '--focus': '#0070B8',
  '--success': '#047857', '--warning': '#B45309', '--danger': '#B91C1C',
  '--font-sans': '"Inter Variable", "Inter", ui-sans-serif, system-ui, sans-serif',
};

function token(name: string): string {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if (v) return v;
  } catch { /* no document */ }
  return FALLBACK[name];
}

/** Clerk Core 3 appearance variables taken from the site's tokens. */
export function clerkVariables() {
  return {
    colorPrimary: token('--primary'),
    colorPrimaryForeground: token('--on-primary'),
    colorForeground: token('--ink'),
    colorMutedForeground: token('--muted'),
    colorMuted: token('--surface-2'),
    colorBackground: token('--surface'),
    colorInput: token('--surface'),
    colorInputForeground: token('--ink'),
    colorNeutral: token('--ink'),
    colorBorder: token('--line'),
    colorRing: 'rgb(56 189 248 / 0.45)',
    colorDanger: token('--danger'),
    colorSuccess: token('--success'),
    colorWarning: token('--warning'),
    colorModalBackdrop: 'rgb(15 23 42 / 0.6)',
    fontFamily: token('--font-sans'),
    fontFamilyButtons: token('--font-sans'),
    fontSize: '0.9375rem',
    borderRadius: '0.75rem',
  };
}

const BUTTON_TEXT = { textTransform: 'none', letterSpacing: 'normal', fontSize: '0.875rem', fontWeight: 500 } as const;
/** The site's buttons are flat: no Clerk gloss, inner shadow or arrow. */
const FLAT_PRIMARY = { ...BUTTON_TEXT, backgroundImage: 'none', boxShadow: 'none', '&::after': { display: 'none' }, '&:hover': { backgroundColor: token('--primary-hover') } };

/** For Clerk's own windows (the account window opened from Settings): the site's colours and type, Clerk's layout. */
export function clerkAppearance() {
  return {
    variables: clerkVariables(),
    options: { socialButtonsVariant: 'blockButton', logoPlacement: 'none' },
    elements: {
      formButtonPrimary: FLAT_PRIMARY,
      buttonArrowIcon: { display: 'none' },
      modalBackdrop: { backdropFilter: 'blur(2px)' },
    },
  };
}

/** For the sign-in and sign-up forms placed inside the site's dialog: no card, heading or footer links of Clerk's own. */
export function embeddedClerkAppearance() {
  const base = clerkAppearance();
  const field = { minHeight: '48px', fontSize: '1rem', paddingInline: '1rem' };
  return {
    ...base,
    elements: {
      ...base.elements,
      rootBox: { width: '100%' },
      cardBox: { width: '100%', maxWidth: 'none', boxShadow: 'none', border: 'none', borderRadius: 0, background: 'transparent', overflow: 'visible' },
      card: { boxShadow: 'none', border: 'none', borderRadius: 0, background: 'transparent', padding: 0, gap: '1.25rem' },
      header: { display: 'none' },
      footer: { background: 'transparent', padding: 0, marginTop: '0.5rem', '& > div:first-of-type': { borderTop: 'none' } },
      footerAction: { display: 'none' },
      socialButtonsBlockButton: { minHeight: '44px' },
      socialButtonsBlockButtonText: { fontWeight: 500, fontSize: '0.875rem' },
      dividerText: { color: token('--muted') },
      formFieldLabel: { fontWeight: 500, fontSize: '0.875rem', color: token('--body') },
      formFieldInput: field,
      dividerLine: { backgroundColor: token('--line') },
      otpCodeFieldInput: { minHeight: '48px' },
      formButtonPrimary: { ...FLAT_PRIMARY, minHeight: '48px' },
      formFieldAction: { color: token('--link'), fontWeight: 500 },
      identityPreviewEditButton: { color: token('--link') },
      alert: { borderRadius: '0.75rem' },
    },
  };
}
