package com.dioburger.estados;

import com.dioburger.model.enums.EstadoPedido;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;

/**
 * Contrato de {@code /api/local/estados} (estados editables v1, ADR-017).
 */
public final class EstadosLocalDTO {

    private EstadosLocalDTO() {
    }

    /**
     * Flujo efectivo del local: cómo se ve cada fase y qué transiciones existen. El front no copia
     * la tabla de la máquina de estados: arma los botones con {@link #transiciones}.
     *
     * @param rubro        rubro del local (informativo; null = sin rubro, locales previos)
     * @param fases        las seis fases del sistema, en orden
     * @param transiciones aristas efectivas para los roles del panel (sin el bot), en orden: la
     *                     primera que no es cancelar es la acción principal del ticket
     * @param paleta       tokens de color válidos
     * @param variables    variables que acepta el texto del aviso
     */
    public record Flujo(Rubro rubro, List<Fase> fases, List<Transicion> transiciones,
                        List<String> paleta, List<String> variables) {
    }

    /**
     * @param fase          fase del sistema (= {@code pedidos.estado})
     * @param nombre        nombre visible en el local
     * @param color         token de la paleta
     * @param avisoActivo   se le avisa al cliente al entrar en esta fase
     * @param avisoTexto    texto del aviso (con variables)
     * @param salteado      el paso se saltea
     * @param salteable     el sistema permite saltearlo
     * @param avisable      el sistema permite avisar en esta fase (NUEVO no: el bot ya confirma)
     * @param nombreSistema nombre de la fase en el sistema ("En preparación")
     * @param ayuda         qué significa la fase y cuándo sale el aviso
     */
    public record Fase(EstadoPedido fase, String nombre, String color, boolean avisoActivo, String avisoTexto,
                       boolean salteado, boolean salteable, boolean avisable, String nombreSistema, String ayuda) {
    }

    /**
     * @param desde        fase de origen
     * @param hacia        fase destino
     * @param roles        roles del panel que pueden hacerla ({@code ROLE_ADMIN}, ...)
     * @param soloDelivery solo para pedidos DELIVERY (el despacho)
     */
    public record Transicion(EstadoPedido desde, EstadoPedido hacia, List<String> roles, boolean soloDelivery) {
    }

    /** PUT: la configuración completa de las fases (las seis). */
    public record Guardar(@NotEmpty @Valid List<FaseEditable> fases) {
    }

    public record FaseEditable(
            @NotNull EstadoPedido fase,
            @NotBlank(message = "El nombre del estado es obligatorio")
            @Size(max = 30, message = "El nombre del estado no puede superar 30 caracteres") String nombre,
            @NotBlank(message = "Elegí un color") String color,
            boolean avisoActivo,
            @Size(max = 300, message = "El aviso no puede superar 300 caracteres") String avisoTexto,
            boolean salteado) {
    }

    /** POST /plantilla: reemplaza la configuración por la de una plantilla. */
    public record AplicarPlantilla(@NotNull PlantillaEstados plantilla) {
    }

    /** Plantilla o rubro tal como lo ve el selector. */
    public record Opcion(String id, String nombre, String descripcion) {
    }

    /** Plantillas de estados y rubros (para el editor y el alta de local). */
    public record Catalogo(List<Opcion> plantillas, List<Opcion> rubros) {
    }
}
