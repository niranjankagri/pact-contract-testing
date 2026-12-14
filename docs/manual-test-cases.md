# Manual test cases

The test cases this project automates, written as a tester would run them by hand. Every case has an
ID; the test that covers it starts with the same ID (`[TC-304] reserves stock for a product`,
`tc206_answers409WithTheAvailableStock` with `@DisplayName("[TC-206] ...")`), so a failure in a report
leads straight to the case below.

| ID range | Area | Automated in |
|---|---|---|
| TC-201 to TC-207 | product-service REST API (provider) | `product-service/.../ProductApiTest.java` |
| TC-208, TC-209 | product-service stock events: topic, key, JSON (provider) | `product-service/.../events/EventMessageFactoryTest.java` |
| TC-210 to TC-212, TC-216, TC-217 | product-service Kafka transport (provider) | `product-service/.../events/KafkaMessageSenderTest.java` |
| TC-213 to TC-215 | A reservation whose event cannot be published (provider) | `product-service/.../reservation/ReservationServiceTest.java`, `.../api/ApiExceptionHandlerTest.java` |
| TC-301 to TC-307 | Contract checkout-web → product-service (consumer expectations) | `checkout-web/test/pact/*.pact.test.ts`, verified against the provider by `ProductPactFolderTest` / `ProductPactBrokerTest` |
| TC-311 to TC-313 | Event contract product-service → warehouse-worker (message consumer expectations) | `warehouse-worker/test/pact/*.pact.test.ts`, verified by the same provider tests |
| TC-401 to TC-404 | Optional Kafka end-to-end flow product-service → Kafka → warehouse-worker | `warehouse-worker/test/e2e/kafkaFlow.e2e.test.ts` (`npm run e2e:kafka`) |
| TC-405 to TC-407 | Optional Kafka outage and recovery | `warehouse-worker/test/e2e/kafkaOutage.e2e.test.ts` (`npm run e2e:kafka`) |

The Pact interaction descriptions (`uponReceiving(...)`, `expectsToReceive(...)`) are **not** renamed: they identify each
interaction in the pact file and in the broker, so a new description would look like a new contract.
Not listed: unit tests (`checkout-web/test/unit`, `warehouse-worker/test/unit`, the other `ReservationServiceTest` tests).

## Setup

- product-service: `cd product-service`, `./mvnw spring-boot:run` (port 8080). Token: header
  `Authorization: Bearer dev-token-123`.
- Demo catalogue (reset at start): product 1 Claw hammer `19.99 EUR`, stock 25, created
  `2026-09-01T08:00:00Z`; product 2 Cordless drill; a product in category `safety` (Safety goggles).
- A manual contract case sends the consumer's request to the running provider and compares the answer
  with what checkout-web expects (the shape, not the exact example values).

## Summary

| ID | Title | Type | Priority |
|---|---|---|---|
| TC-201 | A product comes back with its price (amount + currency) and an ISO date | API | High |
| TC-202 | An unknown product is 404 with the agreed error body | API / Negative | High |
| TC-203 | The list filters by ids and by category | API | Medium |
| TC-204 | No token and a wrong token are both 401 | API / Security | High |
| TC-205 | An invalid reservation body is 400 | API / Negative | Medium |
| TC-206 | Reserving more than the stock is 409 with the available units | API / Negative | High |
| TC-207 | The health endpoint needs no token | API | Low |
| TC-208 | StockReserved goes to stock.reserved, keyed by product, with ISO-8601 instants | Events | High |
| TC-209 | StockDepleted goes to stock.depleted with only id, time and product | Events | Medium |
| TC-301 | Contract: get one product | Contract | High |
| TC-302 | Contract: 404 for a product that does not exist | Contract | High |
| TC-303 | Contract: several products by id in one request | Contract | Medium |
| TC-304 | Contract: reserve stock for a product | Contract | High |
| TC-305 | Contract: 409 with the available stock when there is not enough | Contract | High |
| TC-306 | Contract: 401 without a token | Contract / Security | High |
| TC-307 | Contract (feature in progress): product discount | Contract | Low |
| TC-311 | Event contract: a StockReserved event puts the units on the pick list | Contract / Events | High |
| TC-312 | Event contract: a StockDepleted event reorders the product | Contract / Events | High |
| TC-313 | Event contract (feature in progress): pick zone on StockReserved | Contract / Events | Low |

---

## Provider API (`ProductApiTest`)

### TC-201 A product comes back with its price (amount + currency) and an ISO date

| # | Step | Expected result |
|---|---|---|
| 1 | `GET /products/1` with the token | `200`; `"name":"Claw hammer"`, `"price":{"amount":19.99,"currency":"EUR"}`, `"createdAt":"2026-09-01T08:00:00Z"` |

