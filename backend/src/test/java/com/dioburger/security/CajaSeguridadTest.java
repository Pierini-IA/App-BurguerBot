package com.dioburger.security;

import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-022 — seguridad de la caja por HTTP con JWT real y el seed demo. Cada test corre en una
 * transacción que se revierte.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class CajaSeguridadTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return req.header("Authorization", "Bearer " + token);
    }

    MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder req, String body) {
        return req.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    /** Abre la caja de Palermo como mostrador y devuelve su id. */
    long abrirPalermo() throws Exception {
        String body = mvc.perform(como("mostrador_palermo", json(post("/api/caja/abrir"), "{\"montoInicial\":10000}")))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return ((Number) JsonPath.read(body, "$.id")).longValue();
    }

    @Test
    @DisplayName("Sin token 401/403; COCINA y MOZO 403 en toda la caja")
    void quienNoEntra() throws Exception {
        mvc.perform(get("/api/caja/actual")).andExpect(r ->
                org.assertj.core.api.Assertions.assertThat(r.getResponse().getStatus()).isIn(401, 403));
        for (String usuario : new String[]{"cocina_palermo", "mozo_palermo"}) {
            mvc.perform(como(usuario, get("/api/caja/actual"))).andExpect(status().isForbidden());
            mvc.perform(como(usuario, json(post("/api/caja/abrir"), "{\"montoInicial\":100}")))
                    .andExpect(status().isForbidden());
            mvc.perform(como(usuario, json(post("/api/caja/movimientos"),
                    "{\"tipo\":\"INGRESO\",\"monto\":100,\"concepto\":\"Cambio\"}"))).andExpect(status().isForbidden());
            mvc.perform(como(usuario, json(post("/api/caja/cerrar"), "{\"efectivoContado\":100}")))
                    .andExpect(status().isForbidden());
            mvc.perform(como(usuario, get("/api/caja/historial"))).andExpect(status().isForbidden());
        }
    }

    @Test
    @DisplayName("MOSTRADOR: abre (201), 409 al reabrir, carga movimientos, cierra (200); historial y detalle 403")
    void mostradorAbreYCierraPeroNoVeElHistorial() throws Exception {
        mvc.perform(como("mostrador_palermo", get("/api/caja/actual"))).andExpect(status().isNoContent());

        long id = abrirPalermo();
        mvc.perform(como("mostrador_palermo", json(post("/api/caja/abrir"), "{\"montoInicial\":5}")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409))
                .andExpect(jsonPath("$.message").isNotEmpty());

        mvc.perform(como("mostrador_palermo", get("/api/caja/actual")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.abierta").value(true))
                .andExpect(jsonPath("$.abiertaPor").value("mostrador_palermo"))
                .andExpect(jsonPath("$.montoInicial").value(10000.0))
                .andExpect(jsonPath("$.ventasPorMedio[0].medioPago").value("EFECTIVO"))
                .andExpect(jsonPath("$.ventasPorMedio[0].cantidad").isNumber())
                .andExpect(jsonPath("$.ventasPorMedio[0].total").isNumber())
                .andExpect(jsonPath("$.totalVentas").isNumber())
                .andExpect(jsonPath("$.propinas").isNumber())
                .andExpect(jsonPath("$.ingresos").value(0.0))
                .andExpect(jsonPath("$.egresos").value(0.0))
                .andExpect(jsonPath("$.efectivoEsperado").isNumber())
                .andExpect(jsonPath("$.pedidos").isNumber())
                .andExpect(jsonPath("$.movimientos").isArray());

        mvc.perform(como("mostrador_palermo", json(post("/api/caja/movimientos"),
                        "{\"tipo\":\"EGRESO\",\"monto\":1500,\"concepto\":\"Pago a proveedor\"}")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.egresos").value(1500.0))
                .andExpect(jsonPath("$.movimientos[0].tipo").value("EGRESO"))
                .andExpect(jsonPath("$.movimientos[0].concepto").value("Pago a proveedor"))
                .andExpect(jsonPath("$.movimientos[0].creadoPor").value("mostrador_palermo"));

        mvc.perform(como("mostrador_palermo", json(post("/api/caja/movimientos"),
                        "{\"tipo\":\"EGRESO\",\"monto\":-3,\"concepto\":\"Negativo\"}")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("mostrador_palermo", json(post("/api/caja/movimientos"),
                        "{\"tipo\":\"OTRO\",\"monto\":3,\"concepto\":\"Tipo raro\"}")))
                .andExpect(status().isBadRequest());

        mvc.perform(como("mostrador_palermo", get("/api/caja/historial"))).andExpect(status().isForbidden());
        mvc.perform(como("mostrador_palermo", get("/api/caja/" + id))).andExpect(status().isForbidden());

        mvc.perform(como("mostrador_palermo", json(post("/api/caja/cerrar"),
                        "{\"efectivoContado\":8000,\"observaciones\":\"Faltante\"}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.abierta").value(false))
                .andExpect(jsonPath("$.cerradaPor").value("mostrador_palermo"))
                .andExpect(jsonPath("$.efectivoContado").value(8000.0))
                .andExpect(jsonPath("$.diferencia").isNumber())
                .andExpect(jsonPath("$.observaciones").value("Faltante"));

        mvc.perform(como("mostrador_palermo", get("/api/caja/actual"))).andExpect(status().isNoContent());
        mvc.perform(como("mostrador_palermo", json(post("/api/caja/cerrar"), "{\"efectivoContado\":1}")))
                .andExpect(status().isConflict());
        mvc.perform(como("mostrador_palermo", json(post("/api/caja/movimientos"),
                        "{\"tipo\":\"INGRESO\",\"monto\":3,\"concepto\":\"Sin caja\"}")))
                .andExpect(status().isConflict());
    }

    @Test
    @DisplayName("ADMIN: ve el historial y el detalle; SUPERADMIN con telefonoLocal (sin él → 400)")
    void adminVeElHistorial() throws Exception {
        long id = abrirPalermo();
        mvc.perform(como("admin_palermo", json(post("/api/caja/cerrar"), "{\"efectivoContado\":10000}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cerradaPor").value("admin_palermo"));

        mvc.perform(como("admin_palermo", get("/api/caja/historial")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].id", hasItem((int) id)))
                .andExpect(jsonPath("$[0].movimientos").doesNotExist());
        mvc.perform(como("admin_palermo", get("/api/caja/historial").param("desde", "2026-12-10").param("hasta", "2026-12-01")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", get("/api/caja/" + id)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id))
                .andExpect(jsonPath("$.movimientos").isArray());

        mvc.perform(como("superadmin", get("/api/caja/actual").param("telefonoLocal", TEL_PALERMO)))
                .andExpect(status().isNoContent());
        mvc.perform(como("superadmin", get("/api/caja/historial").param("telefonoLocal", TEL_PALERMO)))
                .andExpect(status().isOk());
        mvc.perform(como("superadmin", get("/api/caja/actual"))).andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Tenant: otro local no ve ni toca la caja (403 por teléfono, 404 por id)")
    void otroLocalNoTocaLaCaja() throws Exception {
        long id = abrirPalermo();

        mvc.perform(como("admin_recoleta", get("/api/caja/" + id))).andExpect(status().isNotFound());
        mvc.perform(como("admin_recoleta", get("/api/caja/actual"))).andExpect(status().isNoContent());
        mvc.perform(como("mostrador_palermo", get("/api/caja/actual").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());
        mvc.perform(como("mostrador_recoleta", json(post("/api/caja/cerrar"), "{\"efectivoContado\":1}")))
                .andExpect(status().isConflict());

        // La caja de Palermo sigue abierta
        mvc.perform(como("admin_palermo", get("/api/caja/actual")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(id));
    }
}
