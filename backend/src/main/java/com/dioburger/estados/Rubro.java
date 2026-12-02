package com.dioburger.estados;

/**
 * Rubro del local (ADR-017). Es informativo: se elige al darlo de alta y decide qué plantilla de
 * estados y qué saludo del bot se precargan. No hay código distinto por rubro; todo lo que
 * precarga se edita después.
 */
public enum Rubro {
    HAMBURGUESERIA("Hamburguesería", PlantillaEstados.HAMBURGUESERIA),
    PIZZERIA("Pizzería", PlantillaEstados.PIZZERIA),
    HELADERIA("Heladería", PlantillaEstados.HELADERIA),
    CAFE("Café", PlantillaEstados.CAFE),
    RESTAURANTE("Restaurante", PlantillaEstados.RESTAURANTE),
    ROTISERIA("Rotisería", PlantillaEstados.ROTISERIA),
    CERVECERIA("Cervecería / bar", PlantillaEstados.CERVECERIA),
    PANADERIA("Panadería / pastelería", PlantillaEstados.PANADERIA),
    OTRO("Otro", PlantillaEstados.CLASICO);

    private final String nombre;
    private final PlantillaEstados plantilla;

    Rubro(String nombre, PlantillaEstados plantilla) {
        this.nombre = nombre;
        this.plantilla = plantilla;
    }

    public String getNombre() {
        return nombre;
    }

    public PlantillaEstados getPlantilla() {
        return plantilla;
    }
}
