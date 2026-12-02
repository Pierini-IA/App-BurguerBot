package com.dioburger.controller;

import com.dioburger.model.entity.Ingrediente;
import com.dioburger.model.entity.Local;
import com.dioburger.repository.IngredienteRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L4 — el stock de un ingrediente no puede quedar negativo por API (ADR-008).
 * Controllers, seguridad y base reales (Testcontainers); cada test se revierte.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class IngredienteStockApiTest {

    static final String TEL_PALERMO = "+5491187654321";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired IngredienteRepository ingredienteRepository;

    Ingrediente ingrediente;
    BigDecimal stockOriginal;

    @BeforeEach
    void ingredienteDePalermo() {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        ingrediente = ingredienteRepository.findByLocal(palermo).get(0);
        stockOriginal = ingrediente.getStockActual();
    }

    MockHttpServletRequestBuilder comoAdmin(MockHttpServletRequestBuilder req) {
        return req.header("Authorization",
                "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername("admin_palermo")));
    }

    BigDecimal stockEnBase() {
        return ingredienteRepository.findById(ingrediente.getId()).orElseThrow().getStockActual();
    }

    @Test
    @DisplayName("PUT /ingredientes/{id}/stock con valor negativo → 400 y el stock no cambia")
    void actualizarStockNegativo_400() throws Exception {
        mvc.perform(comoAdmin(put("/api/admin/ingredientes/" + ingrediente.getId() + "/stock")
                        .param("nuevoStock", "-1")))
                .andExpect(status().isBadRequest());
        assertThat(stockEnBase()).isEqualByComparingTo(stockOriginal);
    }

    @Test
    @DisplayName("PUT /ingredientes/{id}/stock con 0 → 200 (el límite es válido)")
    void actualizarStockCero_200() throws Exception {
        mvc.perform(comoAdmin(put("/api/admin/ingredientes/" + ingrediente.getId() + "/stock")
                        .param("nuevoStock", "0")))
                .andExpect(status().isOk());
        assertThat(stockEnBase()).isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("POST /ingredientes con stockActual negativo → 400")
    void crearIngredienteConStockNegativo_400() throws Exception {
        long antes = ingredienteRepository.count();
        mvc.perform(comoAdmin(post("/api/admin/ingredientes")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"Negativo\",\"stockActual\":-5,\"unidadMedida\":\"UNIDAD\"}")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.validationErrors.stockActual").exists());
        assertThat(ingredienteRepository.count()).isEqualTo(antes);
    }

    @Test
    @DisplayName("POST /ingredientes con stockMinimo negativo → 400")
    void crearIngredienteConMinimoNegativo_400() throws Exception {
        mvc.perform(comoAdmin(post("/api/admin/ingredientes")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"Min neg\",\"stockActual\":5,\"stockMinimo\":-1,\"unidadMedida\":\"UNIDAD\"}")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.validationErrors.stockMinimo").exists());
    }

    @Test
    @DisplayName("PUT /ingredientes/{id} con stockActual negativo → 400 y el stock no cambia")
    void actualizarIngredienteConStockNegativo_400() throws Exception {
        mvc.perform(comoAdmin(put("/api/admin/ingredientes/" + ingrediente.getId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"" + ingrediente.getNombre() + "\",\"stockActual\":-0.5}")))
                .andExpect(status().isBadRequest());
        assertThat(stockEnBase()).isEqualByComparingTo(stockOriginal);
    }

    @Test
    @DisplayName("PUT /ingredientes/{id} con stockMinimo null lo borra (sin alerta de stock bajo)")
    void actualizarIngredienteSinMinimo_loBorra() throws Exception {
        String base = "{\"nombre\":\"" + ingrediente.getNombre() + "\",\"stockActual\":" + stockOriginal
                + ",\"unidadMedida\":\"" + ingrediente.getUnidadMedida() + "\"";
        mvc.perform(comoAdmin(put("/api/admin/ingredientes/" + ingrediente.getId())
                        .contentType(MediaType.APPLICATION_JSON).content(base + ",\"stockMinimo\":5}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stockMinimo").value(5));

        mvc.perform(comoAdmin(put("/api/admin/ingredientes/" + ingrediente.getId())
                        .contentType(MediaType.APPLICATION_JSON).content(base + ",\"stockMinimo\":null}")))
                .andExpect(status().isOk());
        assertThat(ingredienteRepository.findById(ingrediente.getId()).orElseThrow().getStockMinimo()).isNull();
    }

    @Test
    @DisplayName("POST /ingredientes acepta y devuelve stockMinimo")
    void crearIngredienteConMinimo_201() throws Exception {
        mvc.perform(comoAdmin(post("/api/admin/ingredientes")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"Con mínimo\",\"stockActual\":20,\"stockMinimo\":5,\"unidadMedida\":\"UNIDAD\"}")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.stockMinimo").value(5));
    }
}
