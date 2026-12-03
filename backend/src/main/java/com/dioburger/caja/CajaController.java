package com.dioburger.caja;

import com.dioburger.controller.BaseController;
import com.dioburger.exception.GlobalExceptionHandler.ErrorResponse;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Caja del local (ADR-022): abrir el turno, ingresos/egresos de efectivo y cierre con arqueo.
 *
 * <p>ADMIN y MOSTRADOR del local; SUPERADMIN con {@code telefonoLocal}. El historial y el
 * detalle de una caja por id son solo de gestión (ADMIN y SUPERADMIN). Una caja de otro local
 * se responde 404.
 *
 * <ul>
 *   <li>GET  /api/caja/actual — caja abierta con el resumen en vivo (204 si no hay)</li>
 *   <li>POST /api/caja/abrir — {@code {montoInicial}} → 201 (409 si ya hay una abierta)</li>
 *   <li>POST /api/caja/movimientos — {@code {tipo, monto, concepto}} → 201 (409 sin caja abierta)</li>
 *   <li>POST /api/caja/cerrar — {@code {efectivoContado, observaciones?}} → 200 con el resumen final</li>
 *   <li>GET  /api/caja/historial?desde&hasta — cajas cerradas, la más nueva primero</li>
 *   <li>GET  /api/caja/{id} — detalle con movimientos</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/caja")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("hasAnyRole('ADMIN', 'MOSTRADOR', 'SUPERADMIN')")
public class CajaController extends BaseController {

    private final CajaService cajaService;

    @GetMapping("/actual")
    public ResponseEntity<CajaDTO.Detalle> actual(@RequestParam(required = false) String telefonoLocal) {
        return cajaService.actual(obtenerLocal(telefonoLocal))
                .map(ResponseEntity::ok)
                .orElseGet(() -> ResponseEntity.noContent().<CajaDTO.Detalle>build());
    }

    @PostMapping("/abrir")
    public ResponseEntity<CajaDTO.Detalle> abrir(@RequestParam(required = false) String telefonoLocal,
                                                 @RequestBody CajaDTO.Abrir pedido) {
        CajaDTO.Detalle caja = cajaService.abrir(obtenerLocal(telefonoLocal), pedido,
                tenantGuard.usuarioActual().username());
        return ResponseEntity.status(HttpStatus.CREATED).body(caja);
    }

    @PostMapping("/movimientos")
    public ResponseEntity<CajaDTO.Detalle> registrarMovimiento(@RequestParam(required = false) String telefonoLocal,
                                                               @RequestBody CajaDTO.NuevoMovimiento movimiento) {
        CajaDTO.Detalle caja = cajaService.registrarMovimiento(obtenerLocal(telefonoLocal), movimiento,
                tenantGuard.usuarioActual().username());
        return ResponseEntity.status(HttpStatus.CREATED).body(caja);
    }

    @PostMapping("/cerrar")
    public ResponseEntity<CajaDTO.Detalle> cerrar(@RequestParam(required = false) String telefonoLocal,
                                                  @RequestBody CajaDTO.Cerrar cierre) {
        return ResponseEntity.ok(cajaService.cerrar(obtenerLocal(telefonoLocal), cierre,
                tenantGuard.usuarioActual().username()));
    }

    @GetMapping("/historial")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<List<CajaDTO.Detalle>> historial(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate desde,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate hasta) {
        return ResponseEntity.ok(cajaService.historial(obtenerLocal(telefonoLocal), desde, hasta));
    }

    @GetMapping("/{id:\\d+}")
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<CajaDTO.Detalle> detalle(@PathVariable Long id,
                                                   @RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(cajaService.detalle(obtenerLocal(telefonoLocal), id));
    }

    /** Estado de caja que no admite la operación: 409, con el mismo formato que el handler global. */
    @ExceptionHandler(CajaEstadoInvalidoException.class)
    public ResponseEntity<ErrorResponse> handleEstadoInvalido(CajaEstadoInvalidoException ex) {
        log.warn("⚠️ Caja: {}", ex.getMessage());
        return ResponseEntity.status(HttpStatus.CONFLICT).body(ErrorResponse.builder()
                .timestamp(LocalDateTime.now())
                .status(HttpStatus.CONFLICT.value())
                .error("Estado De Caja Inválido")
                .message(ex.getMessage())
                .build());
    }
}
