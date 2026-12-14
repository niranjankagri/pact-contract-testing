package com.niranjankagri.products.events;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Unit tests of the wire form of the stock events: topic, key, content type and JSON fields (no Spring). */
class EventMessageFactoryTest {

    private static final UUID EVENT_ID = UUID.fromString("6f1c2a52-8a43-4c0e-9d5b-1d2f3e4a5b6c");
    private static final UUID RESERVATION_ID = UUID.fromString("0b7e8f3c-1d2a-4b5c-8e9f-a1b2c3d4e5f6");
    private static final Instant NOW = Instant.parse("2026-10-16T10:00:00Z");

    private final JsonMapper json = JsonMapper.builder().build();
    private final EventMessageFactory factory = new EventMessageFactory(json);

    @Test
    @DisplayName("[TC-208] StockReserved goes to stock.reserved, keyed by product, with ISO-8601 instants")
    void tc208_stockReservedMessage() {
        EventMessage message = factory.toMessage(new StockReserved(EVENT_ID, NOW, RESERVATION_ID, 7, 2,
            NOW.plusSeconds(900)));

        assertThat(message.topic()).isEqualTo("stock.reserved");
        assertThat(message.key()).isEqualTo("7");
        assertThat(message.contentType()).isEqualTo("application/json");
        JsonNode body = json.readTree(message.payload());
        assertThat(body.propertyNames()).containsExactlyInAnyOrder("eventId", "occurredAt", "reservationId",
            "productId", "quantity", "expiresAt");
        assertThat(body.get("eventId").asString()).isEqualTo(EVENT_ID.toString());
        assertThat(body.get("occurredAt").asString()).isEqualTo("2026-10-16T10:00:00Z");
        assertThat(body.get("expiresAt").asString()).isEqualTo("2026-10-16T10:15:00Z");
        assertThat(body.get("productId").asLong()).isEqualTo(7);
        assertThat(body.get("quantity").asInt()).isEqualTo(2);
    }

    @Test
    @DisplayName("[TC-209] StockDepleted goes to stock.depleted with only id, time and product")
    void tc209_stockDepletedMessage() {
        EventMessage message = factory.toMessage(new StockDepleted(EVENT_ID, NOW, 7));

        assertThat(message.topic()).isEqualTo("stock.depleted");
        assertThat(message.key()).isEqualTo("7");
        JsonNode body = json.readTree(message.payload());
        assertThat(body.propertyNames()).containsExactlyInAnyOrder("eventId", "occurredAt", "productId");
    }
}
