package com.dioburger.salon;

import com.dioburger.controller.BaseController;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Salón: mesas y comandas para el mozo (ADR-019).
 *
 * <p>MOZO, ADMIN y SUPERADMIN. El local se resuelve con {@code TenantGuard}: los roles de local
 * operan sobre el suyo y el SUPERADMIN lo elige con {@code telefonoLocal}. Una mesa de otro
 * local se responde 404.
 *
 * <ul>
 *   <li>GET  /api/salon/mesas — grilla del salón</li>
 *   <li>GET  /api/salon/mesas/{mesaId} — detalle con las comandas abiertas</li>
 *   <li>POST /api/salon/mesas/{mesaId}/comandas — manda ítems a cocina (abre la mesa si está libre)</li>
 *   <li>POST /api/salon/mesas/{mesaId}/comandas/{pedidoId}/entregar — comanda llevada a la mesa</li>
 *   <li>POST /api/salon/mesas/{mesaId}/pedir-cuenta</li>
 *   <li>POST /api/salon/mesas/{mesaId}/comandas/{pedidoId}/cancelar — anula una comanda PENDIENTE (ADR-023)</li>
 *   <li>POST /api/salon/mesas/{mesaId}/cobrar — cierra la cuenta (de una vez o dividida) y libera la mesa</li>
 *   <li>POST /api/salon/mesas/{mesaId}/mover — pasa la cuenta a otra mesa libre</li>
 *   <li>POST /api/salon/mesas/{mesaId}/unir — suma a esta mesa la cuenta de otra mesa abierta (ADR-023)</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/salon")
@RequiredArgsConstructor
@PreAuthorize("hasAnyRole('MOZO', 'ADMIN', 'SUPERADMIN')")
public class SalonController extends BaseController {

    private final SalonService salonService;

    @GetMapping("/mesas")
    public ResponseEntity<List<SalonDTO.Mesa>> listarMesas(@RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(salonService.listarMesas(obtenerLocal(telefonoLocal)));
    }

    @GetMapping("/mesas/{mesaId}")
    public ResponseEntity<SalonDTO.Mesa> detalle(@PathVariable Long mesaId,
                                                 @RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(salonService.detalle(obtenerLocal(telefonoLocal), mesaId));
    }

    @PostMapping("/mesas/{mesaId}/comandas")
    public ResponseEntity<SalonDTO.Mesa> crearComanda(@PathVariable Long mesaId,
                                                      @RequestParam(required = false) String telefonoLocal,
                                                      @RequestBody SalonDTO.NuevaComanda comanda) {
        SalonDTO.Mesa mesa = salonService.crearComanda(obtenerLocal(telefonoLocal), mesaId, comanda,
                tenantGuard.usuarioActual().username());
        return ResponseEntity.status(HttpStatus.CREATED).body(mesa);
    }

    @PostMapping("/mesas/{mesaId}/comandas/{pedidoId}/entregar")
    public ResponseEntity<SalonDTO.Mesa> entregarComanda(@PathVariable Long mesaId, @PathVariable Long pedidoId,
                                                         @RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(salonService.entregarComanda(obtenerLocal(telefonoLocal), mesaId, pedidoId));
    }

    @PostMapping("/mesas/{mesaId}/pedir-cuenta")
    public ResponseEntity<SalonDTO.Mesa> pedirCuenta(@PathVariable Long mesaId,
                                                     @RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(salonService.pedirCuenta(obtenerLocal(telefonoLocal), mesaId));
    }

    @PostMapping("/mesas/{mesaId}/cobrar")
    public ResponseEntity<SalonDTO.Cobro> cobrar(@PathVariable Long mesaId,
                                                 @RequestParam(required = false) String telefonoLocal,
                                                 @RequestBody SalonDTO.Cobrar cobro) {
        return ResponseEntity.ok(salonService.cobrar(obtenerLocal(telefonoLocal), mesaId, cobro,
                tenantGuard.usuarioActual().username()));
    }

    @PostMapping("/mesas/{mesaId}/mover")
    public ResponseEntity<SalonDTO.Mesa> mover(@PathVariable Long mesaId,
                                               @RequestParam(required = false) String telefonoLocal,
                                               @RequestBody SalonDTO.Mover destino) {
        return ResponseEntity.ok(salonService.mover(obtenerLocal(telefonoLocal), mesaId, destino.destinoMesaId()));
    }

    @PostMapping("/mesas/{mesaId}/unir")
    public ResponseEntity<SalonDTO.Mesa> unir(@PathVariable Long mesaId,
                                              @RequestParam(required = false) String telefonoLocal,
                                              @RequestBody SalonDTO.Unir origen) {
        return ResponseEntity.ok(salonService.unir(obtenerLocal(telefonoLocal), mesaId, origen.origenMesaId()));
    }

    @PostMapping("/mesas/{mesaId}/comandas/{pedidoId}/cancelar")
    public ResponseEntity<SalonDTO.Mesa> cancelarComanda(@PathVariable Long mesaId, @PathVariable Long pedidoId,
                                                         @RequestParam(required = false) String telefonoLocal) {
        return ResponseEntity.ok(salonService.cancelarComanda(obtenerLocal(telefonoLocal), mesaId, pedidoId,
                tenantGuard.usuarioActual().username()));
    }
}
