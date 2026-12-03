package com.dioburger.pagos;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.ChannelRegistryService;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.inbox.EstadoEnvio;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.service.WebSocketService;
import lombok.extern.slf4j.Slf4j;
import org.hibernate.Hibernate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.SecureRandom;
import java.text.NumberFormat;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * Cobro con Mercado Pago dentro del chat (ADR-021).
 *
 * <ul>
 *   <li><b>Conexión</b>: cada local pega su access token (y opcionalmente la clave secreta de
 *       webhooks). Se guarda como las credenciales de Meta y nunca vuelve al front.</li>
 *   <li><b>Link de pago</b>: una preferencia de Checkout Pro por pedido, con un único ítem
 *       "Pedido #N — Local" por el total. La plata va directo a la cuenta del local.</li>
 *   <li><b>Notificación</b>: el webhook solo trae el id del pago; acá se consulta el pago a la
 *       API con el token del local y recién si está {@code approved}, la referencia es de un
 *       pedido de ESE local y el monto coincide, se marca pagado (una sola vez). Después se
 *       avisa a los tableros por WebSocket y al cliente por su chat.</li>
 * </ul>
 *
 * <p>Las llamadas a Mercado Pago y a Meta quedan fuera de las transacciones (como en
 * {@code AvisoClienteService}): la base no queda bloqueada esperando una API externa.</p>
 */
@Service
@Slf4j
public class MercadoPagoService {

    /** Resultado de crear el link: {@code link} o {@code error}, nunca los dos. */
    public record LinkDePago(String link, String error) {
        public boolean ok() {
            return link != null;
        }
    }

    /** Qué pasó con una notificación (para logs y tests). */
    public enum ResultadoNotificacion {
        PAGADO, YA_PAGADO, NO_APROBADO, MONTO_DISTINTO, PEDIDO_NO_ENCONTRADO, SIN_CUENTA, ERROR
    }

    /** Resultado de validar la firma del webhook. */
    public enum Verificacion {
        /** El local no existe o no tiene Mercado Pago conectado: se ignora (200). */
        SIN_CUENTA,
        /** El local no cargó clave secreta: no se valida la firma (igual se consulta el pago). */
        SIN_SECRETO,
        VALIDA,
        INVALIDA
    }

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final int MIN_LARGO_TOKEN = 20;

    private final MercadoPagoCuentaRepository cuentas;
    private final PagoPedidoRepository pagos;
    private final PedidoRepository pedidoRepository;
    private final LocalRepository localRepository;
    private final MercadoPagoClient client;
    private final WebSocketService webSocketService;
    private final ChannelRegistryService channelRegistry;
    private final InboxService inboxService;
    private final TransactionTemplate tx;
    private final TransactionTemplate lectura;
    private final String publicBaseUrl;

    public MercadoPagoService(MercadoPagoCuentaRepository cuentas, PagoPedidoRepository pagos,
                              PedidoRepository pedidoRepository, LocalRepository localRepository,
                              MercadoPagoClient client, WebSocketService webSocketService,
                              ChannelRegistryService channelRegistry, InboxService inboxService,
                              PlatformTransactionManager transactionManager,
                              @Value("${app.public-base-url:}") String publicBaseUrl) {
        this.cuentas = cuentas;
        this.pagos = pagos;
        this.pedidoRepository = pedidoRepository;
        this.localRepository = localRepository;
        this.client = client;
        this.webSocketService = webSocketService;
        this.channelRegistry = channelRegistry;
        this.inboxService = inboxService;
        this.tx = new TransactionTemplate(transactionManager);
        this.lectura = new TransactionTemplate(transactionManager);
        this.lectura.setReadOnly(true);
        this.publicBaseUrl = publicBaseUrl == null ? "" : publicBaseUrl.trim().replaceAll("/+$", "");
    }

    // ==================== Conexión (panel) ====================

    public MercadoPagoDTO.Conexion conexion(Local local) {
        return lectura.execute(status -> aDTO(cuentas.findByLocal_Id(local.getId()).orElse(null)));
    }

