package com.dioburger.security;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L9 — configuración del local: solo ADMIN/SUPERADMIN la leen o cambian, el PUT valida
 * rangos y los tokens de Meta nunca salen en la respuesta.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ConfiguracionLocalTest {

    static final String URL = "/api/local/mi-local/configuracion";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;

    private MockHttpServletRequestBuilder comoUsuario(MockHttpServletRequestBuilder req, String username) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return req.header("Authorization", "Bearer " + token);
    }

    @Test
    @DisplayName("COCINA no puede leer la configuración (tiene credenciales y webhooks)")
    void cocina_get_403() throws Exception {
        mvc.perform(comoUsuario(get(URL), "cocina_palermo")).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("ADMIN lee su configuración; el bot arranca activo y no viajan tokens")
    void admin_get_ok() throws Exception {
        mvc.perform(comoUsuario(get(URL), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.botActivo").value(true))
                .andExpect(jsonPath("$.waAccessToken").doesNotExist())
                .andExpect(content().string(not(containsString("AccessToken\":\""))));
    }

    @Test
    @DisplayName("ADMIN pausa el bot")
    void admin_pausaBot() throws Exception {
        mvc.perform(comoUsuario(put(URL), "admin_palermo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botActivo\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.botActivo").value(false));
        mvc.perform(comoUsuario(get(URL), "admin_palermo"))
                .andExpect(jsonPath("$.botActivo").value(false));
    }

    @Test
    @DisplayName("PUT con valores fuera de rango → 400")
    void put_invalido_400() throws Exception {
        mvc.perform(comoUsuario(put(URL), "admin_palermo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"intervaloMinutosPedidos\":0,\"maxPedidosPorIntervalo\":-1}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("ADR-015: duración de reserva y resúmenes viajan en el GET con sus defaults (120', prendidos)")
    void admin_get_reservasYResumenes() throws Exception {
        mvc.perform(comoUsuario(get(URL), "admin_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.duracionReservaMinutos").value(120))
                .andExpect(jsonPath("$.resumenDiarioActivo").value(true))
                .andExpect(jsonPath("$.resumenSemanalActivo").value(true));
    }

    @Test
    @DisplayName("ADR-015: ADMIN cambia la duración de reserva y apaga los resúmenes")
    void admin_put_reservasYResumenes() throws Exception {
        mvc.perform(comoUsuario(put(URL), "admin_palermo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"duracionReservaMinutos\":90,\"resumenDiarioActivo\":false,\"resumenSemanalActivo\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.duracionReservaMinutos").value(90))
                .andExpect(jsonPath("$.resumenDiarioActivo").value(false))
                .andExpect(jsonPath("$.resumenSemanalActivo").value(false));
        mvc.perform(comoUsuario(get(URL), "admin_palermo"))
                .andExpect(jsonPath("$.duracionReservaMinutos").value(90))
                .andExpect(jsonPath("$.resumenDiarioActivo").value(false))
                // un PUT parcial no toca lo que no manda
                .andExpect(jsonPath("$.botActivo").value(true));
    }

    @Test
    @DisplayName("ADR-015: duración de reserva fuera de [15, 480] → 400 y no cambia")
    void put_duracionFueraDeRango_400() throws Exception {
        for (int invalida : new int[] {0, 14, 481, 1440}) {
            mvc.perform(comoUsuario(put(URL), "admin_palermo")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"duracionReservaMinutos\":" + invalida + "}"))
                    .andExpect(status().isBadRequest());
        }
        mvc.perform(comoUsuario(get(URL), "admin_palermo"))
                .andExpect(jsonPath("$.duracionReservaMinutos").value(120));
        for (int valida : new int[] {15, 480}) {
            mvc.perform(comoUsuario(put(URL), "admin_palermo")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"duracionReservaMinutos\":" + valida + "}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.duracionReservaMinutos").value(valida));
        }
    }

    @Test
    @DisplayName("COCINA no puede modificar la configuración")
    void cocina_put_403() throws Exception {
        mvc.perform(comoUsuario(put(URL), "cocina_palermo")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"botActivo\":false}"))
                .andExpect(status().isForbidden());
    }
}
