package com.dioburger.channels;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;

/**
 * Canal Messenger (mensajes privados a la página de Facebook del local, ADR-016).
 * Webhook con {@code object: "page"}; responde con el token de la página.
 */
@Component
public class MessengerAdapter extends MetaMessagingAdapter {

    /** Límite de texto de la Send API de Messenger. */
    public static final int LIMITE_CARACTERES = 2000;

    public MessengerAdapter(
            WebClient webClient,
            @Value("${app.meta.dry-run-send:false}") boolean dryRunSend,
            @Value("${app.meta.graph-api-version:v20.0}") String graphApiVersion) {
        super(webClient, dryRunSend, graphApiVersion);
    }

    @Override
    public ChannelName getChannelName() {
        return ChannelName.MESSENGER;
    }

    @Override
    protected String objetoWebhook() {
        return "page";
    }

    @Override
    public int limiteCaracteres() {
        return LIMITE_CARACTERES;
    }
}
