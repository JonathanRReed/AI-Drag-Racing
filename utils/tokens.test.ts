import { describe, it, expect } from 'vitest';
import { approxTokensFromText, finalTokenTotal } from './tokens';

describe('approxTokensFromText', () => {
  it('returns 0 for empty string', () => {
    expect(approxTokensFromText('')).toBe(0);
  });

  it('returns correctly calculated tokens for short strings', () => {
    // Math.ceil(4 / 4) = 1
    expect(approxTokensFromText('abcd')).toBe(1);

    // Math.ceil(5 / 4) = 2
    expect(approxTokensFromText('abcde')).toBe(2);

    // Math.ceil(8 / 4) = 2
    expect(approxTokensFromText('abcdefgh')).toBe(2);
  });
});

describe('finalTokenTotal', () => {
  it('falls back to approxTokensFromText if no usage provided', () => {
    // approxTokensFromText('hello') = 2
    // approxTokensFromText('world') = 2
    expect(finalTokenTotal({ prompt: 'hello', generated: 'world' })).toBe(4);
  });
});
