package com.niranjankagri.products.events;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.KafkaException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;
import org.springframework.stereotype.Component;

/**
 * The Kafka transport, used when {@code app.events.transport=kafka} (the "kafka" profile). It writes the
 * {@link EventMessage} exactly as the message contract describes it: the topic, the product id as the record key (so
 * one product's events stay in order on one partition), the JSON body as the value, and the content type as a
 * header.
 *
 * <p>The send waits for the broker's acknowledgement, so a reservation whose event could not be written fails
 * instead of losing the event silently. The "kafka" profile makes the producer give up on a record after 5 s
 * ({@code delivery.timeout.ms}), before this class stops waiting ({@link #SEND_TIMEOUT}): a send reported as failed
 * has been dropped by the producer and is not written later. A production service would write the event to an
 * outbox table in the same transaction as the reservation; integration-testing-testcontainers shows that pattern.
 */
@Component
@ConditionalOnProperty(name = "app.events.transport", havingValue = "kafka")
public class KafkaMessageSender implements MessageSender {
    /** The header that carries {@link EventMessage#contentType()}. */
    public static final String CONTENT_TYPE_HEADER = "contentType";

    private static final Logger log = LoggerFactory.getLogger(KafkaMessageSender.class);
    /** How long a send may take; longer than the producer's own delivery timeout in the "kafka" profile. */
    public static final Duration SEND_TIMEOUT = Duration.ofSeconds(10);

    private final KafkaTemplate<String, byte[]> kafka;

    /** Spring injects the template that Spring Boot configures from {@code spring.kafka.*}. */
    public KafkaMessageSender(KafkaTemplate<String, byte[]> kafka) {
        this.kafka = kafka;
    }

    @Override
    public void send(EventMessage message) {
        ProducerRecord<String, byte[]> record =
            new ProducerRecord<>(message.topic(), message.key(), message.payload());
        record.headers().add(CONTENT_TYPE_HEADER, message.contentType().getBytes(StandardCharsets.UTF_8));
        try {
            SendResult<String, byte[]> result =
                kafka.send(record).get(SEND_TIMEOUT.toMillis(), TimeUnit.MILLISECONDS);
            log.info("event sent topic={} key={} partition={} offset={}", message.topic(), message.key(),
                result.getRecordMetadata().partition(), result.getRecordMetadata().offset());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new EventPublishException(message, e);
        } catch (ExecutionException | TimeoutException e) {
            throw new EventPublishException(message, e);
        } catch (KafkaException | org.springframework.kafka.KafkaException e) {
            // send() itself fails, without a future, when the topic's partitions are unknown and the broker is away
            // for max.block.ms ("Topic ... not present in metadata"): the same outage, so the same failure.
            throw new EventPublishException(message, e);
        }
    }
}
