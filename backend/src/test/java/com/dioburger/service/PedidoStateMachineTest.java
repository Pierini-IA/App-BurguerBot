package com.dioburger.service;

import com.dioburger.exception.EstadoPedidoInvalidoException;
import com.dioburger.exception.TransicionNoPermitidaException;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.model.enums.Rol;
import com.dioburger.service.PedidoStateMachine.Actor;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

import static com.dioburger.model.enums.EstadoPedido.*;
import static com.dioburger.service.PedidoStateMachine.Actor.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;

/**
 * Capa L5 — tabla completa de transiciones por actor (ADR-007).
 *
 * <p>La tabla esperada está escrita a mano acá (no se deriva de la implementación), así que si
 * alguien cambia el grafo sin actualizar el ADR, este test falla. Se prueban las 7×7×5
 * combinaciones (estado origen × estado destino × actor).
 */
@DisplayName("PedidoStateMachine - tabla de transiciones por rol")
class PedidoStateMachineTest {

    private static final Set<Actor> COCINA_Y_GESTION = EnumSet.of(SUPERADMIN, ADMIN, COCINA);
    private static final Set<Actor> MOSTRADOR_Y_GESTION = EnumSet.of(SUPERADMIN, ADMIN, MOSTRADOR);
    private static final Set<Actor> CANCELAN = EnumSet.of(SUPERADMIN, ADMIN, BOT);
    private static final Set<Actor> SOLO_GESTION = EnumSet.of(SUPERADMIN, ADMIN);

    /** Especificación (ADR-007 + ADR-015): transición → actores habilitados. Lo que no está, no existe. */
    static final Map<String, Set<Actor>> ESPERADO = Map.of(
            "PENDIENTE>EN_PREPARACION", COCINA_Y_GESTION,
            "CONFIRMADO>EN_PREPARACION", COCINA_Y_GESTION,
            "EN_PREPARACION>LISTO", COCINA_Y_GESTION,
            "LISTO>EN_CAMINO", MOSTRADOR_Y_GESTION,
            "LISTO>ENTREGADO", MOSTRADOR_Y_GESTION,
            "EN_CAMINO>ENTREGADO", MOSTRADOR_Y_GESTION,
            "PENDIENTE>CANCELADO", CANCELAN,
            "CONFIRMADO>CANCELADO", CANCELAN,
            "EN_PREPARACION>CANCELADO", CANCELAN,
            "LISTO>CANCELADO", SOLO_GESTION
    );

    private final PedidoStateMachine maquina = new PedidoStateMachine();

    static Stream<Arguments> todasLasCombinaciones() {
        return Stream.of(EstadoPedido.values()).flatMap(desde ->
                Stream.of(EstadoPedido.values()).flatMap(hacia ->
                        Stream.of(Actor.values()).map(actor -> Arguments.of(desde, hacia, actor))));
    }

    private static Pedido pedido(EstadoPedido estado, Modalidad modalidad) {
        return Pedido.builder().id(1L).estado(estado).modalidad(modalidad).build();
    }

    @ParameterizedTest(name = "{2}: {0} → {1}")
    @MethodSource("todasLasCombinaciones")
    @DisplayName("Cada combinación origen × destino × actor da el resultado de la tabla")
    void tablaCompleta(EstadoPedido desde, EstadoPedido hacia, Actor actor) {
        // DELIVERY para que EN_CAMINO no dependa de la modalidad (se prueba aparte)
        Pedido pedido = pedido(desde, Modalidad.DELIVERY);
        Set<Actor> habilitados = ESPERADO.get(desde + ">" + hacia);

        if (habilitados == null) {
            assertThatThrownBy(() -> maquina.validar(pedido, hacia, actor))
                    .isInstanceOf(EstadoPedidoInvalidoException.class);
        } else if (habilitados.contains(actor)) {
            assertDoesNotThrow(() -> maquina.validar(pedido, hacia, actor));
        } else {
            assertThatThrownBy(() -> maquina.validar(pedido, hacia, actor))
                    .isInstanceOf(TransicionNoPermitidaException.class)
                    .hasMessageContaining(actor.name());
        }
    }

    @Test
    @DisplayName("El grafo implementado es exactamente el de la especificación")
    void grafoCoincideConEspecificacion() {
        assertThat(maquina.transiciones()).hasSize(ESPERADO.size());
        maquina.transiciones().forEach(t ->
                assertThat(t.actores()).isEqualTo(ESPERADO.get(t.desde() + ">" + t.hacia())));
    }

    @Test
    @DisplayName("CONFIRMADO no tiene transiciones de entrada (ADR-015)")
    void confirmadoSinEntradas() {
        assertThat(maquina.transiciones()).noneMatch(t -> t.hacia() == CONFIRMADO);
    }

    @ParameterizedTest
    @EnumSource(Actor.class)
    @DisplayName("Pedir CONFIRMADO → 409 para cualquier actor, con un mensaje que lo explica")
    void confirmadoRechazado(Actor actor) {
        assertThatThrownBy(() -> maquina.validar(pedido(PENDIENTE, Modalidad.RETIRAR), CONFIRMADO, actor))
                .isInstanceOf(EstadoPedidoInvalidoException.class)
                .hasMessageContaining("CONFIRMADO ya no se usa");
    }

