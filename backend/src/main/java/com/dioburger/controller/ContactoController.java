package com.dioburger.controller;

import com.dioburger.mail.EmailsTransaccionales;
import com.dioburger.model.dto.ContactoDTO;
import com.dioburger.security.ContactoRateLimiter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.UUID;

/**
 * Formulario de contacto de la landing (ADR-014). Público ({@code permitAll}).
 *
 * <ul>
 *   <li>Body inválido → 400 (validación estándar del {@code GlobalExceptionHandler}).</li>
 *   <li>Demasiados envíos por IP o por email → 429.</li>
 *   <li>Cualquier otro caso → 200 con el mismo mensaje: honeypot completo, buzón sin configurar
 *       o error al encolar no cambian la respuesta (no le damos pistas a un bot).</li>
 * </ul>
 * Manda el mensaje al buzón {@code APP_CONTACTO_DESTINO} y un acuse genérico al remitente.
 */
@RestController
@RequestMapping("/api/public")
@Slf4j
public class ContactoController {

    public static final String MENSAJE_OK = "¡Gracias! Recibimos tu mensaje y te respondemos a la brevedad.";

    private final EmailsTransaccionales emails;
    private final ContactoRateLimiter rateLimiter;
    private final String buzon;

    public ContactoController(EmailsTransaccionales emails,
                              ContactoRateLimiter rateLimiter,
                              @Value("${app.contacto.destino:}") String buzon) {
        this.emails = emails;
        this.rateLimiter = rateLimiter;
        this.buzon = buzon == null ? "" : buzon.trim();
    }

    @PostMapping("/contacto")
    public ResponseEntity<?> contacto(@Valid @RequestBody ContactoDTO dto, HttpServletRequest request) {
        // getRemoteAddr y no X-Forwarded-For: ese header lo controla el cliente (mismo criterio
        // que el login y "recuperar contraseña").
        if (rateLimiter.registrarYVerificarBloqueo(dto.getEmail(), request.getRemoteAddr())) {
            return ResponseEntity.status(429).body(
                    new Mensaje("Recibimos varios mensajes seguidos. Probá de nuevo en un rato."));
        }

        if (dto.getSitioWeb() != null && !dto.getSitioWeb().isBlank()) {
            log.info("📨 Contacto descartado por honeypot (IP {})", request.getRemoteAddr());
            return ResponseEntity.ok(new Mensaje(MENSAJE_OK));
        }

        if (buzon.isEmpty()) {
            log.error("📨 Llegó un mensaje de contacto pero APP_CONTACTO_DESTINO no está configurado: no se envía");
            return ResponseEntity.ok(new Mensaje(MENSAJE_OK));
        }

        try {
            String id = UUID.randomUUID().toString();
            emails.contacto(buzon, id, dto.getNombre().trim(), dto.getEmail().trim(),
                    limpiar(dto.getTelefono()), limpiar(dto.getNegocio()), dto.getMensaje().trim());
            emails.contactoAcuse(dto.getEmail().trim(), id);
        } catch (Exception e) {
            log.error("📨 No se pudo encolar el mensaje de contacto: {}", e.getMessage(), e);
        }
        return ResponseEntity.ok(new Mensaje(MENSAJE_OK));
    }

    private static String limpiar(String s) {
        return s == null || s.isBlank() ? null : s.trim();
    }

    record Mensaje(String message) {
    }
}
