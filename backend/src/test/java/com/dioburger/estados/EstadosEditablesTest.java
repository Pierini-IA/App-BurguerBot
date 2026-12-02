package com.dioburger.estados;

import com.dioburger.exception.EstadoPedidoInvalidoException;
import com.dioburger.exception.TransicionNoPermitidaException;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.service.PedidoStateMachine;
import com.dioburger.service.PedidoStateMachine.Actor;
import com.dioburger.service.PedidoStateMachine.Transicion;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import java.math.BigDecimal;
import java.util.EnumSet;
import java.util.List;
import java.util.Set;

import static com.dioburger.model.enums.EstadoPedido.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * ADR-017 — estados editables v1 sin Spring: flujo efectivo con pasos salteados, plantillas y
 * armado del texto del aviso.
 */
@DisplayName("Estados editables v1 (ADR-017)")
class EstadosEditablesTest {

    private final PedidoStateMachine maquina = new PedidoStateMachine();

    private static boolean existe(List<Transicion> ts, EstadoPedido desde, EstadoPedido hacia) {
        return ts.stream().anyMatch(t -> t.desde() == desde && t.hacia() == hacia);
    }

    private static Transicion arista(List<Transicion> ts, EstadoPedido desde, EstadoPedido hacia) {
        return ts.stream().filter(t -> t.desde() == desde && t.hacia() == hacia).findFirst().orElseThrow();
    }

    private static Pedido pedido(EstadoPedido estado, Modalidad modalidad) {
        return Pedido.builder().id(1L).estado(estado).modalidad(modalidad).build();
    }

    @Test
    @DisplayName("Sin pasos salteados (plantilla Clásico) el flujo es exactamente la tabla de ADR-007/015")
    void clasicoEsLaTablaDeSiempre() {
        assertThat(maquina.transiciones(Set.of())).isEqualTo(maquina.transiciones());
        assertThat(maquina.transiciones(null)).isEqualTo(maquina.transiciones());
        for (EstadoPedido fase : EstadosLocalService.FASES) {
            assertThat(PlantillaEstados.CLASICO.fase(fase).salteado()).isFalse();
        }
    }

    @Test
    @DisplayName("Saltear LISTO: EN_PREPARACION → EN_CAMINO / ENTREGADO (mostrador), sin arista hacia LISTO")
    void salteaListo() {
        List<Transicion> ts = maquina.transiciones(EnumSet.of(LISTO));

        assertThat(existe(ts, EN_PREPARACION, LISTO)).isFalse();
        assertThat(arista(ts, EN_PREPARACION, ENTREGADO).actores())
                .containsExactlyInAnyOrder(Actor.SUPERADMIN, Actor.ADMIN, Actor.MOSTRADOR);
        assertThat(arista(ts, EN_PREPARACION, EN_CAMINO).actores())
                .containsExactlyInAnyOrder(Actor.SUPERADMIN, Actor.ADMIN, Actor.MOSTRADOR);
        // Un pedido que ya estaba LISTO cuando se cambió la configuración no queda varado.
        assertThat(existe(ts, LISTO, ENTREGADO)).isTrue();
        // Cancelar no cambia.
        assertThat(arista(ts, EN_PREPARACION, CANCELADO).actores()).contains(Actor.BOT);
    }

    @Test
    @DisplayName("Saltear LISTO: retiro va a ENTREGADO; delivery va a EN_CAMINO; cocina no entrega (403)")
    void salteaListoValidacion() {
        Set<EstadoPedido> sinListo = EnumSet.of(LISTO);

        maquina.validar(pedido(EN_PREPARACION, Modalidad.RETIRAR), ENTREGADO, Actor.MOSTRADOR, sinListo);
        maquina.validar(pedido(EN_PREPARACION, Modalidad.DELIVERY), EN_CAMINO, Actor.MOSTRADOR, sinListo);
        assertThatThrownBy(() -> maquina.validar(pedido(EN_PREPARACION, Modalidad.RETIRAR), EN_CAMINO, Actor.ADMIN, sinListo))
                .isInstanceOf(EstadoPedidoInvalidoException.class);
        assertThatThrownBy(() -> maquina.validar(pedido(EN_PREPARACION, Modalidad.RETIRAR), LISTO, Actor.COCINA, sinListo))
                .isInstanceOf(EstadoPedidoInvalidoException.class);
        assertThatThrownBy(() -> maquina.validar(pedido(EN_PREPARACION, Modalidad.RETIRAR), ENTREGADO, Actor.COCINA, sinListo))
                .isInstanceOf(TransicionNoPermitidaException.class);
    }

    @Test
    @DisplayName("Saltear EN_PREPARACION: PENDIENTE → LISTO lo hace cocina; no hay arista hacia EN_PREPARACION")
    void salteaPreparacion() {
        List<Transicion> ts = maquina.transiciones(EnumSet.of(EN_PREPARACION));

        assertThat(existe(ts, PENDIENTE, EN_PREPARACION)).isFalse();
        assertThat(existe(ts, CONFIRMADO, EN_PREPARACION)).isFalse();
        assertThat(arista(ts, PENDIENTE, LISTO).actores())
                .containsExactlyInAnyOrder(Actor.SUPERADMIN, Actor.ADMIN, Actor.COCINA);
        assertThat(existe(ts, CONFIRMADO, LISTO)).isTrue();
        assertThat(existe(ts, EN_PREPARACION, LISTO)).isTrue(); // pedidos que ya estaban ahí
        maquina.validar(pedido(PENDIENTE, Modalidad.RETIRAR), LISTO, Actor.COCINA, EnumSet.of(EN_PREPARACION));
    }

