# Block Invaders API

The leaderboard for [Block Invaders](https://austin-rt.github.io/blockinvaders/). A Cloudflare Worker with a D1
database, on the free plan: no always-on server and nothing that bills.

Live at `https://block-invaders-api.claude-reviews-timer.workers.dev`.

## Endpoints

| Method | Path       | Does                                                                                       |
| ------ | ---------- | ------------------------------------------------------------------------------------------ |
| GET    | `/`        | `{ "service": "block-invaders-api", "status": "ok", ... }`, so the bare URL shows the API is up |
| GET    | `/scores`  | `{ "scores": [{ "initials": "ABC", "score": 1230 }, ...] }`, highest first, at most 20      |
| POST   | `/scores`  | Body `{ "initials": "ABC", "score": 1230, "level": 5 }`. Answers `{ scores, rank }`          |
| OPTIONS | `/scores` | CORS preflight                                                                             |

POST answers `201` when the score made the board (`rank` is 1 to 20), `200` with `rank: null` when it did not,
`400` for a body that fails validation, `413` over 1 KB, `415` for a content type other than JSON, `429` when rate
limited and `403` for a browser origin that is not allowed.

## Rules the server enforces

The browser is not trusted. Every rule is checked in `src/rules.ts`, and the table has `CHECK` constraints behind it.

- `initials`: exactly three letters A to Z, any case, stored uppercase.
- `level`: a whole number from 1 to 20. The game freezes before level 12, so 20 leaves headroom.
- `score`: a positive whole number, a multiple of 10, and at most what `level` allows. Level L has 5L invaders worth
  10L each, so a game over at level N has at most the sum of 50L² for the levels below N plus (5N - 1) x 10N.
- Only `initials`, `score` and `level` are accepted.
- Only the top 20 are kept. A score that ties the 20th does not displace it.
- 5 submissions and 60 reads a minute per IP, with Cloudflare's rate limiting binding (`wrangler.jsonc`).
- CORS: `https://austin-rt.github.io`, and `http://localhost` or `http://127.0.0.1` on any port. Any other browser
  origin gets `403`. Requests with no `Origin` header (curl) still pass, because the rules above are what protect the board.

## Develop

```sh
npm install
npm test            # vitest in the Workers runtime, with a real D1 and the rate limiter
npm run typecheck
npm run db:migrate:local && npm run dev   # http://localhost:8787
```

Point a locally served game at it with `play.html?api=http://localhost:8787`.

## Deploy

`wrangler` must be signed in to the Cloudflare account (`npx wrangler whoami`).

```sh
npm run db:migrate:remote   # only when a new file lands in migrations/
npm run deploy
```

## Reset the board

```sh
npx wrangler d1 execute block-invaders --remote --command "DELETE FROM scores"
```

Remove one entry with `--command "DELETE FROM scores WHERE id = 12"`. List ids with
`--command "SELECT id, initials, score FROM scores ORDER BY score DESC"`.
