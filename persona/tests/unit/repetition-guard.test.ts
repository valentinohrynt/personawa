import { describe, expect, it } from 'vitest';
import { isNearDuplicateReply, textSimilarity } from '@persona/shared';

describe('reply repetition guard', () => {
  it('flags a repeated apology template as a near duplicate', () => {
    const previous = ['eh sorry baru buka wa wkwk, oke gapapa santai'];
    expect(isNearDuplicateReply('sorry baru buka wa wkwk, oke santai aja', previous)).toBe(true);
  });

  it('allows a genuinely different answer', () => {
    const previous = ['eh sorry baru buka wa wkwk, oke gapapa santai'];
    expect(isNearDuplicateReply('aku di solo sekarang, kamu?', previous)).toBe(false);
  });

  it('scores identical text as 1 and unrelated text near 0', () => {
    expect(textSimilarity('oke sip', 'oke sip')).toBe(1);
    expect(textSimilarity('kon ndek endi saiki', 'link shopee tadi')).toBe(0);
  });

  it('does not flag when there is no history', () => {
    expect(isNearDuplicateReply('halo', [])).toBe(false);
  });
});
