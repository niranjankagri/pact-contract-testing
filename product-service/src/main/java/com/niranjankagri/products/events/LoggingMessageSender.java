package com.niranjankagri.products.events;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * The default transport: logs each message instead of sending it to a broker. {@link KafkaMessageSender} replaces it
 * when {@code app.events.transport=kafka} (the "kafka" profile); the message contract does not change, because it is
 * checked on the {@link EventMessage}, before the transport.
 */
@Component
@ConditionalOnProperty(name = "app.events.transport", havingValue = "log", matchIfMissing = true)
public class LoggingMessageSender implements MessageSender {

    private static final Logger log = LoggerFactory.getLogger(LoggingMessageSender.class);

    @Override
    public void send(EventMessage message) {
        log.info("event topic={} key={} payload={}", message.topic(), message.key(), message.payloadAsText());
    }
}
