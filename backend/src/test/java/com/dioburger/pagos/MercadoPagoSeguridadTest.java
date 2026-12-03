package com.dioburger.pagos;

import com.dioburger.model.entity.Local;
import com.dioburger.repository.LocalRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDateTime;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Seguridad de Mercado Pago (ADR-021): el webhook es público pero exige firma si el local cargó
 * la clave secreta; la conexión solo la ven y cambian ADMIN/SUPERADMIN; el token nunca sale.
 * La API de Mercado Pago está mockeada ({@link MercadoPagoClient}): no hay red.
 *
 * <p>Sin {@code @Transactional}: el webhook procesa en otro hilo y tiene que ver la cuenta
 * guardada. Cada test borra la cuenta de Palermo al terminar.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
class MercadoPagoSeguridadTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String URL_CONFIG = "/api/local/mercado-pago";
    static final String TOKEN = "APP_USR-2222222222222222-222222-secretosecreto-98765432";
    static final String SECRETO = "clave-webhook-palermo";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired MercadoPagoCuentaRepository cuentas;
    @MockBean MercadoPagoClient client;

    @AfterEach
    void limpiar() {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        cuentas.findByLocal_Id(palermo.getId()).ifPresent(cuentas::delete);
    }

    private MockHttpServletRequestBuilder comoUsuario(MockHttpServletRequestBuilder req, String username) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return req.header("Authorization", "Bearer " + token);
    }

    private void conectarPalermo(String secreto) {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        cuentas.saveAndFlush(MercadoPagoCuenta.builder()
                .local(palermo).accessToken(TOKEN).webhookSecret(secreto).activo(true)
                .actualizadoEn(LocalDateTime.now()).build());
    }

    private MockHttpServletRequestBuilder webhook(String telefono, String paymentId) {
        return post("/api/webhooks/mercadopago/" + telefono)
                .param("data.id", paymentId)
                .param("type", "payment")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"type\":\"payment\",\"action\":\"payment.updated\",\"data\":{\"id\":\"" + paymentId + "\"}}");
    }

    // ==================== Webhook ====================

    @Test
    @DisplayName("Webhook público: sin JWT y local sin Mercado Pago → 200 sin consultar nada")
    void webhookPublico_sinCuenta() throws Exception {
        mvc.perform(webhook(TEL_PALERMO, "111")).andExpect(status().isOk());
        mvc.perform(webhook("+540000000000", "111")).andExpect(status().isOk());
        verifyNoInteractions(client);
    }

    @Test
    @DisplayName("Con clave secreta: sin firma o firma mala → 401 y no se consulta el pago")
    void webhook_firmaInvalida_401() throws Exception {
        conectarPalermo(SECRETO);
        mvc.perform(webhook(TEL_PALERMO, "222")).andExpect(status().isUnauthorized());

        String ts = "1704908010";
        String firmaDeOtroPago = "ts=" + ts + ",v1="
                + MercadoPagoFirma.firmar(MercadoPagoFirma.manifest("333", "req-1", ts), SECRETO);
        mvc.perform(webhook(TEL_PALERMO, "222").header("x-signature", firmaDeOtroPago).header("x-request-id", "req-1"))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(client);
    }

    @Test
    @DisplayName("Con clave secreta y firma válida → 200 y se consulta el pago a la API con el token del local")
    void webhook_firmaValida_consultaPago() throws Exception {
        conectarPalermo(SECRETO);
        when(client.obtenerPago(eq(TOKEN), eq("444"))).thenReturn(Map.of("id", 444, "status", "pending"));

        String ts = "1704908010";
        String firma = "ts=" + ts + ",v1=" + MercadoPagoFirma.firmar(MercadoPagoFirma.manifest("444", "req-9", ts), SECRETO);
        mvc.perform(webhook(TEL_PALERMO, "444").header("x-signature", firma).header("x-request-id", "req-9"))
                .andExpect(status().isOk());

        verify(client, timeout(5000)).obtenerPago(TOKEN, "444");
    }

    @Test
    @DisplayName("Tópicos que no son pagos (merchant_order) → 200 sin hacer nada")
    void webhook_otroTopico() throws Exception {
        conectarPalermo(null);
        mvc.perform(post("/api/webhooks/mercadopago/" + TEL_PALERMO).param("topic", "merchant_order").param("id", "1"))
                .andExpect(status().isOk());
        verifyNoInteractions(client);
    }

    // ==================== Conexión (panel) ====================

    @Test
    @DisplayName("Sin sesión, COCINA, MOSTRADOR y MOZO no pueden ver ni tocar la conexión")
    void config_soloAdmin() throws Exception {
        mvc.perform(get(URL_CONFIG)).andExpect(status().is4xxClientError());
        for (String usuario : new String[] {"cocina_palermo", "mostrador_palermo", "mozo_palermo"}) {
            mvc.perform(comoUsuario(get(URL_CONFIG), usuario)).andExpect(status().isForbidden());
            mvc.perform(comoUsuario(put(URL_CONFIG), usuario)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"accessToken\":\"" + TOKEN + "\"}"))
                    .andExpect(status().isForbidden());
            mvc.perform(comoUsuario(delete(URL_CONFIG), usuario)).andExpect(status().isForbidden());
        }
    }

    @Test
    @DisplayName("ADMIN conecta: la respuesta trae conectado y los últimos 4, nunca el token ni el secreto")
    void config_adminConecta_sinFiltrarToken() throws Exception {
        mvc.perform(comoUsuario(get(URL_CONFIG), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.conectado").value(false));

        mvc.perform(comoUsuario(put(URL_CONFIG), "admin_palermo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"accessToken\":\"" + TOKEN + "\",\"webhookSecret\":\"" + SECRETO + "\",\"activo\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.conectado").value(true))
                .andExpect(jsonPath("$.activo").value(true))
                .andExpect(jsonPath("$.tokenUltimos4").value("5432"))
                .andExpect(jsonPath("$.webhookSecretConfigurado").value(true))
                .andExpect(jsonPath("$.accessToken").doesNotExist())
                .andExpect(content().string(not(containsString("secretosecreto"))))
                .andExpect(content().string(not(containsString(SECRETO))));

        mvc.perform(comoUsuario(get(URL_CONFIG), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.conectado").value(true))
                .andExpect(content().string(not(containsString("secretosecreto"))));

        // apagar sin volver a mandar el token
        mvc.perform(comoUsuario(put(URL_CONFIG), "admin_palermo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.conectado").value(true))
                .andExpect(jsonPath("$.activo").value(false));

        mvc.perform(comoUsuario(delete(URL_CONFIG), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.conectado").value(false));
    }

    @Test
    @DisplayName("Primera conexión sin token → 400")
    void config_sinToken_400() throws Exception {
        mvc.perform(comoUsuario(put(URL_CONFIG), "admin_palermo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\":true}"))
                .andExpect(status().isBadRequest());
        verify(client, never()).crearPreferencia(anyString(), anyMap(), anyString());
    }
}
