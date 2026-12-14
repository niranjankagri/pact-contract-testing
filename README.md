# Pact Contract Testing: TypeScript consumers, Java provider, HTTP and event contracts

[![Contract tests](https://github.com/niranjankagri/pact-contract-testing/actions/workflows/contract.yml/badge.svg)](https://github.com/niranjankagri/pact-contract-testing/actions/workflows/contract.yml)

Consumer-driven contract testing with [Pact](https://docs.pact.io) between three services in two languages,
over HTTP and over events:

- **checkout-web** (HTTP consumer): a TypeScript checkout client that calls the product API;
- **warehouse-worker** (message consumer): a TypeScript worker that handles product-service's stock events
  (`StockReserved` -> pick list, `StockDepleted` -> reorder);
- **product-service** (provider): a Java 17 Spring Boot 4 API for products and stock reservations, which also
  publishes those events;
- a **self-hosted Pact Broker** (Docker) that stores contracts and verification results and answers
  **can-i-deploy**.

The whole workflow runs with one command locally and in GitHub Actions, including demos of a breaking change
to the HTTP contract and to the event contract, which the broker stops before they reach production.

## Why contract tests

End-to-end tests of two services need both deployed together: slow, flaky, and late. Contract tests split the
problem:

1. The **consumer** writes down what it needs, as tests against a Pact mock server. The interactions it uses
   become the **contract** (a pact file).
2. The **provider** replays that contract against its real code and checks every answer.
3. The **broker** remembers which versions passed against which, so a pipeline can ask before deploying:
   _can this version go to production with what is already there?_

Each side tests alone, in seconds, and a breaking change is caught in the build of the team that makes it.

## What it shows

| Topic                                                                                                                         | Where                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Pact V4 consumer tests with matchers (`integer`, `decimal`, `uuid`, ISO-instant regex, `eachLike`)                            | `checkout-web/test/pact/productService.pact.test.ts`            |
| Provider states **with parameters** (`given('a product exists', { id, price, stock })`)                                       | consumer tests + `ProductPactVerificationBase.java`             |
| Auth in contracts: any Bearer token in the pact, a request filter injects a valid one (and keeps the 401 case without one)    | `ProductPactVerificationBase.java`                              |
| Error contracts: 401, 404, 409 with `available`                                                                               | consumer tests                                                  |
| Tolerant reader: the consumer copies only the fields it uses                                                                  | `checkout-web/src/productClient.ts`                             |
| Provider verification with JUnit 5 + Spring Boot on a random port                                                             | `product-service/src/test/.../pact/`                            |
| Verification from the pacts folder (local) or the broker (CI), chosen by one variable                                         | `ProductPactFolderTest`, `ProductPactBrokerTest`                |
| Consumer version selectors: main branch, deployed/released, matching branch                                                   | `ProductPactBrokerTest.java`                                    |
| **Pending and WIP pacts**: a consumer's new expectation never breaks the provider's build                                     | `ProductPactBrokerTest.java`, breaking demo                     |
| Publishing, verification results, `can-i-deploy`, `record-deployment`, environments                                           | `scripts/contract-flow.mjs`                                     |
| Breaking-change demos (HTTP and event): provider stays green, consumer blocked, reason checked                                | `scripts/breaking-change-demo.mjs`                              |
| Self-hosted Pact Broker + PostgreSQL in Docker Compose                                                                        | `broker/docker-compose.yml`                                     |
| CI: consumer and provider jobs, then the full broker workflow, matrix on the run page                                         | `.github/workflows/contract.yml`                                |
| Mutation checks: renaming a field in the provider fails verification with the field's name                                    | see "Results"                                                   |
| **Message (event) contracts**, Pact V4 asynchronous messages: body matchers and metadata (topic, partition key)               | `warehouse-worker/test/pact/stockEvents.pact.test.ts`           |
| Optional **Kafka end-to-end flow**: product-service publishes to a real broker, warehouse-worker consumes (topic, key, order), and a broker outage with the recovery | `scripts/kafka-e2e.mjs`, `warehouse-worker/test/e2e/`           |
| Message verification runs the provider's real code: a reservation publishes the event, Pact compares the published message    | `ProductPactVerificationBase.java` (`@PactVerifyProvider`)      |
| One provider name for HTTP and message contracts, so `can-i-deploy product-service` checks both consumers                     | `ProductPactVerificationBase.java`, `scripts/contract-flow.mjs` |

## The contract

checkout-web needs six interactions from product-service:

| Interaction      | Provider state                                 | Request                                       | Expected response                                                          |
| ---------------- | ---------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| one product      | a product exists {id 1, price 19.99, stock 25} | `GET /products/1` + Bearer                    | 200 `{id, name, price {amount, currency}, stock}`                          |
| missing product  | no product exists {id 999}                     | `GET /products/999` + Bearer                  | 404 `{error}`                                                              |
| products by ids  | products exist {ids [1, 2]}                    | `GET /products?ids=1,2` + Bearer              | 200 `{products: [ ... ]}` (at least one)                                   |
| reserve stock    | a product exists {id 1, stock 25}              | `POST /products/1/reservations {quantity: 2}` | 201 `{reservationId (UUID), productId, quantity, expiresAt (ISO instant)}` |
| not enough stock | a product exists {id 2, stock 1}               | `POST /products/2/reservations {quantity: 5}` | 409 `{error, available}`                                                   |
| no token         | a product exists {id 1}                        | `GET /products/1` without Authorization       | 401 `{error}`                                                              |

The provider returns more fields (`description`, `category`, `createdAt`). The consumer does not use them, so
they are not in the contract, and product-service may change them freely. That is what "consumer-driven" means.

## The event contract

warehouse-worker needs two events from product-service. A message contract has no request: the consumer
describes the message it can handle, and the provider proves that its code publishes such a message.

| Interaction           | Provider state                                   | Metadata                                   | Body the worker relies on                                                                               |
| --------------------- | ------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| a StockReserved event | stock is reserved {productId 1, stock 25, qty 2} | `topic` stock.reserved, `key` digits, JSON | `eventId` (UUID), `reservationId` (UUID), `productId`, `quantity` (integers), `expiresAt` (ISO instant) |
| a StockDepleted event | stock is reserved {productId 1, stock 2, qty 2}  | `topic` stock.depleted, `key` digits, JSON | `eventId` (UUID), `productId` (integer), `occurredAt` (ISO instant)                                     |

- **Consumer side:** the real `WarehouseWorker` handles the example message from the contract (routing by topic,
  parsing, the pick list or reorder it creates). It reads only these fields (a tolerant reader), so
  product-service may add others; `StockReserved` also carries `occurredAt`, which the worker does not use and
  the contract does not list.
- **Provider side:** for each message interaction Pact calls the `@PactVerifyProvider` method with the same
  name. It sets up the provider state, reserves stock through the real `ReservationService`, and returns the
  message the application published: the same factory (`EventMessageFactory`) and JSON mapper as in
  production build the topic, key and body. Only the transport is replaced (a recording sender instead of the
  logging one), so the contract is checked on exactly the bytes that would be sent.
- **The key** (product id) is in the contract because the worker relies on per-product order: a partitioned topic
  keeps the events of one key in order.
- **Before the transport:** the contract is checked on the message, so the Pact workflow needs no Kafka. The
  optional end-to-end flow below sends the same messages through a real broker.
- **Not here:** retries, an outbox and dead-letter topics. Those are tested in
  [integration-testing-testcontainers](https://github.com/niranjankagri/integration-testing-testcontainers),
  which checks event schemas inside one service; this project adds what it cannot: a separate consumer, in
  another language, holding the producer to the fields it relies on before either is deployed.

## Optional: the events over a real Kafka broker

`npm run e2e:kafka` (Docker and Java 17+) connects the two services through Kafka:

1. One Kafka broker (`kafka/docker-compose.yml`, KRaft mode, topics are never created automatically).
2. product-service with the `kafka` profile: `KafkaMessageSender` replaces the logging sender and writes each
   event with its topic, the product id as record key and a `contentType` header, and waits for the broker's
   acknowledgement.
3. warehouse-worker's end-to-end tests (`test/e2e`, own Vitest config): create both topics with 3 partitions,
   consume with the real `KafkaTransport` in a new consumer group, reserve stock through product-service's HTTP
   API, and check:
   - TC-401: the reservation reaches the pick list: topic `stock.reserved`, key `1`, JSON content type;
   - TC-402: taking the last units publishes `StockReserved` and `StockDepleted`, and the worker reorders;
   - TC-403: three reservations of one product land on one partition and arrive in the order they were made;
   - TC-404: nothing was rejected or delivered twice;
   - TC-405 to TC-407, a Kafka outage: the broker is stopped for 20 s. A reservation is refused within seconds
     with `503` and `Retry-After`, and no stock is held for it. After the restart, reservations work again, the
     same consumer (never restarted) receives them, and the refused reservation's event never arrives.
4. product-service stops and Kafka is removed (`KEEP_KAFKA=1` keeps it; `npm run kafka:down` removes it).

**When Kafka is down**, a reservation fails quickly and completely, instead of half-succeeding:

- **product-service:** the producer gives up on a record after 5 s (`delivery.timeout.ms`; `max.block.ms` is 3 s).
  That is before `KafkaMessageSender` stops waiting (10 s), so a send reported as failed is never written later
  (TC-216). `ReservationService` then undoes the stock change, and the API answers `503` with `Retry-After: 5`
  (TC-213, TC-215). If only `StockDepleted` fails, the reservation stands, because the warehouse already has
  `StockReserved`; the missed reorder is logged (TC-214).
- **warehouse-worker:** the consumer retries without limit, waiting 0.5, 1, 2, 4 and then 5 s between attempts.
  With the client's default (3 retries, 1 s apart) it gave up about 12 s into an outage and never read another
  record.
- **Found by the outage test:** with the topic's metadata not yet known, `KafkaTemplate.send()` fails at once
  (`Topic stock.reserved not present in metadata`) instead of returning a failed future; that path was a `500`
  with the stock still held, until the sender handled it too (TC-217).

The contract and this flow check different things: the contract holds product-service to the fields the worker
relies on, before either is deployed and without a broker; the flow checks the part around the message (record
key, header, partitions, the consumer). It runs in CI as its own job, not as a required check.

**Why all services are in this repository:** the tests run against their own copies, started fresh for every run,
locally and in CI. No shared or hosted environment means no outages, no test data shared between runs, and no change
somewhere else that breaks these tests; one clone and one command run everything. Both sides of the contract are here,
so the whole workflow (publish, verify, can-i-deploy) runs without real teams or deployed services.

## Test cases

Every contract and provider API test starts with its case ID (`[TC-304] reserves stock for a product`, `tc206_...` with `@DisplayName("[TC-206] ...")`). The cases are written out for a manual run against the running provider in [docs/manual-test-cases.md](docs/manual-test-cases.md): provider API TC-201 to TC-207, provider events TC-208 and TC-209, HTTP contract TC-301 to TC-307, event contract TC-311 to TC-313. Pact interaction descriptions stay unchanged, because they identify the interactions in the pact file and the broker.

## Project structure

```
checkout-web/                    CONSUMER (TypeScript, Node 24)
  src/productClient.ts           HTTP client: typed errors for 401/404/409, tolerant reader
  src/checkout.ts                price a basket (in cents), reserve its stock
  test/pact/                     Pact V4 contract tests (+ the discounts feature for the demo)
  test/unit/                     checkout logic with a fake client
warehouse-worker/                MESSAGE CONSUMER (TypeScript, Node 24)
  src/events.ts                  the two events and their parsing (tolerant reader, one error per bad field)
  src/worker.ts                  routes a message by topic; ignores an event delivered twice
  src/pickList.ts, reorders.ts   what the events change
  test/pact/                     Pact V4 message contract tests (+ the pick-zones feature for the demo)
  src/kafkaTransport.ts          Kafka consumer: record -> worker, bad data rejected, not thrown
  test/unit/                     validation, duplicates, unknown topics, record decoding
  test/e2e/                      optional Kafka end-to-end flow (own config: vitest.e2e.config.ts)
product-service/                 PROVIDER (Java 17, Spring Boot 4.2, Maven wrapper)
  src/main/java/.../product      GET /products/{id}, GET /products?ids=&category=
  src/main/java/.../reservation  POST /products/{id}/reservations; publishes the stock events
  src/main/java/.../events       StockReserved, StockDepleted, message factory (topic, key, JSON), sender
  src/main/java/.../api          error bodies, Bearer token filter, clock
  src/test/java/.../pact         Pact verification (HTTP + messages): base, folder test, broker test
broker/docker-compose.yml        Pact Broker 2.121 + PostgreSQL 19
kafka/docker-compose.yml         optional: one Kafka 4.2 broker for the end-to-end flow
scripts/                         contract-flow.mjs, breaking-change-demo.mjs, summary.mjs, lib.mjs
.github/workflows/contract.yml   CI
docs/                            framework design, interview guide, images
```

## Run it

Needs Node 24, Java 17+ (`JAVA_HOME` set) and Docker.

```bash
npm ci && npm ci --prefix checkout-web && npm ci --prefix warehouse-worker

npm run contract        # broker up, consumer tests, publish, provider verification, can-i-deploy, record deployment
npm run demo:breaking         # after "contract": an HTTP consumer feature the provider does not support yet
npm run demo:breaking:event   # after "contract": an event field the provider does not publish yet
npm run broker:down     # stop the broker and delete its data
npm run e2e:kafka       # optional: the events over a real Kafka broker (needs Docker and Java 17+)
```

The broker UI is at http://localhost:9292 while it runs.

Each side on its own (no broker needed):

```bash
cd checkout-web && npm test                 # 6 unit + 6 contract tests, writes pacts/checkout-web-product-service.json
cd warehouse-worker && npm test             # 16 unit + 2 message contract tests, writes pacts/warehouse-worker-product-service.json
cd product-service && ./mvnw test           # 23 own tests + verification of the pact files in pacts/
```

## The workflow, step by step

1. **Consumer tests** run the real `ProductClient` against Pact's mock server, and the real `WarehouseWorker`
   on the contract's example messages. When they pass, Pact writes the two pact files.
2. **Publish** both pacts to the broker with the consumers' version (the git commit) and branch.
3. **Provider verification**: Spring Boot starts product-service on a random port; for each HTTP interaction
   Pact sets up the provider state, sends the request (with a valid token injected) and compares the answer with
   the contract; for each message interaction it sets up the state, runs the code that publishes the event and
   compares the message. The results go back to the broker with the provider's version and branch.
4. **can-i-deploy product-service** to production: are all consumers in production compatible with this
   version? Then **record-deployment**.
5. **can-i-deploy checkout-web** and **warehouse-worker** to production: has this version been verified against
   the provider version in production? Then **record-deployment** for each.

## The breaking-change demos

Two scenarios, one per contract, run by the same script (`scripts/breaking-change-demo.mjs http|event`):

| Scenario                      | Consumer branch      | New expectation the provider does not meet yet    | Verification fails with                                     |
| ----------------------------- | -------------------- | ------------------------------------------------- | ----------------------------------------------------------- |
| `npm run demo:breaking`       | `feature/discounts`  | checkout-web reads `discountPercent` (HTTP)       | `Actual map is missing the following keys: discountPercent` |
| `npm run demo:breaking:event` | `feature/pick-zones` | warehouse-worker reads `pickZone` (StockReserved) | `Actual map is missing the following keys: pickZone`        |

In the event scenario the feature's test (TC-313) replaces TC-311 on that branch: same description and provider
state, one more field, so the provider runs its real reservation code and compares the event it publishes with
the new expectation. Both scenarios follow the same steps:

- The consumer's tests pass: they run against what the contract says (Pact's mock server or example message).
- The new contract is published from the feature branch.
- product-service's normal build verifies it as a **WIP / pending** pact: the verification fails, but the
  provider's build stays green, because a consumer's unfinished feature must not block the provider team. The
  failure is still recorded in the broker.
- `can-i-deploy` for the consumer's feature version says **no**. The script also checks the reason (a failed
  verification), so a "no" for any other reason does not count as success.

![can-i-deploy: yes for main, no for the feature branch](docs/images/can-i-deploy.png)

The broker's matrix after both runs: the main version verified and deployed, the feature version failed.
In CI the run summary shows the same matrix for both consumers, with one failed feature version each.

![Pact Broker matrix](docs/images/broker-matrix.png)

## Results

- **checkout-web:** 12 tests (6 contract, 6 unit), about 3 s.
- **warehouse-worker:** 18 tests (2 message contract, 16 unit), about 2 s; TC-313 runs only in the event demo.
- **Provider:** 23 own tests + 8 verified interactions (6 HTTP, 2 messages).
- **Kafka end-to-end (optional):** 7 tests (4 flow, 3 outage); about 50 s locally, Kafka start and the 20 s
  outage included.
- **Full workflow locally:** about 35 s with the broker already running.
- **CI:** all three jobs green, about 1.5 minutes; the run page shows the broker matrix.
- **Mutation checks** (temporary changes, reverted):
  - renaming `available` in the provider's 409 body fails verification with
    `Actual map is missing the following keys: available`;
  - the discounts demo fails with `Actual map is missing the following keys: discountPercent`;
  - renaming `quantity` in `StockReserved` fails with `Actual map is missing the following keys: quantity`;
  - no longer publishing `StockDepleted` fails with `product-service published nothing on stock.depleted`;
  - keying events by event id instead of product id fails the metadata: `Expected '<uuid>' to match '^\d+$'`;
  - writing instants as epoch numbers fails with `$.occurredAt Expected 1797223706.58 to match '<ISO regex>'`;
  - Kafka flow: sending without the `contentType` header gets every record rejected by the worker
    (`expected 'rejected' to be 'applied'`), and a random record key makes the flow time out waiting for key `1`;
  - Kafka outage: without the worker's endless retries, TC-406 times out (the consumer never reads again);
    without the producer's timeouts, the refusal takes 10 s (`expected 10017 to be less than 8000`) and the refused
    reservation's event arrives after the restart (TC-407); without the stock rollback, TC-213 fails with
    `expected: 4`.

## CI

`.github/workflows/contract.yml`, on every push and pull request to `main` and by hand:

1. **Consumer (checkout-web)** and **Consumer (warehouse-worker)** (lint, typecheck, unit + contract tests, pact
   file as an artifact) and **Provider** (`./mvnw test` on Temurin 17) in parallel.
2. **Pact workflow with broker**: Docker Compose broker, `npm run contract`, both breaking-change demos
   (`demo:breaking`, `demo:breaking:event`), and the broker's matrix as a table on the run's summary page.
3. **Kafka end-to-end (optional)**, alongside: `npm run e2e:kafka` (flow and outage), JUnit XML as `junit-kafka-e2e`, and
   product-service's log on failure. Not a required check: the contract jobs are the gate.

The consumer and provider test results are kept as JUnit XML (`junit-consumer`, `junit-warehouse-worker`,
`junit-provider`), which
[Automation Coverage & Quality Intelligence](https://github.com/niranjankagri/automation-coverage-quality-intelligence) collects.

CI also runs every Friday at 22:30 UTC without a code change, so a broken dependency or a change outside the repository shows up within a week. Dependabot proposes dependency and GitHub Actions updates once a month (minor and patch updates grouped, major versions as separate pull requests).

`main` is protected by a ruleset: every change goes through a pull request, and the CI jobs above must pass before it is merged.

In real life the three services live in separate repositories with one long-lived broker. A broker **webhook**
(`contract_requiring_verification_published`) then starts the provider's verification when a changed contract is
published, and each pipeline runs `can-i-deploy` before its own deployment.

## Design notes

- **Contract tests are not functional tests of the provider.** The provider's own tests (`ProductApiTest`) check
  its behaviour in detail; the contract checks only what the consumer relies on.
- **Matchers, not exact values.** The provider only has to return the right types and formats, so its test data
  does not have to copy the consumer's examples.
- **Provider states with parameters** keep the state names generic ("a product exists") and the data in the
  contract.
- **The token**: the consumer cannot know a valid provider token, so the contract allows any Bearer token, and
  the provider's verification replaces it; the interaction without a token keeps none, so its 401 is really
  tested.
- **One version per commit.** All services use the git commit as their version; the broker needs a unique,
  traceable version per build.

More: [docs/framework-design.md](docs/framework-design.md).

## Interview guide

Contract testing and Pact questions, each answered with a pointer to this project:
[docs/interview-questions.md](docs/interview-questions.md) (also as [PDF](docs/interview-questions.pdf)).

## Known limitations

- The Kafka flow is optional and runs one broker without authentication. Publishing waits for the broker inside
  the reservation request, without an outbox (integration-testing-testcontainers shows the outbox): while Kafka is
  down, reservations queue for up to 5 s each before their `503`; a `StockDepleted` that fails after
  `StockReserved` is only logged; and an acknowledgement lost after the broker wrote a record would still be
  reported as a failure. Rejected records are only reported, not sent to a dead-letter topic.
- The worker's Kafka client (`@platformatic/kafka`) supports Kafka up to 4.2, so the broker image stays on 4.2.
- The broker in CI is new for every run, so pacts are always "pending" there on the first verification; the
  gate is `can-i-deploy`, which is what pipelines rely on anyway.
- The broker has no authentication (local demo); a shared broker needs basic auth or tokens.

## License

[MIT](LICENSE)
