// The stock events warehouse-worker reads from product-service, and how a raw message body becomes one.
//
// Tolerant reader: only the fields the worker uses are read; anything else in the body is ignored, so
// product-service may add fields without breaking this consumer. The Pact message contract lists exactly these
// fields, so product-service cannot remove or retype one of them without its build telling it.

/** Topic of StockReserved: units were taken out of stock for a checkout. */
export const STOCK_RESERVED = 'stock.reserved';
/** Topic of StockDepleted: a reservation took the last unit. */
export const STOCK_DEPLETED = 'stock.depleted';

export interface StockReserved {
  eventId: string;
  reservationId: string;
  productId: number;
  quantity: number;
  expiresAt: Date;
}

export interface StockDepleted {
  eventId: string;
  productId: number;
  occurredAt: Date;
}

/** The body is not the event it claims to be: a field is missing or has the wrong type. Never retried. */
export class InvalidEventError extends Error {
  constructor(topic: string, problem: string) {
    super(`Invalid ${topic} event: ${problem}`);
    this.name = 'InvalidEventError';
  }
}

/** Reads a StockReserved body; throws InvalidEventError when a field the worker needs is wrong. */
export function parseStockReserved(body: unknown): StockReserved {
  const fields = new Fields(STOCK_RESERVED, body);
  return {
    eventId: fields.text('eventId'),
    reservationId: fields.text('reservationId'),
    productId: fields.positiveInteger('productId'),
    quantity: fields.positiveInteger('quantity'),
    expiresAt: fields.instant('expiresAt'),
  };
}

/** Reads a StockDepleted body; throws InvalidEventError when a field the worker needs is wrong. */
export function parseStockDepleted(body: unknown): StockDepleted {
  const fields = new Fields(STOCK_DEPLETED, body);
  return {
    eventId: fields.text('eventId'),
    productId: fields.positiveInteger('productId'),
    occurredAt: fields.instant('occurredAt'),
  };
}

/** Typed access to the fields of a JSON object, with one clear error per wrong field. */
class Fields {
  private readonly object: Record<string, unknown>;

  constructor(
    private readonly topic: string,
    body: unknown,
  ) {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new InvalidEventError(topic, 'the body is not a JSON object');
    }
    this.object = body as Record<string, unknown>;
  }

  text(name: string): string {
    const value = this.object[name];
    if (typeof value !== 'string' || value.length === 0) throw this.wrong(name, 'a non-empty string');
    return value;
  }

  positiveInteger(name: string): number {
    const value = this.object[name];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw this.wrong(name, 'a positive integer');
    }
    return value;
  }

  /** An ISO-8601 instant in UTC, as product-service writes it ("2026-10-16T10:15:00Z"). */
  instant(name: string): Date {
    const value = this.object[name];
    if (typeof value !== 'string' || !ISO_INSTANT.test(value))
      throw this.wrong(name, 'an ISO-8601 UTC instant');
    return new Date(value);
  }

  private wrong(name: string, expected: string): InvalidEventError {
    return new InvalidEventError(
      this.topic,
      `${name} must be ${expected}, got ${JSON.stringify(this.object[name])}`,
    );
  }
}

/** ISO-8601 instant as Java writes it: optional fraction of a second, always UTC ("Z"). */
export const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
