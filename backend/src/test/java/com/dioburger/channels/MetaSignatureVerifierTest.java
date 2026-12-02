package com.dioburger.channels;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.HexFormat;

import static org.assertj.core.api.Assertions.assertThat;

class MetaSignatureVerifierTest {

    static final byte[] BODY = "{\"a\":1}".getBytes(StandardCharsets.UTF_8);
    /** HMAC-SHA256("secreto", {"a":1}) calculado con openssl, independiente del código. */
    static final String FIRMA_OPENSSL = "sha256=87c6bf752c360faf8b89e2d9ed15dcc45e947f9ecdf9c4b637c8fa62d691c598";

    @Test
    void coincideConOpenssl() {
        MetaSignatureVerifier v = new MetaSignatureVerifier("secreto", true);
        assertThat(v.esValida(BODY, FIRMA_OPENSSL)).isTrue();
    }

    @Test
    void rechazaOtroBodyOtroPrefijoYSinHeader() {
        MetaSignatureVerifier v = new MetaSignatureVerifier("secreto", true);
        String firma = "sha256=" + HexFormat.of().formatHex(v.firmar(BODY));
        assertThat(v.esValida("{\"a\":2}".getBytes(StandardCharsets.UTF_8), firma)).isFalse();
        assertThat(v.esValida(BODY, firma.replace("sha256=", "sha1="))).isFalse();
        assertThat(v.esValida(BODY, null)).isFalse();
    }

    @Test
    void sinSecretRechazaTodo() {
        MetaSignatureVerifier v = new MetaSignatureVerifier("", true);
        assertThat(v.esValida(BODY, "sha256=00")).isFalse();
    }

    @Test
    void conVerificacionApagadaAceptaTodo() {
        MetaSignatureVerifier v = new MetaSignatureVerifier("", false);
        assertThat(v.esValida(BODY, null)).isTrue();
    }
}
