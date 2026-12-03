package com.dioburger.salon;

/**
 * Contratos del personal del local y del ingreso con PIN (ADR-023).
 */
public final class PersonalDTO {

    private PersonalDTO() {
    }

    /**
     * Una persona del personal del local ({@code GET /api/admin/personal}).
     *
     * @param rol       {@code ROLE_MOZO}, {@code ROLE_MOSTRADOR} o {@code ROLE_COCINA}
     * @param puedePin  si el rol puede entrar con PIN (mozo y mostrador)
     * @param tienePin  si ya tiene un PIN definido (el PIN nunca se devuelve)
     */
    public record Persona(Long id, String username, String rol, boolean puedePin, boolean tienePin) {
    }

    /** Cuerpo de {@code PUT /api/admin/personal/{id}/pin}: de 4 a 6 dígitos. */
    public record DefinirPin(String pin) {
    }

    /**
     * Cuerpo de {@code POST /api/auth/pin}. {@code dispositivo} es el token que el servidor le dio
     * al dispositivo al vincularlo (opcional: sin él, los intentos se cuentan por IP).
     */
    public record IngresoPin(String telefonoLocal, String pin, String dispositivo) {
    }
}
