package com.dioburger.controller;

import com.dioburger.ai.AgentEngineService;
import com.dioburger.ai.GeminiImageAnalysisService;
import com.dioburger.ai.MessageBufferService;
import com.dioburger.channels.ChannelAdapter;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.ChannelRegistryService;
import com.dioburger.channels.MensajesProcesados;
import com.dioburger.channels.MetaSignatureVerifier;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.channels.PostContext;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.channels.support.JsonNav;
import com.dioburger.exception.FeatureNotAvailableException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.exception.PlanInactivoException;
import com.dioburger.inbox.EstadoConversacion;
import com.dioburger.inbox.EstadoEnvio;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.Feature;
import com.dioburger.service.LocalService;
import com.dioburger.service.PlanService;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.event.BotErrorEvent;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.concurrent.Executor;

/**
 * Webhooks de Meta (WhatsApp, Instagram Direct, Messenger y comentarios de Instagram/Facebook) — reemplaza
 * el rol que antes cumplía n8n: recibe el evento directo de Meta, lo normaliza
 * vía el {@link ChannelAdapter} correspondiente y dispara el motor de IA.
 *
 * Endpoint: /api/webhooks/meta/{canal}/{telefonoLocal}
 * canal = "whatsapp" | "instagram" | "messenger" | "instagram-comment" | "facebook-comment"
 * (las URLs de Instagram y Messenger también aceptan comentarios: ver {@link #canalSegunPayload})
 *
 * Seguridad: cada POST debe traer {@code X-Hub-Signature-256} válido (App Secret de Meta,
 * {@code META_APP_SECRET}); los eventos repetidos se descartan por id de mensaje.
 *
 * @author Dio Burger Team
 * @version 1.0.0
 */
@RestController
@RequestMapping("/api/webhooks/meta")
@Slf4j
public class MetaWebhookController {

    private final LocalService localService;
    private final ChannelRegistryService channelRegistry;
    private final AgentEngineService agentEngineService;
    private final MessageBufferService messageBufferService;
    private final PlanService planService;
    private final GeminiImageAnalysisService geminiImageAnalysisService;
    private final Executor metaTaskExecutor;
    private final MetaSignatureVerifier signatureVerifier;
    private final MensajesProcesados mensajesProcesados;
    private final ObjectMapper objectMapper;
    private final InboxService inboxService;

    @Value("${app.meta.webhook-verify-token:}")
    private String verifyToken;

    // Inyección por campo a propósito: no toca el constructor (menos conflictos con otras capas).
    @Autowired
    private ApplicationEventPublisher eventPublisher;

    // Constructor explícito (no @RequiredArgsConstructor): Spring WebSocket ya registra sus propios
    // beans Executor internos (clientInboundChannelExecutor, etc.), así que hace falta @Qualifier
    // para no chocar contra ellos al resolver metaTaskExecutor por tipo.
    public MetaWebhookController(
            LocalService localService,
            ChannelRegistryService channelRegistry,
            AgentEngineService agentEngineService,
            MessageBufferService messageBufferService,
            PlanService planService,
            GeminiImageAnalysisService geminiImageAnalysisService,
            @Qualifier("metaTaskExecutor") Executor metaTaskExecutor,
            MetaSignatureVerifier signatureVerifier,
            MensajesProcesados mensajesProcesados,
            ObjectMapper objectMapper,
            InboxService inboxService) {
        this.localService = localService;
        this.channelRegistry = channelRegistry;
        this.agentEngineService = agentEngineService;
        this.messageBufferService = messageBufferService;
        this.planService = planService;
        this.geminiImageAnalysisService = geminiImageAnalysisService;
        this.metaTaskExecutor = metaTaskExecutor;
        this.signatureVerifier = signatureVerifier;
        this.mensajesProcesados = mensajesProcesados;
        this.objectMapper = objectMapper;
        this.inboxService = inboxService;
    }

    /**
     * Handshake de verificación que Meta hace una sola vez al configurar el webhook.
     */
    @GetMapping("/{canal}/{telefonoLocal}")
    public ResponseEntity<String> verificar(
            @PathVariable String canal,
            @PathVariable String telefonoLocal,
            @RequestParam(value = "hub.mode", required = false) String mode,
            @RequestParam(value = "hub.verify_token", required = false) String token,
            @RequestParam(value = "hub.challenge", required = false) String challenge) {

        if ("subscribe".equals(mode) && verifyToken != null && verifyToken.equals(token)) {
            log.info("✅ Webhook de Meta verificado (canal={}, local={})", canal, telefonoLocal);
            return ResponseEntity.ok(challenge);
        }

        log.warn("❌ Verificación de webhook de Meta rechazada (canal={}, local={})", canal, telefonoLocal);
        return ResponseEntity.status(HttpStatus.FORBIDDEN).build();
    }

