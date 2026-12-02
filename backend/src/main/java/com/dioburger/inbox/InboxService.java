package com.dioburger.inbox;

import com.dioburger.ai.MemoriaConversacionService;
import com.dioburger.channels.ChannelAdapter;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.ChannelRegistryService;
import com.dioburger.channels.NormalizedMessage;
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
     * Identifica al cliente dentro del canal. WhatsApp: su teléfono. Comentarios: el id del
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

    /** Guarda la respuesta que el bot acaba de mandar. */
    @Transactional
    public void registrarRespuestaBot(Local local, NormalizedMessage original, String texto) {
        String clienteId = claveCliente(original);
        if (local == null || local.getId() == null || clienteId == null || texto == null || texto.isBlank()) {
            return;
        }
        InboxConversacion conversacion = obtenerOCrear(local.getId(), original.channel(), clienteId,
                recortar(original.senderName(), MAX_CLIENTE));

        InboxMensaje mensaje = mensajes.save(InboxMensaje.builder()
                .conversacion(conversacion)
                .local(conversacion.getLocal())
                .direccion(DireccionMensaje.SALIENTE)
                .autor(AutorMensaje.BOT)
                .texto(texto)
                .creadoEn(LocalDateTime.now())
                .build());
        actualizarUltimo(conversacion, mensaje);
        publicar(conversacion, mensaje);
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
     * tomado quien responde (si no, 409). El envío pasa por el adapter del canal, así que con
     * {@code app.meta.dry-run-send=true} solo se loguea.
     */
    @Transactional
    public InboxDTO.Mensaje responder(Local local, Long id, UsuarioPrincipal usuario, String texto) {
        InboxConversacion conversacion = buscarDelLocalParaActualizar(local, id);

        if (conversacion.getEstado() != EstadoConversacion.HUMANO) {
            throw new EstadoConversacionInvalidoException("Tomá la conversación antes de responder");
        }
        Usuario tomadaPor = conversacion.getTomadaPor();
        if (tomadaPor == null || !tomadaPor.getId().equals(usuario.id())) {
            throw new EstadoConversacionInvalidoException("La conversación la está atendiendo otra persona");
        }

        String destino = conversacion.getCanal() == ChannelName.WHATSAPP
                ? conversacion.getClienteExternoId()
                : conversacion.getUltimoIdExternoEntrante(); // comentarios: se responde AL comentario
        if (destino == null || destino.isBlank()) {
            throw new EstadoConversacionInvalidoException("No hay un mensaje del cliente al que responder");
        }

        String limpio = texto.trim();
        ChannelAdapter adapter = channelRegistry.getAdapter(conversacion.getCanal());
        adapter.send(destino, limpio, conversacion.getLocal().getConfiguracion());

        InboxMensaje mensaje = mensajes.save(InboxMensaje.builder()
                .conversacion(conversacion)
                .local(conversacion.getLocal())
                .direccion(DireccionMensaje.SALIENTE)
                .autor(AutorMensaje.HUMANO)
                .texto(limpio)
                .usuario(tomadaPor)
                .creadoEn(LocalDateTime.now())
                .build());
        conversacion.setNoLeidos(0);
        actualizarUltimo(conversacion, mensaje);

        // Para que el bot sepa qué se le dijo al cliente cuando le devuelvan la conversación.
        memoria.guardarTurno(conversacion.getLocal(), conversacion.getClienteExternoId(), null, limpio);

        log.info("✍️ {} respondió a mano en la conversación {} ({})",
                usuario.username(), conversacion.getId(), conversacion.getCanal());
        publicar(conversacion, mensaje);
        return aDTOMensaje(mensaje);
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
                c.getNoLeidos() != null ? c.getNoLeidos() : 0);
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
                m.getCreadoEn());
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
