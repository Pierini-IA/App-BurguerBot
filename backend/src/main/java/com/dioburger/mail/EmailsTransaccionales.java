package com.dioburger.mail;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Rol;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/**
 * Catálogo de emails de negocio: arma cada email con {@link PlantillaEmail} y lo encola en
 * {@link EmailService} con su clave de dedupe. Los emails P1 se agregan acá con el mismo
 * patrón (un método por email, dedupe estable, {@code reintentable=false} si lleva secretos).
 */
@Service
@Slf4j
public class EmailsTransaccionales {

    private final EmailService emailService;
    private final String frontUrl;

    public EmailsTransaccionales(EmailService emailService,
                                 @Value("${app.front-url:http://localhost:3000}") String frontUrl) {
        this.emailService = emailService;
        this.frontUrl = frontUrl.endsWith("/") ? frontUrl.substring(0, frontUrl.length() - 1) : frontUrl;
    }

    /** URL pública del front (sin barra final), para armar links. */
    public String frontUrl() {
        return frontUrl;
    }

    /** Bienvenida a un usuario recién creado. Sin email no hace nada. Una sola vez por usuario. */
    public boolean bienvenidaUsuario(Usuario usuario) {
        if (sinEmail(usuario.getEmail())) {
            return false;
        }
        PlantillaEmail.Builder b = PlantillaEmail.builder("Tu cuenta en Platto está lista")
                .preheader("Ya podés ingresar al panel de Platto.")
                .titulo("¡Hola, " + usuario.getUsername() + "!")
                .parrafo("Te crearon una cuenta en Platto, el panel para gestionar pedidos, cocina y el bot de WhatsApp.")
                .dato("Usuario", usuario.getUsername())
                .dato("Rol", nombreRol(usuario.getRol()));
        if (usuario.getLocal() != null) {
            b.dato("Local", usuario.getLocal().getNombre());
        }
        EmailContenido contenido = b
                .parrafo("La contraseña te la pasa quien creó tu cuenta. Si no la tenés, podés generar una nueva desde \"¿Olvidaste tu contraseña?\" en el login.")
                .boton("Ingresar a Platto", frontUrl + "/login")
                .nota("Si no esperabas este email, podés ignorarlo.")
                .build();
        return emailService.encolar(new EmailService.Solicitud(
                usuario.getEmail(), TipoEmail.BIENVENIDA_USUARIO,
                "bienvenida-usuario:" + usuario.getId(), contenido, true));
    }

    /** Bienvenida al email de contacto de un local recién dado de alta. Una sola vez por local. */
    public boolean bienvenidaLocal(Local local) {
        if (sinEmail(local.getEmail())) {
            return false;
        }
        EmailContenido contenido = PlantillaEmail.builder("Bienvenidos a Platto, " + local.getNombre())
                .preheader("Tu local ya está dado de alta en Platto.")
                .titulo("¡Bienvenidos a Platto!")
                .parrafo(local.getNombre() + " ya está dado de alta. Desde el panel vas a poder cargar el menú, "
                        + "configurar horarios y recibir pedidos de WhatsApp directo en la cocina.")
                .dato("Local", local.getNombre())
                .dato("Dirección", local.getDireccion())
                .dato("Teléfono", local.getTelefono())
                .parrafo("En breve te llegan los datos de acceso para el administrador del local.")
                .boton("Ir a Platto", frontUrl + "/login")
                .nota("Si no esperabas este email, podés ignorarlo.")
                .build();
        return emailService.encolar(new EmailService.Solicitud(
                local.getEmail(), TipoEmail.BIENVENIDA_LOCAL,
                "bienvenida-local:" + local.getId(), contenido, true));
    }

    /**
     * Link para restablecer la contraseña. No se reintenta ni se guarda el cuerpo (lleva el
     * token en claro); el dedupe es por token, así cada pedido nuevo genera su email.
     */
    public boolean recuperarPassword(Usuario usuario, String tokenPlano, Long tokenId, int minutosVigencia) {
        String link = frontUrl + "/restablecer?token=" + URLEncoder.encode(tokenPlano, StandardCharsets.UTF_8);
        EmailContenido contenido = PlantillaEmail.builder("Restablecé tu contraseña de Platto")
                .preheader("El enlace vence en " + minutosVigencia + " minutos.")
                .titulo("Restablecé tu contraseña")
                .parrafo("Recibimos un pedido para cambiar la contraseña del usuario " + usuario.getUsername() + ".")
                .parrafo("Tocá el botón para elegir una nueva. El enlace sirve una sola vez y vence en "
                        + minutosVigencia + " minutos.")
                .boton("Elegir nueva contraseña", link)
                .nota("Si no lo pediste vos, ignorá este email: tu contraseña actual sigue funcionando.")
                .build();
        return emailService.encolar(new EmailService.Solicitud(
                usuario.getEmail(), TipoEmail.RECUPERAR_PASSWORD,
                "reset-password:" + tokenId, contenido, false));
    }

    private static boolean sinEmail(String email) {
        return email == null || email.isBlank();
    }

    private static String nombreRol(Rol rol) {
        if (rol == null) {
            return "-";
        }
        return switch (rol) {
            case ROLE_SUPERADMIN -> "Superadministrador";
            case ROLE_ADMIN -> "Administrador";
            case ROLE_COCINA -> "Cocina";
            case ROLE_MOSTRADOR -> "Mostrador";
        };
    }
}
