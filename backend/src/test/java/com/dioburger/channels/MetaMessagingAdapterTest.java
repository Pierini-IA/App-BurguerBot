package com.dioburger.channels;

import com.dioburger.model.entity.ConfiguracionLocal;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.reactive.function.client.ClientRequest;
import org.springframework.web.reactive.function.client.ClientResponse;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Mono;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ADR-016 — adapters de Instagram Direct y Messenger, sin Spring: parseo de
 * {@code entry[].messaging[]}, ecos ignorados, adjuntos de imagen, partición de textos largos y
 * envío por la Send API (dry-run, sin credenciales, aceptado y rechazado por Meta).
 */
class MetaMessagingAdapterTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    static Map<String, Object> json(String s) throws Exception {
        return JSON.readValue(s, new TypeReference<>() {});
    }

    static String evento(String objeto, String cuenta, String remitente, String mid, String mensajeJson) {
        return """
            {"object":"%s","entry":[{"id":"%s","time":1733150000000,"messaging":[
              {"sender":{"id":"%s"},"recipient":{"id":"%s"},"timestamp":1733150000000,"message":%s}
            ]}]}""".formatted(objeto, cuenta, remitente, cuenta, mensajeJson.replace("MID", mid));
    }

    private final InstagramDmAdapter instagram = new InstagramDmAdapter(WebClient.create(), true, "v20.0");
    private final MessengerAdapter messenger = new MessengerAdapter(WebClient.create(), true, "v20.0");

    // ==================== Parseo ====================

    @Test
    @DisplayName("Instagram: mensaje de texto → IGSID, mid, texto y cuenta que lo recibió")
    void instagram_texto() throws Exception {
        var m = instagram.parse(json(evento("instagram", "1784", "9911", "aWdfZA1",
                "{\"mid\":\"MID\",\"text\":\"Hola, quiero 2 clásicas\"}")));
        assertThat(m).isNotNull();
        assertThat(m.channel()).isEqualTo(ChannelName.INSTAGRAM_DM);
        assertThat(m.senderId()).isEqualTo("9911");
        assertThat(m.externalMessageId()).isEqualTo("aWdfZA1");
        assertThat(m.text()).isEqualTo("Hola, quiero 2 clásicas");
        assertThat(m.mediaId()).isEqualTo("1784");
        assertThat(m.hasImages()).isFalse();
    }

    @Test
    @DisplayName("Messenger: mensaje de texto → PSID y mid")
    void messenger_texto() throws Exception {
        var m = messenger.parse(json(evento("page", "555", "7001", "m_abc", "{\"mid\":\"MID\",\"text\":\"hola\"}")));
        assertThat(m.channel()).isEqualTo(ChannelName.MESSENGER);
        assertThat(m.senderId()).isEqualTo("7001");
        assertThat(m.externalMessageId()).isEqualTo("m_abc");
    }

    @Test
    @DisplayName("Eco de la propia página, borrado, sin mensaje (leído) y objeto equivocado → se ignoran")
    void ignorados() throws Exception {
        assertThat(messenger.parse(json(evento("page", "555", "7001", "m_1",
                "{\"mid\":\"MID\",\"text\":\"respuesta del bot\",\"is_echo\":true}")))).isNull();
        assertThat(instagram.parse(json(evento("instagram", "1784", "9911", "m_2",
                "{\"mid\":\"MID\",\"is_deleted\":true}")))).isNull();
        assertThat(messenger.parse(json("""
            {"object":"page","entry":[{"id":"555","messaging":[
              {"sender":{"id":"7001"},"recipient":{"id":"555"},"read":{"watermark":1}}]}]}"""))).isNull();
        // El payload de Messenger no lo toma el adapter de Instagram (y al revés).
        assertThat(instagram.parse(json(evento("page", "555", "7001", "m_3", "{\"mid\":\"MID\",\"text\":\"hola\"}"))))
                .isNull();
        // Remitente = la propia cuenta: no es un cliente.
        assertThat(messenger.parse(json(evento("page", "555", "555", "m_4", "{\"mid\":\"MID\",\"text\":\"hola\"}"))))
                .isNull();
        // Sticker / audio sin texto: nada que leer.
        assertThat(messenger.parse(json(evento("page", "555", "7001", "m_5",
                "{\"mid\":\"MID\",\"attachments\":[{\"type\":\"audio\",\"payload\":{\"url\":\"https://cdn.fbsbx.com/a\"}}]}"))))
                .isNull();
    }

    @Test
    @DisplayName("Adjunto de imagen → la URL del CDN viaja como imagen del mensaje")
    void imagen() throws Exception {
        var m = instagram.parse(json(evento("instagram", "1784", "9911", "m_img",
                "{\"mid\":\"MID\",\"attachments\":[{\"type\":\"image\",\"payload\":{\"url\":\"https://lookaside.fbsbx.com/ig/1.jpg\"}}]}")));
        assertThat(m).isNotNull();
        assertThat(m.hasText()).isFalse();
        assertThat(m.imageMediaIds()).containsExactly("https://lookaside.fbsbx.com/ig/1.jpg");
    }

    @Test
    @DisplayName("Varios eventos en un mismo POST → todos, sin los ecos")
    void variosEventos() throws Exception {
        var mensajes = messenger.parseAll(json("""
            {"object":"page","entry":[{"id":"555","messaging":[
              {"sender":{"id":"7001"},"recipient":{"id":"555"},"message":{"mid":"m_1","text":"hola"}},
              {"sender":{"id":"555"},"recipient":{"id":"7001"},"message":{"mid":"m_2","text":"eco","is_echo":true}},
              {"sender":{"id":"7002"},"recipient":{"id":"555"},"message":{"mid":"m_3","text":"buenas"}}
            ]}]}"""));
        assertThat(mensajes).extracting(NormalizedMessage::externalMessageId).containsExactly("m_1", "m_3");
    }

    // ==================== Partición ====================

    @Test
    @DisplayName("Partir: corto queda igual; largo se corta en saltos de línea o espacios sin pasar el límite")
    void partir() {
        assertThat(MetaMessagingAdapter.partir("hola", 1000)).containsExactly("hola");

        String parrafo = "palabra ".repeat(200).trim(); // 1599 caracteres
        List<String> partes = MetaMessagingAdapter.partir(parrafo + "\n" + parrafo, 2000);
        assertThat(partes).hasSize(2).allSatisfy(p -> assertThat(p).hasSizeLessThanOrEqualTo(2000));
        assertThat(partes.get(0)).isEqualTo(parrafo); // cortó en el salto de línea

        List<String> ig = MetaMessagingAdapter.partir(parrafo, InstagramDmAdapter.LIMITE_CARACTERES);
        assertThat(ig).hasSize(2).allSatisfy(p -> {
            assertThat(p).hasSizeLessThanOrEqualTo(1000);
            assertThat(p).doesNotStartWith(" ").doesNotEndWith(" ").doesNotContain("palabr ");
        });
        assertThat(String.join(" ", ig)).isEqualTo(parrafo);
    }

    @Test
    @DisplayName("Partir sin espacios corta en seco y nunca parte un emoji")
    void partir_sinEspacios() {
        String emojis = "🍔".repeat(700); // 1400 chars (pares sustitutos)
        List<String> partes = MetaMessagingAdapter.partir(emojis, 1001);
        assertThat(partes).hasSize(2);
        assertThat(partes.get(0)).hasSize(1000); // 1001 partiría el emoji 501
        assertThat(String.join("", partes)).isEqualTo(emojis);
    }

    // ==================== Envío ====================

    static ConfiguracionLocal conToken() {
        return ConfiguracionLocal.builder().fbPageId("555").fbPageAccessToken("EAAG-test").build();
    }

    @Test
    @DisplayName("Dry-run → ok sin tocar Graph API, aunque no haya credenciales")
    void dryRun() {
        List<ClientRequest> pedidos = new ArrayList<>();
        var adapter = new MessengerAdapter(webClient(pedidos, HttpStatus.OK), true, "v20.0");
        assertThat(adapter.send("7001", "hola", null).enviado()).isTrue();
        assertThat(pedidos).isEmpty();
    }

    @Test
    @DisplayName("Sin token de la página → fallido, sin llamar a Graph API")
    void sinCredenciales() {
        List<ClientRequest> pedidos = new ArrayList<>();
        var adapter = new InstagramDmAdapter(webClient(pedidos, HttpStatus.OK), false, "v20.0");
        ResultadoEnvio r = adapter.send("9911", "hola", ConfiguracionLocal.builder().fbPageId("555").build());
        assertThat(r.enviado()).isFalse();
        assertThat(r.error()).contains("Instagram");
        assertThat(pedidos).isEmpty();
    }

    @Test
    @DisplayName("Envío real: POST /{page-id}/messages con el token de la página, partido si supera el límite")
    void envioPartido() {
        List<ClientRequest> pedidos = new ArrayList<>();
        var adapter = new InstagramDmAdapter(webClient(pedidos, HttpStatus.OK), false, "v20.0");
        String largo = "palabra ".repeat(200).trim();

        ResultadoEnvio r = adapter.send("9911", largo, conToken());

        assertThat(r.enviado()).isTrue();
        assertThat(pedidos).hasSize(2).allSatisfy(req -> {
            assertThat(req.method().name()).isEqualTo("POST");
            assertThat(req.url().toString()).isEqualTo("https://graph.facebook.com/v20.0/555/messages");
            assertThat(req.headers().getFirst("Authorization")).isEqualTo("Bearer EAAG-test");
        });
    }

    @Test
    @DisplayName("Sin page id usa /me/messages")
    void sinPageId_usaMe() {
        List<ClientRequest> pedidos = new ArrayList<>();
        var adapter = new MessengerAdapter(webClient(pedidos, HttpStatus.OK), false, "v20.0");
        adapter.send("7001", "hola", ConfiguracionLocal.builder().fbPageAccessToken("tok").build());
        assertThat(pedidos).singleElement()
                .satisfies(req -> assertThat(req.url().toString()).isEqualTo("https://graph.facebook.com/v20.0/me/messages"));
    }

    @Test
    @DisplayName("Meta rechaza (ej. fuera de la ventana de 24 h) → fallido, no lanza")
    void rechazoDeMeta() {
        List<ClientRequest> pedidos = new ArrayList<>();
        var adapter = new MessengerAdapter(webClient(pedidos, HttpStatus.BAD_REQUEST), false, "v20.0");
        ResultadoEnvio r = adapter.send("7001", "hola", conToken());
        assertThat(r.enviado()).isFalse();
        assertThat(r.error()).isNotBlank();
        assertThat(pedidos).hasSize(1);
    }

    private static WebClient webClient(List<ClientRequest> pedidos, HttpStatus status) {
        return WebClient.builder()
                .exchangeFunction(req -> {
                    pedidos.add(req);
                    return Mono.just(ClientResponse.create(status).build());
                })
                .build();
    }
}
