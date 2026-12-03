package com.dioburger.service;

import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.channels.ChannelName;
import com.dioburger.estados.EstadosLocalService;
import com.dioburger.estados.PedidoEstadoCambiadoEvent;
import com.dioburger.exception.EstadoPedidoInvalidoException;
import com.dioburger.exception.HorarioNoDisponibleException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.exception.StockInsuficienteException;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.PedidoItemDTO;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.*;
import com.dioburger.repository.*;
import com.dioburger.service.PedidoStateMachine.Actor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

/**
 * Servicio para gestionar el ciclo completo de pedidos.
 * Implementa la lógica de negocio para crear, validar y procesar pedidos.
 *
 * <p>Todo cambio de estado pasa por acá y se valida con {@link PedidoStateMachine}
 * (ver docs/DECISIONS.md, ADR-007).
 *
 * @author Dio Burger Team
 * @version 1.1
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class PedidoService {

    private final PedidoRepository pedidoRepository;
    private final ClienteRepository clienteRepository;
    private final ProductoRepository productoRepository;
    private final ExtraRepository extraRepository;
    private final StockService stockService;
    private final WebSocketService webSocketService;
    private final PrinterService printerService;
    private final WebhookDeliveryService webhookDeliveryService;
    private final LocalService localService;
    private final PedidoStateMachine stateMachine;
    private final PromocionService promocionService;
    private final PersonalizacionBotService personalizacionBotService;
    /** Pasos salteados del local (estados editables v1, ADR-017). */
    private final EstadosLocalService estadosLocalService;
    /** Publica el cambio de estado: el aviso al cliente sale después del commit (ADR-017). */
    private final ApplicationEventPublisher eventos;

    private static final DateTimeFormatter TIME_FORMATTER = DateTimeFormatter.ofPattern("HH:mm");

    /**
     * Crea un nuevo pedido de forma transaccional e idempotente.
     * Proceso:
     * 1. Verificar idempotencia (requestId)
     * 2. Validar local y cliente
     * 3. Validar horario disponible
     * 4. Validar stock de ingredientes y extras
     * 5. Crear pedido (total = productos + extras) y descontar stock
     * 6. Emitir a cocina (WebSocket)
     * 7. Enviar a impresora (Webhook)
     *
     * @param dto Datos del pedido
     * @param telefonoLocal Teléfono del local (Multi-Tenant)
     * @return Pedido creado
     * @throws NotFoundException si el local no existe
     * @throws HorarioNoDisponibleException si el horario no está disponible
     * @throws StockInsuficienteException si no hay stock suficiente
     */
    @Transactional
    public Pedido crearPedido(PedidoDTO dto, String telefonoLocal) {
        return crearPedido(dto, telefonoLocal, OrigenPedido.BOT);
    }

    /**
     * Crea un pedido indicando su origen (BOT o LOCAL/panel).
     *
     * @param dto           Datos del pedido
     * @param telefonoLocal Teléfono del local (Multi-Tenant)
     * @param origen        Origen del pedido
     * @return Pedido creado
     */
    @Transactional
    public Pedido crearPedido(PedidoDTO dto, String telefonoLocal, OrigenPedido origen) {
        return crearPedido(dto, telefonoLocal, origen, null);
    }

    /**
     * Crea un pedido guardando el canal por el que pidió el cliente (ADR-017): el bot pasa el
     * canal de la conversación para que los avisos de estado salgan por ahí. {@code null} =
     * panel o mostrador.
     */
    @Transactional
    public Pedido crearPedido(PedidoDTO dto, String telefonoLocal, OrigenPedido origen, ChannelName canal) {
        return crearPedido(dto, telefonoLocal, origen, canal, null);
    }

    /**
     * Crea un pedido atado a una mesa del salón (una comanda, ADR-019). Con {@code mesa} la
     * modalidad tiene que ser SALON, y SALON solo se acepta con mesa: así ni el bot ni el alta
     * manual del panel pueden crear un pedido de salón suelto. Una comanda no tiene hora
     * programada ni cupo por franja; stock, promos y extras son los de cualquier pedido.
     * {@code mesa == null} = pedido común.
     */
    @Transactional
    public Pedido crearPedido(PedidoDTO dto, String telefonoLocal, OrigenPedido origen, ChannelName canal, Mesa mesa) {
        boolean esSalon = dto.getModalidad() != null && Modalidad.SALON.name().equalsIgnoreCase(dto.getModalidad().trim());
        if (esSalon != (mesa != null)) {
            throw new IllegalArgumentException(esSalon
                    ? "Los pedidos de salón se cargan desde una mesa"
                    : "Un pedido cargado desde una mesa tiene que ser de modalidad SALON");
        }

        log.info("Creando pedido con requestId: {} para local: {} (origen: {})",
                dto.getRequestId(), telefonoLocal, origen);

        // 1. Verificar idempotencia
        Pedido pedidoExistente = pedidoRepository.findByRequestId(dto.getRequestId())
                .orElse(null);

        if (pedidoExistente != null) {
            log.info("⚠️ Pedido con requestId {} ya existe (idempotencia). Devolviendo pedido existente",
                    dto.getRequestId());
            return pedidoExistente;
        }

        // 2. Buscar local
        Local local = localService.buscarPorTelefono(telefonoLocal);

        // 3. Validar modalidad permitida
        validarModalidad(dto.getModalidad(), local.getConfiguracion());

        // 4. Obtener o crear cliente (único por local + teléfono, ADR-015)
        Cliente cliente = obtenerOCrearCliente(dto.getCliente(), local);

        // 5. Hora programada: si el cliente lo pidió "para las 21:30" (solo hoy, ADR-017)
        LocalDateTime horaProgramada = null;
        // Las comandas del salón salen ya: sin hora programada ni cupo por franja (ADR-019).
        if (mesa == null && dto.getHoraPedido() != null && !dto.getHoraPedido().isBlank()) {
            horaProgramada = validarHorario(dto.getHoraPedido(), local);
        }

        // 6. Crear items del pedido (con extras) y calcular total
        List<PedidoItem> items = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;

        for (var itemDTO : dto.getItems()) {
            Producto producto = buscarProductoDelLocal(itemDTO.getProductoId(), local);

            // Verificar disponibilidad (con receta: stock; simple: su interruptor, ADR-015)
            if (!stockService.verificarDisponibilidad(producto)) {
                throw new StockInsuficienteException(
                        "El producto " + producto.getNombre() + " no tiene stock suficiente");
            }

            PedidoItem item = construirItem(itemDTO, producto, local);
            items.add(item);
            total = total.add(item.calcularSubtotal());
        }

        // 6b. Envío: los DELIVERY suman el costo de envío del local (ADR-015)
        Modalidad modalidad = Modalidad.valueOf(dto.getModalidad().toUpperCase());
        BigDecimal costoEnvio = calcularCostoEnvio(modalidad, local);
        total = total.add(costoEnvio);

        // 7. Crear el pedido
        Pedido pedido = Pedido.builder()
                .local(local)
                .cliente(cliente)
                .modalidad(modalidad)
                .estado(EstadoPedido.PENDIENTE)
                .medioPago(MedioPago.valueOf(dto.getMedioPago().toUpperCase()))
                .estadoPago(EstadoPago.PENDIENTE)
                .origenPedido(origen)
                .canal(canal != null && canal.esConversacional() ? canal : null)
                .costoEnvio(costoEnvio)
                .total(total)
                .direccionEnvio(dto.getDireccionEnvio())
                .horaPedido(LocalDateTime.now())
                .horaProgramada(horaProgramada)
                .requestId(dto.getRequestId())
                .mesa(mesa)
                .build();

        // Asociar items al pedido
        for (PedidoItem item : items) {
            item.setPedido(pedido);
        }
        pedido.setItems(items);

        // 8. Guardar en base de datos
        Pedido pedidoGuardado = pedidoRepository.save(pedido);

        log.info("✅ Pedido {} creado exitosamente. Total: ${}",
                pedidoGuardado.getId(), pedidoGuardado.getTotal());

        // 9. Descontar stock de ingredientes
        try {
            stockService.descontarStock(items);
            log.info("✅ Stock descontado para pedido {}", pedidoGuardado.getId());
        } catch (Exception e) {
            log.error("❌ Error al descontar stock para pedido {}: {}",
                    pedidoGuardado.getId(), e.getMessage());
            throw e; // Rollback de la transacción
        }

        // 10. Actualizar disponibilidad de productos
        stockService.actualizarDisponibilidadProductos(local);

        // 11. Emitir a cocina vía WebSocket (no bloquea)
        try {
            webSocketService.emitirPedido(pedidoGuardado);
        } catch (Exception e) {
            log.error("❌ Error al emitir pedido vía WebSocket: {}", e.getMessage(), e);
            // No hacer rollback, el pedido está guardado
        }

        // 12. Enviar a impresora vía webhook (asíncrono)
        try {
            printerService.enviarTicket(pedidoGuardado);
        } catch (Exception e) {
            log.error("❌ Error al enviar ticket a impresora: {}", e.getMessage(), e);
            // No hacer rollback, el pedido está guardado
        }

        // 13. Si es DELIVERY, solicitar asignación de repartidor a n8n
        if (pedidoGuardado.getModalidad() == Modalidad.DELIVERY) {
            try {
                webhookDeliveryService.solicitarAsignacionRepartidor(pedidoGuardado);
                log.info("🚚 Solicitud de repartidor enviada para pedido DELIVERY {}",
                        pedidoGuardado.getId());
            } catch (Exception e) {
                log.error("❌ Error al solicitar repartidor: {}", e.getMessage(), e);
                // No hacer rollback, el repartidor se puede asignar manualmente
            }
        }

        return pedidoGuardado;
    }

    // ==================== Cambio de estado (máquina de estados) ====================

    /**
     * Cambia el estado de un pedido validando la transición contra {@link PedidoStateMachine}.
     * Es el único camino para mover un pedido desde el panel (cocina, mostrador, admin).
     *
     * <ul>
     *   <li>Si el nuevo estado es CANCELADO, restaura el stock de los items (salvo que el
     *       pedido estuviera LISTO: ADMIN/SUPERADMIN pueden cancelarlo pero el stock no vuelve).</li>
     *   <li>Respeta los pasos que el local saltea (ADR-017): el flujo efectivo sale de
     *       {@link PedidoStateMachine#transiciones(Set)}.</li>
     *   <li>Después del commit se le avisa al cliente por su canal si el aviso de la fase está
     *       prendido ({@code AvisoEstadoListener}); un aviso fallido no deshace el cambio.</li>
     * </ul>
     *
     * <p>La pertenencia del pedido al local del usuario la verifica el controller
     * (TenantGuard) antes de llamar.
     *
     * @param pedidoId    pedido a mover
     * @param nuevoEstado estado destino
     * @param actor       quién ejecuta el cambio (según su rol)
     * @return pedido actualizado
     * @throws NotFoundException si el pedido no existe (404)
     * @throws EstadoPedidoInvalidoException si la transición no existe (409)
     * @throws com.dioburger.exception.TransicionNoPermitidaException si el rol no puede hacerla (403)
     */
    @Transactional
    public Pedido cambiarEstado(Long pedidoId, EstadoPedido nuevoEstado, Actor actor) {
        Pedido pedido = pedidoRepository.findById(pedidoId)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado con ID: " + pedidoId));

        EstadoPedido estadoAnterior = pedido.getEstado();
        Set<EstadoPedido> salteados = estadosLocalService != null
                ? estadosLocalService.fasesSalteadas(pedido.getLocal()) : Set.of();
        stateMachine.validar(pedido, nuevoEstado, actor, salteados != null ? salteados : Set.of());

        // Cancelar devuelve el stock, salvo desde LISTO: la comida ya se hizo (ADR-015).
        if (nuevoEstado == EstadoPedido.CANCELADO && PedidoStateMachine.cancelarRestauraStock(estadoAnterior)) {
            restaurarStockDelPedido(pedido);
        }
        pedido.setEstado(nuevoEstado);
        Pedido actualizado = pedidoRepository.save(pedido);
        if (nuevoEstado == EstadoPedido.CANCELADO) {
            liberarMesaSiQuedoSinComandas(actualizado);
        }

        log.info("✅ Pedido {} actualizado por {}: {} → {}", pedidoId, actor, estadoAnterior, nuevoEstado);

        notificarCambioDeEstado(actualizado, estadoAnterior);
        return actualizado;
    }

    /**
     * Da por entregada una comanda del salón (ADR-019). Lo usa el salón en dos momentos: cuando
     * el mozo lleva la comanda a la mesa y cuando se cobra la cuenta.
     *
     * <p>No pasa por {@link PedidoStateMachine} a propósito: cerrar la cuenta termina la comanda
     * esté donde esté (PENDIENTE, EN_PREPARACION o LISTO) y la tabla de transiciones no tiene
     * ese salto ni al mozo como actor; quién puede hacerlo y desde qué estado lo valida
     * {@code SalonService}. Los efectos de un ENTREGADO normal sí se disparan (WebSocket a los
     * tableros y {@link PedidoEstadoCambiadoEvent}); al cliente no se le avisa nada porque una
     * comanda no tiene canal de conversación.
     *
     * @return {@code true} si cambió de estado; {@code false} si ya estaba ENTREGADO
     */
    @Transactional
    public boolean entregarComandaDeSalon(Pedido pedido) {
        if (pedido.getMesa() == null || pedido.getModalidad() != Modalidad.SALON) {
            throw new IllegalArgumentException("El pedido " + pedido.getId() + " no es una comanda de salón");
        }
        EstadoPedido estadoAnterior = pedido.getEstado();
        if (estadoAnterior == EstadoPedido.CANCELADO) {
            throw new EstadoPedidoInvalidoException("La comanda " + pedido.getId() + " está cancelada");
        }
        if (estadoAnterior == EstadoPedido.ENTREGADO) {
            return false;
        }
        pedido.setEstado(EstadoPedido.ENTREGADO);
        Pedido actualizado = pedidoRepository.save(pedido);
        log.info("✅ Comanda {} de la mesa {} entregada: {} → ENTREGADO",
                actualizado.getId(), actualizado.getMesa().getNumero(), estadoAnterior);
        notificarCambioDeEstado(actualizado, estadoAnterior);
        return true;
    }

    /**
     * Anula una comanda del salón que la cocina todavía no empezó (ADR-023). Es la misma
     * cancelación que {@link #cambiarEstado} (devuelve el stock, libera la mesa si era su última
     * comanda, avisa a los tableros y publica {@link PedidoEstadoCambiadoEvent}), pero sin
     * {@link PedidoStateMachine}: el mozo no figura en la tabla de transiciones y solo puede
     * anular mientras la comanda está PENDIENTE. Qué mesa y qué comanda lo valida
     * {@code SalonService}.
     *
     * @throws EstadoPedidoInvalidoException la cocina ya la empezó o ya está cerrada (409)
     */
    @Transactional
    public void cancelarComandaDeSalon(Pedido pedido) {
        if (pedido.getMesa() == null || pedido.getModalidad() != Modalidad.SALON) {
            throw new IllegalArgumentException("El pedido " + pedido.getId() + " no es una comanda de salón");
        }
        EstadoPedido estadoAnterior = pedido.getEstado();
        if (estadoAnterior != EstadoPedido.PENDIENTE && estadoAnterior != EstadoPedido.CONFIRMADO) {
            throw new EstadoPedidoInvalidoException("La comanda " + pedido.getId()
                    + " ya no se puede anular: la cocina ya la empezó");
        }
        restaurarStockDelPedido(pedido);
        pedido.setEstado(EstadoPedido.CANCELADO);
        Pedido actualizado = pedidoRepository.save(pedido);
        liberarMesaSiQuedoSinComandas(actualizado);
        log.info("❌ Comanda {} de la mesa {} anulada desde el salón", actualizado.getId(),
                actualizado.getMesa().getNumero());
        notificarCambioDeEstado(actualizado, estadoAnterior);
    }

    /**
     * Avisos posteriores a un cambio de estado. Nunca hacen fallar la operación. El aviso al
     * cliente reemplaza al webhook viejo a n8n (ADR-017): sale por el canal del pedido, después
     * del commit y en segundo plano.
     */
    private void notificarCambioDeEstado(Pedido pedido, EstadoPedido estadoAnterior) {
        try {
            if (pedido.getEstado() == EstadoPedido.CANCELADO) {
                webSocketService.notificarPedidoCancelado(pedido);
            } else {
                webSocketService.emitirActualizacionPedido(pedido);
            }
        } catch (Exception e) {
            log.warn("⚠️ Error al emitir actualización WebSocket: {}", e.getMessage());
        }

        // Comanda del salón: la pantalla del mozo se refresca (por ejemplo, ve que está lista).
        avisarAlSalon(pedido);

        try {
            if (eventos != null) {
                eventos.publishEvent(new PedidoEstadoCambiadoEvent(pedido.getId(), estadoAnterior, pedido.getEstado()));
            }
        } catch (Exception e) {
            log.warn("⚠️ Error al programar el aviso al cliente del pedido {}: {}", pedido.getId(), e.getMessage());
        }
    }

    /**
     * Si se canceló la última comanda abierta de una mesa, la mesa vuelve a estar LIBRE
     * (ADR-019). Sin esto quedaría ocupada sin nada para cobrar: cobrar exige al menos una
     * comanda abierta.
     */
    private void liberarMesaSiQuedoSinComandas(Pedido pedido) {
        Mesa mesa = pedido.getMesa();
        if (mesa == null || pedido.getCuentaCerradaEn() != null || !mesa.estaAbierta()) {
            return;
        }
        if (pedidoRepository.findComandasAbiertas(mesa).isEmpty()) {
            mesa.liberar();
            log.info("🍽️ Mesa {} liberada: se canceló su última comanda", mesa.getNumero());
        }
    }

    /** Si el pedido es una comanda de salón, avisa a la pantalla del salón que la mesa cambió. */
    private void avisarAlSalon(Pedido pedido) {
        try {
            if (pedido.getMesa() != null) {
                webSocketService.notificarSalon(pedido.getLocal().getTelefono(), pedido.getMesa().getId());
            }
        } catch (Exception e) {
            log.warn("⚠️ Error al avisar al salón el cambio del pedido {}: {}", pedido.getId(), e.getMessage());
        }
    }

    /** Devuelve al inventario los ingredientes de todos los items del pedido. */
    private void restaurarStockDelPedido(Pedido pedido) {
        log.info("♻️ Restaurando stock de todos los items del pedido {}", pedido.getId());
        for (PedidoItem item : pedido.getItems()) {
            stockService.restaurarStock(item.getProducto(), item.getCantidad());
        }
    }

    // ==================== Validaciones ====================

    /**
     * Valida que la modalidad solicitada esté permitida por el local.
     *
     * @param modalidad Modalidad solicitada
     * @param config Configuración del local
     * @throws IllegalArgumentException si la modalidad no está permitida
     */
    private void validarModalidad(String modalidad, ConfiguracionLocal config) {
        if (modalidad.equalsIgnoreCase("DELIVERY") && !config.getPermiteDelivery()) {
            throw new IllegalArgumentException(
                    "El local no acepta pedidos con modalidad DELIVERY");
        }

        if (modalidad.equalsIgnoreCase("RETIRAR") && !config.getPermiteTakeAway()) {
            throw new IllegalArgumentException(
                    "El local no acepta pedidos con modalidad RETIRAR");
        }
    }

    /**
     * Valida la hora pedida y la devuelve como fecha y hora programada.
     * Reglas en {@link HorarioPedidos}: horario de atención (también si cierra después de
     * medianoche, H4) y solo la jornada de hoy (H3, ADR-017). Después verifica el cupo de la franja.
     *
     * @param horaPedido Hora solicitada ("HH:mm", o con fecha)
     * @param local Local donde se hace el pedido
     * @return la fecha y hora programada
     * @throws HorarioNoDisponibleException (400) si está fuera de horario, no es de hoy o la franja está llena
     * @throws IllegalArgumentException (400) si el formato no es válido
     */
    private LocalDateTime validarHorario(String horaPedido, Local local) {
        ConfiguracionLocal config = local.getConfiguracion();

        LocalDateTime programada = HorarioPedidos.resolverHoraProgramada(horaPedido,
                config.getHoraApertura(), config.getHoraCierre(), ZonaHoraria.ahora());
        String hora = programada.format(TIME_FORMATTER);

        // Verificar cuántos pedidos hay en ese slot
        LocalDateTime inicioSlot = programada;
        LocalDateTime finSlot = inicioSlot.plusMinutes(config.getIntervaloMinutosPedidos());

        Long pedidosEnSlot = pedidoRepository.countPedidosEnIntervalo(
                local, inicioSlot, finSlot);

        if (pedidosEnSlot >= config.getMaxPedidosPorIntervalo()) {
            throw new HorarioNoDisponibleException(
                    String.format("El horario %s ya está completo (%d/%d pedidos)",
                            hora, pedidosEnSlot, config.getMaxPedidosPorIntervalo()));
        }
        return programada;
    }

    /**
     * Busca un producto y verifica que sea del local del pedido.
     *
     * @throws NotFoundException si no existe
     * @throws IllegalArgumentException si es de otro local (400)
     */
    private Producto buscarProductoDelLocal(Long productoId, Local local) {
        Producto producto = productoRepository.findById(productoId)
                .orElseThrow(() -> new NotFoundException(
                        "Producto no encontrado con ID: " + productoId));

        if (producto.getLocal() == null || !producto.getLocal().getId().equals(local.getId())) {
            throw new IllegalArgumentException(
                    "El producto " + producto.getNombre() + " no pertenece al local");
        }
        return producto;
    }

    /**
     * Arma un item con sus extras. Cada extra tiene que existir, ser del mismo local, estar
     * activo y estar asociado al producto (tabla producto_extras). Su precio se cobra por
     * unidad: subtotal = (precio producto + extras) × cantidad.
     *
     * @throws NotFoundException si un extra no existe
     * @throws IllegalArgumentException si un extra es de otro local, está inactivo, no aplica
     *                                  al producto o viene repetido (400)
     */
    private PedidoItem construirItem(PedidoItemDTO itemDTO, Producto producto, Local local) {
        return construirItem(itemDTO.getExtrasIds(), itemDTO, producto, local);
    }

    private PedidoItem construirItem(List<Long> extrasIds, PedidoItemDTO itemDTO, Producto producto, Local local) {
        PedidoItem item = PedidoItem.builder()
                .producto(producto)
                .cantidad(itemDTO.getCantidad())
                // Precio de promo si está vigente ahora (hora argentina), congelado en el item.
                .precioProducto(promocionService.precioDeVenta(producto))
                .observaciones(itemDTO.getObservaciones())
                .build();

        if (extrasIds == null || extrasIds.isEmpty()) {
            return item;
        }

        Set<Long> aplicables = new HashSet<>();
        extraRepository.findExtrasDisponiblesParaProducto(producto.getId())
                .forEach(e -> aplicables.add(e.getId()));

        Set<Long> vistos = new HashSet<>();
        for (Long extraId : extrasIds) {
            if (extraId == null) {
                throw new IllegalArgumentException("Hay un extra sin ID en el producto " + producto.getNombre());
            }
            if (!vistos.add(extraId)) {
                throw new IllegalArgumentException(
                        "El extra " + extraId + " está repetido en el producto " + producto.getNombre());
            }

            Extra extra = extraRepository.findById(extraId)
                    .orElseThrow(() -> new NotFoundException("Extra no encontrado con ID: " + extraId));

            if (extra.getLocal() == null || !extra.getLocal().getId().equals(local.getId())) {
                throw new IllegalArgumentException(
                        "El extra " + extra.getNombre() + " no pertenece al local");
            }
            if (!Boolean.TRUE.equals(extra.getActivo())) {
                throw new IllegalArgumentException(
                        "El extra " + extra.getNombre() + " no está disponible");
            }
            if (!aplicables.contains(extraId)) {
                throw new IllegalArgumentException(
                        "El extra " + extra.getNombre() + " no se puede agregar a " + producto.getNombre());
            }

            item.agregarExtra(extra);
        }
        return item;
    }

    /**
     * Costo de envío que se suma al pedido (ADR-015): para DELIVERY, el {@code costoEnvio} de la
     * personalización del bot del local (ADR-010); {@code null} o 0 = sin costo. RETIRAR y SALON
     * no pagan envío.
     */
    private BigDecimal calcularCostoEnvio(Modalidad modalidad, Local local) {
        if (modalidad != Modalidad.DELIVERY) {
            return BigDecimal.ZERO;
        }
        return personalizacionBotService.costoEnvio(local);
    }

    /**
     * Si viene el teléfono del cliente (bot), el pedido tiene que ser suyo. Si no lo es se
     * responde 404, igual que un pedido inexistente, para no revelar pedidos de terceros.
     */
    private void verificarDuenoDelPedido(Pedido pedido, String telefonoCliente) {
        if (telefonoCliente == null) {
            return;
        }
        String telefonoDueno = pedido.getCliente() != null ? pedido.getCliente().getTelefono() : null;
        if (!telefonoCliente.equals(telefonoDueno)) {
            log.warn("🚫 El cliente {} intentó operar el pedido {} de otro cliente",
                    telefonoCliente, pedido.getId());
            throw new NotFoundException("Pedido no encontrado con ID: " + pedido.getId());
        }
    }

    /** Busca el pedido y verifica que sea del local indicado (si no → 400, comportamiento previo). */
    private Pedido buscarPedidoDelLocal(Long pedidoId, String telefonoLocal) {
        Pedido pedido = pedidoRepository.findById(pedidoId)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado con ID: " + pedidoId));

        if (!pedido.getLocal().getTelefono().equals(telefonoLocal)) {
            throw new IllegalArgumentException("El pedido no pertenece a este local");
        }
        return pedido;
    }

    // ==================== Modificación ====================

    /**
     * Modifica un pedido sin verificar el cliente dueño. Lo usa la API REST del bot
     * ({@code /api/bot/**}, autenticada con API key de sistema).
     *
     * @see #modificarPedido(Long, com.dioburger.model.dto.ModificarPedidoDTO, String, String)
     */
    @Transactional
    public Pedido modificarPedido(Long pedidoId, com.dioburger.model.dto.ModificarPedidoDTO dto, String telefonoLocal) {
        return modificarPedido(pedidoId, dto, telefonoLocal, null);
    }

    /**
     * Modifica un pedido existente.
     * Proceso:
     * 1. Validar que el pedido exista, sea del local (y del cliente, si se indica)
     *    y esté en estado modificable (PENDIENTE)
     * 2. Restaurar stock de los items anteriores
     * 3. Validar que los nuevos productos/extras sean del local y tengan stock
     * 4. Descontar stock de los nuevos items
     * 5. Actualizar el pedido (total = productos + extras)
     * 6. Notificar via WebSocket
     *
     * @param pedidoId ID del pedido a modificar
     * @param dto Datos de modificación
     * @param telefonoLocal Teléfono del local (Multi-Tenant)
     * @param telefonoCliente Teléfono del cliente que pide el cambio (bot); null = no se verifica
     * @return Pedido modificado
     * @throws NotFoundException si el pedido no existe o no es del cliente
     * @throws EstadoPedidoInvalidoException si el pedido no está en estado modificable (409)
     */
    @Transactional
    public Pedido modificarPedido(Long pedidoId, com.dioburger.model.dto.ModificarPedidoDTO dto,
                                  String telefonoLocal, String telefonoCliente) {
        log.info("✏️ Modificando pedido {} con requestId: {}", pedidoId, dto.getRequestId());

        // 1. Buscar el pedido, validar local y cliente
        Pedido pedido = buscarPedidoDelLocal(pedidoId, telefonoLocal);
        verificarDuenoDelPedido(pedido, telefonoCliente);

        // 2. Validar estado modificable (solo PENDIENTE puede modificarse)
        if (pedido.getEstado() != EstadoPedido.PENDIENTE) {
            throw new EstadoPedidoInvalidoException(
                    "Solo se pueden modificar pedidos en estado PENDIENTE. Estado actual: " + pedido.getEstado());
        }

        Local local = pedido.getLocal();

        // 3. Restaurar stock de items anteriores
        log.info("♻️ Restaurando stock de items anteriores");
        restaurarStockDelPedido(pedido);

        // Extras de los items actuales, por producto y en orden, para conservarlos (H2, ADR-017)
        ExtrasAnteriores extrasAnteriores = new ExtrasAnteriores(pedido.getItems());

        // 4. Validar y crear nuevos items
        List<PedidoItem> nuevosItems = new ArrayList<>();
        BigDecimal nuevoTotal = BigDecimal.ZERO;

        for (var itemDTO : dto.getItems()) {
            Producto producto = buscarProductoDelLocal(itemDTO.getProductoId(), local);

            // Verificar stock
            if (!stockService.verificarStock(producto, itemDTO.getCantidad())) {
                throw new StockInsuficienteException(
                        "Stock insuficiente para el producto: " + producto.getNombre());
            }

            List<Long> extrasIds = itemDTO.getExtrasIds() != null
                    ? itemDTO.getExtrasIds()
                    : extrasAnteriores.conservar(producto, extraRepository);
            PedidoItem nuevoItem = construirItem(extrasIds, itemDTO, producto, local);
            nuevoItem.setPedido(pedido);
            nuevosItems.add(nuevoItem);
            nuevoTotal = nuevoTotal.add(nuevoItem.calcularSubtotal());
        }

        // 5. Descontar stock de nuevos items
        log.info("📦 Descontando stock de nuevos items");
        for (PedidoItem item : nuevosItems) {
            stockService.descontarStock(item.getProducto(), item.getCantidad());
        }

        // 6. Actualizar pedido. El envío no cambia al modificar (la modalidad es la misma):
        //    se conserva el que se cobró al crear el pedido.
        BigDecimal costoEnvio = pedido.getCostoEnvio() != null ? pedido.getCostoEnvio() : BigDecimal.ZERO;
        nuevoTotal = nuevoTotal.add(costoEnvio);
        pedido.getItems().clear();
        pedido.getItems().addAll(nuevosItems);
        pedido.setTotal(nuevoTotal);

        // Actualizar otros campos si se proporcionaron. La hora nueva es la programada (ADR-017):
        // hora_pedido queda como el momento en que se registró el pedido.
        if (dto.getHoraPedido() != null && !dto.getHoraPedido().isBlank()) {
            pedido.setHoraProgramada(validarHorario(dto.getHoraPedido(), local));
        }

        if (dto.getDireccionEnvio() != null) {
            pedido.setDireccionEnvio(dto.getDireccionEnvio());
        }

        // Nota: Las observaciones se guardan en cada PedidoItem

        Pedido pedidoGuardado = pedidoRepository.save(pedido);

        // 7. Notificar via WebSocket
        webSocketService.notificarPedidoModificado(pedidoGuardado);
        avisarAlSalon(pedidoGuardado);

        log.info("✅ Pedido {} modificado exitosamente. Nuevo total: ${}",
                pedidoId, nuevoTotal);

        return pedidoGuardado;
    }

    // ==================== Cancelación por el bot ====================

    /**
     * Cancela un pedido sin verificar el cliente dueño. Lo usa la API REST del bot
     * ({@code /api/bot/**}, autenticada con API key de sistema).
     *
     * @see #cancelarPedido(Long, com.dioburger.model.dto.CancelarPedidoDTO, String, String)
     */
    @Transactional
    public Pedido cancelarPedido(Long pedidoId, com.dioburger.model.dto.CancelarPedidoDTO dto, String telefonoLocal) {
        return cancelarPedido(pedidoId, dto, telefonoLocal, null);
    }

    /**
     * Cancela un pedido a pedido del cliente (bot).
     * Proceso:
     * 1. Validar que el pedido exista, sea del local y del cliente (si se indica)
     * 2. Validar la transición → CANCELADO con la máquina de estados (actor BOT)
     * 3. Validar tiempo de anticipación mínimo
     * 4. Restaurar stock de los items
     * 5. Cambiar estado a CANCELADO
     * 6. Notificar via WebSocket
     *
     * @param pedidoId ID del pedido a cancelar
     * @param dto Datos de cancelación
     * @param telefonoLocal Teléfono del local (Multi-Tenant)
     * @param telefonoCliente Teléfono del cliente que cancela; null = no se verifica
     * @return Pedido cancelado
     * @throws NotFoundException si el pedido no existe o no es del cliente
     * @throws EstadoPedidoInvalidoException si el pedido no está en estado cancelable (409)
     * @throws com.dioburger.exception.CancelacionNoPermitidaException si no hay anticipación suficiente
     */
    @Transactional
    public Pedido cancelarPedido(Long pedidoId, com.dioburger.model.dto.CancelarPedidoDTO dto,
                                 String telefonoLocal, String telefonoCliente) {
        log.info("❌ Cancelando pedido {} con requestId: {}", pedidoId, dto.getRequestId());

        // 1. Buscar el pedido, validar local y cliente
        Pedido pedido = buscarPedidoDelLocal(pedidoId, telefonoLocal);
        verificarDuenoDelPedido(pedido, telefonoCliente);

        // 2. Validar estado cancelable (máquina de estados)
        stateMachine.validar(pedido, EstadoPedido.CANCELADO, Actor.BOT);

        // 3. Validar tiempo de anticipacion.
        // Solo aplica si el local configuro una anticipacion minima positiva: 0 (o
        // null) significa "sin restriccion". Sin este corte la regla es imposible de
        // cumplir para los pedidos inmediatos, que son la mayoria: crearPedido guarda
        // horaPedido = ahora, asi que el tiempo restante es negativo desde el primer
        // minuto y ni siquiera con la config en 0 se podia cancelar.
        ConfiguracionLocal config = pedido.getLocal().getConfiguracion();
        Integer anticipacionMinima = config != null ? config.getMinutosAnticipacionCancelacion() : null;

        // Solo los pedidos programados tienen una hora futura contra la cual medir. Un pedido
        // inmediato se puede cancelar mientras la máquina de estados lo permita: con la regla
        // aplicada a todos, el cliente no podía cancelar por chat ni un pedido recién hecho.
        if (anticipacionMinima != null && anticipacionMinima > 0 && pedido.getHoraProgramada() != null) {
            LocalDateTime ahora = LocalDateTime.now();
            // Un pedido programado se mide contra su hora programada (ADR-017).
            LocalDateTime referencia = pedido.getHoraProgramada();
            long minutosAnticipacion = java.time.Duration.between(ahora, referencia).toMinutes();

            if (minutosAnticipacion < anticipacionMinima) {
                throw new com.dioburger.exception.CancelacionNoPermitidaException(
                        String.format("No se puede cancelar el pedido. Se requiere mínimo %d minutos de anticipación. " +
                                "Tiempo restante: %d minutos",
                                anticipacionMinima,
                                minutosAnticipacion));
            }
        }

        // 4. Restaurar stock
        restaurarStockDelPedido(pedido);

        // 5. Cambiar estado a CANCELADO
        pedido.setEstado(EstadoPedido.CANCELADO);

        // Nota: El motivo de cancelación se podría guardar en un campo de auditoría
        // Por ahora solo se registra en los logs

        Pedido pedidoGuardado = pedidoRepository.save(pedido);
        liberarMesaSiQuedoSinComandas(pedidoGuardado);

        // 6. Notificar via WebSocket
        webSocketService.notificarPedidoCancelado(pedidoGuardado);
        avisarAlSalon(pedidoGuardado);

        log.info("✅ Pedido {} cancelado exitosamente. Motivo: {}",
                pedidoId, dto.getMotivo() != null ? dto.getMotivo() : "No especificado");

        return pedidoGuardado;
    }

    /**
     * Obtiene el pedido más reciente de un cliente en un local.
     * Usado por el bot para responder "¿en qué estado está mi pedido?".
     *
     * @param telefonoLocal Teléfono del local (Multi-Tenant)
     * @param telefonoCliente Teléfono del cliente
     * @return el pedido más reciente del cliente, si existe alguno
     */
    /**
     * El último pedido del cliente si es "el mismo" que se quiere crear ahora: sigue en
     * PENDIENTE, se hizo hace menos de {@code minutos}, tiene la misma modalidad y los mismos
     * productos con las mismas cantidades. Lo usa el bot para no duplicar un pedido cuando el
     * cliente vuelve a decir "sí, confirmo" después de que ya se lo crearon.
     */
    @Transactional(readOnly = true)
    public Optional<Pedido> buscarPedidoRepetidoReciente(String telefonoLocal, String telefonoCliente,
                                                         String modalidad, List<PedidoItemDTO> items, int minutos) {
        if (telefonoCliente == null || telefonoCliente.isBlank() || items == null || items.isEmpty()) {
            return Optional.empty();
        }
        Optional<Pedido> ultimo = obtenerUltimoPedidoCliente(telefonoLocal, telefonoCliente);
        if (ultimo.isEmpty()) {
            return Optional.empty();
        }
        Pedido pedido = ultimo.get();
        if (pedido.getEstado() != EstadoPedido.PENDIENTE
                || pedido.getHoraPedido() == null
                || pedido.getHoraPedido().isBefore(LocalDateTime.now().minusMinutes(minutos))
                || pedido.getModalidad() == null
                || !pedido.getModalidad().name().equalsIgnoreCase(modalidad)) {
            return Optional.empty();
        }
        Map<Long, Integer> pedidos = new HashMap<>();
        for (PedidoItemDTO item : items) {
            if (item.getProductoId() == null || item.getCantidad() == null) {
                return Optional.empty();
            }
            pedidos.merge(item.getProductoId(), item.getCantidad(), Integer::sum);
        }
        Map<Long, Integer> existentes = new HashMap<>();
        for (PedidoItem item : pedido.getItems()) {
            existentes.merge(item.getProducto().getId(), item.getCantidad(), Integer::sum);
        }
        return pedidos.equals(existentes) ? ultimo : Optional.empty();
    }

    public Optional<Pedido> obtenerUltimoPedidoCliente(String telefonoLocal, String telefonoCliente) {
        Local local = localService.buscarPorTelefono(telefonoLocal);
        return pedidoRepository.findByLocalAndCliente_TelefonoOrderByHoraPedidoDesc(local, telefonoCliente)
                .stream()
                .findFirst();
    }

    /**
     * Obtiene el cliente del local con ese teléfono o lo crea. El cliente es único por
     * (local, teléfono) (ADR-015): el mismo teléfono en otro local es otro cliente, así un local
     * nunca ve ni pisa el nombre que cargó otro.
     *
     * @param clienteDTO Datos del cliente
     * @param local      Local del pedido
     * @return Cliente existente o recién creado
     */
    private Cliente obtenerOCrearCliente(com.dioburger.model.dto.ClienteDTO clienteDTO, Local local) {
        return clienteRepository.findByLocalAndTelefono(local, clienteDTO.getTelefono())
                .orElseGet(() -> {
                    Cliente nuevoCliente = Cliente.builder()
                            .local(local)
                            .nombre(clienteDTO.getNombre())
                            .telefono(clienteDTO.getTelefono())
                            .build();
                    Cliente guardado = clienteRepository.save(nuevoCliente);
                    log.info("✅ Nuevo cliente creado: {} ({})",
                            guardado.getNombre(), guardado.getTelefono());
                    return guardado;
                });
    }

    /**
     * Regla de conservación de extras al modificar (H2, ADR-017): si un ítem nuevo no trae
     * {@code extras_ids} (null: la clave no vino), se le pasan los extras del primer ítem anterior
     * <b>del mismo producto</b> que todavía no se usó, en el orden en que estaban. Si no había
     * ítem de ese producto, va sin extras. {@code []} explícito los quita. De los extras
     * anteriores se conservan solo los que siguen habilitados para el producto (un extra que el
     * local desactivó en el medio se cae en silencio en vez de bloquear la modificación).
     */
    private static final class ExtrasAnteriores {
        private final Map<Long, Deque<List<Long>>> porProducto = new HashMap<>();

        ExtrasAnteriores(List<PedidoItem> items) {
            for (PedidoItem item : items) {
                if (item.getProducto() == null) {
                    continue;
                }
                List<Long> ids = item.getExtrasSeleccionados().stream()
                        .map(pie -> pie.getExtra().getId())
                        .toList();
                porProducto.computeIfAbsent(item.getProducto().getId(), k -> new ArrayDeque<>()).add(ids);
            }
        }

        List<Long> conservar(Producto producto, ExtraRepository extraRepository) {
            Deque<List<Long>> cola = porProducto.get(producto.getId());
            if (cola == null || cola.isEmpty()) {
                return List.of();
            }
            List<Long> anteriores = cola.poll();
            if (anteriores.isEmpty()) {
                return List.of();
            }
            Set<Long> habilitados = new HashSet<>();
            extraRepository.findExtrasDisponiblesParaProducto(producto.getId())
                    .forEach(e -> habilitados.add(e.getId()));
            return anteriores.stream().filter(habilitados::contains).toList();
        }
    }
}
