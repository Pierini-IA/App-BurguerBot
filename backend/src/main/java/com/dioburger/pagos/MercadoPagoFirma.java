package com.dioburger.pagos;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Locale;

/**
 * Firma {@code x-signature} de los webhooks de Mercado Pago (ADR-021).
 *
 * <p>Formato del header: {@code ts=1704908010,v1=618c85345248dd820d5fd456117c2ab2ef8eda45a0282ff693eac24131a5e839}.
 * Mercado Pago firma con HMAC-SHA256 (clave = la "clave secreta" del webhook del local) este
 * manifest:</p>
 *
 * <pre>id:[data.id];request-id:[x-request-id];ts:[ts];</pre>
 *
 * <ul>
 *   <li>{@code data.id} sale del query param {@code data.id} de la URL notificada; si es
 *       alfanumérico va en minúsculas.</li>
 *   <li>{@code x-request-id} es el header del mismo nombre.</li>
 *   <li>Si falta alguno de los dos, esa parte del manifest no se escribe.</li>
 * </ul>
 *
 * <p>El resultado se compara en hex con {@code v1}, en tiempo constante.</p>
 */
public final class MercadoPagoFirma {

    private MercadoPagoFirma() {
    }

    /**
     * @param xSignature header {@code x-signature}
     * @param xRequestId header {@code x-request-id} (puede faltar)
     * @param dataId     query param {@code data.id} (puede faltar)
     * @param secreto    clave secreta del webhook del local
     * @return true si la firma coincide
     */
    public static boolean esValida(String xSignature, String xRequestId, String dataId, String secreto) {
        if (xSignature == null || xSignature.isBlank() || secreto == null || secreto.isBlank()) {
            return false;
        }
        String ts = null;
        String v1 = null;
        for (String parte : xSignature.split(",")) {
            String[] kv = parte.split("=", 2);
            if (kv.length != 2) {
                continue;
            }
            String clave = kv[0].trim();
            String valor = kv[1].trim();
            if ("ts".equals(clave)) {
                ts = valor;
            } else if ("v1".equals(clave)) {
                v1 = valor;
            }
        }
        if (ts == null || ts.isEmpty() || v1 == null || v1.isEmpty()) {
            return false;
        }
        byte[] esperada;
        byte[] recibida;
        try {
            esperada = hmac(manifest(dataId, xRequestId, ts), secreto);
            recibida = HexFormat.of().parseHex(v1.toLowerCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            return false; // v1 no es hex
        }
        return MessageDigest.isEqual(esperada, recibida);
    }

    /** Arma el manifest que firma Mercado Pago (ver la doc de la clase). */
    public static String manifest(String dataId, String xRequestId, String ts) {
        StringBuilder sb = new StringBuilder();
        if (dataId != null && !dataId.isBlank()) {
            sb.append("id:").append(dataId.trim().toLowerCase(Locale.ROOT)).append(';');
        }
        if (xRequestId != null && !xRequestId.isBlank()) {
            sb.append("request-id:").append(xRequestId.trim()).append(';');
        }
        sb.append("ts:").append(ts).append(';');
        return sb.toString();
    }

    /** Firma en hex de un manifest (la usan los tests para armar un {@code x-signature} válido). */
    public static String firmar(String manifest, String secreto) {
        return HexFormat.of().formatHex(hmac(manifest, secreto));
    }

    private static byte[] hmac(String manifest, String secreto) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secreto.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return mac.doFinal(manifest.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException("No se pudo calcular el HMAC de Mercado Pago", e);
        }
    }
}
