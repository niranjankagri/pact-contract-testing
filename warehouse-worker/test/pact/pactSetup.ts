// Shared Pact settings: warehouse-worker's message contract with product-service.
import path from 'node:path';
import { PactV4 } from '@pact-foundation/pact';

/** The pact file goes to <repo>/pacts/warehouse-worker-product-service.json, next to checkout-web's. */
export const PACT_DIR = path.resolve(import.meta.dirname, '../../../pacts');
export const PACT_FILE = 'warehouse-worker-product-service.json';

/**
 * A Pact (V4) between warehouse-worker and product-service. The provider is the same "product-service" that
 * checkout-web's HTTP contract names: one deployable, so can-i-deploy checks both contracts together.
 */
export function createPact(): PactV4 {
  return new PactV4({
    consumer: 'warehouse-worker',
    provider: 'product-service',
    dir: PACT_DIR,
    logLevel: 'warn',
  });
}
