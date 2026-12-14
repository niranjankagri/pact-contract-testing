package com.niranjankagri.products.events;

import java.time.Instant;
import java.util.UUID;

/**
 * An event product-service publishes when stock changes. Consumers (warehouse-worker) receive it as JSON; the Pact
 * message contract in pacts/ fixes which fields they rely on.
 * <p>
 * Sealed: every event type is listed here, and {@link EventMessageFactory#topicOf} gives each one its topic.
 */
public sealed interface StockEvent permits StockReserved, StockDepleted {

    /** Unique per event: consumers use it to ignore a message delivered twice. */
    UUID eventId();

    /** When the change happened (product-service's clock, UTC). */
    Instant occurredAt();

    /** The product whose stock changed; also the message key, so one product's events stay in order. */
    long productId();
}
