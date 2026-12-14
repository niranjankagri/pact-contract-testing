// Unit tests of the Kafka transport's decoding and error handling (no broker). The broker itself is used by the
// optional end-to-end flow (test/e2e, npm run e2e:kafka).
import { beforeEach, describe, expect, it } from 'vitest';
import { STOCK_RESERVED } from '../../src/events.js';
import {
  deliver,
  MAX_RETRY_DELAY_MS,
  retryDelay,
  toIncoming,
  UnreadableRecordError,
  type DeliveredRecord,
} from '../../src/kafkaTransport.js';
import { PickList } from '../../src/pickList.js';
import { ReorderQueue } from '../../src/reorders.js';
import { WarehouseWorker } from '../../src/worker.js';

const reserved = {
  eventId: 'e-1',
  occurredAt: '2026-10-16T10:00:00Z',
  reservationId: 'r-1',
  productId: 1,
  quantity: 2,
  expiresAt: '2026-10-16T10:15:00Z',
};

const record = (overrides: Partial<DeliveredRecord> = {}): DeliveredRecord => ({
  topic: STOCK_RESERVED,
  partition: 2,
  offset: 7n,
  key: '1',
  contentType: 'application/json',
  value: JSON.stringify(reserved),
  ...overrides,
});

describe('Kafka transport', () => {
  let worker: WarehouseWorker;

  beforeEach(() => {
    worker = new WarehouseWorker(new PickList(), new ReorderQueue());
  });

  it('turns a record into the topic and the parsed JSON body', () => {
    expect(toIncoming(record())).toEqual({ topic: STOCK_RESERVED, body: reserved });
  });

  it('refuses a record with another content type', () => {
    expect(() => toIncoming(record({ contentType: 'text/plain' }))).toThrow(UnreadableRecordError);
    expect(() => toIncoming(record({ contentType: undefined }))).toThrow('got undefined');
  });

  it('hands a good record to the worker and reports where it came from', () => {
    expect(deliver(worker, record())).toEqual({
      topic: STOCK_RESERVED,
      partition: 2,
      offset: 7n,
      key: '1',
      outcome: 'applied',
    });
    expect(worker.pickList.all()).toHaveLength(1);
  });

  it('reports a redelivered record as a duplicate', () => {
    deliver(worker, record());

    expect(deliver(worker, record({ offset: 8n })).outcome).toBe('duplicate');
    expect(worker.pickList.all()).toHaveLength(1);
  });

  it('rejects bad data instead of throwing, so one poison message cannot stop the consumer', () => {
    const notJson = deliver(worker, record({ value: '{' }));
    const invalid = deliver(worker, record({ value: JSON.stringify({ ...reserved, quantity: 'two' }) }));
    const unknown = deliver(worker, record({ topic: 'stock.unknown' }));

    expect([notJson.outcome, invalid.outcome, unknown.outcome]).toEqual(['rejected', 'rejected', 'rejected']);
    expect(notJson.reason).toBe('Value on stock.reserved is not JSON');
    expect(unknown.reason).toBe('No handler for topic stock.unknown');
    expect(worker.pickList.all()).toHaveLength(0);
  });
});

describe('Kafka transport reconnects', () => {
  it('waits longer after each failed attempt, up to the maximum, and keeps trying', () => {
    expect([1, 2, 3, 4, 5, 6, 50].map((attempt) => retryDelay(attempt))).toEqual([
      500,
      1_000,
      2_000,
      4_000,
      MAX_RETRY_DELAY_MS,
      MAX_RETRY_DELAY_MS,
      MAX_RETRY_DELAY_MS,
    ]);
    expect(retryDelay(4, 3_000)).toBe(3_000);
  });
});
