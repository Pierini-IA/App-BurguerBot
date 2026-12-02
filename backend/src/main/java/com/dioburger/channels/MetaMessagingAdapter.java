package com.dioburger.channels;

import com.dioburger.channels.support.JsonNav;
import com.dioburger.model.entity.ConfiguracionLocal;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.reactive.function.client.WebClient;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Base de los canales de mensajería privada de Meta que comparten formato (ADR-016):
 * Messenger ({@code object: "page"}) e Instagram Direct ({@code object: "instagram"}).
 *
 * <p><b>Entrada</b>: {@code entry[].messaging[]} con {@code sender.id} (PSID en Messenger,
 * IGSID en Instagram), {@code message.mid}, {@code message.text} y {@code message.attachments[]}.
 * Se ignoran los ecos ({@code is_echo}: lo que manda la propia página), los mensajes borrados o
 * no soportados y los eventos sin mensaje (leídos, reacciones, postbacks).</p>
 *
 * <p><b>Salida</b>: {@code POST /{version}/{page-id | me}/messages} con el token de la página
 * del local, {@code messaging_type: RESPONSE} (respuesta dentro de la ventana de 24 h). Si el
 * texto supera el límite del canal se parte en varios mensajes, cortando en saltos de línea o
 * espacios. Nunca lanza: sin credenciales o si Meta rechaza, {@link ResultadoEnvio#fallido}.</p>
 */
@Slf4j
public abstract class MetaMessagingAdapter implements ChannelAdapter {

    private final WebClient webClient;
    private final boolean dryRunSend;
    private final String graphApiVersion;

    protected MetaMessagingAdapter(WebClient webClient, boolean dryRunSend, String graphApiVersion) {
        this.webClient = webClient;
        this.dryRunSend = dryRunSend;
        this.graphApiVersion = graphApiVersion;
    }

    /** Valor de {@code object} que manda Meta para este canal ("page" o "instagram"). */
    protected abstract String objetoWebhook();

    /** Máximo de caracteres por mensaje que acepta Meta en este canal. */
    public abstract int limiteCaracteres();

    // ==================== Entrada ====================

    @Override
    public NormalizedMessage parse(Map<String, Object> payload) {
        List<NormalizedMessage> mensajes = parseAll(payload);
        return mensajes.isEmpty() ? null : mensajes.get(0);
    }

    @Override
    public List<NormalizedMessage> parseAll(Map<String, Object> payload) {
        if (payload == null || !objetoWebhook().equals(payload.get("object"))) {
            return List.of();
        }
        List<Map<String, Object>> entries = JsonNav.asListOfMaps(payload.get("entry"));
        if (entries == null) {
            return List.of();
        }

        List<NormalizedMessage> resultado = new ArrayList<>();
        for (Map<String, Object> entry : entries) {
            // Página (Messenger) o cuenta profesional de Instagram que recibió el mensaje.
            String cuentaId = JsonNav.asString(entry.get("id"));
            List<Map<String, Object>> eventos = JsonNav.asListOfMaps(entry.get("messaging"));
            if (eventos == null) {
                continue;
            }
            for (Map<String, Object> evento : eventos) {
                NormalizedMessage mensaje = parseEvento(evento, cuentaId);
                if (mensaje != null) {
                    resultado.add(mensaje);
                }
            }
        }
        return resultado;
    }

    private NormalizedMessage parseEvento(Map<String, Object> evento, String cuentaId) {
        Map<String, Object> message = JsonNav.asMap(evento.get("message"));
        if (message == null) {
            return null; // read, delivery, reaction, postback...
        }
        if (Boolean.TRUE.equals(message.get("is_echo"))
                || Boolean.TRUE.equals(message.get("is_deleted"))
                || Boolean.TRUE.equals(message.get("is_unsupported"))) {
            return null;
        }

        Map<String, Object> sender = JsonNav.asMap(evento.get("sender"));
        String senderId = sender != null ? JsonNav.asString(sender.get("id")) : null;
        if (senderId == null || senderId.isBlank() || senderId.equals(cuentaId)) {
            return null; // sin remitente o es la propia página
        }

        String mid = JsonNav.asString(message.get("mid"));
        String texto = JsonNav.asString(message.get("text"));

        List<String> imagenes = new ArrayList<>();
        List<Map<String, Object>> adjuntos = JsonNav.asListOfMaps(message.get("attachments"));
        if (adjuntos != null) {
            for (Map<String, Object> adjunto : adjuntos) {
                if (!"image".equals(adjunto.get("type"))) {
                    continue;
                }
                Map<String, Object> adjuntoPayload = JsonNav.asMap(adjunto.get("payload"));
                String url = adjuntoPayload != null ? JsonNav.asString(adjuntoPayload.get("url")) : null;
                if (url != null && !url.isBlank()) {
                    imagenes.add(url);
                }
            }
        }

        if ((texto == null || texto.isBlank()) && imagenes.isEmpty()) {
            return null; // stickers, audios, likes: nada que el bot pueda leer
        }

        // Meta no informa el nombre en el webhook (haría falta una consulta de perfil aparte):
        // el inbox muestra el id hasta que una persona lo identifique.
        return new NormalizedMessage(
                getChannelName(),
                senderId,
                null,
                texto,
                List.copyOf(imagenes),
                mid,
                cuentaId,
                null,
                Instant.now()
        );
    }

    // ==================== Salida ====================

    @Override
    public ResultadoEnvio send(String to, String responseText, ConfiguracionLocal config) {
        List<String> partes = partir(responseText, limiteCaracteres());
        String canal = getChannelName().getNombreVisible();

        // Dry-run primero: la demo funciona aunque el local no tenga credenciales cargadas.
        if (dryRunSend) {
            for (int i = 0; i < partes.size(); i++) {
                log.info("[DRY_RUN] {} -> {} ({}/{}): {}", canal, to, i + 1, partes.size(), partes.get(i));
            }
            return ResultadoEnvio.ok();
        }

        if (config == null || !tiene(config.getFbPageAccessToken())) {
            log.error("❌ Local sin credenciales de {} configuradas (token de la página de Facebook)", canal);
            return ResultadoEnvio.fallido("Local sin credenciales de " + canal);
        }
        if (to == null || to.isBlank()) {
            return ResultadoEnvio.fallido("Sin destinatario");
        }

        String pagina = tiene(config.getFbPageId()) ? config.getFbPageId().trim() : "me";
        String url = "https://graph.facebook.com/%s/%s/messages".formatted(graphApiVersion, pagina);

        for (int i = 0; i < partes.size(); i++) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("recipient", Map.of("id", to));
            body.put("messaging_type", "RESPONSE");
            body.put("message", Map.of("text", partes.get(i)));
            try {
                webClient.post()
                        .uri(url)
                        .header("Authorization", "Bearer " + config.getFbPageAccessToken())
                        .bodyValue(body)
                        .retrieve()
                        .toBodilessEntity()
                        .block(Duration.ofSeconds(10));
            } catch (Exception e) {
                // Ej.: fuera de la ventana de 24 h o token vencido. Se informa, no se lanza.
                log.error("❌ Error enviando mensaje de {} a {} (parte {}/{}): {}",
                        canal, to, i + 1, partes.size(), e.getMessage());
                String detalle = partes.size() > 1 ? " (se enviaron " + i + " de " + partes.size() + " partes)" : "";
                return ResultadoEnvio.fallido(e.getMessage() + detalle);
            }
        }
        log.info("✅ Mensaje de {} enviado a {} ({} parte/s)", canal, to, partes.size());
        return ResultadoEnvio.ok();
    }

    /**
     * Parte un texto en trozos de como mucho {@code limite} caracteres. Prefiere cortar en un
     * salto de línea y, si no hay, en un espacio (en la segunda mitad del trozo, para no dejar
     * mensajes de dos palabras); si no, corta en seco sin partir un emoji (par sustituto).
     */
    public static List<String> partir(String texto, int limite) {
        if (texto == null) {
            return List.of("");
        }
        if (limite <= 0 || texto.length() <= limite) {
            return List.of(texto);
        }
        List<String> partes = new ArrayList<>();
        String resto = texto;
        while (resto.length() > limite) {
            int corte = ultimoSeparador(resto, limite, '\n');
            if (corte < 0) {
                corte = ultimoSeparador(resto, limite, ' ');
            }
            boolean enSeparador = corte >= 0;
            if (!enSeparador) {
                corte = limite;
                if (Character.isHighSurrogate(resto.charAt(corte - 1))) {
                    corte--;
                }
            }
            String parte = resto.substring(0, corte).strip();
            if (!parte.isEmpty()) {
                partes.add(parte);
            }
            resto = resto.substring(enSeparador ? corte + 1 : corte).stripLeading();
        }
        if (!resto.isBlank()) {
            partes.add(resto.strip());
        }
        return partes;
    }

    /** Posición del último separador dentro del límite, o -1 si no hay uno en la segunda mitad. */
    private static int ultimoSeparador(String texto, int limite, char separador) {
        int pos = texto.lastIndexOf(separador, limite);
        return pos >= limite / 2 ? pos : -1;
    }

    private static boolean tiene(String s) {
        return s != null && !s.isBlank();
    }
}
