package com.dioburger.security;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** ADR-023 — token del dispositivo vinculado: firmado por local, no se puede fabricar. */
class DispositivoPinServiceTest {

    static final String LOCAL = "+5491187654321";
    DispositivoPinService service = new DispositivoPinService("secreto-de-prueba-con-largo-suficiente-123456");

    @Test
    void unTokenEmitidoValeParaSuLocalYDaSiempreElMismoId() {
        String token = service.emitir(LOCAL);
        assertThat(token).matches("^[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}$");
        String id = token.substring(0, token.indexOf('.'));
        assertThat(service.verificar(token, LOCAL)).contains(id);
        assertThat(service.verificar(token, " " + LOCAL + " ")).contains(id);
        // Cada emisión es un dispositivo distinto
        assertThat(service.emitir(LOCAL)).isNotEqualTo(token);
    }

    @Test
    void noValeParaOtroLocalNiAdulteradoNiConOtraClave() {
        String token = service.emitir(LOCAL);
        assertThat(service.verificar(token, "+5491198765432")).isEmpty();

        String id = token.substring(0, token.indexOf('.'));
        String otroId = (id.charAt(0) == 'A' ? "B" : "A") + id.substring(1);
        assertThat(service.verificar(otroId + token.substring(token.indexOf('.')), LOCAL)).isEmpty();

        DispositivoPinService otraClave = new DispositivoPinService("otro-secreto-con-largo-suficiente-987654321");
        assertThat(otraClave.verificar(token, LOCAL)).isEmpty();
    }

    @Test
    void sinTokenOMalFormadoNoEsVinculado() {
        assertThat(service.verificar(null, LOCAL)).isEmpty();
        assertThat(service.verificar("", LOCAL)).isEmpty();
        assertThat(service.verificar("abc.def", LOCAL)).isEmpty();
        assertThat(service.verificar(service.emitir(LOCAL), null)).isEmpty();
        assertThat(service.emitir(null)).isNull();
        assertThat(service.emitir("  ")).isNull();
    }
}
