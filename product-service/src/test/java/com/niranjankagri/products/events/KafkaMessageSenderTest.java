package com.niranjankagri.products.events;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.CompletableFuture;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.clients.producer.RecordMetadata;
import org.apache.kafka.common.TopicPartition;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.kafka.autoconfigure.KafkaAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;

/**
 * Unit tests of the Kafka transport (no broker: the template is a mock) and of the choice between the transports.
 * The real broker is used by the optional end-to-end flow (npm run e2e:kafka).
 */
class KafkaMessageSenderTest {

    private static final byte[] PAYLOAD = "{\"productId\":7}".getBytes(StandardCharsets.UTF_8);
    private static final EventMessage MESSAGE = new EventMessage("stock.reserved", "7", "application/json", PAYLOAD);

    @SuppressWarnings("unchecked")
    private final KafkaTemplate<String, byte[]> kafka = mock(KafkaTemplate.class);
    private final KafkaMessageSender sender = new KafkaMessageSender(kafka);

    @Test
    @DisplayName("[TC-210] Kafka record: the message's topic, the product id as key, the JSON as value, content type header")
    @SuppressWarnings("unchecked")
    void tc210_writesTheRecordTheContractDescribes() {
        when(kafka.send(any(ProducerRecord.class))).thenReturn(CompletableFuture.completedFuture(acknowledged()));

        sender.send(MESSAGE);

        ArgumentCaptor<ProducerRecord<String, byte[]>> sent = ArgumentCaptor.forClass(ProducerRecord.class);
        verify(kafka).send(sent.capture());
        ProducerRecord<String, byte[]> record = sent.getValue();
        assertThat(record.topic()).isEqualTo("stock.reserved");
        assertThat(record.key()).isEqualTo("7");
        assertThat(record.value()).isEqualTo(PAYLOAD);
        assertThat(new String(record.headers().lastHeader("contentType").value(), StandardCharsets.UTF_8))
            .isEqualTo("application/json");
    }

    @Test
    @DisplayName("[TC-211] A send the broker does not confirm fails the publish, naming topic and key")
    @SuppressWarnings("unchecked")
    void tc211_unconfirmedSendFails() {
        when(kafka.send(any(ProducerRecord.class)))
            .thenReturn(CompletableFuture.failedFuture(new IllegalStateException("broker down")));

        assertThatThrownBy(() -> sender.send(MESSAGE))
            .isInstanceOf(EventPublishException.class)
            .hasMessage("Could not publish event to stock.reserved (key 7)")
            .hasRootCauseMessage("broker down");
    }

    @Test
    @DisplayName("[TC-212] The log transport is the default; app.events.transport=kafka selects the Kafka sender")
    void tc212_transportChosenByProperty() {
        ApplicationContextRunner runner = new ApplicationContextRunner()
            .withConfiguration(AutoConfigurations.of(KafkaAutoConfiguration.class))
            .withUserConfiguration(LoggingMessageSender.class, KafkaMessageSender.class);

        runner.run(context -> assertThat(context).getBean(MessageSender.class)
            .isInstanceOf(LoggingMessageSender.class));
        runner.withPropertyValues("app.events.transport=kafka")
            .run(context -> assertThat(context).getBean(MessageSender.class)
                .isInstanceOf(KafkaMessageSender.class));
    }

    private static SendResult<String, byte[]> acknowledged() {
        RecordMetadata metadata = new RecordMetadata(new TopicPartition("stock.reserved", 1), 0, 0, 0, 0, 0);
        return new SendResult<>(new ProducerRecord<>("stock.reserved", "7", PAYLOAD), metadata);
    }
}
