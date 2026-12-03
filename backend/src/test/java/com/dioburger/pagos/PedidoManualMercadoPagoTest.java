package com.dioburger.pagos;

import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.PedidoItemDTO;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.jayway.jsonpath.JsonPath;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Alta manual de pedidos con Mercado Pago (ADR-021) por {@code POST /api/local/pedido}: el
 * pedido sale con el link de pago creado por el mismo {@link MercadoPagoService} que usa el
 * bot; si el local no tiene Mercado Pago activo se rechaza sin crear nada; si Mercado Pago
 * falla el pedido queda igual y {@code POST /api/local/pedidos/{id}/link-pago} reintenta.
 *
 * <p>Contra Postgres real con el seed demo y JWT real; la API de Mercado Pago está mockeada
 * ({@link MercadoPagoClient}). Cada test corre en una transacción que se revierte.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class PedidoManualMercadoPagoTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TOKEN = "APP_USR-3333333333333333-333333-manualmanual-12345678";
    static final String LINK = "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-manual";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired MercadoPagoCuentaRepository cuentas;
    @MockBean MercadoPagoClient client;

    final ObjectMapper json = new ObjectMapper();
    Local palermo;
    Producto producto;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        palermo.getConfiguracion().setPermiteTakeAway(true);
        localRepository.save(palermo);
        // Por si quedó una cuenta de otro test: se borra antes de insertar la nueva (local_id único).
        cuentas.findByLocal_Id(palermo.getId()).ifPresent(c -> {
            cuentas.delete(c);
            cuentas.flush();
        });
        producto = productoRepository.save(Producto.builder()
                .local(palermo).nombre("Doble manual " + UUID.randomUUID())
                .precio(new BigDecimal("9000")).precioBase(new BigDecimal("9000"))
                .estaAgotado(false).build());
    }

    private void conectarPalermo(boolean activo) {
        cuentas.saveAndFlush(MercadoPagoCuenta.builder()
                .local(palermo).accessToken(TOKEN).activo(activo)
                .actualizadoEn(LocalDateTime.now()).build());
    }

    private MockHttpServletRequestBuilder comoUsuario(MockHttpServletRequestBuilder req, String username) {
        return req.header("Authorization", "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(username)));
    }

    private PedidoDTO pedido(String medioPago) {
        return PedidoDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(ClienteDTO.builder().nombre("Cliente de mostrador").telefono("mostrador").build())
                .modalidad("RETIRAR").medioPago(medioPago)
                .items(List.of(PedidoItemDTO.builder().productoId(producto.getId()).cantidad(1).build()))
                .build();
    }

    private MockHttpServletRequestBuilder alta(PedidoDTO dto, String username) throws Exception {
        return comoUsuario(post("/api/local/pedido"), username)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(dto));
    }

    @Test
    @DisplayName("ADMIN carga un pedido con Mercado Pago: la respuesta trae el link y el pedido queda pendiente de cobro")
    void admin_conMercadoPago_devuelveLink() throws Exception {
        conectarPalermo(true);
        when(client.crearPreferencia(eq(TOKEN), anyMap(), anyString()))
                .thenReturn(Map.of("id", "pref-manual", "init_point", LINK));

        String body = mvc.perform(alta(pedido("MERCADO_PAGO"), "admin_palermo"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.medioPago").value("MERCADO_PAGO"))
                .andExpect(jsonPath("$.estadoPago").value("PENDIENTE"))
                .andExpect(jsonPath("$.linkPago").value(LINK))
                .andExpect(jsonPath("$.mpReferencia").doesNotExist())
                .andReturn().getResponse().getContentAsString();

        Number id = JsonPath.read(body, "$.id");
        Pedido guardado = pedidoRepository.findById(id.longValue()).orElseThrow();
        assertThat(guardado.getLinkPago()).isEqualTo(LINK);
        assertThat(guardado.getMpPreferenceId()).isEqualTo("pref-manual");
        assertThat(guardado.getMpReferencia()).startsWith("platto-");
        assertThat(guardado.getEstadoPago()).isEqualTo(EstadoPago.PENDIENTE);
        verify(client, times(1)).crearPreferencia(eq(TOKEN), anyMap(), eq(guardado.getMpReferencia()));
    }

    @Test
    @DisplayName("MOSTRADOR ve Mercado Pago disponible y también carga el pedido con link")
    void mostrador_disponibleYAlta() throws Exception {
        mvc.perform(comoUsuario(get("/api/local/mercado-pago/disponible"), "mostrador_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activo").value(false))
                .andExpect(jsonPath("$.tokenUltimos4").doesNotExist());

        conectarPalermo(true);
        when(client.crearPreferencia(eq(TOKEN), anyMap(), anyString()))
                .thenReturn(Map.of("id", "pref-manual", "init_point", LINK));

        mvc.perform(comoUsuario(get("/api/local/mercado-pago/disponible"), "mostrador_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activo").value(true));

        mvc.perform(alta(pedido("MERCADO_PAGO"), "mostrador_palermo"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.linkPago").value(LINK));
    }

    @Test
    @DisplayName("COCINA no consulta la disponibilidad de Mercado Pago")
    void cocina_sinDisponibilidad() throws Exception {
        mvc.perform(comoUsuario(get("/api/local/mercado-pago/disponible"), "cocina_palermo"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Local sin Mercado Pago (o apagado): 400 y no se crea el pedido ni se llama a Mercado Pago")
    void sinMercadoPagoActivo_rechaza() throws Exception {
        PedidoDTO sinCuenta = pedido("MERCADO_PAGO");
        mvc.perform(alta(sinCuenta, "admin_palermo")).andExpect(status().isBadRequest());
        assertThat(pedidoRepository.findByRequestId(sinCuenta.getRequestId())).isEmpty();

        conectarPalermo(false);
        PedidoDTO apagado = pedido("mercado_pago");
        mvc.perform(alta(apagado, "admin_palermo")).andExpect(status().isBadRequest());
        assertThat(pedidoRepository.findByRequestId(apagado.getRequestId())).isEmpty();

        verify(client, never()).crearPreferencia(anyString(), anyMap(), anyString());
    }

    @Test
    @DisplayName("Si Mercado Pago falla el pedido queda cargado sin link, y el reintento lo genera")
    void linkFalla_pedidoIgualYReintento() throws Exception {
        conectarPalermo(true);
        when(client.crearPreferencia(eq(TOKEN), anyMap(), anyString()))
                .thenThrow(new MercadoPagoClient.MercadoPagoException("Mercado Pago caído"))
                .thenReturn(Map.of("id", "pref-manual", "init_point", LINK));

        String body = mvc.perform(alta(pedido("MERCADO_PAGO"), "admin_palermo"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.medioPago").value("MERCADO_PAGO"))
                .andExpect(jsonPath("$.linkPago").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        Number id = JsonPath.read(body, "$.id");

        mvc.perform(comoUsuario(post("/api/local/pedidos/" + id + "/link-pago"), "mostrador_palermo"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.linkPago").value(LINK));
        assertThat(pedidoRepository.findById(id.longValue()).orElseThrow().getLinkPago()).isEqualTo(LINK);

        // Otro local no puede generar (ni ver) el link de este pedido.
        mvc.perform(comoUsuario(post("/api/local/pedidos/" + id + "/link-pago"), "admin_recoleta"))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("Reintentar el link de un pedido que no es con Mercado Pago → 422 sin llamar a Mercado Pago")
    void reintento_pedidoSinMercadoPago_422() throws Exception {
        String body = mvc.perform(alta(pedido("EFECTIVO"), "admin_palermo"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.linkPago").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        Number id = JsonPath.read(body, "$.id");

        mvc.perform(comoUsuario(post("/api/local/pedidos/" + id + "/link-pago"), "admin_palermo"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.message").value("El pedido no es con Mercado Pago"));
        verify(client, never()).crearPreferencia(anyString(), anyMap(), anyString());
    }

    @Test
    @DisplayName("Con otro medio de pago no se crea link aunque el local tenga Mercado Pago")
    void otroMedio_sinLink() throws Exception {
        conectarPalermo(true);
        mvc.perform(alta(pedido(MedioPago.EFECTIVO.name()), "admin_palermo"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.linkPago").doesNotExist());
        verify(client, never()).crearPreferencia(anyString(), anyMap(), anyString());
    }
}
