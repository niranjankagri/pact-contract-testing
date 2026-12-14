package com.niranjankagri.products.reservation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.niranjankagri.products.events.EventMessage;
import com.niranjankagri.products.events.EventMessageFactory;
import com.niranjankagri.products.events.RecordingMessageSender;
import com.niranjankagri.products.events.StockEventPublisher;
import com.niranjankagri.products.product.ProductNotFoundException;
import com.niranjankagri.products.product.ProductRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Unit tests of the reservation rules, with a fixed clock and the demo catalogue (no Spring). */
class ReservationServiceTest {

    private static final Instant NOW = Instant.parse("2026-10-16T10:00:00Z");

    private ProductRepository repository;
    private ReservationService service;
    private final JsonMapper json = JsonMapper.builder().build();
    private final RecordingMessageSender sent = new RecordingMessageSender();

    /** A fresh demo catalogue, a fixed clock and a recording event transport for every test. */
    @BeforeEach
    void setUp() {
        repository = new ProductRepository();
        StockEventPublisher events = new StockEventPublisher(new EventMessageFactory(json), sent);
        service = new ReservationService(repository, Clock.fixed(NOW, ZoneOffset.UTC), events);
    }

    /** A reservation holds the units for 15 minutes and lowers the stock by the quantity. */
    @Test
    void reservesUnitsAndLowersTheStock() {
        Reservation reservation = service.reserve(2, 3);

        assertThat(reservation.productId()).isEqualTo(2);
        assertThat(reservation.quantity()).isEqualTo(3);
        assertThat(reservation.expiresAt()).isEqualTo(NOW.plus(ReservationService.HOLD_TIME));
        assertThat(repository.findById(2).orElseThrow().stock()).isEqualTo(1);
    }

    /** The last units can be reserved; one more is refused with 0 available. */
    @Test
    void reservesTheLastUnitButNotMore() {
        service.reserve(2, 4);

        assertThatThrownBy(() -> service.reserve(2, 1))
            .isInstanceOf(InsufficientStockException.class)
            .extracting(e -> ((InsufficientStockException) e).getAvailable())
            .isEqualTo(0);
    }

    /** An unknown product is refused with ProductNotFoundException. */
    @Test
    void refusesAnUnknownProduct() {
        assertThatThrownBy(() -> service.reserve(404, 1)).isInstanceOf(ProductNotFoundException.class);
    }

    /** A reservation publishes one StockReserved event that names the same reservation, product and quantity. */
    @Test
    void publishesStockReservedForTheReservation() {
        Reservation reservation = service.reserve(2, 3);

        assertThat(sent.sent()).extracting(EventMessage::topic).containsExactly("stock.reserved");
        JsonNode event = json.readTree(sent.sent().get(0).payload());
        assertThat(event.get("reservationId").asString()).isEqualTo(reservation.reservationId().toString());
        assertThat(event.get("productId").asLong()).isEqualTo(2);
        assertThat(event.get("quantity").asInt()).isEqualTo(3);
        assertThat(event.get("expiresAt").asString()).isEqualTo(reservation.expiresAt().toString());
    }

    /** Taking the last unit publishes StockDepleted, after StockReserved. */
    @Test
    void publishesStockDepletedWhenTheLastUnitIsTaken() {
        service.reserve(2, 4);

        assertThat(sent.sent()).extracting(EventMessage::topic).containsExactly("stock.reserved", "stock.depleted");
    }

    /** A refused reservation changes no stock, so it publishes nothing. */
    @Test
    void publishesNothingWhenTheReservationIsRefused() {
        assertThatThrownBy(() -> service.reserve(2, 5)).isInstanceOf(InsufficientStockException.class);
        assertThatThrownBy(() -> service.reserve(404, 1)).isInstanceOf(ProductNotFoundException.class);

        assertThat(sent.sent()).isEmpty();
    }
}