    /**
     * Conecta o edita la cuenta. Un token o secreto vacío/null no cambia el guardado; la primera
     * vez el token es obligatorio.
     */
    public MercadoPagoDTO.Conexion guardar(Local local, MercadoPagoDTO.Guardar dto) {
        String token = limpiar(dto != null ? dto.accessToken() : null);
        String secreto = limpiar(dto != null ? dto.webhookSecret() : null);
        if (token != null && (token.length() < MIN_LARGO_TOKEN || token.chars().anyMatch(Character::isWhitespace))) {
            throw new IllegalArgumentException("El access token no parece válido: copialo completo desde "
                    + "Mercado Pago › Tus integraciones › Credenciales de producción");
        }
        if (secreto != null && secreto.chars().anyMatch(Character::isWhitespace)) {
            throw new IllegalArgumentException("La clave secreta no puede tener espacios");
        }
        return tx.execute(status -> {
            MercadoPagoCuenta cuenta = cuentas.findByLocal_Id(local.getId()).orElse(null);
            if (cuenta == null) {
                if (token == null) {
                    throw new IllegalArgumentException("Pegá el access token de Mercado Pago para conectar la cuenta");
                }
                cuenta = MercadoPagoCuenta.builder()
                        .local(localRepository.getReferenceById(local.getId()))
                        .activo(true)
                        .build();
            }
            if (token != null) {
                cuenta.setAccessToken(token);
            }
            if (secreto != null) {
                cuenta.setWebhookSecret(secreto);
            }
            if (dto != null && dto.activo() != null) {
                cuenta.setActivo(dto.activo());
            }
            cuenta.setActualizadoEn(LocalDateTime.now());
            return aDTO(cuentas.save(cuenta));
        });
    }

    /** Borra la cuenta (token y secreto). Los pedidos ya cobrados no cambian. */
    public MercadoPagoDTO.Conexion desconectar(Local local) {
        tx.executeWithoutResult(status -> cuentas.findByLocal_Id(local.getId()).ifPresent(cuentas::delete));
        return aDTO(null);
    }

    /** Conectado y prendido: el bot ofrece Mercado Pago. */
    public boolean estaActivo(Local local) {
        if (local == null || local.getId() == null) {
            return false;
        }
        try {
            return Boolean.TRUE.equals(lectura.execute(status -> cuentas.findByLocal_Id(local.getId())
                    .map(MercadoPagoCuenta::estaActiva).orElse(false)));
        } catch (Exception e) {
            log.warn("⚠️ No se pudo leer la cuenta de Mercado Pago del local {}: {}", local.getId(), e.getMessage());
            return false;
        }
    }

    /**
     * Medios de pago que ofrece el bot: los de la personalización (que nunca traen Mercado Pago
     * por defecto) más Mercado Pago si el local lo tiene activo, o sin él si no. Devuelve una
     * copia; no toca la personalización guardada.
     */
    public PersonalizacionBotDTO conMediosDelLocal(Local local, PersonalizacionBotDTO personalizacion) {
        if (personalizacion == null || personalizacion.getNegocio() == null) {
            return personalizacion;
        }
        PersonalizacionBotDTO.Negocio n = personalizacion.getNegocio();
        EnumSet<MedioPago> medios = n.getMediosPago() == null || n.getMediosPago().isEmpty()
                ? EnumSet.complementOf(EnumSet.of(MedioPago.MERCADO_PAGO))
                : EnumSet.copyOf(n.getMediosPago());
        if (estaActivo(local)) {
            medios.add(MedioPago.MERCADO_PAGO);
        } else {
            medios.remove(MedioPago.MERCADO_PAGO);
            if (medios.isEmpty()) {
                medios = EnumSet.complementOf(EnumSet.of(MedioPago.MERCADO_PAGO));
            }
        }
        PersonalizacionBotDTO.Negocio negocio = new PersonalizacionBotDTO.Negocio(
                n.getZonasEnvio(), n.getCostoEnvio(), new ArrayList<>(medios), n.getNotas(), n.getPromosDestacadas());
        return PersonalizacionBotDTO.builder()
                .plantilla(personalizacion.getPlantilla())
                .voz(personalizacion.getVoz())
                .mensajes(personalizacion.getMensajes())
                .negocio(negocio)
                .build();
    }

