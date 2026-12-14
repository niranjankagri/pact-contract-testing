// A consumer feature in progress (branch feature/pick-zones): warehouse-worker wants every StockReserved event to
// say which pick zone the product lies in, and product-service does not send "pickZone" yet. Runs only with
// PACT_PICK_ZONES=1, which the event breaking-change demo sets (scripts/breaking-change-demo.mjs event). On that
// branch this test REPLACES TC-311 (same description and state, one more field), the way a developer would change
// the expectation; stockEvents.pact.test.ts skips TC-311 then, so the pact file holds one StockReserved interaction.
// Shows that the contract stops the consumer from deploying before the provider publishes the new field.
import { MatchersV3 } from '@pact-foundation/pact';
import { describe, expect, it } from 'vitest';
import { STOCK_RESERVED } from '../../src/events.js';
import { PickList } from '../../src/pickList.js';
import { ReorderQueue } from '../../src/reorders.js';
import { WarehouseWorker } from '../../src/worker.js';
import { createPact } from './pactSetup.js';
import { incoming, isoInstant, metadata, PICK_ZONES_FEATURE } from './stockEventContract.js';

const { integer, regex, uuid } = MatchersV3;

describe.runIf(PICK_ZONES_FEATURE)('warehouse-worker <- product-service: pick zones (feature)', () => {
  const pact = createPact();

  it('[TC-313] gets the pick zone with a StockReserved event', async () => {
    await pact
      .addAsynchronousInteraction()
      .given('stock is reserved', { productId: 1, stock: 25, quantity: 2 })
      .expectsToReceive('a StockReserved event', (builder) => {
        builder
          .withJSONContent({
            eventId: uuid('6f1c2a52-8a43-4c0e-9d5b-1d2f3e4a5b6c'),
            reservationId: uuid('0b7e8f3c-1d2a-4b5c-8e9f-a1b2c3d4e5f6'),
            productId: integer(1),
            quantity: integer(2),
            expiresAt: isoInstant('2026-10-16T10:15:00Z'),
            // The new expectation: aisle letter and bay number, for example "B07".
            pickZone: regex(/^[A-Z]\d{2}$/, 'B07'),
          })
          .withMetadata(metadata(STOCK_RESERVED));
      })
      .executeTest(async (message) => {
        const event = incoming(message);
        const worker = new WarehouseWorker(new PickList(), new ReorderQueue());

        // The worker still handles the event (it ignores fields it does not know yet) ...
        expect(worker.handle(event)).toBe('applied');
        // ... and the feature relies on the new field being there.
        expect((event.body as { pickZone: string }).pickZone).toBe('B07');
        return Promise.resolve();
      });
  });
});
