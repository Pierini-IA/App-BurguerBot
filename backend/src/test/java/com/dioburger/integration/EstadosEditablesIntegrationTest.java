package com.dioburger.integration;

import com.dioburger.ai.AgentEngineService;
import com.dioburger.ai.MessageBufferService;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.InstagramDmAdapter;
import com.dioburger.channels.MessengerAdapter;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.estados.AvisoClienteService;
import com.dioburger.estados.AvisoClienteService.Resultado;
import com.dioburger.inbox.AutorMensaje;
import com.dioburger.inbox.EstadoEnvio;
import com.dioburger.inbox.InboxConversacion;
import com.dioburger.inbox.InboxConversacionRepository;
import com.dioburger.inbox.InboxMensaje;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.*;
import com.dioburger.repository.ClienteRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.dioburger.service.ReportesService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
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

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-017 — estados editables v1, avisos al cliente por su canal y rubro como plantilla, con
 * JWT y Postgres reales. Mismos mocks que {@code CanalesInstagramMessengerIntegrationTest}
 * (comparten el contexto): adapters espiados con {@code app.meta.dry-run-send=true} y
 * {@link WebClient} mockeado, así que nada sale hacia Graph API.
 *
 * <p>Cada test corre en una transacción que se revierte: el aviso "después del commit" no se
 * dispara solo, así que se llama a {@link AvisoClienteService} directamente (el disparo después
 * del commit está en {@code CocinaControllerTest}).</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class EstadosEditablesIntegrationTest {

    static final String TEL_CENTRO = "+5491112345678";
    static final String TEL_PALERMO = "+5491187654321";
    static final String URL = "/api/local/estados";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired ClienteRepository clienteRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired InboxService inboxService;
    @Autowired InboxConversacionRepository conversacionRepository;
    @Autowired AvisoClienteService avisoClienteService;
    @Autowired ReportesService reportesService;
    @Autowired PersonalizacionBotService personalizacionBotService;
    @Autowired EntityManager em;

    @MockBean MessageBufferService messageBufferService;
    @MockBean AgentEngineService agentEngineService;
    @MockBean WebClient webClient;
    @SpyBean InstagramDmAdapter instagramDmAdapter;
    @SpyBean MessengerAdapter messengerAdapter;

    Local palermo;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefonoConConfiguracion(TEL_PALERMO).orElseThrow();
    }

    // ---------- helpers ----------

    MockHttpServletRequestBuilder como(String usuario, MockHttpServletRequestBuilder req) {
        return req.header("Authorization", "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(usuario)));
    }

    JsonNode flujo(String usuario, String telefonoLocal) throws Exception {
        var req = get(URL);
        if (telefonoLocal != null) {
            req.param("telefonoLocal", telefonoLocal);
        }
        String body = mvc.perform(como(usuario, req)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8);
        return objectMapper.readTree(body);
    }

    static JsonNode fase(JsonNode flujo, String fase) {
        for (JsonNode f : flujo.get("fases")) {
            if (f.get("fase").asText().equals(fase)) {
                return f;
            }
        }
        throw new AssertionError("Falta la fase " + fase);
    }

    static boolean hayTransicion(JsonNode flujo, String desde, String hacia) {
        for (JsonNode t : flujo.get("transiciones")) {
            if (t.get("desde").asText().equals(desde) && t.get("hacia").asText().equals(hacia)) {
                return true;
            }
        }
        return false;
    }

    /** Body del PUT con la configuración actual y los cambios pedidos sobre una fase. */
    String conCambio(JsonNode flujo, String fase, String nombre, String color, Boolean aviso, String texto, Boolean saltear) {
        var fases = objectMapper.createArrayNode();
        for (JsonNode f : flujo.get("fases")) {
            var n = objectMapper.createObjectNode();
            boolean esta = f.get("fase").asText().equals(fase);
            n.put("fase", f.get("fase").asText());
            n.put("nombre", esta && nombre != null ? nombre : f.get("nombre").asText());
            n.put("color", esta && color != null ? color : f.get("color").asText());
            n.put("avisoActivo", esta && aviso != null ? aviso : f.get("avisoActivo").asBoolean());
            n.put("avisoTexto", esta && texto != null ? texto : f.get("avisoTexto").isNull() ? null : f.get("avisoTexto").asText());
            n.put("salteado", esta && saltear != null ? saltear : f.get("salteado").asBoolean());
            fases.add(n);
        }
        return objectMapper.createObjectNode().set("fases", fases).toString();
    }

    MockHttpServletRequestBuilder put(String body) {
        return org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put(URL)
                .contentType(MediaType.APPLICATION_JSON).content(body);
    }

    Pedido pedidoBot(EstadoPedido estado, Modalidad modalidad, ChannelName canal, String clienteId) {
        Cliente cliente = clienteRepository.save(Cliente.builder().local(palermo)
                .nombre("Cliente " + canal.getNombreVisible()).telefono(clienteId).build());
        return pedidoRepository.save(Pedido.builder()
                .local(palermo).cliente(cliente).estado(estado).modalidad(modalidad)
                .medioPago(MedioPago.EFECTIVO).origenPedido(OrigenPedido.BOT).canal(canal)
                .total(new BigDecimal("12500")).horaPedido(LocalDateTime.now())
                .requestId(UUID.randomUUID().toString()).build());
    }

    void clienteEscribio(ChannelName canal, String clienteId) {
        inboxService.registrarEntrante(palermo, new NormalizedMessage(canal, clienteId, null, "hola",
                List.of(), "mid." + UUID.randomUUID(), null, null, Instant.now()));
    }

    List<InboxMensaje> mensajes(ChannelName canal, String clienteId) {
        InboxConversacion c = conversacionRepository.buscar(palermo.getId(), canal, clienteId).orElseThrow();
        return em.createQuery("select m from InboxMensaje m where m.conversacion.id = :id order by m.id", InboxMensaje.class)
                .setParameter("id", c.getId()).getResultList();
    }

    static String nuevoIgsid() {
        return "9" + (100_000_000_000_000L + (long) (Math.random() * 800_000_000_000_000L));
    }

    // ==================== Lectura y plantilla Clásico ====================

    @Test
    @DisplayName("Clásico: GET devuelve los nombres de siempre y la tabla de ADR-007/015 para los roles del panel")
    void clasicoPorDefecto() throws Exception {
        JsonNode f = flujo("cocina_palermo", null);

        assertThat(fase(f, "PENDIENTE").get("nombre").asText()).isEqualTo("Pendiente");
        assertThat(fase(f, "EN_PREPARACION").get("nombre").asText()).isEqualTo("En preparación");
        assertThat(fase(f, "LISTO").get("avisoActivo").asBoolean()).isTrue();
        assertThat(fase(f, "EN_CAMINO").get("salteable").asBoolean()).isTrue();
        assertThat(fase(f, "ENTREGADO").get("salteable").asBoolean()).isFalse();
        assertThat(f.get("transiciones")).hasSize(10);
        assertThat(hayTransicion(f, "EN_PREPARACION", "LISTO")).isTrue();
        assertThat(hayTransicion(f, "LISTO", "EN_CAMINO")).isTrue();
        assertThat(f.get("paleta").size()).isGreaterThanOrEqualTo(8);
    }

    // ==================== Edición ====================

    @Test
    @DisplayName("ADMIN edita nombre, color y aviso; el GET lo devuelve")
    void adminEdita() throws Exception {
        JsonNode antes = flujo("admin_palermo", null);
        mvc.perform(como("admin_palermo", put(conCambio(antes, "EN_PREPARACION", "Armando tu pote", "rosa", true,
                        "¡{nombre}, ya armamos tu pedido #{numero}!", null))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.fases[1].nombre").value("Armando tu pote"));

        JsonNode despues = flujo("mostrador_palermo", null);
        JsonNode prep = fase(despues, "EN_PREPARACION");
        assertThat(prep.get("nombre").asText()).isEqualTo("Armando tu pote");
        assertThat(prep.get("color").asText()).isEqualTo("rosa");
        assertThat(prep.get("avisoActivo").asBoolean()).isTrue();
        assertThat(prep.get("avisoTexto").asText()).isEqualTo("¡{nombre}, ya armamos tu pedido #{numero}!");
    }

    @Test
    @DisplayName("COCINA y MOSTRADOR leen pero no editan (403)")
    void cocinaNoEdita() throws Exception {
        JsonNode f = flujo("cocina_palermo", null);
        String body = conCambio(f, "LISTO", "Armado", null, null, null, null);
        mvc.perform(como("cocina_palermo", put(body))).andExpect(status().isForbidden());
        mvc.perform(como("mostrador_palermo", put(body))).andExpect(status().isForbidden());
        mvc.perform(como("cocina_palermo", post(URL + "/plantilla").contentType(MediaType.APPLICATION_JSON)
                .content("{\"plantilla\":\"HELADERIA\"}"))).andExpect(status().isForbidden());
        assertThat(fase(flujo("admin_palermo", null), "LISTO").get("nombre").asText()).isEqualTo("Listo");
    }

    @Test
    @DisplayName("Validaciones → 400: color fuera de la paleta, paso no salteable, preparación y listo a la vez, variable desconocida, aviso sin texto")
    void validaciones() throws Exception {
        JsonNode f = flujo("admin_palermo", null);
        mvc.perform(como("admin_palermo", put(conCambio(f, "LISTO", null, "#ff0000", null, null, null))))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", put(conCambio(f, "ENTREGADO", null, null, null, null, true))))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", put(conCambio(f, "LISTO", null, null, true, "Hola {cliente}", null))))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", put(conCambio(f, "PENDIENTE", null, null, true, "Recibido", null))))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", put(conCambio(f, "EN_CAMINO", null, null, true, " ", null))))
                .andExpect(status().isBadRequest());

        JsonNode sinPrep = objectMapper.readTree(mvc.perform(como("admin_palermo",
                        put(conCambio(f, "EN_PREPARACION", null, null, null, null, true))))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString(java.nio.charset.StandardCharsets.UTF_8));
        mvc.perform(como("admin_palermo", put(conCambio(sinPrep, "LISTO", null, null, null, null, true))))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Aislamiento: lo que edita Palermo no toca Centro, y admin_palermo no puede editar Centro")
    void aislamientoPorLocal() throws Exception {
        JsonNode f = flujo("admin_palermo", null);
        mvc.perform(como("admin_palermo", put(conCambio(f, "LISTO", "Armado", "cian", null, null, null))))
                .andExpect(status().isOk());

        assertThat(fase(flujo("admin_centro", null), "LISTO").get("nombre").asText()).isEqualTo("Listo");
        assertThat(fase(flujo("superadmin", TEL_CENTRO), "LISTO").get("nombre").asText()).isEqualTo("Listo");

        mvc.perform(como("admin_palermo", put(conCambio(f, "LISTO", "Hackeado", null, null, null, null))
                        .param("telefonoLocal", TEL_CENTRO)))
                .andExpect(status().isForbidden());
        assertThat(fase(flujo("admin_centro", null), "LISTO").get("nombre").asText()).isEqualTo("Listo");
    }

    // ==================== Pasos salteados ====================

    @Test
    @DisplayName("Saltear LISTO: la transición hacia LISTO desaparece y EN_PREPARACION avanza a ENTREGADO (retiro)")
    void saltearListo() throws Exception {
        JsonNode f = flujo("admin_palermo", null);
        mvc.perform(como("admin_palermo", put(conCambio(f, "LISTO", null, null, null, null, true))))
                .andExpect(status().isOk());

        JsonNode efectivo = flujo("cocina_palermo", null);
        assertThat(hayTransicion(efectivo, "EN_PREPARACION", "LISTO")).isFalse();
        assertThat(hayTransicion(efectivo, "EN_PREPARACION", "ENTREGADO")).isTrue();
        assertThat(hayTransicion(efectivo, "EN_PREPARACION", "EN_CAMINO")).isTrue();
        assertThat(fase(efectivo, "LISTO").get("salteado").asBoolean()).isTrue();

        Pedido pedido = pedidoBot(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR, ChannelName.WHATSAPP, "+54911" + System.nanoTime() % 100_000_000);
        mvc.perform(como("cocina_palermo", patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                .param("nuevoEstado", "LISTO"))).andExpect(status().isConflict());
        mvc.perform(como("mostrador_palermo", patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                .param("nuevoEstado", "ENTREGADO"))).andExpect(status().isOk());
        em.flush();
        em.clear();
        assertThat(pedidoRepository.findById(pedido.getId()).orElseThrow().getEstado()).isEqualTo(EstadoPedido.ENTREGADO);
    }

    // ==================== Avisos al cliente ====================

    @Test
    @DisplayName("Aviso dentro de 24 h: sale por Instagram (dry-run), no por otro canal, y queda en el inbox como ENVIADO")
    void avisoDentroDeVentana() {
        String igsid = nuevoIgsid();
        clienteEscribio(ChannelName.INSTAGRAM_DM, igsid);
        Pedido pedido = pedidoBot(EstadoPedido.LISTO, Modalidad.RETIRAR, ChannelName.INSTAGRAM_DM, igsid);

        Resultado resultado = avisoClienteService.avisar(pedido.getId(), EstadoPedido.LISTO);

        assertThat(resultado).isEqualTo(Resultado.ENVIADO);
        String esperado = "¡Hola! Tu pedido #" + pedido.getId() + " ya está listo para retirar en " + palermo.getNombre() + ".";
        verify(instagramDmAdapter).send(eq(igsid), eq(esperado), any());
        verify(messengerAdapter, never()).send(any(), any(), any());
        verifyNoInteractions(webClient);
        InboxMensaje ultimo = mensajes(ChannelName.INSTAGRAM_DM, igsid).getLast();
        assertThat(ultimo.getAutor()).isEqualTo(AutorMensaje.BOT);
        assertThat(ultimo.getTexto()).isEqualTo(esperado);
        assertThat(ultimo.getEstadoEnvio()).isEqualTo(EstadoEnvio.ENVIADO);
    }

    @Test
    @DisplayName("Aviso fuera de la ventana de 24 h: no se envía y queda un aviso de sistema en el inbox")
    void avisoFueraDeVentana() {
        String psid = nuevoIgsid();
        clienteEscribio(ChannelName.MESSENGER, psid);
        InboxConversacion c = conversacionRepository.buscar(palermo.getId(), ChannelName.MESSENGER, psid).orElseThrow();
        c.setUltimoMensajeClienteEn(LocalDateTime.now().minusHours(25));
        conversacionRepository.saveAndFlush(c);
        Pedido pedido = pedidoBot(EstadoPedido.EN_CAMINO, Modalidad.DELIVERY, ChannelName.MESSENGER, psid);

        Resultado resultado = avisoClienteService.avisar(pedido.getId(), EstadoPedido.EN_CAMINO);

        assertThat(resultado).isEqualTo(Resultado.FUERA_DE_VENTANA);
        verify(messengerAdapter, never()).send(any(), any(), any());
        InboxMensaje ultimo = mensajes(ChannelName.MESSENGER, psid).getLast();
        assertThat(ultimo.getAutor()).isEqualTo(AutorMensaje.SISTEMA);
        assertThat(ultimo.getTexto()).contains("no enviado").contains("24 h");
    }

    @Test
    @DisplayName("Meta rechaza el aviso: el cambio de estado queda hecho y el mensaje queda FALLIDO en el inbox")
    void avisoFallidoNoRompeElCambio() throws Exception {
        String igsid = nuevoIgsid();
        clienteEscribio(ChannelName.INSTAGRAM_DM, igsid);
        Pedido pedido = pedidoBot(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR, ChannelName.INSTAGRAM_DM, igsid);
        doReturn(ResultadoEnvio.fallido("(#10) Fuera de la ventana")).when(instagramDmAdapter).send(any(), any(), any());

        mvc.perform(como("cocina_palermo", patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                .param("nuevoEstado", "LISTO"))).andExpect(status().isOk());
        Resultado resultado = avisoClienteService.avisar(pedido.getId(), EstadoPedido.LISTO);

        assertThat(resultado).isEqualTo(Resultado.FALLIDO);
        em.flush();
        em.clear();
        assertThat(pedidoRepository.findById(pedido.getId()).orElseThrow().getEstado()).isEqualTo(EstadoPedido.LISTO);
        assertThat(mensajes(ChannelName.INSTAGRAM_DM, igsid).getLast().getEstadoEnvio()).isEqualTo(EstadoEnvio.FALLIDO);
    }

    @Test
    @DisplayName("No avisa: aviso apagado, LISTO en delivery, ni pedidos cargados en el panel")
    void avisosQueNoAplican() {
        String tel = "+54911" + System.nanoTime() % 100_000_000;
        clienteEscribio(ChannelName.WHATSAPP, tel);

        Pedido enPreparacion = pedidoBot(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR, ChannelName.WHATSAPP, tel);
        assertThat(avisoClienteService.avisar(enPreparacion.getId(), EstadoPedido.EN_PREPARACION)).isEqualTo(Resultado.NO_APLICA);

        Pedido delivery = pedidoBot(EstadoPedido.LISTO, Modalidad.DELIVERY, ChannelName.WHATSAPP, tel + "1");
        assertThat(avisoClienteService.avisar(delivery.getId(), EstadoPedido.LISTO)).isEqualTo(Resultado.NO_APLICA);

        Pedido panel = pedidoRepository.save(Pedido.builder().local(palermo).cliente(delivery.getCliente())
                .estado(EstadoPedido.LISTO).modalidad(Modalidad.RETIRAR).medioPago(MedioPago.EFECTIVO)
                .origenPedido(OrigenPedido.LOCAL).total(BigDecimal.TEN).horaPedido(LocalDateTime.now())
                .requestId(UUID.randomUUID().toString()).build());
        assertThat(avisoClienteService.avisar(panel.getId(), EstadoPedido.LISTO)).isEqualTo(Resultado.NO_APLICA);
    }

    // ==================== Rubro al dar de alta ====================

    @Test
    @DisplayName("Alta de local con rubro Heladería: guarda el rubro, precarga sus estados y el saludo del bot")
    void altaConRubro() throws Exception {
        String tel = "+5491170" + (100000 + (int) (Math.random() * 800000));
        mvc.perform(como("superadmin", post("/api/superadmin/locales").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"nombre":"Lucca Helados","direccion":"Av. Siempreviva 742","telefono":"%s","rubro":"HELADERIA"}
                                """.formatted(tel))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.rubro").value("HELADERIA"));

        JsonNode f = flujo("superadmin", tel);
        assertThat(f.get("rubro").asText()).isEqualTo("HELADERIA");
        assertThat(fase(f, "EN_PREPARACION").get("nombre").asText()).isEqualTo("Armando tu pote");
        assertThat(fase(f, "EN_PREPARACION").get("avisoActivo").asBoolean()).isTrue();
        Local nuevo = localRepository.findByTelefonoConConfiguracion(tel).orElseThrow();
        assertThat(personalizacionBotService.obtener(nuevo).getMensajes().getSaludo()).contains("gustos");
    }

    @Test
    @DisplayName("Alta sin rubro: Clásico")
    void altaSinRubro() throws Exception {
        String tel = "+5491171" + (100000 + (int) (Math.random() * 800000));
        mvc.perform(como("superadmin", post("/api/superadmin/locales").contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"nombre":"Local Nuevo","direccion":"Calle Falsa 123","telefono":"%s"}
                                """.formatted(tel))))
                .andExpect(status().isCreated());
        JsonNode f = flujo("superadmin", tel);
        assertThat(f.get("rubro").isNull()).isTrue();
        assertThat(fase(f, "LISTO").get("nombre").asText()).isEqualTo("Listo");
    }

    // ==================== Reportes ====================

    @Test
    @DisplayName("Los ingresos no cambian con nombres custom ni pasos salteados (se cuentan por fase, L8)")
    void reportesIgualesConNombresCustom() throws Exception {
        String tel = "+54911" + System.nanoTime() % 100_000_000;
        pedidoBot(EstadoPedido.PENDIENTE, Modalidad.RETIRAR, ChannelName.WHATSAPP, tel);
        pedidoBot(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR, ChannelName.WHATSAPP, tel + "1");
        pedidoBot(EstadoPedido.ENTREGADO, Modalidad.DELIVERY, ChannelName.WHATSAPP, tel + "2");
        pedidoBot(EstadoPedido.CANCELADO, Modalidad.RETIRAR, ChannelName.WHATSAPP, tel + "3");
        BigDecimal antes = ReportesService.sumarIngresos(reportesService.pedidosDelPeriodo(palermo, LocalDate.now(), LocalDate.now()));

        mvc.perform(como("admin_palermo", post(URL + "/plantilla").contentType(MediaType.APPLICATION_JSON)
                .content("{\"plantilla\":\"ROTISERIA\"}"))).andExpect(status().isOk());
        JsonNode f = flujo("admin_palermo", null);
        mvc.perform(como("admin_palermo", put(conCambio(f, "ENTREGADO", "Retirado", "verde", null, null, null))))
                .andExpect(status().isOk());

        em.flush();
        em.clear();
        BigDecimal despues = ReportesService.sumarIngresos(reportesService.pedidosDelPeriodo(palermo, LocalDate.now(), LocalDate.now()));
        assertThat(despues).isEqualByComparingTo(antes);
        assertThat(fase(flujo("admin_palermo", null), "EN_PREPARACION").get("salteado").asBoolean()).isTrue();
    }
}
