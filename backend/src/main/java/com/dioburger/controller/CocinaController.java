package com.dioburger.controller;

import com.dioburger.exception.NotFoundException;

import com.dioburger.exception.TransicionNoPermitidaException;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.service.PedidoService;
import com.dioburger.service.PedidoStateMachine.Actor;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Controlador REST para operaciones de cocina y mostrador.
 * Accesible para ADMIN, COCINA, MOSTRADOR y SUPERADMIN; qué transición puede hacer cada rol
 * lo decide {@link com.dioburger.service.PedidoStateMachine} (ADR-007).
 *
 * Endpoints:
 * - GET /api/cocina/pedidos - Listar pedidos activos
 * - PATCH /api/cocina/pedidos/{id}/estado - Cambiar estado de pedido
 * - GET /api/cocina/pedidos/historial - Historial de pedidos
 *
 * @author Dio Burger Team
 * @version 2.1.0
 */
@RestController
@RequestMapping("/api/cocina")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("hasAnyRole('ADMIN', 'COCINA', 'MOSTRADOR', 'SUPERADMIN')")
public class CocinaController extends BaseController {

    private final PedidoRepository pedidoRepository;
    private final PedidoService pedidoService;

    /**
     * Lista los pedidos activos (no entregados ni cancelados).
     *
     * @param telefonoLocal Teléfono del local
     * @return Lista de pedidos activos
     */
    @GetMapping("/pedidos")
    public ResponseEntity<List<Pedido>> listarPedidosActivos(
            @RequestParam(required = false) String telefonoLocal) {

        logOperacionInicio("Cocina lista pedidos activos", telefonoLocal);

        var local = obtenerLocal(telefonoLocal);

        // Pedidos activos: todo lo que no está ENTREGADO ni CANCELADO. EN_CAMINO va incluido
        // porque el mostrador lo tiene que poder entregar después de recargar (ADR-007).
        List<Pedido> pedidosActivos = pedidoRepository.findByLocalAndEstadoIn(
                local,
                List.of(
                        EstadoPedido.PENDIENTE,
                        EstadoPedido.CONFIRMADO,
                        EstadoPedido.EN_PREPARACION,
                        EstadoPedido.LISTO,
                        EstadoPedido.EN_CAMINO
                )
        );

        logOperacionExito("Pedidos activos encontrados", String.valueOf(pedidosActivos.size()));

        return ResponseEntity.ok(pedidosActivos);
    }

    /**
     * Cambia el estado de un pedido pasando por la máquina de estados.
     * Transición inexistente → 409; rol sin permiso → 403; pedido de otro local → 404.
     * Cancelar restaura el stock. Notifica vía WebSocket (y al cliente si corresponde).
     *
     * @param id ID del pedido
     * @param nuevoEstado Nuevo estado del pedido
     * @return Pedido actualizado
     */
    @PatchMapping("/pedidos/{id}/estado")
    public ResponseEntity<Pedido> cambiarEstadoPedido(
            @PathVariable Long id,
            @RequestParam EstadoPedido nuevoEstado) {

        log.info("👨‍🍳 Cambio de estado del pedido {} a {}", id, nuevoEstado);

        buscarPedidoDelLocal(id);
        Pedido pedidoActualizado = pedidoService.cambiarEstado(id, nuevoEstado, actorActual());

        return ResponseEntity.ok(pedidoActualizado);
    }

    /**
     * Obtiene el historial completo de pedidos de un local.
     * Incluye pedidos entregados y cancelados.
     *
     * @param telefonoLocal Teléfono del local
     * @return Lista de todos los pedidos
     */
    @GetMapping("/pedidos/historial")
    public ResponseEntity<List<Pedido>> obtenerHistorialPedidos(
            @RequestParam(required = false) String telefonoLocal) {

        log.info("👨‍🍳 Cocina obtiene historial de pedidos del local: {}", telefonoLocal);

        var local = obtenerLocal(telefonoLocal);

        List<Pedido> todosPedidos = pedidoRepository.findByLocalOrderByHoraPedidoDesc(local);

        log.info("✅ {} pedidos en historial", todosPedidos.size());

        return ResponseEntity.ok(todosPedidos);
    }

    /**
     * Obtiene los detalles completos de un pedido específico.
     *
     * @param id ID del pedido
     * @return Pedido con todos sus items
     */
    @GetMapping("/pedidos/{id}")
    public ResponseEntity<Pedido> obtenerDetallePedido(@PathVariable Long id) {

        log.info("👨‍🍳 Cocina obtiene detalle del pedido: {}", id);

        Pedido pedido = buscarPedidoDelLocal(id);

        log.info("✅ Pedido {} encontrado - Estado: {}", id, pedido.getEstado());

        return ResponseEntity.ok(pedido);
    }

    /**
     * Marca un pedido como "EN_PREPARACION" (COCINA / ADMIN).
     *
     * @param id ID del pedido
     * @return Pedido actualizado
     */
    @PostMapping("/pedidos/{id}/iniciar-preparacion")
    public ResponseEntity<Pedido> iniciarPreparacion(@PathVariable Long id) {
        return cambiarEstadoPedido(id, EstadoPedido.EN_PREPARACION);
    }

    /**
     * Marca un pedido como "LISTO" (COCINA / ADMIN).
     * Si el pedido es RETIRAR, el servicio avisa al cliente que puede retirarlo.
     *
     * @param id ID del pedido
     * @return Pedido actualizado
     */
    @PostMapping("/pedidos/{id}/marcar-listo")
    public ResponseEntity<Pedido> marcarListo(@PathVariable Long id) {
        return cambiarEstadoPedido(id, EstadoPedido.LISTO);
    }

    /**
     * Marca un pedido como "EN_CAMINO" (MOSTRADOR / ADMIN). Solo pedidos DELIVERY (si no → 409).
     * El servicio avisa al cliente.
     *
     * @param id ID del pedido
     * @return Pedido actualizado
     */
    @PostMapping("/pedidos/{id}/marcar-en-camino")
    public ResponseEntity<Pedido> marcarEnCamino(@PathVariable Long id) {
        return cambiarEstadoPedido(id, EstadoPedido.EN_CAMINO);
    }

    /**
     * Marca un pedido como "ENTREGADO" (MOSTRADOR / ADMIN).
     *
     * @param id ID del pedido
     * @return Pedido actualizado
     */
    @PostMapping("/pedidos/{id}/entregar")
    public ResponseEntity<Pedido> entregarPedido(@PathVariable Long id) {
        return cambiarEstadoPedido(id, EstadoPedido.ENTREGADO);
    }

    /**
     * Busca un pedido por id verificando que pertenezca al local del usuario (si no → 404).
     */
    private Pedido buscarPedidoDelLocal(Long id) {
        Pedido pedido = pedidoRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Pedido no encontrado"));
        verificarPertenencia(pedido.getLocal(), "Pedido " + id);
        return pedido;
    }

    /** Actor de la máquina de estados según el rol del usuario autenticado. */
    private Actor actorActual() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        List<String> autoridades = auth == null ? List.of()
                : auth.getAuthorities().stream().map(GrantedAuthority::getAuthority).toList();
        return Actor.desdeAutoridades(autoridades)
                .orElseThrow(() -> new TransicionNoPermitidaException(
                        "Tu usuario no tiene un rol que pueda cambiar el estado de pedidos"));
    }
}
