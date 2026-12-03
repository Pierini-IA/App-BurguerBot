package com.dioburger.security;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * Token del dispositivo vinculado para el ingreso con PIN (ADR-023).
 *
 * <p>Cuando alguien del local entra (con usuario y contraseña o con PIN), el servidor le da al
 * dispositivo un token {@code <id>.<firma>}: un id al azar y un HMAC-SHA256 de ese id junto con
 * el teléfono del local. El front lo guarda con el local vinculado y lo manda en cada
 * {@code POST /api/auth/pin}. Sirve para que el límite de intentos se cuente por dispositivo
 * ({@link PinAttemptService}): sin la clave del servidor no se puede fabricar uno, así que un
 * atacante externo cae siempre en el carril "sin vincular" y no puede bloquear a los
 * dispositivos del salón.
 *
 * <p>No es una credencial: no da acceso a nada, solo identifica el origen de los intentos. No
 * hay que guardarlo en la base (sin migración); la clave sale de la del JWT, separada por
 * dominio para que una firma no sirva en el otro lado.
 */
@Service
public class DispositivoPinService {

    private static final String ALGORITMO = "HmacSHA256";
    /** id de 16 bytes y firma de 32, en base64url sin relleno. */
    private static final Pattern FORMATO = Pattern.compile("^[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}$");

    private final SecretKeySpec clave;
    private final SecureRandom random = new SecureRandom();

    public DispositivoPinService(@Value("${spring.security.jwt.secret}") String secretoJwt) {
        try {
            Mac mac = Mac.getInstance(ALGORITMO);
            mac.init(new SecretKeySpec(secretoJwt.getBytes(StandardCharsets.UTF_8), ALGORITMO));
            byte[] derivada = mac.doFinal("platto-pin-dispositivo-v1".getBytes(StandardCharsets.UTF_8));
            this.clave = new SecretKeySpec(derivada, ALGORITMO);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("No se pudo inicializar la firma de dispositivos", e);
        }
    }

    /** Token nuevo para un dispositivo de ese local, o {@code null} sin local (SUPERADMIN). */
    public String emitir(String telefonoLocal) {
        if (telefonoLocal == null || telefonoLocal.isBlank()) {
            return null;
        }
        byte[] bytes = new byte[16];
        random.nextBytes(bytes);
        String id = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        return id + "." + firmar(id, telefonoLocal);
    }

    /**
     * Verifica el token contra el local del intento.
     *
     * @return el id del dispositivo si la firma es válida para ese local; vacío si falta, está mal
     *         formado o es de otro local
     */
    public Optional<String> verificar(String token, String telefonoLocal) {
        if (token == null || telefonoLocal == null || telefonoLocal.isBlank() || !FORMATO.matcher(token).matches()) {
            return Optional.empty();
        }
        int punto = token.indexOf('.');
        String id = token.substring(0, punto);
        byte[] esperada = firmar(id, telefonoLocal).getBytes(StandardCharsets.US_ASCII);
        byte[] recibida = token.substring(punto + 1).getBytes(StandardCharsets.US_ASCII);
        return MessageDigest.isEqual(esperada, recibida) ? Optional.of(id) : Optional.empty();
    }

    private String firmar(String id, String telefonoLocal) {
        try {
            Mac mac = Mac.getInstance(ALGORITMO);
            mac.init(clave);
            String mensaje = PinAttemptService.normalizarLocal(telefonoLocal) + "|" + id;
            return Base64.getUrlEncoder().withoutPadding()
                    .encodeToString(mac.doFinal(mensaje.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("No se pudo firmar el dispositivo", e);
        }
    }
}
