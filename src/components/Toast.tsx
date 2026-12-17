import { Toaster as SonnerToaster } from 'sonner';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useTheme } from '../hooks/useTheme';

/** How long a toast stays: long enough to read one sentence, short enough not to pile up. */
export const TOAST_MS = 4000;

/**
 * Bottom centre on phones (clear of the tab bar), bottom right from 768 px. Sonner announces each toast in an aria-live="polite"
 * region, so a screen reader reads it without interrupting. Colours come from the theme tokens, so a toast is a surface in both modes.
 */
export function Toast() {
  const wide = useMediaQuery('(min-width: 768px)');
  const { theme } = useTheme();
  return (
    <SonnerToaster
      position={wide ? 'bottom-right' : 'bottom-center'}
      duration={TOAST_MS}
      theme={theme}
      offset={wide ? 24 : { bottom: 84, left: 12, right: 12 }}
      toastOptions={{
        unstyled: false,
        classNames: {
          toast: '!rounded-card !border !border-line !bg-raised !text-ink !shadow-floating',
          title: '!text-sm !font-medium !text-ink',
          description: '!text-xs !text-muted',
          success: '!text-success',
          error: '!text-danger',
          warning: '!text-warning',
          info: '!text-link',
        },
      }}
    />
  );
}
