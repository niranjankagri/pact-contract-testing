// Vitest settings for the optional Kafka end-to-end flow only (npm run test:e2e; npm run e2e:kafka at the root
// starts Kafka and product-service first). No Pact here, so no pact-file setup.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/e2e/**/*.e2e.test.ts'],
    // Tests in a file build on each other, and the outage test stops the broker: one file at a time, in order.
    fileParallelism: false,
    sequence: { concurrent: false },
    // Joining a consumer group and waiting for deliveries takes seconds, not milliseconds.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
