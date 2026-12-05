import { describe, it, expect } from 'vitest';
import { errorText, STATUS_LABEL, TONE_CLASS, mmss } from '../admin/components/builder/videoWorkflowApi';
import { DRAFT_STATUS } from '../../functions/api/admin/academy/_videoWorkflow';

describe('video workflow screens: shared helpers', () => {
  it('shows only the sentence from a server error', () => {
    expect(errorText(new Error('{"error":"Answer the required course questions first."}'))).toBe('Answer the required course questions first.');
    expect(errorText(new Error('plain text problem'))).toBe('plain text problem');
    expect(errorText(new Error(''), 'fallback')).toBe('fallback');
    expect(errorText(undefined)).toMatch(/try again/i);
  });

  it('has a plain label and a colour for every state a draft can be in', () => {
    for (const s of [...DRAFT_STATUS, 'none'] as const) {
      expect(STATUS_LABEL[s], s).toBeTruthy();
      expect(TONE_CLASS[STATUS_LABEL[s].tone]).toBeTruthy();
    }
  });

  it('formats a moment in the video as minutes and seconds', () => {
    expect(mmss(130)).toBe('2:10');
    expect(mmss(5)).toBe('0:05');
    expect(mmss(null)).toBe('');
  });
});
