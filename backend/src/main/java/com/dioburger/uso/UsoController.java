package com.dioburger.uso;

import com.dioburger.model.entity.Local;
import com.dioburger.security.TenantGuard;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * Uso del canal de chat por local y por mes (ADR-020). Solo mide y muestra: no cobra ni limita.
 *
 * <ul>
 *   <li>{@code GET /api/local/uso}: ADMIN de su local; SUPERADMIN elige con {@code telefonoLocal}
 *       ({@link TenantGuard}, ADR-001). COCINA, MOSTRADOR y MOZO → 403.</li>
 *   <li>{@code GET /api/superadmin/uso}: un local por fila, solo SUPERADMIN.</li>
 * </ul>
 *
 * <p>No pide {@code BOT_WHATSAPP} en el plan: un local que bajó de plan tiene que poder ver lo que
 * usó antes. El panel muestra la pantalla solo a quien tiene el bot.</p>
 */
@RestController
@RequiredArgsConstructor
@Tag(name = "Uso", description = "Medición de conversaciones y pedidos del canal de chat")
public class UsoController {

    private final TenantGuard tenantGuard;
    private final UsoService usoService;

    @GetMapping("/api/local/uso")
    @PreAuthorize("hasRole('ADMIN') or hasRole('SUPERADMIN')")
    @Operation(summary = "Uso del canal del local en un mes",
            description = "Conversaciones (ventanas de 24 h en las que escribió el cliente), mensajes, pedidos y "
                    + "reservas del bot, con el mes anterior y la serie diaria. Mes YYYY-MM; por defecto, el actual.")
    public ResponseEntity<UsoDTO.Resumen> delLocal(
            @Parameter(description = "Mes YYYY-MM", example = "2026-12")
            @RequestParam(required = false) String mes,
            @Parameter(description = "Teléfono del local (solo SUPERADMIN)")
            @RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(usoService.resumen(local, UsoService.parsearMes(mes)));
    }

    @GetMapping("/api/superadmin/uso")
    @PreAuthorize("hasRole('SUPERADMIN')")
    @Operation(summary = "Uso del canal por local en un mes",
            description = "Un local por fila con los totales del mes, de más a menos conversaciones.")
    public ResponseEntity<UsoDTO.PorLocal> porLocal(
            @Parameter(description = "Mes YYYY-MM", example = "2026-12")
            @RequestParam(required = false) String mes) {
        return ResponseEntity.ok(usoService.porLocal(UsoService.parsearMes(mes)));
    }
}
