// Optional end-to-end check of a Kafka outage and the recovery after it (npm run e2e:kafka). The test stops the
// broker container, so it runs only when the script says which Compose file started it (KAFKA_COMPOSE_FILE), never
// against a broker someone else runs.
//
// What it proves, with product-service and the worker both running for real:
//   - Kafka down: a reservation is refused quickly with 503, and no stock is held for it (TC-405)
//   - Kafka back: reservations work again, and the same consumer, never restarted, receives them (TC-406)
//   - the refused reservation's event never reaches the warehouse, not even after the broker is back (TC-407)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { KafkaTransport, type Delivery } from '../../src/kafkaTransport.js';
import { PickList } from '../../src/pickList.js';
import { ReorderQueue } from '../../src/reorders.js';
import { WarehouseWorker } from '../../src/worker.js';
import {
  BROKERS,
  compose,
  ensureTopics,
  picked,
  requestReservation,
  reserve,
  sleep,
  stockOf,
  until,
  type Reservation,
} from './kafkaHelpers.js';

const COMPOSE_FILE = process.env.KAFKA_COMPOSE_FILE;
/**
 * How long the broker stays away: longer than the client's default retries last (3 retries, 1 s apart; the consumer
 * gave up after about 12 s), so TC-406 fails if the worker stops retrying.
 */
const OUTAGE_MS = 20_000;
/** A refused reservation must not hang: the producer gives up after 5 s (delivery.timeout.ms). */
const REFUSED_WITHIN_MS = 8_000;
/** Product 1 has plenty of stock (25) for the flow test and this one together. */
const PRODUCT = 1;

describe.runIf(COMPOSE_FILE)('Kafka outage and recovery', () => {
  const composeFile = COMPOSE_FILE ?? '';
  const worker = new WarehouseWorker(new PickList(), new ReorderQueue());
  const deliveries: Delivery[] = [];
  const transport = new KafkaTransport(
    worker,
    { bootstrapBrokers: BROKERS, groupId: `warehouse-worker-outage-${Date.now()}` },
    (delivery) => deliveries.push(delivery),
  );
  let lastBefore: Reservation;
  let firstAfter: Reservation;

  beforeAll(async () => {
    await ensureTopics();
    await transport.start();
  });

  afterAll(async () => {
    // Whatever happened above, leave the broker running for the other test file.
    compose(composeFile, 'up', '-d', '--wait', 'kafka');
    await transport.stop();
  });

  it('[TC-405] Kafka down: the reservation is refused within seconds (503, Retry-After) and the stock is unchanged', async () => {
    lastBefore = await reserve(PRODUCT, 1);
    await until(
      () => picked(worker, PRODUCT).includes(lastBefore.reservationId),
      'the reservation before the outage',
    );
    const stock = await stockOf(PRODUCT);

    compose(composeFile, 'stop', 'kafka');
    const stoppedAt = Date.now();
    const response = await requestReservation(PRODUCT, 1);
    const tookMs = Date.now() - stoppedAt;

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('5');
    expect(await response.json()).toEqual({ error: 'Stock events are unavailable, try again later' });
    expect(tookMs).toBeLessThan(REFUSED_WITHIN_MS);
    expect(await stockOf(PRODUCT)).toBe(stock);

    // Keep the broker away long enough to outlast the client's default retries (see OUTAGE_MS).
    await sleep(OUTAGE_MS - (Date.now() - stoppedAt));
  });

  it('[TC-406] Kafka back: reservations succeed again and the same consumer, not restarted, receives them', async () => {
    compose(composeFile, 'up', '-d', '--wait', 'kafka');

    // The producer reconnects within seconds; until it has, the answer is the same clean 503 as above.
    const deadline = Date.now() + 30_000;
    let response = await requestReservation(PRODUCT, 1);
    while (response.status === 503 && Date.now() < deadline) {
      await sleep(1_000);
      response = await requestReservation(PRODUCT, 1);
    }
    expect(response.status).toBe(201);
    firstAfter = (await response.json()) as Reservation;

    await until(
      () => picked(worker, PRODUCT).includes(firstAfter.reservationId),
      'the first reservation after the outage on the pick list',
      30_000,
    );
  });

  it('[TC-407] no refused reservation reaches the warehouse: after the last one before the outage comes the first one after it', () => {
    const lines = picked(worker, PRODUCT);
    expect(lines.slice(lines.indexOf(lastBefore.reservationId) + 1)).toEqual([firstAfter.reservationId]);
    expect(deliveries.filter((d) => d.outcome !== 'applied')).toEqual([]);
  });
});
