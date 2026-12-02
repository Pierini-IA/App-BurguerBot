package com.dioburger.estados;

import java.util.List;

/**
 * Paleta cerrada de colores para los estados del local (ADR-017). Se guarda el token, no un hex:
 * el front lo traduce a clases con contraste AA en claro y en oscuro, así un admin no puede
 * elegir un color ilegible.
 */
public final class PaletaEstados {

    public static final List<String> TOKENS = List.of(
            "gris", "dorado", "naranja", "rojo", "rosa", "violeta", "azul", "cian", "verde", "apagado");

    private PaletaEstados() {
    }

    public static boolean esValido(String token) {
        return token != null && TOKENS.contains(token);
    }
}
