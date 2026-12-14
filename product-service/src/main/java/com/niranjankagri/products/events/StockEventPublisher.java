package com.niranjankagri.products.events;

import org.springframework.stereotype.Component;

/** Publishes stock events: the factory builds the message, the sender delivers it. */
@Component
public class StockEventPublisher {

    private final EventMessageFactory factory;
    private final MessageSender sender;

    public StockEventPublisher(EventMessageFactory factory, MessageSender sender) {
        this.factory = factory;
        this.sender = sender;
    }

    public void publish(StockEvent event) {
        sender.send(factory.toMessage(event));
    }
}
