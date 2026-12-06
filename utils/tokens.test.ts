import { describe, it, expect } from 'vitest';
import { approxTokensFromText, finalTokenTotal } from './tokens';

describe('approxTokensFromText', () => {
  it('returns 0 for empty string', () => {
    expect(approxTokensFromText('')).toBe(0);
  });

  it('returns 0 for undefined', () => {
    expect(approxTokensFromText(undefined)).toBe(0);
  });

  it('returns 0 for null', () => {
    expect(approxTokensFromText(null)).toBe(0);
  });

  it('returns correctly calculated tokens for short strings', () => {
    expect(approxTokensFromText('abcd')).toBe(1);

    expect(approxTokensFromText('abcde')).toBe(2);

    expect(approxTokensFromText('abcdefgh')).toBe(2);
  });

  it('handles strings with spaces', () => {
    expect(approxTokensFromText('hello world')).toBe(3);
  });

  it('handles strings with special characters', () => {
    expect(approxTokensFromText('hello\nworld')).toBe(3);
  });
});

describe('finalTokenTotal', () => {
  it('returns usageTotal if provided and > 0', () => {
    expect(finalTokenTotal({ usageTotal: 10, usageIn: 5, usageOut: 5 })).toBe(10);
    expect(finalTokenTotal({ usageTotal: 15 })).toBe(15);
  });

  it('returns sum of usageIn and usageOut if usageTotal is missing or 0', () => {
    expect(finalTokenTotal({ usageIn: 5, usageOut: 7 })).toBe(12);
    expect(finalTokenTotal({ usageTotal: 0, usageIn: 5, usageOut: 7 })).toBe(12);
  });

  it('handles missing usageIn or usageOut', () => {
    expect(finalTokenTotal({ usageIn: 5 })).toBe(5);
    expect(finalTokenTotal({ usageOut: 7 })).toBe(7);
  });

  it('falls back to approxTokensFromText if no usage provided', () => {
    expect(finalTokenTotal({ prompt: 'hello', generated: 'world' })).toBe(4);
  });

  it('handles missing prompt or generated', () => {
    expect(finalTokenTotal({ prompt: 'hello' })).toBe(2);
    expect(finalTokenTotal({ generated: 'world' })).toBe(2);
    expect(finalTokenTotal({})).toBe(0);
  });
});
