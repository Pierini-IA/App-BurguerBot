package com.dioburger.service;

import com.dioburger.mail.EmailsTransaccionales;
import com.dioburger.model.entity.PasswordResetToken;
import com.dioburger.model.entity.Usuario;
import com.dioburger.repository.PasswordResetTokenRepository;
import com.dioburger.repository.UsuarioRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Optional;

/**
 * Recuperar / restablecer contraseña (ADR-011).
 *
 * <ul>
 *   <li>El token son 32 bytes de {@link SecureRandom} en base64url; en la base solo queda su
 *       SHA-256. Quien lea la tabla no puede usar los tokens.</li>
 *   <li>Un solo uso y vencimiento ({@code app.auth.reset.minutos-vigencia}, 30 por defecto).
 *       Pedir uno nuevo invalida los anteriores del usuario.</li>
 *   <li>{@link #solicitar} nunca revela si el email existe: el controller responde igual.</li>
 * </ul>
 */
@Service
@Slf4j
public class PasswordResetService {

    public static final String MENSAJE_TOKEN_INVALIDO =
            "El enlace para restablecer la contraseña no es válido o ya venció. Pedí uno nuevo.";

    private static final SecureRandom RANDOM = new SecureRandom();

    private final UsuarioRepository usuarioRepository;
    private final PasswordResetTokenRepository tokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final EmailsTransaccionales emails;
    private final int minutosVigencia;

    public PasswordResetService(UsuarioRepository usuarioRepository,
                                PasswordResetTokenRepository tokenRepository,
                                PasswordEncoder passwordEncoder,
                                EmailsTransaccionales emails,
                                @Value("${app.auth.reset.minutos-vigencia:30}") int minutosVigencia) {
        this.usuarioRepository = usuarioRepository;
        this.tokenRepository = tokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.emails = emails;
        this.minutosVigencia = minutosVigencia;
    }

    /**
     * Si hay un usuario con ese email, genera un token y le manda el link. Si no, no hace nada
     * (y no lo dice).
     */
    @Transactional
    public void solicitar(String email) {
        if (email == null || email.isBlank()) {
            return;
        }
        Optional<Usuario> usuario = usuarioRepository.findByEmailIgnoreCase(email.trim());
        if (usuario.isEmpty()) {
            log.info("🔑 Recuperar contraseña pedido para un email sin cuenta (no se envía nada)");
            return;
        }
        Usuario u = usuario.get();
        LocalDateTime ahora = LocalDateTime.now();
        tokenRepository.invalidarVigentes(u.getId(), ahora);

        String tokenPlano = generarToken();
        PasswordResetToken token = tokenRepository.save(PasswordResetToken.builder()
                .usuario(u)
                .tokenHash(hash(tokenPlano))
                .creadoEn(ahora)
                .expiraEn(ahora.plusMinutes(minutosVigencia))
                .build());

        // Se encola dentro de esta transacción: el email sale después del commit.
        emails.recuperarPassword(u, tokenPlano, token.getId(), minutosVigencia);
        log.info("🔑 Token de recuperación generado para el usuario {}", u.getUsername());
    }

    /**
     * Cambia la contraseña con un token válido y lo consume.
     *
     * @throws IllegalArgumentException (→ 400) si el token no existe, ya se usó o venció
     */
    @Transactional
    public void restablecer(String tokenPlano, String nuevaPassword) {
        if (tokenPlano == null || tokenPlano.isBlank()) {
            throw new IllegalArgumentException(MENSAJE_TOKEN_INVALIDO);
        }
        PasswordResetToken token = tokenRepository.findByTokenHash(hash(tokenPlano.trim()))
                .orElseThrow(() -> new IllegalArgumentException(MENSAJE_TOKEN_INVALIDO));
        Long usuarioId = token.getUsuario().getId();

        // Consumo atómico: dos requests simultáneos con el mismo token → solo uno pasa.
        if (tokenRepository.consumir(token.getId(), LocalDateTime.now()) != 1) {
            throw new IllegalArgumentException(MENSAJE_TOKEN_INVALIDO);
        }

        Usuario usuario = usuarioRepository.findById(usuarioId)
                .orElseThrow(() -> new IllegalArgumentException(MENSAJE_TOKEN_INVALIDO));
        usuario.setPassword(passwordEncoder.encode(nuevaPassword));
        usuarioRepository.save(usuario);
        log.info("🔑 Contraseña restablecida para el usuario {}", usuario.getUsername());
    }

    static String generarToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static String hash(String tokenPlano) {
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(sha.digest(tokenPlano.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 no disponible", e);
        }
    }
}
