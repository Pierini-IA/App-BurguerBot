package com.dioburger.security;

import com.dioburger.exception.NotFoundException;
import com.dioburger.model.entity.Local;
import com.dioburger.repository.LocalRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

/**
 * Punto único de aislamiento multi-tenant para los endpoints del panel.
 *
 * <p>Reglas (ver docs/DECISIONS.md, ADR-001):
 * <ul>
 *   <li>ADMIN / COCINA / MOSTRADOR / MOZO operan SIEMPRE sobre su propio local. El parámetro
 *       {@code telefonoLocal} que manda el front se tolera solo si coincide; si apunta a
 *       otro local → 403.</li>
 *   <li>SUPERADMIN elige el local por {@code telefonoLocal} (obligatorio).</li>
 *   <li>Un recurso buscado por id que pertenece a otro local se responde como 404, para
 *       no revelar que existe.</li>
 * </ul>
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TenantGuard {

    private final LocalRepository localRepository;

    /** Usuario autenticado actual. */
    public UsuarioPrincipal usuarioActual() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !(auth.getPrincipal() instanceof UsuarioPrincipal principal)) {
            throw new AccessDeniedException("No autenticado");
        }
        return principal;
    }

    /**
     * Resuelve el local sobre el que opera el request.
     *
     * @param telefonoSolicitado teléfono que mandó el cliente (puede ser null para roles de local)
     */
    public Local resolverLocal(String telefonoSolicitado) {
        UsuarioPrincipal usuario = usuarioActual();

        if (usuario.esSuperadmin()) {
            if (telefonoSolicitado == null || telefonoSolicitado.isBlank()) {
                throw new IllegalArgumentException("El superadmin debe indicar telefonoLocal");
            }
            return localRepository.findByTelefono(telefonoSolicitado)
                    .orElseThrow(() -> new NotFoundException("Local no encontrado con teléfono: " + telefonoSolicitado));
        }

        if (usuario.localId() == null) {
            throw new AccessDeniedException("El usuario no tiene un local asignado");
        }

        Local propio = localRepository.findById(usuario.localId())
                .orElseThrow(() -> new AccessDeniedException("El local del usuario ya no existe"));

        if (telefonoSolicitado != null && !telefonoSolicitado.isBlank()
                && !telefonoSolicitado.equals(propio.getTelefono())) {
            log.warn("🚫 Intento cross-tenant: usuario {} (local {}) pidió el local {}",
                    usuario.username(), propio.getTelefono(), telefonoSolicitado);
            throw new AccessDeniedException("No tenés acceso a ese local");
        }
        return propio;
    }

    /**
     * Verifica que un recurso pertenezca al local del usuario. Si no, responde 404.
     *
     * @param localDelRecurso local dueño del recurso (puede ser null en datos corruptos → 404)
     * @param descripcion     texto para el mensaje de error (ej. "Producto 12")
     */
    public void verificarPertenencia(Local localDelRecurso, String descripcion) {
        UsuarioPrincipal usuario = usuarioActual();
        if (usuario.esSuperadmin()) {
            return;
        }
        if (localDelRecurso == null || !localDelRecurso.getId().equals(usuario.localId())) {
            if (localDelRecurso != null) {
                log.warn("🚫 Intento cross-tenant: usuario {} (local {}) accedió a {} del local {}",
                        usuario.username(), usuario.localId(), descripcion, localDelRecurso.getId());
            }
            throw new NotFoundException(descripcion + " no encontrado");
        }
    }
}
