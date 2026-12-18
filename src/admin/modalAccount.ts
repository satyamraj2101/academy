// "Run on": which Modal account does the work of the next job (outline, script, review, video, translation). The choice is kept in this browser and
// shared by every picker on screen; the screens that start a job add `modalAccountBody()` to what they send. "" means any account.
const KEY = 'spotclm_modal_account';
const EVENT = 'spotclm-modal-account';
export const MODAL_ACCOUNT_EVENT = EVENT;
export interface ModalAccountOption { id: string; label: string }
/** The reserved choice "Google Colab": the job waits for the Colab notebook, which the admin opens by hand (spec C6 to C8). Only scripts, reviews and videos can run there. */
export const COLAB_CHOICE = 'colab';

export const getModalAccount = (): string => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };
export const setModalAccount = (id: string) => {
  try { if (id) localStorage.setItem(KEY, id); else localStorage.removeItem(KEY); } catch { /* storage unavailable: the choice lasts until reload */ }
  window.dispatchEvent(new Event(EVENT));
};
/** What a request that starts a job adds to its body. Nothing when "any account" is chosen. */
export const modalAccountBody = (): { account?: string } => { const a = getModalAccount(); return a ? { account: a } : {}; };

/** True when the next script, review or video waits for the Colab notebook: the screens that start one say so instead of "a few minutes". */
export const onColab = (): boolean => getModalAccount() === COLAB_CHOICE;
export const COLAB_WAIT = 'It waits until you open the Colab notebook and run it.';
