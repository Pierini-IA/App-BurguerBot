package com.dioburger.controller;

import com.dioburger.channels.ChannelName;
import com.dioburger.inbox.EstadoConversacion;
import com.dioburger.inbox.InboxDTO;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.Feature;
import com.dioburger.security.RequiresFeature;
import com.dioburger.security.TenantGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/**
 * Inbox de conversaciones del bot con toma de control humana (ADR-013).
 *
 * <p>Solo ADMIN y SUPERADMIN (MOSTRADOR y COCINA → 403). El local se resuelve con
 * {@link TenantGuard} (ADR-001): un rol de local opera sobre el suyo y SUPERADMIN elige con
 * {@code telefonoLocal}; una conversación de otro local → 404. Requiere {@code BOT_WHATSAPP}
 * en el plan (402, ADR-006).</p>
 */
@RestController
@RequestMapping("/api/local/inbox")
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN') or hasRole('SUPERADMIN')")
public class InboxController {

    private final TenantGuard tenantGuard;
    private final InboxService inboxService;

    /** Conversaciones del local, la más reciente primero. */
    @GetMapping
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<InboxDTO.Pagina> listar(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam(required = false) EstadoConversacion estado,
            @RequestParam(required = false) ChannelName canal,
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "30") int size) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(inboxService.listar(local, estado, canal, q, page, size));
    }

    @GetMapping("/{id}")
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<InboxDTO.Conversacion> obtener(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(inboxService.obtener(local, id));
    }

    /** Mensajes en orden cronológico; {@code antesDe} (id de mensaje) pagina hacia atrás. */
    @GetMapping("/{id}/mensajes")
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<InboxDTO.Mensajes> mensajes(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam(required = false) Long antesDe,
            @RequestParam(defaultValue = "50") int limite) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(inboxService.mensajes(local, id, antesDe, limite));
    }

    /** Pone en cero los no leídos (el panel lo llama al abrir la conversación). */
    @PostMapping("/{id}/leer")
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<InboxDTO.Conversacion> marcarLeida(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(inboxService.marcarLeida(local, id));
    }

    /** Toma la conversación: el bot deja de responder en ella. 409 si la atiende otra persona. */
    @PostMapping("/{id}/tomar")
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<InboxDTO.Conversacion> tomar(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(inboxService.tomar(local, id, tenantGuard.usuarioActual()));
    }

    /** Devuelve la conversación al bot. */
    @PostMapping("/{id}/devolver")
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<InboxDTO.Conversacion> devolver(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(inboxService.devolver(local, id, tenantGuard.usuarioActual()));
    }

    /**
     * Responde a mano por el canal. 409 si no está tomada por quien responde o si es un chat privado (WhatsApp, Instagram, Messenger) y
     * pasaron más de 24 h desde el último mensaje del cliente (ADR-015). Si Meta rechaza el
     * envío, igual 201 con {@code estadoEnvio = FALLIDO}: el mensaje queda en el historial marcado.
     */
    @PostMapping("/{id}/responder")
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<InboxDTO.Mensaje> responder(
            @PathVariable Long id,
            @RequestParam(required = false) String telefonoLocal,
            @Valid @RequestBody InboxDTO.Respuesta respuesta) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        InboxDTO.Mensaje mensaje = inboxService.responder(local, id, tenantGuard.usuarioActual(), respuesta.texto());
        return ResponseEntity.status(HttpStatus.CREATED).body(mensaje);
    }
}
