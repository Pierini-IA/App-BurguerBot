package com.dioburger.channels;

import com.dioburger.ai.AgentEngineService;
import com.dioburger.ai.MessageBufferService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.UUID;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L10 — seguridad del webhook de Meta: firma X-Hub-Signature-256, dedupe por id de
 * mensaje y gating por plan. El motor de IA y el buffer están mockeados: acá solo importa
 * si el evento llega (o no) a procesarse.
 */
@SpringBootTest
@AutoConfigureMockMvc
class MetaWebhookSecurityTest {

    static final String TEL_CENTRO = "+5491112345678";   // BASICO: sin bot
    static final String TEL_PALERMO = "+5491187654321";  // ESTANDAR: con bot

    @Autowired MockMvc mvc;
    @Autowired MetaSignatureVerifier verifier;
    @Autowired com.dioburger.repository.LocalRepository localRepository;
    @MockBean MessageBufferService messageBufferService;
    @MockBean AgentEngineService agentEngineService;

    static String mensajeWhatsApp(String id) {
        return """
            {"object":"whatsapp_business_account","entry":[{"id":"1","changes":[{"field":"messages","value":{
              "messaging_product":"whatsapp",
              "contacts":[{"wa_id":"5491100000000","profile":{"name":"Cliente"}}],
              "messages":[{"from":"5491100000000","id":"%s","type":"text","text":{"body":"hola"}}]
            }}]}]}""".formatted(id);
    }

    private MockHttpServletRequestBuilder webhook(String telefono, String body) {
        return post("/api/webhooks/meta/whatsapp/" + telefono)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body);
    }

    private String firma(String body) {
        return MetaSignatureVerifier.PREFIJO
                + HexFormat.of().formatHex(verifier.firmar(body.getBytes(StandardCharsets.UTF_8)));
    }

    @Test
    @DisplayName("Sin firma → 401 y no se procesa")
    void sinFirma_401() throws Exception {
        mvc.perform(webhook(TEL_PALERMO, mensajeWhatsApp("wamid.a"))).andExpect(status().isUnauthorized());
        verifyNoInteractions(messageBufferService);
    }

    @Test
    @DisplayName("Firma de otro body → 401")
    void firmaIncorrecta_401() throws Exception {
        String body = mensajeWhatsApp("wamid.b");
        mvc.perform(webhook(TEL_PALERMO, body).header("X-Hub-Signature-256", firma(body + " ")))
                .andExpect(status().isUnauthorized());
        verifyNoInteractions(messageBufferService);
    }

    @Test
    @DisplayName("Firma con hex inválido → 401")
    void firmaMalformada_401() throws Exception {
        mvc.perform(webhook(TEL_PALERMO, mensajeWhatsApp("wamid.c")).header("X-Hub-Signature-256", "sha256=zz"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Firma válida → 200 y se procesa una sola vez aunque Meta lo reintente")
    void firmaValida_procesaUnaVez() throws Exception {
        String body = mensajeWhatsApp("wamid." + UUID.randomUUID());
        mvc.perform(webhook(TEL_PALERMO, body).header("X-Hub-Signature-256", firma(body))).andExpect(status().isOk());
        mvc.perform(webhook(TEL_PALERMO, body).header("X-Hub-Signature-256", firma(body))).andExpect(status().isOk());
        verify(messageBufferService, times(1)).buffer(any(), any(), any());
    }

    @Test
    @DisplayName("Local sin bot en su plan → 200 (Meta no reintenta) pero no se procesa")
    void planSinBot_200SinProcesar() throws Exception {
        String body = mensajeWhatsApp("wamid." + UUID.randomUUID());
        mvc.perform(webhook(TEL_CENTRO, body).header("X-Hub-Signature-256", firma(body))).andExpect(status().isOk());
        verifyNoInteractions(messageBufferService);
    }

    @Test
    @DisplayName("Bot pausado en el local → 200 sin procesar")
    void botPausado_200SinProcesar() throws Exception {
        var palermo = localRepository.findByTelefonoConConfiguracion(TEL_PALERMO).orElseThrow();
        palermo.getConfiguracion().setBotActivo(false);
        localRepository.saveAndFlush(palermo);
        try {
            String body = mensajeWhatsApp("wamid." + UUID.randomUUID());
            mvc.perform(webhook(TEL_PALERMO, body).header("X-Hub-Signature-256", firma(body))).andExpect(status().isOk());
            verifyNoInteractions(messageBufferService);
        } finally {
            palermo.getConfiguracion().setBotActivo(true);
            localRepository.saveAndFlush(palermo);
        }
    }

    @Test
    @DisplayName("Local inexistente → 200 sin procesar")
    void localInexistente_200() throws Exception {
        String body = mensajeWhatsApp("wamid." + UUID.randomUUID());
        mvc.perform(webhook("+540000000000", body).header("X-Hub-Signature-256", firma(body))).andExpect(status().isOk());
        verifyNoInteractions(messageBufferService);
    }
}
