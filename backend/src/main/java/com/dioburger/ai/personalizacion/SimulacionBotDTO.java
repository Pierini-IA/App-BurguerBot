package com.dioburger.ai.personalizacion;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/** Request y respuesta de {@code POST /api/local/mi-local/bot/simulacion} (ADR-010). */
public final class SimulacionBotDTO {

    /** Máximo de mensajes (cliente + bot) que puede tener una sesión de simulación. */
    public static final int MAX_MENSAJES = 15;

    private SimulacionBotDTO() {
    }

    public enum Rol { CLIENTE, BOT }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class Mensaje {
        @NotNull
        private Rol rol;
        @NotBlank
        @Size(max = 1000)
        private String texto;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    public static class Request {
        /** Borrador sin guardar. {@code null} = la personalización guardada del local. */
        @Valid
        private PersonalizacionBotDTO personalizacion;

        /** Historial completo de la sesión; el último mensaje tiene que ser del CLIENTE. */
        @NotEmpty
        @Size(max = MAX_MENSAJES, message = "La simulación admite como máximo " + MAX_MENSAJES + " mensajes por sesión")
        private List<@Valid @NotNull Mensaje> mensajes;
    }

    /** Tool que ejecutó el bot durante la simulación. */
    public record Accion(String tool, Object argumentos, Object resultado, boolean simulada) {
    }

    /**
     * @param pruebasHoy   simulaciones que lleva el local hoy, contando esta (ADR-015)
     * @param limiteDiario tope diario de simulaciones del local
     */
    public record Response(String respuesta, List<Accion> acciones, int mensajesUsados, int limiteMensajes,
                           int pruebasHoy, int limiteDiario) {
    }
}
