import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside workerd with the bindings from wrangler.toml and a fresh local D1, built from migrations/.
export default defineConfig(async () => ({
  plugins: [cloudflareTest({
    wrangler: { configPath: "./wrangler.toml" },
    miniflare: {
      bindings: {
        TEST_MIGRATIONS: await readD1Migrations("migrations"),
        TURNSTILE_SECRET: "test-secret",
        REPORTER_SALT: "test-salt",
        // The production values from wrangler.toml, so a local .dev.vars can't change what the tests check.
        ALLOWED_ORIGINS: "https://autotermlab.github.io",
        EXPECTED_HOSTNAME: "autotermlab.github.io",
        EXPECTED_ACTION: "report",
        DAILY_CAP: "2000",
      },
    },
  })],
  test: { setupFiles: ["./test/apply-migrations.ts"] },
}));
