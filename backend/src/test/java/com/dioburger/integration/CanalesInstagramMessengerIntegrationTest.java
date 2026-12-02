package com.dioburger.integration;

import com.dioburger.ai.AgentEngineService;
import com.dioburger.ai.BurgerToolsService;
import com.dioburger.ai.MessageBufferService;
import com.dioburger.ai.ToolExecutionContext;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.InstagramDmAdapter;
import com.dioburger.channels.MessengerAdapter;
import com.dioburger.channels.MetaSignatureVerifier;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.inbox.DerivacionHumanoService;
import com.dioburger.inbox.EstadoConversacion;
import com.dioburger.inbox.InboxConversacion;
import com.dioburger.inbox.InboxConversacionRepository;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.Producto;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.reactive.function.client.WebClient;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-016 — Instagram Direct y Messenger como canales de pedido, con JWT y Postgres reales.
 *
 * <p>Como en {@code InboxIntegrationTest}: el buffer entrega el mensaje en el acto, el motor de
 * IA está mockeado (cuando hace falta, ejecuta las tools reales con el contexto que armaría él)
 * y los adapters están espiados con {@code app.meta.dry-run-send=true}: nada sale hacia Graph
 * API ({@link WebClient} mockeado).</p>
 *
 * <p>Seed: Centro = BÁSICO (sin bot), Palermo = ESTÁNDAR (con bot). Cada test corre en una
 * transacción que se revierte.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class CanalesInstagramMessengerIntegrationTest {

    static final String TEL_CENTRO = "+5491112345678";
    static final String TEL_PALERMO = "+5491187654321";
    static final String PAGINA = "555000111";
    static final String CUENTA_IG = "17841400000001";
    static final String RESPUESTA_BOT = "¡Hola! ¿Qué te preparo?";
    static final String URL_INBOX = "/api/local/inbox";
    static final String URL_CONFIG = "/api/local/mi-local/configuracion";

    @Autowired MockMvc mvc;
    @Autowired MetaSignatureVerifier verifier;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired InboxConversacionRepository conversacionRepository;
    @Autowired BurgerToolsService burgerToolsService;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired ObjectMapper objectMapper;

    @MockBean MessageBufferService messageBufferService;
    @MockBean AgentEngineService agentEngineService;
    @MockBean WebClient webClient;
    @SpyBean InstagramDmAdapter instagramDmAdapter;
    @SpyBean MessengerAdapter messengerAdapter;

    Local palermo;
    String cliente;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefonoConConfiguracion(TEL_PALERMO).orElseThrow();
        palermo.getConfiguracion().setInstagramDmActivo(true);
        palermo.getConfiguracion().setMessengerActivo(true);
        palermo.getConfiguracion().setFbPageId(PAGINA);
        palermo.getConfiguracion().setIgAccountId(CUENTA_IG);
        localRepository.saveAndFlush(palermo);
        // IGSID/PSID distinto por test: el dedupe de Meta vive mientras dure el contexto.
        cliente = "9" + (100_000_000_000_000L + (long) (Math.random() * 800_000_000_000_000L));

        doAnswer(inv -> {
            Consumer<NormalizedMessage> onFlush = inv.getArgument(2);
            onFlush.accept(inv.getArgument(1));
            return null;
        }).when(messageBufferService).buffer(any(), any(), any());
        when(agentEngineService.processMessage(any(), any(), anyBoolean())).thenReturn(RESPUESTA_BOT);
    }

    // ---------- helpers ----------

    static String mensaje(String objeto, String cuenta, String de, String mid, String texto, boolean eco) {
        return """
            {"object":"%s","entry":[{"id":"%s","time":1733150000000,"messaging":[
              {"sender":{"id":"%s"},"recipient":{"id":"%s"},"timestamp":1733150000000,
               "message":{"mid":"%s","text":"%s"%s}}
            ]}]}""".formatted(objeto, cuenta, eco ? cuenta : de, eco ? de : cuenta, mid, texto,
                eco ? ",\"is_echo\":true" : "");
    }

    String instagram(String de, String texto) {
        return mensaje("instagram", CUENTA_IG, de, "aWdf." + UUID.randomUUID(), texto, false);
    }

    String messenger(String de, String texto) {
        return mensaje("page", PAGINA, de, "m_" + UUID.randomUUID(), texto, false);
    }

    String firma(String body) {
        return MetaSignatureVerifier.PREFIJO
                + HexFormat.of().formatHex(verifier.firmar(body.getBytes(StandardCharsets.UTF_8)));
    }

    MockHttpServletRequestBuilder webhook(String canal, String telefonoLocal, String body) {
        return post("/api/webhooks/meta/" + canal + "/" + telefonoLocal)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    void enviarFirmado(String canal, String telefonoLocal, String body) throws Exception {
        mvc.perform(webhook(canal, telefonoLocal, body).header("X-Hub-Signature-256", firma(body)))
                .andExpect(status().isOk());
    }

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        return req.header("Authorization", "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(username)));
    }

    InboxConversacion conversacion(ChannelName canal, String de) {
        return conversacionRepository.buscar(palermo.getId(), canal, de).orElseThrow();
    }

    // ==================== Seguridad del webhook ====================

    @Test
    @DisplayName("Firma inválida o ausente en /instagram y /messenger → 401 y no se procesa")
    void firmaInvalida_401() throws Exception {
        String ig = instagram(cliente, "hola");
        mvc.perform(webhook("instagram", TEL_PALERMO, ig)).andExpect(status().isUnauthorized());
        mvc.perform(webhook("instagram", TEL_PALERMO, ig).header("X-Hub-Signature-256", firma(ig + " ")))
                .andExpect(status().isUnauthorized());
        String fb = messenger(cliente, "hola");
        mvc.perform(webhook("messenger", TEL_PALERMO, fb).header("X-Hub-Signature-256", "sha256=zz"))
                .andExpect(status().isUnauthorized());

        verifyNoInteractions(messageBufferService);
        assertThat(conversacionRepository.buscar(palermo.getId(), ChannelName.INSTAGRAM_DM, cliente)).isEmpty();
    }

    @Test
    @DisplayName("Verificación GET de Meta en /instagram y /messenger: sin el verify token → 403")
    void verificacionGet() throws Exception {
        mvc.perform(get("/api/webhooks/meta/instagram/" + TEL_PALERMO)
                        .param("hub.mode", "subscribe").param("hub.verify_token", "otro").param("hub.challenge", "123"))
                .andExpect(status().isForbidden());
        mvc.perform(get("/api/webhooks/meta/messenger/" + TEL_PALERMO)
                        .param("hub.mode", "subscribe").param("hub.verify_token", "otro").param("hub.challenge", "123"))
                .andExpect(status().isForbidden());
    }

    // ==================== Flujo con el bot ====================

    @Test
    @DisplayName("Instagram Direct: el bot (tools completas) crea un pedido a nombre del IGSID y responde por Instagram en dry-run")
    void instagram_creaPedido() throws Exception {
        Producto producto = productoRepository.findByLocal(palermo).stream()
                .filter(p -> !Boolean.TRUE.equals(p.getEstaAgotado()) && !Boolean.TRUE.equals(p.getEsExtra()))
                .findFirst().orElseThrow();
        String args = objectMapper.writeValueAsString(Map.of(
                "modalidad", "DELIVERY", "direccion_envio", "Gorriti 1234", "medio_pago", "EFECTIVO",
                "items", List.of(Map.of("producto_id", producto.getId(), "cantidad", 2))));
        doAnswer(inv -> {
            NormalizedMessage m = inv.getArgument(0);
            Local local = inv.getArgument(1);
            boolean commentMode = inv.getArgument(2);
            assertThat(commentMode).isFalse(); // tools completas, no las de comentarios
            String resultado = burgerToolsService.execute("crear_pedido", args, new ToolExecutionContext(
                    local, m.senderId(), m.senderName(), commentMode, m.externalMessageId(), false, null, m.channel()));
            assertThat(resultado).contains("\"estado\":\"PENDIENTE\"");
            return "¡Listo! Tu pedido quedó cargado.";
        }).when(agentEngineService).processMessage(any(), any(), anyBoolean());

        enviarFirmado("instagram", TEL_PALERMO, instagram(cliente, "Quiero 2 por delivery a Gorriti 1234, pago en efectivo"));

        verify(agentEngineService).processMessage(
                argThat(m -> m.channel() == ChannelName.INSTAGRAM_DM && cliente.equals(m.senderId())),
                any(), eq(false));
        List<Pedido> pedidos = pedidoRepository.findByLocalAndCliente_TelefonoOrderByHoraPedidoDesc(palermo, cliente);
        assertThat(pedidos).hasSize(1);
        assertThat(pedidos.get(0).getCliente().getNombre()).isEqualTo("Cliente Instagram");
        verify(instagramDmAdapter).send(eq(cliente), eq("¡Listo! Tu pedido quedó cargado."), any());
        verify(webClient, never()).post();

        InboxConversacion c = conversacion(ChannelName.INSTAGRAM_DM, cliente);
        assertThat(c.getEstado()).isEqualTo(EstadoConversacion.BOT);
        mvc.perform(como("admin_palermo", get(URL_INBOX + "/" + c.getId() + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(2)))
                .andExpect(jsonPath("$.mensajes[1].autor").value("BOT"))
                .andExpect(jsonPath("$.mensajes[1].estadoEnvio").value("ENVIADO"));
        mvc.perform(como("admin_palermo", get(URL_INBOX).param("canal", "INSTAGRAM_DM")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contenido[0].canal").value("INSTAGRAM_DM"));
    }

    @Test
    @DisplayName("Messenger: responde por Messenger; el eco de la página se ignora y el reintento de Meta no se procesa dos veces")
    void messenger_ecoYDedupe() throws Exception {
        String body = messenger(cliente, "hola, ¿están abiertos?");
        enviarFirmado("messenger", TEL_PALERMO, body);
        enviarFirmado("messenger", TEL_PALERMO, body); // Meta reintenta el mismo mid
        enviarFirmado("messenger", TEL_PALERMO,
                mensaje("page", PAGINA, cliente, "m_" + UUID.randomUUID(), RESPUESTA_BOT, true)); // eco

        verify(agentEngineService, times(1)).processMessage(any(), any(), anyBoolean());
        verify(messengerAdapter, times(1)).send(eq(cliente), eq(RESPUESTA_BOT), any());
        mvc.perform(como("admin_palermo", get(URL_INBOX + "/" + conversacion(ChannelName.MESSENGER, cliente).getId()
                        + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(2)));
    }

    @Test
    @DisplayName("Meta rechaza la respuesta del bot por Messenger → queda FALLIDO en el inbox")
    void messenger_envioFallido() throws Exception {
        doReturn(ResultadoEnvio.fallido("(#10) fuera de la ventana")).when(messengerAdapter)
                .send(anyString(), anyString(), any());

        enviarFirmado("messenger", TEL_PALERMO, messenger(cliente, "hola"));

        mvc.perform(como("admin_palermo", get(URL_INBOX + "/" + conversacion(ChannelName.MESSENGER, cliente).getId()
                        + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(2)))
                .andExpect(jsonPath("$.mensajes[1].estadoEnvio").value("FALLIDO"));
    }

    @Test
    @DisplayName("Canal apagado, plan sin bot o evento de otra página → 200 sin procesar ni guardar")
    void gating() throws Exception {
        palermo.getConfiguracion().setInstagramDmActivo(false);
        localRepository.saveAndFlush(palermo);
        enviarFirmado("instagram", TEL_PALERMO, instagram(cliente, "hola"));
        assertThat(conversacionRepository.buscar(palermo.getId(), ChannelName.INSTAGRAM_DM, cliente)).isEmpty();

        enviarFirmado("messenger", TEL_CENTRO, messenger(cliente, "hola")); // BÁSICO
        enviarFirmado("messenger", TEL_PALERMO, mensaje("page", "999", cliente, "m_" + UUID.randomUUID(), "hola", false));

        verifyNoInteractions(messageBufferService);
        assertThat(conversacionRepository.buscar(palermo.getId(), ChannelName.MESSENGER, cliente)).isEmpty();
    }

    @Test
    @DisplayName("La URL de Messenger también recibe comentarios de la página (misma Callback URL en Meta)")
    void messenger_comentarioVaAlCanalDeComentarios() throws Exception {
        String comentario = """
            {"object":"page","entry":[{"id":"%s","changes":[{"field":"feed","value":{
              "item":"comment","comment_id":"c_%s","post_id":"p_1","message":"¿precio?",
              "from":{"id":"%s","name":"Lu"}}}]}]}""".formatted(PAGINA, UUID.randomUUID(), cliente);
        enviarFirmado("messenger", TEL_PALERMO, comentario);

        verifyNoInteractions(messageBufferService);
        assertThat(conversacionRepository.buscar(palermo.getId(), ChannelName.MESSENGER, cliente)).isEmpty();
    }

    // ==================== Inbox ====================

    @Test
    @DisplayName("Inbox: responder a mano por Instagram usa su adapter y respeta la ventana de 24 h")
    void inbox_responderPorInstagram() throws Exception {
        enviarFirmado("instagram", TEL_PALERMO, instagram(cliente, "hola"));
        Long id = conversacion(ChannelName.INSTAGRAM_DM, cliente).getId();
        mvc.perform(como("admin_palermo", post(URL_INBOX + "/" + id + "/tomar"))).andExpect(status().isOk());

        mvc.perform(como("admin_palermo", post(URL_INBOX + "/" + id + "/responder")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"texto\":\"Te atiendo yo\"}")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.estadoEnvio").value("ENVIADO"));
        verify(instagramDmAdapter).send(eq(cliente), eq("Te atiendo yo"), any());

        InboxConversacion c = conversacion(ChannelName.INSTAGRAM_DM, cliente);
        c.setUltimoMensajeClienteEn(LocalDateTime.now().minusHours(25));
        conversacionRepository.saveAndFlush(c);
        mvc.perform(como("admin_palermo", get(URL_INBOX + "/" + id)))
                .andExpect(jsonPath("$.fueraDeVentana").value(true));
        mvc.perform(como("admin_palermo", post(URL_INBOX + "/" + id + "/responder")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"texto\":\"¿Seguís?\"}")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("Instagram")));
        verify(instagramDmAdapter, never()).send(anyString(), eq("¿Seguís?"), any());
    }

    @Test
    @DisplayName("derivar_a_humano en Messenger: el aviso sale por Messenger y la conversación queda en HUMANO")
    void messenger_derivarAHumano() throws Exception {
        enviarFirmado("messenger", TEL_PALERMO, messenger(cliente, "quiero hablar con alguien"));

        String resultado = burgerToolsService.execute("derivar_a_humano", "{\"motivo\":\"pide una persona\"}",
                new ToolExecutionContext(palermo, cliente, null, false, "m_x", false, null, ChannelName.MESSENGER));

        assertThat(resultado).contains("\"derivada\":true").contains("\"avisoEnviado\":true");
        verify(messengerAdapter).send(eq(cliente), eq(DerivacionHumanoService.AVISO_AL_CLIENTE), any());
        assertThat(conversacion(ChannelName.MESSENGER, cliente).getEstado()).isEqualTo(EstadoConversacion.HUMANO);
    }

    // ==================== Configuración ====================

    @Test
    @DisplayName("Config: ID de Instagram e interruptores viajan; el token de la página se guarda pero nunca sale en el GET")
    void config_sinExponerTokens() throws Exception {
        mvc.perform(como("admin_palermo", put(URL_CONFIG)).contentType(MediaType.APPLICATION_JSON)
                        .content("""
                            {"igAccountId":"17841499999","instagramDmActivo":false,"messengerActivo":true,
                             "fbPageAccessToken":"EAAG-secreto-de-prueba"}"""))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.igAccountId").value("17841499999"))
                .andExpect(jsonPath("$.instagramDmActivo").value(false))
                .andExpect(jsonPath("$.messengerActivo").value(true))
                .andExpect(jsonPath("$.fbConfigurado").value(true))
                .andExpect(content().string(not(containsString("EAAG-secreto-de-prueba"))));

        mvc.perform(como("admin_palermo", get(URL_CONFIG)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fbPageAccessToken").doesNotExist())
                .andExpect(jsonPath("$.igAccountId").value("17841499999"))
                .andExpect(content().string(not(containsString("EAAG-secreto-de-prueba"))));
    }
}
