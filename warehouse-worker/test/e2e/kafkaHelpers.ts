// Shared by the optional Kafka end-to-end tests (npm run e2e:kafka): product-service's HTTP API, the topics, the
// broker container and waiting for asynchronous deliveries.
import { spawnSync } from 'node:child_process';
import { Admin } from '@platformatic/kafka';
import { expect } from 'vitest';
import { STOCK_TOPICS } from '../../src/kafkaTransport.js';
import type { WarehouseWorker } from '../../src/worker.js';

export const BROKERS = (process.env.KAFKA_BOOTSTRAP_SERVERS ?? 'localhost:9092').split(',');
const PRODUCT_SERVICE = process.env.PRODUCT_SERVICE_URL ?? 'http://localhost:8080';
const TOKEN = process.env.PRODUCT_SERVICE_TOKEN ?? 'dev-token-123';
/** Partitions per topic: more than one, so "same key, same partition" means something. */
const PARTITIONS = 3;

/** The reservation product-service answers with (201). */
export interface Reservation {
  reservationId: string;
  productId: number;
  quantity: number;
  expiresAt: string;
}

/** Asks product-service's real HTTP API for a reservation, as checkout-web would; any answer comes back. */
export function requestReservation(productId: number, quantity: number): Promise<Response> {
  return fetch(`${PRODUCT_SERVICE}/products/${productId}/reservations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quantity }),
  });
}

/** Reserves units and expects success (201). */
export async function reserve(productId: number, quantity: number): Promise<Reservation> {
  const response = await requestReservation(productId, quantity);
  expect(response.status).toBe(201);
  return (await response.json()) as Reservation;
}

/** The product's stock as product-service reports it. */
export async function stockOf(productId: number): Promise<number> {
  const response = await fetch(`${PRODUCT_SERVICE}/products/${productId}`, {
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  expect(response.status).toBe(200);
  return ((await response.json()) as { stock: number }).stock;
}

/** Creates the stock topics once (3 partitions); the broker does not create topics by itself. */
export async function ensureTopics(): Promise<void> {
  const admin = new Admin({ clientId: 'warehouse-worker-e2e-admin', bootstrapBrokers: BROKERS });
  try {
    const existing = new Set(await admin.listTopics());
    const missing = STOCK_TOPICS.filter((topic) => !existing.has(topic));
    if (missing.length > 0)
      await admin.createTopics({ topics: missing, partitions: PARTITIONS, replicas: 1 });
  } finally {
    await admin.close();
  }
}

/** Runs `docker compose -f <file> <args>` for the broker container (the outage test stops and starts it). */
export function compose(file: string, ...args: string[]): void {
  const result = spawnSync('docker', ['compose', '-f', file, ...args], { encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`docker compose ${args.join(' ')} failed: ${result.stderr || String(result.error)}`);
  }
}

/** Waits until the condition holds (the flow is asynchronous), or fails naming what it waited for. */
export async function until(condition: () => boolean, what: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) return;
    await sleep(100);
  }
  throw new Error(`Timed out after ${timeoutMs / 1000} s waiting for ${what}`);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

/** The reservation ids on the worker's pick list for one product, in the order the worker received them. */
export function picked(worker: WarehouseWorker, productId: number): string[] {
  return worker.pickList
    .all()
    .filter((line) => line.productId === productId)
    .map((line) => line.reservationId);
}

/** JSON.stringify cannot write bigint offsets by itself. */
export function bigints(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? value.toString() : value;
}
