package com.dioburger.integration;

import com.dioburger.ai.AgentEngineService;
import com.dioburger.ai.BurgerToolsService;
import com.dioburger.ai.MemoriaConversacionService;
import com.dioburger.ai.MessageBufferService;
import com.dioburger.ai.ToolExecutionContext;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.InstagramCommentAdapter;
import com.dioburger.channels.MetaSignatureVerifier;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.channels.WhatsAppAdapter;
import com.dioburger.inbox.AutorMensaje;
import com.dioburger.inbox.DerivacionHumanoService;
import com.dioburger.inbox.DevolucionAutomaticaInbox;
import com.dioburger.inbox.EstadoConversacion;
import com.dioburger.inbox.InboxConversacion;
import com.dioburger.inbox.InboxConversacionRepository;
import com.dioburger.inbox.InboxDTO;
import com.dioburger.inbox.InboxEventoPublicado;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Rol;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.UsuarioRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.dioburger.security.UsuarioPrincipal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.event.ApplicationEvents;
import org.springframework.test.context.event.RecordApplicationEvents;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.reactive.function.client.WebClient;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Inbox con toma de control humana (ADR-013), con JWT y Postgres reales.
 *
 * <p>El buffer de WhatsApp está mockeado para que entregue el mensaje en el acto (en
 * producción espera unos segundos, ver {@code MessageBufferServiceTest}) y el motor de IA devuelve una respuesta fija. Los adapters de Meta
 * están espiados y el {@link WebClient} mockeado: con {@code app.meta.dry-run-send=true} nada
 * sale hacia Graph API.</p>
 *
 * <p>Seed: Centro = BÁSICO (sin bot), Palermo = ESTÁNDAR (con bot), Recoleta = PREMIUM.
 * Cada test corre en una transacción que se revierte.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
@RecordApplicationEvents
class InboxIntegrationTest {

    static final String URL = "/api/local/inbox";
    static final String TEL_CENTRO = "+5491112345678";
    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";
    static final String RESPUESTA_BOT = "¡Hola! ¿Qué te preparo?";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired MetaSignatureVerifier verifier;
    @Autowired LocalRepository localRepository;
    @Autowired UsuarioRepository usuarioRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired InboxService inboxService;
    @Autowired InboxConversacionRepository conversacionRepository;
    @Autowired MemoriaConversacionService memoriaConversacionService;
    @Autowired ApplicationEvents eventos;
    @Autowired BurgerToolsService burgerToolsService;

    @MockBean MessageBufferService messageBufferService;
    @MockBean AgentEngineService agentEngineService;
    @MockBean WebClient webClient;
    @SpyBean WhatsAppAdapter whatsAppAdapter;
    @SpyBean InstagramCommentAdapter instagramCommentAdapter;

    Local palermo;
    String cliente;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        // Teléfono distinto por test: la memoria del dedupe de Meta vive mientras dure el contexto.
        cliente = "54911" + (10_000_000 + (int) (Math.random() * 89_999_999));