    @Test
    @DisplayName("Un pedido viejo en CONFIRMADO puede seguir a EN_PREPARACION o CANCELADO")
    void confirmadoViejoSigue() {
        assertDoesNotThrow(() -> maquina.validar(pedido(CONFIRMADO, Modalidad.RETIRAR), EN_PREPARACION, COCINA));
        assertDoesNotThrow(() -> maquina.validar(pedido(CONFIRMADO, Modalidad.RETIRAR), CANCELADO, ADMIN));
    }

    @Test
    @DisplayName("Cancelar un LISTO: ADMIN y SUPERADMIN sí; COCINA, MOSTRADOR y BOT → 403; no devuelve stock")
    void cancelarListo() {
        Pedido listo = pedido(LISTO, Modalidad.RETIRAR);
        assertDoesNotThrow(() -> maquina.validar(listo, CANCELADO, ADMIN));
        assertDoesNotThrow(() -> maquina.validar(listo, CANCELADO, SUPERADMIN));
        for (Actor actor : List.of(COCINA, MOSTRADOR, BOT)) {
            assertThatThrownBy(() -> maquina.validar(listo, CANCELADO, actor))
                    .isInstanceOf(TransicionNoPermitidaException.class);
        }
        assertThat(PedidoStateMachine.cancelarRestauraStock(LISTO)).isFalse();
        assertThat(PedidoStateMachine.cancelarRestauraStock(PENDIENTE)).isTrue();
        assertThat(PedidoStateMachine.cancelarRestauraStock(EN_PREPARACION)).isTrue();
    }

    @ParameterizedTest
    @EnumSource(value = Modalidad.class, names = "DELIVERY", mode = EnumSource.Mode.EXCLUDE)
    @DisplayName("EN_CAMINO solo para DELIVERY: otra modalidad → 409 aunque el rol pueda")
    void enCaminoSoloDelivery(Modalidad modalidad) {
        assertThatThrownBy(() -> maquina.validar(pedido(LISTO, modalidad), EN_CAMINO, ADMIN))
                .isInstanceOf(EstadoPedidoInvalidoException.class)
                .hasMessageContaining("DELIVERY");
    }

    @Test
    @DisplayName("Mismo estado → 409 con mensaje claro")
    void mismoEstado() {
        assertThatThrownBy(() -> maquina.validar(pedido(LISTO, Modalidad.RETIRAR), LISTO, ADMIN))
                .isInstanceOf(EstadoPedidoInvalidoException.class)
                .hasMessageContaining("ya está en estado LISTO");
    }

    @Test
    @DisplayName("Transición inexistente: el mensaje dice a qué estados sí se puede ir")
    void mensajeTransicionInexistente() {
        assertThatThrownBy(() -> maquina.validar(pedido(PENDIENTE, Modalidad.RETIRAR), ENTREGADO, ADMIN))
                .isInstanceOf(EstadoPedidoInvalidoException.class)
                .hasMessageContaining("PENDIENTE a ENTREGADO")
                .hasMessageContaining("EN_PREPARACION");
        assertThatThrownBy(() -> maquina.validar(pedido(ENTREGADO, Modalidad.RETIRAR), CANCELADO, ADMIN))
                .hasMessageContaining("estado final");
    }

    @Test
    @DisplayName("Destinos permitidos por actor (lo que el front puede ofrecer como botón)")
    void destinosPermitidos() {
        assertThat(maquina.destinosPermitidos(PENDIENTE, COCINA)).containsExactly(EN_PREPARACION);
        assertThat(maquina.destinosPermitidos(LISTO, COCINA)).isEmpty();
        assertThat(maquina.destinosPermitidos(LISTO, MOSTRADOR)).containsExactlyInAnyOrder(EN_CAMINO, ENTREGADO);
        assertThat(maquina.destinosPermitidos(LISTO, ADMIN)).containsExactlyInAnyOrder(EN_CAMINO, ENTREGADO, CANCELADO);
        assertThat(maquina.destinosPermitidos(PENDIENTE, ADMIN)).containsExactlyInAnyOrder(EN_PREPARACION, CANCELADO);
        assertThat(maquina.destinosPermitidos(PENDIENTE, BOT)).containsExactly(CANCELADO);
    }

    @Test
    @DisplayName("Actor desde el rol / autoridades de Spring Security")
    void actorDesdeRol() {
        assertThat(Actor.desde(Rol.ROLE_MOSTRADOR)).isEqualTo(MOSTRADOR);
        assertThat(Actor.desdeAutoridades(List.of("ROLE_COCINA"))).contains(COCINA);
        assertThat(Actor.desdeAutoridades(List.of("ROLE_COCINA", "ROLE_ADMIN"))).contains(ADMIN);
        assertThat(Actor.desdeAutoridades(List.of("ROLE_USER"))).isEmpty();
    }
}
