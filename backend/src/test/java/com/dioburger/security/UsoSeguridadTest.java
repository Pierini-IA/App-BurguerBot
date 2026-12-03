package com.dioburger.security;

import com.dioburger.config.ZonaHoraria;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.time.YearMonth;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-020 — quién ve el uso del canal, por HTTP con JWT real y el seed demo.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class UsoSeguridadTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return req.header("Authorization", "Bearer " + token);
    }

    @Test
    @DisplayName("ADMIN ve el uso de su local con el contrato completo (mes, anterior, canales y serie diaria)")
    void adminVeSuLocal() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/local/uso").param("mes", "2025-03")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mes").value("2025-03"))
                .andExpect(jsonPath("$.telefonoLocal").value(TEL_PALERMO))
                .andExpect(jsonPath("$.localNombre").isNotEmpty())
                .andExpect(jsonPath("$.totales.mes").value("2025-03"))
                .andExpect(jsonPath("$.totales.conversaciones").isNumber())
                .andExpect(jsonPath("$.totales.mensajesCliente").isNumber())
                .andExpect(jsonPath("$.totales.mensajesBot").isNumber())
                .andExpect(jsonPath("$.totales.mensajesPersona").isNumber())
                .andExpect(jsonPath("$.totales.pedidosBot").isNumber())
                .andExpect(jsonPath("$.totales.ventasBot").isNumber())
                .andExpect(jsonPath("$.totales.pedidosManuales").isNumber())
                .andExpect(jsonPath("$.totales.ventasManuales").isNumber())
                .andExpect(jsonPath("$.totales.pedidosSalon").isNumber())
                .andExpect(jsonPath("$.totales.ventasSalon").isNumber())
                .andExpect(jsonPath("$.totales.reservasBot").isNumber())
                .andExpect(jsonPath("$.totales.derivaciones").isNumber())
                .andExpect(jsonPath("$.totales.conversacionesConPersona").isNumber())
                .andExpect(jsonPath("$.anterior.mes").value("2025-02"))
                .andExpect(jsonPath("$.porCanal").isArray())
                .andExpect(jsonPath("$.diario.length()").value(31))
                .andExpect(jsonPath("$.diario[0].fecha").value("2025-03-01"))
                .andExpect(jsonPath("$.diario[0].conversaciones").value(0))
                .andExpect(jsonPath("$.diario[0].pedidosBot").value(0));
    }

    @Test
    @DisplayName("Sin mes: el mes actual en Argentina")
    void mesPorDefecto() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/local/uso")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mes").value(YearMonth.now(ZonaHoraria.ZONA).toString()));
    }

    @Test
    @DisplayName("Mes inválido → 400")
    void mesInvalido() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/local/uso").param("mes", "2025-13")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", get("/api/local/uso").param("mes", "marzo")))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Roles del local que no son ADMIN → 403; sin token 401/403")
    void otrosRolesNo() throws Exception {
        mvc.perform(get("/api/local/uso")).andExpect(r ->
                assertThat(r.getResponse().getStatus()).isIn(401, 403));
        mvc.perform(como("cocina_palermo", get("/api/local/uso"))).andExpect(status().isForbidden());
        mvc.perform(como("mostrador_palermo", get("/api/local/uso"))).andExpect(status().isForbidden());
        mvc.perform(como("mozo_palermo", get("/api/local/uso"))).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Tenant: el ADMIN de un local no ve el uso de otro (403)")
    void adminNoVeOtroLocal() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/local/uso").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());
        mvc.perform(como("admin_palermo", get("/api/local/uso").param("telefonoLocal", TEL_PALERMO)))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("SUPERADMIN: elige el local con telefonoLocal (sin él, 400)")
    void superadminEligeLocal() throws Exception {
        mvc.perform(como("superadmin", get("/api/local/uso").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.telefonoLocal").value(TEL_RECOLETA));
        mvc.perform(como("superadmin", get("/api/local/uso"))).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("/api/superadmin/uso: solo SUPERADMIN, una fila por local")
    void listadoSuperadmin() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/superadmin/uso"))).andExpect(status().isForbidden());
        mvc.perform(como("superadmin", get("/api/superadmin/uso").param("mes", "2025-03")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mes").value("2025-03"))
                .andExpect(jsonPath("$.locales").isArray())
                .andExpect(jsonPath("$.locales[0].localId").isNumber())
                .andExpect(jsonPath("$.locales[0].nombre").isNotEmpty())
                .andExpect(jsonPath("$.locales[0].telefono").isNotEmpty())
                .andExpect(jsonPath("$.locales[0].plan").isNotEmpty())
                .andExpect(jsonPath("$.locales[0].totales.conversaciones").isNumber());
        mvc.perform(como("superadmin", get("/api/superadmin/uso").param("mes", "x")))
                .andExpect(status().isBadRequest());
    }
}
