package com.dioburger.model.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Item del body de {@code PUT /api/admin/productos/{id}/extras}: un extra del local que queda
 * asociado al producto y si es obligatorio para él.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ProductoExtraAsignacionDTO {

    /** ID del extra (del mismo local que el producto). */
    private Long extraId;

    /** Si el cliente debe elegirlo sí o sí. {@code null} = opcional. */
    private Boolean esObligatorio;
}
