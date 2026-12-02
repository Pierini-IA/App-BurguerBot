package com.dioburger.estados;

import com.dioburger.model.enums.EstadoPedido;

/**
 * Cómo se ve y qué hace una fase del pedido en un local (ADR-017).
 *
 * @param fase        fase del sistema (= valor de {@code pedidos.estado})
 * @param nombre      nombre visible ("Armando tu pote")
 * @param color       token de {@link PaletaEstados}
 * @param avisoActivo si se le avisa al cliente cuando el pedido entra en esta fase
 * @param avisoTexto  texto del aviso, con variables {@code {nombre}}, {@code {numero}},
 *                    {@code {local}}, {@code {total}}
 * @param salteado    si el paso se saltea (solo los que el sistema permite)
 */
public record ConfigFase(EstadoPedido fase, String nombre, String color, boolean avisoActivo,
                         String avisoTexto, boolean salteado) {
}
