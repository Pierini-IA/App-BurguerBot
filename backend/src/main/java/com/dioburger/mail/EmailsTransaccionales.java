package com.dioburger.mail;

import com.dioburger.channels.ChannelName;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.event.BotErrorEvent;
import com.dioburger.event.StockBajoEvent;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Rol;
import com.dioburger.model.enums.UnidadMedida;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Locale;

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

    // ==================== P1 (ADR-014) ====================

    /**
     * Aviso de stock bajo. Dedupe por (local, ingrediente, día, destinatario): aunque el
     * ingrediente cruce el mínimo varias veces en el día (reponen y se vuelve a gastar), sale
     * un solo email por día y por persona.
     */
    public boolean stockBajo(DestinatariosLocal.Destinatario d, String nombreLocal, StockBajoEvent e, LocalDate dia) {
        String unidad = unidad(e.unidadMedida());
        EmailContenido contenido = PlantillaEmail.builder("Stock bajo: " + e.nombreIngrediente() + " en " + nombreLocal)
                .preheader(e.nombreIngrediente() + " quedó en " + numero(e.stockActual()) + " " + unidad + ".")
                .titulo("Stock bajo de " + e.nombreIngrediente())
                .parrafo("Un pedido dejó a " + e.nombreIngrediente() + " en o por debajo del mínimo que configuraron. "
                        + "Conviene reponerlo antes de que los productos que lo usan queden agotados.")
                .dato("Local", nombreLocal)
                .dato("Ingrediente", e.nombreIngrediente())
                .dato("Stock actual", numero(e.stockActual()) + " " + unidad)
                .dato("Stock mínimo", numero(e.stockMinimo()) + " " + unidad)
                .boton("Ver ingredientes", frontUrl + "/admin/ingredientes")
                .nota("Te avisamos una sola vez por día por cada ingrediente.")
                .build();
        return emailService.encolar(new EmailService.Solicitud(
                d.email(), TipoEmail.STOCK_BAJO,
                "stock-bajo:" + e.localId() + ":" + e.ingredienteId() + ":" + dia + ":" + d.clave(),
                contenido, true));
    }

    /**
     * Aviso de que el bot no pudo responderle a un cliente. Dedupe por (local, tipo de error,
     * hora, destinatario): una caída de OpenAI que afecta a cien mensajes genera un email por
     * hora, no cien. Sin datos del cliente: solo canal y hora.
     */
    public boolean errorBot(DestinatariosLocal.Destinatario d, String nombreLocal, BotErrorEvent e) {
        LocalDateTime momento = e.momento();
        String hora = momento.truncatedTo(ChronoUnit.HOURS).format(DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH"));
        EmailContenido contenido = PlantillaEmail.builder("El bot de " + nombreLocal + " tuvo un problema para responder")
                .preheader(e.tipo().descripcion() + ".")
                .titulo("El bot no pudo responder un mensaje")
                .parrafo("El bot de " + nombreLocal + " recibió un mensaje y no pudo armar una respuesta normal. "
                        + "El cliente recibió un aviso genérico de error.")
                .dato("Qué pasó", e.tipo().descripcion())
                .dato("Canal", canal(e.canal()))
                .dato("Hora", momento.format(FECHA_HORA))
                .parrafo(sugerencia(e.tipo()))
                .boton("Ir al panel", frontUrl + "/admin")
                .nota("Si el problema sigue, te avisamos como mucho una vez por hora por cada tipo de error.")
                .build();
        return emailService.encolar(new EmailService.Solicitud(
                d.email(), TipoEmail.ERROR_BOT,
                "error-bot:" + e.localId() + ":" + e.tipo() + ":" + hora + ":" + d.clave(),
                contenido, true));
    }

    /**
     * Resumen diario (un día) o semanal (lunes a domingo). Dedupe por (local, tipo, fecha de
     * inicio, destinatario): si el scheduler corre dos veces, o en dos instancias, sale uno solo.
     */
    public boolean resumen(DestinatariosLocal.Destinatario d, ResumenLocal r, boolean semanal) {
        String periodo = semanal
                ? "del " + r.desde().format(FECHA) + " al " + r.hasta().format(FECHA)
                : "del " + r.desde().format(FECHA);
        String asunto = (semanal ? "Resumen semanal " : "Resumen ") + periodo + " · " + r.nombreLocal();

        PlantillaEmail.Builder b = PlantillaEmail.builder(asunto)
                .preheader(r.pedidos() + " pedidos · " + pesos(r.ingresos()) + " de ingresos.")
                .titulo(semanal ? "Tu semana en " + r.nombreLocal() : "Así te fue ayer en " + r.nombreLocal())
                .parrafo("Resumen " + periodo + ". Cuentan los pedidos confirmados en adelante (no los pendientes ni los cancelados).")
                .dato("Pedidos", String.valueOf(r.pedidos()))
                .dato("Ingresos", pesos(r.ingresos()))
                .dato("Ticket promedio", pesos(r.ticketPromedio()))
                .dato("Cancelados", String.valueOf(r.cancelados()));

        if (r.topProductos().isEmpty()) {
            b.parrafo("No hubo productos vendidos en el período.");
        } else {
            b.parrafo("Lo más vendido:");
            int i = 1;
            for (ResumenLocal.ProductoVendido p : r.topProductos()) {
                b.dato(i++ + ". " + p.nombre(), p.unidades() + (p.unidades() == 1 ? " unidad" : " unidades"));
            }
        }

        if (r.stockBajo().isEmpty()) {
            b.parrafo("Ningún ingrediente está por debajo de su stock mínimo.");
        } else {
            b.parrafo("Ingredientes con stock bajo ahora:");
            for (ResumenLocal.IngredienteBajo ing : r.stockBajo()) {
                String unidad = unidad(ing.unidadMedida());
                b.dato(ing.nombre(), numero(ing.stockActual()) + " " + unidad
                        + " (mínimo " + numero(ing.stockMinimo()) + ")");
            }
        }

        EmailContenido contenido = b
                .boton(semanal ? "Ver reportes" : "Ver el panel", frontUrl + (semanal ? "/admin/reportes" : "/admin/dashboard"))
                .nota("Recibís este resumen porque sos administrador de " + r.nombreLocal() + " en Platto.")
                .build();
        TipoEmail tipo = semanal ? TipoEmail.RESUMEN_SEMANAL : TipoEmail.RESUMEN_DIARIO;
        return emailService.encolar(new EmailService.Solicitud(
                d.email(), tipo,
                (semanal ? "resumen-semanal:" : "resumen-diario:") + r.localId() + ":" + r.desde() + ":" + d.clave(),
                contenido, true));
    }

    /**
     * Mensaje del formulario de contacto de la landing al buzón de Platto. Cada envío es un
     * email distinto ({@code id} aleatorio); el abuso lo frena el rate limit del endpoint.
     */
    public boolean contacto(String buzon, String id, String nombre, String email, String telefono,
                            String negocio, String mensaje) {
        PlantillaEmail.Builder b = PlantillaEmail.builder("Contacto desde la web: " + nombre)
                .preheader(recortar(mensaje, 90))
                .titulo("Nuevo mensaje desde la landing")
                .dato("Nombre", nombre)
                .dato("Email", email);
        if (telefono != null && !telefono.isBlank()) {
            b.dato("Teléfono", telefono);
        }
        if (negocio != null && !negocio.isBlank()) {
            b.dato("Negocio", negocio);
        }
        EmailContenido contenido = b
                .parrafo(mensaje)
                .nota("Respondé directo a " + email + ". Recibido el " + ZonaHoraria.ahora().format(FECHA_HORA) + ".")
                .build();
        return emailService.encolar(new EmailService.Solicitud(
                buzon, TipoEmail.CONTACTO, "contacto:" + id, contenido, true));
    }

    /**
     * Acuse al remitente del formulario. A propósito <b>no</b> repite el nombre ni el mensaje
     * que escribió: si alguien carga el email de un tercero, el formulario no sirve para
     * mandarle texto arbitrario a esa persona.
     */
    public boolean contactoAcuse(String email, String id) {
        EmailContenido contenido = PlantillaEmail.builder("Recibimos tu mensaje · Platto")
                .preheader("Te respondemos a la brevedad.")
                .titulo("¡Gracias por escribirnos!")
                .parrafo("Recibimos tu consulta desde la web de Platto. Te respondemos a este email en "
                        + "menos de un día hábil para coordinar una demo con el menú de tu local.")
                .boton("Conocer Platto", frontUrl + "/")
                .nota("Si no completaste el formulario de contacto de Platto, ignorá este email.")
                .build();
        return emailService.encolar(new EmailService.Solicitud(
                email, TipoEmail.CONTACTO_ACUSE, "contacto-acuse:" + id, contenido, true));
    }

    // ==================== formato ====================

    private static final DateTimeFormatter FECHA = DateTimeFormatter.ofPattern("dd/MM/yyyy");
    private static final DateTimeFormatter FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    /** {@code $ 12.345,50} (formato argentino). */
    static String pesos(BigDecimal monto) {
        DecimalFormat f = new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.forLanguageTag("es-AR")));
        return "$ " + f.format(monto == null ? BigDecimal.ZERO : monto);
    }

    private static String numero(BigDecimal n) {
        return n == null ? "-" : n.stripTrailingZeros().toPlainString();
    }

    private static String unidad(UnidadMedida u) {
        return u == null ? "" : u.getSimbolo();
    }

    private static String canal(ChannelName canal) {
        if (canal == null) {
            return "-";
        }
        return switch (canal) {
            case WHATSAPP -> "WhatsApp";
            case INSTAGRAM_COMMENT -> "Comentarios de Instagram";
            case FACEBOOK_COMMENT -> "Comentarios de Facebook";
            case INSTAGRAM_DM -> "Mensajes directos de Instagram";
            case MESSENGER -> "Messenger";
        };
    }

    private static String sugerencia(BotErrorEvent.Tipo tipo) {
        return switch (tipo) {
            case MODELO_NO_RESPONDE -> "Revisá que la clave de OpenAI esté cargada y tenga saldo. Si está todo bien, "
                    + "puede ser una caída momentánea del servicio.";
            case MAX_ITERACIONES -> "Suele pasar con pedidos muy largos o ambiguos. Si se repite, revisá el menú y la "
                    + "personalización del bot.";
            case PROCESAMIENTO -> "Quedó registrado en el log del servidor. Si se repite, avisale a soporte de Platto.";
            case ENVIO_META -> "Revisá en Configuración que el token de Meta siga vigente. La conversación quedó en el "
                    + "inbox con el mensaje marcado como no enviado: podés tomarla y responder a mano.";
        };
    }

    private static String recortar(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() <= max ? s : s.substring(0, max) + "…";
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
            case ROLE_MOZO -> "Mozo";
        };
    }
}
