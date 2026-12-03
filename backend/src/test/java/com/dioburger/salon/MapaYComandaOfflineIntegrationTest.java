package com.dioburger.salon;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.enums.FormaMesa;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.MesaRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import jakarta.persistence.EntityManager;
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
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-024 — mapa del salón ({@code PUT /api/admin/mesas/mapa}) y comandas idempotentes con
 * {@code requestId} (cola offline del mozo). Por HTTP con JWT real y el seed demo; cada test corre
 * en una transacción que se revierte.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class MapaYComandaOfflineIntegrationTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired MesaRepository mesaRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired EntityManager em;

    Local palermo;
    Mesa mesa1;
    Mesa mesa2;
    Mesa mesa3;
    Mesa mesaRecoleta;
    Producto producto;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        List<Mesa> mesas = mesaRepository.findByLocal(palermo).stream()
                .sorted(Comparator.comparing(Mesa::getNumero)).toList();
        // El seed deja las mesas de demo ubicadas (MapaDemoIntegrationTest): acá se arranca de un
        // mapa vacío para probar el guardado desde cero.
        mesas.forEach(m -> {
            m.setPosX(null);
            m.setPosY(null);
        });
        mesaRepository.saveAllAndFlush(mesas);
        mesa1 = mesas.get(0);
        mesa2 = mesas.get(1);
        mesa3 = mesas.get(2);
        mesaRecoleta = mesaRepository.findByLocal(localRepository.findByTelefono(TEL_RECOLETA).orElseThrow()).get(0);
        mesaRecoleta.setPosX(null);
        mesaRecoleta.setPosY(null);
        mesaRecoleta = mesaRepository.saveAndFlush(mesaRecoleta);
        producto = productoRepository.save(Producto.builder()
                .local(palermo).nombre("Burger offline " + UUID.randomUUID())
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

    static String pos(Mesa mesa, Integer x, Integer y, String forma, String sector) {
        return "{\"id\":" + mesa.getId() + ",\"posX\":" + x + ",\"posY\":" + y
                + ",\"forma\":" + (forma != null ? "\"" + forma + "\"" : null)
                + ",\"sector\":" + (sector != null ? "\"" + sector + "\"" : null) + "}";
    }

    Mesa recargar(Mesa mesa) {
        em.flush();
        em.clear();
        return mesaRepository.findById(mesa.getId()).orElseThrow();
    }

    // ---------- mapa ----------

    @Test
    @DisplayName("Guardar mapa: posiciones, forma y sector; el salón del mozo los devuelve")
    void guardarMapa() throws Exception {
        String body = "[" + pos(mesa1, 0, 0, "REDONDA", "Vereda") + "," + pos(mesa2, 5, 3, null, "  Salón ") + "]";
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"), body)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].numero").value(mesa1.getNumero()))
                .andExpect(jsonPath("$[0].posX").value(0))
                .andExpect(jsonPath("$[0].forma").value("REDONDA"))
                .andExpect(jsonPath("$[1].sector").value("Salón"));

        Mesa m1 = recargar(mesa1);
        assertThat(m1.getPosX()).isZero();
        assertThat(m1.getPosY()).isZero();
        assertThat(m1.getForma()).isEqualTo(FormaMesa.REDONDA);
        assertThat(m1.getSector()).isEqualTo("Vereda");
        Mesa m2 = recargar(mesa2);
        assertThat(m2.getForma()).isEqualTo(FormaMesa.CUADRADA);
        assertThat(m2.getSector()).isEqualTo("Salón");

        mvc.perform(como("mozo_palermo", get("/api/salon/mesas")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].posX").value(0))
                .andExpect(jsonPath("$[0].posY").value(0))
                .andExpect(jsonPath("$[0].forma").value("REDONDA"))
                .andExpect(jsonPath("$[0].sector").value("Vereda"))
                .andExpect(jsonPath("$[2].posX").doesNotExist());
    }

    @Test
    @DisplayName("Intercambiar dos mesas en un solo guardado no choca; sacar una del mapa la deja sin ubicar")
    void intercambiarYSacar() throws Exception {
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"),
                        "[" + pos(mesa1, 1, 1, null, null) + "," + pos(mesa2, 2, 1, null, null) + "]")))
                .andExpect(status().isOk());
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"),
                        "[" + pos(mesa1, 2, 1, null, null) + "," + pos(mesa2, 1, 1, null, null) + "]")))
                .andExpect(status().isOk());
        assertThat(recargar(mesa1).getPosX()).isEqualTo(2);
        assertThat(recargar(mesa2).getPosX()).isEqualTo(1);

        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"), "[" + pos(mesa1, null, null, null, null) + "]")))
                .andExpect(status().isOk());
        assertThat(recargar(mesa1).estaUbicada()).isFalse();
    }

    @Test
    @DisplayName("Dos mesas en la misma celda → 400, también contra una mesa que no vino en la lista")
    void choqueDeCeldas() throws Exception {
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"),
                        "[" + pos(mesa1, 3, 3, null, null) + "," + pos(mesa2, 3, 3, null, null) + "]")))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message", containsString("mismo lugar")));

        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"), "[" + pos(mesa1, 3, 3, null, null) + "]")))
                .andExpect(status().isOk());
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"), "[" + pos(mesa3, 3, 3, null, null) + "]")))
                .andExpect(status().isBadRequest());
        assertThat(recargar(mesa3).estaUbicada()).isFalse();
    }

    @Test
    @DisplayName("Fuera de la grilla, posición a medias, forma inválida o mesa repetida → 400")
    void validaciones() throws Exception {
        for (String body : List.of(
                "[" + pos(mesa1, Mesa.MAPA_COLUMNAS, 0, null, null) + "]",
                "[" + pos(mesa1, 0, Mesa.MAPA_FILAS, null, null) + "]",
                "[" + pos(mesa1, -1, 0, null, null) + "]",
                "[" + pos(mesa1, 2, null, null, null) + "]",
                "[" + pos(mesa1, 2, 2, "TRIANGULAR", null) + "]",
                "[" + pos(mesa1, 2, 2, null, "x".repeat(41)) + "]",
                "[" + pos(mesa1, 2, 2, null, null) + "," + pos(mesa1, 4, 4, null, null) + "]")) {
            mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"), body)))
                    .andExpect(status().isBadRequest());
        }
        assertThat(recargar(mesa1).estaUbicada()).isFalse();
    }

    @Test
    @DisplayName("Mesa de otro local → 404 y no se toca nada; el MOZO no puede guardar el mapa (403)")
    void pertenenciaYRol() throws Exception {
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"),
                        "[" + pos(mesa1, 0, 0, null, null) + "," + pos(mesaRecoleta, 1, 1, null, null) + "]")))
                .andExpect(status().isNotFound());
        assertThat(recargar(mesa1).estaUbicada()).isFalse();
        assertThat(recargar(mesaRecoleta).estaUbicada()).isFalse();

        mvc.perform(como("mozo_palermo", json(put("/api/admin/mesas/mapa"), "[" + pos(mesa1, 0, 0, null, null) + "]")))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Editar una mesa por PUT /api/admin/mesas/{id} no le borra la posición")
    void editarMesaConservaPosicion() throws Exception {
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/mapa"), "[" + pos(mesa1, 4, 2, "RECTANGULAR", "Patio") + "]")))
                .andExpect(status().isOk());
        mvc.perform(como("admin_palermo", json(put("/api/admin/mesas/" + mesa1.getId()),
                        "{\"numero\":" + mesa1.getNumero() + ",\"capacidad\":6,\"disponible\":true,\"posX\":9,\"forma\":\"REDONDA\"}")))
                .andExpect(status().isOk());
        Mesa m = recargar(mesa1);
        assertThat(m.getCapacidad()).isEqualTo(6);
        assertThat(m.getPosX()).isEqualTo(4);
        assertThat(m.getForma()).isEqualTo(FormaMesa.RECTANGULAR);
        assertThat(m.getSector()).isEqualTo("Patio");
    }

    // ---------- comanda idempotente ----------

    String comanda(Integer comensales, String requestId) {
        return "{" + (comensales != null ? "\"comensales\":" + comensales + "," : "")
                + (requestId != null ? "\"requestId\":\"" + requestId + "\"," : "")
                + "\"items\":[{\"productoId\":" + producto.getId()
                + ",\"cantidad\":1,\"extrasIds\":[],\"observaciones\":null}]}";
    }

    @Test
    @DisplayName("Mismo requestId dos veces: una sola comanda, la segunda devuelve la mesa (201)")
    void comandaRepetidaNoDuplica() throws Exception {
        String requestId = "cola-" + UUID.randomUUID();
        String url = "/api/salon/mesas/" + mesa1.getId() + "/comandas";

        mvc.perform(como("mozo_palermo", json(post(url), comanda(2, requestId))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.estado").value("OCUPADA"))
                .andExpect(jsonPath("$.comandas").value(1));
        mvc.perform(como("mozo_palermo", json(post(url), comanda(4, requestId))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.comandas").value(1))
                .andExpect(jsonPath("$.comensales").value(2));

        assertThat(pedidoRepository.findByRequestId("salon-" + palermo.getId() + "-" + requestId)).isPresent();

        // Sin requestId cada envío es una comanda nueva (como antes)
        mvc.perform(como("mozo_palermo", json(post(url), comanda(null, null))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.comandas").value(2));
    }

    @Test
    @DisplayName("El requestId es por local: el mismo id en otro local crea su propia comanda")
    void requestIdPorLocal() throws Exception {
        String requestId = "cola-" + UUID.randomUUID();
        mvc.perform(como("mozo_palermo", json(post("/api/salon/mesas/" + mesa1.getId() + "/comandas"),
                        comanda(2, requestId))))
                .andExpect(status().isCreated());

        Producto deRecoleta = productoRepository.save(Producto.builder()
                .local(mesaRecoleta.getLocal()).nombre("Burger recoleta " + UUID.randomUUID())
                .precio(new BigDecimal("8000")).precioBase(new BigDecimal("8000"))
                .estaAgotado(false).build());
        String body = "{\"comensales\":2,\"requestId\":\"" + requestId + "\",\"items\":[{\"productoId\":"
                + deRecoleta.getId() + ",\"cantidad\":1}]}";
        mvc.perform(como("mozo_recoleta", json(post("/api/salon/mesas/" + mesaRecoleta.getId() + "/comandas"), body)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.comandas").value(1));
    }

    @Test
    @DisplayName("requestId de más de 100 caracteres → 400 y la mesa sigue libre")
    void requestIdLargo() throws Exception {
        mvc.perform(como("mozo_palermo", json(post("/api/salon/mesas/" + mesa1.getId() + "/comandas"),
                        comanda(2, "x".repeat(101)))))
                .andExpect(status().isBadRequest());
        assertThat(recargar(mesa1).estaAbierta()).isFalse();
    }
}
