package com.dioburger.security;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.entity.Usuario;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.MesaRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.repository.UsuarioRepository;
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
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-019 / ADR-023 — seguridad del salón, del rol MOZO y del ingreso con PIN, por HTTP con JWT real y el seed demo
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
    @Autowired UsuarioRepository usuarioRepository;
    @Autowired PinAttemptService pinAttemptService;
    @Autowired DispositivoPinService dispositivoPinService;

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

    /** {@code POST /api/auth/pin} desde una IP, con o sin token de dispositivo. */
    MockHttpServletRequestBuilder pin(String ip, String telefonoLocal, String pin, String dispositivo) {
        String cuerpo = "{\"telefonoLocal\":\"" + telefonoLocal + "\",\"pin\":\"" + pin + "\""
                + (dispositivo != null ? ",\"dispositivo\":\"" + dispositivo + "\"" : "") + "}";
        return json(post("/api/auth/pin"), cuerpo).with(r -> {
            r.setRemoteAddr(ip);
            return r;
        });
    }

    void definirPinDelMozo(String pin) throws Exception {
        Usuario mozo = usuarioRepository.findByUsername("mozo_palermo").orElseThrow();
        mvc.perform(como("admin_palermo", json(put("/api/admin/personal/" + mozo.getId() + "/pin"), "{\"pin\":\"" + pin + "\"}")))
                .andExpect(status().isOk());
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

    // ---------- ADR-023: PIN, personal, cuenta dividida, unir, anular y propinas ----------

    @Test
    @DisplayName("PIN: el admin lo define por /api/admin/personal y el mozo entra por /api/auth/pin con el mismo JWT del login")
    void ingresoConPinPorHttp() throws Exception {
        Usuario mozo = usuarioRepository.findByUsername("mozo_palermo").orElseThrow();
        pinAttemptService.reiniciar();

        mvc.perform(como("admin_palermo", get("/api/admin/personal")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.username == 'mozo_palermo')].puedePin").value(hasItem(true)))
                .andExpect(jsonPath("$[?(@.username == 'admin_palermo')]").isEmpty());
        mvc.perform(como("admin_palermo", json(put("/api/admin/personal/" + mozo.getId() + "/pin"), "{\"pin\":\"7319\"}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("mozo_palermo"))
                .andExpect(jsonPath("$.tienePin").value(true))
                .andExpect(jsonPath("$.pin").doesNotExist());

        String respuesta = mvc.perform(json(post("/api/auth/pin"),
                        "{\"telefonoLocal\":\"" + TEL_PALERMO + "\",\"pin\":\"7319\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("mozo_palermo"))
                .andExpect(jsonPath("$.rol").value("ROLE_MOZO"))
                .andExpect(jsonPath("$.telefonoLocal").value(TEL_PALERMO))
                .andExpect(jsonPath("$.nombreLocal").isNotEmpty())
                .andExpect(jsonPath("$.type").value("Bearer"))
                // Token del dispositivo, firmado para ese local
                .andExpect(jsonPath("$.dispositivo").isNotEmpty())
                .andReturn().getResponse().getContentAsString();
        String token = JsonPath.read(respuesta, "$.token");
        String dispositivo = JsonPath.read(respuesta, "$.dispositivo");
        org.assertj.core.api.Assertions.assertThat(dispositivoPinService.verificar(dispositivo, TEL_PALERMO)).isPresent();
        org.assertj.core.api.Assertions.assertThat(dispositivoPinService.verificar(dispositivo, TEL_RECOLETA)).isEmpty();
        // El token sirve para el salón
        mvc.perform(get("/api/salon/mesas").header("Authorization", "Bearer " + token)).andExpect(status().isOk());

        // PIN incorrecto → 401 con el mensaje genérico
        mvc.perform(json(post("/api/auth/pin"), "{\"telefonoLocal\":\"" + TEL_PALERMO + "\",\"pin\":\"0000\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("PIN incorrecto"));
        pinAttemptService.reiniciar();
    }

    @Test
    @DisplayName("PIN: 5 fallos desde una IP bloquean solo esa IP; otra IP y el dispositivo vinculado siguen entrando")
    void ingresoConPinSeBloqueaPorOrigen() throws Exception {
        pinAttemptService.reiniciar();
        try {
            definirPinDelMozo("7319");
            String atacante = "203.0.113.7";
            for (int i = 0; i < 4; i++) {
                mvc.perform(pin(atacante, TEL_PALERMO, "0000", null))
                        .andExpect(status().isUnauthorized())
                        .andExpect(jsonPath("$.message").value("PIN incorrecto"));
            }
            mvc.perform(pin(atacante, TEL_PALERMO, "0000", null))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(header().string("Retry-After", "600"))
                    .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("en este dispositivo")))
                    .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("10 minutos")));
            // Bloqueado aunque ahora acierte
            mvc.perform(pin(atacante, TEL_PALERMO, "7319", null)).andExpect(status().isTooManyRequests());

            // El resto del local no se entera: otra IP entra
            mvc.perform(pin("198.51.100.20", TEL_PALERMO, "7319", null))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.username").value("mozo_palermo"));
            // y un dispositivo vinculado entra aunque comparta la IP del atacante
            String tablet = dispositivoPinService.emitir(TEL_PALERMO);
            mvc.perform(pin(atacante, TEL_PALERMO, "7319", tablet))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.dispositivo").isNotEmpty());
            // Un token de otro local no vincula: cuenta como la IP, que está bloqueada
            mvc.perform(pin(atacante, TEL_PALERMO, "7319", dispositivoPinService.emitir(TEL_RECOLETA)))
                    .andExpect(status().isTooManyRequests());
            // Un token inventado tampoco
            mvc.perform(pin(atacante, TEL_PALERMO, "7319", "x".repeat(22) + "." + "y".repeat(43)))
                    .andExpect(status().isTooManyRequests());

            // Un local inexistente responde igual que un PIN incorrecto (no revela nada)
            mvc.perform(pin("198.51.100.21", "+5490000000001", "1234", null))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.message").value("PIN incorrecto"));
        } finally {
            pinAttemptService.reiniciar();
        }
    }

    @Test
    @DisplayName("PIN: 10 fallos desde IPs distintas frenan lo no vinculado del local, no a los dispositivos vinculados")
    void ingresoConPinFrenoGlobalPorLocal() throws Exception {
        pinAttemptService.reiniciar();
        try {
            definirPinDelMozo("7319");
            for (int i = 0; i < 9; i++) {
                mvc.perform(pin("198.51.100." + i, TEL_PALERMO, "0000", null)).andExpect(status().isUnauthorized());
            }
            // El décimo, desde otra IP más, activa el freno del local: espera corta (1 minuto)
            mvc.perform(pin("198.51.100.9", TEL_PALERMO, "0000", null))
                    .andExpect(status().isTooManyRequests())
                    .andExpect(header().string("Retry-After", "60"))
                    .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("en este local")));
            // Una IP nueva, aunque traiga el PIN bueno, espera
            mvc.perform(pin("192.0.2.1", TEL_PALERMO, "7319", null)).andExpect(status().isTooManyRequests());
            // El dispositivo vinculado del salón sigue entrando
            mvc.perform(pin("192.0.2.1", TEL_PALERMO, "7319", dispositivoPinService.emitir(TEL_PALERMO)))
                    .andExpect(status().isOk());
            // Otro local, intacto
            mvc.perform(pin("192.0.2.1", TEL_RECOLETA, "0000", null)).andExpect(status().isUnauthorized());
        } finally {
            pinAttemptService.reiniciar();
        }
    }

    @Test
    @DisplayName("Personal: MOZO/COCINA 403; PIN repetido 409; usuario de otro local 404; formato inválido 400")
    void personalPorHttp() throws Exception {
        Usuario mozo = usuarioRepository.findByUsername("mozo_palermo").orElseThrow();
        Usuario mostrador = usuarioRepository.findByUsername("mostrador_palermo").orElseThrow();
        Usuario mozoRecoleta = usuarioRepository.findByUsername("mozo_recoleta").orElseThrow();

        mvc.perform(como("mozo_palermo", get("/api/admin/personal"))).andExpect(status().isForbidden());
        mvc.perform(como("cocina_palermo", get("/api/admin/personal"))).andExpect(status().isForbidden());
        mvc.perform(como("mozo_palermo", json(put("/api/admin/personal/" + mozo.getId() + "/pin"), "{\"pin\":\"1111\"}")))
                .andExpect(status().isForbidden());

        mvc.perform(como("admin_palermo", json(put("/api/admin/personal/" + mozo.getId() + "/pin"), "{\"pin\":\"12\"}")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", json(put("/api/admin/personal/" + mozo.getId() + "/pin"), "{\"pin\":\"8642\"}")))
                .andExpect(status().isOk());
        mvc.perform(como("admin_palermo", json(put("/api/admin/personal/" + mostrador.getId() + "/pin"), "{\"pin\":\"8642\"}")))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("otra persona")));
        mvc.perform(como("admin_palermo", json(put("/api/admin/personal/" + mozoRecoleta.getId() + "/pin"), "{\"pin\":\"1111\"}")))
                .andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", delete("/api/admin/personal/" + mozo.getId() + "/pin")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tienePin").value(false));
        mvc.perform(como("superadmin", get("/api/admin/personal").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].username", hasItem("mozo_recoleta")));
    }

    @Test
    @DisplayName("Cuenta dividida por HTTP: si no suma el total 400 con el faltante; si suma, 200 con los pagos")
    void cobrarDivididoPorHttp() throws Exception {
        String mesa = "/api/salon/mesas/" + mesaPalermo.getId();
        mvc.perform(como("mozo_palermo", json(post(mesa + "/comandas"), comanda(2)))).andExpect(status().isCreated());

        mvc.perform(como("mozo_palermo", json(post(mesa + "/cobrar"),
                        "{\"pagos\":[{\"medioPago\":\"EFECTIVO\",\"monto\":10000},{\"medioPago\":\"QR\",\"monto\":5000}]}")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("falta asignar")));

        mvc.perform(como("mozo_palermo", json(post(mesa + "/cobrar"),
                        "{\"pagos\":[{\"medioPago\":\"EFECTIVO\",\"monto\":8000},{\"medioPago\":\"QR\",\"monto\":12000}],\"propina\":2000}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(20000.0))
                .andExpect(jsonPath("$.propina").value(2000))
                .andExpect(jsonPath("$.medioPago").value("QR"))
                .andExpect(jsonPath("$.pagos.length()").value(2))
                .andExpect(jsonPath("$.pagos[0].medioPago").value("EFECTIVO"))
                .andExpect(jsonPath("$.pagos[0].monto").value(8000))
                .andExpect(jsonPath("$.pagos[1].medioPago").value("QR"));
        mvc.perform(como("mozo_palermo", get(mesa))).andExpect(jsonPath("$.estado").value("LIBRE"));
    }

    @Test
    @DisplayName("Unir y anular por HTTP: 200 en el local propio, 409 si la cocina ya empezó, 404 contra otro local")
    void unirYAnularPorHttp() throws Exception {
        String mesa = "/api/salon/mesas/" + mesaPalermo.getId();
        String otra = "/api/salon/mesas/" + otraMesaPalermo.getId();

        // Unir con la otra mesa libre → 409
        mvc.perform(como("mozo_palermo", json(post(mesa + "/comandas"), comanda(2)))).andExpect(status().isCreated());
        mvc.perform(como("mozo_palermo", json(post(mesa + "/unir"), "{\"origenMesaId\":" + otraMesaPalermo.getId() + "}")))
                .andExpect(status().isConflict());
        String creada = mvc.perform(como("mozo_palermo", json(post(otra + "/comandas"), comanda(3))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        Number comandaOtra = JsonPath.read(creada, "$.comandasDetalle[0].id");

        mvc.perform(como("mozo_palermo", json(post(mesa + "/unir"), "{\"origenMesaId\":" + mesaRecoleta.getId() + "}")))
                .andExpect(status().isNotFound());
        mvc.perform(como("mozo_palermo", json(post(mesa + "/unir"), "{\"origenMesaId\":" + otraMesaPalermo.getId() + "}")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(mesaPalermo.getId()))
                .andExpect(jsonPath("$.comensales").value(5))
                .andExpect(jsonPath("$.comandas").value(2))
                .andExpect(jsonPath("$.total").value(40000.0));
        mvc.perform(como("mozo_palermo", get(otra))).andExpect(jsonPath("$.estado").value("LIBRE"));

        // Anular: de otro local 404; ya en cocina 409; PENDIENTE 200
        mvc.perform(como("mozo_palermo", post("/api/salon/mesas/" + mesaRecoleta.getId() + "/comandas/" + comandaOtra + "/cancelar")))
                .andExpect(status().isNotFound());
        mvc.perform(como("cocina_palermo", post("/api/cocina/pedidos/" + comandaOtra + "/iniciar-preparacion")))
                .andExpect(status().isOk());
        mvc.perform(como("mozo_palermo", post(mesa + "/comandas/" + comandaOtra + "/cancelar")))
                .andExpect(status().isConflict());
        String detalle = mvc.perform(como("mozo_palermo", get(mesa))).andReturn().getResponse().getContentAsString();
        List<Number> pendientes = JsonPath.read(detalle, "$.comandasDetalle[?(@.estado == 'PENDIENTE')].id");
        Number pendiente = pendientes.get(0);
        mvc.perform(como("mozo_palermo", post(mesa + "/comandas/" + pendiente + "/cancelar")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.comandas").value(1))
                .andExpect(jsonPath("$.total").value(20000.0));
        // COCINA no entra al salón
        mvc.perform(como("cocina_palermo", post(mesa + "/comandas/" + comandaOtra + "/cancelar")))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Propinas: plan sin reportes (Palermo, ESTANDAR) 402; Recoleta PREMIUM 200; MOZO 403")
    void propinasPorHttp() throws Exception {
        String hoy = java.time.LocalDate.now().toString();
        mvc.perform(como("admin_palermo", get("/api/reportes/propinas").param("desde", hoy).param("hasta", hoy)))
                .andExpect(status().isPaymentRequired());
        mvc.perform(como("mozo_recoleta", get("/api/reportes/propinas").param("desde", hoy).param("hasta", hoy)))
                .andExpect(status().isForbidden());
        mvc.perform(como("admin_recoleta", get("/api/reportes/propinas").param("desde", hoy).param("hasta", hoy)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.totalPropinas").isNumber())
                .andExpect(jsonPath("$.mesasCobradas").isNumber())
                .andExpect(jsonPath("$.mesasConPropina").isNumber())
                .andExpect(jsonPath("$.porcentajePromedio").isNumber())
                .andExpect(jsonPath("$.porMozo").isArray());
        mvc.perform(como("admin_recoleta", get("/api/reportes/propinas").param("desde", hoy)))
                .andExpect(status().isBadRequest());
    }
}
