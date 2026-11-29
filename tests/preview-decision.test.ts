import { describe, expect, it } from 'vitest';
import { shouldBootPreview } from '@/lib/webcontainer/preview-decision';

describe('shouldBootPreview', () => {
  it('skips the boot when the turn left files untouched', () => {
    expect(shouldBootPreview('4:512:2026-11-29T10:00:00.000Z', '4:512:2026-11-29T10:00:00.000Z')).toBe(false);
  });

  it('boots when a file was added, rewritten or resized', () => {
    expect(shouldBootPreview('4:512:a', '5:512:b')).toBe(true);
    expect(shouldBootPreview('4:512:a', '4:640:b')).toBe(true);
    expect(shouldBootPreview('4:512:a', '4:512:b')).toBe(true);
  });

  it('boots when the baseline or the current fingerprint is unknown', () => {
    expect(shouldBootPreview(null, '4:512:a')).toBe(true);
    expect(shouldBootPreview('4:512:a', null)).toBe(true);
    expect(shouldBootPreview(null, null)).toBe(true);
  });
});
