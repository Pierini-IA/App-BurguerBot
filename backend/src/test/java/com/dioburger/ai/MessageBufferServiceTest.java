package com.dioburger.ai;

import com.dioburger.channels.ChannelName;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.model.entity.Local;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Buffer de mensajes de chats privados: ventana corta que se reinicia con cada mensaje y tope
 * desde el primero. Corre con ventanas de cientos de milisegundos para no demorar la suite.
 */
@DisplayName("MessageBufferService - agrupación con ventana deslizante y tope")
class MessageBufferServiceTest {

    MessageBufferService buffer;
    final Local local = Local.builder().telefono("+5491187654321").build();
    final List<NormalizedMessage> entregados = new CopyOnWriteArrayList<>();

    @AfterEach
    void cerrar() {
        if (buffer != null) {
            buffer.shutdown();
        }
    }

    static NormalizedMessage mensaje(String de, String texto) {
        return new NormalizedMessage(ChannelName.WHATSAPP, de, "Cliente", texto, List.of(),
                UUID.randomUUID().toString(), null, null, Instant.now());
    }

    Consumer<NormalizedMessage> registrar(CountDownLatch latch) {
        return m -> {
            entregados.add(m);
            latch.countDown();
        };
    }

    @Test
    @DisplayName("Dos mensajes seguidos del mismo cliente salen juntos, una sola vez, después de la espera")
    void agrupaMensajesSeguidos() throws Exception {
        buffer = new MessageBufferService(300, 5_000);
        CountDownLatch latch = new CountDownLatch(1);

        buffer.buffer(local, mensaje("5491111", "quiero 2 wagyu"), registrar(latch));
        Thread.sleep(100);
        buffer.buffer(local, mensaje("5491111", "para delivery"), registrar(latch));
        Thread.sleep(100);
        // La espera se reinició con el segundo mensaje: todavía no salió nada.
        assertThat(entregados).isEmpty();

        assertThat(latch.await(3, TimeUnit.SECONDS)).isTrue();
        Thread.sleep(500);
        assertThat(entregados).hasSize(1);
        assertThat(entregados.get(0).text()).isEqualTo("quiero 2 wagyu\npara delivery");
    }

    @Test
    @DisplayName("Si el cliente no para de escribir, el tope corta el grupo y no se pierde ningún mensaje")
    void topeCortaElGrupo() throws Exception {
        buffer = new MessageBufferService(300, 600);
        CountDownLatch latch = new CountDownLatch(1);
        List<String> enviados = new ArrayList<>();

        // 12 mensajes cada 100 ms: nunca hay una pausa de 300 ms, sin tope saldría todo junto al final.
        for (int i = 0; i < 12; i++) {
            String texto = "m" + i;
            enviados.add(texto);
            buffer.buffer(local, mensaje("5492222", texto), registrar(latch));
            Thread.sleep(100);
        }
        assertThat(latch.await(3, TimeUnit.SECONDS)).isTrue();
        Thread.sleep(1_000);

        assertThat(entregados).hasSizeGreaterThanOrEqualTo(2);
        assertThat(entregados.get(0).text().split("\n")).hasSizeLessThan(enviados.size());
        List<String> recibidos = entregados.stream()
                .flatMap(m -> Arrays.stream(m.text().split("\n")))
                .toList();
        assertThat(recibidos).containsExactlyInAnyOrderElementsOf(enviados);
    }

    @Test
    @DisplayName("Clientes distintos no se mezclan")
    void clientesDistintosPorSeparado() throws Exception {
        buffer = new MessageBufferService(200, 5_000);
        CountDownLatch latch = new CountDownLatch(2);

        buffer.buffer(local, mensaje("5493333", "hola"), registrar(latch));
        buffer.buffer(local, mensaje("5494444", "buenas"), registrar(latch));

        assertThat(latch.await(3, TimeUnit.SECONDS)).isTrue();
        assertThat(entregados).extracting(NormalizedMessage::text)
                .containsExactlyInAnyOrder("hola", "buenas");
    }

    @Test
    @DisplayName("Demora: la espera corta salvo que el tope esté más cerca; tope 0 = sin tope")
    void demoraHastaEntregar() {
        assertThat(MessageBufferService.demoraHastaEntregar(2_000, 8_000, 0)).isEqualTo(2_000);
        assertThat(MessageBufferService.demoraHastaEntregar(2_000, 8_000, 5_000)).isEqualTo(2_000);
        assertThat(MessageBufferService.demoraHastaEntregar(2_000, 8_000, 7_000)).isEqualTo(1_000);
        assertThat(MessageBufferService.demoraHastaEntregar(2_000, 8_000, 9_000)).isZero();
        assertThat(MessageBufferService.demoraHastaEntregar(2_000, 0, 60_000)).isEqualTo(2_000);
    }
}