    // ==================== Link de pago ====================

    /** Lo que hace falta para crear la preferencia, leído dentro de la transacción. */
    private record DatosPreferencia(Long pedidoId, BigDecimal total, String nombreLocal, String telefonoLocal,
                                    String token, String linkExistente, String referencia) {
    }

    /**
     * Crea el link de pago de un pedido con {@code medioPago = MERCADO_PAGO}. Si el pedido ya
     * tenía link, devuelve el mismo (el bot puede reintentar). Nunca lanza: si algo falla
     * devuelve el motivo y el pedido queda como estaba.
     */
    public LinkDePago crearLinkDePago(Long pedidoId) {
        DatosPreferencia datos;
        try {
            datos = lectura.execute(status -> preparar(pedidoId));
        } catch (IllegalStateException e) {
            return new LinkDePago(null, e.getMessage());
        } catch (Exception e) {
            log.warn("⚠️ No se pudo preparar el link de pago del pedido {}: {}", pedidoId, e.getMessage());
            return new LinkDePago(null, "No se pudo preparar el link de pago");
        }
        if (datos.linkExistente() != null) {
            return new LinkDePago(datos.linkExistente(), null);
        }

        Map<String, Object> respuesta;
        try {
            respuesta = client.crearPreferencia(datos.token(), cuerpoPreferencia(datos), datos.referencia());
        } catch (Exception e) {
            log.warn("⚠️ Mercado Pago no creó el link del pedido {}: {}", pedidoId, e.getMessage());
            return new LinkDePago(null, "Mercado Pago no pudo generar el link de pago");
        }
        String preferenceId = texto(respuesta.get("id"));
        String link = elegirLink(datos.token(), respuesta);
        if (link == null || link.isBlank()) {
            log.warn("⚠️ Mercado Pago no devolvió init_point para el pedido {}", pedidoId);
            return new LinkDePago(null, "Mercado Pago no devolvió el link de pago");
        }
        try {
            tx.executeWithoutResult(status -> pedidoRepository.findById(pedidoId).ifPresent(p -> {
                p.setMpReferencia(datos.referencia());
                p.setMpPreferenceId(preferenceId);
                p.setLinkPago(link);
                pedidoRepository.save(p);
            }));
        } catch (Exception e) {
            // Sin la referencia guardada el webhook no encontraría el pedido: mejor no mandar el link.
            log.error("❌ No se pudo guardar el link de pago del pedido {}: {}", pedidoId, e.getMessage());
            return new LinkDePago(null, "No se pudo guardar el link de pago");
        }
        log.info("💳 Link de Mercado Pago creado para el pedido {} (preferencia {})", pedidoId, preferenceId);
        return new LinkDePago(link, null);
    }

    private DatosPreferencia preparar(Long pedidoId) {
        Pedido pedido = pedidoRepository.findById(pedidoId)
                .orElseThrow(() -> new IllegalStateException("No encontré el pedido " + pedidoId));
        if (pedido.getMedioPago() != MedioPago.MERCADO_PAGO) {
            throw new IllegalStateException("El pedido no es con Mercado Pago");
        }
        if (pedido.getEstadoPago() == EstadoPago.PAGADO) {
            throw new IllegalStateException("El pedido ya está pagado");
        }
        Local local = pedido.getLocal();
        MercadoPagoCuenta cuenta = cuentas.findByLocal_Id(local.getId()).orElse(null);
        if (cuenta == null || !cuenta.estaActiva()) {
            throw new IllegalStateException("El local no tiene Mercado Pago activo");
        }
        if (pedido.getTotal() == null || pedido.getTotal().signum() <= 0) {
            throw new IllegalStateException("El pedido no tiene un total para cobrar");
        }
        String referencia = pedido.getMpReferencia() != null ? pedido.getMpReferencia() : nuevaReferencia();
        return new DatosPreferencia(pedido.getId(), pedido.getTotal(), local.getNombre(), local.getTelefono(),
                cuenta.getAccessToken(), pedido.getLinkPago(), referencia);
    }

