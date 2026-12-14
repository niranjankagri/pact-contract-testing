package com.niranjankagri.products.reservation;

import com.niranjankagri.products.events.EventPublishException;
import com.niranjankagri.products.events.StockDepleted;
import com.niranjankagri.products.events.StockEventPublisher;
import com.niranjankagri.products.events.StockReserved;
import com.niranjankagri.products.product.Product;
import com.niranjankagri.products.product.ProductNotFoundException;
import com.niranjankagri.products.product.ProductRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/** Takes units out of stock for a checkout, and tells the warehouse (stock events). */
@Service
public class ReservationService {

    static final Duration HOLD_TIME = Duration.ofMinutes(15);

    private static final Logger log = LoggerFactory.getLogger(ReservationService.class);

    private final ProductRepository repository;
    private final Clock clock;
    private final StockEventPublisher events;

    /** The clock is injected so tests can fix the reservation's expiry time. */
    public ReservationService(ProductRepository repository, Clock clock, StockEventPublisher events) {
        this.repository = repository;
        this.clock = clock;
        this.events = events;
    }

    /**
     * Reserves {@code quantity} units of the product. {@code synchronized}: two checkouts must never both get the
     * last unit (check and update are one step). Publishes {@link StockReserved}, and {@link StockDepleted} when
     * the last unit is taken.
     *
     * <p>If StockReserved cannot be published (Kafka down), the stock change is undone and the reservation fails:
     * the warehouse never heard of it, so keeping it would hold units nobody picks. If only StockDepleted fails, the
     * reservation stands (the warehouse already has StockReserved) and the missed reorder is logged; an outbox would
     * retry it.
     *
     * @throws ProductNotFoundException    unknown product (404)
     * @throws InsufficientStockException  not enough units (409)
     * @throws EventPublishException       StockReserved could not be published; nothing was reserved (503)
     */
    public synchronized Reservation reserve(long productId, int quantity) {
        Product product = repository.findById(productId).orElseThrow(() -> new ProductNotFoundException(productId));
        if (product.stock() < quantity) {
            throw new InsufficientStockException(productId, quantity, product.stock());
        }
        int left = product.stock() - quantity;
        repository.save(product.withStock(left));
        Instant now = clock.instant();
        Reservation reservation = new Reservation(UUID.randomUUID(), productId, quantity, now.plus(HOLD_TIME));

        // Events after the stock change, in this order: the warehouse picks the units, then reorders.
        try {
            events.publish(new StockReserved(UUID.randomUUID(), now, reservation.reservationId(), productId,
                quantity, reservation.expiresAt()));
        } catch (EventPublishException e) {
            repository.save(product); // undo: the stock as it was before this reservation
            throw e;
        }
        if (left == 0) {
            try {
                events.publish(new StockDepleted(UUID.randomUUID(), now, productId));
            } catch (EventPublishException e) {
                log.error("Reservation {} kept, but StockDepleted for product {} was not published; no reorder",
                    reservation.reservationId(), productId, e);
            }
        }
        return reservation;
    }
}
