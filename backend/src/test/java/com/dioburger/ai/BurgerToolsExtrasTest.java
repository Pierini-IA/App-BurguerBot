package com.dioburger.ai;

import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.estados.ConfigFase;
import com.dioburger.estados.EstadosLocalService;
import com.dioburger.inbox.DerivacionHumanoService;
import com.dioburger.model.dto.ModificarPedidoDTO;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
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
import org.mockito.ArgumentCaptor;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Tools del bot y los extras (ADR-017): {@code consultar_disponibilidad} usa el listado genérico
 * con extras (H1) y {@code modificar_pedido} acepta {@code extras_ids} por ítem y distingue "no
 * vino" (conservar) de {@code []} (quitar) (H2).
 */
@DisplayName("BurgerToolsService - extras en las tools (ADR-017)")
class BurgerToolsExtrasTest {

    PedidoService pedidoService = mock(PedidoService.class);
    EstadosLocalService estadosLocalService = mock(EstadosLocalService.class);
    MenuService menuService = mock(MenuService.class);
    BurgerToolsService tools;
    Local local;
    ToolExecutionContext ctx;

    @BeforeEach
    void setUp() {
        tools = new BurgerToolsService(pedidoService, menuService, mock(ReservaService.class), mock(PlanService.class),
                new ObjectMapper(), mock(PersonalizacionBotService.class), mock(ProductoRepository.class),
                mock(DerivacionHumanoService.class), mock(PromocionService.class), estadosLocalService);
        local = Local.builder().id(1L).nombre("Local").telefono("+5491100000001").build();
        ctx = new ToolExecutionContext(local, "+5491155550000", "Ana", false, "seed");
        Pedido pedido = Pedido.builder().id(50L).estado(EstadoPedido.PENDIENTE).total(new BigDecimal("1000")).build();
        when(pedidoService.modificarPedido(any(), any(), anyString(), anyString())).thenReturn(pedido);
    }

    @SuppressWarnings("unchecked")
    @Test
    @DisplayName("modificar_pedido declara extras_ids por ítem")
    void definicionModificarConExtras() {
        ToolDefinition modificar = tools.getDefinitions(false).stream()
                .filter(d -> d.name().equals("modificar_pedido")).findFirst().orElseThrow();
        Map<String, Object> items = (Map<String, Object>) ((Map<String, Object>) modificar.parameters().get("properties")).get("items");
        Map<String, Object> itemProps = (Map<String, Object>) ((Map<String, Object>) items.get("items")).get("properties");
        assertThat(itemProps).containsKey("extras_ids");
    }

    @Test
    @DisplayName("modificar_pedido: sin extras_ids el ítem va con null (conservar); [] y [ids] pasan tal cual")
    void modificarDistingueAusenteDeVacio() {
        String args = "{\"pedido_id\":50,\"items\":["
                + "{\"producto_id\":10,\"cantidad\":1},"
                + "{\"producto_id\":11,\"cantidad\":1,\"extras_ids\":[]},"
                + "{\"producto_id\":12,\"cantidad\":2,\"extras_ids\":[100,101]}]}";

        String out = tools.execute("modificar_pedido", args, ctx);

        assertThat(out).contains("\"pedidoId\":50");
        ArgumentCaptor<ModificarPedidoDTO> captor = ArgumentCaptor.forClass(ModificarPedidoDTO.class);
        verify(pedidoService).modificarPedido(eq(50L), captor.capture(), eq(local.getTelefono()), eq("+5491155550000"));
        var items = captor.getValue().getItems();
        assertThat(items.get(0).getExtrasIds()).isNull();
        assertThat(items.get(1).getExtrasIds()).isEmpty();
        assertThat(items.get(2).getExtrasIds()).containsExactly(100L, 101L);
    }

