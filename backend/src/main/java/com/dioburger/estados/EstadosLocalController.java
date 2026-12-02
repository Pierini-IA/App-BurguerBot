package com.dioburger.estados;

import com.dioburger.model.entity.Local;
import com.dioburger.security.TenantGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/**
 * Estados editables v1 (ADR-017). El local sale de {@link TenantGuard} (ADR-001): los roles de
 * local operan sobre el suyo y SUPERADMIN elige con {@code telefonoLocal}.
 *
 * <ul>
 *   <li>{@code GET /api/local/estados}: flujo efectivo (fases y transiciones). Lo leen todos los
 *       roles del panel: cocina y mostrador arman sus columnas y botones con esto.</li>
 *   <li>{@code PUT /api/local/estados}: guarda nombres, colores, avisos y pasos salteados. Solo
 *       ADMIN y SUPERADMIN (COCINA/MOSTRADOR → 403).</li>
 *   <li>{@code POST /api/local/estados/plantilla}: aplica una plantilla. Solo ADMIN y SUPERADMIN.</li>
 *   <li>{@code GET /api/local/estados/catalogo}: plantillas y rubros. ADMIN y SUPERADMIN.</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/local/estados")
@RequiredArgsConstructor
@Slf4j
public class EstadosLocalController {

    private final TenantGuard tenantGuard;
    private final EstadosLocalService estadosLocalService;

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'COCINA', 'MOSTRADOR', 'SUPERADMIN')")
    public ResponseEntity<EstadosLocalDTO.Flujo> obtener(@RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(estadosLocalService.flujo(local));
    }

    @PutMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<EstadosLocalDTO.Flujo> guardar(@RequestParam(required = false) String telefonoLocal,
                                                         @Valid @RequestBody EstadosLocalDTO.Guardar dto) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        EstadosLocalDTO.Flujo flujo = estadosLocalService.guardar(local, dto);
        log.info("🎨 {} editó los estados de '{}'", tenantGuard.usuarioActual().username(), local.getNombre());
        return ResponseEntity.ok(flujo);
    }

    @PostMapping("/plantilla")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<EstadosLocalDTO.Flujo> aplicarPlantilla(@RequestParam(required = false) String telefonoLocal,
                                                                  @Valid @RequestBody EstadosLocalDTO.AplicarPlantilla dto) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(estadosLocalService.aplicarPlantilla(local, dto.plantilla()));
    }

    @GetMapping("/catalogo")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<EstadosLocalDTO.Catalogo> catalogo() {
        return ResponseEntity.ok(estadosLocalService.catalogo());
    }
}
