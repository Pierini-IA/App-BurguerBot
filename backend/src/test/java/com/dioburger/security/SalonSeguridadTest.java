package com.dioburger.security;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import com.dioburger.model.entity.Producto;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.MesaRepository;
import com.dioburger.repository.ProductoRepository;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-019 — seguridad del salón y del rol MOZO, por HTTP con JWT real y el seed demo
 * ({@code mozo_palermo}, {@code mozo_recoleta}). Cada test corre en una transacción que se revierte.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SalonSeguridadTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired StompAuthChannelInterceptor stomp;
    @Autowired LocalRepository localRepository;
    @Autowired MesaRepository mesaRepository;
    @Autowired ProductoRepository productoRepository;

    Local palermo;
    Mesa mesaPalermo;
    Mesa otraMesaPalermo;
    Mesa mesaRecoleta;
    Producto producto;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        List<Mesa> mesas = mesaRepository.findByLocal(palermo).stream()
                .sorted(Comparator.comparing(Mesa::getNumero)).toList();
        mesaPalermo = mesas.get(0);
        otraMesaPalermo = mesas.get(1);
        mesaRecoleta = mesaRepository.findByLocal(localRepository.findByTelefono(TEL_RECOLETA).orElseThrow()).get(0);
        producto = productoRepository.save(Producto.builder()
                .local(palermo).nombre("Burger salón " + UUID.randomUUID())
                .precio(new BigDecimal("10000")).precioBase(new BigDecimal("10000"))
                .estaAgotado(false).build());
    }

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername(username));
        return req.header("Authorization", "Bearer " + token);
    }

    MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder req, String body) {
        return req.contentType(MediaType.APPLICATION_JSON).content(body);
    }

    String comanda(Integer comensales) {
        return "{" + (comensales != null ? "\"comensales\":" + comensales + "," : "")
                + "\"items\":[{\"productoId\":" + producto.getId()
                + ",\"cantidad\":2,\"extrasIds\":[],\"observaciones\":\"sin cebolla\"}]}";
    }

    // ---------- rol MOZO ----------

    @Test
    @DisplayName("MOZO: 200 en GET /api/salon/mesas, 403 en /api/admin/** y en /api/cocina/**")
    void mozoEntraAlSalonPeroNoAlPanel() throws Exception {
        mvc.perform(como("mozo_palermo", get("/api/salon/mesas")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$").isArray())
                .andExpect(jsonPath("$[0].estado").value("LIBRE"))
                .andExpect(jsonPath("$[0].total").value(0))
                .andExpect(jsonPath("$[0].comandas").value(0))
                .andExpect(jsonPath("$[0].comandasListas").value(0))
                .andExpect(jsonPath("$[0].comandasDetalle").doesNotExist());

        mvc.perform(como("mozo_palermo", get("/api/admin/productos"))).andExpect(status().isForbidden());
        mvc.perform(como("mozo_palermo", get("/api/admin/mesas"))).andExpect(status().isForbidden());
        mvc.perform(como("mozo_palermo", get("/api/cocina/pedidos"))).andExpect(status().isForbidden());
        mvc.perform(como("mozo_palermo", get("/api/local/mi-local/configuracion"))).andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("MOZO lee su local (/api/local/mi-local) y el menú público, que no ofrece SALON")
    void mozoLeeSuLocalYElMenu() throws Exception {
        mvc.perform(como("mozo_palermo", get("/api/local/mi-local"))).andExpect(status().isOk());
        mvc.perform(como("mozo_palermo", get("/api/menu/" + TEL_PALERMO)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.modalidadesPermitidas", not(hasItem("SALON"))));
    }

    @Test
    @DisplayName("Salón: sin token 401/403; COCINA y MOSTRADOR 403; ADMIN y SUPERADMIN (con telefonoLocal) 200")
    void quienEntraAlSalon() throws Exception {
        mvc.perform(get("/api/salon/mesas")).andExpect(r ->
                org.assertj.core.api.Assertions.assertThat(r.getResponse().getStatus()).isIn(401, 403));
        mvc.perform(como("cocina_palermo", get("/api/salon/mesas"))).andExpect(status().isForbidden());
        mvc.perform(como("mostrador_palermo", get("/api/salon/mesas"))).andExpect(status().isForbidden());
        mvc.perform(como("admin_palermo", get("/api/salon/mesas"))).andExpect(status().isOk());
        mvc.perform(como("superadmin", get("/api/salon/mesas").param("telefonoLocal", TEL_PALERMO)))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Tenant: el mozo del local A no ve ni toca mesas del local B (403 por teléfono, 404 por id)")
    void mozoNoTocaOtroLocal() throws Exception {
        mvc.perform(como("mozo_palermo", get("/api/salon/mesas").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());
        mvc.perform(como("mozo_palermo", get("/api/salon/mesas/" + mesaRecoleta.getId())))
                .andExpect(status().isNotFound());
        mvc.perform(como("mozo_palermo", json(post("/api/salon/mesas/" + mesaRecoleta.getId() + "/comandas"), comanda(2))))
                .andExpect(status().isNotFound());
        mvc.perform(como("mozo_palermo", post("/api/salon/mesas/" + mesaRecoleta.getId() + "/pedir-cuenta")))
                .andExpect(status().isNotFound());
        mvc.perform(como("mozo_palermo", json(post("/api/salon/mesas/" + mesaRecoleta.getId() + "/cobrar"),
                        "{\"medioPago\":\"EFECTIVO\"}")))
                .andExpect(status().isNotFound());
        mvc.perform(como("mozo_palermo", json(post("/api/salon/mesas/" + mesaPalermo.getId() + "/mover"),
                        "{\"destinoMesaId\":" + mesaRecoleta.getId() + "}")))
                .andExpect(status().isNotFound());

        // El mozo de Recoleta sí ve la suya, libre
        mvc.perform(como("mozo_recoleta", get("/api/salon/mesas/" + mesaRecoleta.getId())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("LIBRE"));
    }

    // ---------- contrato HTTP ----------

    @Test
    @DisplayName("Flujo por HTTP: comanda (201) → entregar → pedir cuenta → mover → cobrar, con los códigos del contrato")
    void flujoCompletoPorHttp() throws Exception {
        String mesa = "/api/salon/mesas/" + mesaPalermo.getId();

        // 400: sin ítems / abrir sin comensales. 409: cuenta o cobro de una mesa libre.
        mvc.perform(como("mozo_palermo", json(post(mesa + "/comandas"), "{\"comensales\":2,\"items\":[]}")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("mozo_palermo", json(post(mesa + "/comandas"), comanda(null))))
                .andExpect(status().isBadRequest());
        mvc.perform(como("mozo_palermo", post(mesa + "/pedir-cuenta"))).andExpect(status().isConflict());
        mvc.perform(como("mozo_palermo", json(post(mesa + "/cobrar"), "{\"medioPago\":\"EFECTIVO\"}")))
                .andExpect(status().isConflict());

        String creada = mvc.perform(como("mozo_palermo", json(post(mesa + "/comandas"), comanda(3))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(mesaPalermo.getId()))
                .andExpect(jsonPath("$.numero").value(mesaPalermo.getNumero()))
                .andExpect(jsonPath("$.capacidad").value(mesaPalermo.getCapacidad()))
                .andExpect(jsonPath("$.estado").value("OCUPADA"))
                .andExpect(jsonPath("$.comensales").value(3))
                .andExpect(jsonPath("$.abiertaEn").isNotEmpty())
                .andExpect(jsonPath("$.mozo").value("mozo_palermo"))
                .andExpect(jsonPath("$.total").value(20000.0))
                .andExpect(jsonPath("$.comandas").value(1))
                .andExpect(jsonPath("$.comandasListas").value(0))
                .andExpect(jsonPath("$.comandasDetalle[0].estado").value("PENDIENTE"))
                .andExpect(jsonPath("$.comandasDetalle[0].estadoNombre").isNotEmpty())
                .andExpect(jsonPath("$.comandasDetalle[0].horaPedido").isNotEmpty())
                .andExpect(jsonPath("$.comandasDetalle[0].total").value(20000.0))
                .andExpect(jsonPath("$.comandasDetalle[0].items[0].cantidad").value(2))
                .andExpect(jsonPath("$.comandasDetalle[0].items[0].producto").value(producto.getNombre()))
                .andExpect(jsonPath("$.comandasDetalle[0].items[0].extras").isArray())
                .andExpect(jsonPath("$.comandasDetalle[0].items[0].observaciones").value("sin cebolla"))
                .andExpect(jsonPath("$.comandasDetalle[0].items[0].subtotal").value(20000.0))
                .andReturn().getResponse().getContentAsString();
        Number pedidoId = JsonPath.read(creada, "$.comandasDetalle[0].id");

        // El mozo no puede mover el pedido por el tablero; la cocina lo deja LISTO.
        String entregar = mesa + "/comandas/" + pedidoId + "/entregar";
        mvc.perform(como("mozo_palermo", post(entregar))).andExpect(status().isConflict());
        mvc.perform(como("cocina_palermo", post("/api/cocina/pedidos/" + pedidoId + "/iniciar-preparacion")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mesaNumero").value(mesaPalermo.getNumero()))
                .andExpect(jsonPath("$.modalidad").value("SALON"));
        mvc.perform(como("cocina_palermo", post("/api/cocina/pedidos/" + pedidoId + "/marcar-listo")))
                .andExpect(status().isOk());
        // SALON no tiene despacho
        mvc.perform(como("admin_palermo", post("/api/cocina/pedidos/" + pedidoId + "/marcar-en-camino")))
                .andExpect(status().isConflict());
        mvc.perform(como("mozo_palermo", get(mesa))).andExpect(jsonPath("$.comandasListas").value(1));

        mvc.perform(como("mozo_palermo", post("/api/salon/mesas/" + otraMesaPalermo.getId()
                        + "/comandas/" + pedidoId + "/entregar")))
                .andExpect(status().isNotFound());
        mvc.perform(como("mozo_palermo", post(entregar)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.comandasListas").value(0))
                .andExpect(jsonPath("$.comandas").value(1))
                .andExpect(jsonPath("$.comandasDetalle[0].estado").value("ENTREGADO"));

        mvc.perform(como("mozo_palermo", post(mesa + "/pedir-cuenta")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("CUENTA_PEDIDA"));

        // Una mesa abierta no se puede borrar ni deshabilitar desde el panel
        mvc.perform(como("admin_palermo", delete("/api/admin/mesas/" + mesaPalermo.getId())))
                .andExpect(status().isConflict());
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/" + mesaPalermo.getId()),
                        "{\"numero\":" + mesaPalermo.getNumero() + ",\"capacidad\":2,\"disponible\":false}")))
                .andExpect(status().isConflict());

        String destino = "/api/salon/mesas/" + otraMesaPalermo.getId();
        mvc.perform(como("mozo_palermo", json(post(mesa + "/mover"), "{\"destinoMesaId\":" + otraMesaPalermo.getId() + "}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(otraMesaPalermo.getId()))
                .andExpect(jsonPath("$.estado").value("CUENTA_PEDIDA"))
                .andExpect(jsonPath("$.comandas").value(1));
        mvc.perform(como("mozo_palermo", json(post(mesa + "/mover"), "{\"destinoMesaId\":" + otraMesaPalermo.getId() + "}")))
                .andExpect(status().isConflict());

        mvc.perform(como("mozo_palermo", json(post(destino + "/cobrar"), "{\"medioPago\":\"EFECTIVO\",\"propina\":-5}")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("mozo_palermo", json(post(destino + "/cobrar"), "{\"medioPago\":\"EFECTIVO\",\"propina\":1500.00}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.mesaId").value(otraMesaPalermo.getId()))
                .andExpect(jsonPath("$.numero").value(otraMesaPalermo.getNumero()))
                .andExpect(jsonPath("$.total").value(20000.0))
                .andExpect(jsonPath("$.propina").value(1500.0))
                .andExpect(jsonPath("$.medioPago").value("EFECTIVO"))
                .andExpect(jsonPath("$.comandas").value(1));
        mvc.perform(como("mozo_palermo", get(destino)))
                .andExpect(jsonPath("$.estado").value("LIBRE"))
                .andExpect(jsonPath("$.comandasDetalle").isEmpty());
    }

    // ---------- WebSocket ----------

    @Test
    @DisplayName("STOMP: el MOZO se suscribe a /topic/pedidos/{su local}/salon; al de otro local no")
    void mozoSeSuscribeAlTopicDelSalon() {
        UsuarioPrincipal mozo = (UsuarioPrincipal) userDetailsService.loadUserByUsername("mozo_palermo");

        assertThatCode(() -> stomp.autorizarSuscripcion(mozo, "/topic/pedidos/" + TEL_PALERMO + "/salon"))
                .doesNotThrowAnyException();
        assertThatThrownBy(() -> stomp.autorizarSuscripcion(mozo, "/topic/pedidos/" + TEL_RECOLETA + "/salon"))
                .isInstanceOf(MessageDeliveryException.class);
        assertThatThrownBy(() -> stomp.autorizarSuscripcion(mozo, "/topic/inbox/" + TEL_PALERMO))
                .isInstanceOf(MessageDeliveryException.class);
    }
}
