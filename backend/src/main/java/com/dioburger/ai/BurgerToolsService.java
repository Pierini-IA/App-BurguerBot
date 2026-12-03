package com.dioburger.ai;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.support.JsonNav;
import com.dioburger.estados.ConfigFase;
import com.dioburger.estados.EstadosLocalService;
import com.dioburger.inbox.DerivacionHumanoService;
import com.dioburger.model.dto.*;
import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.pagos.MercadoPagoService;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.model.enums.Feature;
import com.dioburger.service.MenuService;
import com.dioburger.service.PedidoService;
import com.dioburger.service.PlanService;
import com.dioburger.service.PromocionService;
import com.dioburger.service.ReservaService;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Define las tools del bot gastronómico (sirven para cualquier rubro) y las ejecuta llamando a los
 * servicios de dominio ya existentes ({@link PedidoService}, {@link MenuService},
 * {@link ReservaService}) in-process — sin pasar por HTTP ni por n8n.
 *
 * Como estas llamadas no pasan por el binding de Spring MVC, las validaciones
 * {@code @Valid} de los DTOs no se disparan solas acá: los chequeos mínimos
 * imprescindibles (ej. que el pedido tenga al menos un item) se hacen a mano
 * antes de invocar al servicio.
 *
 * Cada método de ejecución nunca lanza: captura cualquier error y lo devuelve
 * como texto/JSON al modelo, para que el agent loop pueda seguir (y eventualmente
 * explicarle el problema al cliente) en vez de romper el pipeline.
 *
 * @author Dio Burger Team
 * @version 1.0.0
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class BurgerToolsService {

    private static final DateTimeFormatter ISO_DATETIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss");

    private final PedidoService pedidoService;
    private final MenuService menuService;
    private final ReservaService reservaService;
    private final PlanService planService;
    private final ObjectMapper objectMapper;
    private final PersonalizacionBotService personalizacionBotService;
    private final ProductoRepository productoRepository;
    private final DerivacionHumanoService derivacionHumanoService;
    private final PromocionService promocionService;
    private final EstadosLocalService estadosLocalService;

    /**
     * Link de pago de Mercado Pago (ADR-021). Por campo y opcional: no toca el constructor; sin
     * él, un pedido con Mercado Pago se crea igual y el bot avisa que no hay link.
     */
    @Autowired(required = false)
    private MercadoPagoService mercadoPagoService;

    /** Link de mentira del simulador: el simulador no crea preferencias reales. */
    static final String LINK_PAGO_SIMULADO = "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=SIMULADO";

    /** Tools que escriben en la base: en simulación (ADR-010) no persisten. */
    public static final Set<String> TOOLS_DE_ESCRITURA =
            Set.of("crear_pedido", "modificar_pedido", "cancelar_pedido", "crear_reserva", "derivar_a_humano");

    // ==================== Definiciones ====================

    public List<ToolDefinition> getDefinitions(boolean commentMode) {
        return getDefinitions(commentMode, mediosSinMercadoPago());
    }

    /** Todos los medios menos Mercado Pago, que depende de la cuenta del local (ADR-021). */
    private static List<MedioPago> mediosSinMercadoPago() {
        return new ArrayList<>(EnumSet.complementOf(EnumSet.of(MedioPago.MERCADO_PAGO)));
    }

    /**
     * @param mediosPago medios de pago que acepta el local (personalización, ADR-010): son el
     *                   enum del parámetro {@code medio_pago} de {@code crear_pedido}
     */
    public List<ToolDefinition> getDefinitions(boolean commentMode, List<MedioPago> mediosPago) {
        if (commentMode) {
            return List.of(definicionConsultarDisponibilidad(), definicionConsultarHorariosYUbicacion());
        }
        return List.of(
                definicionConsultarDisponibilidad(),
                definicionConsultarHorariosYUbicacion(),
                definicionCrearPedido(mediosPago == null || mediosPago.isEmpty()
                        ? mediosSinMercadoPago() : mediosPago),
                definicionModificarPedido(),
                definicionCancelarPedido(),
                definicionConsultarEstadoPedido(),
                definicionCrearReserva(),
                definicionDerivarAHumano()
        );
    }

    // ==================== Ejecución ====================

    public String execute(String toolName, String argumentsJson, ToolExecutionContext context) {
        try {
            Map<String, Object> args = argumentsJson == null || argumentsJson.isBlank()
                    ? Map.of()
                    : objectMapper.readValue(argumentsJson, Map.class);

            if (context.simulacion() && TOOLS_DE_ESCRITURA.contains(toolName)) {
                return simular(toolName, args, context);
            }

            return switch (toolName) {
                case "consultar_disponibilidad" -> consultarDisponibilidad(context);
                case "consultar_horarios_y_ubicacion" -> consultarHorariosYUbicacion(context);
                case "crear_pedido" -> crearPedido(args, context);
                case "modificar_pedido" -> modificarPedido(args, context);
                case "cancelar_pedido" -> cancelarPedido(args, context);
                case "consultar_estado_pedido" -> consultarEstadoPedido(context);
                case "crear_reserva" -> crearReserva(args, context);
                case "derivar_a_humano" -> derivarAHumano(args, context);
                default -> errorJson("Tool desconocida: " + toolName);
            };
        } catch (Exception e) {
            log.error("❌ Error ejecutando tool '{}': {}", toolName, e.getMessage(), e);
            return errorJson(e.getMessage() != null ? e.getMessage() : "Error inesperado ejecutando " + toolName);
        }
    }

    // ==================== Implementaciones ====================

    private String consultarDisponibilidad(ToolExecutionContext context) {
        Map<String, Object> disponibilidad = menuService.obtenerProductosConStock(context.local().getTelefono());
        return toJson(disponibilidad);
    }

    private String consultarHorariosYUbicacion(ToolExecutionContext context) {
        Local local = context.local();
        ConfiguracionLocal config = local.getConfiguracion();

        Map<String, Object> info = Map.of(
                "nombre", local.getNombre(),
                "direccion", local.getDireccion(),
                "horaApertura", config.getHoraApertura().toString(),
                "horaCierre", config.getHoraCierre().toString(),
                "permiteDelivery", config.getPermiteDelivery(),
                "permiteTakeAway", config.getPermiteTakeAway(),
                "permiteReservas", config.getPermiteReservas()
        );
        return toJson(info);
    }

    /** Ventana en la que un pedido idéntico del mismo cliente se toma como repetido. */
    private static final int MINUTOS_PEDIDO_REPETIDO = 3;

    private String crearPedido(Map<String, Object> args, ToolExecutionContext context) {
        if (context.commentMode()) {
            return errorJson("No se pueden crear pedidos desde un comentario público");
        }

        List<PedidoItemDTO> items = parseItems(args.get("items"));
        if (items.isEmpty()) {
            return errorJson("El pedido debe tener al menos un producto");
        }
        // "Sí, confirmo" después de que el pedido ya se creó: no se duplica (ADR-025).
        Optional<Pedido> repetido = pedidoService.buscarPedidoRepetidoReciente(context.local().getTelefono(),
                context.telefonoCliente(), asString(args, "modalidad"), items, MINUTOS_PEDIDO_REPETIDO);
        if (repetido != null && repetido.isPresent()) {
            Pedido ya = repetido.get();
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("pedidoId", ya.getId());
            out.put("estado", ya.getEstado().name());
            out.put("total", ya.getTotal());
            out.put("yaExistia", true);
            out.put("instruccion", "Este mismo pedido ya estaba creado hace un momento: NO se creó otro. "
                    + "Decile al cliente que su pedido ya está tomado. Si de verdad quiere más unidades, "
                    + "usá modificar_pedido.");
            return toJson(out);
        }

        String errorMedio = validarMedioPago(asString(args, "medio_pago"), context);
        if (errorMedio != null) {
            return errorJson(errorMedio);
        }

        PedidoDTO dto = PedidoDTO.builder()
                .requestId(context.requestSeed() + ":crear-pedido")
                .cliente(ClienteDTO.builder()
                        .nombre(nombreClientePorDefecto(context))
                        .telefono(context.telefonoCliente())
                        .build())
                .modalidad(asString(args, "modalidad"))
                .direccionEnvio(asString(args, "direccion_envio"))
                .medioPago(asString(args, "medio_pago"))
                .items(items)
                .horaPedido(asString(args, "hora_pedido"))
                .build();

        // El canal queda en el pedido: los avisos de estado salen por el mismo (ADR-017).
        Pedido pedido = pedidoService.crearPedido(dto, context.local().getTelefono(),
                com.dioburger.model.enums.OrigenPedido.BOT, context.canal());
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("pedidoId", pedido.getId());
        out.put("estado", pedido.getEstado().name());
        out.put("total", pedido.getTotal());
        out.put("modalidad", pedido.getModalidad().name());
        if (pedido.getHoraProgramada() != null) {
            out.put("horaProgramada", pedido.getHoraProgramada().toLocalTime().toString());
        }
        if (pedido.getMedioPago() == MedioPago.MERCADO_PAGO) {
            agregarLinkDePago(out, pedido);
        }
        return toJson(out);
    }

    /**
     * Pedido con Mercado Pago (ADR-021): el link va en el resultado con la instrucción de
     * mandarlo tal cual. Si no se pudo crear, el pedido ya quedó registrado igual: el bot lo
     * dice y ofrece otro medio (nunca se pierde el pedido por un fallo de Mercado Pago).
     */
    private void agregarLinkDePago(Map<String, Object> out, Pedido pedido) {
        MercadoPagoService.LinkDePago link;
        try {
            link = mercadoPagoService != null
                    ? mercadoPagoService.crearLinkDePago(pedido.getId())
                    : new MercadoPagoService.LinkDePago(null, "Mercado Pago no está disponible");
        } catch (Exception e) {
            log.warn("⚠️ No se pudo crear el link de pago del pedido {}: {}", pedido.getId(), e.getMessage());
            link = new MercadoPagoService.LinkDePago(null, "No se pudo generar el link de pago");
        }
        out.put("medioPago", MedioPago.MERCADO_PAGO.name());
        if (link.ok()) {
            out.put("linkPago", link.link());
            out.put("instruccion", "Mandale al cliente este link de pago de Mercado Pago tal cual, sin cambiarle "
                    + "nada ni acortarlo: " + link.link() + " . Decile que cuando el pago se acredite le "
                    + "confirmamos por acá.");
        } else {
            out.put("linkPagoError", link.error());
            out.put("instruccion", "El pedido quedó registrado, pero no se pudo generar el link de Mercado Pago. "
                    + "Decíselo al cliente y ofrecele pagar con otro medio de los que acepta el local "
                    + "(al retirar o al recibir el pedido). No inventes ningún link.");
        }
    }

    private String modificarPedido(Map<String, Object> args, ToolExecutionContext context) {
        if (context.commentMode()) {
            return errorJson("No se pueden modificar pedidos desde un comentario público");
        }

        Long pedidoId = pedidoIdOElUltimo(args, context);
        if (pedidoId == null) {
            return errorJson("Este cliente no tiene ningún pedido reciente para modificar");
        }

        List<PedidoItemDTO> items = parseItems(args.get("items"));
        if (items.isEmpty()) {
            return errorJson("El pedido debe tener al menos un producto");
        }

        ModificarPedidoDTO dto = ModificarPedidoDTO.builder()
                .requestId(context.requestSeed() + ":modificar-pedido")
                .items(items)
                .horaPedido(asString(args, "hora_pedido"))
                .direccionEnvio(asString(args, "direccion_envio"))
                .observaciones(asString(args, "observaciones"))
                .build();

        if (context.telefonoCliente() == null || context.telefonoCliente().isBlank()) {
            return errorJson("No se pudo identificar al cliente para modificar el pedido");
        }

        // Solo pedidos del mismo teléfono que escribe (si no, el servicio responde "no encontrado")
        Pedido pedido = pedidoService.modificarPedido(pedidoId, dto, context.local().getTelefono(),
                context.telefonoCliente());
        return toJson(Map.of(
                "pedidoId", pedido.getId(),
                "estado", pedido.getEstado().name(),
                "total", pedido.getTotal()
        ));
    }

    private String cancelarPedido(Map<String, Object> args, ToolExecutionContext context) {
        if (context.commentMode()) {
            return errorJson("No se pueden cancelar pedidos desde un comentario público");
        }

        Long pedidoId = pedidoIdOElUltimo(args, context);
        if (pedidoId == null) {
            return errorJson("Este cliente no tiene ningún pedido reciente para cancelar");
        }

        CancelarPedidoDTO dto = CancelarPedidoDTO.builder()
                .requestId(context.requestSeed() + ":cancelar-pedido")
                .motivo(asString(args, "motivo"))
                .build();

        if (context.telefonoCliente() == null || context.telefonoCliente().isBlank()) {
            return errorJson("No se pudo identificar al cliente para cancelar el pedido");
        }

        // Solo pedidos del mismo teléfono que escribe (si no, el servicio responde "no encontrado")
        Pedido pedido = pedidoService.cancelarPedido(pedidoId, dto, context.local().getTelefono(),
                context.telefonoCliente());
        return toJson(Map.of("pedidoId", pedido.getId(), "estado", pedido.getEstado().name()));
    }

    /**
     * El modelo no siempre recuerda el id del pedido que creó unos mensajes atrás: si no lo manda,
     * se toma el pedido más reciente de este cliente en este local. Sin eso, "agregale otra" creaba
     * un pedido nuevo y "cancelalo" terminaba derivado a una persona.
     */
    private Long pedidoIdOElUltimo(Map<String, Object> args, ToolExecutionContext context) {
        Long pedidoId = asLong(args, "pedido_id");
        if (pedidoId != null) {
            return pedidoId;
        }
        if (context.telefonoCliente() == null || context.telefonoCliente().isBlank()) {
            return null;
        }
        return pedidoService.obtenerUltimoPedidoCliente(context.local().getTelefono(), context.telefonoCliente())
                .map(Pedido::getId)
                .orElse(null);
    }

    private String consultarEstadoPedido(ToolExecutionContext context) {
        return pedidoService.obtenerUltimoPedidoCliente(context.local().getTelefono(), context.telefonoCliente())
                .map(pedido -> {
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("pedidoId", pedido.getId());
                    // El nombre que eligió el local ("Armando tu pote"), no el técnico (ADR-017).
                    out.put("estado", nombreEstadoParaCliente(context.local(), pedido.getEstado()));
                    out.put("fase", pedido.getEstado().name());
                    out.put("modalidad", pedido.getModalidad().name());
                    out.put("total", pedido.getTotal());
                    out.put("horaPedido", pedido.getHoraPedido().toString());
                    if (pedido.getHoraProgramada() != null) {
                        out.put("horaProgramada", pedido.getHoraProgramada().toString());
                    }
                    // "¿Ya pagué?" se responde con esto (ADR-021).
                    if (pedido.getMedioPago() != null) {
                        out.put("medioPago", pedido.getMedioPago().name());
                    }
                    if (pedido.getEstadoPago() != null) {
                        out.put("estadoPago", pedido.getEstadoPago().name());
                    }
                    if (pedido.getMedioPago() == MedioPago.MERCADO_PAGO
                            && pedido.getEstadoPago() != EstadoPago.PAGADO && pedido.getLinkPago() != null) {
                        out.put("linkPago", pedido.getLinkPago());
                    }
                    return toJson(out);
                })
                .orElseGet(() -> toJson(Map.of("mensaje", "No encontré ningún pedido reciente para este número")));
    }

    /**
     * Nombre visible del estado en este local. CONFIRMADO no es una fase propia (ADR-015): se
     * muestra como la fase de entrada. Si no hay configuración, queda la plantilla Clásico.
     */
    private String nombreEstadoParaCliente(Local local, EstadoPedido estado) {
        EstadoPedido fase = estado == EstadoPedido.CONFIRMADO ? EstadoPedido.PENDIENTE : estado;
        try {
            ConfigFase config = estadosLocalService.configuracion(local).get(fase);
            if (config != null && config.nombre() != null && !config.nombre().isBlank()) {
                return config.nombre();
            }
        } catch (Exception e) {
            log.warn("⚠️ No se pudo leer el nombre del estado {} del local {}: {}",
                    fase, local != null ? local.getId() : null, e.getMessage());
        }
        return fase.name();
    }

    private String crearReserva(Map<String, Object> args, ToolExecutionContext context) {
        if (context.commentMode()) {
            return errorJson("No se pueden crear reservas desde un comentario público");
        }
        // Mismo gating que POST /api/bot/reserva (@RequiresFeature): plan sin reservas o vencido.
        if (!planService.tieneAccesoFeature(context.local(), Feature.SISTEMA_RESERVAS)) {
            return errorJson("Este local no toma reservas por este medio. "
                    + "El cliente puede comunicarse directamente con el local para reservar.");
        }

        String horaReservaStr = asString(args, "hora_reserva");
        if (horaReservaStr == null) {
            return errorJson("Falta hora_reserva (formato yyyy-MM-dd'T'HH:mm:ss)");
        }

        Integer numeroPersonas = asInteger(args, "numero_personas");
        if (numeroPersonas == null || numeroPersonas <= 0) {
            return errorJson("Falta numero_personas (debe ser mayor a 0)");
        }

        ReservaDTO dto = ReservaDTO.builder()
                .requestId(context.requestSeed() + ":crear-reserva")
                .cliente(ClienteDTO.builder()
                        .nombre(nombreClientePorDefecto(context))
                        .telefono(context.telefonoCliente())
                        .build())
                .horaReserva(LocalDateTime.parse(horaReservaStr, ISO_DATETIME))
                .numeroPersonas(numeroPersonas)
                .observaciones(asString(args, "observaciones"))
                .build();

        ReservaResponseDTO reserva = reservaService.crearReserva(context.local().getTelefono(), dto);
        return toJson(Map.of(
                "reservaId", reserva.getId(),
                "estado", reserva.getEstado(),
                "numeroPersonas", reserva.getNumeroPersonas()
        ));
    }

    /**
     * Pasa la conversación del cliente a HUMANO sin dueño, avisa en el inbox y le manda al
     * cliente un aviso fijo por el mismo canal (ADR-015/016). Solo chats privados (WhatsApp,
     * Instagram Direct, Messenger): en comentarios públicos la tool no se
     * ofrece. El modelo no tiene que responder nada más: con la conversación en HUMANO, el
     * webhook descarta su respuesta final.
     */
    private String derivarAHumano(Map<String, Object> args, ToolExecutionContext context) {
        if (context.commentMode()) {
            return errorJson("No se puede derivar un comentario público");
        }
        if (context.telefonoCliente() == null || context.telefonoCliente().isBlank()) {
            return errorJson("No se pudo identificar al cliente para derivar la conversación");
        }
        DerivacionHumanoService.Resultado resultado = derivacionHumanoService.derivar(context.local(),
                context.canal(), context.telefonoCliente(), context.nombreCliente(), asString(args, "motivo"));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("derivada", true);
        out.put("yaEstabaDerivada", !resultado.derivada());
        out.put("avisoEnviado", resultado.avisoEnviado());
        out.put("instruccion", "Ya se le avisó al cliente que lo va a atender una persona del local. "
                + "No hace falta que respondas nada más.");
        return toJson(out);
    }

    // ==================== Simulación (ADR-010) ====================

    /**
     * Respuesta creíble para una tool de escritura sin tocar la base: valida lo que el flujo
     * real validaría y se puede chequear sin escribir (productos del local, medio de pago,
     * modalidad) y devuelve un resultado con la misma forma que el real.
     */
    private String simular(String toolName, Map<String, Object> args, ToolExecutionContext context) {
        log.info("🧪 Simulación: la tool '{}' no persiste (local {})", toolName, context.local().getId());
        return switch (toolName) {
            case "crear_pedido" -> simularCrearPedido(args, context);
            case "modificar_pedido" -> simularModificarPedido(args, context);
            case "cancelar_pedido" -> simularCancelarPedido(args);
            case "crear_reserva" -> simularCrearReserva(args, context);
            case "derivar_a_humano" -> simularDerivarAHumano(args);
            default -> errorJson("Tool desconocida: " + toolName);
        };
    }

    private String simularCrearPedido(Map<String, Object> args, ToolExecutionContext context) {
        List<PedidoItemDTO> items = parseItems(args.get("items"));
        if (items.isEmpty()) {
            return errorJson("El pedido debe tener al menos un producto");
        }
        String errorMedio = validarMedioPago(asString(args, "medio_pago"), context);
        if (errorMedio != null) {
            return errorJson(errorMedio);
        }
        String modalidad = asString(args, "modalidad");
        modalidad = modalidad != null ? modalidad.trim().toUpperCase(Locale.ROOT) : null;
        if (!"DELIVERY".equals(modalidad) && !"RETIRAR".equals(modalidad)) {
            return errorJson("Modalidad inválida: usá DELIVERY o RETIRAR");
        }
        ConfiguracionLocal config = context.local().getConfiguracion();
        if ("DELIVERY".equals(modalidad)) {
            if (config != null && !Boolean.TRUE.equals(config.getPermiteDelivery())) {
                return errorJson("El local no hace delivery");
            }
            String direccion = asString(args, "direccion_envio");
            if (direccion == null || direccion.isBlank()) {
                return errorJson("Falta la dirección de envío para un pedido DELIVERY");
            }
        }

        BigDecimal subtotal = calcularTotalSimulado(items, context);
        if (subtotal == null) {
            return errorJson("Algún producto no existe en el menú del local o está agotado");
        }
        // Mismo criterio que el pedido real (ADR-015): DELIVERY suma el envío al total.
        BigDecimal costoEnvio = personalizacion(context).getNegocio().getCostoEnvio();
        boolean conEnvio = "DELIVERY".equals(modalidad) && costoEnvio != null && costoEnvio.signum() > 0;

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("pedidoId", idSimulado(context, "pedido"));
        out.put("estado", "PENDIENTE");
        out.put("total", conEnvio ? subtotal.add(costoEnvio) : subtotal);
        out.put("modalidad", modalidad);
        if (conEnvio) {
            out.put("costoEnvio", costoEnvio);
        }
        if ("MERCADO_PAGO".equalsIgnoreCase(asString(args, "medio_pago").trim())) {
            out.put("medioPago", MedioPago.MERCADO_PAGO.name());
            out.put("linkPago", LINK_PAGO_SIMULADO);
            out.put("instruccion", "Mandale al cliente este link de pago de Mercado Pago tal cual: "
                    + LINK_PAGO_SIMULADO + " (en el simulador el link es de prueba).");
        }
        return toJson(out);
    }

    private String simularModificarPedido(Map<String, Object> args, ToolExecutionContext context) {
        // En el simulador no hay pedido real: sin id se responde con uno de muestra.
        Long pedidoId = asLong(args, "pedido_id") != null ? asLong(args, "pedido_id") : Long.valueOf(1);
        List<PedidoItemDTO> items = parseItems(args.get("items"));
        if (items.isEmpty()) {
            return errorJson("El pedido debe tener al menos un producto");
        }
        BigDecimal total = calcularTotalSimulado(items, context);
        if (total == null) {
            return errorJson("Algún producto no existe en el menú del local o está agotado");
        }
        return toJson(Map.of("pedidoId", pedidoId, "estado", "PENDIENTE", "total", total));
    }

    private String simularCancelarPedido(Map<String, Object> args) {
        // En el simulador no hay pedido real: sin id se responde con uno de muestra.
        Long pedidoId = asLong(args, "pedido_id") != null ? asLong(args, "pedido_id") : Long.valueOf(1);
        return toJson(Map.of("pedidoId", pedidoId, "estado", "CANCELADO"));
    }

    private String simularCrearReserva(Map<String, Object> args, ToolExecutionContext context) {
        ConfiguracionLocal config = context.local().getConfiguracion();
        if (config != null && !Boolean.TRUE.equals(config.getPermiteReservas())) {
            return errorJson("El local no toma reservas");
        }
        String horaReservaStr = asString(args, "hora_reserva");
        if (horaReservaStr == null) {
            return errorJson("Falta hora_reserva (formato yyyy-MM-dd'T'HH:mm:ss)");
        }
        LocalDateTime hora;
        try {
            hora = LocalDateTime.parse(horaReservaStr, ISO_DATETIME);
        } catch (Exception e) {
            return errorJson("hora_reserva inválida (formato yyyy-MM-dd'T'HH:mm:ss)");
        }
        Integer numeroPersonas = asInteger(args, "numero_personas");
        if (numeroPersonas == null || numeroPersonas <= 0) {
            return errorJson("Falta numero_personas (debe ser mayor a 0)");
        }
        return toJson(Map.of(
                "reservaId", idSimulado(context, "reserva"),
                "estado", "CONFIRMADA",
                "numeroPersonas", numeroPersonas,
                "horaReserva", hora.format(ISO_DATETIME)
        ));
    }

    /** En el simulador no hay conversación real: no se toca el inbox ni se envía nada. */
    private String simularDerivarAHumano(Map<String, Object> args) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("derivada", true);
        out.put("simulada", true);
        String motivo = asString(args, "motivo");
        if (motivo != null) {
            out.put("motivo", motivo);
        }
        out.put("avisoAlCliente", DerivacionHumanoService.AVISO_AL_CLIENTE);
        return toJson(out);
    }

    /**
     * Suma precio de venta × cantidad con los productos reales del local (precio de promo si está
     * vigente, igual que el pedido real, ADR-015); null si alguno no vale. Sin envío: modificar un
     * pedido conserva el envío ya cobrado.
     */
    private BigDecimal calcularTotalSimulado(List<PedidoItemDTO> items, ToolExecutionContext context) {
        BigDecimal total = BigDecimal.ZERO;
        for (PedidoItemDTO item : items) {
            if (item.getProductoId() == null || item.getCantidad() == null || item.getCantidad() <= 0) {
                return null;
            }
            Producto producto = productoRepository.findByIdAndLocal(item.getProductoId(), context.local()).orElse(null);
            if (producto == null || Boolean.TRUE.equals(producto.getEstaAgotado()) || producto.getPrecio() == null) {
                return null;
            }
            total = total.add(promocionService.precioDeVenta(producto).multiply(BigDecimal.valueOf(item.getCantidad())));
        }
        return total;
    }

    /** Id numérico estable por mensaje (el modelo puede usarlo para modificar o cancelar después). */
    private long idSimulado(ToolExecutionContext context, String tipo) {
        String seed = (context.requestSeed() != null ? context.requestSeed() : "sim") + ":" + tipo;
        return 90_000L + Math.floorMod(seed.hashCode(), 10_000);
    }

    // ==================== Medios de pago configurables (ADR-010) ====================

    private PersonalizacionBotDTO personalizacion(ToolExecutionContext context) {
        if (context.personalizacion() != null) {
            return context.personalizacion().conDefaults();
        }
        PersonalizacionBotDTO guardada = personalizacionBotService.obtener(context.local());
        // Mercado Pago entra o sale según la cuenta del local (ADR-021).
        return mercadoPagoService != null && guardada != null
                ? mercadoPagoService.conMediosDelLocal(context.local(), guardada) : guardada;
    }

    /** null si el medio es válido y el local lo acepta; si no, el error para el modelo. */
    private String validarMedioPago(String medio, ToolExecutionContext context) {
        if (medio == null || medio.isBlank()) {
            return "Falta medio_pago";
        }
        MedioPago medioPago;
        try {
            medioPago = MedioPago.valueOf(medio.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            return "Medio de pago inválido: " + medio;
        }
        List<MedioPago> aceptados = personalizacion(context).getNegocio().getMediosPago();
        if (!aceptados.contains(medioPago)) {
            return "El local no acepta " + medioPago.name() + ". Medios aceptados: "
                    + aceptados.stream().map(Enum::name).toList();
        }
        return null;
    }

    // ==================== Helpers de parseo ====================

    private List<PedidoItemDTO> parseItems(Object rawItems) {
        List<Map<String, Object>> items = JsonNav.asListOfMaps(rawItems);
        List<PedidoItemDTO> result = new ArrayList<>();
        if (items == null) {
            return result;
        }
        for (Map<String, Object> item : items) {
            // Sin la clave extras_ids queda null ("no vino"): al modificar, el servicio conserva los
            // extras que ya tenía el ítem (H2, ADR-017). [] explícito = sin extras.
            List<Long> extrasIds = null;
            if (item.get("extras_ids") instanceof List<?> rawExtras) {
                extrasIds = new ArrayList<>();
                for (Object extraId : rawExtras) {
                    if (extraId instanceof Number number) {
                        extrasIds.add(number.longValue());
                    }
                }
            }
            result.add(PedidoItemDTO.builder()
                    .productoId(asLong(item, "producto_id"))
                    .cantidad(asInteger(item, "cantidad"))
                    .observaciones(asString(item, "observaciones"))
                    .extrasIds(extrasIds)
                    .build());
        }
        return result;
    }

    /** Nombre del cliente si Meta lo informó; si no, "Cliente WhatsApp" / "Cliente Instagram" / "Cliente Messenger". */
    private static String nombreClientePorDefecto(ToolExecutionContext context) {
        if (context.nombreCliente() != null && !context.nombreCliente().isBlank()) {
            return context.nombreCliente();
        }
        return "Cliente " + context.canal().getNombreVisible();
    }

    private String asString(Map<String, Object> args, String key) {
        Object value = args.get(key);
        return value != null ? value.toString() : null;
    }

    private Long asLong(Map<String, Object> args, String key) {
        Object value = args.get(key);
        return value instanceof Number number ? number.longValue() : null;
    }

    private Integer asInteger(Map<String, Object> args, String key) {
        Object value = args.get(key);
        return value instanceof Number number ? number.intValue() : null;
    }

    private String toJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            return "{\"error\":\"No se pudo serializar la respuesta\"}";
        }
    }

    private String errorJson(String message) {
        return toJson(Map.of("error", message != null ? message : "Error desconocido ejecutando la tool"));
    }

    // ==================== Definiciones de las tools (JSON schema) ====================

    private ToolDefinition definicionConsultarDisponibilidad() {
        return new ToolDefinition(
                "consultar_disponibilidad",
                "Consulta qué productos del menú están disponibles ahora mismo según el stock de ingredientes.",
                Map.of("type", "object", "properties", Map.of(), "required", List.of())
        );
    }

    private ToolDefinition definicionConsultarHorariosYUbicacion() {
        return new ToolDefinition(
                "consultar_horarios_y_ubicacion",
                "Consulta horarios de atención, dirección del local y modalidades disponibles (delivery/retiro/reservas).",
                Map.of("type", "object", "properties", Map.of(), "required", List.of())
        );
    }

    private ToolDefinition definicionCrearPedido(List<MedioPago> mediosPago) {
        Map<String, Object> itemSchema = Map.of(
                "type", "object",
                "properties", Map.of(
                        "producto_id", Map.of("type", "integer", "description", "ID del producto (según el menú)"),
                        "cantidad", Map.of("type", "integer", "description", "Cantidad de unidades"),
                        "observaciones", Map.of("type", "string", "description", "Ej: sin cebolla, bien cocida"),
                        "extras_ids", Map.of("type", "array", "items", Map.of("type", "integer"),
                                "description", "IDs de los extras de ESE producto, según el menú o consultar_disponibilidad")
                ),
                "required", List.of("producto_id", "cantidad")
        );

        Map<String, Object> properties = Map.of(
                "modalidad", Map.of("type", "string", "enum", List.of("DELIVERY", "RETIRAR")),
                "direccion_envio", Map.of("type", "string", "description", "Obligatoria si modalidad es DELIVERY"),
                "medio_pago", Map.of("type", "string", "enum",
                        mediosPago.stream().map(Enum::name).toList()),
                "items", Map.of("type", "array", "items", itemSchema),
                "hora_pedido", Map.of("type", "string", "description",
                        "Solo si el cliente lo pide para más tarde: hora de HOY, formato HH:mm, dentro del horario "
                                + "de atención. No se toman pedidos para otro día.")
        );

        return new ToolDefinition(
                "crear_pedido",
                "Crea un nuevo pedido para el cliente que está escribiendo, una vez confirmados todos los datos.",
                Map.of("type", "object", "properties", properties, "required", List.of("modalidad", "medio_pago", "items"))
        );
    }

    private ToolDefinition definicionModificarPedido() {
        Map<String, Object> itemSchema = Map.of(
                "type", "object",
                "properties", Map.of(
                        "producto_id", Map.of("type", "integer"),
                        "cantidad", Map.of("type", "integer"),
                        "observaciones", Map.of("type", "string"),
                        "extras_ids", Map.of("type", "array", "items", Map.of("type", "integer"),
                                "description", "IDs de los extras de ese producto. Si no lo mandás, se conservan los "
                                        + "que ya tenía ese producto en el pedido; [] los quita.")
                ),
                "required", List.of("producto_id", "cantidad")
        );

        Map<String, Object> properties = Map.of(
                "pedido_id", Map.of("type", "integer", "description",
                        "ID del pedido a modificar (debe estar PENDIENTE). Si no lo sabés, no lo mandes: se usa "
                                + "el pedido más reciente del cliente."),
                "items", Map.of("type", "array", "items", itemSchema, "description", "Reemplaza todos los items anteriores"),
                "hora_pedido", Map.of("type", "string", "description",
                        "Nueva hora de HOY, formato HH:mm, dentro del horario de atención (opcional)"),
                "direccion_envio", Map.of("type", "string"),
                "observaciones", Map.of("type", "string")
        );

        return new ToolDefinition(
                "modificar_pedido",
                "Modifica un pedido que el cliente ya hizo (solo si está en estado PENDIENTE). Usala cuando "
                        + "quiere agregar, sacar o cambiar algo de un pedido ya confirmado: NO crees otro pedido "
                        + "con crear_pedido. `items` reemplaza la lista completa, así que mandá también lo que "
                        + "ya tenía (si no lo recordás, preguntale al cliente).",
                Map.of("type", "object", "properties", properties, "required", List.of("items"))
        );
    }

    private ToolDefinition definicionCancelarPedido() {
        Map<String, Object> properties = Map.of(
                "pedido_id", Map.of("type", "integer", "description",
                        "ID del pedido. Si no lo sabés, no lo mandes: se cancela el pedido más reciente del cliente."),
                "motivo", Map.of("type", "string")
        );
        return new ToolDefinition(
                "cancelar_pedido",
                "Cancela un pedido existente del cliente (solo PENDIENTE o EN_PREPARACION, según anticipación mínima).",
                Map.of("type", "object", "properties", properties, "required", List.of())
        );
    }

    private ToolDefinition definicionConsultarEstadoPedido() {
        return new ToolDefinition(
                "consultar_estado_pedido",
                "Consulta el estado del pedido más reciente del cliente que está escribiendo. "
                        + "Al cliente decile el estado con el texto de `estado` (es el nombre que usa el local); "
                        + "`fase` es interno, no lo menciones. Si pregunta si ya se acreditó el pago, respondé "
                        + "con `estadoPago` (PAGADO = ya lo recibimos; PENDIENTE = todavía no nos llegó). Si es "
                        + "Mercado Pago y sigue pendiente, podés reenviarle `linkPago` tal cual.",
                Map.of("type", "object", "properties", Map.of(), "required", List.of())
        );
    }

    private ToolDefinition definicionCrearReserva() {
        Map<String, Object> properties = Map.of(
                "hora_reserva", Map.of("type", "string", "description", "Fecha y hora ISO, formato yyyy-MM-dd'T'HH:mm:ss"),
                "numero_personas", Map.of("type", "integer"),
                "observaciones", Map.of("type", "string")
        );
        return new ToolDefinition(
                "crear_reserva",
                "Reserva una mesa para el cliente que está escribiendo.",
                Map.of("type", "object", "properties", properties, "required", List.of("hora_reserva", "numero_personas"))
        );
    }

    private ToolDefinition definicionDerivarAHumano() {
        Map<String, Object> properties = Map.of(
                "motivo", Map.of("type", "string",
                        "description", "Motivo corto (hasta 200 caracteres), p. ej. 'reclamo por un pedido demorado'")
        );
        return new ToolDefinition(
                "derivar_a_humano",
                "Pasa la conversación a una persona del local y le avisa al cliente. Usala si hay un reclamo, "
                        + "si el cliente pide hablar con una persona o si pregunta algo que no podés resolver.",
                Map.of("type", "object", "properties", properties, "required", List.of("motivo"))
        );
    }
}
