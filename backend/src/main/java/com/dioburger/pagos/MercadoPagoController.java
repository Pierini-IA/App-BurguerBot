package com.dioburger.pagos;

import com.dioburger.model.entity.Local;
import com.dioburger.security.TenantGuard;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

/**
 * Conexión del local con Mercado Pago (ADR-021). Solo ADMIN y SUPERADMIN (este con
 * {@code telefonoLocal}); el resto de los roles recibe 403. El access token nunca sale en la
 * respuesta: solo {@code conectado}, {@code activo}, {@code tokenUltimos4} y
 * {@code webhookSecretConfigurado}.
 *
 * <ul>
 *   <li>{@code GET /api/local/mercado-pago}: estado de la conexión.</li>
 *   <li>{@code GET /api/local/mercado-pago/disponible}: solo {@code activo}; también para
 *       MOSTRADOR, que carga pedidos a mano.</li>
 *   <li>{@code PUT /api/local/mercado-pago}: conecta o edita ({@code accessToken},
 *       {@code webhookSecret}, {@code activo}; vacío = no cambiar).</li>
 *   <li>{@code DELETE /api/local/mercado-pago}: desconecta (borra token y secreto).</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/local/mercado-pago")
@RequiredArgsConstructor
@Slf4j
public class MercadoPagoController {

    private final TenantGuard tenantGuard;
    private final MercadoPagoService mercadoPagoService;

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<MercadoPagoDTO.Conexion> obtener(@RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(mercadoPagoService.conexion(local));
    }

    /**
     * ¿El local puede cobrar con Mercado Pago? Para el alta manual de pedidos, que también usa
     * el MOSTRADOR: devuelve solo {@code activo}, sin datos de la cuenta.
     */
    @GetMapping("/disponible")
    @PreAuthorize("hasAnyRole('ADMIN', 'MOSTRADOR', 'SUPERADMIN')")
    public ResponseEntity<MercadoPagoDTO.Disponibilidad> disponible(@RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        return ResponseEntity.ok(new MercadoPagoDTO.Disponibilidad(mercadoPagoService.estaActivo(local)));
    }

    @PutMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<MercadoPagoDTO.Conexion> guardar(@RequestParam(required = false) String telefonoLocal,
                                                           @Valid @RequestBody MercadoPagoDTO.Guardar dto) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        MercadoPagoDTO.Conexion conexion = mercadoPagoService.guardar(local, dto);
        log.info("💳 {} actualizó la conexión con Mercado Pago de '{}' (activo={})",
                tenantGuard.usuarioActual().username(), local.getNombre(), conexion.activo());
        return ResponseEntity.ok(conexion);
    }

    @DeleteMapping
    @PreAuthorize("hasAnyRole('ADMIN', 'SUPERADMIN')")
    public ResponseEntity<MercadoPagoDTO.Conexion> desconectar(@RequestParam(required = false) String telefonoLocal) {
        Local local = tenantGuard.resolverLocal(telefonoLocal);
        MercadoPagoDTO.Conexion conexion = mercadoPagoService.desconectar(local);
        log.info("💳 {} desconectó Mercado Pago de '{}'", tenantGuard.usuarioActual().username(), local.getNombre());
        return ResponseEntity.ok(conexion);
    }
}
