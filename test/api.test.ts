import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index';
import type { ScoreEntry } from '../src/store';

const URL_ = 'https://api.test/scores';
const GAME = 'https://austin-rt.github.io';

let ipCounter = 0;
// Each test request gets its own address unless it says otherwise, so the rate limiter never interferes.
const freshIp = () => `203.0.113.${++ipCounter}`;

const call = (path: string, init: RequestInit & { ip?: string } = {}) => {
  const { ip = freshIp(), ...rest } = init;
  const headers = new Headers(rest.headers);
  headers.set('CF-Connecting-IP', ip);
  return worker.fetch(new Request(`https://api.test${path}`, { ...rest, headers }), env);
};

const post = (body: unknown, extra: RequestInit & { ip?: string } = {}) =>
  call('/scores', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(extra.headers as Record<string, string>) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    ip: extra.ip,
  });

const submit = (initials: string, score: number, level = 5) => post({ initials, score, level });
const board = async (): Promise<ScoreEntry[]> => ((await (await call('/scores')).json()) as { scores: ScoreEntry[] }).scores;
const rowCount = async () => (await env.DB.prepare('SELECT COUNT(*) AS n FROM scores').first<{ n: number }>())!.n;

beforeEach(async () => {
  await env.DB.exec('DELETE FROM scores');
});

describe('GET /scores', () => {
  it('returns an empty board', async () => {
    const res = await call('/scores');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ scores: [] });
  });

  it('returns initials and score only, highest first', async () => {
    await submit('AAA', 100);
    await submit('BBB', 300);
    await submit('CCC', 200);
    expect(await board()).toEqual([
      { initials: 'BBB', score: 300 },
      { initials: 'CCC', score: 200 },
      { initials: 'AAA', score: 100 },
    ]);
  });
});

describe('POST /scores', () => {
  it('stores the score with uppercased initials and returns the board and rank', async () => {
    await submit('AAA', 300);
    const res = await submit('xyz', 200);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({
      rank: 2,
      scores: [
        { initials: 'AAA', score: 300 },
        { initials: 'XYZ', score: 200 },
      ],
    });
  });

  it.each([
    ['initials with a digit', { initials: 'AB1', score: 100, level: 5 }],
    ['two initials', { initials: 'AB', score: 100, level: 5 }],
    ['a zero score', { initials: 'ABC', score: 0, level: 5 }],
    ['a score above what level 5 allows', { initials: 'ABC', score: 2710, level: 5 }],
    ['a score that is not a multiple of 10', { initials: 'ABC', score: 105, level: 5 }],
    ['a missing level', { initials: 'ABC', score: 100 }],
    ['an extra field', { initials: 'ABC', score: 100, level: 5, admin: true }],
  ])('rejects %s with 400 and stores nothing', async (_label, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.any(String) });
    expect(await rowCount()).toBe(0);
  });

  it('rejects a body that is not JSON', async () => {
    expect((await post('not json')).status).toBe(400);
    expect(await rowCount()).toBe(0);
  });

  it('rejects a body that is not an object', async () => {
    expect((await post('[1,2,3]')).status).toBe(400);
  });

  it('rejects a content type other than JSON', async () => {
    const res = await call('/scores', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ initials: 'ABC', score: 100, level: 5 }),
    });
    expect(res.status).toBe(415);
    expect(await rowCount()).toBe(0);
  });

  it('rejects an oversized body', async () => {
    const res = await post({ initials: 'ABC', score: 100, level: 5, pad: 'x'.repeat(2000) });
    expect(res.status).toBe(413);
  });
});

