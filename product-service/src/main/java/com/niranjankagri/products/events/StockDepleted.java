package com.niranjankagri.products.events;

import java.time.Instant;
import java.util.UUID;

/**
 * A reservation took the last unit of a product (topic {@value EventMessageFactory#STOCK_DEPLETED}). The warehouse
 * orders more.
 *
 * @param eventId     unique event id
 * @param occurredAt  when the stock reached zero
 * @param productId   the product that is now out of stock
 */
public record StockDepleted(UUID eventId, Instant occurredAt, long productId) implements StockEvent {
}
