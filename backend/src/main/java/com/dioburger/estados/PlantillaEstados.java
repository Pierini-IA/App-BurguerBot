package com.dioburger.estados;

import com.dioburger.model.enums.EstadoPedido;

import java.util.EnumMap;
import java.util.Map;

import static com.dioburger.model.enums.EstadoPedido.*;

/**
 * Plantillas de estados (ADR-017, {@code docs/RUBROS-Y-ESTADOS.md} sección 5.6). Cada una define,
 * por fase, nombre, color, aviso al cliente y pasos salteados, más un saludo sugerido para el
 * bot. {@link #CLASICO} reproduce exactamente el comportamiento previo (mismos nombres que el
 * panel, avisos donde antes salía el webhook a n8n y ningún paso salteado) y es la de todos los
 * locales existentes.
 */
public enum PlantillaEstados {

    CLASICO("Clásico", "Pendiente → En preparación → Listo → En camino → Entregado. El flujo de siempre.", null,
            fase(PENDIENTE, "Pendiente", "gris", false, null),
            fase(EN_PREPARACION, "En preparación", "dorado", false, "¡Hola {nombre}! Ya estamos preparando tu pedido #{numero}."),
            fase(LISTO, "Listo", "verde", true, "¡Hola {nombre}! Tu pedido #{numero} ya está listo para retirar en {local}."),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Hola {nombre}! Tu pedido #{numero} ya salió para tu casa."),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por tu pedido, {nombre}! Que lo disfrutes."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    HAMBURGUESERIA("Hamburguesería", "En plancha → Armado → En camino.",
            "¡Hola! ¿Con qué burger te tentamos hoy?",
            fase(PENDIENTE, "Nuevo", "gris", false, null),
            fase(EN_PREPARACION, "En plancha", "naranja", true, "¡{nombre}, tu pedido #{numero} ya está en la plancha!"),
            fase(LISTO, "Armado", "verde", true, "Tu pedido #{numero} está armado y listo para retirar en {local}."),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Tu pedido #{numero} va en camino, {nombre}!"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por elegir {local}! Que lo disfrutes."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    PIZZERIA("Pizzería", "En el horno → Listo → En camino.",
            "¡Hola! ¿Qué pizza o empanadas te preparamos?",
            fase(PENDIENTE, "Nuevo", "gris", false, null),
            fase(EN_PREPARACION, "En el horno", "naranja", true, "¡{nombre}, tu pedido #{numero} entró al horno! En un rato sale."),
            fase(LISTO, "Listo", "verde", true, "Tu pedido #{numero} ya está listo para retirar en {local}."),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Tu pedido #{numero} va en camino, {nombre}!"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por elegir {local}! Buen provecho."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    HELADERIA("Heladería", "Armando tu pote → Listo para retirar → En camino.",
            "¡Hola! ¿Qué gustos te servimos hoy?",
            fase(PENDIENTE, "Nuevo", "gris", false, null),
            fase(EN_PREPARACION, "Armando tu pote", "rosa", true, "¡{nombre}, ya estamos armando tu helado! Pedido #{numero}."),
            fase(LISTO, "Listo para retirar", "verde", true, "Tu helado ya está listo para retirar en {local}. ¡Que no se derrita!"),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Tu helado va en camino, {nombre}!"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por elegir {local}! Que lo disfrutes."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    CAFE("Café", "En barra → Listo, sin envío a domicilio.",
            "¡Hola! ¿Qué te preparamos para tomar?",
            fase(PENDIENTE, "Nuevo", "gris", false, null),
            fase(EN_PREPARACION, "En barra", "dorado", false, "Tu pedido #{numero} ya está en la barra."),
            fase(LISTO, "Listo", "verde", true, "¡{nombre}, tu pedido #{numero} te espera en la barra de {local}!"),
            salteada(EN_CAMINO, "En camino", "violeta"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias, {nombre}! Que lo disfrutes."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    RESTAURANTE("Restaurante", "Comanda → En cocina → Listo → En camino.",
            "¡Hola! ¿Querés hacer un pedido o reservar una mesa?",
            fase(PENDIENTE, "Comanda", "gris", false, null),
            fase(EN_PREPARACION, "En cocina", "dorado", false, "¡Hola {nombre}! Tu pedido #{numero} ya está en la cocina."),
            fase(LISTO, "Listo", "verde", true, "Tu pedido #{numero} ya está listo para retirar en {local}."),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Tu pedido #{numero} va en camino, {nombre}!"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por elegir {local}! Buen provecho."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    ROTISERIA("Rotisería", "Las comidas ya están hechas: del pedido nuevo pasa directo a listo.",
            "¡Hola! ¿Querés saber qué hay hoy para llevar?",
            fase(PENDIENTE, "Nuevo", "gris", false, null),
            salteada(EN_PREPARACION, "Armando", "dorado"),
            fase(LISTO, "Listo para retirar", "verde", true, "¡{nombre}, tu pedido #{numero} ya está listo para retirar en {local}!"),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Tu pedido #{numero} va en camino, {nombre}!"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por elegir {local}! Buen provecho."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    CERVECERIA("Cervecería / bar", "En barra → Listo → En camino.",
            "¡Hola! ¿Qué te servimos?",
            fase(PENDIENTE, "Comanda", "gris", false, null),
            fase(EN_PREPARACION, "En barra", "naranja", false, "Tu pedido #{numero} ya está en la barra."),
            fase(LISTO, "Listo", "verde", true, "¡{nombre}, tu pedido #{numero} ya está listo para retirar en {local}!"),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Tu pedido #{numero} va en camino, {nombre}!"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por elegir {local}! Salud."),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos.")),

    PANADERIA("Panadería / pastelería", "Encargado → En producción → Listo para retirar.",
            "¡Hola! ¿Querés encargar algo o saber qué hay hoy?",
            fase(PENDIENTE, "Encargado", "gris", false, null),
            fase(EN_PREPARACION, "En producción", "naranja", false, "¡{nombre}, ya estamos preparando tu pedido #{numero}!"),
            fase(LISTO, "Listo para retirar", "verde", true, "Tu pedido #{numero} ya está listo para retirar en {local}."),
            fase(EN_CAMINO, "En camino", "violeta", true, "¡Tu pedido #{numero} va en camino, {nombre}!"),
            fase(ENTREGADO, "Entregado", "apagado", false, "¡Gracias por elegir {local}!"),
            fase(CANCELADO, "Cancelado", "rojo", false, "Hola {nombre}, tu pedido #{numero} fue cancelado. Cualquier duda, escribinos."));

    private final String nombre;
    private final String descripcion;
    private final String saludoBot;
    private final Map<EstadoPedido, ConfigFase> fases;

    PlantillaEstados(String nombre, String descripcion, String saludoBot, ConfigFase... fases) {
        this.nombre = nombre;
        this.descripcion = descripcion;
        this.saludoBot = saludoBot;
        Map<EstadoPedido, ConfigFase> mapa = new EnumMap<>(EstadoPedido.class);
        for (ConfigFase f : fases) {
            mapa.put(f.fase(), f);
        }
        this.fases = Map.copyOf(mapa);
    }

    public String getNombre() {
        return nombre;
    }

    public String getDescripcion() {
        return descripcion;
    }

    /** Saludo sugerido para el bot (personalización de ADR-010); null = no se toca. */
    public String getSaludoBot() {
        return saludoBot;
    }

    /** Configuración de la plantilla para una fase (todas las fases del sistema están). */
    public ConfigFase fase(EstadoPedido fase) {
        return fases.get(fase);
    }

    private static ConfigFase fase(EstadoPedido fase, String nombre, String color, boolean aviso, String texto) {
        return new ConfigFase(fase, nombre, color, aviso, texto, false);
    }

    private static ConfigFase salteada(EstadoPedido fase, String nombre, String color) {
        return new ConfigFase(fase, nombre, color, false, null, true);
    }
}
