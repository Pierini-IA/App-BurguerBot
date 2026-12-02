package com.dioburger.mail;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

@DisplayName("L11 — Plantilla transaccional de Platto")
class PlantillaEmailTest {

    @Test
    @DisplayName("HTML compatible con clientes de mail: tablas, estilos inline, colores de la marca")
    void estructura() {
        EmailContenido c = PlantillaEmail.builder("Asunto")
                .preheader("Vista previa")
                .titulo("Título")
                .parrafo("Un párrafo")
                .dato("Usuario", "juan")
                .boton("Entrar", "https://app.test/login?a=1&b=2")
                .nota("Nota al pie")
                .build();

        assertThat(c.asunto()).isEqualTo("Asunto");
        String html = c.html();
        assertThat(html).startsWith("<!DOCTYPE html>")
                .contains("role=\"presentation\"")
                .contains(PlantillaEmail.CARBON).contains(PlantillaEmail.DORADO)
                .contains("Platto")
                .contains("Vista previa").contains("Título").contains("Un párrafo").contains("juan")
                .contains("href=\"https://app.test/login?a=1&amp;b=2\"")
                .doesNotContain("<style").doesNotContain("<link").doesNotContain("<img")
                .doesNotContain("display:flex").doesNotContain("display:grid");
    }

    @Test
    @DisplayName("Todo lo variable se escapa (sin inyección de HTML)")
    void escapa() {
        EmailContenido c = PlantillaEmail.builder("x")
                .titulo("<script>alert(1)</script>")
                .parrafo("Local \"<b>Dio</b>\" & Co")
                .dato("<i>", "<u>")
                .build();
        assertThat(c.html()).doesNotContain("<script>").doesNotContain("<b>Dio</b>").doesNotContain("<i>")
                .contains("&lt;script&gt;").contains("&amp; Co");
    }

    @Test
    @DisplayName("Alternativa en texto plano con el link completo")
    void textoPlano() {
        EmailContenido c = PlantillaEmail.builder("x")
                .titulo("Hola")
                .parrafo("Párrafo")
                .dato("Usuario", "juan")
                .boton("Entrar", "https://app.test/restablecer?token=abc")
                .build();
        assertThat(c.texto()).contains("Hola").contains("Párrafo").contains("Usuario: juan")
                .contains("Entrar: https://app.test/restablecer?token=abc")
                .doesNotContain("<");
    }
}
