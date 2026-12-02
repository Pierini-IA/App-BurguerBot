package com.dioburger.security;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L2 — gating por plan ({@code @RequiresFeature}) sobre los controllers reales.
 *
 * <p>Seed: Centro = BASICO, Palermo = ESTANDAR, Recoleta = PREMIUM. REPORTES_AVANZADOS es
 * PREMIUM; BOT_WHATSAPP es ESTANDAR+. Sin plan → 402.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class PlanGatingTest {

    static final String TEL_CENTRO = "+5491112345678";
    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";
    static final String BOT_KEY = "test-bot-api-key";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired com.dioburger.repository.LocalRepository localRepository;

    private MockHttpServletRequestBuilder comoUsuario(MockHttpServletRequestBuilder req, String username) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return req.header("Authorization", "Bearer " + token);
    }

    private MockHttpServletRequestBuilder ventasDiarias() {
        return get("/api/reportes/ventas/diarias")
                .param("fechaInicio", "2026-11-01")
                .param("fechaFin", "2026-11-30");
    }

    @Test
    @DisplayName("Reportes: local PREMIUM accede (sin mandar telefonoLocal)")
    void reportes_premium_ok() throws Exception {
        mvc.perform(comoUsuario(ventasDiarias(), "admin_recoleta")).andExpect(status().isOk());
    }

    @Test
    @DisplayName("Reportes: local ESTANDAR recibe 402")
    void reportes_estandar_402() throws Exception {
        mvc.perform(comoUsuario(ventasDiarias(), "admin_palermo")).andExpect(status().isPaymentRequired());
    }

    @Test
    @DisplayName("Reportes: plan PREMIUM vencido → 402 (no 500)")
    void reportes_planVencido_402() throws Exception {
        var recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        recoleta.setFechaFinPlan(java.time.LocalDate.now().minusDays(1));
        localRepository.saveAndFlush(recoleta);
        mvc.perform(comoUsuario(ventasDiarias(), "admin_recoleta")).andExpect(status().isPaymentRequired());
    }

    @Test
    @DisplayName("Reportes: pedir otro local por teléfono sigue siendo 403")
    void reportes_localAjeno_403() throws Exception {
        mvc.perform(comoUsuario(ventasDiarias().param("telefonoLocal", TEL_RECOLETA), "admin_palermo"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Reportes: superadmin elige un local PREMIUM")
    void reportes_superadmin_ok() throws Exception {
        mvc.perform(comoUsuario(ventasDiarias().param("telefonoLocal", TEL_RECOLETA), "superadmin"))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Bot: menú de un local ESTANDAR con API key")
    void bot_menu_estandar_ok() throws Exception {
        mvc.perform(get("/api/bot/menu/" + TEL_PALERMO).header("X-Bot-Api-Key", BOT_KEY))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("ADR-017: /api/bot/productos-disponibles (genérico) y el alias deprecado con las claves viejas")
    void bot_productosDisponibles_yAliasDeprecado() throws Exception {
        mvc.perform(get("/api/bot/productos-disponibles/" + TEL_PALERMO).header("X-Bot-Api-Key", BOT_KEY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.productos").isArray())
                .andExpect(jsonPath("$.totalProductos").exists())
                .andExpect(jsonPath("$.hamburguesas").doesNotExist());
        mvc.perform(get("/api/bot/hamburguesas-disponibles/" + TEL_PALERMO).header("X-Bot-Api-Key", BOT_KEY))
                .andExpect(status().isOk())
                .andExpect(header().string("Deprecation", "true"))
                .andExpect(jsonPath("$.hamburguesas").isArray())
                .andExpect(jsonPath("$.totalHamburguesas").exists());
        // Mismo gating que antes: plan BÁSICO → 402 en los dos
        mvc.perform(get("/api/bot/productos-disponibles/" + TEL_CENTRO).header("X-Bot-Api-Key", BOT_KEY))
                .andExpect(status().isPaymentRequired());
    }

    @Test
    @DisplayName("Bot: local BASICO recibe 402")
    void bot_menu_basico_402() throws Exception {
        mvc.perform(get("/api/bot/menu/" + TEL_CENTRO).header("X-Bot-Api-Key", BOT_KEY))
                .andExpect(status().isPaymentRequired());
    }

    @Test
    @DisplayName("Bot: sin API key → 401")
    void bot_sinApiKey_401() throws Exception {
        mvc.perform(get("/api/bot/menu/" + TEL_PALERMO)).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("Bot: API key incorrecta → 401")
    void bot_apiKeyIncorrecta_401() throws Exception {
        mvc.perform(get("/api/bot/menu/" + TEL_PALERMO).header("X-Bot-Api-Key", "otra"))
                .andExpect(status().isUnauthorized());
    }
}
