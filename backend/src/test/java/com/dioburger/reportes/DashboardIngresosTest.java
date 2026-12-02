package com.dioburger.reportes;

import com.dioburger.config.ZonaHoraria;
import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.model.enums.OrigenPedido;
import com.dioburger.repository.ClienteRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.TimeZone;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L8 — dashboard del día e ingresos (Postgres real, usuarios del seed, JWT real).
 *
 * <p>Verifica que los ingresos excluyan PENDIENTE y CANCELADO, que dashboard y reportes den el
 * mismo número para el mismo día, que el borde de medianoche se resuelva en hora argentina y
 * que el dashboard básico no esté gateado por plan. Como el seed u otros datos pueden tener
 * pedidos de hoy, los asserts comparan contra una línea base tomada antes de insertar.
 * Cada test corre en una transacción que se revierte.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class DashboardIngresosTest {

    static final String TEL_RECOLETA = "+5491198765432"; // PREMIUM
    static final String ADMIN_RECOLETA = "admin_recoleta";
    static final String ADMIN_BASICO = "admin_centro";   // local BASICO

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ClienteRepository clienteRepository;

    Local recoleta;
    Cliente cliente;

    @BeforeEach
    void setUp() {
        recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        cliente = clienteRepository.save(Cliente.builder().local(recoleta)
                .nombre("Cliente dashboard").telefono("+54911" + System.nanoTime() % 100_000_000).build());
    }

    // ---------- helpers ----------

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        return req.header("Authorization",
                "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(username)));
    }

    void pedido(EstadoPedido estado, String total, LocalDateTime hora) {
        pedidoRepository.save(Pedido.builder()
                .local(recoleta).cliente(cliente)
                .modalidad(Modalidad.RETIRAR).medioPago(MedioPago.EFECTIVO)
                .origenPedido(OrigenPedido.LOCAL).total(new BigDecimal(total))
                .estado(estado).horaPedido(hora).requestId(UUID.randomUUID().toString())
                .build());
        pedidoRepository.flush();
    }

    JsonNode getJson(String username, MockHttpServletRequestBuilder req) throws Exception {
        String body = mvc.perform(como(username, req))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body);
    }

    JsonNode estadisticasDelDia() throws Exception {
        return getJson(ADMIN_RECOLETA, get("/api/local/estadisticas/dia"));
    }

    /** totalVentas del reporte diario para un día (0 si ese día no tiene ventas). */
    BigDecimal ventasDiarias(LocalDate dia) throws Exception {
        JsonNode lista = getJson(ADMIN_RECOLETA, get("/api/reportes/ventas/diarias")
                .param("fechaInicio", dia.toString()).param("fechaFin", dia.toString()));
        return lista.isEmpty() ? BigDecimal.ZERO : lista.get(0).get("totalVentas").decimalValue();
    }

    BigDecimal ventasDashboardReportes(LocalDate dia) throws Exception {
        return getJson(ADMIN_RECOLETA, get("/api/reportes/dashboard")
                .param("fechaInicio", dia.toString()).param("fechaFin", dia.toString()))
                .get("totalVentas").decimalValue();
    }

    static BigDecimal dec(JsonNode nodo, String campo) {
        return nodo.get(campo).decimalValue();
    }

    // ---------- tests ----------

    @Test
    @DisplayName("Los ingresos del día excluyen PENDIENTE y CANCELADO; el total de pedidos cuenta todos")
    void ingresosExcluyenPendienteYCancelado() throws Exception {
        JsonNode antes = estadisticasDelDia();
        LocalDateTime hoy = ZonaHoraria.hoy().atTime(12, 0);

        pedido(EstadoPedido.PENDIENTE, "1000", hoy);
        pedido(EstadoPedido.CANCELADO, "2000", hoy);
        pedido(EstadoPedido.CONFIRMADO, "300", hoy);
        pedido(EstadoPedido.EN_PREPARACION, "50", hoy);
        pedido(EstadoPedido.LISTO, "4", hoy);
        pedido(EstadoPedido.EN_CAMINO, "2", hoy);
        pedido(EstadoPedido.ENTREGADO, "1", hoy);

        JsonNode despues = estadisticasDelDia();

        assertThat(dec(despues, "ingresosPedidos").subtract(dec(antes, "ingresosPedidos")))
                .isEqualByComparingTo("357");
        assertThat(despues.get("totalPedidos").asInt() - antes.get("totalPedidos").asInt())
                .isEqualTo(7);
        assertThat(dec(despues, "ingresosTotal"))
                .isEqualByComparingTo(dec(despues, "ingresosPedidos").add(dec(despues, "ingresosReservas")));
    }

    @Test
    @DisplayName("Dashboard del día y reportes (PREMIUM) dan el mismo total para hoy")
    void dashboardYReportesCoinciden() throws Exception {
        LocalDateTime hoy = ZonaHoraria.hoy().atTime(13, 0);
        pedido(EstadoPedido.ENTREGADO, "1500", hoy);
        pedido(EstadoPedido.CONFIRMADO, "800", hoy);
        pedido(EstadoPedido.PENDIENTE, "999", hoy);
        pedido(EstadoPedido.CANCELADO, "777", hoy);

        BigDecimal dashboard = dec(estadisticasDelDia(), "ingresosPedidos");

        assertThat(dashboard).isGreaterThanOrEqualTo(new BigDecimal("2300"));
        assertThat(ventasDiarias(ZonaHoraria.hoy())).isEqualByComparingTo(dashboard);
        assertThat(ventasDashboardReportes(ZonaHoraria.hoy())).isEqualByComparingTo(dashboard);
    }

    @Test
    @DisplayName("Borde de medianoche: 23:30 cuenta en su día; las 00:00 del día siguiente no")
    void bordeDeMedianoche() throws Exception {
        LocalDate hoy = ZonaHoraria.hoy();
        LocalDate ayer = hoy.minusDays(1);
        BigDecimal antesHoy = dec(estadisticasDelDia(), "ingresosPedidos");
        BigDecimal antesAyer = ventasDiarias(ayer);

        pedido(EstadoPedido.CONFIRMADO, "111", hoy.atTime(23, 30));          // hoy
        pedido(EstadoPedido.CONFIRMADO, "13", hoy.atStartOfDay());           // hoy (00:00 exactas)
        pedido(EstadoPedido.ENTREGADO, "5000", ayer.atTime(23, 59, 59));     // ayer
        pedido(EstadoPedido.ENTREGADO, "7000", hoy.plusDays(1).atStartOfDay()); // mañana

        BigDecimal dashboardHoy = dec(estadisticasDelDia(), "ingresosPedidos");
        assertThat(dashboardHoy.subtract(antesHoy)).isEqualByComparingTo("124");
        assertThat(ventasDiarias(hoy)).isEqualByComparingTo(dashboardHoy);
        assertThat(ventasDiarias(ayer).subtract(antesAyer)).isEqualByComparingTo("5000");
    }

    @Test
    @DisplayName("La JVM usa la zona de Argentina: 02:30 UTC del día siguiente sigue siendo hoy")
    void zonaHorariaArgentina() {
        assertThat(TimeZone.getDefault().toZoneId()).isEqualTo(ZonaHoraria.ZONA);
        assertThat(ZonaHoraria.fechaDe(Instant.parse("2026-12-03T02:30:00Z")))
                .isEqualTo(LocalDate.of(2026, 12, 2));
        // LocalDateTime.now() (lo que usa PedidoService al crear) coincide con la hora argentina
        assertThat(Duration.between(LocalDateTime.now(), ZonaHoraria.ahora()).abs())
                .isLessThan(Duration.ofMinutes(1));
    }

    @Test
    @DisplayName("El dashboard básico funciona en plan BASICO; los reportes avanzados no")
    void dashboardNoEstaGateado() throws Exception {
        mvc.perform(como(ADMIN_BASICO, get("/api/local/estadisticas/dia")))
                .andExpect(status().isOk());
        mvc.perform(como(ADMIN_BASICO, get("/api/reportes/ventas/diarias")
                        .param("fechaInicio", ZonaHoraria.hoy().toString())
                        .param("fechaFin", ZonaHoraria.hoy().toString())))
                .andExpect(status().isPaymentRequired());
    }
}
