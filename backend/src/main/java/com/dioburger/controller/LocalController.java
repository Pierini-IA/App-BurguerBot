package com.dioburger.controller;

import com.dioburger.config.ZonaHoraria;
import com.dioburger.model.dto.ConfiguracionLocalDTO;
import com.dioburger.model.dto.MiLocalDTO;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.ReservaDTO;
import com.dioburger.model.dto.ReservaResponseDTO;
import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.Reserva;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Feature;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.pagos.MercadoPagoService;
import com.dioburger.model.enums.PlanFeatureMatrix;
import com.dioburger.model.enums.PlanSuscripcion;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.repository.ReservaRepository;
import com.dioburger.repository.UsuarioRepository;
import com.dioburger.security.RequiresFeature;
import com.dioburger.service.PedidoService;
import com.dioburger.service.ReportesService;
import com.dioburger.service.ReservaService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import com.dioburger.exception.NotFoundException;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * Controlador REST para operaciones del panel web del local.
 * Accesible para usuarios autenticados (ROLE_ADMIN o ROLE_COCINA).
 * 
 * Endpoints principales:
 * - Gestión de pedidos desde el local
 * - Gestión de reservas desde el local
 * - Consulta de información del día
 * 
 * @author Dio Burger Team
 * @version 2.0.0
 */
@RestController
@RequestMapping("/api/local")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("isAuthenticated()")
public class LocalController extends BaseController {

    private final PedidoService pedidoService;
    private final ReservaService reservaService;
    private final PedidoRepository pedidoRepository;
    private final ReservaRepository reservaRepository;
    private final UsuarioRepository usuarioRepository;
    private final LocalRepository localRepository;
    private final ReportesService reportesService;
    private final MercadoPagoService mercadoPagoService;

    // ========== PEDIDOS ==========

    /**
     * Crea un nuevo pedido desde el panel web del local.
     * Similar al endpoint del bot, pero con validación de autenticación.
     * 
     * @param telefonoLocal Teléfono del local
     * @param pedidoDTO Datos del pedido
     * @return Pedido creado con total calculado
     */
    @PostMapping("/pedido")
    public ResponseEntity<Pedido> crearPedido(
            @RequestParam(required = false) String telefonoLocal,
            @Valid @RequestBody PedidoDTO pedidoDTO) {

        logOperacionInicio("Panel web crea pedido", telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);
        telefonoLocal = local.getTelefono(); // ADR-001: siempre el del tenant

        // Mercado Pago solo si el local lo tiene conectado y prendido (como el bot, ADR-021).
        boolean conMercadoPago = pedidoDTO.getMedioPago() != null
                && MedioPago.MERCADO_PAGO.name().equalsIgnoreCase(pedidoDTO.getMedioPago().trim());
        if (conMercadoPago && !mercadoPagoService.estaActivo(local)) {
            throw new IllegalArgumentException(
                    "Este local no tiene Mercado Pago conectado y activo: elegí otro medio de pago");
        }

        Pedido pedido = pedidoService.crearPedido(
                pedidoDTO, telefonoLocal, com.dioburger.model.enums.OrigenPedido.LOCAL);

        // Fuera de la transacción del alta (ya confirmada): el link se crea con el mismo
        // servicio que usa el bot. Si falla, el pedido queda igual y el panel ofrece reintentar.
        if (pedido.getMedioPago() == MedioPago.MERCADO_PAGO) {
            agregarLinkDePago(pedido);
        }

        logOperacionExito("Pedido creado desde panel web",
                String.format("ID: %d, Total: $%s", pedido.getId(), pedido.getTotal()));

        return ResponseEntity
                .status(HttpStatus.CREATED)
                .body(pedido);
    }

