package com.dioburger.model.enums;

/**
 * Unidades de medida de los ingredientes.
 *
 * <p>Las seis primeras son "de cocina" (se cuentan piezas: fetas, hojas…). Las de peso y volumen
 * ({@link #GRAMO}, {@link #KILOGRAMO}, {@link #MILILITRO}, {@link #LITRO}) se sumaron para locales
 * que no son hamburgueserías (heladería, café, pizzería: ADR-017). El stock y la receta guardan
 * números con decimales ({@code NUMERIC(10,2)}), así que "0,25 kg" o "180 ml" entran sin cambios
 * en la base: {@code ingredientes.unidad_medida} es {@code VARCHAR(20)} sin CHECK (V1), por eso no
 * hace falta migración.</p>
 *
 * <p>No hay conversión entre unidades: cada ingrediente usa una sola y su receta se carga en esa
 * misma unidad.</p>
 *
 * @author Dio Burger Team
 * @version 1.1.0
 */
public enum UnidadMedida {
    /** Medición por unidad completa (ej: 1 unidad de pan). */
    UNIDAD("unidad"),

    /** Medición por feta/rebanada (ej: 2 fetas de queso). */
    FETA("feta"),

    /** Medición por hoja (ej: 3 hojas de lechuga). */
    HOJA("hoja"),

    /** Medición por rodaja (ej: 4 rodajas de tomate). */
    RODAJA("rodaja"),

    /** Medición por porción (ej: 1 porción de carne). */
    PORCION("porcion"),

    /** Medición por puñado (ej: 1 puñado de cebolla). */
    PUNADO("punado"),

    /** Peso en gramos (ej: 120 g de helado por bocha). */
    GRAMO("g"),

    /** Peso en kilos (ej: 0,25 kg de mozzarella). */
    KILOGRAMO("kg"),

    /** Volumen en mililitros (ej: 180 ml de leche). */
    MILILITRO("ml"),

    /** Volumen en litros (ej: 0,5 l de crema). */
    LITRO("l");

    private final String simbolo;

    UnidadMedida(String simbolo) {
        this.simbolo = simbolo;
    }

    /**
     * Texto corto para emails y mensajes: el símbolo en peso y volumen ("g", "kg", "ml", "l") y el
     * nombre en minúscula en las de cocina ("unidad", "feta"…), igual que antes.
     */
    public String getSimbolo() {
        return simbolo;
    }

    /** {@code true} para las unidades de peso o volumen. */
    public boolean esPesoOVolumen() {
        return this == GRAMO || this == KILOGRAMO || this == MILILITRO || this == LITRO;
    }
}