    /**
     * Cuerpo de la preferencia. Un único ítem por el total del pedido (no uno por línea): el
     * total ya incluye extras, promos y envío, y así lo que cobra Mercado Pago es exactamente
     * lo que dice el pedido (ADR-021).
     */
    Map<String, Object> cuerpoPreferencia(DatosPreferencia d) {
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("id", "pedido-" + d.pedidoId());
        item.put("title", titulo(d.pedidoId(), d.nombreLocal()));
        item.put("quantity", 1);
        item.put("currency_id", "ARS");
        item.put("unit_price", d.total().setScale(2, RoundingMode.HALF_UP));

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("items", List.of(item));
        body.put("external_reference", d.referencia());
        if (!publicBaseUrl.isEmpty()) {
            body.put("notification_url", publicBaseUrl + "/api/webhooks/mercadopago/" + d.telefonoLocal());
        } else {
            log.warn("⚠️ app.public-base-url vacío: el pago del pedido {} no se va a marcar solo", d.pedidoId());
        }
        return body;
    }

    /** Arma el cuerpo con los datos sueltos (para tests). */
    Map<String, Object> cuerpoPreferencia(Long pedidoId, BigDecimal total, String nombreLocal, String telefonoLocal,
                                          String referencia) {
        return cuerpoPreferencia(new DatosPreferencia(pedidoId, total, nombreLocal, telefonoLocal, null, null, referencia));
    }

    static String titulo(Long pedidoId, String nombreLocal) {
        String local = nombreLocal == null || nombreLocal.isBlank() ? "" : " — " + nombreLocal.trim();
        return recortar("Pedido #" + pedidoId + local, 250);
    }

    /** Con credenciales de prueba ({@code TEST-...}) el link que sirve es el del sandbox. */
    private static String elegirLink(String token, Map<String, Object> respuesta) {
        String sandbox = texto(respuesta.get("sandbox_init_point"));
        if (token != null && token.startsWith("TEST-") && sandbox != null && !sandbox.isBlank()) {
            return sandbox;
        }
        return texto(respuesta.get("init_point"));
    }

    /** 32 caracteres hex aleatorios: no se puede adivinar ni deducir del id del pedido. */
    static String nuevaReferencia() {
        byte[] bytes = new byte[16];
        RANDOM.nextBytes(bytes);
        return "platto-" + HexFormat.of().formatHex(bytes);
    }

    // ==================== Webhook ====================

    /** Valida {@code x-signature} si el local cargó clave secreta. */
    public Verificacion verificarFirma(String telefonoLocal, String xSignature, String xRequestId, String dataId) {
        Optional<MercadoPagoCuenta> cuenta = cuentaPorTelefono(telefonoLocal);
        if (cuenta.isEmpty() || !cuenta.get().estaActiva()) {
            return Verificacion.SIN_CUENTA;
        }
        String secreto = cuenta.get().getWebhookSecret();
        if (secreto == null || secreto.isBlank()) {
            return Verificacion.SIN_SECRETO;
        }
        return MercadoPagoFirma.esValida(xSignature, xRequestId, dataId, secreto)
                ? Verificacion.VALIDA : Verificacion.INVALIDA;
    }

    /** Aviso al cliente, armado dentro de la transacción y enviado fuera de ella. */
    private record AvisoPago(Local local, ChannelName canal, String clienteId, String nombreCliente, String texto) {
    }

    /** Resultado interno del paso transaccional. */
    private record Marcado(ResultadoNotificacion resultado, AvisoPago aviso) {
    }

