import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';

const STORAGE_KEY = 'spotclm_cookie_consent';

export type CookieConsentValue = 'accepted' | 'declined' | null;

export function getStoredCookieConsent(): CookieConsentValue {
  if (typeof window === 'undefined') return null;
  const v = window.localStorage.getItem(STORAGE_KEY);
  return v === 'accepted' || v === 'declined' ? v : null;
}

interface CookieConsentProps {
  onDecision: (value: 'accepted' | 'declined') => void;
}

export function CookieConsentBanner({ onDecision }: CookieConsentProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const existing = getStoredCookieConsent();
    if (!existing) {
      setVisible(true);
    }
  }, []);

  const decide = (value: 'accepted' | 'declined') => {
    window.localStorage.setItem(STORAGE_KEY, value);
    onDecision(value);
    setVisible(false);
  };

  // The banner is fixed over the page, so while it is open the footer gets extra bottom space (see .cookie-banner-open in index.css)
  // and its Help links can still be scrolled out from under it.
  useEffect(() => {
    document.body.classList.toggle('cookie-banner-open', visible);
    return () => document.body.classList.remove('cookie-banner-open');
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="region" aria-label="Cookies"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40 }}
          transition={{ duration: 0.4 }}
          className="fixed bottom-[76px] left-3 right-3 z-[70] md:bottom-6 md:left-auto md:right-6 md:max-w-sm"
        >
          <div className="rounded-card border border-line bg-raised p-4 shadow-floating">
            <p className="text-sm font-medium text-ink">We use a few cookies</p>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Essential ones keep the site working. Live chat (Tawk.to) only loads if you accept.{' '}
              <a href="/privacy-policy" className="text-link underline underline-offset-2 hover:no-underline">Privacy policy</a>
            </p>
            <div className="mt-3 flex gap-2">
              <button onClick={() => decide('accepted')} className="min-h-[44px] flex-1 cursor-pointer rounded-control bg-primary text-sm font-medium text-on-primary transition-colors hover:bg-primary-hover">
                Accept
              </button>
              <button onClick={() => decide('declined')} className="min-h-[44px] flex-1 cursor-pointer rounded-control border border-strong text-sm font-medium text-ink transition-colors hover:bg-surface-2">
                Necessary only
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