### TC-202 An unknown product is 404 with the agreed error body

| # | Step | Expected result |
|---|---|---|
| 1 | `GET /products/999` with the token | `404`; body exactly `{"error":"Product 999 not found"}` |

### TC-203 The list filters by ids and by category

| # | Step | Expected result |
|---|---|---|
| 1 | `GET /products?ids=3,1,77` | Products 1 and 3 in id order; unknown id 77 left out; no product 2 |
| 2 | `GET /products?category=safety` | Safety goggles; no Claw hammer |

### TC-204 No token and a wrong token are both 401

| # | Step | Expected result |
|---|---|---|
| 1 | `GET /products/1` without `Authorization` | `401` |
| 2 | Same with `Authorization: Bearer nope` | `401`; header `WWW-Authenticate: Bearer` |

### TC-205 An invalid reservation body is 400

| # | Step | Expected result |
|---|---|---|
| 1 | `POST /products/1/reservations` `{"quantity":0}` | `400`; the body names `"field":"quantity"` |
| 2 | Same with body `{oops` (not JSON) | `400` |

### TC-206 Reserving more than the stock is 409 with the available units

| # | Step | Expected result |
|---|---|---|
| 1 | `POST /products/2/reservations` `{"quantity":50}` | `409`; `"error":"Not enough stock"`, `"available":4` |

### TC-207 The health endpoint needs no token

| # | Step | Expected result |
|---|---|---|
| 1 | `GET /actuator/health` without a token | `200` |

## Provider events (`EventMessageFactoryTest`)

The service logs every event it publishes (`LoggingMessageSender`): run it, reserve stock and
read the log line `event topic=... key=... payload=...`.

### TC-208 StockReserved goes to stock.reserved, keyed by product, with ISO-8601 instants

| # | Step | Expected result |
|---|---|---|
| 1 | `POST /products/2/reservations` `{"quantity":1}` with a token | `201` |
| 2 | Read the service log | One line `event topic=stock.reserved key=2`; the payload has exactly `eventId`, `occurredAt`, `reservationId` (the same as in the 201 answer), `productId` `2`, `quantity` `1`, `expiresAt` (the same as in the 201 answer); both instants as text ending in `Z` |

### TC-209 StockDepleted goes to stock.depleted with only id, time and product

| # | Step | Expected result |
|---|---|---|
| 1 | Reserve all remaining units of product 2 (its `stock` from `GET /products/2`) | `201` |
| 2 | Read the service log | `stock.reserved` first, then `event topic=stock.depleted key=2` with a payload of exactly `eventId`, `occurredAt`, `productId` |
| 3 | Reserve 1 more unit of product 2 | `409`; no new event line |

## Provider Kafka transport (`KafkaMessageSenderTest`)

Start Kafka (`docker compose -f kafka/docker-compose.yml up -d --wait`), create the topics (the end-to-end test
does it, or any Kafka admin tool), and run product-service with `-Dspring-boot.run.profiles=kafka`.

### TC-210 Kafka record: topic, product id as key, JSON value, content type header

| # | Step | Expected result |
|---|---|---|
| 1 | `POST /products/1/reservations` `{"quantity":1}` with a token | `201` |
| 2 | Read the service log | `event sent topic=stock.reserved key=1 partition=<n> offset=<n>` |
| 3 | Read the record from `stock.reserved` with a Kafka consumer tool | key `1`, header `contentType: application/json`, value the TC-208 JSON |

### TC-211 A send the broker does not confirm fails the publish

| # | Step | Expected result |
|---|---|---|
| 1 | Stop Kafka, then `POST /products/1/reservations` `{"quantity":1}` | within about 5 s `503` (TC-215); the log names `Could not publish event to stock.reserved (key 1)` |

### TC-212 The log transport is the default

| # | Step | Expected result |
|---|---|---|
| 1 | Run product-service without the `kafka` profile and reserve | an `event topic=...` log line, no Kafka connection |

### TC-213 StockReserved cannot be published: the reservation fails, the stock is as before

| # | Step | Expected result |
|---|---|---|
| 1 | Note product 2's stock (`GET /products/2`), stop Kafka, reserve 3 units of product 2 | `503` |
| 2 | `GET /products/2` | the same stock as in step 1 |
| 3 | Start Kafka, reserve 3 units of product 2 again | `201` (the units were free again) |

### TC-214 Only StockDepleted fails: the reservation stands

Automated only (the unit test makes the second event fail; a real outage between two sends is hard to time).

