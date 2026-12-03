package com.dioburger.ai.personalizacion;

import com.dioburger.model.enums.MedioPago;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

/**
 * Personalización del bot de un local (ADR-010). Se guarda como JSONB en
 * {@code configuracion_local.personalizacion} y viaja tal cual en
 * {@code GET/PUT /api/local/mi-local/bot}.
 *
 * <p>Todo es tipado y acotado: enums para la voz y textos con {@code @Size} para los
 * mensajes y datos del negocio. No existe un campo de "prompt libre".</p>
 *
 * <p>Un campo {@code null} significa "default" (ver {@link #conDefaults()}).</p>
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@JsonIgnoreProperties(ignoreUnknown = true)
public class PersonalizacionBotDTO {

    /** Última plantilla aplicada (informativo para el editor; el prompt usa {@link #voz}). */
    private PlantillaBot plantilla;

    @Valid
    private Voz voz;

    @Valid
    private Mensajes mensajes;

    @Valid
    private Negocio negocio;

    // ==================== Bloques ====================

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Voz {
        /** Nombre con el que se presenta el bot. Vacío = "el asistente virtual del local". */
        @Size(max = 40)
        private String nombreBot;
        private Tono tono;
        private Registro registro;
        private Emojis emojis;
        private LargoRespuesta largoRespuesta;
        private EstiloCierre estiloCierre;

        public static Voz defaults() {
            return new Voz(null, Tono.AMABLE, Registro.VOS, Emojis.POCOS,
                    LargoRespuesta.CORTO, EstiloCierre.NINGUNO);
        }
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Mensajes {
        /** Saludo de bienvenida. Vacío = el bot saluda a su manera. */
        @Size(max = 300)
        private String saludo;
        /** Respuesta cuando el local está cerrado. Vacío = el bot informa el horario. */
        @Size(max = 300)
        private String fueraDeHorario;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Negocio {
        /** Barrios o zonas donde hay envío. Vacío = el bot no promete zonas. */
        @Size(max = 20)
        private List<@NotBlank @Size(max = 60) String> zonasEnvio;
        /** Costo de envío fijo. {@code null} = no informado (el bot no lo inventa). */
        @DecimalMin("0") @DecimalMax("1000000") @Digits(integer = 7, fraction = 2)
        private BigDecimal costoEnvio;
        /**
         * Medios de pago que acepta el local (subconjunto de {@link MedioPago}). Vacío o
         * {@code null} = todos (compatibilidad con el comportamiento previo).
         */
        @Size(max = 5)
        private List<@NotNull MedioPago> mediosPago;
        /** Notas libres del negocio (ej. "tenemos opción vegana", "no hay estacionamiento"). */
        @Size(max = 500)
        private String notas;
        /** Promociones a mencionar cuando venga al caso. */
        @Size(max = 5)
        private List<@NotBlank @Size(max = 120) String> promosDestacadas;
    }

    // ==================== Normalización ====================

    /** Copia con todos los nulls reemplazados por su default (para responder y armar el prompt). */
    public PersonalizacionBotDTO conDefaults() {
        Voz d = Voz.defaults();
        Voz v = voz != null ? voz : new Voz();
        Mensajes m = mensajes != null ? mensajes : new Mensajes();
        Negocio n = negocio != null ? negocio : new Negocio();

        // Mercado Pago no entra en "todos": depende de la cuenta conectada del local y lo agrega
        // (o lo saca) MercadoPagoService.conMediosDelLocal (ADR-021).
        List<MedioPago> medios = n.getMediosPago() == null || n.getMediosPago().isEmpty()
                ? new ArrayList<>(EnumSet.complementOf(EnumSet.of(MedioPago.MERCADO_PAGO)))
                // sin repetidos, en el orden del enum
                : new ArrayList<>(EnumSet.copyOf(n.getMediosPago()));

        return PersonalizacionBotDTO.builder()
                .plantilla(plantilla)
                .voz(new Voz(
                        limpiar(v.getNombreBot()),
                        v.getTono() != null ? v.getTono() : d.getTono(),
                        v.getRegistro() != null ? v.getRegistro() : d.getRegistro(),
                        v.getEmojis() != null ? v.getEmojis() : d.getEmojis(),
                        v.getLargoRespuesta() != null ? v.getLargoRespuesta() : d.getLargoRespuesta(),
                        v.getEstiloCierre() != null ? v.getEstiloCierre() : d.getEstiloCierre()))
                .mensajes(new Mensajes(limpiar(m.getSaludo()), limpiar(m.getFueraDeHorario())))
                .negocio(new Negocio(
                        limpiarLista(n.getZonasEnvio()),
                        n.getCostoEnvio(),
                        medios,
                        limpiar(n.getNotas()),
                        limpiarLista(n.getPromosDestacadas())))
                .build();
    }

    public static PersonalizacionBotDTO defaults() {
        return new PersonalizacionBotDTO().conDefaults();
    }

    /** Texto en una sola línea (sin saltos ni espacios repetidos); vacío → null. */
    static String limpiar(String s) {
        if (s == null) {
            return null;
        }
        String una = s.replaceAll("\\s+", " ").trim();
        return una.isEmpty() ? null : una;
    }

    private static List<String> limpiarLista(List<String> lista) {
        List<String> out = new ArrayList<>();
        if (lista != null) {
            for (String s : lista) {
                String l = limpiar(s);
                if (l != null && !out.contains(l)) {
                    out.add(l);
                }
            }
        }
        return out;
    }

    // ==================== Enums de la voz ====================

    public enum Tono { AMABLE, CANCHERO, ELEGANTE, DIRECTO }

    public enum Registro { VOS, USTED }

    public enum Emojis { NINGUNO, POCOS, MUCHOS }

    public enum LargoRespuesta { MUY_CORTO, CORTO, DETALLADO }

    public enum EstiloCierre { NINGUNO, PREGUNTA, INVITACION, AGRADECIMIENTO }
}
