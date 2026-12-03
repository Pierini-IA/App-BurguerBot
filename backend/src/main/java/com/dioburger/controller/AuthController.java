package com.dioburger.controller;

import com.dioburger.model.dto.JwtResponseDTO;
import com.dioburger.model.dto.LoginDTO;
import com.dioburger.model.dto.RecuperarPasswordDTO;
import com.dioburger.model.dto.RestablecerPasswordDTO;
import com.dioburger.salon.PersonalDTO;
import com.dioburger.salon.PersonalService;
import com.dioburger.security.DispositivoPinService;
import com.dioburger.security.LoginAttemptService;
import com.dioburger.security.PinAttemptService;
import com.dioburger.security.RecuperacionRateLimiter;
import com.dioburger.service.AuthService;
import com.dioburger.service.PasswordResetService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.web.bind.annotation.*;

/**
 * Controlador REST para autenticación.
 * Proporciona endpoints para login con JWT.
 * 
 * @author Dio Burger Team
 * @version 1.0
 */
@RestController
@RequestMapping("/api/auth")
@RequiredArgsConstructor
@Slf4j
public class AuthController {

    private final AuthService authService;
    private final LoginAttemptService loginAttemptService;
    private final PasswordResetService passwordResetService;
    private final RecuperacionRateLimiter recuperacionRateLimiter;
    private final PersonalService personalService;
    private final PinAttemptService pinAttemptService;
    private final DispositivoPinService dispositivoPinService;

    /** Respuesta de un PIN rechazado: la misma exista o no el local o el PIN (ADR-023). */
    static final String MENSAJE_PIN_INCORRECTO = "PIN incorrecto";
    /** Este dispositivo (o esta IP) se pasó de intentos: los demás del local siguen entrando. */
    static final String MENSAJE_PIN_BLOQUEADO =
            "Demasiados intentos con PIN en este dispositivo. Esperá 10 minutos o entrá con usuario y contraseña.";
    /** Freno global del local: espera corta y creciente (no dice nada de qué PIN existe). */
    static final String MENSAJE_PIN_FRENADO =
            "Hubo demasiados intentos con PIN en este local. Esperá unos minutos o entrá con usuario y contraseña.";

    /** Respuesta de /recuperar: idéntica exista o no la cuenta (no revela emails registrados). */
    static final String MENSAJE_RECUPERAR =
            "Si el email corresponde a una cuenta, te enviamos un enlace para restablecer la contraseña.";

    /**
     * Endpoint para autenticar usuarios y obtener un token JWT.
     * 
     * Endpoint: POST /api/auth/login
     * 
     * @param loginDTO Credenciales del usuario
     * @return JwtResponseDTO con el token y datos del usuario
     * 
     * @apiNote Ejemplo de uso:
     * POST /api/auth/login
     * 
     * Request:
     * {
     *   "username": "admin",
     *   "password": "password123"
     * }
     * 
     * Response exitosa (200 OK):
     * {
     *   "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
     *   "type": "Bearer",
     *   "username": "admin",
     *   "rol": "ROLE_ADMIN",
     *   "telefonoLocal": "+5491187654321"
     * }
     * 
     * Response fallida (401 Unauthorized):
     * {
     *   "timestamp": "2025-10-21T10:30:00",
     *   "status": 401,
     *   "error": "Unauthorized",
     *   "message": "Credenciales inválidas"
     * }
     */
    @PostMapping("/login")
    public ResponseEntity<?> login(@Valid @RequestBody LoginDTO loginDTO, HttpServletRequest request) {
        log.info("🔐 Petición de login recibida para usuario: {}", loginDTO.getUsername());

        // getRemoteAddr y no X-Forwarded-For: ese header lo controla el cliente y permitiría
        // esquivar el límite rotándolo.
        String ip = request.getRemoteAddr();
        if (loginAttemptService.estaBloqueado(loginDTO.getUsername(), ip)) {
            log.warn("🚫 Login bloqueado por demasiados intentos: {}", loginDTO.getUsername());
            return ResponseEntity.status(429).body(
                    new ErrorResponse("Demasiados intentos fallidos. Probá de nuevo en unos minutos."));
        }

        try {
            JwtResponseDTO response = authService.login(loginDTO);
            loginAttemptService.registrarExito(loginDTO.getUsername(), ip);
            // Vincula el dispositivo para el ingreso con PIN (ADR-023): token firmado por local.
            response.setDispositivo(dispositivoPinService.emitir(response.getTelefonoLocal()));

            log.info("✅ Login exitoso para usuario: {}", loginDTO.getUsername());

            return ResponseEntity.ok(response);

        } catch (BadCredentialsException e) {
            loginAttemptService.registrarFallo(loginDTO.getUsername(), ip);
            log.warn("❌ Login fallido para usuario: {} - {}", 
                    loginDTO.getUsername(), e.getMessage());

            return ResponseEntity.status(401).body(
                    new ErrorResponse("Credenciales inválidas")
            );
        } catch (Exception e) {
            log.error("❌ Error inesperado durante login: {}", e.getMessage(), e);

            return ResponseEntity.status(500).body(
                    new ErrorResponse("Error interno del servidor")
            );
        }
    }

