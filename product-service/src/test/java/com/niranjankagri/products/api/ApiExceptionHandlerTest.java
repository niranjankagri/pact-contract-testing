package com.niranjankagri.products.api;

import static org.assertj.core.api.Assertions.assertThat;

import com.niranjankagri.products.events.EventMessage;
import com.niranjankagri.products.events.EventPublishException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Unit test of the 503 answer; the other error bodies are covered through the API (ProductApiTest). */
class ApiExceptionHandlerTest {

    @Test
    @DisplayName("[TC-215] An unpublished event is 503 with Retry-After, and the body names no topic or broker")
    void tc215_eventsUnavailableIs503WithRetryAfter() {
        EventMessage message = new EventMessage("stock.reserved", "2", "application/json",
            "{}".getBytes(StandardCharsets.UTF_8));

        ResponseEntity<Map<String, Object>> response = new ApiExceptionHandler()
            .eventsUnavailable(new EventPublishException(message, new IllegalStateException("localhost:9092")));

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(response.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("5");
        assertThat(response.getBody())
            .containsExactly(Map.entry("error", "Stock events are unavailable, try again later"));
    }
}