| # | Step | Expected result |
|---|---|---|
| 1 | Reserve the last units with a transport that fails on `stock.depleted` only | `201`; stock 0; `StockReserved` sent; an ERROR log line `... StockDepleted for product 2 was not published; no reorder` |

### TC-215 An unpublished event is 503 with Retry-After

| # | Step | Expected result |
|---|---|---|
| 1 | Stop Kafka and reserve | `503`, header `Retry-After: 5`, body `{"error":"Stock events are unavailable, try again later"}`; no topic or broker address in the body |

### TC-216 Kafka profile: a failed send is never written later

| # | Step | Expected result |
|---|---|---|
| 1 | Read `application-kafka.properties` | `delivery.timeout.ms` (5000) is shorter than `KafkaMessageSender.SEND_TIMEOUT` (10 s), at least `request.timeout.ms`; `max.block.ms` (3000) no longer than the delivery timeout |

### TC-217 A send that fails at once fails the publish the same way

| # | Step | Expected result |
|---|---|---|
| 1 | Start product-service with Kafka stopped (no topic metadata yet) and reserve | `503` after about 3 s (`max.block.ms`), not `500`; the log names `Topic stock.reserved not present in metadata` |

## Kafka end-to-end flow (`warehouse-worker/test/e2e`, optional)

`npm run e2e:kafka` runs these automatically: Kafka, product-service with the `kafka` profile, then the worker's
consumer in a new consumer group. Products as in the demo catalogue (product 2 has 4 in stock).

### TC-401 A reservation reaches the pick list over Kafka

| # | Step | Expected result |
|---|---|---|
| 1 | Reserve 2 units of product 1 through the HTTP API | `201` with a `reservationId` |
| 2 | Wait for the worker's delivery | one record on `stock.reserved`, key `1`, content type `application/json`, outcome `applied` |
| 3 | Read the pick list | a line with that `reservationId`, product 1, quantity 2, pick by the reservation's `expiresAt` |

### TC-402 Taking the last units publishes StockReserved and StockDepleted

| # | Step | Expected result |
|---|---|---|
| 1 | Reserve all 4 units of product 2 | `201` |
| 2 | Wait for the deliveries | `stock.reserved` and `stock.depleted`, both with key `2`, both `applied`; a reorder for product 2 |

### TC-403 One product's events share a partition and keep their order

| # | Step | Expected result |
|---|---|---|
| 1 | Reserve 1 unit of product 3, three times | three `201` answers |
| 2 | Compare the three `stock.reserved` deliveries with key `3` | one partition, rising offsets; the pick list has the three reservations in the order they were made |

### TC-404 Nothing rejected or delivered twice

| # | Step | Expected result |
|---|---|---|
| 1 | After TC-401 to TC-403, list the outcomes | every delivery `applied`; none `rejected` or `duplicate` |

## Kafka outage and recovery (`warehouse-worker/test/e2e/kafkaOutage.e2e.test.ts`, optional)

Part of `npm run e2e:kafka`, which passes the Compose file (`KAFKA_COMPOSE_FILE`): the test stops and starts that
broker only. By hand: `docker compose -f kafka/docker-compose.yml stop kafka` and `... up -d --wait kafka`, with
product-service (profile `kafka`) and a worker consumer running.

### TC-405 Kafka down: the reservation is refused within seconds, and the stock is unchanged