    /**
     * Procesa la notificación de un pago. No confía en el cuerpo del webhook: el estado, el
     * monto y la referencia salen de {@code GET /v1/payments/{id}} con el token del local.
     * Idempotente: si el pedido ya estaba pagado no hace nada.
     */
    public ResultadoNotificacion procesarPago(String telefonoLocal, String paymentId) {
        if (paymentId == null || !paymentId.matches("[0-9A-Za-z_-]{1,50}")) {
            return ResultadoNotificacion.ERROR;
        }
        Optional<MercadoPagoCuenta> cuentaOpt = cuentaPorTelefono(telefonoLocal);
        if (cuentaOpt.isEmpty() || !cuentaOpt.get().estaActiva()) {
            return ResultadoNotificacion.SIN_CUENTA;
        }
        MercadoPagoCuenta cuenta = cuentaOpt.get();
        Long localId = cuenta.getLocal().getId();

        Map<String, Object> pago;
        try {
            pago = client.obtenerPago(cuenta.getAccessToken(), paymentId);
        } catch (Exception e) {
            log.warn("⚠️ No se pudo consultar el pago {} en Mercado Pago (local {}): {}", paymentId, localId, e.getMessage());
            return ResultadoNotificacion.ERROR;
        }

        String status = texto(pago.get("status"));
        if (!"approved".equals(status)) {
            log.info("💳 Pago {} en estado {}: no se marca nada", paymentId, status);
            return ResultadoNotificacion.NO_APROBADO;
        }
        String referencia = texto(pago.get("external_reference"));
        BigDecimal monto = monto(pago.get("transaction_amount"));
        String moneda = texto(pago.get("currency_id"));
        if (referencia == null || referencia.isBlank()) {
            return ResultadoNotificacion.PEDIDO_NO_ENCONTRADO;
        }

        Marcado marcado;
        try {
            marcado = tx.execute(s -> marcar(localId, referencia, paymentId, monto, moneda));
        } catch (Exception e) {
            log.error("❌ No se pudo marcar el pago {} (local {}): {}", paymentId, localId, e.getMessage());
            return ResultadoNotificacion.ERROR;
        }
        if (marcado.aviso() != null) {
            avisarAlCliente(marcado.aviso());
        }
        return marcado.resultado();
    }

    private Marcado marcar(Long localId, String referencia, String paymentId, BigDecimal monto, String moneda) {
        Pedido pedido = pagos.buscarPorReferencia(referencia, localId).orElse(null);
        if (pedido == null) {
            // Referencia de otro local o inventada: no se toca nada.
            log.warn("⚠️ Pago {} aprobado sin pedido del local {} con esa referencia", paymentId, localId);
            return new Marcado(ResultadoNotificacion.PEDIDO_NO_ENCONTRADO, null);
        }
        if (pedido.getEstadoPago() == EstadoPago.PAGADO) {
            return new Marcado(ResultadoNotificacion.YA_PAGADO, null);
        }
        if (monto == null || pedido.getTotal() == null || monto.compareTo(pedido.getTotal()) != 0
                || (moneda != null && !"ARS".equals(moneda))) {
            log.warn("⚠️ Pago {} por {} {} no coincide con el total {} del pedido {}: se ignora",
                    paymentId, moneda, monto, pedido.getTotal(), pedido.getId());
            return new Marcado(ResultadoNotificacion.MONTO_DISTINTO, null);
        }
        int filas = pagos.marcarPagado(pedido.getId(), paymentId, LocalDateTime.now(), EstadoPago.PAGADO);
        if (filas == 0) {
            return new Marcado(ResultadoNotificacion.YA_PAGADO, null); // otra notificación ganó
        }
        // El UPDATE limpió el contexto: se relee para emitir el pedido ya pagado.
        Pedido pagado = pedidoRepository.findById(pedido.getId()).orElse(pedido);
        log.info("✅ Pedido {} pagado con Mercado Pago (pago {})", pagado.getId(), paymentId);
        try {
            webSocketService.emitirActualizacionPedido(pagado);
        } catch (Exception e) {
            log.warn("⚠️ No se pudo emitir el pago del pedido {}: {}", pagado.getId(), e.getMessage());
        }
        return new Marcado(ResultadoNotificacion.PAGADO, prepararAviso(pagado));
    }