    @Test
    @DisplayName("Saltear EN_CAMINO: el delivery pasa de LISTO a ENTREGADO y EN_CAMINO es 409")
    void salteaDespacho() {
        Set<EstadoPedido> sinDespacho = EnumSet.of(EN_CAMINO);
        List<Transicion> ts = maquina.transiciones(sinDespacho);

        assertThat(existe(ts, LISTO, EN_CAMINO)).isFalse();
        assertThat(existe(ts, LISTO, ENTREGADO)).isTrue();
        assertThat(existe(ts, EN_CAMINO, ENTREGADO)).isTrue();
        assertThatThrownBy(() -> maquina.validar(pedido(LISTO, Modalidad.DELIVERY), EN_CAMINO, Actor.ADMIN, sinDespacho))
                .isInstanceOf(EstadoPedidoInvalidoException.class);
    }

    @Test
    @DisplayName("Saltear LISTO y EN_CAMINO: EN_PREPARACION → ENTREGADO también en delivery, sin pasar por la calle")
    void salteaListoYDespacho() {
        List<Transicion> ts = maquina.transiciones(EnumSet.of(LISTO, EN_CAMINO));

        assertThat(existe(ts, EN_PREPARACION, ENTREGADO)).isTrue();
        assertThat(existe(ts, EN_PREPARACION, EN_CAMINO)).isFalse();
        assertThat(ts.stream().filter(t -> t.desde() == EN_PREPARACION && t.hacia() == ENTREGADO)).hasSize(1);
    }

    @ParameterizedTest
    @EnumSource(PlantillaEstados.class)
    @DisplayName("Cada plantilla define las seis fases con nombre ≤ 30, color de la paleta y sin saltear lo que no se puede")
    void plantillasConsistentes(PlantillaEstados plantilla) {
        for (EstadoPedido fase : EstadosLocalService.FASES) {
            ConfigFase c = plantilla.fase(fase);
            assertThat(c).as(plantilla + " " + fase).isNotNull();
            assertThat(c.nombre()).isNotBlank().hasSizeLessThanOrEqualTo(30);
            assertThat(PaletaEstados.esValido(c.color())).as(c.color()).isTrue();
            if (c.salteado()) {
                assertThat(PedidoStateMachine.SALTEABLES).contains(fase);
            }
            if (c.avisoActivo()) {
                assertThat(c.avisoTexto()).isNotBlank().hasSizeLessThanOrEqualTo(300);
                assertThat(fase).isNotEqualTo(PENDIENTE);
            }
        }
        assertThat(plantilla.fase(EN_PREPARACION).salteado() && plantilla.fase(LISTO).salteado()).isFalse();
    }

    @Test
    @DisplayName("Clásico: mismos nombres que el panel y avisos donde antes salía el webhook (listo y en camino)")
    void clasicoNombresYAvisos() {
        assertThat(PlantillaEstados.CLASICO.fase(PENDIENTE).nombre()).isEqualTo("Pendiente");
        assertThat(PlantillaEstados.CLASICO.fase(EN_PREPARACION).nombre()).isEqualTo("En preparación");
        assertThat(PlantillaEstados.CLASICO.fase(LISTO).nombre()).isEqualTo("Listo");
        assertThat(PlantillaEstados.CLASICO.fase(EN_CAMINO).nombre()).isEqualTo("En camino");
        assertThat(PlantillaEstados.CLASICO.fase(LISTO).avisoActivo()).isTrue();
        assertThat(PlantillaEstados.CLASICO.fase(EN_CAMINO).avisoActivo()).isTrue();
        assertThat(PlantillaEstados.CLASICO.fase(EN_PREPARACION).avisoActivo()).isFalse();
        assertThat(PlantillaEstados.CLASICO.fase(CANCELADO).avisoActivo()).isFalse();
    }

    @Test
    @DisplayName("Aviso: reemplaza las variables y formatea el total en pesos")
    void renderizaVariables() {
        String texto = AvisoClienteService.renderizar("¡Hola {nombre}! Tu pedido #{numero} de {local} ({total}) está listo.",
                "Ana", 42L, "Lucca Helados", new BigDecimal("13500.00"));
        assertThat(texto).isEqualTo("¡Hola Ana! Tu pedido #42 de Lucca Helados ($ 13.500) está listo.");
    }

    @Test
    @DisplayName("Aviso: sin nombre real (Instagram/Messenger) no quedan signos sueltos")
    void renderizaSinNombre() {
        assertThat(AvisoClienteService.nombreParaAviso("Cliente Instagram")).isNull();
        assertThat(AvisoClienteService.nombreParaAviso("Cliente Messenger")).isNull();
        assertThat(AvisoClienteService.nombreParaAviso("Ana")).isEqualTo("Ana");

        assertThat(AvisoClienteService.renderizar("¡Hola {nombre}! Tu pedido #{numero} ya está listo.", null, 7L, "X", null))
                .isEqualTo("¡Hola! Tu pedido #7 ya está listo.");
        assertThat(AvisoClienteService.renderizar("¡{nombre}, ya estamos armando tu helado!", null, 7L, "X", null))
                .isEqualTo("¡Ya estamos armando tu helado!");
        assertThat(AvisoClienteService.renderizar("¡Tu pedido va en camino, {nombre}!", null, 7L, "X", null))
                .isEqualTo("¡Tu pedido va en camino!");
    }
}
