package com.dioburger.model.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/** Body de {@code POST /api/auth/restablecer}. */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class RestablecerPasswordDTO {

    @NotBlank(message = "El token es obligatorio")
    @Size(max = 200, message = "Token inválido")
    private String token;

    /** Mismo mínimo que el alta de usuarios ({@link UsuarioCreateDTO}). */
    @NotBlank(message = "La contraseña es obligatoria")
    @Size(min = 8, max = 100, message = "La contraseña debe tener al menos 8 caracteres")
    private String password;
}
