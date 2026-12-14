// Unit tests of the warehouse worker's own rules (no Pact): validation, duplicates, unknown topics.
import { beforeEach, describe, expect, it } from 'vitest';
import { InvalidEventError, STOCK_DEPLETED, STOCK_RESERVED } from '../../src/events.js';
import { PickList } from '../../src/pickList.js';
import { ReorderQueue } from '../../src/reorders.js';
import { UnknownTopicError, WarehouseWorker } from '../../src/worker.js';

const reserved = (overrides: Record<string, unknown> = {}) => ({
  eventId: 'e-1',
  occurredAt: '2026-10-16T10:00:00Z',
  reservationId: 'r-1',
  productId: 1,
  quantity: 2,
  expiresAt: '2026-10-16T10:15:00.123Z',
  ...overrides,
});

describe('WarehouseWorker', () => {
  let worker: WarehouseWorker;

  beforeEach(() => {
    worker = new WarehouseWorker(new PickList(), new ReorderQueue());
  });

  it('ignores fields it does not use (tolerant reader)', () => {
    worker.handle({ topic: STOCK_RESERVED, body: reserved({ warehouse: 'north', schemaVersion: 2 }) });

    expect(worker.pickList.all()).toHaveLength(1);
    expect(worker.pickList.all()[0]?.pickBy).toEqual(new Date('2026-10-16T10:15:00.123Z'));
  });

  it('applies an event delivered twice only once', () => {
    expect(worker.handle({ topic: STOCK_RESERVED, body: reserved() })).toBe('applied');
    expect(worker.handle({ topic: STOCK_RESERVED, body: reserved() })).toBe('duplicate');

    expect(worker.pickList.all()).toHaveLength(1);
  });

  it('keeps one open reorder per product when it runs out again', () => {
    const depleted = (eventId: string) => ({ eventId, productId: 7, occurredAt: '2026-10-16T10:00:00Z' });
    worker.handle({ topic: STOCK_DEPLETED, body: depleted('e-1') });
    worker.handle({ topic: STOCK_DEPLETED, body: depleted('e-2') });

    expect(worker.reorders.all()).toEqual([{ productId: 7, requestedAt: new Date('2026-10-16T10:00:00Z') }]);
  });

  it.each([
    ['a missing field', { quantity: undefined }, 'quantity must be a positive integer'],
    ['a quantity as text', { quantity: '2' }, 'quantity must be a positive integer'],
    ['a zero quantity', { quantity: 0 }, 'quantity must be a positive integer'],
    [
      'a local time without zone',
      { expiresAt: '2026-10-16T10:15:00' },
      'expiresAt must be an ISO-8601 UTC instant',
    ],
    ['an empty event id', { eventId: '' }, 'eventId must be a non-empty string'],
  ])('rejects a StockReserved event with %s and changes nothing', (_name, overrides, message) => {
    expect(() => worker.handle({ topic: STOCK_RESERVED, body: reserved(overrides) })).toThrow(message);
    expect(worker.pickList.all()).toEqual([]);
  });

  it('rejects a body that is not a JSON object', () => {
    expect(() => worker.handle({ topic: STOCK_DEPLETED, body: [1, 2] })).toThrow(InvalidEventError);
  });

  it('refuses a topic it has no handler for', () => {
    expect(() => worker.handle({ topic: 'stock.released', body: reserved() })).toThrow(UnknownTopicError);
  });
});