        doAnswer(inv -> {
            Consumer<NormalizedMessage> onFlush = inv.getArgument(2);
            onFlush.accept(inv.getArgument(1));
            return null;
        }).when(messageBufferService).buffer(any(), any(), any());
        when(agentEngineService.processMessage(any(), any(), anyBoolean())).thenReturn(RESPUESTA_BOT);
    }

    // ---------- helpers ----------

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        return req.header("Authorization", "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(username)));
    }

    MockHttpServletRequestBuilder postJson(String url, String body) {
        return post(url).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** Mensaje de WhatsApp firmado como lo manda Meta. */
    void webhookWhatsApp(String telefonoLocal, String de, String texto) throws Exception {
        String body = """
            {"object":"whatsapp_business_account","entry":[{"id":"1","changes":[{"field":"messages","value":{
              "messaging_product":"whatsapp",
              "contacts":[{"wa_id":"%s","profile":{"name":"Ana Cliente"}}],
              "messages":[{"from":"%s","id":"wamid.%s","type":"text","text":{"body":"%s"}}]
            }}]}]}""".formatted(de, de, UUID.randomUUID(), texto);
        String firma = MetaSignatureVerifier.PREFIJO
                + HexFormat.of().formatHex(verifier.firmar(body.getBytes(StandardCharsets.UTF_8)));
        mvc.perform(post("/api/webhooks/meta/whatsapp/" + telefonoLocal)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body)
                        .header("X-Hub-Signature-256", firma))
                .andExpect(status().isOk());
    }

    static NormalizedMessage whatsApp(String de, String texto) {
        return new NormalizedMessage(ChannelName.WHATSAPP, de, "Ana Cliente", texto, List.of(),
                "wamid." + UUID.randomUUID(), null, null, Instant.now());
    }

    /** Crea la conversación por el mismo camino que el webhook y devuelve su id. */
    Long conversacion(Local local, String de) {
        inboxService.registrarEntrante(local, whatsApp(de, "Hola, ¿están abiertos?"));
        return conversacionRepository.buscar(local.getId(), ChannelName.WHATSAPP, de).orElseThrow().getId();
    }

    InboxConversacion recargar(Long id) {
        return conversacionRepository.findById(id).orElseThrow();
    }

    Usuario crearUsuario(String username, Rol rol, Local local) {
        return usuarioRepository.save(Usuario.builder()
                .username(username).password(passwordEncoder.encode("x")).rol(rol).local(local).build());
    }

    // ==================== Flujo con el webhook real ====================

    @Test
    @DisplayName("Tomar → el bot no responde y el mensaje se guarda; devolver → vuelve a responder")
    void tomarCortaAlBotYDevolverLoReactiva() throws Exception {
        webhookWhatsApp(TEL_PALERMO, cliente, "hola");
        verify(agentEngineService, times(1)).processMessage(any(), any(), anyBoolean());
        verify(whatsAppAdapter, times(1)).send(eq(cliente), eq(RESPUESTA_BOT), any());

        Long id = conversacionRepository.buscar(palermo.getId(), ChannelName.WHATSAPP, cliente).orElseThrow().getId();
        mvc.perform(como("admin_palermo", get(URL + "/" + id + "/mensajes")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mensajes", hasSize(2)))
                .andExpect(jsonPath("$.mensajes[0].autor").value("CLIENTE"))
                .andExpect(jsonPath("$.mensajes[0].direccion").value("ENTRANTE"))
                .andExpect(jsonPath("$.mensajes[1].autor").value("BOT"))
                .andExpect(jsonPath("$.mensajes[1].texto").value(RESPUESTA_BOT));

        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("HUMANO"))
                .andExpect(jsonPath("$.tomadaPor").value("admin_palermo"));

        webhookWhatsApp(TEL_PALERMO, cliente, "¿hay alguien?");
        verify(agentEngineService, times(1)).processMessage(any(), any(), anyBoolean());
        verify(whatsAppAdapter, times(1)).send(anyString(), anyString(), any());
        assertThat(recargar(id).getUltimoMensajeTexto()).isEqualTo("¿hay alguien?");
        assertThat(recargar(id).getEstado()).isEqualTo(EstadoConversacion.HUMANO);
        // El mensaje que llegó con la conversación tomada queda en la memoria del bot.
        assertThat(memoriaConversacionService.recuperar(palermo, cliente))
                .anySatisfy(m -> {
                    assertThat(m.role()).isEqualTo("user");
                    assertThat(m.content()).isEqualTo("¿hay alguien?");
                });

        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/devolver")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("BOT"))
                .andExpect(jsonPath("$.tomadaPor").doesNotExist());

        webhookWhatsApp(TEL_PALERMO, cliente, "quiero una burger");
        verify(agentEngineService, times(2)).processMessage(any(), any(), anyBoolean());
        verify(whatsAppAdapter, times(2)).send(eq(cliente), eq(RESPUESTA_BOT), any());

        mvc.perform(como("admin_palermo", get(URL + "/" + id + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(5)));
    }

    @Test
    @DisplayName("Si la toman mientras el mensaje espera en el buffer, el bot no contesta")
    void tomadaDuranteElBuffer() throws Exception {
        Long id = conversacion(palermo, cliente);
        // El buffer "tarda": antes de entregar el mensaje, alguien toma la conversación.
        UsuarioPrincipal admin = (UsuarioPrincipal) userDetailsService.loadUserByUsername("admin_palermo");
        doAnswer(inv -> {
            inboxService.tomar(palermo, id, admin);
            Consumer<NormalizedMessage> onFlush = inv.getArgument(2);
            onFlush.accept(inv.getArgument(1));
            return null;
        }).when(messageBufferService).buffer(any(), any(), any());

        webhookWhatsApp(TEL_PALERMO, cliente, "hola de nuevo");

        verifyNoInteractions(agentEngineService);
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());
    }

    // ==================== Responder a mano ====================

    @Test
    @DisplayName("Responder tomada: 201, sale por el adapter en dry-run sin tocar Graph API y queda en el historial")
    void responderTomada() throws Exception {
        Long id = conversacion(palermo, cliente);
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());

        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"  Te atiendo yo  \"}")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.autor").value("HUMANO"))
                .andExpect(jsonPath("$.direccion").value("SALIENTE"))
                .andExpect(jsonPath("$.texto").value("Te atiendo yo"))
                .andExpect(jsonPath("$.usuario").value("admin_palermo"))
                .andExpect(jsonPath("$.estadoEnvio").value("ENVIADO"));

        verify(whatsAppAdapter).send(eq(cliente), eq("Te atiendo yo"), any());
        verifyNoInteractions(webClient); // dry-run: no hay request a Meta
        verifyNoInteractions(agentEngineService);

        InboxConversacion c = recargar(id);
        assertThat(c.getNoLeidos()).isZero();
        assertThat(c.getUltimoMensajeTexto()).isEqualTo("Te atiendo yo");
        assertThat(memoriaConversacionService.recuperar(palermo, cliente))
                .anySatisfy(m -> {
                    assertThat(m.role()).isEqualTo("assistant");
                    assertThat(m.content()).isEqualTo("Te atiendo yo");
                });
    }

    @Test
    @DisplayName("Responder sin tomar → 409 y no se envía nada")
    void responderSinTomar409() throws Exception {
        Long id = conversacion(palermo, cliente);

        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"hola\"}")))
                .andExpect(status().isConflict());

        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());
        assertThat(recargar(id).getUltimoMensajeTexto()).isEqualTo("Hola, ¿están abiertos?");
    }

    @Test
    @DisplayName("Tomada por otro ADMIN: tomar y responder → 409; devolver la libera")
    void tomadaPorOtro409() throws Exception {
        crearUsuario("admin2_palermo_test", Rol.ROLE_ADMIN, palermo);
        Long id = conversacion(palermo, cliente);
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());

        // Tomar de nuevo la propia es idempotente
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tomadaPor").value("admin_palermo"));

        mvc.perform(como("admin2_palermo_test", post(URL + "/" + id + "/tomar")))
                .andExpect(status().isConflict());
        mvc.perform(como("admin2_palermo_test", postJson(URL + "/" + id + "/responder", "{\"texto\":\"hola\"}")))
                .andExpect(status().isConflict());
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());

        mvc.perform(como("admin2_palermo_test", post(URL + "/" + id + "/devolver")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("BOT"));
        mvc.perform(como("admin2_palermo_test", post(URL + "/" + id + "/tomar")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tomadaPor").value("admin2_palermo_test"));
    }

    @Test
    @DisplayName("Respuesta vacía o de más de 4096 caracteres → 400")
    void validacionRespuesta() throws Exception {
        Long id = conversacion(palermo, cliente);
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());

        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"   \"}")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder",
                        "{\"texto\":\"" + "a".repeat(InboxDTO.MAX_TEXTO_RESPUESTA + 1) + "\"}")))
                .andExpect(status().isBadRequest());
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());
    }

    @Test
    @DisplayName("Comentario de Instagram: la respuesta a mano va al último comment_id del cliente")
    void responderComentario() throws Exception {
        String autor = "ig-" + UUID.randomUUID();
        inboxService.registrarEntrante(palermo, new NormalizedMessage(ChannelName.INSTAGRAM_COMMENT, autor, "ana.ig",
                "¿Precio?", List.of(), "comment-1-" + autor, "media-1", null, Instant.now()));
        inboxService.registrarEntrante(palermo, new NormalizedMessage(ChannelName.INSTAGRAM_COMMENT, autor, "ana.ig",
                "¿Hacen envíos?", List.of(), "comment-2-" + autor, "media-1", null, Instant.now()));
        Long id = conversacionRepository.buscar(palermo.getId(), ChannelName.INSTAGRAM_COMMENT, autor).orElseThrow().getId();

        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());
        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"Sí, a todo Palermo\"}")))
                .andExpect(status().isCreated());

        verify(instagramCommentAdapter).send(eq("comment-2-" + autor), eq("Sí, a todo Palermo"), any());
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());
        verifyNoInteractions(webClient);
    }

    // ==================== Listado y lectura ====================

    @Test
    @DisplayName("Listado: filtros por estado, canal y búsqueda; no leídos y marcar como leída")
    void listadoYFiltros() throws Exception {
        Long id = conversacion(palermo, cliente);
        inboxService.registrarEntrante(palermo, whatsApp(cliente, "Quiero dos dobles"));

        mvc.perform(como("admin_palermo", get(URL).param("q", cliente)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contenido", hasSize(1)))
                .andExpect(jsonPath("$.contenido[0].id").value(id))
                .andExpect(jsonPath("$.contenido[0].canal").value("WHATSAPP"))
                .andExpect(jsonPath("$.contenido[0].estado").value("BOT"))
                .andExpect(jsonPath("$.contenido[0].clienteNombre").value("Ana Cliente"))
                .andExpect(jsonPath("$.contenido[0].ultimoMensaje").value("Quiero dos dobles"))
                .andExpect(jsonPath("$.contenido[0].noLeidos").value(2))
                .andExpect(jsonPath("$.totalElementos").value(1));

        mvc.perform(como("admin_palermo", get(URL).param("q", cliente).param("estado", "HUMANO")))
                .andExpect(jsonPath("$.contenido", hasSize(0)));
        mvc.perform(como("admin_palermo", get(URL).param("q", cliente).param("canal", "INSTAGRAM_COMMENT")))
                .andExpect(jsonPath("$.contenido", hasSize(0)));
        mvc.perform(como("admin_palermo", get(URL).param("q", "dos dobles").param("canal", "WHATSAPP")))
                .andExpect(jsonPath("$.contenido[0].id").value(id));
        mvc.perform(como("admin_palermo", get(URL).param("estado", "CUALQUIERA")))
                .andExpect(status().isBadRequest());

        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/leer")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.noLeidos").value(0));
    }

    @Test
    @DisplayName("Mensajes paginados hacia atrás con antesDe")
    void mensajesPaginados() throws Exception {
        Long id = conversacion(palermo, cliente);
        for (int i = 1; i <= 4; i++) {
            inboxService.registrarEntrante(palermo, whatsApp(cliente, "mensaje " + i));
        }

        String json = mvc.perform(como("admin_palermo", get(URL + "/" + id + "/mensajes").param("limite", "3")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mensajes", hasSize(3)))
                .andExpect(jsonPath("$.mensajes[2].texto").value("mensaje 4"))
                .andExpect(jsonPath("$.hayAnteriores").value(true))
                .andReturn().getResponse().getContentAsString();
        long primero = com.jayway.jsonpath.JsonPath.<Number>read(json, "$.mensajes[0].id").longValue();

        mvc.perform(como("admin_palermo", get(URL + "/" + id + "/mensajes")
                        .param("limite", "3").param("antesDe", String.valueOf(primero))))
                .andExpect(jsonPath("$.mensajes", hasSize(2)))
                .andExpect(jsonPath("$.mensajes[0].texto").value("Hola, ¿están abiertos?"))
                .andExpect(jsonPath("$.hayAnteriores").value(false));
    }

    @Test
    @DisplayName("Tomar publica un evento para el topic del local")
    void eventoAlTomar() throws Exception {
        Long id = conversacion(palermo, cliente);
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());

        assertThat(eventos.stream(InboxEventoPublicado.class))
                .anySatisfy(e -> {
                    assertThat(e.telefonoLocal()).isEqualTo(TEL_PALERMO);
                    assertThat(e.evento().tipo()).isEqualTo(InboxDTO.TipoEvento.CONVERSACION_ACTUALIZADA);
                    assertThat(e.evento().conversacion().id()).isEqualTo(id);
                    assertThat(e.evento().conversacion().estado()).isEqualTo(EstadoConversacion.HUMANO);
                });
        assertThat(eventos.stream(InboxEventoPublicado.class))
                .anySatisfy(e -> assertThat(e.evento().tipo()).isEqualTo(InboxDTO.TipoEvento.MENSAJE_NUEVO));
    }

    // ==================== ADR-015: ventana de 24 h y envíos fallidos ====================

    @Test
    @DisplayName("WhatsApp fuera de la ventana de 24 h: el detalle lo marca y responder → 409 sin enviar; si el cliente escribe, se reabre")
    void fueraDeVentana409() throws Exception {
        Long id = conversacion(palermo, cliente);
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());
        InboxConversacion c = recargar(id);
        c.setUltimoMensajeClienteEn(LocalDateTime.now().minusHours(25));
        conversacionRepository.saveAndFlush(c);

        mvc.perform(como("admin_palermo", get(URL + "/" + id)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fueraDeVentana").value(true));
        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"¿Seguís ahí?\"}")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(containsString("24 h")));
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());

        inboxService.registrarEntrante(palermo, whatsApp(cliente, "Sí, acá estoy"));
        mvc.perform(como("admin_palermo", get(URL + "/" + id)))
                .andExpect(jsonPath("$.fueraDeVentana").value(false));
        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"¡Genial!\"}")))
                .andExpect(status().isCreated());
        verify(whatsAppAdapter).send(eq(cliente), eq("¡Genial!"), any());
    }

    @Test
    @DisplayName("Meta rechaza la respuesta a mano: 201 con estadoEnvio FALLIDO, queda marcada y no va a la memoria del bot")
    void respuestaAManoFallida() throws Exception {
        Long id = conversacion(palermo, cliente);
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());
        doReturn(ResultadoEnvio.fallido("(#131047) Re-engagement message"))
                .when(whatsAppAdapter).send(anyString(), anyString(), any());

        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"Te atiendo yo\"}")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.autor").value("HUMANO"))
                .andExpect(jsonPath("$.estadoEnvio").value("FALLIDO"));

        mvc.perform(como("admin_palermo", get(URL + "/" + id + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(2)))
                .andExpect(jsonPath("$.mensajes[1].texto").value("Te atiendo yo"))
                .andExpect(jsonPath("$.mensajes[1].estadoEnvio").value("FALLIDO"));
        assertThat(memoriaConversacionService.recuperar(palermo, cliente))
                .noneSatisfy(m -> assertThat(m.content()).isEqualTo("Te atiendo yo"));
    }

    @Test
    @DisplayName("Meta rechaza la respuesta del bot: queda en el inbox como FALLIDO y se avisa al local")
    void respuestaDelBotFallida() throws Exception {
        doReturn(ResultadoEnvio.fallido("token vencido"))
                .when(whatsAppAdapter).send(anyString(), anyString(), any());

        webhookWhatsApp(TEL_PALERMO, cliente, "hola");

        Long id = conversacionRepository.buscar(palermo.getId(), ChannelName.WHATSAPP, cliente).orElseThrow().getId();
        mvc.perform(como("admin_palermo", get(URL + "/" + id + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(2)))
                .andExpect(jsonPath("$.mensajes[1].autor").value("BOT"))
                .andExpect(jsonPath("$.mensajes[1].estadoEnvio").value("FALLIDO"));
        assertThat(eventos.stream(com.dioburger.event.BotErrorEvent.class))
                .anyMatch(e -> e.tipo() == com.dioburger.event.BotErrorEvent.Tipo.ENVIO_META
                        && e.localId().equals(palermo.getId()));
    }

    // ==================== ADR-015: derivar a humano ====================

    ToolExecutionContext contextoReal(String de) {
        return new ToolExecutionContext(palermo, de, "Ana Cliente", false, "wamid." + UUID.randomUUID());
    }

    @Test
    @DisplayName("derivar_a_humano: HUMANO sin dueño, aviso de sistema con el motivo, aviso al cliente y evento; un ADMIN la toma")
    void derivarAHumano() throws Exception {
        Long id = conversacion(palermo, cliente);

        String resultado = burgerToolsService.execute("derivar_a_humano",
                "{\"motivo\":\"reclamo por un pedido demorado\"}", contextoReal(cliente));

        assertThat(resultado).contains("\"derivada\":true").contains("\"yaEstabaDerivada\":false")
                .contains("\"avisoEnviado\":true");
        InboxConversacion c = recargar(id);
        assertThat(c.getEstado()).isEqualTo(EstadoConversacion.HUMANO);
        assertThat(c.getTomadaPor()).isNull();
        assertThat(c.getTomadaEn()).isNotNull();
        verify(whatsAppAdapter, times(1)).send(eq(cliente), eq(DerivacionHumanoService.AVISO_AL_CLIENTE), any());

        mvc.perform(como("admin_palermo", get(URL + "/" + id + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(3)))
                .andExpect(jsonPath("$.mensajes[1].autor").value("SISTEMA"))
                .andExpect(jsonPath("$.mensajes[1].direccion").value("SISTEMA"))
                .andExpect(jsonPath("$.mensajes[1].texto").value(containsString("reclamo por un pedido demorado")))
                .andExpect(jsonPath("$.mensajes[2].autor").value("BOT"))
                .andExpect(jsonPath("$.mensajes[2].texto").value(DerivacionHumanoService.AVISO_AL_CLIENTE))
                .andExpect(jsonPath("$.mensajes[2].estadoEnvio").value("ENVIADO"));

        assertThat(eventos.stream(InboxEventoPublicado.class))
                .anySatisfy(e -> {
                    assertThat(e.telefonoLocal()).isEqualTo(TEL_PALERMO);
                    assertThat(e.evento().conversacion().id()).isEqualTo(id);
                    assertThat(e.evento().conversacion().estado()).isEqualTo(EstadoConversacion.HUMANO);
                    assertThat(e.evento().conversacion().tomadaPorId()).isNull();
                    assertThat(e.evento().mensaje()).isNotNull();
                    assertThat(e.evento().mensaje().autor()).isEqualTo(AutorMensaje.SISTEMA);
                });

        // Derivar de nuevo no manda otro aviso.
        assertThat(burgerToolsService.execute("derivar_a_humano", "{\"motivo\":\"otra vez\"}", contextoReal(cliente)))
                .contains("\"yaEstabaDerivada\":true");
        verify(whatsAppAdapter, times(1)).send(anyString(), anyString(), any());

        // Sin dueño: cualquier ADMIN la toma normalmente y responde.
        mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("HUMANO"))
                .andExpect(jsonPath("$.tomadaPor").value("admin_palermo"));
        mvc.perform(como("admin_palermo", postJson(URL + "/" + id + "/responder", "{\"texto\":\"Hola, soy Marta\"}")))
                .andExpect(status().isCreated());
    }

    @Test
    @DisplayName("derivar_a_humano desde el webhook: el cliente recibe solo el aviso y el bot deja de responder")
    void derivarDesdeElWebhook() throws Exception {
        doAnswer(inv -> {
            NormalizedMessage m = inv.getArgument(0);
            Local local = inv.getArgument(1);
            burgerToolsService.execute("derivar_a_humano", "{\"motivo\":\"pide hablar con una persona\"}",
                    new ToolExecutionContext(local, m.senderId(), m.senderName(), false, m.externalMessageId()));
            return "Ya te paso con alguien";
        }).when(agentEngineService).processMessage(any(), any(), anyBoolean());

        webhookWhatsApp(TEL_PALERMO, cliente, "quiero hablar con una persona");

        verify(whatsAppAdapter, times(1)).send(eq(cliente), eq(DerivacionHumanoService.AVISO_AL_CLIENTE), any());
        verify(whatsAppAdapter, never()).send(anyString(), eq("Ya te paso con alguien"), any());
        InboxConversacion c = conversacionRepository.buscar(palermo.getId(), ChannelName.WHATSAPP, cliente).orElseThrow();
        assertThat(c.getEstado()).isEqualTo(EstadoConversacion.HUMANO);
        assertThat(c.getTomadaPor()).isNull();

        webhookWhatsApp(TEL_PALERMO, cliente, "¿hola?");
        verify(agentEngineService, times(1)).processMessage(any(), any(), anyBoolean());
    }

    @Test
    @DisplayName("derivar_a_humano en un comentario público → error y no toca el inbox")
    void derivarEnComentario() {
        String resultado = burgerToolsService.execute("derivar_a_humano", "{\"motivo\":\"x\"}",
                new ToolExecutionContext(palermo, "ig-autor", "ana.ig", true, "comment-1"));
        assertThat(resultado).contains("error");
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());
        verify(instagramCommentAdapter, never()).send(anyString(), anyString(), any());
    }

    // ==================== ADR-015: devolución automática ====================

    void tomadaHace(Long id, int horas) {
        InboxConversacion c = recargar(id);
        c.setTomadaEn(LocalDateTime.now().minusHours(horas));
        conversacionRepository.saveAndFlush(c);
    }

    @Test
    @DisplayName("Devolución automática: HUMANO sin actividad del local por más de 2 h vuelve al bot con aviso y evento")
    void devolucionAutomatica() throws Exception {
        Long inactiva = conversacion(palermo, cliente);
        Long conRespuesta = conversacion(palermo, cliente + "1");
        Long reciente = conversacion(palermo, cliente + "2");
        for (Long id : List.of(inactiva, conRespuesta, reciente)) {
            mvc.perform(como("admin_palermo", post(URL + "/" + id + "/tomar"))).andExpect(status().isOk());
        }
        // conRespuesta: tomada hace 3 h pero con una respuesta a mano recién.
        mvc.perform(como("admin_palermo", postJson(URL + "/" + conRespuesta + "/responder", "{\"texto\":\"Ya te ayudo\"}")))
                .andExpect(status().isCreated());
        tomadaHace(inactiva, 3);
        tomadaHace(conRespuesta, 3);

        // Apagada (0 minutos) no hace nada.
        assertThat(new DevolucionAutomaticaInbox(inboxService, 0).ejecutar(LocalDateTime.now())).isZero();
        assertThat(recargar(inactiva).getEstado()).isEqualTo(EstadoConversacion.HUMANO);

        int devueltas = new DevolucionAutomaticaInbox(inboxService, 120).ejecutar(LocalDateTime.now());

        assertThat(devueltas).isGreaterThanOrEqualTo(1);
        assertThat(recargar(inactiva).getEstado()).isEqualTo(EstadoConversacion.BOT);
        assertThat(recargar(inactiva).getTomadaPor()).isNull();
        assertThat(recargar(conRespuesta).getEstado()).isEqualTo(EstadoConversacion.HUMANO);
        assertThat(recargar(reciente).getEstado()).isEqualTo(EstadoConversacion.HUMANO);

        mvc.perform(como("admin_palermo", get(URL + "/" + inactiva + "/mensajes")))
                .andExpect(jsonPath("$.mensajes", hasSize(2)))
                .andExpect(jsonPath("$.mensajes[1].autor").value("SISTEMA"))
                .andExpect(jsonPath("$.mensajes[1].texto").value(InboxService.TEXTO_DEVUELTA_POR_INACTIVIDAD));
        assertThat(eventos.stream(InboxEventoPublicado.class))
                .anySatisfy(e -> {
                    assertThat(e.evento().conversacion().id()).isEqualTo(inactiva);
                    assertThat(e.evento().conversacion().estado()).isEqualTo(EstadoConversacion.BOT);
                    assertThat(e.evento().mensaje()).isNotNull();
                    assertThat(e.evento().mensaje().texto()).isEqualTo(InboxService.TEXTO_DEVUELTA_POR_INACTIVIDAD);
                });

        // De vuelta en BOT, el bot vuelve a contestar.
        webhookWhatsApp(TEL_PALERMO, cliente, "¿hola?");
        verify(agentEngineService, times(1)).processMessage(any(), any(), anyBoolean());
    }

    // ==================== Aislamiento, roles y plan ====================

    @Test
    @DisplayName("Conversación de Palermo: Recoleta no la ve (404) ni la lista; teléfono ajeno → 403; superadmin elige")
    void aislamientoPorLocal() throws Exception {
        Long id = conversacion(palermo, cliente);

        mvc.perform(como("admin_recoleta", get(URL + "/" + id))).andExpect(status().isNotFound());
        mvc.perform(como("admin_recoleta", get(URL + "/" + id + "/mensajes"))).andExpect(status().isNotFound());
        mvc.perform(como("admin_recoleta", post(URL + "/" + id + "/tomar"))).andExpect(status().isNotFound());
        mvc.perform(como("admin_recoleta", post(URL + "/" + id + "/devolver"))).andExpect(status().isNotFound());
        mvc.perform(como("admin_recoleta", postJson(URL + "/" + id + "/responder", "{\"texto\":\"hola\"}")))
                .andExpect(status().isNotFound());
        mvc.perform(como("admin_recoleta", get(URL).param("q", cliente)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.contenido", hasSize(0)));
        assertThat(recargar(id).getEstado()).isEqualTo(EstadoConversacion.BOT);

        mvc.perform(como("admin_palermo", get(URL).param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());

        mvc.perform(como("superadmin", get(URL + "/" + id).param("telefonoLocal", TEL_PALERMO)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.clienteId").value(cliente));
        mvc.perform(como("superadmin", get(URL + "/" + id).param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("COCINA y MOSTRADOR → 403 en todo el inbox")
    void rolesSinAcceso() throws Exception {
        crearUsuario("mostrador_inbox_test", Rol.ROLE_MOSTRADOR, palermo);
        Long id = conversacion(palermo, cliente);

        for (String usuario : List.of("cocina_palermo", "mostrador_inbox_test")) {
            mvc.perform(como(usuario, get(URL))).andExpect(status().isForbidden());
            mvc.perform(como(usuario, get(URL + "/" + id + "/mensajes"))).andExpect(status().isForbidden());
            mvc.perform(como(usuario, post(URL + "/" + id + "/tomar"))).andExpect(status().isForbidden());
        }
        assertThat(recargar(id).getEstado()).isEqualTo(EstadoConversacion.BOT);
    }

    @Test
    @DisplayName("Local BÁSICO (sin bot en el plan) → 402")
    void planSinBot402() throws Exception {
        mvc.perform(como("admin_centro", get(URL))).andExpect(status().isPaymentRequired());
        mvc.perform(como("superadmin", get(URL).param("telefonoLocal", TEL_CENTRO)))
                .andExpect(status().isPaymentRequired());
    }

    @Test
    @DisplayName("Sin token → 401/403")
    void sinToken() throws Exception {
        int status = mvc.perform(get(URL)).andReturn().getResponse().getStatus();
        assertThat(status).isIn(401, 403);
    }
}
