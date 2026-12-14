package com.niranjankagri.products.pact;

import au.com.dius.pact.provider.MessageAndMetadata;
import au.com.dius.pact.provider.PactVerifyProvider;
import au.com.dius.pact.provider.junit5.HttpTestTarget;
import au.com.dius.pact.provider.junit5.MessageTestTarget;
import au.com.dius.pact.provider.junit5.PactVerificationContext;
import au.com.dius.pact.provider.junit5.PactVerificationInvocationContextProvider;
import au.com.dius.pact.provider.junitsupport.State;
import com.niranjankagri.products.events.EventMessage;
import com.niranjankagri.products.events.EventMessageFactory;
import com.niranjankagri.products.events.RecordingMessageSender;
import com.niranjankagri.products.product.Money;
import com.niranjankagri.products.product.Product;
import com.niranjankagri.products.product.ProductRepository;
import com.niranjankagri.products.reservation.ReservationService;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.apache.hc.core5.http.HttpRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.TestTemplate;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;

/**
 * Provider verification: Pact replays every interaction of every consumer's contract against the REAL
 * product-service (started by Spring on a random port) and compares the answers with what the consumer expects.
 *
 * Two kinds of contract, one provider name ("product-service"), so can-i-deploy covers both:
 * - HTTP interactions (checkout-web): sent to the running application;
 * - message interactions (warehouse-worker): no request; Pact calls the {@code @PactVerifyProvider} method named
 *   after the interaction, which runs the real code that publishes the event and returns the message it produced.
 *
 * Two subclasses choose where the contracts come from: the local pacts/ folder or the Pact Broker.
 * This class holds what both need: the targets, the request filter, the provider states and the message methods.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@Import(ProductPactVerificationBase.RecordingEvents.class)
abstract class ProductPactVerificationBase {

    /** A token product-service accepts (application.properties: app.api-tokens). */
    private static final String VALID_TOKEN = "Bearer dev-token-123";

    @LocalServerPort
    private int port;

    @Autowired
    private ProductRepository repository;

    @Autowired
    private ReservationService reservations;

    @Autowired
    private RecordingMessageSender sentEvents;

    /** Set by the "stock is reserved" provider state, used by the message methods below. */
    private long reservedProductId;
    private int reservedQuantity;

    /** Replaces the logging transport: the events the application publishes are kept for the message methods. */
    @TestConfiguration
    static class RecordingEvents {
        @Bean
        @Primary
        RecordingMessageSender recordingMessageSender() {
            return new RecordingMessageSender();
        }
    }

    /**
     * HTTP interactions go to the application on the random port; message interactions to the
     * {@code @PactVerifyProvider} methods of this package. Pact picks the target that supports each interaction.
     */
    @BeforeEach
    void setTarget(PactVerificationContext context) {
        // context is null when there are no pacts to verify (see @IgnoreNoPactsToVerify in the folder test).
        if (context != null) {
            context.setTarget(new HttpTestTarget("localhost", port));
            context.addAdditionalTarget(new MessageTestTarget(List.of(getClass().getPackageName())));
        }
        sentEvents.clear();
    }

    /**
     * One test per interaction. The request filter runs before the request is sent: the consumer's contract holds
     * an example token ("Bearer test-token") that is not valid here, so it is replaced with a valid one. Only if
     * the interaction HAS the header: the "without a token" interaction must stay without one and get 401.
     * A message interaction has no request ({@code request} is null).
     */
    @TestTemplate
    @ExtendWith(PactVerificationInvocationContextProvider.class)
    void verifyInteraction(PactVerificationContext context, HttpRequest request) {
        if (context == null) {
            return;
        }
        if (request != null && request.containsHeader("Authorization")) {
            request.setHeader("Authorization", VALID_TOKEN);
        }
        context.verifyInteraction();
    }

    // --- Provider states: put the data the consumer described into the repository before the interaction. ---

    /** "a product exists" {id, name, price, stock}: exactly this product, nothing else. */
    @State("a product exists")
    void productExists(Map<String, Object> params) {
        repository.deleteAll();
        repository.save(product(params));
    }

    /** "no product exists" {id}: an empty catalogue, so the id is unknown. */
    @State("no product exists")
    void noProductExists(Map<String, Object> params) {
        repository.deleteAll();
    }

    /** "products exist" {ids}: one product per id, with demo values. */
    @State("products exist")
    void productsExist(Map<String, Object> params) {
        repository.deleteAll();
        @SuppressWarnings("unchecked")
        List<Number> ids = (List<Number>) params.get("ids");
        ids.forEach(id -> repository.save(product(Map.of("id", id, "name", "Product " + id, "price", 9.99,
            "stock", 10))));
    }

    /**
     * "stock is reserved" {productId, stock, quantity}: the product exists with this stock; the message method then
     * reserves {@code quantity} units through the real ReservationService. With quantity == stock the reservation
     * takes the last unit, so StockDepleted is published too.
     */
    @State("stock is reserved")
    void stockIsReserved(Map<String, Object> params) {
        reservedProductId = ((Number) params.get("productId")).longValue();
        reservedQuantity = ((Number) params.get("quantity")).intValue();
        repository.deleteAll();
        repository.save(product(Map.of("id", reservedProductId, "stock", params.get("stock"))));
    }

    // --- Message interactions: the method's value must match the consumer's interaction description. ---

    /** Reserves stock with the real service and returns the StockReserved message it published. */
    @PactVerifyProvider("a StockReserved event")
    MessageAndMetadata stockReservedEvent() {
        return publishedOn(EventMessageFactory.STOCK_RESERVED);
    }

    /** Reserves the last unit with the real service and returns the StockDepleted message it published. */
    @PactVerifyProvider("a StockDepleted event")
    MessageAndMetadata stockDepletedEvent() {
        return publishedOn(EventMessageFactory.STOCK_DEPLETED);
    }

    /** Runs the reservation from the provider state and hands Pact the message published on the topic. */
    private MessageAndMetadata publishedOn(String topic) {
        reservations.reserve(reservedProductId, reservedQuantity);
        EventMessage message = sentEvents.lastOn(topic)
            .orElseThrow(() -> new AssertionError("product-service published nothing on " + topic));
        return new MessageAndMetadata(message.payload(), Map.of(
            "topic", message.topic(),
            "key", message.key(),
            "contentType", message.contentType()));
    }

    /** Builds a product from provider-state parameters (JSON numbers arrive as Integer, Long or Double). */
    private static Product product(Map<String, Object> params) {
        long id = ((Number) params.get("id")).longValue();
        String name = (String) params.getOrDefault("name", "Product " + id);
        BigDecimal price = new BigDecimal(String.valueOf(params.getOrDefault("price", "9.99")));
        int stock = ((Number) params.getOrDefault("stock", 10)).intValue();
        return new Product(id, name, "Created by a Pact provider state", "tools", new Money(price, "EUR"), stock,
            Instant.parse("2026-09-01T08:00:00Z"));
    }
}
