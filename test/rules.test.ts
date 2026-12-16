import { describe, expect, it } from 'vitest';
import { MAX_LEVEL, maxScore, validateSubmission } from '../src/rules';

const valid = { initials: 'ABC', score: 100, level: 3 };

describe('maxScore', () => {
  it('counts every cleared level and all but one invader of the last', () => {
    expect(maxScore(1)).toBe(40); // 4 of 5 invaders at 10
    expect(maxScore(2)).toBe(50 + 9 * 20); // level 1 cleared (5 x 10), then 9 of 10 at 20
    expect(maxScore(3)).toBe(50 + 200 + 14 * 30);
  });
});

describe('validateSubmission', () => {
  it('uppercases the initials', () => {
    expect(validateSubmission({ ...valid, initials: 'aBc' })).toEqual({
      ok: true,
      value: { initials: 'ABC', score: 100, level: 3 },
    });
  });

  it('accepts the highest score the level allows and rejects one point more', () => {
    expect(validateSubmission({ ...valid, level: 3, score: maxScore(3) }).ok).toBe(true);
    expect(validateSubmission({ ...valid, level: 3, score: maxScore(3) + 10 }).ok).toBe(false);
  });

  it('accepts the top level and rejects the one above it', () => {
    expect(validateSubmission({ ...valid, level: MAX_LEVEL, score: 10 }).ok).toBe(true);
    expect(validateSubmission({ ...valid, level: MAX_LEVEL + 1 }).ok).toBe(false);
  });

  it.each([
    ['two letters', { initials: 'AB' }],
    ['four letters', { initials: 'ABCD' }],
    ['a digit', { initials: 'AB1' }],
    ['a space', { initials: 'A B' }],
    ['a trailing newline', { initials: 'ABC\n' }],
    ['a non-ASCII letter', { initials: 'ABÉ' }],
    ['an emoji', { initials: 'A😀' }],
    ['a number', { initials: 123 }],
    ['an array', { initials: ['A', 'B', 'C'] }],
    ['missing initials', { initials: undefined }],
    ['score zero', { score: 0 }],
    ['a negative score', { score: -10 }],
    ['a fractional score', { score: 10.5 }],
    ['a score that is not a multiple of 10', { score: 15 }],
    ['a numeric string score', { score: '100' }],
    ['NaN', { score: Number.NaN }],
    ['Infinity', { score: Number.POSITIVE_INFINITY }],
    ['an unsafe integer', { score: Number.MAX_SAFE_INTEGER + 1 }],
    ['a score above the level maximum', { score: 4000 }],
    ['level zero', { level: 0 }],
    ['a fractional level', { level: 1.5 }],
    ['a string level', { level: '3' }],
    ['missing level', { level: undefined }],
    ['an extra field', { name: 'x' }],
  ])('rejects %s', (_label, patch) => {
    expect(validateSubmission({ ...valid, ...patch }).ok).toBe(false);
  });

  it.each([null, 'ABC', 42, [valid], undefined])('rejects a body that is not an object: %j', body => {
    expect(validateSubmission(body).ok).toBe(false);
  });
});
