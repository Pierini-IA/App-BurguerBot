package com.dioburger.ai;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.channels.ChannelName;
import com.dioburger.estados.EstadosLocalService;
import com.dioburger.inbox.DerivacionHumanoService;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.pagos.MercadoPagoService;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.service.MenuService;
import com.dioburger.service.PedidoService;
import com.dioburger.service.PlanService;
import com.dioburger.service.PromocionService;
import com.dioburger.service.ReservaService;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Tools del bot con Mercado Pago (ADR-021): {@code crear_pedido} devuelve el link con la
 * instrucción de mandarlo tal cual; si el link falla el pedido igual queda creado y el bot
 * ofrece otro medio; {@code consultar_estado_pedido} responde "¿ya pagué?".
 */
@DisplayName("BurgerToolsService - Mercado Pago en el chat (ADR-021)")
class BurgerToolsMercadoPagoTest {

    static final String LINK = "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-1";

    PedidoService pedidoService = mock(PedidoService.class);
    ProductoRepository productoRepository = mock(ProductoRepository.class);
    PromocionService promocionService = mock(PromocionService.class);
    MercadoPagoService mercadoPagoService = mock(MercadoPagoService.class);
    BurgerToolsService tools;
    Local local;
    ToolExecutionContext ctx;
    Pedido pedido;

    @BeforeEach
    void setUp() {
        tools = new BurgerToolsService(pedidoService, mock(MenuService.class), mock(ReservaService.class),
                mock(PlanService.class), new ObjectMapper(), mock(PersonalizacionBotService.class),
                productoRepository, mock(DerivacionHumanoService.class), promocionService,
                mock(EstadosLocalService.class));
        ReflectionTestUtils.setField(tools, "mercadoPagoService", mercadoPagoService);

        local = Local.builder().id(1L).nombre("Local").telefono("+5491100000001").build();
        // Lo que arma AgentEngineService cuando el local tiene Mercado Pago activo.
        PersonalizacionBotDTO personalizacion = PersonalizacionBotDTO.defaults();
        personalizacion.getNegocio().setMediosPago(List.copyOf(EnumSet.of(MedioPago.EFECTIVO, MedioPago.MERCADO_PAGO)));
        ctx = new ToolExecutionContext(local, "5491155550000", "Ana", false, "wamid.1", false, personalizacion,
                ChannelName.WHATSAPP);

        pedido = Pedido.builder().id(80L).local(local).estado(EstadoPedido.PENDIENTE).modalidad(Modalidad.RETIRAR)
                .medioPago(MedioPago.MERCADO_PAGO).estadoPago(EstadoPago.PENDIENTE)
                .total(new BigDecimal("9000")).horaPedido(LocalDateTime.of(2026, 12, 3, 21, 0)).build();
        when(pedidoService.crearPedido(any(), anyString(), any(), any())).thenReturn(pedido);
    }

    private static String args(String medio) {
        return "{\"modalidad\":\"RETIRAR\",\"medio_pago\":\"" + medio + "\",\"items\":[{\"producto_id\":10,\"cantidad\":1}]}";
    }

    @Test
    @DisplayName("crear_pedido con MERCADO_PAGO devuelve linkPago y la instrucción de mandarlo tal cual")
    void crearConLink() {
        when(mercadoPagoService.crearLinkDePago(80L)).thenReturn(new MercadoPagoService.LinkDePago(LINK, null));

        String out = tools.execute("crear_pedido", args("MERCADO_PAGO"), ctx);

        assertThat(out).contains("\"pedidoId\":80").contains("\"linkPago\":\"" + LINK + "\"")
                .contains("\"instruccion\"").contains("tal cual");
    }

    @Test
    @DisplayName("Si el link falla, el pedido queda creado y el bot ofrece otro medio (sin link inventado)")
    void linkFalla_pedidoIgualCreado() {
        when(mercadoPagoService.crearLinkDePago(80L))
                .thenReturn(new MercadoPagoService.LinkDePago(null, "Mercado Pago no pudo generar el link de pago"));

        String out = tools.execute("crear_pedido", args("MERCADO_PAGO"), ctx);

        assertThat(out).contains("\"pedidoId\":80").contains("linkPagoError").contains("otro medio")
                .doesNotContain("\"linkPago\":");
        verify(pedidoService).crearPedido(any(), eq(local.getTelefono()), any(), eq(ChannelName.WHATSAPP));
    }