describe('top 20', () => {
  const fillBoard = async () => {
    // 20 scores: 100, 110, ... 290
    for (let i = 0; i < 20; i++) {
      expect((await submit('AAA', 100 + i * 10, 20)).status).toBe(201);
    }
  };

  it('keeps 20 entries when more scores arrive', async () => {
    await fillBoard();
    expect(await rowCount()).toBe(20);
    const res = await submit('NEW', 500, 20);
    expect(res.status).toBe(201);
    expect(await rowCount()).toBe(20);
    const scores = await board();
    expect(scores[0]).toEqual({ initials: 'NEW', score: 500 });
    expect(scores).toHaveLength(20);
    expect(scores.at(-1)!.score).toBe(110); // the old lowest, 100, is gone
  });

  it('turns away a score below the 20th without changing the board', async () => {
    await fillBoard();
    const before = await board();
    const res = await submit('LOW', 50, 20);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { rank: number | null }).rank).toBeNull();
    expect(await board()).toEqual(before);
  });

  it('keeps the earlier entry when a score ties the 20th', async () => {
    await fillBoard();
    const res = await submit('TIE', 100, 20);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { rank: number | null }).rank).toBeNull();
    expect((await board()).some(entry => entry.initials === 'TIE')).toBe(false);
  });

  it('ranks a tie below the earlier entry with the same score', async () => {
    await submit('AAA', 200);
    const res = await submit('BBB', 200);
    expect(((await res.json()) as { rank: number }).rank).toBe(2);
  });

  it('refuses a malformed row even if it reaches the database', async () => {
    await expect(env.DB.prepare("INSERT INTO scores (initials, score) VALUES ('ab1', 10)").run()).rejects.toThrow();
    await expect(env.DB.prepare("INSERT INTO scores (initials, score) VALUES ('ABC', 0)").run()).rejects.toThrow();
  });
});

describe('rate limit', () => {
  it('allows 5 submissions a minute from one address, then answers 429', async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      expect((await post({ initials: 'ABC', score: 100, level: 5 }, { ip })).status).toBe(201);
    }
    const res = await post({ initials: 'ABC', score: 100, level: 5 }, { ip });
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(await rowCount()).toBe(5);
  });

  it('counts rejected submissions too', async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) {
      expect((await post({ initials: 'no', score: 1, level: 1 }, { ip })).status).toBe(400);
    }
    expect((await post({ initials: 'ABC', score: 100, level: 5 }, { ip })).status).toBe(429);
  });

  it('limits each address on its own', async () => {
    const busy = freshIp();
    for (let i = 0; i < 6; i++) {
      await post({ initials: 'ABC', score: 100, level: 5 }, { ip: busy });
    }
    expect((await post({ initials: 'ABC', score: 100, level: 5 }, { ip: freshIp() })).status).toBe(201);
  });

  it('limits reads at 60 a minute', async () => {
    const ip = freshIp();
    for (let i = 0; i < 60; i++) {
      expect((await call('/scores', { ip })).status).toBe(200);
    }
    expect((await call('/scores', { ip })).status).toBe(429);
  });
});

describe('CORS and routing', () => {
  it('allows the game on GitHub Pages', async () => {
    const res = await call('/scores', { headers: { Origin: GAME } });
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(GAME);
    expect(res.headers.get('Vary')).toBe('Origin');
  });

  it.each(['http://localhost:3000', 'http://localhost', 'http://127.0.0.1:5500'])('allows %s', async origin => {
    const res = await call('/scores', { headers: { Origin: origin } });
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin);
  });

  it.each([
    'https://evil.example',
    'http://austin-rt.github.io',
    'https://austin-rt.github.io.evil.example',
    'https://localhost:3000',
    'http://localhost.evil.example',
  ])('refuses %s, reads and writes both', async origin => {
    expect((await call('/scores', { headers: { Origin: origin } })).status).toBe(403);
    const res = await post({ initials: 'ABC', score: 100, level: 5 }, { headers: { Origin: origin } });
    expect(res.status).toBe(403);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(await rowCount()).toBe(0);
  });

  it('answers a preflight from the game and refuses one from elsewhere', async () => {
    const ok = await call('/scores', { method: 'OPTIONS', headers: { Origin: GAME } });
    expect(ok.status).toBe(204);
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(GAME);
    expect(ok.headers.get('Access-Control-Allow-Methods')).toBe('GET, POST, OPTIONS');
    expect(ok.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type');
    const bad = await call('/scores', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
    expect(bad.status).toBe(403);
  });

  it('answers the root URL with a status page so opening the API in a browser shows it is up', async () => {
    const res = await call('/');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      service: 'block-invaders-api',
      status: 'ok',
      scores: '/scores',
      game: 'https://austin-rt.github.io/blockinvaders/',
    });
    expect((await call('/', { method: 'HEAD' })).status).toBe(200);
  });

  it('answers the favicon request a browser makes with no content', async () => {
    expect((await call('/favicon.ico')).status).toBe(204);
  });

  it('answers 404 for other paths and 405 for other methods', async () => {
    expect((await call('/nope')).status).toBe(404);
    expect((await call('/scores', { method: 'DELETE' })).status).toBe(405);
    expect((await call('/scores', { method: 'PUT' })).status).toBe(405);
  });
});
