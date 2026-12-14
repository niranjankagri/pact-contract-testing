// Optional: the stock events over a real Kafka broker, end to end (npm run e2e:kafka). Needs Docker and Java 17+.
//
//   1. Kafka up (kafka/docker-compose.yml, one broker in KRaft mode)
//   2. product-service started with the "kafka" profile: its reservations publish to Kafka (KafkaMessageSender)
//   3. warehouse-worker's end-to-end tests (test/e2e): create the topics, consume with the real KafkaTransport,
//      reserve stock through product-service's HTTP API, and check topic, key, content type, delivery, ordering
//      and what the worker did with each event; then a Kafka outage: stop the broker, check the reservation is
//      refused cleanly (503, no stock held), start it again, check both services recover and nothing refused arrives
//   4. product-service stopped and Kafka removed (KEEP_KAFKA=1 keeps Kafka running)
//
// Not part of `npm run contract`: the Pact workflow checks the message before the transport and needs no broker.
// Extra arguments go to Vitest, e.g. `npm run e2e:kafka -- --reporter=junit --outputFile.junit=...` in CI.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { IS_WINDOWS, ROOT, run, step } from './lib.mjs';

const COMPOSE_FILE = path.join(ROOT, 'kafka', 'docker-compose.yml');
const KAFKA = ['compose', '-f', COMPOSE_FILE];
const PORT = process.env.PRODUCT_SERVICE_PORT ?? '8080';
const PRODUCT_SERVICE_URL = `http://localhost:${PORT}`;
const PROVIDER_DIR = path.join(ROOT, 'product-service');
const PROVIDER_LOG = path.join(PROVIDER_DIR, 'target', 'e2e-kafka.log');

/** Starts product-service in the background with the kafka profile; its output goes to a log file. */
function startProductService() {
  fs.mkdirSync(path.dirname(PROVIDER_LOG), { recursive: true });
  const log = fs.openSync(PROVIDER_LOG, 'w');
  const mvnw = path.join(PROVIDER_DIR, IS_WINDOWS ? 'mvnw.cmd' : 'mvnw');
  const child = spawn(
    IS_WINDOWS ? `"${mvnw}"` : mvnw,
    ['-B', '-q', 'spring-boot:run', '-Dspring-boot.run.profiles=kafka'],
    {
      cwd: PROVIDER_DIR,
      env: { ...process.env, SERVER_PORT: PORT },
      stdio: ['ignore', log, log],
      shell: IS_WINDOWS,
      // Its own process group on Linux, so stopping it also stops the JVM that Maven started.
      detached: !IS_WINDOWS,
    },
  );
  console.log(`> product-service (profile kafka) on port ${PORT}, log: ${path.relative(ROOT, PROVIDER_LOG)}`);
  return child;
}

/** Stops product-service and everything it started (Maven, then the application's JVM). */
function stopProductService(child) {
  if (child.exitCode !== null) return;
  if (IS_WINDOWS) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    process.kill(-child.pid, 'SIGTERM');
  }
}

/** Waits until product-service answers its health check, or fails early if it stopped. */
async function waitUntilHealthy(child, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`product-service stopped with exit code ${child.exitCode}`);
    try {
      const response = await fetch(`${PRODUCT_SERVICE_URL}/actuator/health`);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`product-service did not become healthy within ${timeoutMs / 1000} s`);
}

/** The last lines of product-service's log, printed when something failed. */
function printProviderLogTail(lines = 40) {
  if (!fs.existsSync(PROVIDER_LOG)) return;
  const text = fs.readFileSync(PROVIDER_LOG, 'utf8').trimEnd().split('\n');
  console.error(`\n--- last ${lines} lines of ${path.relative(ROOT, PROVIDER_LOG)} ---`);
  console.error(text.slice(-lines).join('\n'));
}

step('1. Kafka up');
run('docker', [...KAFKA, 'up', '-d', '--wait']);

let provider;
let failed = false;
try {
  step('2. product-service with the kafka profile');
  provider = startProductService();
  await waitUntilHealthy(provider);

  step('3. warehouse-worker: end-to-end tests over Kafka, then an outage and the recovery');
  run('npm', ['run', 'test:e2e', '--', ...process.argv.slice(2)], {
    cwd: path.join(ROOT, 'warehouse-worker'),
    // KAFKA_COMPOSE_FILE lets the outage test stop and start this broker (and only this one).
    env: { KAFKA_BOOTSTRAP_SERVERS: 'localhost:9092', PRODUCT_SERVICE_URL, KAFKA_COMPOSE_FILE: COMPOSE_FILE },
  });
} catch (error) {
  failed = true;
  console.error(`\n${error.message}`);
  printProviderLogTail();
} finally {
  step('4. Clean up');
  if (provider) stopProductService(provider);
  if (process.env.KEEP_KAFKA === '1') console.log('KEEP_KAFKA=1: Kafka keeps running (npm run kafka:down stops it).');
  else run('docker', [...KAFKA, 'down', '-v'], { allowFailure: true });
}

if (failed) process.exit(1);
console.log('\nThe stock events went from product-service through Kafka to warehouse-worker, as the contract says.');
