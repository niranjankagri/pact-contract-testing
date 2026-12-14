package com.niranjankagri.products.events;

/** The transport did not confirm an event in time (broker down, timeout): the caller must not assume it was sent. */
public class EventPublishException extends RuntimeException {
    /** Names the topic and key, so the log says which event was lost. */
    public EventPublishException(EventMessage message, Throwable cause) {
        super("Could not publish event to " + message.topic() + " (key " + message.key() + ")", cause);
    }
}
