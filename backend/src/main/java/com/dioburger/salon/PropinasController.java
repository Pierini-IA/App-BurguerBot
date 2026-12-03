package com.dioburger.salon;

import com.dioburger.controller.BaseController;
import com.dioburger.model.enums.Feature;
import com.dioburger.security.RequiresFeature;
import lombok.RequiredArgsConstructor;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

/**
 * Propinas del salón en los reportes (ADR-023). Mismo acceso y mismo plan que el resto de
 * {@code /api/reportes}: ADMIN o SUPERADMIN y la feature REPORTES_AVANZADOS (si no, 402).
 *
 * <p>GET /api/reportes/propinas?desde=2026-12-01&amp;hasta=2026-12-31
 */
@RestController
@RequestMapping("/api/reportes")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
public class PropinasController extends BaseController {

    private final PropinasService propinasService;

    @GetMapping("/propinas")
    @RequiresFeature(Feature.REPORTES_AVANZADOS)
    public ResponseEntity<PropinasService.ReportePropinas> propinas(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta) {
        // El plan ya lo validó @RequiresFeature; acá se fija el local del tenant (ADR-001).
        return ResponseEntity.ok(propinasService.reporte(obtenerLocal(telefonoLocal), desde, hasta));
    }
}
