// "Run on": which Modal account does the work of the next job (outline, script, review, video, translation). The choice is kept in this browser and
// shared by every picker on screen; the screens that start a job add `modalAccountBody()` to what they send. "" means any account.
const KEY = 'spotclm_modal_account';
const EVENT = 'spotclm-modal-account';
export const MODAL_ACCOUNT_EVENT = EVENT;
export interface ModalAccountOption { id: string; label: string }

export const getModalAccount = (): string => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export const setModalAccount = (id: string) => {
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* storage unavailable: the choice lasts until reload */ }
  window.dispatchEvent(new Event(EVENT));
};
/** What a request that starts a job adds to its body. Nothing when "any account" is chosen. */
export const modalAccountBody = (): { account?: string } => { const a = getModalAccount(); return a ? { account: a } : {}; };

