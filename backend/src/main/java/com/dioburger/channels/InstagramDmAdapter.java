package com.dioburger.channels;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.client.WebClient;

/**
 * Canal Instagram Direct (mensajes privados a la cuenta profesional de Instagram del local,
 * ADR-016). Webhook con {@code object: "instagram"}; responde por la Graph API de Facebook con
 * el token de la página vinculada a la cuenta de Instagram.
 */
@Component
public class InstagramDmAdapter extends MetaMessagingAdapter {

    /** Límite de texto de Instagram Messaging (más corto que Messenger). */
    public static final int LIMITE_CARACTERES = 1000;

    public InstagramDmAdapter(
            WebClient webClient,
            @Value("${app.meta.dry-run-send:false}") boolean dryRunSend,
            @Value("${app.meta.graph-api-version:v20.0}") String graphApiVersion) {
        super(webClient, dryRunSend, graphApiVersion);
    }

    @Override
    public ChannelName getChannelName() {
        return ChannelName.INSTAGRAM_DM;
    }

    @Override
    protected String objetoWebhook() {
        return "instagram";
    }

    @Override
    public int limiteCaracteres() {
        return LIMITE_CARACTERES;
    }
}
