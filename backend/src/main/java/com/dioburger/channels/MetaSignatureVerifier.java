package com.dioburger.channels;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;

/**
 * Verifica el header {@code X-Hub-Signature-256} que Meta manda en cada webhook:
 * {@code sha256=<HMAC-SHA256 del body crudo con el App Secret>}.
 *
 * <p>Sin {@code META_APP_SECRET} configurado se rechaza todo, salvo que
 * {@code META_VERIFY_SIGNATURE=false} (solo para desarrollo local).
 */
@Component
@Slf4j
public class MetaSignatureVerifier {

    public static final String PREFIJO = "sha256=";

    private final byte[] appSecret;
    private final boolean verificar;

    public MetaSignatureVerifier(
            @Value("${app.meta.app-secret:}") String appSecret,
            @Value("${app.meta.verify-signature:true}") boolean verificar) {
        this.appSecret = appSecret == null || appSecret.isBlank() ? null : appSecret.getBytes(StandardCharsets.UTF_8);
        this.verificar = verificar;
        if (!verificar) {
            log.warn("⚠️ Verificación de firma de Meta DESACTIVADA (META_VERIFY_SIGNATURE=false). Solo para desarrollo.");
        } else if (this.appSecret == null) {
            log.warn("META_APP_SECRET no configurado: se van a rechazar todos los webhooks de Meta");
        }
    }

    public boolean esValida(byte[] body, String header) {
        if (!verificar) {
            return true;
        }
        if (appSecret == null || header == null || !header.startsWith(PREFIJO) || body == null) {
            return false;
        }
        byte[] recibida;
        try {
            recibida = HexFormat.of().parseHex(header.substring(PREFIJO.length()));
        } catch (IllegalArgumentException e) {
            return false;
        }
        return MessageDigest.isEqual(firmar(body), recibida);
    }

    public byte[] firmar(byte[] body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(appSecret, "HmacSHA256"));
            return mac.doFinal(body);
        } catch (Exception e) {
            throw new IllegalStateException("No se pudo calcular HMAC-SHA256", e);
        }
    }
}
