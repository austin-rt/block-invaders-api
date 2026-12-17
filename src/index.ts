import { validateSubmission } from './rules';
import { addScore, getTop } from './store';

export interface Env {
  DB: D1Database;
  SUBMIT_LIMITER: RateLimit;
  READ_LIMITER: RateLimit;
}

const GAME_ORIGIN = 'https://austin-rt.github.io';
const GAME_URL = `${GAME_ORIGIN}/blockinvaders/`;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_BODY_BYTES = 1024;

const isAllowedOrigin = (origin: string): boolean => origin === GAME_ORIGIN || LOCAL_ORIGIN.test(origin);

const json = (data: unknown, status: number, origin: string | null, extra: HeadersInit = {}): Response => {
  const headers = new Headers(extra);
  headers.set('Cache-Control', 'no-store');
  headers.set('Vary', 'Origin');
  if (origin) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  return Response.json(data, { status, headers });
};

const handleGet = async (env: Env, origin: string | null, ip: string): Promise<Response> => {
  if (!(await env.READ_LIMITER.limit({ key: ip })).success) {
    return json({ error: 'Too many requests' }, 429, origin, { 'Retry-After': '60' });
  }
  return json({ scores: await getTop(env.DB) }, 200, origin);
};

const handlePost = async (request: Request, env: Env, origin: string | null, ip: string): Promise<Response> => {
  if (!(await env.SUBMIT_LIMITER.limit({ key: ip })).success) {
    return json({ error: 'Too many requests' }, 429, origin, { 'Retry-After': '60' });
  }
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    return json({ error: 'Content-Type must be application/json' }, 415, origin);
  }

  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return json({ error: 'Body too large' }, 413, origin);
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Body must be valid JSON' }, 400, origin);
  }

  const result = validateSubmission(body);
  if (!result.ok) {
    return json({ error: result.error }, 400, origin);
  }
  const { initials, score } = result.value;
  const board = await addScore(env.DB, initials, score);
  return json(board, board.rank === null ? 200 : 201, origin);
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('Origin');
    if (origin !== null && !isAllowedOrigin(origin)) {
      return json({ error: 'Origin not allowed' }, 403, null);
    }

    const { pathname } = new URL(request.url);
    if (pathname === '/' && (request.method === 'GET' || request.method === 'HEAD')) {
      return json({ service: 'block-invaders-api', status: 'ok', scores: '/scores', game: GAME_URL }, 200, origin);
    }
    if (pathname === '/favicon.ico') {
      return new Response(null, { status: 204 });
    }
    if (pathname !== '/scores') {
      return json({ error: 'Not found' }, 404, origin);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...(origin ? { 'Access-Control-Allow-Origin': origin } : {}),
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        },
      });
    }

    const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
    if (request.method === 'GET') {
      return handleGet(env, origin, ip);
    }
    if (request.method === 'POST') {
      return handlePost(request, env, origin, ip);
    }
    return json({ error: 'Method not allowed' }, 405, origin, { Allow: 'GET, POST, OPTIONS' });
  },
} satisfies ExportedHandler<Env>;
