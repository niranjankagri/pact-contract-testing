package com.niranjankagri.products.product;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.stereotype.Repository;

/**
 * In-memory product store, filled with demo data at start. A real service would use a database; the Pact
 * provider tests prepare their data through {@link #save} and {@link #deleteAll} (provider states).
 */
@Repository
public class ProductRepository {

    private final Map<Long, Product> products = new ConcurrentHashMap<>();

    /** Starts with the demo catalogue. */
    public ProductRepository() {
        loadDemoCatalogue();
    }

    /**
     * Puts the demo catalogue back. Not final: Spring wraps a {@code @Repository} in a proxy (exception
     * translation, active once spring-tx is on the classpath, which spring-kafka brings), and a final method would
     * run on the proxy's own empty fields instead of this object.
     */
    public void seed() {
        loadDemoCatalogue();
    }

    /** The constructor calls this private method rather than {@link #seed()}, which a subclass could override. */
    private void loadDemoCatalogue() {
        products.clear();
        Instant added = Instant.parse("2026-09-01T08:00:00Z");
        List.of(
                new Product(1, "Claw hammer", "16 oz steel claw hammer", "tools", Money.eur("19.99"), 25, added),
                new Product(2, "Cordless drill", "18 V drill with two batteries", "tools", Money.eur("89.00"), 4, added),
                new Product(3, "Safety goggles", "Anti-fog, EN 166", "safety", Money.eur("7.50"), 120, added))
            .forEach(product -> products.put(product.id(), product));
    }

    /** The product with this id, or empty. */
    public Optional<Product> findById(long id) {
        return Optional.ofNullable(products.get(id));
    }

    public Collection<Product> findAll() {
        return products.values();
    }

    /** Stores or replaces a product by id; provider states use it to set up the data an interaction needs. */
    public Product save(Product product) {
        products.put(product.id(), product);
        return product;
    }

    /** Empties the catalogue (the "no products" provider state). */
    public void deleteAll() {
        products.clear();
    }
}
