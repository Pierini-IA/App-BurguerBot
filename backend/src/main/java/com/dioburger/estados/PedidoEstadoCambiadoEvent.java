package com.dioburger.estados;

import com.dioburger.model.enums.EstadoPedido;

/**
 * Un pedido cambió de estado desde el panel (cocina, mostrador o admin). Lo publica
 * {@code PedidoService.cambiarEstado}; {@link AvisoEstadoListener} le avisa al cliente después
 * del commit (ADR-017).
 */
public record PedidoEstadoCambiadoEvent(Long pedidoId, EstadoPedido desde, EstadoPedido hacia) {
}
