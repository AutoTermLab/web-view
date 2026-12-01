// Bindings that `wrangler types` can't see: the secrets (set with `wrangler secret put`, or .dev.vars locally)
// and the migrations the tests apply (vitest.config.ts).
interface __BaseEnv_Env {
  TURNSTILE_SECRET: string;
  REPORTER_SALT: string;
  TEST_MIGRATIONS: import("cloudflare:test").D1Migration[];
}
