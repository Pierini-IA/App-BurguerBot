package com.dioburger.model.dto;

import com.dioburger.model.enums.Rol;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * DTO para la creación de un nuevo usuario por SUPERADMIN.
 * 
 * @author Dio Burger Team
 * @version 1.0.0
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class UsuarioCreateDTO {

    /**
     * Nombre de usuario único.
     */
    @NotBlank(message = "El username es obligatorio")
    @Size(min = 4, max = 50, message = "El username debe tener entre 4 y 50 caracteres")
    @Pattern(
        regexp = "^[a-zA-Z0-9_]+$",
        message = "El username solo puede contener letras, números y guiones bajos"
    )
    private String username;

    /**
     * Grupo de validación del alta: la contraseña es obligatoria al crear, pero al editar
     * puede faltar (null o vacía = no se cambia).
     */
    public interface Alta {}

    /**
     * Contraseña del usuario (será hasheada). Obligatoria solo en el alta (grupo {@link Alta}).
     * Si viene, debe tener al menos 8 caracteres; vacía al editar = no se cambia.
     */
    @NotBlank(groups = Alta.class, message = "La contraseña es obligatoria")
    @Pattern(regexp = "^$|^.{8,100}$", message = "La contraseña debe tener al menos 8 caracteres (máximo 100)")
    private String password;

    /**
     * Rol del usuario.
     */
    @NotNull(message = "El rol es obligatorio")
    private Rol rol;

    /**
     * Teléfono del local al que pertenece (requerido solo si no es SUPERADMIN).
     */
    @Pattern(
        regexp = "^\\+[1-9]\\d{1,14}$",
        message = "El teléfono debe estar en formato internacional"
    )
    private String telefonoLocal;

    /**
     * Email del usuario (opcional). Si viene al crear, recibe la bienvenida; también se usa
     * para recuperar la contraseña. Único entre usuarios.
     */
    @Email(message = "El email no es válido")
    @Size(max = 255, message = "El email no puede superar 255 caracteres")
    private String email;
}
