// Shared pieces of the stock-event message contracts (stockEvents.pact.test.ts and the pick-zones feature).
import { MatchersV3 } from '@pact-foundation/pact';
import { ISO_INSTANT } from '../../src/events.js';

const { regex } = MatchersV3;

/** True in the event breaking-change demo: the feature/pick-zones version of the StockReserved contract. */
export const PICK_ZONES_FEATURE = process.env.PACT_PICK_ZONES === '1';

export const isoInstant = (example: string) => regex(ISO_INSTANT, example);

/** The metadata the worker relies on: the topic routes the message, the key keeps one product's events in order. */
export const metadata = (topic: string) => ({
  topic,
  key: regex(/^\d+$/, '1'),
  contentType: 'application/json',
});

/** The example message Pact hands to the test (the package does not export this type). */
export interface ContractMessage {
  contents: { content: unknown };
  metadata: Record<string, unknown>;
}

/** The message as the transport would hand it to the worker: topic from the metadata, JSON body. */
export function incoming(message: ContractMessage) {
  const content = message.contents.content;
  const body: unknown = Buffer.isBuffer(content) ? JSON.parse(content.toString('utf8')) : content;
  return { topic: String(message.metadata.topic), body };
}
