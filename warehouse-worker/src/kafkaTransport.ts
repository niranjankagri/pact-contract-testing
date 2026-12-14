// The Kafka transport for the warehouse worker: subscribes to the stock-event topics, turns each delivered record
// into the IncomingMessage the worker handles, and reports what happened to it.
//
// The Pact message contract checks the message itself (body, topic, key) before any transport. This adapter is the
// part the contract cannot see: reading the record from a real broker. The optional end-to-end flow
// (npm run e2e:kafka) runs it against Kafka with product-service publishing for real.
import { Consumer, stringDeserializers, type Message } from '@platformatic/kafka';
import { InvalidEventError, STOCK_DEPLETED, STOCK_RESERVED } from './events.js';
import { UnknownTopicError, type IncomingMessage, type Outcome, type WarehouseWorker } from './worker.js';

/** The topics this worker reads: the ones product-service publishes stock events on. */
export const STOCK_TOPICS = [STOCK_RESERVED, STOCK_DEPLETED] as const;

/** The header product-service writes with the content type (KafkaMessageSender.CONTENT_TYPE_HEADER). */
export const CONTENT_TYPE_HEADER = 'contentType';

/** A record as the broker delivered it, already decoded to text. */
export interface DeliveredRecord {
  topic: string;
  partition: number;
  offset: bigint;
  key: string | undefined;
  contentType: string | undefined;
  value: string;
}

/** What happened to one delivered record; "rejected" records would go to a dead-letter topic in production. */
export interface Delivery {
  topic: string;
  partition: number;
  offset: bigint;
  key: string | undefined;
  outcome: Outcome | 'rejected';
  reason?: string;
}

/** A record the worker cannot read at all: wrong content type or no JSON. */
export class UnreadableRecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnreadableRecordError';
  }
}

/** The record as the worker's input: the topic, and the value parsed as JSON. Checks the content type first. */
export function toIncoming(record: DeliveredRecord): IncomingMessage {
  if (record.contentType !== 'application/json') {
    throw new UnreadableRecordError(
      `Expected content type application/json, got ${String(record.contentType)}`,
    );
  }
  try {
    return { topic: record.topic, body: JSON.parse(record.value) as unknown };
  } catch {
    throw new UnreadableRecordError(`Value on ${record.topic} is not JSON`);
  }
}

/**
 * Hands one record to the worker. Bad data (unreadable record, invalid event, unknown topic) is rejected and
 * reported instead of thrown, so one poison message cannot stop the consumer; anything else is a bug and throws.
 */
export function deliver(worker: WarehouseWorker, record: DeliveredRecord): Delivery {
  const { topic, partition, offset, key } = record;
  try {
    return { topic, partition, offset, key, outcome: worker.handle(toIncoming(record)) };
  } catch (error) {
    if (
      error instanceof UnreadableRecordError ||
      error instanceof InvalidEventError ||
      error instanceof UnknownTopicError
    ) {
      return { topic, partition, offset, key, outcome: 'rejected', reason: error.message };
    }
    throw error;
  }
}

/** Where the broker is and who this consumer is. */
export interface KafkaTransportOptions {
  bootstrapBrokers: string[];
  groupId: string;
  clientId?: string;
  /** The longest wait between two reconnect attempts while the broker is away (default 5 s). */
  maxRetryDelayMs?: number;
}

/** The first wait after a failed attempt; each further attempt waits twice as long, up to the maximum. */
export const FIRST_RETRY_DELAY_MS = 250;
export const MAX_RETRY_DELAY_MS = 5_000;

/**
 * How long to wait before reconnect attempt `attempt` (1, 2, 3, ...): 500 ms, 1 s, 2 s, 4 s, then the maximum.
 * Doubling keeps a long outage from flooding the broker with attempts; the maximum keeps recovery quick once it
 * is back.
 */
export function retryDelay(attempt: number, maxMs = MAX_RETRY_DELAY_MS): number {
  return Math.min(maxMs, FIRST_RETRY_DELAY_MS * 2 ** attempt);
}

/**
 * Connects a WarehouseWorker to Kafka: one consumer in a consumer group, offsets committed automatically.
 *
 * The client retries without limit while the broker is unreachable. With the client's default (3 retries, 1 s
 * apart) the consumer gave up for good about 12 s into an outage and never read another record; a worker should
 * wait for the broker instead. The end-to-end outage test (TC-406) stops Kafka for longer than that.
 */
export class KafkaTransport {
  private readonly consumer: Consumer<string, string, string, string>;

  constructor(
    private readonly worker: WarehouseWorker,
    options: KafkaTransportOptions,
    private readonly onDelivery: (delivery: Delivery) => void = () => undefined,
  ) {
    this.consumer = new Consumer({
      groupId: options.groupId,
      clientId: options.clientId ?? 'warehouse-worker',
      bootstrapBrokers: options.bootstrapBrokers,
      deserializers: stringDeserializers,
      retries: true,
      retryDelay: (_client, _operationId, attempt) => retryDelay(attempt, options.maxRetryDelayMs),
    });
  }

  /** Joins the group and starts handling records; a group seen for the first time reads from the beginning. */
  async start(): Promise<void> {
    const stream = await this.consumer.consume({
      topics: [...STOCK_TOPICS],
      mode: 'committed',
      fallbackMode: 'earliest',
      autocommit: true,
    });
    stream.on('data', (message: Message<string, string, string, string>) => {
      this.onDelivery(deliver(this.worker, decode(message)));
    });
  }

  /** Leaves the group and closes the connections. */
  async stop(): Promise<void> {
    await this.consumer.close(true);
  }
}

/** The client's message as a DeliveredRecord. */
function decode(message: Message<string, string, string, string>): DeliveredRecord {
  return {
    topic: message.topic,
    partition: message.partition,
    offset: message.offset,
    key: message.key || undefined,
    contentType: message.headers.get(CONTENT_TYPE_HEADER),
    value: message.value,
  };
}
