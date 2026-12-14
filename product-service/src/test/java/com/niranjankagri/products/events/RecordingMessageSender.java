package com.niranjankagri.products.events;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Test double for the transport: keeps every message instead of sending it. Used by the unit tests and by the Pact
 * message verification, which hands the recorded message to Pact.
 */
public class RecordingMessageSender implements MessageSender {

    private final List<EventMessage> sent = new ArrayList<>();

    @Override
    public synchronized void send(EventMessage message) {
        sent.add(message);
    }

    /** All messages so far, oldest first. */
    public synchronized List<EventMessage> sent() {
        return List.copyOf(sent);
    }

    /** The last message sent to the topic, if any. */
    public synchronized Optional<EventMessage> lastOn(String topic) {
        for (int i = sent.size() - 1; i >= 0; i--) {
            if (sent.get(i).topic().equals(topic)) {
                return Optional.of(sent.get(i));
            }
        }
        return Optional.empty();
    }

    public synchronized void clear() {
        sent.clear();
    }
}
