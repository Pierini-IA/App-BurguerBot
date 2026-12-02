package com.dioburger.controller;

import com.dioburger.ai.AgentEngineService;
import com.dioburger.ai.ChatMessage;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.ai.personalizacion.SimulacionBotDTO;
import com.dioburger.ai.personalizacion.TopeSimulacionBot;
import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.Feature;
import com.dioburger.security.RequiresFeature;
import com.dioburger.security.TenantGuard;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Personalización del bot por local y simulador (capa L10, ADR-010).
 *
 * <p>Solo ADMIN y SUPERADMIN. El local se resuelve con {@link TenantGuard} (ADR-001): los
 * roles de local operan sobre el suyo y SUPERADMIN elige con {@code telefonoLocal}.</p>
 */
@RestController
@RequestMapping("/api/local/mi-local/bot")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("hasRole('ADMIN') or hasRole('SUPERADMIN')")
public class BotPersonalizacionController {

    private final TenantGuard tenantGuard;
    private final PersonalizacionBotService personalizacionBotService;
    private final AgentEngineService agentEngineService;
    private final ObjectMapper objectMapper;
    private final TopeSimulacionBot topeSimulacion;

    @GetMapping
    public ResponseEntity<PersonalizacionBotDTO> obtener(@RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(personalizacionBotService.obtener(local));
    }

    /** Reemplaza la personalización completa; lo que llega null vuelve al default. */
    @PutMapping
    public ResponseEntity<PersonalizacionBotDTO> guardar(@RequestParam(required = false) String telefonoLocal,
                                                         @Valid @RequestBody PersonalizacionBotDTO dto) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        PersonalizacionBotDTO guardada = personalizacionBotService.guardar(local, dto);
        log.info("🤖 {} actualizó la personalización del bot de '{}'",
                tenantGuard.usuarioActual().username(), local.getNombre());
        return ResponseEntity.ok(guardada);
    }

    @GetMapping("/plantillas")
    public ResponseEntity<List<PersonalizacionBotService.PlantillaDTO>> plantillas(
            @RequestParam(required = false) String telefonoLocal) {
        tenantGuard.resolverLocal(telefonoLocal); // mismo control de acceso que el resto
        return ResponseEntity.ok(personalizacionBotService.plantillas());
    }

    /**
     * Corre el bot con el borrador (sin guardarlo) sobre el historial recibido. Nada se
     * persiste ni se envía a Meta. Requiere BOT_WHATSAPP en el plan (402). Tope diario por
     * local ({@code app.bot.simulacion.max-por-dia}, ADR-015): al superarlo, 429.
     */
    @PostMapping("/simulacion")
    @RequiresFeature(Feature.BOT_WHATSAPP)
    public ResponseEntity<SimulacionBotDTO.Response> simular(@RequestParam(required = false) String telefonoLocal,
                                                             @Valid @RequestBody SimulacionBotDTO.Request request) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);

        List<SimulacionBotDTO.Mensaje> mensajes = request.getMensajes();
        if (mensajes.get(mensajes.size() - 1).getRol() != SimulacionBotDTO.Rol.CLIENTE) {
            throw new IllegalArgumentException("El último mensaje de la simulación tiene que ser del cliente");
        }

        PersonalizacionBotDTO borrador = request.getPersonalizacion() != null
                ? request.getPersonalizacion()
                : personalizacionBotService.obtener(local);

        List<ChatMessage> historial = mensajes.stream()
                .map(m -> m.getRol() == SimulacionBotDTO.Rol.CLIENTE
                        ? ChatMessage.user(m.getTexto())
                        : ChatMessage.assistantText(m.getTexto()))
                .toList();

        // Tope diario por local (ADR-015): cuenta recién acá, con el request ya validado.
        int pruebasHoy = topeSimulacion.registrar(local.getId());

        AgentEngineService.Simulacion simulacion = agentEngineService.simular(local, borrador, historial);

        List<SimulacionBotDTO.Accion> acciones = simulacion.acciones().stream()
                .map(a -> new SimulacionBotDTO.Accion(a.tool(), comoJson(a.argumentosJson()),
                        comoJson(a.resultadoJson()), a.simulada()))
                .toList();

        return ResponseEntity.ok(new SimulacionBotDTO.Response(
                simulacion.respuesta(), acciones, mensajes.size(), SimulacionBotDTO.MAX_MENSAJES,
                pruebasHoy, topeSimulacion.maxPorDia()));
    }

    /** JSON de tools como objeto para el front; si no parsea, el texto tal cual. */
    private Object comoJson(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return objectMapper.readTree(json);
        } catch (Exception e) {
            return json;
        }
    }
}
