// Vitest settings for the warehouse worker.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // A fresh pact file on every run (see the file).
    globalSetup: ['test/pact/globalSetup.ts'],
    // Pact's core is a native library; give it time to load on slow CI machines.
    testTimeout: 30_000,
  },
});
