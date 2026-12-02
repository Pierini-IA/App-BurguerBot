package com.dioburger.inbox;

import com.dioburger.ai.MemoriaConversacionService;
import com.dioburger.channels.ChannelAdapter;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.ChannelRegistryService;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.exception.EstadoConversacionInvalidoException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.repository.UsuarioRepository;
import com.dioburger.security.UsuarioPrincipal;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Inbox de conversaciones con toma de control humana (ADR-013).
 *
 * <p>Dos frentes:</p>
 * <ul>
 *   <li><b>Webhook de Meta</b>: registra cada mensaje entrante y cada respuesta del bot, y le
 *       dice al webhook si la conversación está en manos de una persona (en ese caso el bot
 *       no responde).</li>
 *   <li><b>Panel</b>: listar, ver mensajes, tomar, devolver al bot y responder a mano por el
 *       adapter del canal (respeta el dry-run de Meta).</li>
 * </ul>
 *
 * <p>Todo va acotado por local: las búsquedas por id filtran por {@code local_id} y un id de
 * otro local se responde 404, como el resto del proyecto (ADR-001). Los cambios sobre una
 * conversación bloquean su fila ({@code SELECT ... FOR UPDATE}) para que dos personas no la
 * tomen a la vez y los contadores no se pisen.</p>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class InboxService {

    public static final String TOPIC_PREFIJO = "/topic/inbox/";

    static final int MAX_CLIENTE = 128;
    static final int MAX_PREVIEW = 500;
    static final int MAX_ID_EXTERNO = 255;
    static final int TAMANIO_MAXIMO = 100;
    static final int LIMITE_MENSAJES_MAXIMO = 200;
    static final int MAX_MOTIVO = 200;

    /**
     * WhatsApp, Instagram Direct y Messenger solo aceptan mensajes libres dentro de las 24 h del
     * último mensaje del cliente (ADR-015/016).
     */
    public static final Duration VENTANA_WHATSAPP = Duration.ofHours(24);
    /** Aviso de sistema cuando la devolución automática la vuelve al bot (ADR-015). */
    public static final String TEXTO_DEVUELTA_POR_INACTIVIDAD = "Volvió al bot por inactividad";

    private final InboxConversacionRepository conversaciones;
    private final InboxMensajeRepository mensajes;
    private final UsuarioRepository usuarioRepository;
    private final ChannelRegistryService channelRegistry;
    private final MemoriaConversacionService memoria;
    private final ApplicationEventPublisher eventos;

    // ======================================================================
    // Webhook de Meta
    // ======================================================================

    /**
     * Identifica al cliente dentro del canal. WhatsApp: su teléfono. Instagram/Messenger: su
     * IGSID/PSID. Comentarios: el id del
     * autor; si Meta no lo informó, el id del comentario (queda una conversación por comentario).
     */
    public static String claveCliente(NormalizedMessage message) {
        String clave = message.senderId() != null && !message.senderId().isBlank()
                ? message.senderId()
                : message.externalMessageId();
        return recortar(clave, MAX_CLIENTE);
    }

    /**
     * Guarda un mensaje entrante (crea la conversación si es la primera vez) y devuelve quién
     * la atiende. Si está en {@link EstadoConversacion#HUMANO} el texto también va a la memoria
     * del bot, para que tenga el contexto cuando se la devuelvan.
     */
    @Transactional
    public EstadoConversacion registrarEntrante(Local local, NormalizedMessage message) {
        String clienteId = claveCliente(message);
        if (local == null || local.getId() == null || clienteId == null || clienteId.isBlank()) {
            return EstadoConversacion.BOT;
        }

        InboxConversacion conversacion = obtenerOCrear(local.getId(), message.channel(), clienteId,
                recortar(message.senderName(), MAX_CLIENTE));
        if (message.senderName() != null && !message.senderName().isBlank()) {
            conversacion.setClienteNombre(recortar(message.senderName(), MAX_CLIENTE));
        }

        InboxMensaje mensaje = mensajes.save(InboxMensaje.builder()
                .conversacion(conversacion)
                .local(conversacion.getLocal())
                .direccion(DireccionMensaje.ENTRANTE)
                .autor(AutorMensaje.CLIENTE)
                .texto(textoEntrante(message))
                .idExterno(recortar(message.externalMessageId(), MAX_ID_EXTERNO))
                .creadoEn(LocalDateTime.now())
                .build());

        if (message.externalMessageId() != null) {
            conversacion.setUltimoIdExternoEntrante(recortar(message.externalMessageId(), MAX_ID_EXTERNO));
        }
        conversacion.setNoLeidos(conversacion.getNoLeidos() + 1);
        conversacion.setUltimoMensajeClienteEn(mensaje.getCreadoEn());
        actualizarUltimo(conversacion, mensaje);

        if (conversacion.getEstado() == EstadoConversacion.HUMANO) {
            memoria.guardarTurno(local, clienteId, message.text(), null);
        }

        publicar(conversacion, mensaje);
        return conversacion.getEstado();
    }

    /** ¿La conversación de este mensaje la está atendiendo una persona? */
    @Transactional(readOnly = true)
    public boolean estaEnManoHumana(Local local, NormalizedMessage message) {
        String clienteId = claveCliente(message);
        if (local == null || local.getId() == null || clienteId == null) {
            return false;
        }
        return conversaciones.buscar(local.getId(), message.channel(), clienteId)
                .map(c -> c.getEstado() == EstadoConversacion.HUMANO)
                .orElse(false);
    }

    /** Guarda la respuesta que el bot acaba de mandar (Meta la aceptó). */
    @Transactional
    public void registrarRespuestaBot(Local local, NormalizedMessage original, String texto) {
        registrarRespuestaBot(local, original, texto, EstadoEnvio.ENVIADO);
    }

    /** Guarda la respuesta del bot con el resultado del envío (FALLIDO si Meta la rechazó). */
    @Transactional
    public void registrarRespuestaBot(Local local, NormalizedMessage original, String texto, EstadoEnvio estadoEnvio) {
        registrarRespuestaBot(local, original.channel(), claveCliente(original), original.senderName(),
                texto, estadoEnvio);
    }

    /** Igual que el anterior, sin el mensaje original (lo usa la derivación a humano). */
    @Transactional
    public void registrarRespuestaBot(Local local, ChannelName canal, String clienteId, String nombre,
                                      String texto, EstadoEnvio estadoEnvio) {
        if (local == null || local.getId() == null || clienteId == null || clienteId.isBlank()
                || texto == null || texto.isBlank()) {
            return;
        }
        InboxConversacion conversacion = obtenerOCrear(local.getId(), canal, recortar(clienteId, MAX_CLIENTE),
                recortar(nombre, MAX_CLIENTE));

        InboxMensaje mensaje = mensajes.save(InboxMensaje.builder()
                .conversacion(conversacion)
                .local(conversacion.getLocal())
                .direccion(DireccionMensaje.SALIENTE)
                .autor(AutorMensaje.BOT)
                .texto(texto)
                .estadoEnvio(estadoEnvio != null ? estadoEnvio : EstadoEnvio.ENVIADO)
                .creadoEn(LocalDateTime.now())
                .build());
        actualizarUltimo(conversacion, mensaje);
        publicar(conversacion, mensaje);
    }

    /**
     * ¿Se le puede mandar un mensaje libre a este cliente por este canal? Solo si hay
     * conversación y el cliente escribió en las últimas 24 h (ventana de Meta, ADR-015/016).
     * Lo usan los avisos de cambio de estado del pedido (ADR-017).
     */
    @Transactional(readOnly = true)
    public boolean dentroDeVentana(Local local, ChannelName canal, String clienteId) {
        if (local == null || local.getId() == null || canal == null || clienteId == null) {
            return false;
        }
        return conversaciones.buscar(local.getId(), canal, recortar(clienteId, MAX_CLIENTE))
                .map(c -> !fueraDeVentana(c, LocalDateTime.now()))
                .orElse(false);
    }

    /**
     * Deja un aviso de sistema (lo ve el panel, no el cliente) en la conversación del cliente,
     * creándola si no existía, y publica el evento. Lo usan los avisos de estado que no se
     * pudieron mandar por estar fuera de la ventana de 24 h (ADR-017).
     */
    @Transactional
    public void registrarAvisoSistema(Local local, ChannelName canal, String clienteId, String nombre, String texto) {
        if (local == null || local.getId() == null || clienteId == null || clienteId.isBlank()
                || texto == null || texto.isBlank()) {
            return;
        }
        InboxConversacion conversacion = obtenerOCrear(local.getId(), canal, recortar(clienteId, MAX_CLIENTE),
                recortar(nombre, MAX_CLIENTE));
        InboxMensaje aviso = guardarAvisoSistema(conversacion, texto);
        publicar(conversacion, aviso);
    }

    /**
     * El bot deriva la conversación a una persona (tool {@code derivar_a_humano}, ADR-015):
     * queda en HUMANO <b>sin dueño</b> (cualquier ADMIN la toma normalmente desde el panel), con
     * un aviso de sistema con el motivo, y se publica el evento del inbox. Como está en HUMANO,
     * el bot deja de contestar en ella. La toma cuenta como actividad para la devolución
     * automática: si nadie la atiende en ese tiempo, vuelve al bot.
     *
     * @return true si la derivó; false si ya estaba en HUMANO (no se toca)
     */
    @Transactional
    public boolean derivarAHumano(Local local, ChannelName canal, String clienteId, String motivo) {
        String cliente = recortar(clienteId, MAX_CLIENTE);
        if (local == null || local.getId() == null || cliente == null || cliente.isBlank()) {
            return false;
        }
        InboxConversacion conversacion = obtenerOCrear(local.getId(), canal, cliente, null);
        if (conversacion.getEstado() == EstadoConversacion.HUMANO) {
            return false;
        }
        conversacion.setEstado(EstadoConversacion.HUMANO);
        conversacion.setTomadaPor(null);
        conversacion.setTomadaEn(LocalDateTime.now());

        String motivoLimpio = motivo == null || motivo.isBlank()
                ? "sin motivo"
                : recortar(motivo.replaceAll("\\s+", " ").trim(), MAX_MOTIVO);
        InboxMensaje aviso = guardarAvisoSistema(conversacion, "El bot derivó la conversación a una persona. Motivo: "
                + motivoLimpio);
        log.info("🙋 El bot derivó la conversación {} ({}, local {}) a una persona: {}",
                conversacion.getId(), canal, local.getId(), motivoLimpio);
        publicar(conversacion, aviso);
        return true;
    }

    /**
     * Devolución automática (ADR-015): si la conversación sigue en HUMANO y el local no tuvo
     * actividad (toma o respuesta a mano) desde {@code limite}, vuelve al bot con un aviso de
     * sistema y se publica el evento. Bloquea la fila y vuelve a mirar, por si alguien respondió
     * entre la búsqueda y ahora.
     *
     * @return true si la devolvió
     */
    @Transactional
    public boolean devolverPorInactividad(Long id, LocalDateTime limite) {
        InboxConversacion conversacion = conversaciones.buscarParaActualizarPorId(id).orElse(null);
        if (conversacion == null || conversacion.getEstado() != EstadoConversacion.HUMANO) {
            return false;
        }
        LocalDateTime ultimaActividad = conversacion.getTomadaEn();
        LocalDateTime ultimaRespuesta = mensajes.ultimoDeAutor(conversacion.getId(), AutorMensaje.HUMANO);
        if (ultimaRespuesta != null && (ultimaActividad == null || ultimaRespuesta.isAfter(ultimaActividad))) {
            ultimaActividad = ultimaRespuesta;
        }
        if (ultimaActividad != null && !ultimaActividad.isBefore(limite)) {
            return false;
        }

        conversacion.setEstado(EstadoConversacion.BOT);
        conversacion.setTomadaPor(null);
        conversacion.setTomadaEn(null);
        InboxMensaje aviso = guardarAvisoSistema(conversacion, TEXTO_DEVUELTA_POR_INACTIVIDAD);
        log.info("🤖 La conversación {} volvió al bot por inactividad (local {})",
                conversacion.getId(), conversacion.getLocal().getId());
        publicar(conversacion, aviso);
        return true;
    }

    /** Ids de las conversaciones en HUMANO sin actividad del local desde antes de {@code limite}. */
    @Transactional(readOnly = true)
    public List<Long> conversacionesInactivas(LocalDateTime limite) {
        return conversaciones.idsEnHumanoInactivas(limite);
    }

    // ======================================================================
    // Panel
    // ======================================================================

    @Transactional(readOnly = true)
    public InboxDTO.Pagina listar(Local local, EstadoConversacion estado, ChannelName canal,
                                  String busqueda, int pagina, int tamanio) {
        int paginaSegura = Math.max(pagina, 0);
        int tamanioSeguro = Math.min(Math.max(tamanio, 1), TAMANIO_MAXIMO);

        Long localId = local.getId();
        Specification<InboxConversacion> spec = (root, query, cb) -> cb.equal(root.get("local").get("id"), localId);
        if (estado != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("estado"), estado));
        }
        if (canal != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("canal"), canal));
        }
        if (busqueda != null && !busqueda.isBlank()) {
            String patron = "%" + escaparLike(busqueda.trim().toLowerCase(Locale.ROOT)) + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(cb.lower(root.<String>get("clienteNombre")), patron, '\\'),
                    cb.like(cb.lower(root.<String>get("clienteExternoId")), patron, '\\'),
                    cb.like(cb.lower(root.<String>get("ultimoMensajeTexto")), patron, '\\')));
        }

        PageRequest pageable = PageRequest.of(paginaSegura, tamanioSeguro,
                Sort.by(Sort.Order.desc("ultimoMensajeEn"), Sort.Order.desc("id")));
        Page<InboxConversacion> page = conversaciones.findAll(spec, pageable);

        return new InboxDTO.Pagina(
                page.getContent().stream().map(InboxService::aDTOConversacion).toList(),
                page.getNumber(),
                page.getSize(),
                page.getTotalElements(),
                page.getTotalPages());
    }

    @Transactional(readOnly = true)
    public InboxDTO.Conversacion obtener(Local local, Long id) {
        return aDTOConversacion(buscarDelLocal(local, id));
    }

    /**
     * Mensajes en orden cronológico. Sin {@code antesDe} trae los últimos {@code limite};
     * con {@code antesDe} (id de mensaje) pagina hacia atrás.
     */
    @Transactional(readOnly = true)
    public InboxDTO.Mensajes mensajes(Local local, Long id, Long antesDe, int limite) {
        InboxConversacion conversacion = buscarDelLocal(local, id);
        int limiteSeguro = Math.min(Math.max(limite, 1), LIMITE_MENSAJES_MAXIMO);
        long tope = antesDe != null ? antesDe : Long.MAX_VALUE;

        List<InboxMensaje> encontrados = mensajes.buscarAnteriores(conversacion.getId(), local.getId(), tope,
                PageRequest.of(0, limiteSeguro + 1));
        boolean hayAnteriores = encontrados.size() > limiteSeguro;

        List<InboxMensaje> enOrden = new ArrayList<>(hayAnteriores ? encontrados.subList(0, limiteSeguro) : encontrados);
        Collections.reverse(enOrden);
        return new InboxDTO.Mensajes(enOrden.stream().map(InboxService::aDTOMensaje).toList(), hayAnteriores);
    }

    @Transactional
    public InboxDTO.Conversacion marcarLeida(Local local, Long id) {
        InboxConversacion conversacion = buscarDelLocalParaActualizar(local, id);
        if (conversacion.getNoLeidos() != 0) {
            conversacion.setNoLeidos(0);
            publicar(conversacion, null);
        }
        return aDTOConversacion(conversacion);
    }

    /**
     * La persona toma la conversación: desde acá el bot no responde. Tomar una propia es
     * idempotente; tomar una que atiende otra persona → 409.
     */
    @Transactional
    public InboxDTO.Conversacion tomar(Local local, Long id, UsuarioPrincipal usuario) {
        InboxConversacion conversacion = buscarDelLocalParaActualizar(local, id);
        Usuario actual = conversacion.getTomadaPor();

        if (conversacion.getEstado() == EstadoConversacion.HUMANO && actual != null) {
            if (actual.getId().equals(usuario.id())) {
                return aDTOConversacion(conversacion);
            }
            throw new EstadoConversacionInvalidoException(
                    "La conversación ya la está atendiendo " + actual.getUsername());
        }

        conversacion.setEstado(EstadoConversacion.HUMANO);
        conversacion.setTomadaPor(usuarioRepository.getReferenceById(usuario.id()));
        conversacion.setTomadaEn(LocalDateTime.now());
        log.info("🙋 {} tomó la conversación {} ({}, local {})",
                usuario.username(), conversacion.getId(), conversacion.getCanal(), local.getId());
        publicar(conversacion, null);
        return aDTOConversacion(conversacion);
    }

    /**
     * Devuelve la conversación al bot. Cualquier ADMIN del local puede hacerlo (así una
     * conversación no queda trabada si quien la tomó se fue). Devolver una que ya está en
     * BOT es idempotente.
     */
    @Transactional
    public InboxDTO.Conversacion devolver(Local local, Long id, UsuarioPrincipal usuario) {
        InboxConversacion conversacion = buscarDelLocalParaActualizar(local, id);
        if (conversacion.getEstado() == EstadoConversacion.BOT) {
            return aDTOConversacion(conversacion);
        }
        conversacion.setEstado(EstadoConversacion.BOT);
        conversacion.setTomadaPor(null);
        conversacion.setTomadaEn(null);
        log.info("🤖 {} devolvió la conversación {} al bot (local {})",
                usuario.username(), conversacion.getId(), local.getId());
        publicar(conversacion, null);
        return aDTOConversacion(conversacion);
    }

    /**
     * Responde a mano por el canal de la conversación. Exige que esté en HUMANO y que la haya
     * tomado quien responde (si no, 409). En los chats privados (WhatsApp, Instagram, Messenger), además, que el cliente haya escrito en
     * las últimas 24 h (si no, 409: Meta rechaza los mensajes libres fuera de esa ventana).
     * El envío pasa por el adapter del canal, así que con {@code app.meta.dry-run-send=true}
     * solo se loguea. Si Meta rechaza el envío, el mensaje se guarda igual con
     * {@link EstadoEnvio#FALLIDO} para que el panel lo muestre marcado (ADR-015).
     */
    @Transactional
    public InboxDTO.Mensaje responder(Local local, Long id, UsuarioPrincipal usuario, String texto) {
        InboxConversacion conversacion = buscarDelLocalParaActualizar(local, id);

        if (conversacion.getEstado() != EstadoConversacion.HUMANO) {
            throw new EstadoConversacionInvalidoException("Tomá la conversación antes de responder");
        }
        Usuario tomadaPor = conversacion.getTomadaPor();
        if (tomadaPor == null) {
            throw new EstadoConversacionInvalidoException("Tomá la conversación antes de responder");
        }
        if (!tomadaPor.getId().equals(usuario.id())) {
            throw new EstadoConversacionInvalidoException("La conversación la está atendiendo otra persona");
        }
        if (fueraDeVentana(conversacion, LocalDateTime.now())) {
            throw new EstadoConversacionInvalidoException("Pasaron más de 24 h desde el último mensaje del "
                    + "cliente: " + conversacion.getCanal().getNombreVisible()
                    + " no permite responderle hasta que vuelva a escribir.");
        }

        // Chats privados: al cliente (teléfono, IGSID o PSID). Comentarios: al último comentario.
        String destino = conversacion.getCanal().esConversacional()
                ? conversacion.getClienteExternoId()
                : conversacion.getUltimoIdExternoEntrante(); // comentarios: se responde AL comentario
        if (destino == null || destino.isBlank()) {
            throw new EstadoConversacionInvalidoException("No hay un mensaje del cliente al que responder");
        }

        String limpio = texto.trim();
        ChannelAdapter adapter = channelRegistry.getAdapter(conversacion.getCanal());
        ResultadoEnvio envio = adapter.send(destino, limpio, conversacion.getLocal().getConfiguracion());
        boolean enviado = envio != null && envio.enviado();

        InboxMensaje mensaje = mensajes.save(InboxMensaje.builder()
                .conversacion(conversacion)
                .local(conversacion.getLocal())
                .direccion(DireccionMensaje.SALIENTE)
                .autor(AutorMensaje.HUMANO)
                .texto(limpio)
                .usuario(tomadaPor)
                .estadoEnvio(enviado ? EstadoEnvio.ENVIADO : EstadoEnvio.FALLIDO)
                .creadoEn(LocalDateTime.now())
                .build());
        conversacion.setNoLeidos(0);
        actualizarUltimo(conversacion, mensaje);

        if (enviado) {
            // Para que el bot sepa qué se le dijo al cliente cuando le devuelvan la conversación.
            memoria.guardarTurno(conversacion.getLocal(), conversacion.getClienteExternoId(), null, limpio);
            log.info("✍️ {} respondió a mano en la conversación {} ({})",
                    usuario.username(), conversacion.getId(), conversacion.getCanal());
        } else {
            log.warn("⚠️ Meta rechazó la respuesta a mano de {} en la conversación {} ({}): {}",
                    usuario.username(), conversacion.getId(), conversacion.getCanal(),
                    envio != null ? envio.error() : "sin resultado");
        }
        publicar(conversacion, mensaje);
        return aDTOMensaje(mensaje);
    }

    /**
     * Chat privado (WhatsApp, Instagram Direct, Messenger: ventana estándar de Meta, ADR-016) y el
     * cliente no escribió en las últimas 24 h (o nunca): Meta no acepta un mensaje libre. En
     * comentarios no aplica.
     */
    static boolean fueraDeVentana(InboxConversacion c, LocalDateTime ahora) {
        if (!c.getCanal().esConversacional()) {
            return false;
        }
        LocalDateTime ultimo = c.getUltimoMensajeClienteEn();
        return ultimo == null || ultimo.isBefore(ahora.minus(VENTANA_WHATSAPP));
    }

    // ======================================================================
    // Auxiliares
    // ======================================================================

    private InboxConversacion obtenerOCrear(Long localId, ChannelName canal, String clienteId, String nombre) {
        conversaciones.crearSiNoExiste(localId, canal.name(), clienteId, nombre, LocalDateTime.now());
        return conversaciones.buscarParaActualizar(localId, canal, clienteId)
                .orElseThrow(() -> new IllegalStateException("No se pudo crear la conversación del inbox"));
    }

    private InboxConversacion buscarDelLocal(Local local, Long id) {
        return conversaciones.buscarDelLocal(id, local.getId())
                .orElseThrow(() -> new NotFoundException("Conversación " + id + " no encontrada"));
    }

    private InboxConversacion buscarDelLocalParaActualizar(Local local, Long id) {
        return conversaciones.buscarDelLocalParaActualizar(id, local.getId())
                .orElseThrow(() -> new NotFoundException("Conversación " + id + " no encontrada"));
    }

    /**
     * Aviso que ve el panel y no el cliente. No cambia el "último mensaje" de la conversación
     * (el listado sigue mostrando lo último que se dijo con el cliente) ni los no leídos.
     */
    private InboxMensaje guardarAvisoSistema(InboxConversacion conversacion, String texto) {
        return mensajes.save(InboxMensaje.builder()
                .conversacion(conversacion)
                .local(conversacion.getLocal())
                .direccion(DireccionMensaje.SISTEMA)
                .autor(AutorMensaje.SISTEMA)
                .texto(texto)
                .creadoEn(LocalDateTime.now())
                .build());
    }

    private static void actualizarUltimo(InboxConversacion conversacion, InboxMensaje mensaje) {
        conversacion.setUltimoMensajeTexto(recortar(mensaje.getTexto(), MAX_PREVIEW));
        conversacion.setUltimoMensajeAutor(mensaje.getAutor());
        conversacion.setUltimoMensajeEn(mensaje.getCreadoEn());
    }

    private void publicar(InboxConversacion conversacion, InboxMensaje mensaje) {
        InboxDTO.Evento evento = new InboxDTO.Evento(
                mensaje != null ? InboxDTO.TipoEvento.MENSAJE_NUEVO : InboxDTO.TipoEvento.CONVERSACION_ACTUALIZADA,
                aDTOConversacion(conversacion),
                mensaje != null ? aDTOMensaje(mensaje) : null);
        eventos.publishEvent(new InboxEventoPublicado(conversacion.getLocal().getTelefono(), evento));
    }

    /** Texto que se guarda de un mensaje entrante; las imágenes quedan como marcador. */
    static String textoEntrante(NormalizedMessage message) {
        String texto = message.hasText() ? message.text() : "";
        if (message.hasImages()) {
            int cantidad = message.imageMediaIds().size();
            String marcador = cantidad == 1 ? "[Imagen]" : "[" + cantidad + " imágenes]";
            texto = texto.isEmpty() ? marcador : texto + "\n" + marcador;
        }
        return texto.isEmpty() ? "[Mensaje sin texto]" : texto;
    }

    static InboxDTO.Conversacion aDTOConversacion(InboxConversacion c) {
        Usuario tomadaPor = c.getTomadaPor();
        return new InboxDTO.Conversacion(
                c.getId(),
                c.getCanal(),
                c.getClienteExternoId(),
                c.getClienteNombre(),
                c.getEstado(),
                tomadaPor != null ? tomadaPor.getId() : null,
                tomadaPor != null ? tomadaPor.getUsername() : null,
                c.getTomadaEn(),
                c.getUltimoMensajeTexto(),
                c.getUltimoMensajeAutor(),
                c.getUltimoMensajeEn(),
                c.getNoLeidos() != null ? c.getNoLeidos() : 0,
                c.getUltimoMensajeClienteEn(),
                fueraDeVentana(c, LocalDateTime.now()));
    }

    static InboxDTO.Mensaje aDTOMensaje(InboxMensaje m) {
        Usuario usuario = m.getUsuario();
        return new InboxDTO.Mensaje(
                m.getId(),
                m.getConversacion().getId(),
                m.getDireccion(),
                m.getAutor(),
                m.getTexto(),
                usuario != null ? usuario.getUsername() : null,
                m.getCreadoEn(),
                m.getEstadoEnvio());
    }

    private static String recortar(String texto, int max) {
        if (texto == null) {
            return null;
        }
        return texto.length() <= max ? texto : texto.substring(0, max);
    }

    private static String escaparLike(String texto) {
        return texto.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
