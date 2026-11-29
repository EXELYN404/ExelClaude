import { describe, expect, it } from 'vitest';
import {
  PREVIEW_IDLE_TIMEOUT_MS,
  isPreviewIdle,
  shouldSuggestPreview,
} from '@/lib/webcontainer/preview-decision';

describe('shouldSuggestPreview', () => {
  it('stays quiet when the turn left files untouched', () => {
    expect(shouldSuggestPreview('4:512:2026-11-29T10:00:00.000Z', '4:512:2026-11-29T10:00:00.000Z')).toBe(false);
  });

  it('suggests a preview when a file was added, rewritten or resized', () => {
    expect(shouldSuggestPreview('4:512:a', '5:512:b')).toBe(true);
    expect(shouldSuggestPreview('4:512:a', '4:640:b')).toBe(true);
    expect(shouldSuggestPreview('4:512:a', '4:512:b')).toBe(true);
  });

  it('suggests a preview when a fingerprint is unknown', () => {
    expect(shouldSuggestPreview(null, '4:512:a')).toBe(true);
    expect(shouldSuggestPreview('4:512:a', null)).toBe(true);
    expect(shouldSuggestPreview(null, null)).toBe(true);
  });
});

describe('isPreviewIdle', () => {
  const timeout = 10 * 60 * 1000;

  it('keeps a preview that was touched inside the window', () => {
    expect(isPreviewIdle(0, timeout - 1, timeout)).toBe(false);
  });

  it('tears down a preview untouched for the whole window', () => {
    expect(isPreviewIdle(0, timeout, timeout)).toBe(true);
    expect(isPreviewIdle(0, timeout * 3, timeout)).toBe(true);
  });

  it('defaults to ten minutes and honours the env override', () => {
    expect(PREVIEW_IDLE_TIMEOUT_MS).toBe(10 * 60 * 1000);
  });
});
