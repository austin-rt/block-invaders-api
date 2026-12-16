// Types the bindings that `import { env } from 'cloudflare:test'` returns. Keep in step with wrangler.jsonc.
declare namespace Cloudflare {
  interface Env {
    DB: D1Database;
    SUBMIT_LIMITER: RateLimit;
    READ_LIMITER: RateLimit;
    TEST_MIGRATIONS: D1Migration[];
  }
}
