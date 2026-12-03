package com.dioburger.pagos;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Firma x-signature de los webhooks de Mercado Pago (ADR-021). */
@DisplayName("MercadoPagoFirma - x-signature de los webhooks")
class MercadoPagoFirmaTest {

    static final String SECRETO = "clave-secreta-de-prueba";

    static String header(String dataId, String requestId, String ts, String secreto) {
        return "ts=" + ts + ",v1=" + MercadoPagoFirma.firmar(MercadoPagoFirma.manifest(dataId, requestId, ts), secreto);
    }

    @Test
    @DisplayName("El manifest sigue el formato id:..;request-id:..;ts:..; y el id va en minúsculas")
    void manifest() {
        assertThat(MercadoPagoFirma.manifest("ABC123", "req-1", "1704908010"))
                .isEqualTo("id:abc123;request-id:req-1;ts:1704908010;");
        // lo que falta no se escribe
        assertThat(MercadoPagoFirma.manifest(null, null, "1704908010")).isEqualTo("ts:1704908010;");
        assertThat(MercadoPagoFirma.manifest("123", null, "1")).isEqualTo("id:123;ts:1;");
    }

    @Test
    @DisplayName("Firma correcta → válida (con espacios alrededor de las partes)")
    void firmaValida() {
        String firma = header("123456", "req-1", "1704908010", SECRETO).replace(",", ", ");
        assertThat(MercadoPagoFirma.esValida(firma, "req-1", "123456", SECRETO)).isTrue();
    }

    @Test
    @DisplayName("Otro secreto, otro pago, otro request-id o hex roto → inválida")
    void firmaInvalida() {
        String firma = header("123456", "req-1", "1704908010", SECRETO);
        assertThat(MercadoPagoFirma.esValida(firma, "req-1", "123456", "otro-secreto")).isFalse();
        assertThat(MercadoPagoFirma.esValida(firma, "req-1", "999999", SECRETO)).isFalse();
        assertThat(MercadoPagoFirma.esValida(firma, "req-2", "123456", SECRETO)).isFalse();
        assertThat(MercadoPagoFirma.esValida("ts=1704908010,v1=zz", "req-1", "123456", SECRETO)).isFalse();
    }

    @Test
    @DisplayName("Sin header, sin ts o sin v1 → inválida")
    void incompleta() {
        assertThat(MercadoPagoFirma.esValida(null, "req-1", "123", SECRETO)).isFalse();
        assertThat(MercadoPagoFirma.esValida("v1=abcd", "req-1", "123", SECRETO)).isFalse();
        assertThat(MercadoPagoFirma.esValida("ts=1", "req-1", "123", SECRETO)).isFalse();
        assertThat(MercadoPagoFirma.esValida(header("123", "r", "1", SECRETO), "r", "123", null)).isFalse();
    }
}