    @Test
    @DisplayName("modificar_pedido y cancelar_pedido sin pedido_id usan el pedido más reciente del cliente")
    void sinPedidoIdUsaElUltimo() {
        Pedido ultimo = Pedido.builder().id(88L).estado(EstadoPedido.PENDIENTE).total(new BigDecimal("1000")).build();
        when(pedidoService.obtenerUltimoPedidoCliente(local.getTelefono(), "+5491155550000"))
                .thenReturn(java.util.Optional.of(ultimo));
        when(pedidoService.cancelarPedido(any(), any(), anyString(), anyString())).thenReturn(ultimo);

        tools.execute("modificar_pedido", "{\"items\":[{\"producto_id\":10,\"cantidad\":2}]}", ctx);
        tools.execute("cancelar_pedido", "{}", ctx);

        verify(pedidoService).modificarPedido(eq(88L), any(), eq(local.getTelefono()), eq("+5491155550000"));
        verify(pedidoService).cancelarPedido(eq(88L), any(), eq(local.getTelefono()), eq("+5491155550000"));
    }

    @Test
    @DisplayName("crear_pedido no duplica: si el mismo pedido ya se creó hace un momento, devuelve ese")
    void crearPedidoNoDuplica() {
        Pedido ya = Pedido.builder().id(61L).estado(EstadoPedido.PENDIENTE).total(new BigDecimal("21000")).build();
        when(pedidoService.buscarPedidoRepetidoReciente(eq(local.getTelefono()), eq("+5491155550000"), eq("RETIRAR"),
                any(), org.mockito.ArgumentMatchers.anyInt())).thenReturn(java.util.Optional.of(ya));

        String out = tools.execute("crear_pedido",
                "{\"modalidad\":\"RETIRAR\",\"medio_pago\":\"EFECTIVO\",\"items\":[{\"producto_id\":10,\"cantidad\":1}]}", ctx);

        assertThat(out).contains("\"pedidoId\":61").contains("\"yaExistia\":true");
        org.mockito.Mockito.verify(pedidoService, org.mockito.Mockito.never())
                .crearPedido(any(), anyString(), any(), any());
    }

    @Test
    @DisplayName("cancelar_pedido sin pedido_id y sin pedidos del cliente devuelve un error claro")
    void sinPedidoIdNiPedidos() {
        when(pedidoService.obtenerUltimoPedidoCliente(anyString(), anyString())).thenReturn(java.util.Optional.empty());

        String out = tools.execute("cancelar_pedido", "{}", ctx);

        assertThat(out).contains("no tiene ningún pedido reciente");
    }

    @Test
    @DisplayName("consultar_estado_pedido dice el estado con el nombre del local; CONFIRMADO se muestra como la fase de entrada")
    void consultarEstadoConNombreDelLocal() {
        Pedido pedido = Pedido.builder().id(77L).estado(EstadoPedido.EN_PREPARACION)
                .modalidad(com.dioburger.model.enums.Modalidad.RETIRAR).total(new BigDecimal("4500"))
                .horaPedido(java.time.LocalDateTime.of(2026, 12, 2, 21, 0)).build();
        when(pedidoService.obtenerUltimoPedidoCliente(local.getTelefono(), "+5491155550000"))
                .thenReturn(java.util.Optional.of(pedido));
        when(estadosLocalService.configuracion(local)).thenReturn(Map.of(
                EstadoPedido.PENDIENTE, new ConfigFase(EstadoPedido.PENDIENTE, "Recibido", "gris", false, null, false),
                EstadoPedido.EN_PREPARACION, new ConfigFase(EstadoPedido.EN_PREPARACION, "Armando tu pote", "rosa", true, "x", false)));

        String out = tools.execute("consultar_estado_pedido", "{}", ctx);
        assertThat(out).contains("\"estado\":\"Armando tu pote\"").contains("\"fase\":\"EN_PREPARACION\"");

        pedido.setEstado(EstadoPedido.CONFIRMADO);
        assertThat(tools.execute("consultar_estado_pedido", "{}", ctx)).contains("\"estado\":\"Recibido\"");
    }

    @Test
    @DisplayName("consultar_disponibilidad devuelve productos con sus extras (listado genérico)")
    void consultarDisponibilidadUsaListadoGenerico() {
        when(menuService.obtenerProductosConStock(local.getTelefono())).thenReturn(Map.of(
                "productos", List.of(Map.of("id", 10, "nombre", "Clásica",
                        "extras", List.of(Map.of("id", 100, "nombre", "Cheddar", "precio", 900, "obligatorio", false))))));

        String out = tools.execute("consultar_disponibilidad", "{}", ctx);

        assertThat(out).contains("\"productos\"").contains("\"extras\"").contains("Cheddar").doesNotContain("hamburguesas");
    }
}