| # | Step | Expected result |
|---|---|---|
| 1 | Reserve 1 unit of product 1 and wait for it on the pick list | `201`; on the pick list |
| 2 | Note the stock, stop Kafka, reserve 1 unit of product 1 | `503` in less than 8 s, `Retry-After: 5`, body `{"error":"Stock events are unavailable, try again later"}` |
| 3 | `GET /products/1` | the stock from step 2 |
| 4 | Keep Kafka stopped for 20 s in all | (longer than the client's default retries last) |

### TC-406 Kafka back: reservations succeed and the same consumer receives them

| # | Step | Expected result |
|---|---|---|
| 1 | Start Kafka, reserve 1 unit of product 1 (repeat after a `503` while the producer reconnects) | `201` within 30 s |
| 2 | Wait for the worker, without restarting it | the reservation on the pick list |

### TC-407 No refused reservation reaches the warehouse

| # | Step | Expected result |
|---|---|---|
| 1 | Read product 1's pick list after the reservation from TC-405 step 1 | exactly one line: the reservation from TC-406 |
| 2 | List the outcomes | every delivery `applied` |

## Contract (`checkout-web/test/pact`)

Each case names the provider state the request needs (set up by the verification test's `@State`
methods), the request checkout-web sends, and the answer it relies on. "Any" means the type matters,
not the example value.

### TC-301 Contract: get one product

| Field | Value |
|---|---|
| Provider state | a product exists (id 1, Claw hammer, 19.99, stock 25) |
| Request | `GET /products/1`, `Authorization: Bearer <any>` |
| Expected | `200`, JSON: `id`, `name`, `price` {`amount`, `currency`}, `stock` of the right types; checkout-web reads it as Claw hammer, 19.99 EUR, stock 25 |

### TC-302 Contract: 404 for a product that does not exist

| Field | Value |
|---|---|
| Provider state | no product exists (id 999) |
| Request | `GET /products/999` with a token |
| Expected | `404`, JSON `{"error": <any text>}`; checkout-web raises "product not found" |

### TC-303 Contract: several products by id in one request

| Field | Value |
|---|---|
| Provider state | products exist (ids 1, 2) |
| Request | `GET /products?ids=1,2` with a token |
| Expected | `200`, `{"products": [ ... ]}`, at least one product of the TC-301 shape, prices in EUR |

### TC-304 Contract: reserve stock for a product

| Field | Value |
|---|---|
| Provider state | a product exists (id 1, stock 25) |
| Request | `POST /products/1/reservations`, JSON `{"quantity":2}` with a token |
| Expected | `201`; `reservationId` (UUID), `productId` (integer), `quantity` `2`, `expiresAt` (ISO instant with milliseconds) |

### TC-305 Contract: 409 with the available stock when there is not enough

| Field | Value |
|---|---|
| Provider state | a product exists (id 2, Cordless drill, stock 1) |
| Request | `POST /products/2/reservations`, `{"quantity":5}` with a token |
| Expected | `409`; `{"error": <any text>, "available": <integer>}`; checkout-web raises "out of stock" with the available count |

### TC-306 Contract: 401 without a token

| Field | Value |
|---|---|
| Provider state | a product exists (id 1) |
| Request | `GET /products/1` **without** `Authorization` |
| Expected | `401`; `{"error": <any text>}` ("Missing or invalid token"); checkout-web raises "unauthorized" |

### TC-307 Contract (feature in progress): product discount

Runs only in the breaking-change demo (`PACT_DISCOUNTS=1`, `scripts/breaking-change-demo.mjs`).

| Field | Value |
|---|---|
| Provider state | a product exists (id 1) |
| Request | `GET /products/1` with a token |
| Expected by checkout-web | `200`; `id` (integer) and `discountPercent` (decimal, e.g. 10.5) |
| Today | product-service sends no `discountPercent`, so verification fails and `can-i-deploy` stops checkout-web from deploying: this is the expected outcome until the provider supports discounts |

## Event contract (`warehouse-worker/test/pact`)

A message case has no request: the provider state is set up, the provider does what publishes the event, and
the published message must match what warehouse-worker relies on. By hand: set up the state with the API, reserve,
and compare the logged message (TC-208) with the table.

### TC-311 Event contract: a StockReserved event puts the units on the pick list

| Field | Value |
|---|---|
| Provider state | stock is reserved (product 1, stock 25, quantity 2) |
| Action | reserve 2 units of product 1 |
| Expected metadata | `topic` `stock.reserved`, `key` digits only (the product id), `contentType` `application/json` |
| Expected body | `eventId`, `reservationId` (UUIDs), `productId`, `quantity` (integers), `expiresAt` (ISO instant, UTC); warehouse-worker adds one pick line for the reservation, pick by `expiresAt` |

### TC-312 Event contract: a StockDepleted event reorders the product

| Field | Value |
|---|---|
| Provider state | stock is reserved (product 1, stock 2, quantity 2) |
| Action | reserve 2 units of product 1: the last ones |
| Expected metadata | `topic` `stock.depleted`, `key` digits only, `contentType` `application/json` |
| Expected body | `eventId` (UUID), `productId` (integer), `occurredAt` (ISO instant, UTC); warehouse-worker opens one reorder for product 1 |

### TC-313 Event contract (feature in progress): pick zone on StockReserved

Runs only in the event breaking-change demo (`PACT_PICK_ZONES=1`, `scripts/breaking-change-demo.mjs event`), and
then replaces TC-311 (same description and provider state).

| Field | Value |
|---|---|
| Provider state | stock is reserved (product 1, stock 25, quantity 2) |
| Action | reserve 2 units of product 1 |
| Expected metadata | as TC-311 |
| Expected body | as TC-311, plus `pickZone` (aisle letter and two digits, e.g. `B07`) |
| Today | product-service publishes no `pickZone`, so verification fails (`Actual map is missing the following keys: pickZone`) and `can-i-deploy` stops warehouse-worker's feature version: the expected outcome until the provider publishes the field |
