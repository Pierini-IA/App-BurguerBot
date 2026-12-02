package com.dioburger.integration;

import com.dioburger.ai.BurgerToolsService;
import com.dioburger.ai.ToolExecutionContext;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.ReservaDTO;
import com.dioburger.model.entity.Extra;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.entity.Reserva;
import com.dioburger.model.enums.EstadoReserva;
import com.dioburger.repository.ExtraRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.repository.ReservaRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.dioburger.service.ReservaService;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L7 — reservas y mesas end-to-end (ADR-012).
 *
 * <p>Postgres real (Testcontainers), datos del seed y JWT real. Palermo (ESTÁNDAR) toma reservas
 * de 19:00 a 23:00, turnos de 30', máximo 4 por turno, con 8 mesas (3×2, 3×4, 2×6). Recoleta es
 * el "otro local" para el aislamiento y Centro (BÁSICO) el local sin la feature de reservas.
 * Duración de una reserva: la del local (default 120', ADR-015). Los endpoints del panel exigen
 * SISTEMA_RESERVAS (402 sin la feature). Cada test corre en una transacción que se revierte.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ReservasIntegrationTest {

    static final String TEL_CENTRO = "+5491112345678";
    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired ReservaRepository reservaRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired ExtraRepository extraRepository;
    @Autowired ReservaService reservaService;
    @Autowired BurgerToolsService burgerToolsService;
    @Autowired EntityManager em;

    Local palermo;
    /** Día lejano para no chocar con nada; la hora "en el pasado" no aplica. */
    LocalDate dia;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        dia = ZonaHoraria.hoy().plusDays(40);
    }

    // ---------- helpers ----------

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        return req.header("Authorization", "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(username)));
    }

    String body(LocalDateTime hora, int personas) {
        return """
                {"requestId":"%s","cliente":{"nombre":"Ana Test","telefono":"+5491100002222"},
                 "horaReserva":"%s","numeroPersonas":%d,"observaciones":"test L7"}
                """.formatted(UUID.randomUUID(), hora, personas);
    }

    ResultActions reservar(LocalDateTime hora, int personas) throws Exception {
        return mvc.perform(como("admin_palermo", post("/api/local/reserva")
                .contentType(MediaType.APPLICATION_JSON).content(body(hora, personas))));
    }

    JsonNode json(ResultActions r) throws Exception {
        return objectMapper.readTree(r.andReturn().getResponse().getContentAsString());
    }

    List<Integer> mesas(JsonNode reserva) {
        List<Integer> numeros = new ArrayList<>();
        reserva.get("mesas").forEach(m -> numeros.add(m.get("numero").asInt()));
        numeros.sort(Integer::compareTo);
        return numeros;
    }

    // ---------- franjas y solapamiento ----------

    @Test
    @DisplayName("Solapamiento por franja: la mesa se reutiliza a las 2 h exactas, no antes; cancelar la libera")
    void solapamientoDeFranjas() throws Exception {
        // A 20:00 (6p) → mesa 7, la más chica que alcanza
        JsonNode a = json(reservar(dia.atTime(20, 0), 6).andExpect(status().isCreated()));
        assertThat(mesas(a)).containsExactly(7);
        assertThat(a.get("horaFin").asText()).startsWith(dia.atTime(22, 0).toString());

        // B 22:00 (6p): empieza cuando A termina → no se solapa, reutiliza la mesa 7
        JsonNode b = json(reservar(dia.atTime(22, 0), 6).andExpect(status().isCreated()));
        assertThat(mesas(b)).containsExactly(7);

        // C 21:00 (6p): se solapa con A y con B en la mesa 7 → mesa 8
        JsonNode c = json(reservar(dia.atTime(21, 0), 6).andExpect(status().isCreated()));
        assertThat(mesas(c)).containsExactly(8);

        // D 21:30 (18p): solo quedan las seis mesas chicas (3×2 + 3×4 = 18) → las junta
        JsonNode d = json(reservar(dia.atTime(21, 30), 18).andExpect(status().isCreated()));
        assertThat(mesas(d)).containsExactly(1, 2, 3, 4, 5, 6);

        // E 20:30 (2p): se solapa con A (7), C (8) y D (1–6) → sin mesas → 400
        reservar(dia.atTime(20, 30), 2)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("mesas libres")));

        // Cancelar C libera la mesa 8 para esa franja
        mvc.perform(como("admin_palermo", delete("/api/local/reservas/" + c.get("id").asLong())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("CANCELADA"));
        JsonNode e = json(reservar(dia.atTime(20, 30), 2).andExpect(status().isCreated()));
        assertThat(mesas(e)).containsExactly(8);

        // Ninguna mesa quedó marcada como no disponible: la ocupación es por franja
        assertThat(em.createQuery("SELECT COUNT(m) FROM Mesa m WHERE m.local = :l AND m.disponible = false", Long.class)
                .setParameter("l", palermo).getSingleResult()).isZero();
    }

    @Test
    @DisplayName("Fuera del horario de reservas o fuera de turno → 400")
    void fueraDeHorario() throws Exception {
        reservar(dia.atTime(18, 30), 2).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("19:00")));
        reservar(dia.atTime(23, 0), 2).andExpect(status().isBadRequest());
        reservar(dia.atTime(20, 15), 2).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("turnos")));
        reservar(ZonaHoraria.hoy().minusDays(1).atTime(20, 0), 2).andExpect(status().isBadRequest());

        assertThat(reservaRepository.findDelLocalEntre(palermo, dia.atStartOfDay(), dia.plusDays(1).atStartOfDay()))
                .isEmpty();
    }

    @Test
    @DisplayName("Cupo por turno (maxReservasPorIntervalo = 4) → la quinta del mismo turno da 400")
    void cupoPorTurno() throws Exception {
        for (int i = 0; i < 4; i++) {
            reservar(dia.atTime(19, 0), 2).andExpect(status().isCreated());
        }
        reservar(dia.atTime(19, 0), 2).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("máximo")));
        // El turno siguiente sigue teniendo cupo (las mesas de 6 están libres)
        reservar(dia.atTime(19, 30), 2).andExpect(status().isCreated());
    }

    // ---------- estado previo ----------

    @Test
    @DisplayName("Cancelar o registrar gasto en una reserva cerrada → 409 y no cambia")
    void estadoPrevio() throws Exception {
        long cancelada = json(reservar(dia.atTime(20, 0), 2)).get("id").asLong();
        mvc.perform(como("admin_palermo", delete("/api/local/reservas/" + cancelada))).andExpect(status().isOk());
        mvc.perform(como("admin_palermo", delete("/api/local/reservas/" + cancelada))).andExpect(status().isConflict());
        mvc.perform(como("admin_palermo", patch("/api/local/reservas/" + cancelada + "/gasto").param("gastoTotal", "5000")))
                .andExpect(status().isConflict());

        long finalizada = json(reservar(dia.atTime(20, 0), 2)).get("id").asLong();
        mvc.perform(como("admin_palermo", patch("/api/local/reservas/" + finalizada + "/gasto").param("gastoTotal", "-1")))
                .andExpect(status().isBadRequest());
        mvc.perform(como("admin_palermo", patch("/api/local/reservas/" + finalizada + "/gasto").param("gastoTotal", "25000")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("FINALIZADA"))
                .andExpect(jsonPath("$.gastoTotal").value(25000));
        mvc.perform(como("admin_palermo", patch("/api/local/reservas/" + finalizada + "/gasto").param("gastoTotal", "1")))
                .andExpect(status().isConflict());
        mvc.perform(como("admin_palermo", delete("/api/local/reservas/" + finalizada))).andExpect(status().isConflict());

        em.flush();
        em.clear();
        assertThat(reservaRepository.findById(cancelada).orElseThrow().getEstado()).isEqualTo(EstadoReserva.CANCELADA);
        Reserva f = reservaRepository.findById(finalizada).orElseThrow();
        assertThat(f.getEstado()).isEqualTo(EstadoReserva.FINALIZADA);
        assertThat(f.getGastoTotal()).isEqualByComparingTo("25000");
    }

    // ---------- aislamiento por local_id ----------

    @Test
    @DisplayName("Reserva de otro local: ver, cancelar y registrar gasto → 404; no aparece en el listado; no cambia")
    void aislamientoPorLocal() throws Exception {
        Local recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        Long ajena = reservaService.crearReserva(TEL_RECOLETA, ReservaDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(ClienteDTO.builder().nombre("Otro").telefono("+5491100003333").build())
                .horaReserva(dia.atTime(20, 0)).numeroPersonas(2).build()).getId();

        Reserva guardada = reservaRepository.findById(ajena).orElseThrow();
        assertThat(guardada.getLocal().getId()).isEqualTo(recoleta.getId());

        mvc.perform(como("admin_palermo", get("/api/local/reservas/" + ajena))).andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", delete("/api/local/reservas/" + ajena))).andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", patch("/api/local/reservas/" + ajena + "/gasto").param("gastoTotal", "100")))
                .andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", get("/api/local/reservas").param("fecha", dia.toString())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
        mvc.perform(como("admin_palermo", get("/api/local/reservas").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());

        // El dueño sí la ve, y el superadmin eligiendo el local también
        mvc.perform(como("admin_recoleta", get("/api/local/reservas").param("fecha", dia.toString())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(ajena));
        mvc.perform(como("superadmin", get("/api/local/reservas/" + ajena).param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isOk());

        em.flush();
        em.clear();
        assertThat(reservaRepository.findById(ajena).orElseThrow().getEstado()).isEqualTo(EstadoReserva.CONFIRMADA);
    }

    // ---------- gating por plan (ADR-015) ----------

    @Test
    @DisplayName("Panel de reservas sin SISTEMA_RESERVAS (Centro, BÁSICO) → 402 en todos los endpoints")
    void panelSinFeature402() throws Exception {
        String admin = "admin_centro";
        mvc.perform(como(admin, get("/api/local/reservas"))).andExpect(status().isPaymentRequired());
        mvc.perform(como(admin, get("/api/local/reservas/rango")
                        .param("fechaInicio", dia.toString()).param("fechaFin", dia.toString())))
                .andExpect(status().isPaymentRequired());
        mvc.perform(como(admin, get("/api/local/reservas/1"))).andExpect(status().isPaymentRequired());
        mvc.perform(como(admin, patch("/api/local/reservas/1/gasto").param("gastoTotal", "100")))
                .andExpect(status().isPaymentRequired());
        mvc.perform(como(admin, delete("/api/local/reservas/1"))).andExpect(status().isPaymentRequired());

        long antes = reservaRepository.count();
        mvc.perform(como(admin, post("/api/local/reserva")
                        .contentType(MediaType.APPLICATION_JSON).content(body(dia.atTime(20, 0), 2))))
                .andExpect(status().isPaymentRequired());
        assertThat(reservaRepository.count()).isEqualTo(antes);
    }

    @Test
    @DisplayName("Panel de reservas con SISTEMA_RESERVAS (Palermo ESTÁNDAR, Recoleta PREMIUM) → 200; plan vencido → 402")
    void panelConFeature200() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/local/reservas"))).andExpect(status().isOk());
        mvc.perform(como("admin_recoleta", get("/api/local/reservas"))).andExpect(status().isOk());
        mvc.perform(como("admin_palermo", get("/api/local/reservas/rango")
                        .param("fechaInicio", dia.toString()).param("fechaFin", dia.plusDays(1).toString())))
                .andExpect(status().isOk());

        // Plan inactivo cuenta como sin la feature (ADR-006)
        palermo.setPlanActivo(false);
        mvc.perform(como("admin_palermo", get("/api/local/reservas"))).andExpect(status().isPaymentRequired());
    }

    // ---------- duración por local (ADR-015) ----------

    @Test
    @DisplayName("Duración por local: con 60' la mesa se reutiliza a la hora; con 180' ya no")
    void duracionPorLocal() throws Exception {
        palermo.getConfiguracion().setDuracionReservaMinutos(60);

        // A 20:00 (6p) → mesa 7, termina a las 21:00
        JsonNode a = json(reservar(dia.atTime(20, 0), 6).andExpect(status().isCreated()));
        assertThat(mesas(a)).containsExactly(7);
        assertThat(a.get("horaFin").asText()).startsWith(dia.atTime(21, 0).toString());

        // B 21:00 (6p): con 60' no se solapa con A → reutiliza la mesa 7 (con 120' iría a la 8)
        JsonNode b = json(reservar(dia.atTime(21, 0), 6).andExpect(status().isCreated()));
        assertThat(mesas(b)).containsExactly(7);

        // Con 180' una reserva a las 22:30 se solapa con B (21:00) en la mesa 7 → mesa 8
        palermo.getConfiguracion().setDuracionReservaMinutos(180);
        JsonNode c = json(reservar(dia.atTime(22, 30), 6).andExpect(status().isCreated()));
        assertThat(mesas(c)).containsExactly(8);
        // Solo se valida el inicio: termina después del cierre de reservas (23:00)
        assertThat(c.get("horaFin").asText()).startsWith(dia.plusDays(1).atTime(1, 30).toString());
    }

    // ---------- bot ----------

    @Test
    @DisplayName("Tool crear_reserva: sin SISTEMA_RESERVAS en el plan devuelve error y no crea; con plan crea")
    void toolCrearReservaRespetaElPlan() {
        Local centro = localRepository.findByTelefono(TEL_CENTRO).orElseThrow();
        // Aunque el local habilite reservas, el plan BÁSICO no las incluye
        centro.getConfiguracion().setPermiteReservas(true);
        String args = "{\"hora_reserva\":\"" + dia.atTime(20, 0) + ":00\",\"numero_personas\":2}";

        long antes = reservaRepository.count();
        String sinPlan = burgerToolsService.execute("crear_reserva", args,
                new ToolExecutionContext(centro, "+5491100004444", "Ana", false, "l7-sin-plan"));
        assertThat(sinPlan).contains("error").contains("no toma reservas");
        assertThat(reservaRepository.count()).isEqualTo(antes);

        String conPlan = burgerToolsService.execute("crear_reserva", args,
                new ToolExecutionContext(palermo, "+5491100004444", "Ana", false, "l7-con-plan"));
        assertThat(conPlan).contains("reservaId").contains("CONFIRMADA");
        assertThat(reservaRepository.count()).isEqualTo(antes + 1);
    }

    // ---------- seed: extras asociados ----------

    @Test
    @DisplayName("Seed: todo extra demo está asociado a algún producto y un pedido con extra del seed se crea (201)")
    void pedidoDemoConExtraDelSeed() throws Exception {
        for (String tel : List.of(TEL_CENTRO, TEL_PALERMO, TEL_RECOLETA)) {
            Local local = localRepository.findByTelefono(tel).orElseThrow();
            for (Extra extra : extraRepository.findByLocal(local)) {
                assertThat(extra.getProductoExtras()).as("extra %s de %s", extra.getNombre(), tel).isNotEmpty();
            }
        }

        Producto burger = productoRepository.findByLocal(palermo).stream()
                .filter(p -> p.getNombre().equals("Burger Clásica")).findFirst().orElseThrow();
        Extra bacon = extraRepository.findByLocal(palermo).stream()
                .filter(e -> e.getNombre().equals("Bacon Extra")).findFirst().orElseThrow();

        String pedido = """
                {"requestId":"%s","cliente":{"nombre":"Demo","telefono":"+5491100005555"},
                 "modalidad":"RETIRAR","medioPago":"EFECTIVO",
                 "items":[{"productoId":%d,"cantidad":1,"extrasIds":[%d]}]}
                """.formatted(UUID.randomUUID(), burger.getId(), bacon.getId());

        mvc.perform(como("admin_palermo", post("/api/local/pedido")
                        .contentType(MediaType.APPLICATION_JSON).content(pedido)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.total").value(burger.getPrecio().add(bacon.getPrecioAdicional()).doubleValue()));
    }
}
