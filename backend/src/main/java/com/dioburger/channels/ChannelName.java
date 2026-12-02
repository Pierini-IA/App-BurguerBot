package com.dioburger.channels;

/**
 * Canales de Meta soportados por la integración directa (sin n8n).
 * Cada valor tiene un "slug" que es el que aparece en la URL del webhook
 * ({@code /api/webhooks/meta/{slug}/{telefonoLocal}}).
 *
 * <p>Hay dos familias (ADR-016): los <b>chats privados</b> (WhatsApp, Instagram Direct y
 * Messenger), donde el bot toma pedidos con todas las tools, y los <b>comentarios públicos</b>
 * de Instagram/Facebook, donde solo informa e invita a escribir por privado.</p>
 *
 * @author Dio Burger Team
 * @version 1.1.0
 */
public enum ChannelName {

    WHATSAPP("whatsapp", "WhatsApp", true),
    INSTAGRAM_COMMENT("instagram-comment", "Comentarios de Instagram", false),
    FACEBOOK_COMMENT("facebook-comment", "Comentarios de Facebook", false),
    /** Mensajes directos de Instagram (Instagram Messaging, ADR-016). */
    INSTAGRAM_DM("instagram", "Instagram", true),
    /** Mensajes a la página de Facebook (Messenger Platform, ADR-016). */
    MESSENGER("messenger", "Messenger", true);

    private final String slug;
    private final String nombreVisible;
    private final boolean conversacional;

    ChannelName(String slug, String nombreVisible, boolean conversacional) {
        this.slug = slug;
        this.nombreVisible = nombreVisible;
        this.conversacional = conversacional;
    }

    public String getSlug() {
        return slug;
    }

    /** Nombre para mostrarle a una persona ("WhatsApp", "Instagram", "Messenger"...). */
    public String getNombreVisible() {
        return nombreVisible;
    }

    /**
     * Chat privado con el cliente (WhatsApp, Instagram Direct, Messenger): el bot usa las tools
     * completas y hay memoria de conversación, buffer de mensajes y ventana de 24 h de Meta para
     * los mensajes libres. {@code false} = comentario público (tools de solo lectura).
     */
    public boolean esConversacional() {
        return conversacional;
    }

    /**
     * Resuelve un canal a partir del slug recibido en la URL del webhook.
     *
     * @param slug segmento de URL (ej. "whatsapp")
     * @return canal correspondiente
     * @throws IllegalArgumentException si el slug no corresponde a ningún canal soportado
     */
    public static ChannelName fromSlug(String slug) {
        for (ChannelName value : values()) {
            if (value.slug.equals(slug)) {
                return value;
            }
        }
        throw new IllegalArgumentException("Canal de Meta desconocido: " + slug);
    }
}
