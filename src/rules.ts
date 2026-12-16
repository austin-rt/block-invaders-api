export const TOP_N = 20;

// The game freezes before level 12 (it needs 60 unique spots on a 59-spot grid), so 20 leaves headroom.
export const MAX_LEVEL = 20;

const INVADERS_PER_LEVEL = 5;
const POINTS_PER_LEVEL = 10;

// Level L holds 5L invaders worth 10L each. A game over at level N means levels 1 to N-1 were cleared
// and at most 5N-1 invaders of level N were shot.
export const maxScore = (level: number): number => {
  let total = 0;
  for (let l = 1; l < level; l++) {
    total += INVADERS_PER_LEVEL * l * POINTS_PER_LEVEL * l;
  }
  return total + (INVADERS_PER_LEVEL * level - 1) * POINTS_PER_LEVEL * level;
};

export interface Submission {
  initials: string;
  score: number;
  level: number;
}

export type Validation = { ok: true; value: Submission } | { ok: false; error: string };

const KEYS = ['initials', 'score', 'level'];

export const validateSubmission = (body: unknown): Validation => {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, error: 'Body must be a JSON object' };
  }
  const record = body as Record<string, unknown>;
  if (Object.keys(record).some(key => !KEYS.includes(key))) {
    return { ok: false, error: 'Only initials, score and level are accepted' };
  }

  const { initials, score, level } = record;
  if (typeof initials !== 'string' || !/^[A-Za-z]{3}$/.test(initials)) {
    return { ok: false, error: 'initials must be exactly three letters A to Z' };
  }
  if (typeof level !== 'number' || !Number.isInteger(level) || level < 1 || level > MAX_LEVEL) {
    return { ok: false, error: `level must be a whole number from 1 to ${MAX_LEVEL}` };
  }
  if (typeof score !== 'number' || !Number.isSafeInteger(score) || score < 1) {
    return { ok: false, error: 'score must be a positive whole number' };
  }
  if (score % POINTS_PER_LEVEL !== 0 || score > maxScore(level)) {
    return { ok: false, error: `score is not possible at level ${level}` };
  }
  return { ok: true, value: { initials: initials.toUpperCase(), score, level } };
};
