package com.dioburger.service;

import com.dioburger.exception.EstadoPedidoInvalidoException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.exception.TransicionNoPermitidaException;
import com.dioburger.model.dto.CancelarPedidoDTO;
import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.ModificarPedidoDTO;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.PedidoItemDTO;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.*;
import com.dioburger.repository.*;
import com.dioburger.service.PedidoStateMachine.Actor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Capa L5 — PedidoService: extras cobrados, validación de productos/extras del local,
 * cancelación con restauración de stock, cambio de estado por la máquina de estados y
 * restricción del bot a pedidos del mismo teléfono.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("PedidoService - estados, extras y cancelación (L5)")
class PedidoServiceEstadosYExtrasTest {

    static final String TEL_LOCAL = "+5491100000001";
    static final String TEL_CLIENTE = "+5491155550000";

    @Mock PedidoRepository pedidoRepository;
    @Mock ClienteRepository clienteRepository;
    @Mock ProductoRepository productoRepository;
    @Mock ExtraRepository extraRepository;
    @Mock StockService stockService;
    @Mock WebSocketService webSocketService;
    @Mock PrinterService printerService;
    @Mock WebhookDeliveryService webhookDeliveryService;
    @Mock WebhookNotificacionService webhookNotificacionService;
    @Mock LocalService localService;
    @Spy PedidoStateMachine stateMachine = new PedidoStateMachine();

    @InjectMocks PedidoService pedidoService;

    Local local;
    Local otroLocal;
    Cliente cliente;
    Producto hamburguesa;   // $5000
    Extra cheddar;          // +$1000, aplicable
    Extra bacon;            // +$500, aplicable

    @BeforeEach
    void setUp() {
        ConfiguracionLocal config = ConfiguracionLocal.builder()
                .permiteDelivery(true).permiteTakeAway(true)
                .horaApertura(LocalTime.of(0, 0)).horaCierre(LocalTime.of(23, 59))
                .minutosAnticipacionCancelacion(0)
                .build();
        local = Local.builder().id(1L).nombre("Local").telefono(TEL_LOCAL).configuracion(config).build();
        otroLocal = Local.builder().id(2L).nombre("Otro").telefono("+5491100000002").build();

        cliente = Cliente.builder().id(1L).nombre("Ana").telefono(TEL_CLIENTE).build();
        hamburguesa = Producto.builder().id(10L).nombre("Clásica").precio(new BigDecimal("5000")).local(local).build();
        cheddar = Extra.builder().id(100L).nombre("Cheddar").precioAdicional(new BigDecimal("1000")).activo(true).local(local).build();
        bacon = Extra.builder().id(101L).nombre("Bacon").precioAdicional(new BigDecimal("500")).activo(true).local(local).build();

        when(localService.buscarPorTelefono(TEL_LOCAL)).thenReturn(local);
        when(pedidoRepository.findByRequestId(anyString())).thenReturn(Optional.empty());
        when(clienteRepository.findByTelefono(anyString())).thenReturn(Optional.of(cliente));
        when(productoRepository.findById(10L)).thenReturn(Optional.of(hamburguesa));
        when(stockService.verificarDisponibilidad(any())).thenReturn(true);
        when(stockService.verificarStock(any(), anyInt())).thenReturn(true);
        when(extraRepository.findById(100L)).thenReturn(Optional.of(cheddar));
        when(extraRepository.findById(101L)).thenReturn(Optional.of(bacon));
        when(extraRepository.findExtrasDisponiblesParaProducto(10L)).thenReturn(List.of(cheddar, bacon));
        when(pedidoRepository.save(any(Pedido.class))).thenAnswer(inv -> inv.getArgument(0));
    }

    PedidoDTO pedidoDTO(PedidoItemDTO... items) {
        return PedidoDTO.builder()
                .requestId("REQ-" + System.nanoTime())
                .cliente(ClienteDTO.builder().nombre("Ana").telefono(TEL_CLIENTE).build())
                .modalidad("RETIRAR").medioPago("EFECTIVO")
                .items(List.of(items))
                .build();
    }

