package com.dioburger.security;

import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.Feature;
import com.dioburger.service.LocalService;
import com.dioburger.service.PlanService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.aspectj.lang.reflect.MethodSignature;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import java.lang.reflect.Method;

/**
 * Aspecto AOP para validar acceso a features según el plan de suscripción.
 * Intercepta métodos anotados con @RequiresFeature y valida que el local
 * tenga acceso a la funcionalidad requerida según su plan.
 * 
 * Implementa validación declarativa siguiendo principios SOLID:
 * - Single Responsibility: Solo valida permisos de features
 * - Open/Closed: Extensible sin modificar código existente
 * - Dependency Inversion: Depende de abstracción (PlanService)
 * 
 * @author Dio Burger Team
 * @version 2.2.0
 * @since 2025
 */
@Aspect
@Component
@RequiredArgsConstructor
@Slf4j
public class PlanValidationAspect {

    private final PlanService planService;
    private final TenantGuard tenantGuard;
    private final LocalService localService;

    /**
     * Intercepta la ejecución de métodos anotados con @RequiresFeature.
     * Valida que el local tenga acceso a la feature antes de ejecutar el método.
     * 
     * Flujo de validación:
     * 1. Extrae la anotación @RequiresFeature del método
     * 2. Resuelve el local (argumento Local o telefonoLocal, ver resolverLocal)
     * 3. Valida con PlanService que el local tenga acceso
     * 4. Si no tiene acceso, lanza FeatureNotAvailableException (HTTP 402)
     * 5. Si tiene acceso, ejecuta el método normalmente
     * 
     * @param joinPoint Punto de unión del método interceptado
     * @return Resultado de la ejecución del método
     * @throws Throwable Si hay error en la ejecución o validación
     */
    @Around("@annotation(com.dioburger.security.RequiresFeature)")
    public Object validateFeatureAccess(ProceedingJoinPoint joinPoint) throws Throwable {
        MethodSignature signature = (MethodSignature) joinPoint.getSignature();
        Method method = signature.getMethod();
        
        // Obtener la anotación @RequiresFeature
        RequiresFeature requiresFeature = method.getAnnotation(RequiresFeature.class);
        Feature requiredFeature = requiresFeature.value();
        String customMessage = requiresFeature.message();

        log.debug("Validando acceso a feature: {} en método: {}", 
            requiredFeature, 
            method.getName()
        );

            Local local = resolverLocal(joinPoint, signature);

        // Validar acceso a la feature
        if (customMessage != null && !customMessage.isEmpty()) {
            planService.validarAccesoFeature(local, requiredFeature, customMessage);
        } else {
            planService.validarAccesoFeature(local, requiredFeature);
        }

        log.debug("Acceso validado exitosamente. Local: {}, Plan: {}, Feature: {}", 
            local.getNombre(), 
            local.getPlanSuscripcion(),
            requiredFeature
        );

        // Si la validación pasa, ejecutar el método
        return joinPoint.proceed();
    }

    /**
     * Resuelve el local sobre el que se valida el plan:
     * <ol>
     *   <li>un argumento de tipo {@link Local}, si el método lo recibe;</li>
     *   <li>si no, el argumento {@code telefonoLocal}: con usuario autenticado se resuelve con
     *       {@link TenantGuard} (mismas reglas que el controller, ADR-001); sin usuario (API del
     *       bot, protegida por API key) se busca el local por teléfono.</li>
     * </ol>
     * Si el método no tiene ninguno de los dos es un error de programación.
     */
    private Local resolverLocal(ProceedingJoinPoint joinPoint, MethodSignature signature) {
        Object[] args = joinPoint.getArgs();
        for (Object arg : args) {
            if (arg instanceof Local local) {
                return local;
            }
        }

        String[] nombres = signature.getParameterNames();
        if (nombres != null) {
            for (int i = 0; i < nombres.length; i++) {
                if ("telefonoLocal".equals(nombres[i])) {
                    String telefono = (String) args[i];
                    if (hayUsuarioAutenticado()) {
                        return tenantGuard.resolverLocal(telefono);
                    }
                    if (telefono == null || telefono.isBlank()) {
                        throw new IllegalArgumentException("Falta telefonoLocal");
                    }
                    return localService.buscarPorTelefono(telefono);
                }
            }
        }

        throw new IllegalStateException(
                "Los métodos con @RequiresFeature deben recibir un Local o un parámetro 'telefonoLocal'. Método: "
                        + signature.getMethod().getName());
    }

    private static boolean hayUsuarioAutenticado() {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        return auth != null && auth.getPrincipal() instanceof UsuarioPrincipal;
    }
}
