package com.dioburger.controller;

import com.dioburger.model.dto.JwtResponseDTO;
import com.dioburger.model.dto.LoginDTO;
import com.dioburger.model.dto.RecuperarPasswordDTO;
import com.dioburger.model.dto.RestablecerPasswordDTO;
import com.dioburger.security.LoginAttemptService;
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
