package com.niranjankagri.products.events;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * The demo's transport: logs each message instead of sending it to a broker. A real deployment would put a Kafka
 * (or queue) sender here; the message contract does not change, because it is checked on the {@link EventMessage},
 * before the transport.
 */
@Component
public class LoggingMessageSender implements MessageSender {

    private static final Logger log = LoggerFactory.getLogger(LoggingMessageSender.class);

    @Override
    public void send(EventMessage message) {
        log.info("event topic={} key={} payload={}", message.topic(), message.key(), message.payloadAsText());
    }
}
