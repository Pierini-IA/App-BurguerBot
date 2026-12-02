package com.dioburger.service;

import com.dioburger.exception.EstadoPedidoInvalidoException;
import com.dioburger.exception.TransicionNoPermitidaException;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.model.enums.Rol;
import org.springframework.stereotype.Component;

import java.util.Arrays;
import java.util.Collection;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

import static com.dioburger.model.enums.EstadoPedido.*;
import static com.dioburger.service.PedidoStateMachine.Actor.*;

/**
 * Máquina de estados de un pedido: qué transiciones existen y qué actor puede ejecutar cada una.
 * Es la única fuente de verdad; {@link PedidoService} la consulta antes de cualquier cambio de
 * estado (panel, cocina, mostrador y bot).
 *
 * <p>Tabla completa y decisiones abiertas en docs/DECISIONS.md (ADR-007).
 *
 * <ul>
 *   <li>Transición inexistente, mismo estado o modalidad incompatible →
 *       {@link EstadoPedidoInvalidoException} (409).</li>
 *   <li>Transición existente pero el actor no tiene permiso →
 *       {@link TransicionNoPermitidaException} (403).</li>
 * </ul>
 */
@Component
public class PedidoStateMachine {

    /**
     * Quién ejecuta la transición. Los cuatro primeros salen del {@link Rol} del usuario del
     * panel; {@code BOT} es el agente de WhatsApp / la API del bot (sin usuario).
     * El orden va de más a menos privilegio.
     */
    public enum Actor {
        SUPERADMIN, ADMIN, COCINA, MOSTRADOR, BOT;

        public static Actor desde(Rol rol) {
            return switch (rol) {
                case ROLE_SUPERADMIN -> SUPERADMIN;
                case ROLE_ADMIN -> ADMIN;
                case ROLE_COCINA -> COCINA;
                case ROLE_MOSTRADOR -> MOSTRADOR;
            };
        }

        /**
         * Actor a partir de las autoridades de Spring Security ("ROLE_ADMIN", ...). Si el
         * usuario tuviera varias, se toma la de más privilegio.
         */
        public static Optional<Actor> desdeAutoridades(Collection<String> autoridades) {
            return autoridades.stream()
                    .flatMap(a -> Arrays.stream(Rol.values()).filter(r -> r.name().equals(a)))
                    .map(Actor::desde)
                    .min(Comparator.naturalOrder());
        }
    }

    /** Una arista del grafo de estados con los actores habilitados. */
    public record Transicion(EstadoPedido desde, EstadoPedido hacia, Set<Actor> actores) {
    }

    private static Set<Actor> gestionMas(Actor... otros) {
        EnumSet<Actor> set = EnumSet.of(SUPERADMIN, ADMIN);
        set.addAll(Arrays.asList(otros));
        return set;
    }

    /**
     * Grafo de transiciones. El flujo es {@code PENDIENTE → EN_PREPARACION} (ADR-015):
     * CONFIRMADO salió del flujo y no es destino de nadie; queda en el enum solo por datos
     * viejos, con las mismas salidas que PENDIENTE (EN_PREPARACION o CANCELADO) para no
     * dejarlos varados.
     */
    private static final List<Transicion> TRANSICIONES = List.of(
            // Cocina
            new Transicion(PENDIENTE, EN_PREPARACION, gestionMas(COCINA)),
            new Transicion(CONFIRMADO, EN_PREPARACION, gestionMas(COCINA)),
            new Transicion(EN_PREPARACION, LISTO, gestionMas(COCINA)),
            // Mostrador
            new Transicion(LISTO, EN_CAMINO, gestionMas(MOSTRADOR)),
            new Transicion(LISTO, ENTREGADO, gestionMas(MOSTRADOR)),
            new Transicion(EN_CAMINO, ENTREGADO, gestionMas(MOSTRADOR)),
            // Cancelación (restaura stock)
            new Transicion(PENDIENTE, CANCELADO, gestionMas(BOT)),
            new Transicion(CONFIRMADO, CANCELADO, gestionMas(BOT)),
            new Transicion(EN_PREPARACION, CANCELADO, gestionMas(BOT)),
            // Cancelar un LISTO (cliente que no retira): solo gestión y SIN devolver stock,
            // porque la comida ya se hizo (ADR-015).
            new Transicion(LISTO, CANCELADO, gestionMas())
    );

