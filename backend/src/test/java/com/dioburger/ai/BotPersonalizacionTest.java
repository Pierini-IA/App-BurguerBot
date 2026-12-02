package com.dioburger.ai;

import com.dioburger.channels.FacebookCommentAdapter;
import com.dioburger.channels.InstagramCommentAdapter;
import com.dioburger.channels.WhatsAppAdapter;
import com.dioburger.inbox.InboxConversacionRepository;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Producto;
import com.dioburger.repository.ConversacionMensajeRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.repository.ReservaRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.hasSize;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L10 — personalización del bot y simulador (ADR-010), con JWT y Postgres reales.
 * OpenAI está mockeado (no hay clave en tests) y los adapters de Meta espiados para
 * verificar que el simulador no envía nada.
 *
 * <p>Seed: Centro = BASICO (sin bot), Palermo = ESTANDAR (con bot, delivery y reservas),
 * Recoleta = PREMIUM.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class BotPersonalizacionTest {

    static final String URL = "/api/local/mi-local/bot";
    static final String URL_SIM = URL + "/simulacion";
    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired com.dioburger.service.PromocionService promocionService;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired ObjectMapper objectMapper;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ReservaRepository reservaRepository;
    @Autowired ConversacionMensajeRepository conversacionMensajeRepository;
    @Autowired InboxConversacionRepository inboxConversacionRepository;

    @MockBean OpenAiClient openAiClient;
    @SpyBean WhatsAppAdapter whatsAppAdapter;
    @SpyBean InstagramCommentAdapter instagramCommentAdapter;
    @SpyBean FacebookCommentAdapter facebookCommentAdapter;

    @BeforeEach
    void respuestaPorDefecto() {
        when(openAiClient.chatCompletion(any(), any(), any()))
                .thenReturn(new ChatCompletionResult("¡Hola! ¿Qué te preparo?", null, "stop"));
    }

    private MockHttpServletRequestBuilder como(MockHttpServletRequestBuilder req, String username) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return req.header("Authorization", "Bearer " + token);
    }

    private MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder req, Object body) throws Exception {
        return req.contentType(MediaType.APPLICATION_JSON).content(
                body instanceof String s ? s : objectMapper.writeValueAsString(body));
    }

    private static Map<String, Object> borrador(String nombreBot) {
        return Map.of(
                "plantilla", "CANCHERA",
                "voz", Map.of("nombreBot", nombreBot, "tono", "CANCHERO", "emojis", "MUCHOS"),
                "mensajes", Map.of("saludo", "¡Buenas! ¿Qué te pinta hoy?"),
                "negocio", Map.of("zonasEnvio", List.of("Palermo", "Villa Crespo"), "costoEnvio", 1200,
                        "mediosPago", List.of("EFECTIVO", "QR"), "notas", "Hay opción sin TACC"));
    }

    private static Map<String, Object> simulacion(Object personalizacion, int cantidadMensajes) {
        List<Map<String, String>> mensajes = new ArrayList<>();
        for (int i = 0; i < cantidadMensajes; i++) {
            // impar de atrás para adelante: el último siempre es del cliente
            boolean cliente = (cantidadMensajes - 1 - i) % 2 == 0;
            mensajes.add(Map.of("rol", cliente ? "CLIENTE" : "BOT", "texto", cliente ? "Quiero una burger" : "Dale"));
        }
        return personalizacion == null
                ? Map.of("mensajes", mensajes)
                : Map.of("personalizacion", personalizacion, "mensajes", mensajes);
    }

    // ==================== Permisos y aislamiento ====================

    @Test
    @DisplayName("COCINA no lee, no guarda, no ve plantillas ni simula → 403")
    void cocina_403() throws Exception {
        mvc.perform(como(get(URL), "cocina_palermo")).andExpect(status().isForbidden());
        mvc.perform(como(json(put(URL), borrador("Pepe")), "cocina_palermo")).andExpect(status().isForbidden());
        mvc.perform(como(get(URL + "/plantillas"), "cocina_palermo")).andExpect(status().isForbidden());
        mvc.perform(como(json(post(URL_SIM), simulacion(null, 1)), "cocina_palermo")).andExpect(status().isForbidden());
        verifyNoInteractions(openAiClient);
    }

    @Test
    @DisplayName("Sin personalización guardada: GET devuelve los defaults (todos los medios de pago)")
    void get_defaults() throws Exception {
        mvc.perform(como(get(URL), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.voz.tono").value("AMABLE"))
                .andExpect(jsonPath("$.voz.registro").value("VOS"))
                .andExpect(jsonPath("$.voz.emojis").value("POCOS"))
                .andExpect(jsonPath("$.voz.largoRespuesta").value("CORTO"))
                .andExpect(jsonPath("$.voz.estiloCierre").value("NINGUNO"))
                .andExpect(jsonPath("$.negocio.mediosPago", hasSize(5)))
                .andExpect(jsonPath("$.negocio.zonasEnvio", hasSize(0)));
    }

    @Test
    @DisplayName("ADMIN guarda y relee; otro local no lo ve; pedir otro local por teléfono → 403")
    void put_aisladoPorLocal() throws Exception {
        mvc.perform(como(json(put(URL), borrador("Pancho")), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.voz.nombreBot").value("Pancho"))
                .andExpect(jsonPath("$.voz.registro").value("VOS")) // null → default
                .andExpect(jsonPath("$.negocio.mediosPago", hasSize(2)))
                .andExpect(jsonPath("$.negocio.costoEnvio").value(1200));

        mvc.perform(como(get(URL), "admin_palermo"))
                .andExpect(jsonPath("$.voz.nombreBot").value("Pancho"))
                .andExpect(jsonPath("$.plantilla").value("CANCHERA"))
                .andExpect(jsonPath("$.negocio.notas").value("Hay opción sin TACC"));

        mvc.perform(como(get(URL), "admin_recoleta"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.voz.nombreBot").doesNotExist())
                .andExpect(jsonPath("$.voz.tono").value("AMABLE"));

        mvc.perform(como(get(URL).param("telefonoLocal", TEL_RECOLETA), "admin_palermo"))
                .andExpect(status().isForbidden());
        mvc.perform(como(json(put(URL).param("telefonoLocal", TEL_RECOLETA), borrador("Intruso")), "admin_palermo"))
                .andExpect(status().isForbidden());
        mvc.perform(como(get(URL), "admin_recoleta"))
                .andExpect(jsonPath("$.voz.nombreBot").doesNotExist());
    }

    @Test
    @DisplayName("SUPERADMIN elige el local por teléfono")
    void superadmin() throws Exception {
        mvc.perform(como(json(put(URL).param("telefonoLocal", TEL_RECOLETA), borrador("Rita")), "superadmin"))
                .andExpect(status().isOk());
        mvc.perform(como(get(URL), "admin_recoleta"))
                .andExpect(jsonPath("$.voz.nombreBot").value("Rita"));
    }

    @Test
    @DisplayName("Plantillas: Clásica, Canchera, Premium y Ágil con su voz")
    void plantillas() throws Exception {
        mvc.perform(como(get(URL + "/plantillas"), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(4)))
                .andExpect(jsonPath("$[0].id").value("CLASICA"))
                .andExpect(jsonPath("$[1].id").value("CANCHERA"))
                .andExpect(jsonPath("$[2].id").value("PREMIUM"))
                .andExpect(jsonPath("$[2].voz.registro").value("USTED"))
                .andExpect(jsonPath("$[3].id").value("AGIL"))
                .andExpect(jsonPath("$[3].nombre").value("Ágil"));
    }

    // ==================== Validación ====================

    @Test
    @DisplayName("Campos fuera de límite o valores desconocidos → 400 y no se guarda nada")
    void validacion_400() throws Exception {
        String largo = "x".repeat(501);
        mvc.perform(como(json(put(URL), Map.of("negocio", Map.of("notas", largo))), "admin_palermo"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.validationErrors['negocio.notas']").exists());
        mvc.perform(como(json(put(URL), Map.of("voz", Map.of("nombreBot", "n".repeat(41)))), "admin_palermo"))
                .andExpect(status().isBadRequest());
        mvc.perform(como(json(put(URL), Map.of("mensajes", Map.of("saludo", "s".repeat(301)))), "admin_palermo"))
                .andExpect(status().isBadRequest());
        List<String> zonas = new ArrayList<>();
        for (int i = 0; i < 21; i++) zonas.add("Zona " + i);
        mvc.perform(como(json(put(URL), Map.of("negocio", Map.of("zonasEnvio", zonas))), "admin_palermo"))
                .andExpect(status().isBadRequest());
        mvc.perform(como(json(put(URL), Map.of("negocio", Map.of("costoEnvio", -1))), "admin_palermo"))
                .andExpect(status().isBadRequest());
        mvc.perform(como(json(put(URL), "{\"voz\":{\"tono\":\"PIRATA\"}}"), "admin_palermo"))
                .andExpect(status().isBadRequest());
        mvc.perform(como(json(put(URL), "{\"negocio\":{\"mediosPago\":[\"BITCOIN\"]}}"), "admin_palermo"))
                .andExpect(status().isBadRequest());

        mvc.perform(como(get(URL), "admin_palermo"))
                .andExpect(jsonPath("$.negocio.notas").doesNotExist())
                .andExpect(jsonPath("$.voz.tono").value("AMABLE"));
    }

    // ==================== Simulación ====================

    @Test
    @DisplayName("Simulación: el modelo pide crear_pedido y crear_reserva → 0 filas nuevas, 0 envíos a Meta, borrador sin guardar")
    void simulacion_sinEfectos() throws Exception {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        Producto producto = productoRepository.findByLocal(palermo).stream()
                .filter(p -> !Boolean.TRUE.equals(p.getEstaAgotado()) && !Boolean.TRUE.equals(p.getEsExtra()))
                .findFirst().orElseThrow();

        String argsPedido = objectMapper.writeValueAsString(Map.of(
                "modalidad", "DELIVERY", "direccion_envio", "Gorriti 1234", "medio_pago", "QR",
                "items", List.of(Map.of("producto_id", producto.getId(), "cantidad", 2))));
        String argsReserva = "{\"hora_reserva\":\"2026-12-24T21:00:00\",\"numero_personas\":4}";
        when(openAiClient.chatCompletion(any(), any(), any()))
                .thenReturn(new ChatCompletionResult(null, List.of(
                        new ToolCall("call_1", "crear_pedido", argsPedido),
                        new ToolCall("call_2", "crear_reserva", argsReserva)), "tool_calls"))
                .thenReturn(new ChatCompletionResult("¡Listo, Pancho te lo manda!", null, "stop"));

        long pedidos = pedidoRepository.count();
        long reservas = reservaRepository.count();
        long memoria = conversacionMensajeRepository.count();

        mvc.perform(como(json(post(URL_SIM), simulacion(borrador("Pancho"), 3)), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.respuesta").value("¡Listo, Pancho te lo manda!"))
                .andExpect(jsonPath("$.acciones", hasSize(2)))
                .andExpect(jsonPath("$.acciones[0].tool").value("crear_pedido"))
                .andExpect(jsonPath("$.acciones[0].simulada").value(true))
                .andExpect(jsonPath("$.acciones[0].argumentos.medio_pago").value("QR"))
                .andExpect(jsonPath("$.acciones[0].resultado.estado").value("PENDIENTE"))
                // Precio de venta (promo si está vigente) × 2 + envío de 1200, igual que el pedido real.
                .andExpect(jsonPath("$.acciones[0].resultado.total")
                        .value(promocionService.precioDeVenta(producto).multiply(java.math.BigDecimal.valueOf(2))
                                .add(java.math.BigDecimal.valueOf(1200)).doubleValue()))
                .andExpect(jsonPath("$.acciones[0].resultado.costoEnvio").value(1200))
                .andExpect(jsonPath("$.acciones[1].tool").value("crear_reserva"))
                .andExpect(jsonPath("$.acciones[1].resultado.estado").value("CONFIRMADA"))
                .andExpect(jsonPath("$.mensajesUsados").value(3))
                .andExpect(jsonPath("$.limiteMensajes").value(15));

        assertThat(pedidoRepository.count()).isEqualTo(pedidos);
        assertThat(reservaRepository.count()).isEqualTo(reservas);
        assertThat(conversacionMensajeRepository.count()).isEqualTo(memoria);
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());
        verify(instagramCommentAdapter, never()).send(anyString(), anyString(), any());
        verify(facebookCommentAdapter, never()).send(anyString(), anyString(), any());

        // el prompt usó el borrador (nombre, voz y medios de pago) y el historial completo
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ChatMessage>> mensajes = ArgumentCaptor.forClass(List.class);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ToolDefinition>> tools = ArgumentCaptor.forClass(List.class);
        verify(openAiClient, org.mockito.Mockito.times(2)).chatCompletion(mensajes.capture(), tools.capture(), any());
        String systemPrompt = mensajes.getAllValues().get(0).get(0).content();
        assertThat(systemPrompt).contains("Tu nombre es \"Pancho\"").contains("Medios de pago aceptados: efectivo, QR");
        assertThat(mensajes.getAllValues().get(0).get(1).role()).isEqualTo("user");
        assertThat(mensajes.getAllValues().get(0).get(2).role()).isEqualTo("assistant");
        assertThat(tools.getAllValues().get(0).toString()).contains("[EFECTIVO, QR]");

        // el borrador no se guardó
        mvc.perform(como(get(URL), "admin_palermo")).andExpect(jsonPath("$.voz.nombreBot").doesNotExist());
    }

    @Test
    @DisplayName("Simulación: medio de pago fuera del borrador → la tool devuelve error, nada se persiste")
    void simulacion_medioPagoNoAceptado() throws Exception {
        String args = "{\"modalidad\":\"RETIRAR\",\"medio_pago\":\"TARJETA_CREDITO\",\"items\":[{\"producto_id\":1,\"cantidad\":1}]}";
        when(openAiClient.chatCompletion(any(), any(), any()))
                .thenReturn(new ChatCompletionResult(null, List.of(new ToolCall("c", "crear_pedido", args)), "tool_calls"))
                .thenReturn(new ChatCompletionResult("Solo efectivo o QR", null, "stop"));
        long pedidos = pedidoRepository.count();

        mvc.perform(como(json(post(URL_SIM), simulacion(borrador("Pancho"), 1)), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.acciones[0].resultado.error").exists());
        assertThat(pedidoRepository.count()).isEqualTo(pedidos);
    }

    @Test
    @DisplayName("Simulación: derivar_a_humano no toca el inbox ni envía nada y vuelve con simulada: true")
    void simulacion_derivarAHumano() throws Exception {
        when(openAiClient.chatCompletion(any(), any(), any()))
                .thenReturn(new ChatCompletionResult(null, List.of(
                        new ToolCall("c", "derivar_a_humano", "{\"motivo\":\"quiere hablar con el dueño\"}")), "tool_calls"))
                .thenReturn(new ChatCompletionResult("Ya te paso con alguien del local", null, "stop"));
        long conversaciones = inboxConversacionRepository.count();

        mvc.perform(como(json(post(URL_SIM), simulacion(null, 1)), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.acciones", hasSize(1)))
                .andExpect(jsonPath("$.acciones[0].tool").value("derivar_a_humano"))
                .andExpect(jsonPath("$.acciones[0].simulada").value(true))
                .andExpect(jsonPath("$.acciones[0].resultado.simulada").value(true))
                .andExpect(jsonPath("$.acciones[0].resultado.derivada").value(true))
                .andExpect(jsonPath("$.acciones[0].resultado.motivo").value("quiere hablar con el dueño"));

        assertThat(inboxConversacionRepository.count()).isEqualTo(conversaciones);
        verify(whatsAppAdapter, never()).send(anyString(), anyString(), any());

        // La tool se ofrece en WhatsApp/simulador y el prompt dice cuándo usarla.
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ChatMessage>> mensajes = ArgumentCaptor.forClass(List.class);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<ToolDefinition>> tools = ArgumentCaptor.forClass(List.class);
        verify(openAiClient, org.mockito.Mockito.times(2)).chatCompletion(mensajes.capture(), tools.capture(), any());
        assertThat(tools.getAllValues().get(0)).anySatisfy(t -> assertThat(t.name()).isEqualTo("derivar_a_humano"));
        assertThat(mensajes.getAllValues().get(0).get(0).content()).contains("derivar_a_humano");
    }

    @Test
    @DisplayName("Simulación: 15 mensajes OK, 16 → 400; último mensaje del bot → 400")
    void simulacion_limiteMensajes() throws Exception {
        mvc.perform(como(json(post(URL_SIM), simulacion(null, 15)), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.respuesta").value("¡Hola! ¿Qué te preparo?"));
        mvc.perform(como(json(post(URL_SIM), simulacion(null, 16)), "admin_palermo"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.validationErrors.mensajes").exists());
        mvc.perform(como(json(post(URL_SIM), Map.of("mensajes", List.of())), "admin_palermo"))
                .andExpect(status().isBadRequest());
        mvc.perform(como(json(post(URL_SIM), Map.of("mensajes", List.of(
                        Map.of("rol", "CLIENTE", "texto", "hola"), Map.of("rol", "BOT", "texto", "hola")))), "admin_palermo"))
                .andExpect(status().isBadRequest());
        mvc.perform(como(json(post(URL_SIM), Map.of("mensajes", List.of(
                        Map.of("rol", "CLIENTE", "texto", "x".repeat(1001))))), "admin_palermo"))
                .andExpect(status().isBadRequest());
        verify(openAiClient, org.mockito.Mockito.times(1)).chatCompletion(any(), any(), any());
    }

    @Test
    @DisplayName("Simulación sin BOT_WHATSAPP en el plan (BASICO) → 402; el borrador inválido → 400")
    void simulacion_sinPlan_402() throws Exception {
        mvc.perform(como(json(post(URL_SIM), simulacion(null, 1)), "admin_centro"))
                .andExpect(status().isPaymentRequired());
        mvc.perform(como(json(post(URL_SIM), simulacion(Map.of("voz", Map.of("nombreBot", "n".repeat(41))), 1)),
                        "admin_palermo"))
                .andExpect(status().isBadRequest());
        verifyNoInteractions(openAiClient);
    }

    @Test
    @DisplayName("Simulación de otro local por teléfono → 403")
    void simulacion_otroLocal_403() throws Exception {
        mvc.perform(como(json(post(URL_SIM).param("telefonoLocal", TEL_RECOLETA), simulacion(null, 1)), "admin_palermo"))
                .andExpect(status().isForbidden());
        verifyNoInteractions(openAiClient);
    }
}
