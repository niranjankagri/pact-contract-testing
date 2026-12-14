package com.niranjankagri.products.events;

import java.time.Instant;
import java.util.UUID;

/**
 * Units were taken out of stock for a checkout (topic {@value EventMessageFactory#STOCK_RESERVED}). The warehouse
 * puts them on a pick list.
 *
 * @param eventId        unique event id
 * @param occurredAt     when the reservation was made
 * @param reservationId  the reservation (the same id checkout-web got back from POST /products/{id}/reservations)
 * @param productId      the reserved product
 * @param quantity       reserved units
 * @param expiresAt      when the hold ends unless the order is placed
 */
public record StockReserved(UUID eventId, Instant occurredAt, UUID reservationId, long productId, int quantity,
                            Instant expiresAt) implements StockEvent {
}
