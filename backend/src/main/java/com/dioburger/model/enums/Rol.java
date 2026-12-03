package com.dioburger.model.enums;

/**
 * Enum que representa los roles de usuario en el sistema.
 * Define los niveles de acceso y permisos.
 * 
 * @author Dio Burger Team
 * @version 1.1.0
 */
public enum Rol {
    /**
     * Super Administrador con acceso global al sistema.
     * Puede crear y gestionar locales. No está asociado a un local específico.
     */
    ROLE_SUPERADMIN,
    
    /**
     * Administrador del local con acceso completo.
     */
    ROLE_ADMIN,
    
    /**
     * Personal de cocina: ve pedidos activos y los pasa a "en preparación" / "listo".
     */
    ROLE_COCINA,

    /**
     * Personal de mostrador: imprime comandas y pasa pedidos a "en camino" / "entregado".
     * Ver docs/DECISIONS.md (ADR-004).
     */
    ROLE_MOSTRADOR,

    /**
     * Mozo: toma pedidos en las mesas del salón ({@code /api/salon/**}). No entra al panel de
     * administración. Ver docs/DECISIONS.md (ADR-019).
     */
    ROLE_MOZO
}
