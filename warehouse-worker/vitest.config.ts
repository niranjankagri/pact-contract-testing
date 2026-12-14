// Vitest settings for the warehouse worker.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // The Kafka end-to-end flow needs a broker and product-service: only npm run test:e2e runs it.
    exclude: ['test/e2e/**', 'node_modules/**'],
    // A fresh pact file on every run (see the file).
    globalSetup: ['test/pact/globalSetup.ts'],
    // Pact's core is a native library; give it time to load on slow CI machines.
    testTimeout: 30_000,
  },
});