    /**
     * ¿Cancelar desde {@code desde} devuelve el stock? Desde LISTO no: los ingredientes ya se
     * usaron. En el resto de los cancelables sí (regla de ADR-007).
     */
    public static boolean cancelarRestauraStock(EstadoPedido desde) {
        return desde != LISTO;
    }

    /** Todas las transiciones definidas (para documentación y tests). */
    public List<Transicion> transiciones() {
        return TRANSICIONES;
    }

    /** Busca la arista {@code desde → hacia}, si existe. */
    public Optional<Transicion> buscar(EstadoPedido desde, EstadoPedido hacia) {
        return TRANSICIONES.stream()
                .filter(t -> t.desde() == desde && t.hacia() == hacia)
                .findFirst();
    }

    /** Estados a los que el actor puede llevar un pedido que está en {@code desde}. */
    public Set<EstadoPedido> destinosPermitidos(EstadoPedido desde, Actor actor) {
        return TRANSICIONES.stream()
                .filter(t -> t.desde() == desde && t.actores().contains(actor))
                .map(Transicion::hacia)
                .collect(Collectors.toCollection(() -> EnumSet.noneOf(EstadoPedido.class)));
    }

    /**
     * Valida que {@code actor} pueda llevar el pedido a {@code nuevoEstado}. No modifica nada.
     *
     * @throws EstadoPedidoInvalidoException  transición inexistente, mismo estado o modalidad incompatible (409)
     * @throws TransicionNoPermitidaException el actor no tiene permiso para esa transición (403)
     */
    public void validar(Pedido pedido, EstadoPedido nuevoEstado, Actor actor) {
        EstadoPedido actual = pedido.getEstado();

        if (nuevoEstado == null) {
            throw new EstadoPedidoInvalidoException("Falta el nuevo estado del pedido");
        }
        if (actual == nuevoEstado) {
            throw new EstadoPedidoInvalidoException(
                    "El pedido " + pedido.getId() + " ya está en estado " + actual);
        }
        if (nuevoEstado == CONFIRMADO) {
            throw new EstadoPedidoInvalidoException(
                    "CONFIRMADO ya no se usa: el pedido pasa de PENDIENTE a EN_PREPARACION");
        }

        Transicion transicion = buscar(actual, nuevoEstado).orElseThrow(() ->
                new EstadoPedidoInvalidoException(String.format(
                        "No se puede pasar un pedido de %s a %s. Desde %s se puede ir a: %s",
                        actual, nuevoEstado, actual, describir(destinosDesde(actual)))));

        if (nuevoEstado == EN_CAMINO && pedido.getModalidad() != Modalidad.DELIVERY) {
            throw new EstadoPedidoInvalidoException(
                    "Solo los pedidos DELIVERY pueden pasar a EN_CAMINO (este es "
                            + pedido.getModalidad() + ")");
        }

        if (actor == null || !transicion.actores().contains(actor)) {
            throw new TransicionNoPermitidaException(String.format(
                    "El rol %s no puede pasar un pedido de %s a %s. Pueden hacerlo: %s",
                    actor, actual, nuevoEstado, describir(transicion.actores())));
        }
    }

    private Set<EstadoPedido> destinosDesde(EstadoPedido desde) {
        return TRANSICIONES.stream()
                .filter(t -> t.desde() == desde)
                .map(Transicion::hacia)
                .collect(Collectors.toCollection(() -> EnumSet.noneOf(EstadoPedido.class)));
    }

    private static String describir(Set<?> valores) {
        return valores.isEmpty() ? "ninguno (estado final)"
                : valores.stream().map(Object::toString).collect(Collectors.joining(", "));
    }
}