    /**
     * Recepción de mensajes/comentarios. Responde 200 de inmediato y procesa
     * en segundo plano (Meta reintenta si no recibe ack rápido).
     */
    @PostMapping("/{canal}/{telefonoLocal}")
    public ResponseEntity<Void> recibir(
            @PathVariable String canal,
            @PathVariable String telefonoLocal,
            @RequestHeader(value = "X-Hub-Signature-256", required = false) String firma,
            @RequestBody(required = false) byte[] body) {

        // La firma se valida sobre el body crudo, antes de parsear o tocar la base.
        if (!signatureVerifier.esValida(body, firma)) {
            log.warn("❌ Webhook de Meta con firma inválida o ausente (canal={}, local={})", canal, telefonoLocal);
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).build();
        }

        Map<String, Object> payload = parsear(body);
        if (payload == null) {
            return ResponseEntity.ok().build();
        }

        ChannelName channelName;
        try {
            channelName = ChannelName.fromSlug(canal);
        } catch (IllegalArgumentException e) {
            log.warn("⚠️ Canal de Meta desconocido en el webhook: {}", canal);
            return ResponseEntity.ok().build();
        }
        // Meta tiene UNA Callback URL por objeto ("page", "instagram") y por app: mensajes privados
        // y comentarios pueden llegar a la misma URL. Se decide por la forma del payload (ADR-016).
        channelName = canalSegunPayload(channelName, payload);

        Local local;
        try {
            // Fetch join de la configuración: el procesamiento sigue en un hilo en segundo plano
            // (buffer de mensajes o executor de comentarios) donde ya no hay sesión de Hibernate.
            local = localService.buscarPorTelefonoConConfiguracion(telefonoLocal);
            // Los chats privados (WhatsApp, Instagram Direct, Messenger) comparten la feature
            // BOT_WHATSAPP; los comentarios públicos, BOT_COMMENTS_META (ADR-016).
            planService.validarAccesoFeature(local, channelName.esConversacional()
                    ? Feature.BOT_WHATSAPP : Feature.BOT_COMMENTS_META);
        } catch (NotFoundException | FeatureNotAvailableException | PlanInactivoException e) {
            // 200 igual: si devolvemos error, Meta reintenta el mismo evento durante horas.
            log.warn("⚠️ Webhook de Meta ignorado para local {}: {}", telefonoLocal, e.getMessage());
            return ResponseEntity.ok().build();
        }

        if (!canalHabilitado(local.getConfiguracion(), channelName)) {
            log.info("📴 Canal {} apagado en el local {}: evento ignorado", channelName, telefonoLocal);
            return ResponseEntity.ok().build();
        }

