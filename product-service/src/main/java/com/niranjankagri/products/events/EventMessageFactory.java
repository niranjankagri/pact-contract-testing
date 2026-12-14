package com.niranjankagri.products.events;

import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Factory: turns a {@link StockEvent} into the {@link EventMessage} that is sent. One place decides the topic, key
 * and JSON form of every event, so the publisher and the Pact verification produce exactly the same bytes.
 */
@Component
public class EventMessageFactory {

    public static final String STOCK_RESERVED = "stock.reserved";
    public static final String STOCK_DEPLETED = "stock.depleted";
    static final String CONTENT_TYPE = "application/json";

    /** Spring Boot's JSON mapper: instants as ISO-8601 text ("2026-10-16T10:15:00Z"), as in the HTTP API. */
    private final JsonMapper jsonMapper;

    public EventMessageFactory(JsonMapper jsonMapper) {
        this.jsonMapper = jsonMapper;
    }

    /** The message for one event. */
    public EventMessage toMessage(StockEvent event) {
        return new EventMessage(topicOf(event), String.valueOf(event.productId()), CONTENT_TYPE,
            jsonMapper.writeValueAsBytes(event));
    }

    /** Each event type has its own topic. (Java 17 has no pattern matching in switch, hence the if-chain.) */
    static String topicOf(StockEvent event) {
        if (event instanceof StockReserved) {
            return STOCK_RESERVED;
        }
        if (event instanceof StockDepleted) {
            return STOCK_DEPLETED;
        }
        throw new IllegalArgumentException("No topic for " + event.getClass().getSimpleName());
    }
}
