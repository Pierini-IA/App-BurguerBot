package com.dioburger.model.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Body de {@code POST /api/auth/recuperar}. */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RecuperarPasswordDTO {

    @NotBlank(message = "El email es obligatorio")
    @Email(message = "El email no es válido")
    @Size(max = 255, message = "El email no puede superar 255 caracteres")
    private String email;
}
