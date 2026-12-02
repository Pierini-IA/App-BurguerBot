package com.dioburger.model.dto;

import com.dioburger.model.enums.TipoProducto;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.List;

/**
 * Body de {@code PUT /api/admin/productos/{id}} con semántica de actualización parcial.
 *
 * <p><b>Regla general:</b> todo campo que llega {@code null} (o no llega) se deja como está.</p>
 *
 * <ul>
 *   <li>{@code descripcion}: un string vacío la borra.</li>
 *   <li>{@code categoria}: ausente = no tocar; {@code {"id": X}} = asignar (debe ser del mismo
 *       local); {@code {"id": null}} = quitar la categoría.</li>
 *   <li>{@code recetas}: ausente = no tocar la receta; {@code []} = vaciarla; lista con items =
 *       reemplazarla completa. Cada ingrediente debe ser del mismo local.</li>
 *   <li>{@code precio} es el precio base: al cambiarlo también se actualiza {@code precioBase}.</li>
 *   <li>{@code diasPromocion}: lista de días ({@code MONDAY}…{@code SUNDAY}); {@code []} = todos
 *       los días.</li>
 * </ul>
 *
 * <p>El formato de {@code categoria} y {@code recetas} es el mismo que devuelve el GET
 * (objetos anidados con {@code id}), así el front puede reenviar lo que leyó.</p>
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class ProductoUpdateDTO {

    @Size(max = 255, message = "El nombre no puede superar 255 caracteres")
    @Pattern(regexp = "(?s).*\\S.*", message = "El nombre no puede estar vacío")
    private String nombre;

    @Size(max = 500, message = "La descripción no puede superar 500 caracteres")
    private String descripcion;

    @DecimalMin(value = "0", inclusive = false, message = "El precio debe ser mayor a 0")
    @Digits(integer = 8, fraction = 2, message = "Precio inválido")
    private BigDecimal precio;

    @Valid
    private CategoriaRef categoria;

    private TipoProducto tipoProducto;

    private Boolean permiteExtras;

    private Boolean esExtra;

    // ==================== PROMOCIÓN ====================

    private Boolean tienePromocion;

    @DecimalMin(value = "0", inclusive = false, message = "El precio de promoción debe ser mayor a 0")
    @Digits(integer = 8, fraction = 2, message = "Precio de promoción inválido")
    private BigDecimal precioPromocion;

    private LocalTime horaInicioPromo;

    private LocalTime horaFinPromo;

    /**
     * true = borrar el horario de la promo (vale todo el día). Hace falta porque en este PUT
     * parcial null significa "no tocar". Si viene junto con horas, ganan las horas.
     */
    private Boolean quitarHorarioPromo;

    private List<DayOfWeek> diasPromocion;

    // ==================== RECETA ====================

    @Valid
    private List<@NotNull(message = "Item de receta vacío") RecetaItem> recetas;

    /** Referencia a una categoría por id. {@code id} null = quitar la categoría. */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class CategoriaRef {
        private Long id;
    }

    /** Referencia a un ingrediente por id. */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class IngredienteRef {
        @NotNull(message = "Falta el id del ingrediente")
        private Long id;
    }

    /** Item de receta: ingrediente + cantidad que consume una unidad del producto. */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class RecetaItem {
        @NotNull(message = "Falta el ingrediente")
        @Valid
        private IngredienteRef ingrediente;

        @NotNull(message = "Falta la cantidad")
        @DecimalMin(value = "0", inclusive = false, message = "La cantidad debe ser mayor a 0")
        @Digits(integer = 8, fraction = 2, message = "Cantidad inválida")
        private BigDecimal cantidadRequerida;
    }
}
