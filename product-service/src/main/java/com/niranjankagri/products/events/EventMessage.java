package com.niranjankagri.products.events;

import java.nio.charset.StandardCharsets;

/**
 * An event as it goes over the wire, independent of the transport (Kafka, a queue, ...): where it goes, its key,
 * its content type and its body. This is what the Pact message contract verifies.
 *
 * @param topic        destination, e.g. "stock.reserved"
 * @param key          partition key (the product id): events of one product stay in order
 * @param contentType  always "application/json" here
 * @param payload      the body bytes
 */
public record EventMessage(String topic, String key, String contentType, byte[] payload) {

    /** The body as text, for logs. */
    public String payloadAsText() {
        return new String(payload, StandardCharsets.UTF_8);
    }
}