    /**
     * Genera (o devuelve, si ya existía) el link de Mercado Pago de un pedido del local con
     * {@code medioPago = MERCADO_PAGO}. Sirve para reintentar cuando el alta manual no pudo
     * crearlo. 200 {@code {linkPago}}; 422 {@code {message}} si no se pudo.
     */
    @PostMapping("/pedidos/{id}/link-pago")
    @PreAuthorize("hasAnyRole('ADMIN', 'MOSTRADOR', 'SUPERADMIN')")
    public ResponseEntity<Map<String, Object>> generarLinkDePago(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {

        obtenerLocal(telefonoLocal); // valida que el teléfono enviado sea el propio
        Pedido pedido = pedidoRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado"));
        verificarPertenencia(pedido.getLocal(), "Pedido " + id);

        MercadoPagoService.LinkDePago link = mercadoPagoService.crearLinkDePago(id);
        if (!link.ok()) {
            return ResponseEntity.status(HttpStatus.UNPROCESSABLE_ENTITY)
                    .body(Map.of("message", link.error()));
        }
        return ResponseEntity.ok(Map.of("linkPago", link.link()));
    }

    /** Nunca lanza: un fallo de Mercado Pago no puede perder un pedido ya cargado. */
    private void agregarLinkDePago(Pedido pedido) {
        try {
            MercadoPagoService.LinkDePago link = mercadoPagoService.crearLinkDePago(pedido.getId());
            if (link.ok()) {
                pedido.setLinkPago(link.link());
            } else {
                logAdvertencia("Link de Mercado Pago del pedido " + pedido.getId(), link.error());
            }
        } catch (Exception e) {
            logAdvertencia("Link de Mercado Pago del pedido " + pedido.getId(), e.getMessage());
        }
    }

    /**
     * Lista todos los pedidos del día actual.
     * 
     * @param telefonoLocal Teléfono del local
     * @return Lista de pedidos del día
     */
    @GetMapping("/pedidos")
    public ResponseEntity<List<Pedido>> listarPedidosDelDia(
            @RequestParam(required = false) String telefonoLocal) {
        
        log.info("🏪 Panel web lista pedidos del día - Local: {}", telefonoLocal);

        var local = obtenerLocal(telefonoLocal);

        LocalDateTime inicioDia = ZonaHoraria.hoy().atStartOfDay();
        LocalDateTime finDia = inicioDia.plusDays(1);

        List<Pedido> pedidosDelDia = pedidoRepository
                .findByLocalAndHoraPedidoBetween(local, inicioDia, finDia);

        log.info("✅ {} pedidos encontrados para hoy", pedidosDelDia.size());

        return ResponseEntity.ok(pedidosDelDia);
    }

    /**
     * Obtiene el detalle de un pedido específico.
     * 
     * @param id ID del pedido
     * @param telefonoLocal Teléfono del local (validación Multi-Tenancy)
     * @return Pedido con todos sus items
     */
    @GetMapping("/pedidos/{id}")
    public ResponseEntity<Pedido> obtenerPedido(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {
        
        log.info("🏪 Panel web obtiene pedido {} - Local: {}", id, telefonoLocal);

        obtenerLocal(telefonoLocal); // valida que el teléfono enviado sea el propio

        Pedido pedido = pedidoRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado"));
        verificarPertenencia(pedido.getLocal(), "Pedido " + id);

        return ResponseEntity.ok(pedido);
    }

    /**
     * Obtiene pedidos filtrados por rango de fechas.
     * 
     * @param telefonoLocal Teléfono del local
     * @param fechaInicio Fecha de inicio (formato: yyyy-MM-dd)
     * @param fechaFin Fecha de fin (formato: yyyy-MM-dd)
     * @return Lista de pedidos en el rango
     */
    @GetMapping("/pedidos/rango")
    public ResponseEntity<List<Pedido>> obtenerPedidosPorRango(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fechaInicio,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fechaFin) {
        
        log.info("🏪 Panel web consulta pedidos {} a {} - Local: {}", 
                fechaInicio, fechaFin, telefonoLocal);
        telefonoLocal = obtenerLocal(telefonoLocal).getTelefono(); // ADR-001: siempre el del tenant

        var local = obtenerLocal(telefonoLocal);

        LocalDateTime inicio = fechaInicio.atStartOfDay();
        LocalDateTime fin = fechaFin.atTime(23, 59, 59);

        List<Pedido> pedidos = pedidoRepository.findByLocalAndHoraPedidoBetween(
                local, inicio, fin);

        log.info("✅ {} pedidos encontrados en el rango", pedidos.size());

        return ResponseEntity.ok(pedidos);
    }

    // ========== RESERVAS ==========

    /**
     * Crea una nueva reserva desde el panel web del local.
     * 
     * @param telefonoLocal Teléfono del local
     * @param reservaDTO Datos de la reserva
     * @return Reserva creada con mesas asignadas
     */
    @PostMapping("/reserva")
    @RequiresFeature(Feature.SISTEMA_RESERVAS)
    public ResponseEntity<ReservaResponseDTO> crearReserva(
            @RequestParam(required = false) String telefonoLocal,
            @Valid @RequestBody ReservaDTO reservaDTO) {
        
        log.info("🏪 Panel web crea reserva - Local: {}, Personas: {}", 
                telefonoLocal, reservaDTO.getNumeroPersonas());

        telefonoLocal = obtenerLocal(telefonoLocal).getTelefono(); // ADR-001: siempre el del tenant

        ReservaResponseDTO response = reservaService.crearReserva(telefonoLocal, reservaDTO);

        log.info("✅ Reserva creada desde panel web - ID: {}, Mesas: {}", 
                response.getId(), response.getMesas().size());

        return ResponseEntity
                .status(HttpStatus.CREATED)
                .body(response);
    }

    /**
     * Lista las reservas de un día (por defecto hoy, en hora argentina), ordenadas por hora.
     *
     * @param telefonoLocal Teléfono del local
     * @param fecha Día a listar (yyyy-MM-dd, opcional)
     * @return Reservas del día con mesas y fin de franja
     */
    @GetMapping("/reservas")
    @RequiresFeature(Feature.SISTEMA_RESERVAS)
    public ResponseEntity<List<ReservaResponseDTO>> listarReservasDelDia(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fecha) {

        var local = obtenerLocal(telefonoLocal);
        LocalDate dia = fecha != null ? fecha : ZonaHoraria.hoy();

        List<ReservaResponseDTO> reservas = reservaService.listarReservas(local, dia, dia);
        log.info("✅ {} reservas para el {} - Local: {}", reservas.size(), dia, local.getId());

        return ResponseEntity.ok(reservas);
    }

    /**
     * Obtiene el detalle de una reserva específica.
     * 
     * @param id ID de la reserva
     * @param telefonoLocal Teléfono del local (validación Multi-Tenancy)
     * @return Reserva con mesas asignadas
     */
    @GetMapping("/reservas/{id}")
    @RequiresFeature(Feature.SISTEMA_RESERVAS)
    public ResponseEntity<ReservaResponseDTO> obtenerReserva(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {

        var local = obtenerLocal(telefonoLocal);
        buscarReservaDelLocal(id); // 404 si es de otro local
        ReservaResponseDTO dto = reservaService.obtenerReservaPorId(local.getTelefono(), id);

        return ResponseEntity.ok(dto);
    }

    /**
     * Registra el gasto final de una reserva y la finaliza.
     * Solo desde CONFIRMADA u OCUPADA (si no → 409); gasto negativo → 400.
     * 
     * @param id ID de la reserva
     * @param telefonoLocal Teléfono del local
     * @param gastoTotal Monto total gastado
     * @return Reserva actualizada con estado FINALIZADA
     */
    @PatchMapping("/reservas/{id}/gasto")
    @RequiresFeature(Feature.SISTEMA_RESERVAS)
    public ResponseEntity<ReservaResponseDTO> registrarGasto(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam BigDecimal gastoTotal) {
        
        log.info("🏪 Panel web registra gasto - Reserva: {}, Monto: ${}", id, gastoTotal);

        obtenerLocal(telefonoLocal);
        buscarReservaDelLocal(id); // antes de modificar: 404 si es de otro local
        ReservaResponseDTO reserva = reservaService.registrarGasto(id, gastoTotal);

        return ResponseEntity.ok(reserva);
    }

    /**
     * Cancela una reserva existente: sus mesas quedan libres para esa franja.
     * Solo desde CONFIRMADA u OCUPADA (si no → 409).
     * 
     * @param id ID de la reserva
     * @param telefonoLocal Teléfono del local
     * @return Reserva cancelada
     */
    @DeleteMapping("/reservas/{id}")
    @RequiresFeature(Feature.SISTEMA_RESERVAS)
    public ResponseEntity<ReservaResponseDTO> cancelarReserva(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {
        
        log.info("🏪 Panel web cancela reserva {} - Local: {}", id, telefonoLocal);

        obtenerLocal(telefonoLocal);
        buscarReservaDelLocal(id); // antes de modificar: 404 si es de otro local
        ReservaResponseDTO reserva = reservaService.cancelarReserva(id);

        return ResponseEntity.ok(reserva);
    }

    /**
     * Obtiene reservas filtradas por rango de fechas (ambas inclusive).
     * 
     * @param telefonoLocal Teléfono del local
     * @param fechaInicio Fecha de inicio (formato: yyyy-MM-dd)
     * @param fechaFin Fecha de fin (formato: yyyy-MM-dd)
     * @return Lista de reservas en el rango
     */
    @GetMapping("/reservas/rango")
    @RequiresFeature(Feature.SISTEMA_RESERVAS)
    public ResponseEntity<List<ReservaResponseDTO>> obtenerReservasPorRango(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fechaInicio,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fechaFin) {

        if (fechaFin.isBefore(fechaInicio)) {
            throw new IllegalArgumentException("fechaFin no puede ser anterior a fechaInicio");
        }
        var local = obtenerLocal(telefonoLocal);

        return ResponseEntity.ok(reservaService.listarReservas(local, fechaInicio, fechaFin));
    }

    // ========== ESTADÍSTICAS ==========

    /**
     * Obtiene un resumen estadístico del día actual (dashboard básico, todos los planes).
     *
     * <p>"Hoy" es el día de Argentina ({@link ZonaHoraria#hoy()}). {@code totalPedidos} cuenta
     * todos los pedidos del día, en cualquier estado. {@code ingresosPedidos} solo suma los que
     * generan ingreso — CONFIRMADO, EN_PREPARACION, LISTO, EN_CAMINO y ENTREGADO; no cuentan
     * PENDIENTE ni CANCELADO — con la misma regla que los reportes
     * ({@link ReportesService#ESTADOS_CON_INGRESO}), así que para el mismo día coincide con
     * {@code totalVentas} de {@code /api/reportes}. Este endpoint no exige REPORTES_AVANZADOS.</p>
     *
     * @param telefonoLocal Teléfono del local
     * @return Objeto con estadísticas del día
     */
    @GetMapping("/estadisticas/dia")
    public ResponseEntity<EstadisticasDelDia> obtenerEstadisticasDelDia(
            @RequestParam(required = false) String telefonoLocal) {

        log.info("🏪 Panel web consulta estadísticas del día - Local: {}", telefonoLocal);

        var local = obtenerLocal(telefonoLocal);

        LocalDate hoy = ZonaHoraria.hoy();
        LocalDateTime inicioDia = hoy.atStartOfDay();
        LocalDateTime finDia = inicioDia.plusDays(1);

        // Pedidos del día (misma consulta que usan los reportes)
        List<Pedido> pedidosDelDia = reportesService.pedidosDelPeriodo(local, hoy, hoy);

        // Reservas del día
        List<Reserva> reservasDelDia = reservaRepository.findDelLocalEntre(local, inicioDia, finDia);

        // Ingresos: fuente única compartida con ReportesService
        BigDecimal ingresosPedidos = ReportesService.sumarIngresos(pedidosDelDia);

        BigDecimal ingresosReservas = reservasDelDia.stream()
                .map(Reserva::getGastoTotal)
                .filter(gasto -> gasto != null)
                .reduce(BigDecimal.ZERO, BigDecimal::add);

        BigDecimal ingresosTotal = ingresosPedidos.add(ingresosReservas);

        EstadisticasDelDia estadisticas = new EstadisticasDelDia(
                pedidosDelDia.size(),
                reservasDelDia.size(),
                ingresosPedidos,
                ingresosReservas,
                ingresosTotal
        );

        log.info("✅ Estadísticas generadas - Pedidos: {}, Reservas: {}, Total: ${}", 
                estadisticas.totalPedidos, 
                estadisticas.totalReservas, 
                estadisticas.ingresosTotal);

        return ResponseEntity.ok(estadisticas);
    }

    // ========== MI LOCAL ==========

    /**
     * Devuelve la información del local del usuario autenticado.
     *
     * <p>Pensado para los paneles de ADMIN y COCINA, que necesitan conocer
     * su propio local, el plan vigente y las funcionalidades habilitadas
     * sin acceder al listado global de locales (exclusivo de SUPERADMIN).</p>
     *
     * @param authentication contexto de seguridad con el usuario autenticado
     * @return datos del local, plan y features habilitadas
     */
    @GetMapping("/mi-local")
    public ResponseEntity<MiLocalDTO> obtenerMiLocal(Authentication authentication) {

        String username = authentication.getName();
        log.info("🏪 {} consulta los datos de su local", username);

        Usuario usuario = usuarioRepository.findByUsername(username)
                .orElseThrow(() -> new NotFoundException("Usuario no encontrado: " + username));

        Local local = usuario.getLocal();
        if (local == null) {
            throw new NotFoundException("El usuario no está asociado a ningún local");
        }

        PlanSuscripcion plan = local.getPlanSuscripcion() != null
                ? local.getPlanSuscripcion()
                : PlanSuscripcion.BASICO;
        boolean planActivo = Boolean.TRUE.equals(local.getPlanActivo());

        // Si el plan está inactivo no se habilita ninguna feature (igual criterio que el frontend).
        List<String> features = planActivo
                ? PlanFeatureMatrix.getFeaturesForPlan(plan).stream()
                        .map(Feature::name)
                        .sorted(Comparator.naturalOrder())
                        .toList()
                : List.of();

        ConfiguracionLocal config = local.getConfiguracion();

        MiLocalDTO dto = MiLocalDTO.builder()
                .localId(local.getId())
                .nombre(local.getNombre())
                .direccion(local.getDireccion())
                .telefono(local.getTelefono())
                .planSuscripcion(plan)
                .planNombre(plan.getNombre())
                .planActivo(planActivo)
                .fechaFinPlan(local.getFechaFinPlan())
                .features(features)
                .horaApertura(config != null ? config.getHoraApertura() : null)
                .horaCierre(config != null ? config.getHoraCierre() : null)
                .permiteTakeAway(config != null ? config.getPermiteTakeAway() : null)
                .permiteDelivery(config != null ? config.getPermiteDelivery() : null)
                .permiteReservas(config != null ? config.getPermiteReservas() : null)
                .impresionActiva(config != null ? config.getImpresionActiva() : null)
                .whatsappConfigurado(config != null
                        && config.getWaPhoneId() != null && !config.getWaPhoneId().isBlank()
                        && config.getWaAccessToken() != null && !config.getWaAccessToken().isBlank())
                .build();

        log.info("✅ Local '{}' (plan {}, activo={}) con {} features",
                local.getNombre(), plan, planActivo, features.size());

        return ResponseEntity.ok(dto);
    }

    // ========== CONFIGURACIÓN DEL LOCAL ==========

    /**
     * Devuelve la configuración operativa del local del usuario autenticado.
     * Los tokens de Meta no se exponen: en su lugar viajan los flags {@code *Configurado}.
     *
     * @param authentication contexto de seguridad
     * @return configuración del local
     */
    @GetMapping("/mi-local/configuracion")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPERADMIN')")
    public ResponseEntity<ConfiguracionLocalDTO> obtenerMiConfiguracion(Authentication authentication) {
        ConfiguracionLocal config = configuracionDelUsuario(authentication.getName());
        return ResponseEntity.ok(aDTO(config));
    }

    /**
     * Actualiza (parcialmente) la configuración del local del usuario autenticado.
     * Un campo {@code null} se deja como está. Un token de Meta vacío o nulo no se toca;
     * solo se reemplaza si llega un valor no vacío.
     *
     * @param authentication contexto de seguridad
     * @param dto            campos a actualizar
     * @return configuración ya actualizada
     */
    @PutMapping("/mi-local/configuracion")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPERADMIN')")
    public ResponseEntity<ConfiguracionLocalDTO> actualizarMiConfiguracion(
            Authentication authentication,
            @Valid @RequestBody ConfiguracionLocalDTO dto) {

        String username = authentication.getName();
        Usuario usuario = usuarioRepository.findByUsername(username)
                .orElseThrow(() -> new NotFoundException("Usuario no encontrado"));
        Local local = usuario.getLocal();
        if (local == null || local.getConfiguracion() == null) {
            throw new NotFoundException("El local no tiene configuración");
        }

        aplicar(local.getConfiguracion(), dto);
        localRepository.save(local); // cascade ALL -> persiste la configuración

        log.info("⚙️ {} actualizó la configuración de '{}'", username, local.getNombre());

        return ResponseEntity.ok(aDTO(local.getConfiguracion()));
    }

    private ConfiguracionLocal configuracionDelUsuario(String username) {
        Usuario usuario = usuarioRepository.findByUsername(username)
                .orElseThrow(() -> new NotFoundException("Usuario no encontrado"));
        Local local = usuario.getLocal();
        if (local == null || local.getConfiguracion() == null) {
            throw new NotFoundException("El local no tiene configuración");
        }
        return local.getConfiguracion();
    }

    private static boolean tiene(String s) {
        return s != null && !s.isBlank();
    }

    private static ConfiguracionLocalDTO aDTO(ConfiguracionLocal c) {
        return ConfiguracionLocalDTO.builder()
                .horaApertura(c.getHoraApertura())
                .horaCierre(c.getHoraCierre())
                .intervaloMinutosPedidos(c.getIntervaloMinutosPedidos())
                .maxPedidosPorIntervalo(c.getMaxPedidosPorIntervalo())
                .horaAperturaReservas(c.getHoraAperturaReservas())
                .horaCierreReservas(c.getHoraCierreReservas())
                .intervaloMinutosReservas(c.getIntervaloMinutosReservas())
                .maxReservasPorIntervalo(c.getMaxReservasPorIntervalo())
                .minutosAnticipacionCancelacion(c.getMinutosAnticipacionCancelacion())
                .duracionReservaMinutos(c.getDuracionReservaMinutos())
                .resumenDiarioActivo(c.getResumenDiarioActivo())
                .resumenSemanalActivo(c.getResumenSemanalActivo())
                .permiteDelivery(c.getPermiteDelivery())
                .permiteTakeAway(c.getPermiteTakeAway())
                .permiteReservas(c.getPermiteReservas())
                .impresionActiva(c.getImpresionActiva())
                .botActivo(c.getBotActivo())
                .urlWebhookImpresora(c.getUrlWebhookImpresora())
                .urlWebhookNotificaciones(c.getUrlWebhookNotificaciones())
                .urlWebhookAsignacionDelivery(c.getUrlWebhookAsignacionDelivery())
                .waPhoneId(c.getWaPhoneId())
                .fbPageId(c.getFbPageId())
                .igAccountId(c.getIgAccountId())
                .instagramDmActivo(c.getInstagramDmActivo())
                .messengerActivo(c.getMessengerActivo())
                // tokens: nunca se devuelven, solo el flag
                .waConfigurado(tiene(c.getWaAccessToken()))
                .igConfigurado(tiene(c.getIgToken()))
                .fbConfigurado(tiene(c.getFbPageAccessToken()))
                .build();
    }

    private static void aplicar(ConfiguracionLocal c, ConfiguracionLocalDTO d) {
        if (d.getHoraApertura() != null) c.setHoraApertura(d.getHoraApertura());
        if (d.getHoraCierre() != null) c.setHoraCierre(d.getHoraCierre());
        if (d.getIntervaloMinutosPedidos() != null) c.setIntervaloMinutosPedidos(d.getIntervaloMinutosPedidos());
        if (d.getMaxPedidosPorIntervalo() != null) c.setMaxPedidosPorIntervalo(d.getMaxPedidosPorIntervalo());
        if (d.getHoraAperturaReservas() != null) c.setHoraAperturaReservas(d.getHoraAperturaReservas());
        if (d.getHoraCierreReservas() != null) c.setHoraCierreReservas(d.getHoraCierreReservas());
        if (d.getIntervaloMinutosReservas() != null) c.setIntervaloMinutosReservas(d.getIntervaloMinutosReservas());
        if (d.getMaxReservasPorIntervalo() != null) c.setMaxReservasPorIntervalo(d.getMaxReservasPorIntervalo());
        if (d.getMinutosAnticipacionCancelacion() != null) c.setMinutosAnticipacionCancelacion(d.getMinutosAnticipacionCancelacion());
        if (d.getDuracionReservaMinutos() != null) c.setDuracionReservaMinutos(d.getDuracionReservaMinutos());
        if (d.getResumenDiarioActivo() != null) c.setResumenDiarioActivo(d.getResumenDiarioActivo());
        if (d.getResumenSemanalActivo() != null) c.setResumenSemanalActivo(d.getResumenSemanalActivo());
        if (d.getPermiteDelivery() != null) c.setPermiteDelivery(d.getPermiteDelivery());
        if (d.getPermiteTakeAway() != null) c.setPermiteTakeAway(d.getPermiteTakeAway());
        if (d.getPermiteReservas() != null) c.setPermiteReservas(d.getPermiteReservas());
        if (d.getImpresionActiva() != null) c.setImpresionActiva(d.getImpresionActiva());
        if (d.getBotActivo() != null) c.setBotActivo(d.getBotActivo());
        if (d.getUrlWebhookImpresora() != null) c.setUrlWebhookImpresora(emptyToNull(d.getUrlWebhookImpresora()));
        if (d.getUrlWebhookNotificaciones() != null) c.setUrlWebhookNotificaciones(emptyToNull(d.getUrlWebhookNotificaciones()));
        if (d.getUrlWebhookAsignacionDelivery() != null) c.setUrlWebhookAsignacionDelivery(emptyToNull(d.getUrlWebhookAsignacionDelivery()));
        if (d.getWaPhoneId() != null) c.setWaPhoneId(emptyToNull(d.getWaPhoneId()));
        if (d.getFbPageId() != null) c.setFbPageId(emptyToNull(d.getFbPageId()));
        if (d.getIgAccountId() != null) c.setIgAccountId(emptyToNull(d.getIgAccountId()));
        if (d.getInstagramDmActivo() != null) c.setInstagramDmActivo(d.getInstagramDmActivo());
        if (d.getMessengerActivo() != null) c.setMessengerActivo(d.getMessengerActivo());
        // Secretos: solo se reemplazan si llega un valor no vacío.
        if (tiene(d.getWaAccessToken())) c.setWaAccessToken(d.getWaAccessToken().trim());
        if (tiene(d.getIgToken())) c.setIgToken(d.getIgToken().trim());
        if (tiene(d.getFbPageAccessToken())) c.setFbPageAccessToken(d.getFbPageAccessToken().trim());
    }

    private static String emptyToNull(String s) {
        return (s == null || s.isBlank()) ? null : s.trim();
    }

    /**
     * Record para encapsular estadísticas del día.
     */
    public record EstadisticasDelDia(
            int totalPedidos,
            int totalReservas,
            BigDecimal ingresosPedidos,
            BigDecimal ingresosReservas,
            BigDecimal ingresosTotal
    ) {}

    /** Busca una reserva por id verificando que sea del local del usuario (si no → 404). */
    private Reserva buscarReservaDelLocal(Long id) {
        Reserva reserva = reservaRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Reserva no encontrada"));
        verificarPertenencia(reserva.getLocal(), "Reserva " + id); // local propio de la reserva (V15)
        return reserva;
    }
}