    /**
     * Ingreso rápido del mozo o del mostrador con el PIN que le definió el admin (ADR-023).
     *
     * <p>Request: {@code {"telefonoLocal": "+5491187654321", "pin": "1234"}}. Responde lo mismo
     * que {@code /login}, más un token de dispositivo nuevo. PIN incorrecto, local inexistente o
     * formato inválido → 401 con el mismo mensaje.
     *
     * <p>Límite ({@link PinAttemptService}): los fallos se cuentan por origen (el dispositivo si
     * manda un token válido para ese local; si no, la IP) → 5 en 10 minutos bloquean solo ese
     * origen 10 minutos. Además hay un freno global por local, separado entre orígenes sin
     * vincular y dispositivos vinculados, con espera corta y creciente. Ambos → 429 con
     * {@code Retry-After}; el login normal sigue andando.
     */
    @PostMapping("/pin")
    public ResponseEntity<?> loginConPin(@RequestBody PersonalDTO.IngresoPin ingreso, HttpServletRequest request) {
        String telefonoLocal = ingreso != null ? ingreso.telefonoLocal() : null;
        String tokenDispositivo = ingreso != null ? ingreso.dispositivo() : null;
        // getRemoteAddr como en /login: en prod Tomcat ya resuelve X-Forwarded-For del proxy
        // (forward-headers-strategy: native) y el cliente no puede rotarlo a mano.
        PinAttemptService.Origen origen = dispositivoPinService.verificar(tokenDispositivo, telefonoLocal)
                .map(PinAttemptService.Origen::dispositivo)
                .orElseGet(() -> PinAttemptService.Origen.ip(request.getRemoteAddr()));

        PinAttemptService.Bloqueo bloqueo = pinAttemptService.bloqueoVigente(telefonoLocal, origen);
        if (bloqueo != null) {
            log.warn("🚫 Ingreso con PIN rechazado ({}): local {}, origen {}", bloqueo.motivo(), telefonoLocal,
                    origen.vinculado() ? "dispositivo vinculado" : "sin vincular");
            return respuestaBloqueo(bloqueo);
        }
        try {
            JwtResponseDTO response = personalService.ingresarConPin(telefonoLocal, ingreso != null ? ingreso.pin() : null);
            pinAttemptService.registrarExito(telefonoLocal, origen);
            response.setDispositivo(dispositivoPinService.emitir(response.getTelefonoLocal()));
            return ResponseEntity.ok(response);
        } catch (BadCredentialsException e) {
            pinAttemptService.registrarFallo(telefonoLocal, origen);
            log.warn("❌ PIN incorrecto para el local {} ({})", telefonoLocal,
                    origen.vinculado() ? "dispositivo vinculado" : "sin vincular");
            PinAttemptService.Bloqueo ahora = pinAttemptService.bloqueoVigente(telefonoLocal, origen);
            if (ahora != null) {
                return respuestaBloqueo(ahora);
            }
            return ResponseEntity.status(401).body(new ErrorResponse(MENSAJE_PIN_INCORRECTO));
        }
    }

    /** 429 con el mensaje del motivo y {@code Retry-After} en segundos (redondeado hacia arriba). */
    private ResponseEntity<?> respuestaBloqueo(PinAttemptService.Bloqueo bloqueo) {
        long segundos = Math.max(1, (bloqueo.restante().toMillis() + 999) / 1000);
        String mensaje = bloqueo.motivo() == PinAttemptService.Motivo.ORIGEN ? MENSAJE_PIN_BLOQUEADO : MENSAJE_PIN_FRENADO;
        return ResponseEntity.status(429)
                .header("Retry-After", String.valueOf(segundos))
                .body(new ErrorResponse(mensaje));
    }

    /**
     * Pide un link para restablecer la contraseña.
     *
     * <p>Responde siempre 200 con el mismo mensaje, exista o no el email (ADR-011). Límite de
     * pedidos por (email, IP) y por IP → 429.
     */
    @PostMapping("/recuperar")
    public ResponseEntity<?> recuperar(@Valid @RequestBody RecuperarPasswordDTO dto, HttpServletRequest request) {
        if (recuperacionRateLimiter.registrarYVerificarBloqueo(dto.getEmail(), request.getRemoteAddr())) {
            return ResponseEntity.status(429).body(
                    new ErrorResponse("Demasiados pedidos. Probá de nuevo en unos minutos."));
        }
        try {
            passwordResetService.solicitar(dto.getEmail());
        } catch (Exception e) {
            // Ni un error interno puede cambiar la respuesta: revelaría que la cuenta existe.
            log.error("❌ Error al procesar recuperar contraseña: {}", e.getMessage(), e);
        }
        return ResponseEntity.ok(new MensajeResponse(MENSAJE_RECUPERAR));
    }

    /**
     * Cambia la contraseña con el token del email. Token inexistente, usado o vencido → 400.
     */
    @PostMapping("/restablecer")
    public ResponseEntity<?> restablecer(@Valid @RequestBody RestablecerPasswordDTO dto, HttpServletRequest request) {
        if (recuperacionRateLimiter.registrarYVerificarBloqueo("restablecer", request.getRemoteAddr())) {
            return ResponseEntity.status(429).body(
                    new ErrorResponse("Demasiados intentos. Probá de nuevo en unos minutos."));
        }
        passwordResetService.restablecer(dto.getToken(), dto.getPassword());
        return ResponseEntity.ok(new MensajeResponse("Contraseña actualizada. Ya podés ingresar."));
    }

    /**
     * Clase interna para respuestas de error.
     */
    private record ErrorResponse(String message) {}

    /** Respuesta OK con un mensaje para mostrar. */
    private record MensajeResponse(String message) {}
}
