package com.niranjankagri.products.reservation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.niranjankagri.products.events.EventMessage;
import com.niranjankagri.products.events.EventMessageFactory;
import com.niranjankagri.products.events.EventPublishException;
import com.niranjankagri.products.events.MessageSender;
import com.niranjankagri.products.events.RecordingMessageSender;
import com.niranjankagri.products.events.StockEventPublisher;
import com.niranjankagri.products.product.ProductNotFoundException;
import com.niranjankagri.products.product.ProductRepository;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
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

    @Test
    @DisplayName("[TC-213] StockReserved cannot be published: the reservation fails and the stock is as before")
    void tc213_unpublishedReservationIsUndone() {
        ReservationService failing = serviceWhoseTransportFailsOn("stock.reserved");

        assertThatThrownBy(() -> failing.reserve(2, 3))
            .isInstanceOf(EventPublishException.class)
            .hasMessage("Could not publish event to stock.reserved (key 2)");

        assertThat(repository.findById(2).orElseThrow().stock()).isEqualTo(4);
        assertThat(sent.sent()).isEmpty();
        // The units are free again: the same reservation succeeds once events can be published.
        assertThat(service.reserve(2, 3).quantity()).isEqualTo(3);
    }

    @Test
    @DisplayName("[TC-214] Only StockDepleted fails: the reservation stands, because the warehouse already has it")
    void tc214_reservationStandsWhenOnlyTheReorderEventFails() {
        ReservationService failing = serviceWhoseTransportFailsOn("stock.depleted");

        Reservation reservation = failing.reserve(2, 4);

        assertThat(reservation.quantity()).isEqualTo(4);
        assertThat(repository.findById(2).orElseThrow().stock()).isZero();
        assertThat(sent.sent()).extracting(EventMessage::topic).containsExactly("stock.reserved");
    }

    /** The same service, but its transport fails (as KafkaMessageSender does with Kafka down) on one topic. */
    private ReservationService serviceWhoseTransportFailsOn(String topic) {
        MessageSender transport = message -> {
            if (message.topic().equals(topic)) {
                throw new EventPublishException(message, new IllegalStateException("broker down"));
            }
            sent.send(message);
        };
        StockEventPublisher events = new StockEventPublisher(new EventMessageFactory(json), transport);
        return new ReservationService(repository, Clock.fixed(NOW, ZoneOffset.UTC), events);
    }
}
