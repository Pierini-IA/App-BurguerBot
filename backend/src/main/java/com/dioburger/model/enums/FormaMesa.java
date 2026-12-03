package com.dioburger.model.enums;

/**
 * Forma con la que se dibuja una mesa en el mapa del salón (ADR-024). Es solo visual: no
 * cambia la capacidad ni la lógica del salón.
 */
public enum FormaMesa {
    CUADRADA,
    REDONDA,
    /** Se dibuja apaisada dentro de su celda: ocupa (y choca) una sola celda como las otras. */
    RECTANGULAR
}
