package com.dioburger.model.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Body de {@code POST /api/public/contacto} (formulario de la landing, ADR-014).
 *
 * <p>{@code sitioWeb} es un honeypot: el front lo oculta y una persona nunca lo completa. Si
 * llega con algo, el backend responde 200 igual y no manda nada.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ContactoDTO {

    @NotBlank(message = "El nombre es obligatorio")
    @Size(max = 100, message = "El nombre no puede superar 100 caracteres")
    private String nombre;

    @NotBlank(message = "El email es obligatorio")
    @Email(message = "El email no es válido")
    @Size(max = 255, message = "El email no puede superar 255 caracteres")
    private String email;

    @Size(max = 30, message = "El teléfono no puede superar 30 caracteres")
    @Pattern(regexp = "^[0-9+()\\s-]*$", message = "El teléfono solo puede tener números, espacios, +, guiones y paréntesis")
    private String telefono;

    @Size(max = 120, message = "El nombre del negocio no puede superar 120 caracteres")
    private String negocio;

    @NotBlank(message = "El mensaje es obligatorio")
    @Size(min = 10, max = 2000, message = "El mensaje tiene que tener entre 10 y 2000 caracteres")
    private String mensaje;

    /** Honeypot (ver javadoc de la clase). Sin validaciones: un bot no tiene que notar nada. */
    private String sitioWeb;
}
