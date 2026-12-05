import { defineConfig } from "@neon/config/v1";

// Neon services of the live installation. Apply with: neon deploy --no-env-pull
// Without that flag the live database address replaces the local one in .env.local.
export default defineConfig({
  auth: false,
  buckets: { siteflow: {} }, // private: every read and write needs a signed link
});