    private AvisoPago prepararAviso(Pedido pedido) {
        ChannelName canal = pedido.getCanal();
        Cliente cliente = pedido.getCliente();
        Local local = pedido.getLocal();
        if (canal == null || !canal.esConversacional() || cliente == null || local == null
                || cliente.getTelefono() == null || cliente.getTelefono().isBlank()) {
            return null;
        }
        // El adapter lee las credenciales de Meta fuera de esta transacción.
        Hibernate.initialize(local.getConfiguracion());
        return new AvisoPago(local, canal, cliente.getTelefono(), cliente.getNombre(),
                textoPagoRecibido(pedido.getId(), pedido.getTotal()));
    }

    static String textoPagoRecibido(Long pedidoId, BigDecimal total) {
        String monto = total == null ? "" : " de " + formatearPrecio(total);
        return "¡Recibimos tu pago" + monto + " por el pedido #" + pedidoId
                + "! Gracias. Te avisamos cuando esté listo.";
    }

    /** Mismo camino que los avisos de estado: ventana de 24 h, adapter del canal e inbox. */
    private void avisarAlCliente(AvisoPago aviso) {
        try {
            if (!inboxService.dentroDeVentana(aviso.local(), aviso.canal(), aviso.clienteId())) {
                inboxService.registrarAvisoSistema(aviso.local(), aviso.canal(), aviso.clienteId(), aviso.nombreCliente(),
                        "Pago con Mercado Pago recibido. No se le avisó al cliente: pasaron más de 24 h desde su "
                                + "último mensaje.");
                return;
            }
            ResultadoEnvio envio;
            try {
                envio = channelRegistry.getAdapter(aviso.canal())
                        .send(aviso.clienteId(), aviso.texto(), aviso.local().getConfiguracion());
            } catch (Exception e) {
                envio = ResultadoEnvio.fallido(e.getMessage());
            }
            boolean enviado = envio != null && envio.enviado();
            if (!enviado) {
                log.warn("⚠️ No se pudo avisar el pago al cliente: {}", envio != null ? envio.error() : "sin resultado");
            }
            inboxService.registrarRespuestaBot(aviso.local(), aviso.canal(), aviso.clienteId(), aviso.nombreCliente(),
                    aviso.texto(), enviado ? EstadoEnvio.ENVIADO : EstadoEnvio.FALLIDO);
        } catch (Exception e) {
            log.warn("⚠️ No se pudo avisar el pago al cliente: {}", e.getMessage());
        }
    }

    // ==================== Helpers ====================

    private Optional<MercadoPagoCuenta> cuentaPorTelefono(String telefonoLocal) {
        if (telefonoLocal == null || telefonoLocal.isBlank()) {
            return Optional.empty();
        }
        return lectura.execute(status -> localRepository.findByTelefono(telefonoLocal.trim())
                .flatMap(l -> cuentas.findByLocal_Id(l.getId()))
                .map(c -> {
                    Hibernate.initialize(c.getLocal());
                    return c;
                }));
    }

    private static MercadoPagoDTO.Conexion aDTO(MercadoPagoCuenta cuenta) {
        if (cuenta == null || cuenta.getAccessToken() == null || cuenta.getAccessToken().isBlank()) {
            return new MercadoPagoDTO.Conexion(false, false, null, false);
        }
        String token = cuenta.getAccessToken();
        return new MercadoPagoDTO.Conexion(true, cuenta.estaActiva(),
                token.length() > 4 ? token.substring(token.length() - 4) : null,
                cuenta.getWebhookSecret() != null && !cuenta.getWebhookSecret().isBlank());
    }

    private static BigDecimal monto(Object valor) {
        if (valor instanceof Number n) {
            return new BigDecimal(n.toString());
        }
        if (valor instanceof String s && !s.isBlank()) {
            try {
                return new BigDecimal(s.trim());
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    private static String formatearPrecio(BigDecimal total) {
        NumberFormat formato = NumberFormat.getIntegerInstance(Locale.forLanguageTag("es-AR"));
        return "$ " + formato.format(total.setScale(0, RoundingMode.HALF_UP));
    }

    /** Valor de un campo del JSON de Mercado Pago como texto (los ids pueden venir como número). */
    static String texto(Object valor) {
        return valor == null ? null : String.valueOf(valor);
    }

    private static String limpiar(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    private static String recortar(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }
}