    PedidoItemDTO item(Long productoId, int cantidad, Long... extras) {
        return PedidoItemDTO.builder().productoId(productoId).cantidad(cantidad)
                .extrasIds(new ArrayList<>(List.of(extras))).build();
    }

    Pedido pedidoExistente(EstadoPedido estado, Modalidad modalidad) {
        Pedido pedido = Pedido.builder()
                .id(50L).local(local).cliente(cliente).estado(estado).modalidad(modalidad)
                .total(new BigDecimal("10000")).horaPedido(LocalDateTime.now())
                .items(new ArrayList<>())
                .build();
        pedido.getItems().add(PedidoItem.builder().pedido(pedido).producto(hamburguesa).cantidad(2).build());
        when(pedidoRepository.findById(50L)).thenReturn(Optional.of(pedido));
        return pedido;
    }

    // ==================== Extras ====================

    @Nested
    @DisplayName("Extras")
    class Extras {

        @Test
        @DisplayName("Los extras se cobran por unidad: (5000 + 1000 + 500) × 2 = 13000")
        void extrasSeSumanAlTotal() {
            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 2, 100L, 101L)), TEL_LOCAL);

            assertThat(pedido.getTotal()).isEqualByComparingTo("13000");
            PedidoItem guardado = pedido.getItems().get(0);
            assertThat(guardado.getExtrasSeleccionados())
                    .extracting(pie -> pie.getExtra().getId())
                    .containsExactly(100L, 101L);
            assertThat(guardado.getExtrasSeleccionados())
                    .allSatisfy(pie -> assertThat(pie.getPedidoItem()).isSameAs(guardado));
        }

        @Test
        @DisplayName("El pedido que se persiste lleva el total con extras")
        void totalPersistido() {
            pedidoService.crearPedido(pedidoDTO(item(10L, 1, 100L)), TEL_LOCAL);
            ArgumentCaptor<Pedido> captor = ArgumentCaptor.forClass(Pedido.class);
            verify(pedidoRepository).save(captor.capture());
            assertThat(captor.getValue().getTotal()).isEqualByComparingTo("6000");
        }

        @Test
        @DisplayName("Sin extras el total no cambia (2 × 5000)")
        void sinExtras() {
            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 2)), TEL_LOCAL);
            assertThat(pedido.getTotal()).isEqualByComparingTo("10000");
            assertThat(pedido.getItems().get(0).getExtrasSeleccionados()).isEmpty();
        }

        @Test
        @DisplayName("Extra de otro local → 400 y no se guarda nada")
        void extraDeOtroLocal() {
            Extra ajeno = Extra.builder().id(200L).nombre("Ajeno").precioAdicional(BigDecimal.ONE).activo(true).local(otroLocal).build();
            when(extraRepository.findById(200L)).thenReturn(Optional.of(ajeno));

            assertThatThrownBy(() -> pedidoService.crearPedido(pedidoDTO(item(10L, 1, 200L)), TEL_LOCAL))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("no pertenece al local");
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Extra del local pero no asociado al producto → 400")
        void extraNoAplicable() {
            Extra papas = Extra.builder().id(102L).nombre("Papas").precioAdicional(BigDecimal.TEN).activo(true).local(local).build();
            when(extraRepository.findById(102L)).thenReturn(Optional.of(papas));

            assertThatThrownBy(() -> pedidoService.crearPedido(pedidoDTO(item(10L, 1, 102L)), TEL_LOCAL))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("no se puede agregar a Clásica");
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Extra inactivo → 400")
        void extraInactivo() {
            cheddar.setActivo(false);
            assertThatThrownBy(() -> pedidoService.crearPedido(pedidoDTO(item(10L, 1, 100L)), TEL_LOCAL))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("no está disponible");
        }

        @Test
        @DisplayName("Extra repetido en el mismo item → 400")
        void extraRepetido() {
            assertThatThrownBy(() -> pedidoService.crearPedido(pedidoDTO(item(10L, 1, 100L, 100L)), TEL_LOCAL))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("repetido");
        }

        @Test
        @DisplayName("Extra inexistente → 404")
        void extraInexistente() {
            when(extraRepository.findById(999L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> pedidoService.crearPedido(pedidoDTO(item(10L, 1, 999L)), TEL_LOCAL))
                    .isInstanceOf(NotFoundException.class);
        }
    }

    // ==================== Modificar ====================

    @Nested
    @DisplayName("Modificar pedido")
    class Modificar {

        ModificarPedidoDTO dto(PedidoItemDTO... items) {
            return ModificarPedidoDTO.builder().requestId("MOD-1").items(List.of(items)).build();
        }

        @Test
        @DisplayName("Producto de otro local → 400 y no se descuenta stock")
        void productoDeOtroLocal() {
            pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            Producto ajeno = Producto.builder().id(20L).nombre("Ajeno").precio(BigDecimal.ONE).local(otroLocal).build();
            when(productoRepository.findById(20L)).thenReturn(Optional.of(ajeno));

            assertThatThrownBy(() -> pedidoService.modificarPedido(50L, dto(item(20L, 1)), TEL_LOCAL))
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("no pertenece al local");
            verify(stockService, never()).descontarStock(any(Producto.class), anyInt());
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Recalcula el total con extras")
        void recalculaTotalConExtras() {
            pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);

            Pedido pedido = pedidoService.modificarPedido(50L, dto(item(10L, 3, 100L)), TEL_LOCAL);

            assertThat(pedido.getTotal()).isEqualByComparingTo("18000"); // (5000 + 1000) × 3
            assertThat(pedido.getItems()).hasSize(1);
            assertThat(pedido.getItems().get(0).getExtrasSeleccionados()).hasSize(1);
            verify(stockService).restaurarStock(hamburguesa, 2);
            verify(stockService).descontarStock(hamburguesa, 3);
        }

        @Test
        @DisplayName("Pedido que ya no está PENDIENTE → 409")
        void noPendiente() {
            pedidoExistente(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.modificarPedido(50L, dto(item(10L, 1)), TEL_LOCAL))
                    .isInstanceOf(EstadoPedidoInvalidoException.class)
                    .hasMessageContaining("PENDIENTE");
            verify(stockService, never()).restaurarStock(any(), anyInt());
        }

        @Test
        @DisplayName("Bot: otro teléfono no puede modificar el pedido (404, sin tocar stock)")
        void botOtroTelefono() {
            pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.modificarPedido(50L, dto(item(10L, 1)), TEL_LOCAL, "+5491199999999"))
                    .isInstanceOf(NotFoundException.class);
            verify(stockService, never()).restaurarStock(any(), anyInt());
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Bot: el mismo teléfono sí puede modificar")
        void botMismoTelefono() {
            pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            Pedido pedido = pedidoService.modificarPedido(50L, dto(item(10L, 1)), TEL_LOCAL, TEL_CLIENTE);
            assertThat(pedido.getTotal()).isEqualByComparingTo("5000");
        }
    }

    // ==================== Cancelar (bot) ====================

    @Nested
    @DisplayName("Cancelar desde el bot")
    class CancelarBot {

        CancelarPedidoDTO dto = CancelarPedidoDTO.builder().requestId("CAN-1").motivo("test").build();

        @Test
        @DisplayName("Cancelar restaura el stock de cada item y notifica")
        void restauraStock() {
            pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);

            Pedido pedido = pedidoService.cancelarPedido(50L, dto, TEL_LOCAL, TEL_CLIENTE);

            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.CANCELADO);
            verify(stockService).restaurarStock(hamburguesa, 2);
            verify(webSocketService).notificarPedidoCancelado(pedido);
        }

        @Test
        @DisplayName("Otro teléfono no puede cancelar (404, sin restaurar stock)")
        void otroTelefono() {
            Pedido pedido = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cancelarPedido(50L, dto, TEL_LOCAL, "+5491199999999"))
                    .isInstanceOf(NotFoundException.class);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.PENDIENTE);
            verify(stockService, never()).restaurarStock(any(), anyInt());
        }

        @Test
        @DisplayName("Pedido LISTO no se puede cancelar → 409")
        void listoNoSeCancela() {
            pedidoExistente(EstadoPedido.LISTO, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cancelarPedido(50L, dto, TEL_LOCAL, TEL_CLIENTE))
                    .isInstanceOf(EstadoPedidoInvalidoException.class);
            verify(stockService, never()).restaurarStock(any(), anyInt());
        }
    }

    // ==================== cambiarEstado (panel) ====================

    @Nested
    @DisplayName("Cambio de estado desde el panel")
    class CambiarEstado {

        @Test
        @DisplayName("ADMIN cancela un pedido EN_PREPARACION: restaura stock y notifica cancelación")
        void adminCancelaRestauraStock() {
            pedidoExistente(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR);

            Pedido pedido = pedidoService.cambiarEstado(50L, EstadoPedido.CANCELADO, Actor.ADMIN);

            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.CANCELADO);
            verify(stockService).restaurarStock(hamburguesa, 2);
            verify(webSocketService).notificarPedidoCancelado(pedido);
        }

        @Test
        @DisplayName("COCINA no puede cancelar (403) y el stock queda igual")
        void cocinaNoCancela() {
            Pedido pedido = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cambiarEstado(50L, EstadoPedido.CANCELADO, Actor.COCINA))
                    .isInstanceOf(TransicionNoPermitidaException.class);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.PENDIENTE);
            verify(stockService, never()).restaurarStock(any(), anyInt());
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Avanzar no toca el stock y emite la actualización")
        void avanzarNoTocaStock() {
            pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            Pedido pedido = pedidoService.cambiarEstado(50L, EstadoPedido.EN_PREPARACION, Actor.COCINA);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.EN_PREPARACION);
            verify(stockService, never()).restaurarStock(any(), anyInt());
            verify(webSocketService).emitirActualizacionPedido(pedido);
        }

        @Test
        @DisplayName("LISTO en RETIRAR avisa al cliente que puede retirar")
        void listoRetirarNotifica() {
            pedidoExistente(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR);
            Pedido pedido = pedidoService.cambiarEstado(50L, EstadoPedido.LISTO, Actor.COCINA);
            verify(webhookNotificacionService).notificarPedidoListo(pedido);
        }

        @Test
        @DisplayName("EN_CAMINO avisa al cliente")
        void enCaminoNotifica() {
            pedidoExistente(EstadoPedido.LISTO, Modalidad.DELIVERY);
            Pedido pedido = pedidoService.cambiarEstado(50L, EstadoPedido.EN_CAMINO, Actor.MOSTRADOR);
            verify(webhookNotificacionService).notificarPedidoEnCamino(pedido);
        }

        @Test
        @DisplayName("Si falla el WebSocket, el cambio se guarda igual")
        void webSocketFalla() {
            pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            doThrow(new RuntimeException("ws caído")).when(webSocketService).emitirActualizacionPedido(any());
            Pedido pedido = pedidoService.cambiarEstado(50L, EstadoPedido.EN_PREPARACION, Actor.ADMIN);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.EN_PREPARACION);
        }

        @Test
        @DisplayName("Transición inexistente → 409 y no se guarda")
        void transicionInexistente() {
            pedidoExistente(EstadoPedido.ENTREGADO, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cambiarEstado(50L, EstadoPedido.EN_PREPARACION, Actor.SUPERADMIN))
                    .isInstanceOf(EstadoPedidoInvalidoException.class);
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Pedido inexistente → 404")
        void inexistente() {
            when(pedidoRepository.findById(404L)).thenReturn(Optional.empty());
            assertThatThrownBy(() -> pedidoService.cambiarEstado(404L, EstadoPedido.LISTO, Actor.ADMIN))
                    .isInstanceOf(NotFoundException.class);
        }
    }
}