        ChannelAdapter adapter = channelRegistry.getAdapter(channelName);
        // Messenger e Instagram pueden agrupar varios mensajes en un mismo POST.
        for (NormalizedMessage normalized : adapter.parseAll(payload)) {
            procesarMensaje(adapter, local, channelName, normalized);
        }
        return ResponseEntity.ok().build();
    }

    private void procesarMensaje(ChannelAdapter adapter, Local local, ChannelName channelName,
                                 NormalizedMessage normalized) {
        String telefonoLocal = local.getTelefono();
        if (normalized == null || (!normalized.hasText() && !normalized.hasImages())) {
            // Eventos sin contenido útil (statuses, reactions, etc.) - se descartan sin procesar.
            return;
        }

        if (!esDeLaCuentaDelLocal(local.getConfiguracion(), normalized)) {
            log.warn("⚠️ Evento de {} para otra página/cuenta ({}) en el local {}: se ignora",
                    channelName, normalized.mediaId(), telefonoLocal);
            return;
        }

        if (!mensajesProcesados.primeraVez(channelName.name(), normalized.externalMessageId())) {
            log.info("↩️ Evento de Meta repetido, se ignora (canal={}, id={})", channelName, normalized.externalMessageId());
            return;
        }

        // Inbox (ADR-013): el mensaje se guarda siempre, aunque el bot esté pausado o la
        // conversación la atienda una persona; así el panel la ve igual.
        EstadoConversacion estado = registrarEnInbox(local, normalized);

        if (local.getConfiguracion() != null && Boolean.FALSE.equals(local.getConfiguracion().getBotActivo())) {
            log.info("⏸️ Bot pausado en local {}: evento de {} recibido sin responder", telefonoLocal, channelName);
            return;
        }

        if (estado == EstadoConversacion.HUMANO) {
            log.info("🙋 Conversación de {} atendida por una persona en local {}: el bot no responde",
                    channelName, telefonoLocal);
            return;
        }

        if (channelName.esConversacional()) {
            // Chats privados: se agrupan los mensajes seguidos del cliente y el bot usa todas las tools.
            messageBufferService.buffer(local, normalized, buffered -> responder(adapter, local, buffered, false));
        } else {
            procesarEnSegundoPlano(() -> {
                NormalizedMessage conContexto = enriquecerConPostContext(adapter, normalized, local);
                responder(adapter, local, conContexto, true);
            });
        }
    }

    /**
     * Canal real del evento según la forma del payload: {@code entry[].messaging[]} son mensajes
     * privados (Messenger / Instagram Direct) y {@code entry[].changes[]} son comentarios. Así una
     * única Callback URL por objeto de Meta sirve para las dos cosas.
     */
    static ChannelName canalSegunPayload(ChannelName canal, Map<String, Object> payload) {
        boolean mensajes = entradasCon(payload, "messaging");
        boolean cambios = entradasCon(payload, "changes");
        return switch (canal) {
            case INSTAGRAM_DM, INSTAGRAM_COMMENT -> mensajes ? ChannelName.INSTAGRAM_DM
                    : cambios ? ChannelName.INSTAGRAM_COMMENT : canal;
            case MESSENGER, FACEBOOK_COMMENT -> mensajes ? ChannelName.MESSENGER
                    : cambios ? ChannelName.FACEBOOK_COMMENT : canal;
            case WHATSAPP -> canal;
        };
    }

    private static boolean entradasCon(Map<String, Object> payload, String campo) {
        List<Map<String, Object>> entries = JsonNav.asListOfMaps(payload.get("entry"));
        if (entries == null) {
            return false;
        }
        for (Map<String, Object> entry : entries) {
            if (entry.get(campo) instanceof List<?> lista && !lista.isEmpty()) {
                return true;
            }
        }
        return false;
    }

    /** Interruptores por canal (ADR-016). WhatsApp y comentarios dependen solo del bot general. */
    static boolean canalHabilitado(ConfiguracionLocal config, ChannelName canal) {
        return switch (canal) {
            case INSTAGRAM_DM -> config != null && Boolean.TRUE.equals(config.getInstagramDmActivo());
            case MESSENGER -> config != null && Boolean.TRUE.equals(config.getMessengerActivo());
            case WHATSAPP, INSTAGRAM_COMMENT, FACEBOOK_COMMENT -> true;
        };
    }

    /**
     * Si el local cargó el ID de su página (Messenger) o de su cuenta de Instagram, descarta los
     * eventos dirigidos a otra: evita que una URL mal pegada en Meta mezcle clientes de dos locales.
     */
    static boolean esDeLaCuentaDelLocal(ConfiguracionLocal config, NormalizedMessage message) {
        if (config == null || message.mediaId() == null) {
            return true;
        }
        String esperado = switch (message.channel()) {
            case MESSENGER -> config.getFbPageId();
            case INSTAGRAM_DM -> config.getIgAccountId();
            case WHATSAPP, INSTAGRAM_COMMENT, FACEBOOK_COMMENT -> null;
        };
        return esperado == null || esperado.isBlank() || esperado.trim().equals(message.mediaId());
    }

    private NormalizedMessage enriquecerConPostContext(ChannelAdapter adapter, NormalizedMessage normalized, Local local) {
        PostContext postContext = adapter.resolvePostContext(normalized.mediaId(), local.getConfiguracion());
        return postContext != null ? normalized.withPostCaption(postContext.caption()) : normalized;
    }

    private void responder(ChannelAdapter adapter, Local local, NormalizedMessage message, boolean commentMode) {
        try {
            // Entre que llegó el mensaje y ahora (buffer de mensajes, cola de comentarios)
            // alguien pudo haber tomado la conversación desde el panel.
            if (enManoHumana(local, message)) {
                log.info("🙋 Conversación tomada por una persona antes de responder: el bot no contesta");
                return;
            }
            NormalizedMessage enriquecido = commentMode ? message : enriquecerConDescripcionDeImagen(message, local);
            String respuesta = agentEngineService.processMessage(enriquecido, local, commentMode);
            if (respuesta == null || respuesta.isBlank()) {
                return;
            }
            if (enManoHumana(local, message)) {
                log.info("🙋 Conversación tomada mientras el bot pensaba: se descarta su respuesta");
                return;
            }
            String destinatario = commentMode ? message.externalMessageId() : message.senderId();
            ResultadoEnvio envio = adapter.send(destinatario, respuesta, local.getConfiguracion());
            boolean enviado = envio != null && envio.enviado();
            // Si Meta la rechazó, queda en el inbox marcada como FALLIDO (ADR-015)...
            registrarRespuestaEnInbox(local, message, respuesta,
                    enviado ? EstadoEnvio.ENVIADO : EstadoEnvio.FALLIDO);
            // ...y se avisa al local por email (ADR-014, pendiente 2): el cliente no recibió nada.
            if (!enviado) {
                log.warn("📵 Meta rechazó la respuesta del bot en {} (local {}): {}", message.channel(),
                        local.getTelefono(), envio != null ? envio.error() : "sin resultado");
                publicarErrorBot(local, message, BotErrorEvent.Tipo.ENVIO_META);
            }
        } catch (Exception e) {
            log.error("❌ Error procesando mensaje de {} para local {}: {}",
                    message.channel(), local.getTelefono(), e.getMessage(), e);
            publicarErrorBot(local, message, BotErrorEvent.Tipo.PROCESAMIENTO);
        }
    }

    /** Aviso al ADMIN y al local (ADR-014/015). Sin datos del cliente: solo canal y hora. Nunca lanza. */
    private void publicarErrorBot(Local local, NormalizedMessage message, BotErrorEvent.Tipo tipo) {
        try {
            eventPublisher.publishEvent(new BotErrorEvent(local.getId(), message.channel(), tipo, ZonaHoraria.ahora()));
        } catch (Exception ignorada) {
            log.warn("⚠️ No se pudo publicar el aviso de error del bot: {}", ignorada.getMessage());
        }
    }

    /**
     * Si el mensaje de un chat privado (WhatsApp, Instagram, Messenger) trae imágenes (foto de un pedido escrito a mano,
     * captura de un chat, etc.), les pide a Gemini que las describa y agrega esa
     * descripción al texto del mensaje antes de pasarlo por el motor de IA.
     */
    private NormalizedMessage enriquecerConDescripcionDeImagen(NormalizedMessage message, Local local) {
        if (!message.hasImages()) {
            return message;
        }

        ConfiguracionLocal config = local.getConfiguracion();
        StringBuilder descripciones = new StringBuilder();

        for (String imagen : message.imageMediaIds()) {
            // WhatsApp manda un media ID (se baja con su token); Instagram y Messenger, la URL del CDN.
            String descripcion = message.channel() == ChannelName.WHATSAPP
                    ? geminiImageAnalysisService.describirImagenDePedido(imagen, config)
                    : geminiImageAnalysisService.describirImagenDeUrl(imagen);
            if (descripcion != null && !descripcion.isBlank()) {
                descripciones.append(descripcion).append("\n");
            }
        }

        if (descripciones.isEmpty()) {
            return message;
        }

        String textoFinal = message.hasText() ? message.text() + "\n" + descripciones : descripciones.toString();
        return message.withText(textoFinal);
    }

    /**
     * Guarda el mensaje entrante en el inbox. Nunca corta el webhook: si el inbox falla,
     * el bot responde como si la conversación estuviera en BOT.
     */
    private EstadoConversacion registrarEnInbox(Local local, NormalizedMessage message) {
        try {
            return inboxService.registrarEntrante(local, message);
        } catch (Exception e) {
            log.warn("⚠️ No se pudo registrar el mensaje en el inbox del local {}: {}", local.getTelefono(), e.getMessage());
            return EstadoConversacion.BOT;
        }
    }

    private boolean enManoHumana(Local local, NormalizedMessage message) {
        try {
            return inboxService.estaEnManoHumana(local, message);
        } catch (Exception e) {
            log.warn("⚠️ No se pudo consultar el inbox del local {}: {}", local.getTelefono(), e.getMessage());
            return false;
        }
    }

    private void registrarRespuestaEnInbox(Local local, NormalizedMessage message, String respuesta,
                                           EstadoEnvio estadoEnvio) {
        try {
            inboxService.registrarRespuestaBot(local, message, respuesta, estadoEnvio);
        } catch (Exception e) {
            log.warn("⚠️ No se pudo registrar la respuesta del bot en el inbox del local {}: {}",
                    local.getTelefono(), e.getMessage());
        }
    }

    private Map<String, Object> parsear(byte[] body) {
        if (body == null || body.length == 0) {
            return null;
        }
        try {
            return objectMapper.readValue(body, new TypeReference<Map<String, Object>>() {});
        } catch (Exception e) {
            log.warn("⚠️ Body de webhook de Meta no es JSON válido: {}", e.getMessage());
            return null;
        }
    }

    private void procesarEnSegundoPlano(Runnable task) {
        metaTaskExecutor.execute(task);
    }
}
