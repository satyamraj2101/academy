import { describe, it, expect, vi } from 'vitest';
import { cleanAccount, modalAccounts, kickAll, claimAccountFor, claimTypesFor, COLAB_ACCOUNT, COLAB_JOB_TYPES, COLAB_ONLY } from '../../functions/api/admin/academy/_videoEdit';
import { colabNote, moveIds, MAX_MOVE } from '../../functions/api/admin/academy/_colab';

// Spec C6 to C8: a job can be sent to Google Colab. It waits in the same queue, is never taken or woken by Modal, and is run by the
// Colab notebook (colab/academy_batch.ipynb) while the admin has it open.
const env = {
  MODAL_JOBS_URL: 'https://satyamraj620--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN: 'a',
  MODAL_JOBS_URL_2: 'https://colab--academy-video-web.modal.run/kick', MODAL_JOBS_TOKEN_2: 'b',   // a workspace named "colab" is never a Modal choice
};

describe('Run on: Google Colab', () => {
  it('"colab" is reserved: never listed as a Modal account', () => {
    expect(modalAccounts(env).map(a => a.id)).toEqual(['satyamraj620']);
  });

  it('keeps Colab for scripts, reviews and videos, and sends anything else to Modal', () => {
    expect(COLAB_JOB_TYPES).toEqual(['lesson_script_write', 'lesson_script_review', 'lesson_video_render']);
    expect(cleanAccount(env, 'colab', ['lesson_script_write', 'lesson_video_render'])).toEqual({ account: COLAB_ACCOUNT });
    expect(cleanAccount(env, ' Colab ', ['lesson_video_render'])).toEqual({ account: COLAB_ACCOUNT });
    expect(cleanAccount(env, 'colab', ['course_from_prompt'])).toEqual({ account: '' });
    expect(cleanAccount(env, 'colab', ['lesson_script_write', 'lesson_script_translate'])).toEqual({ account: '' });
    expect(cleanAccount(env, 'colab')).toEqual({ account: '' });            // a screen that does not say what it starts goes to Modal
    expect(cleanAccount({}, 'colab', ['lesson_script_write'])).toEqual({ account: COLAB_ACCOUNT });   // works with no Modal account set up
  });

  it('never wakes Modal for a Colab job', () => {
    const waitUntil = vi.fn();
    expect(kickAll(env, waitUntil, COLAB_ACCOUNT)).toBe(0);
    expect(waitUntil).not.toHaveBeenCalled();
  });

  it('a Colab-only service key claims only Colab jobs of the kinds Colab does, whatever it sends', () => {
    const colabKey = ['academy', COLAB_ONLY];
    expect(claimAccountFor(colabKey, 'satyamraj620')).toBe(COLAB_ACCOUNT);
    expect(claimAccountFor(colabKey, undefined)).toBe(COLAB_ACCOUNT);
    expect(claimTypesFor(colabKey, ['course_from_prompt'])).toEqual([...COLAB_JOB_TYPES]);
    expect(claimTypesFor(colabKey, undefined)).toEqual([...COLAB_JOB_TYPES]);
    expect(claimTypesFor(colabKey, ['lesson_video_render', 'course_from_prompt'])).toEqual(['lesson_video_render']);
  });

  it('a Modal worker key is unchanged', () => {
    expect(claimAccountFor(['academy'], 'SatyamRaj620')).toBe('satyamraj620');
    expect(claimAccountFor(['academy'], undefined)).toBe('');
    expect(claimTypesFor(['academy'], ['course_from_prompt'])).toEqual(['course_from_prompt']);
    expect(claimTypesFor(['academy'], undefined)).toEqual([]);
  });
});

describe('the Colab waiting list', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  it('says nothing when nothing waits', () => {
    expect(colabNote({ waiting: 0, running: 0, oldest: null, byType: {} }, now)).toBeNull();
  });
  it('counts what waits and what runs', () => {
    expect(colabNote({ waiting: 3, running: 1, oldest: '2026-12-18T06:00:00Z', byType: {} }, now))
      .toEqual({ text: '3 jobs waiting for the Colab notebook, 1 running in Colab now.', stale: false });
    expect(colabNote({ waiting: 1, running: 0, oldest: '2026-12-18T11:00:00Z', byType: {} }, now)?.text).toBe('1 job waiting for the Colab notebook.');
  });
  it('warns after a day without the notebook', () => {
    const n = colabNote({ waiting: 2, running: 0, oldest: '2026-12-16T11:00:00Z', byType: {} }, now)!;
    expect(n.stale).toBe(true);
    expect(n.text).toMatch(/waited 2 days: open the notebook, or move them to Modal/);
  });
  it('moves every waiting job, or only real ids', () => {
    expect(moveIds(undefined)).toBeNull();
    expect(moveIds('all')).toEqual([]);
    expect(moveIds(['a', 'a', "b'; drop", 7, 'c-1'])).toEqual(['a', 'c-1']);
    expect(moveIds(Array.from({ length: 500 }, (_, i) => `j${i}`))).toHaveLength(MAX_MOVE);
  });
});
