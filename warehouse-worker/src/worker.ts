// The warehouse worker: receives one message at a time and routes it to the handler for its topic.
//
// The transport (Kafka, a queue) is outside this class: whatever delivers messages calls handle() with the topic
// and the parsed JSON body. That is also how the Pact contract tests call it, with the message from the contract.
import {
  parseStockDepleted,
  parseStockReserved,
  STOCK_DEPLETED,
  STOCK_RESERVED,
  type StockDepleted,
  type StockReserved,
} from './events.js';
import type { PickList } from './pickList.js';
import type { ReorderQueue } from './reorders.js';

/** A message as the transport hands it over. */
export interface IncomingMessage {
  topic: string;
  body: unknown;
}

/** What happened to a message: applied, or skipped because the same event was handled before. */
export type Outcome = 'applied' | 'duplicate';

/** A topic this worker has no handler for: a wiring mistake, not bad data. */
export class UnknownTopicError extends Error {
  constructor(topic: string) {
    super(`No handler for topic ${topic}`);
    this.name = 'UnknownTopicError';
  }
}

/** One handler per topic: parse the body, then act on the event. */
interface TopicHandler {
  eventIdOf(body: unknown): string;
  apply(body: unknown): void;
}

export class WarehouseWorker {
  private readonly handlers: ReadonlyMap<string, TopicHandler>;
  /** Event ids already applied: brokers deliver at least once, so the same event can come twice. */
  private readonly seen = new Set<string>();

  constructor(
    readonly pickList: PickList,
    readonly reorders: ReorderQueue,
  ) {
    this.handlers = new Map<string, TopicHandler>([
      [STOCK_RESERVED, handlerFor(parseStockReserved, (event) => this.onStockReserved(event))],
      [STOCK_DEPLETED, handlerFor(parseStockDepleted, (event) => this.onStockDepleted(event))],
    ]);
  }

  /**
   * Handles one message. Throws InvalidEventError for a malformed body and UnknownTopicError for a topic without
   * a handler; the transport sends such messages to a dead-letter queue instead of retrying them.
   */
  handle(message: IncomingMessage): Outcome {
    const handler = this.handlers.get(message.topic);
    if (!handler) throw new UnknownTopicError(message.topic);
    const eventId = handler.eventIdOf(message.body);
    if (this.seen.has(eventId)) return 'duplicate';
    handler.apply(message.body);
    this.seen.add(eventId);
    return 'applied';
  }

  private onStockReserved(event: StockReserved): void {
    this.pickList.add({
      reservationId: event.reservationId,
      productId: event.productId,
      quantity: event.quantity,
      pickBy: event.expiresAt,
    });
  }

  private onStockDepleted(event: StockDepleted): void {
    this.reorders.request(event.productId, event.occurredAt);
  }
}

/** Builds a topic handler from a parser and an action; the body is parsed (and so validated) before anything. */
function handlerFor<E extends { eventId: string }>(
  parse: (body: unknown) => E,
  action: (event: E) => void,
): TopicHandler {
  return {
    eventIdOf: (body) => parse(body).eventId,
    apply: (body) => action(parse(body)),
  };
}
