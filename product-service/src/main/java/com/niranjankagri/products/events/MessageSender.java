package com.niranjankagri.products.events;

/**
 * The transport: sends a finished message. An interface, so the transport can change (Kafka in production, a
 * recording sender in the Pact verification) without touching the code that creates events.
 */
public interface MessageSender {

    void send(EventMessage message);
}
