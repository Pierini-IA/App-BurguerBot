package com.dioburger.ai;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

@DisplayName("OpenAiClient - respuesta repetida en el mismo mensaje (gpt-6-luna)")
class OpenAiClientRepeticionTest {

    @Test
    @DisplayName("Dos versiones casi iguales en líneas distintas: queda la última")
    void dosVersiones() {
        String texto = "¡Dale! ¿Qué productos y cantidades querés pedir? También pasame la dirección y el medio de pago.\n"
                + "¡Dale! ¿Qué productos y cantidades querés pedir? Pasame también la dirección y cómo vas a pagar.";
        assertThat(OpenAiClient.sinRespuestaRepetida(texto))
                .isEqualTo("¡Dale! ¿Qué productos y cantidades querés pedir? Pasame también la dirección y cómo vas a pagar.");
    }

    @Test
    @DisplayName("Texto de varias líneas sin repetición: no se toca")
    void sinRepeticion() {
        String texto = "Tenemos Wagyu Deluxe $18.500 y Truffle Burger $21.000.\n¿Cuál te tienta?";
        assertThat(OpenAiClient.sinRespuestaRepetida(texto)).isEqualTo(texto);
    }

    @Test
    @DisplayName("Una línea que arranca igual pero es mucho más corta (no es repetición): no se toca")
    void arrancaIgualPeroDistinta() {
        String texto = "Tu pedido #12 quedó confirmado por $21.500, sale en 30 minutos.\nTu pedido #12 quedó confirmado.\nGracias por elegirnos, cualquier cosa escribinos por acá y te ayudamos con lo que necesites.";
        assertThat(OpenAiClient.sinRespuestaRepetida(texto)).isEqualTo(texto);
    }

    @Test
    @DisplayName("null y una sola línea: igual")
    void bordes() {
        assertThat(OpenAiClient.sinRespuestaRepetida(null)).isNull();
        assertThat(OpenAiClient.sinRespuestaRepetida("Hola")).isEqualTo("Hola");
    }
}
