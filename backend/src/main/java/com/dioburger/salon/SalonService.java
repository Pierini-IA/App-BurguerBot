package com.dioburger.salon;

import com.dioburger.estados.ConfigFase;
import com.dioburger.estados.EstadosLocalService;
import com.dioburger.exception.MesaOcupadaException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.PedidoItemDTO;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.PedidoItem;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.model.enums.OrigenPedido;
import com.dioburger.repository.MesaRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.salon.SalonDTO.EstadoMesa;
import com.dioburger.service.PedidoService;
import com.dioburger.service.WebSocketService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

/**
 * Salón: el mozo toma pedidos en las mesas (ADR-019).
 *
 * <ul>
 *   <li>Cada envío a cocina es un {@link Pedido} nuevo de modalidad SALON atado a la mesa (una
 *       <b>comanda</b>). Se crea con {@link PedidoService#crearPedido}, así que stock, promos,
 *       extras, tableros y WebSocket son los de cualquier pedido.</li>
 *   <li>La <b>cuenta</b> de la mesa es la suma de sus comandas abiertas: las de esa mesa sin
 *       {@code cuenta_cerrada_en} y no canceladas (una comanda ya entregada sigue abierta hasta
 *       que se cobra).</li>
 *   <li>La sesión de la mesa (cuándo se abrió, comensales, mozo, cuenta pedida) vive en
 *       {@link Mesa}; con todo en null la mesa está LIBRE.</li>
 * </ul>
 *
 * <p>El local lo resuelve el controller con {@code TenantGuard}; acá una mesa de otro local se
 * responde como 404. Las operaciones que escriben toman un lock sobre la mesa.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class SalonService {

    /**
     * Cliente anónimo de las comandas: el mismo que usa el alta manual del mostrador cuando no
     * se carga teléfono (front: {@code lib/pedidos/nuevo-pedido.ts}). El pedido exige un cliente
     * y en el salón no se le pide nada al comensal.
     */
    static final String TELEFONO_CLIENTE_ANONIMO = "mostrador";
    static final String NOMBRE_CLIENTE_ANONIMO = "Cliente de mostrador";

    private final MesaRepository mesaRepository;
    private final PedidoRepository pedidoRepository;
    private final PedidoService pedidoService;
    private final EstadosLocalService estadosLocalService;
    private final WebSocketService webSocketService;

    // ==================== Lectura ====================

    /** Mesas habilitadas del local, por número, con el resumen de su cuenta. */
    @Transactional(readOnly = true)
    public List<SalonDTO.Mesa> listarMesas(Local local) {
        Map<Long, List<Pedido>> comandasPorMesa = new HashMap<>();
        for (Pedido comanda : pedidoRepository.findComandasAbiertasDelLocal(local)) {
            comandasPorMesa.computeIfAbsent(comanda.getMesa().getId(), k -> new ArrayList<>()).add(comanda);
        }
        return mesaRepository.findByLocalAndDisponibleTrueOrderByNumeroAsc(local).stream()
                .map(mesa -> resumen(mesa, comandasPorMesa.getOrDefault(mesa.getId(), List.of()), null))
                .toList();
    }

    /** Una mesa con el detalle de sus comandas abiertas (la más nueva primero). */
    @Transactional(readOnly = true)
    public SalonDTO.Mesa detalle(Local local, Long mesaId) {
        Mesa mesa = mesaRepository.findById(mesaId).orElse(null);
        verificarMesaDelLocal(mesa, local, mesaId);
        return detalle(mesa, local);
    }

    // ==================== Escritura ====================

    /**
     * Manda ítems a cocina: crea una comanda en la mesa. Si la mesa está LIBRE la abre (necesita
     * {@code comensales}); si ya estaba abierta, {@code comensales} es opcional y actualiza la
     * cantidad. Mandar ítems nuevos deshace el "pidieron la cuenta".
     *
     * @throws IllegalArgumentException sin ítems, ítem inválido o falta {@code comensales} (400)
     * @throws NotFoundException        la mesa no existe o es de otro local (404)
     * @throws MesaOcupadaException     la mesa está deshabilitada (409)
     * @throws com.dioburger.exception.StockInsuficienteException sin stock (400, como cualquier pedido)
     */
    @Transactional
    public SalonDTO.Mesa crearComanda(Local local, Long mesaId, SalonDTO.NuevaComanda pedido, String username) {
        if (pedido == null || pedido.items() == null || pedido.items().isEmpty()) {
            throw new IllegalArgumentException("La comanda tiene que tener al menos un producto");
        }
        List<PedidoItemDTO> items = new ArrayList<>();
        for (SalonDTO.ItemNuevo item : pedido.items()) {
            if (item == null || item.productoId() == null) {
                throw new IllegalArgumentException("Hay un ítem sin producto");
            }
            if (item.cantidad() == null || item.cantidad() < 1) {
                throw new IllegalArgumentException("La cantidad de cada ítem debe ser al menos 1");
            }
            items.add(PedidoItemDTO.builder()
                    .productoId(item.productoId())
                    .cantidad(item.cantidad())
                    .extrasIds(item.extrasIds())
                    .observaciones(item.observaciones())
                    .build());
        }
        Integer comensales = pedido.comensales();
        if (comensales != null && comensales < 1) {
            throw new IllegalArgumentException("La cantidad de comensales debe ser al menos 1");
        }
        // Idempotencia (ADR-024): la clave va con el local para que dos locales no choquen.
        String requestId = null;
        if (pedido.requestId() != null && !pedido.requestId().isBlank()) {
            if (pedido.requestId().length() > 100) {
                throw new IllegalArgumentException("El requestId no puede tener más de 100 caracteres");
            }
            requestId = "salon-" + local.getId() + "-" + pedido.requestId().trim();
        }

        Mesa mesa = buscarMesaParaEscribir(local, mesaId);
        // Con el lock tomado: un reintento de la misma comanda no crea otra ni toca la mesa.
        Pedido repetida = requestId != null ? pedidoRepository.findByRequestId(requestId).orElse(null) : null;
        if (repetida != null) {
            log.info("🍽️ Comanda {} repetida (requestId {}): no se crea otra", repetida.getId(), requestId);
            Mesa actual = repetida.getMesa() != null ? repetida.getMesa() : mesa;
            return detalle(actual, local);
        }
        if (!mesa.estaAbierta()) {
            if (!Boolean.TRUE.equals(mesa.getDisponible())) {
                throw new MesaOcupadaException("La mesa " + mesa.getNumero() + " está deshabilitada");
            }
            if (comensales == null) {
                throw new IllegalArgumentException("Indicá cuántos comensales hay para abrir la mesa");
            }
            mesa.setAbiertaEn(ahora());
            mesa.setMozo(username);
            log.info("🍽️ Mesa {} abierta por {} ({} comensales)", mesa.getNumero(), username, comensales);
        }
        if (comensales != null) {
            mesa.setComensales(comensales);
        }
        mesa.setCuentaPedidaEn(null);
        mesaRepository.save(mesa);

        // Medio de pago EFECTIVO y pago PENDIENTE son provisorios: el real se carga al cobrar.
        PedidoDTO dto = PedidoDTO.builder()
                .requestId(requestId != null ? requestId : "salon-" + UUID.randomUUID())
                .cliente(ClienteDTO.builder()
                        .nombre(NOMBRE_CLIENTE_ANONIMO)
                        .telefono(TELEFONO_CLIENTE_ANONIMO)
                        .build())
                .modalidad(Modalidad.SALON.name())
                .medioPago(MedioPago.EFECTIVO.name())
                .items(items)
                .build();
        // Si falla (stock, producto de otro local...) la excepción revierte también la apertura.
        Pedido comanda = pedidoService.crearPedido(dto, local.getTelefono(), OrigenPedido.LOCAL, null, mesa);
        log.info("🍽️ Comanda {} cargada en la mesa {} por {}", comanda.getId(), mesa.getNumero(), username);

        avisarAlSalon(local, mesa.getId());
        return detalle(mesa, local);
    }

    /**
     * El mozo llevó una comanda a la mesa: pasa de LISTO a ENTREGADO. Sigue en la cuenta hasta
     * que se cobra.
     *
     * @throws NotFoundException    la mesa o la comanda no existen, o la comanda no es una
     *                              comanda abierta de esa mesa (404)
     * @throws MesaOcupadaException la comanda no está en LISTO (409)
     */
    @Transactional
    public SalonDTO.Mesa entregarComanda(Local local, Long mesaId, Long pedidoId) {
        Mesa mesa = buscarMesaParaEscribir(local, mesaId);
        Pedido comanda = pedidoRepository.findById(pedidoId).orElse(null);
        if (comanda == null || comanda.getMesa() == null || !comanda.getMesa().getId().equals(mesa.getId())
                || comanda.getCuentaCerradaEn() != null || comanda.getEstado() == EstadoPedido.CANCELADO) {
            throw new NotFoundException("Comanda " + pedidoId + " no encontrada en la mesa " + mesa.getNumero());
        }
        if (comanda.getEstado() != EstadoPedido.LISTO) {
            throw new MesaOcupadaException("La comanda " + pedidoId + " no está lista para llevar a la mesa (está en "
                    + nombreEstado(estadosLocalService.configuracion(local), comanda.getEstado()) + ")");
        }
        pedidoService.entregarComandaDeSalon(comanda);

        avisarAlSalon(local, mesa.getId());
        return detalle(mesa, local);
    }

    /**
     * Los comensales pidieron la cuenta: la mesa pasa a CUENTA_PEDIDA.
     *
     * @throws MesaOcupadaException la mesa está LIBRE o no tiene comandas abiertas (409)
     */
    @Transactional
    public SalonDTO.Mesa pedirCuenta(Local local, Long mesaId) {
        Mesa mesa = buscarMesaParaEscribir(local, mesaId);
        comandasParaCerrar(mesa, "pedir la cuenta");
        if (mesa.getCuentaPedidaEn() == null) {
            mesa.setCuentaPedidaEn(ahora());
            mesaRepository.save(mesa);
        }
        avisarAlSalon(local, mesa.getId());
        return detalle(mesa, local);
    }

    /**
     * Cobra la cuenta: todas las comandas abiertas quedan pagadas con ese medio de pago,
     * cerradas y ENTREGADAS, y la mesa vuelve a estar LIBRE. La propina se guarda en la comanda
     * más reciente y no se suma al total.
     *
     * @throws IllegalArgumentException medio de pago inválido o propina negativa (400)
     * @throws MesaOcupadaException     la mesa está LIBRE o no tiene comandas abiertas (409)
     */
    @Transactional
    public SalonDTO.Cobro cobrar(Local local, Long mesaId, SalonDTO.Cobrar cobro) {
        MedioPago medioPago = parsearMedioPago(cobro != null ? cobro.medioPago() : null);
        BigDecimal propina = cobro.propina();
        if (propina != null && propina.signum() < 0) {
            throw new IllegalArgumentException("La propina no puede ser negativa");
        }

        Mesa mesa = buscarMesaParaEscribir(local, mesaId);
        List<Pedido> comandas = comandasParaCerrar(mesa, "cobrar");

        LocalDateTime ahora = ahora();
        BigDecimal total = BigDecimal.ZERO;
        for (Pedido comanda : comandas) {
            comanda.setMedioPago(medioPago);
            comanda.setEstadoPago(EstadoPago.PAGADO);
            comanda.setCuentaCerradaEn(ahora);
            total = total.add(comanda.getTotal() != null ? comanda.getTotal() : BigDecimal.ZERO);
        }
        // La lista viene de la más nueva a la más vieja: la propina va en la primera.
        if (propina != null) {
            comandas.get(0).setPropina(propina);
        }
        pedidoRepository.saveAll(comandas);

        // Cerrar la cuenta termina cada comanda esté en el estado que esté: se pasa a ENTREGADO
        // sin la máquina de estados (no existe PENDIENTE → ENTREGADO), pero con los avisos de
        // siempre a los tableros. Las que el mozo ya había entregado no cambian. No hay aviso al
        // cliente: las comandas no tienen canal de conversación.
        for (Pedido comanda : comandas) {
            pedidoService.entregarComandaDeSalon(comanda);
        }

        Integer numero = mesa.getNumero();
        mesa.liberar();
        mesaRepository.save(mesa);
        log.info("💵 Mesa {} cobrada: ${} en {} ({} comandas, propina {})",
                numero, total, medioPago, comandas.size(), propina);

        avisarAlSalon(local, mesa.getId());
        return new SalonDTO.Cobro(mesa.getId(), numero, total, propina != null ? propina : BigDecimal.ZERO,
                medioPago.name(), comandas.size());
    }

    /**
     * Cambia a los comensales de mesa: la sesión y las comandas abiertas pasan al destino y el
     * origen queda LIBRE.
     *
     * @throws IllegalArgumentException falta el destino o es la misma mesa (400)
     * @throws NotFoundException        alguna de las dos mesas no es del local (404)
     * @throws MesaOcupadaException     el origen está LIBRE o el destino no lo está (409)
     */
    @Transactional
    public SalonDTO.Mesa mover(Local local, Long origenId, Long destinoId) {
        if (destinoId == null) {
            throw new IllegalArgumentException("Indicá la mesa de destino");
        }
        if (destinoId.equals(origenId)) {
            throw new IllegalArgumentException("La mesa de destino es la misma que la de origen");
        }
        // Lock en orden de id: dos mudanzas cruzadas no se bloquean entre sí.
        Mesa origen;
        Mesa destino;
        if (origenId < destinoId) {
            origen = buscarMesaParaEscribir(local, origenId);
            destino = buscarMesaParaEscribir(local, destinoId);
        } else {
            destino = buscarMesaParaEscribir(local, destinoId);
            origen = buscarMesaParaEscribir(local, origenId);
        }
        if (!origen.estaAbierta()) {
            throw new MesaOcupadaException("La mesa " + origen.getNumero() + " está libre: no hay nada para mover");
        }
        if (destino.estaAbierta()) {
            throw new MesaOcupadaException("La mesa " + destino.getNumero() + " está ocupada");
        }
        if (!Boolean.TRUE.equals(destino.getDisponible())) {
            throw new MesaOcupadaException("La mesa " + destino.getNumero() + " está deshabilitada");
        }

        destino.setAbiertaEn(origen.getAbiertaEn());
        destino.setComensales(origen.getComensales());
        destino.setCuentaPedidaEn(origen.getCuentaPedidaEn());
        destino.setMozo(origen.getMozo());
        origen.liberar();

        List<Pedido> comandas = pedidoRepository.findComandasAbiertas(origen);
        comandas.forEach(comanda -> comanda.setMesa(destino));
        pedidoRepository.saveAll(comandas);
        mesaRepository.save(origen);
        mesaRepository.save(destino);
        log.info("🔀 Mesa {} → mesa {} ({} comandas)", origen.getNumero(), destino.getNumero(), comandas.size());

        avisarAlSalon(local, origen.getId(), destino.getId());
        return detalle(destino, local);
    }

    // ==================== Internos ====================

    /** Mesa del local con lock de escritura; si no existe o es de otro local → 404. */
    private Mesa buscarMesaParaEscribir(Local local, Long mesaId) {
        Mesa mesa = mesaRepository.findByIdForUpdate(mesaId).orElse(null);
        verificarMesaDelLocal(mesa, local, mesaId);
        return mesa;
    }

    /** Una mesa de otro local se responde igual que una que no existe (ADR-001). */
    private void verificarMesaDelLocal(Mesa mesa, Local local, Long mesaId) {
        if (mesa == null || mesa.getLocal() == null || !mesa.getLocal().getId().equals(local.getId())) {
            if (mesa != null) {
                log.warn("🚫 Intento cross-tenant en el salón: mesa {} pedida desde el local {}", mesaId, local.getId());
            }
            throw new NotFoundException("Mesa " + mesaId + " no encontrada");
        }
    }

    /** Comandas abiertas de una mesa que se quiere cerrar; LIBRE o sin comandas → 409. */
    private List<Pedido> comandasParaCerrar(Mesa mesa, String accion) {
        if (!mesa.estaAbierta()) {
            throw new MesaOcupadaException("La mesa " + mesa.getNumero() + " está libre: no se puede " + accion);
        }
        List<Pedido> comandas = pedidoRepository.findComandasAbiertas(mesa);
        if (comandas.isEmpty()) {
            throw new MesaOcupadaException("La mesa " + mesa.getNumero() + " no tiene comandas: no se puede " + accion);
        }
        return comandas;
    }

    private MedioPago parsearMedioPago(String valor) {
        if (valor == null || valor.isBlank()) {
            throw new IllegalArgumentException("Indicá el medio de pago");
        }
        try {
            return MedioPago.valueOf(valor.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Medio de pago inválido: " + valor);
        }
    }

    private SalonDTO.Mesa detalle(Mesa mesa, Local local) {
        List<Pedido> comandas = mesa.estaAbierta() ? pedidoRepository.findComandasAbiertas(mesa) : List.of();
        Map<EstadoPedido, ConfigFase> estados = estadosLocalService.configuracion(local);
        List<SalonDTO.Comanda> detalle = comandas.stream().map(c -> comanda(c, estados)).toList();
        return resumen(mesa, comandas, detalle);
    }

    private SalonDTO.Mesa resumen(Mesa mesa, List<Pedido> comandas, List<SalonDTO.Comanda> detalle) {
        if (!mesa.estaAbierta()) {
            return new SalonDTO.Mesa(mesa.getId(), mesa.getNumero(), mesa.getCapacidad(), EstadoMesa.LIBRE,
                    null, null, null, BigDecimal.ZERO, 0, 0, detalle,
                    mesa.getPosX(), mesa.getPosY(), forma(mesa), mesa.getSector());
        }
        BigDecimal total = comandas.stream()
                .map(c -> c.getTotal() != null ? c.getTotal() : BigDecimal.ZERO)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        int listas = (int) comandas.stream().filter(c -> c.getEstado() == EstadoPedido.LISTO).count();
        EstadoMesa estado = mesa.getCuentaPedidaEn() != null ? EstadoMesa.CUENTA_PEDIDA : EstadoMesa.OCUPADA;
        return new SalonDTO.Mesa(mesa.getId(), mesa.getNumero(), mesa.getCapacidad(), estado, mesa.getComensales(),
                mesa.getAbiertaEn(), mesa.getMozo(), total, comandas.size(), listas, detalle,
                mesa.getPosX(), mesa.getPosY(), forma(mesa), mesa.getSector());
    }

    /** Forma del mapa (ADR-024); una mesa vieja sin forma se dibuja cuadrada. */
    private static String forma(Mesa mesa) {
        return mesa.getForma() != null ? mesa.getForma().name() : "CUADRADA";
    }

    private SalonDTO.Comanda comanda(Pedido pedido, Map<EstadoPedido, ConfigFase> estados) {
        List<SalonDTO.Item> items = pedido.getItems().stream().map(this::item).toList();
        return new SalonDTO.Comanda(pedido.getId(), pedido.getEstado().name(),
                nombreEstado(estados, pedido.getEstado()), pedido.getHoraPedido(), pedido.getTotal(), items);
    }

    private SalonDTO.Item item(PedidoItem item) {
        List<String> extras = item.getExtrasSeleccionados().stream()
                .map(e -> e.getExtra().getNombre())
                .toList();
        return new SalonDTO.Item(item.getCantidad(), item.getProducto().getNombre(), extras,
                item.getObservaciones(), item.calcularSubtotal());
    }

    /**
     * Nombre que el local le puso al estado (ADR-017). CONFIRMADO no es una fase propia
     * (ADR-015): se muestra como PENDIENTE, igual que en el bot.
     */
    private static String nombreEstado(Map<EstadoPedido, ConfigFase> estados, EstadoPedido estado) {
        EstadoPedido fase = estado == EstadoPedido.CONFIRMADO ? EstadoPedido.PENDIENTE : estado;
        ConfigFase config = estados != null ? estados.get(fase) : null;
        return config != null && config.nombre() != null && !config.nombre().isBlank()
                ? config.nombre() : fase.name();
    }

    /** Segundos enteros: es lo que muestra la pantalla ("abierta hace 40 min"). */
    private static LocalDateTime ahora() {
        return LocalDateTime.now().truncatedTo(ChronoUnit.SECONDS);
    }

    /**
     * Avisa a la pantalla del salón que esas mesas cambiaron. Sale después del commit para que
     * el front, al volver a pedir las mesas, ya lea lo nuevo.
     */
    private void avisarAlSalon(Local local, Long... mesaIds) {
        String telefono = local.getTelefono();
        Runnable enviar = () -> {
            for (Long mesaId : mesaIds) {
                webSocketService.notificarSalon(telefono, mesaId);
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    enviar.run();
                }
            });
        } else {
            enviar.run();
        }
    }
}
