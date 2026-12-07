import { describe, it, expect } from 'vitest';
import { approxTokensFromText, finalTokenTotal } from './tokens';

describe('approxTokensFromText', () => {
  it('returns 0 for empty string', () => {
    expect(approxTokensFromText('')).toBe(0);
  });

  it('returns correctly calculated tokens for short strings', () => {
    expect(approxTokensFromText('abcd')).toBe(1);

    expect(approxTokensFromText('abcde')).toBe(2);

    expect(approxTokensFromText('abcdefgh')).toBe(2);
  });
});

describe('finalTokenTotal', () => {
  it('falls back to approxTokensFromText if no usage provided', () => {
    expect(finalTokenTotal({ prompt: 'hello', generated: 'world' })).toBe(4);
  });
});