    @Test
    @DisplayName("Si el servicio de Mercado Pago lanza, el pedido no se pierde")
    void linkLanza_pedidoNoSePierde() {
        when(mercadoPagoService.crearLinkDePago(80L)).thenThrow(new RuntimeException("boom"));

        String out = tools.execute("crear_pedido", args("MERCADO_PAGO"), ctx);

        assertThat(out).contains("\"pedidoId\":80").contains("linkPagoError").doesNotContain("\"error\"");
    }

    @Test
    @DisplayName("Con otro medio no se crea link")
    void otroMedioSinLink() {
        pedido.setMedioPago(MedioPago.EFECTIVO);
        String out = tools.execute("crear_pedido", args("EFECTIVO"), ctx);
        assertThat(out).doesNotContain("linkPago");
        verify(mercadoPagoService, never()).crearLinkDePago(any());
    }

    @Test
    @DisplayName("Si el local no tiene Mercado Pago entre sus medios, crear_pedido lo rechaza sin crear nada")
    void sinMercadoPagoEnElLocal() {
        PersonalizacionBotDTO sinMp = PersonalizacionBotDTO.defaults();
        ToolExecutionContext sinMpCtx = new ToolExecutionContext(local, "5491155550000", "Ana", false, "wamid.2",
                false, sinMp, ChannelName.WHATSAPP);

        String out = tools.execute("crear_pedido", args("MERCADO_PAGO"), sinMpCtx);

        assertThat(out).contains("no acepta MERCADO_PAGO");
        verify(pedidoService, never()).crearPedido(any(), anyString(), any(), any());
    }

    @Test
    @DisplayName("consultar_estado_pedido informa estadoPago (y reenvía el link si sigue pendiente)")
    void yaPague() {
        pedido.setLinkPago(LINK);
        when(pedidoService.obtenerUltimoPedidoCliente(local.getTelefono(), "5491155550000")).thenReturn(Optional.of(pedido));

        String pendiente = tools.execute("consultar_estado_pedido", "{}", ctx);
        assertThat(pendiente).contains("\"estadoPago\":\"PENDIENTE\"").contains("\"medioPago\":\"MERCADO_PAGO\"")
                .contains("\"linkPago\"");

        pedido.setEstadoPago(EstadoPago.PAGADO);
        String pagado = tools.execute("consultar_estado_pedido", "{}", ctx);
        assertThat(pagado).contains("\"estadoPago\":\"PAGADO\"").doesNotContain("linkPago");
    }

    @Test
    @DisplayName("El enum de medio_pago de crear_pedido sigue a los medios del local; sin lista no ofrece Mercado Pago")
    void definiciones() {
        assertThat(tools.getDefinitions(false).toString()).doesNotContain("MERCADO_PAGO");
        assertThat(tools.getDefinitions(false, List.of(MedioPago.EFECTIVO, MedioPago.MERCADO_PAGO)).toString())
                .contains("MERCADO_PAGO");
    }

    @Test
    @DisplayName("Simulador: devuelve un link de prueba y no llama a Mercado Pago")
    void simulador() {
        ToolExecutionContext sim = new ToolExecutionContext(local, "SIMULADOR", "Cliente de prueba", false, "sim-1",
                true, ctx.personalizacion(), ChannelName.WHATSAPP);
        Producto producto = Producto.builder().id(10L).nombre("Clásica").precio(new BigDecimal("9000"))
                .estaAgotado(false).build();
        when(productoRepository.findByIdAndLocal(10L, local)).thenReturn(Optional.of(producto));
        when(promocionService.precioDeVenta(producto)).thenReturn(new BigDecimal("9000"));

        String out = tools.execute("crear_pedido", args("MERCADO_PAGO"), sim);

        assertThat(out).contains(BurgerToolsService.LINK_PAGO_SIMULADO);
        verify(mercadoPagoService, never()).crearLinkDePago(any());
        verify(pedidoService, never()).crearPedido(any(), anyString(), any(), any());
    }
}
