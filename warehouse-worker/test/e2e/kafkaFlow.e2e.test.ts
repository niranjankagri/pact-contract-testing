// Optional end-to-end flow over a real Kafka broker (npm run e2e:kafka starts Kafka and product-service with the
// "kafka" profile, then runs this file with its own config, vitest.e2e.config.ts).
//
// The Pact message contract proves the message product-service builds matches what the worker reads, before any
// transport. This flow proves what the contract cannot: a reservation made through product-service's HTTP API
// really arrives in Kafka on the right topic, with the product id as key and the JSON content type, is delivered to
// the worker's consumer, and changes the pick list or the reorders.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STOCK_DEPLETED, STOCK_RESERVED } from '../../src/events.js';
import { KafkaTransport, type Delivery } from '../../src/kafkaTransport.js';
import { PickList } from '../../src/pickList.js';
import { ReorderQueue } from '../../src/reorders.js';
import { WarehouseWorker } from '../../src/worker.js';
import { BROKERS, bigints, ensureTopics, picked, reserve, until } from './kafkaHelpers.js';

describe('Kafka end-to-end: product-service -> Kafka -> warehouse-worker', () => {
  const worker = new WarehouseWorker(new PickList(), new ReorderQueue());
  const deliveries: Delivery[] = [];
  // A new consumer group per run: it starts at the beginning of the topics, so nothing published is missed.
  const transport = new KafkaTransport(
    worker,
    { bootstrapBrokers: BROKERS, groupId: `warehouse-worker-e2e-${Date.now()}` },
    (delivery) => deliveries.push(delivery),
  );

  /** Waits until the consumer has delivered what the test needs (the flow is asynchronous). */
  async function delivered(matches: (d: Delivery) => boolean, count = 1): Promise<Delivery[]> {
    const deadline = Date.now() + 20_000;
    while (Date.now() < deadline) {
      const found = deliveries.filter(matches);
      if (found.length >= count) return found;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(
      `Timed out waiting for ${count} matching deliveries; got ${JSON.stringify(deliveries, bigints)}`,
    );
  }

  beforeAll(async () => {
    await ensureTopics();
    await transport.start();
  });

  afterAll(async () => {
    await transport.stop();
  });

  it('[TC-401] a reservation reaches the pick list over Kafka: topic, product id as key, JSON content type', async () => {
    const reservation = await reserve(1, 2);

    // Product 1 may have older events (the outage test uses it too): wait for this reservation, not the first one.
    await until(
      () => picked(worker, 1).includes(reservation.reservationId),
      'the reservation on the pick list',
    );
    const records = deliveries.filter((d) => d.topic === STOCK_RESERVED && d.key === '1');
    // "applied" also means the content-type header was application/json and the body passed the worker's parser.
    expect(records.map((record) => record.outcome)).toContain('applied');
    expect(records.every((record) => record.outcome === 'applied')).toBe(true);
    expect(worker.pickList.all()).toContainEqual({
      reservationId: reservation.reservationId,
      productId: 1,
      quantity: 2,
      pickBy: new Date(reservation.expiresAt),
    });
  });

  it('[TC-402] taking the last units publishes StockReserved and StockDepleted; the worker reorders', async () => {
    await reserve(2, 4); // product 2 starts with 4 in stock

    await delivered((d) => d.topic === STOCK_RESERVED && d.key === '2');
    const [depleted] = await delivered((d) => d.topic === STOCK_DEPLETED && d.key === '2');
    expect(depleted?.outcome).toBe('applied');
    expect(worker.reorders.all().map((reorder) => reorder.productId)).toContain(2);
  });

  it("[TC-403] one product's events share a partition and arrive in the order they happened", async () => {
    const first = await reserve(3, 1);
    const second = await reserve(3, 1);
    const third = await reserve(3, 1);

    const records = await delivered((d) => d.topic === STOCK_RESERVED && d.key === '3', 3);
    expect(new Set(records.map((record) => record.partition)).size).toBe(1);
    expect(records.map((record) => record.offset)).toEqual(
      [...records.map((record) => record.offset)].sort((a, b) => (a < b ? -1 : 1)),
    );
    expect(picked(worker, 3)).toEqual([first.reservationId, second.reservationId, third.reservationId]);
  });

  it('[TC-404] nothing was rejected or delivered twice on the way', () => {
    expect(deliveries.filter((d) => d.outcome !== 'applied')).toEqual([]);
  });
});
