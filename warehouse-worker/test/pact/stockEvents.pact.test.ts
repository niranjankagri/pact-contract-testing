// Message contract tests: the stock events warehouse-worker needs from product-service.
//
// A message contract has no request and no mock server. Each test describes one message (provider state, content
// with matchers, metadata) and hands the example message to the REAL WarehouseWorker. When the worker handles it,
// Pact writes the interaction into the pact file. product-service later proves it publishes such a message: its
// verification runs the real reservation code and compares the published message with this contract.
import { MatchersV3 } from '@pact-foundation/pact';
import { describe, expect, it } from 'vitest';
import { ISO_INSTANT, STOCK_DEPLETED, STOCK_RESERVED } from '../../src/events.js';
import { PickList } from '../../src/pickList.js';
import { ReorderQueue } from '../../src/reorders.js';
import { WarehouseWorker } from '../../src/worker.js';
import { createPact } from './pactSetup.js';

const { integer, regex, uuid } = MatchersV3;

const isoInstant = (example: string) => regex(ISO_INSTANT, example);

/** The metadata the worker relies on: the topic routes the message, the key keeps one product's events in order. */
const metadata = (topic: string) => ({
  topic,
  key: regex(/^\d+$/, '1'),
  contentType: 'application/json',
});

/** The example message Pact hands to the test (the package does not export this type). */
interface ContractMessage {
  contents: { content: unknown };
  metadata: Record<string, unknown>;
}

/** The message as the transport would hand it to the worker: topic from the metadata, JSON body. */
function incoming(message: ContractMessage) {
  const content = message.contents.content;
  const body: unknown = Buffer.isBuffer(content) ? JSON.parse(content.toString('utf8')) : content;
  return { topic: String(message.metadata.topic), body };
}

describe('warehouse-worker <- product-service stock events', () => {
  const pact = createPact();

  it('[TC-311] puts a StockReserved event on the pick list', async () => {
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
          })
          .withMetadata(metadata(STOCK_RESERVED));
      })
      .executeTest(async (message) => {
        const worker = new WarehouseWorker(new PickList(), new ReorderQueue());

        expect(worker.handle(incoming(message))).toBe('applied');
        expect(worker.pickList.all()).toEqual([
          {
            reservationId: '0b7e8f3c-1d2a-4b5c-8e9f-a1b2c3d4e5f6',
            productId: 1,
            quantity: 2,
            pickBy: new Date('2026-10-16T10:15:00Z'),
          },
        ]);
        return Promise.resolve();
      });
  });

  it('[TC-312] reorders a product on a StockDepleted event', async () => {
    await pact
      .addAsynchronousInteraction()
      // Reserving all 2 units takes the last one, so product-service publishes StockDepleted.
      .given('stock is reserved', { productId: 1, stock: 2, quantity: 2 })
      .expectsToReceive('a StockDepleted event', (builder) => {
        builder
          .withJSONContent({
            eventId: uuid('9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d'),
            productId: integer(1),
            occurredAt: isoInstant('2026-10-16T10:00:00Z'),
          })
          .withMetadata(metadata(STOCK_DEPLETED));
      })
      .executeTest(async (message) => {
        const worker = new WarehouseWorker(new PickList(), new ReorderQueue());

        expect(worker.handle(incoming(message))).toBe('applied');
        expect(worker.reorders.all()).toEqual([
          { productId: 1, requestedAt: new Date('2026-10-16T10:00:00Z') },
        ]);
        return Promise.resolve();
      });
  });
});
