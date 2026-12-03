package com.dioburger.service;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.estados.PedidoEstadoCambiadoEvent;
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
    @Mock com.dioburger.estados.EstadosLocalService estadosLocalService;
    @Mock org.springframework.context.ApplicationEventPublisher eventos;
    @Mock LocalService localService;
    @Spy PedidoStateMachine stateMachine = new PedidoStateMachine();
    @Spy PromocionService promocionService = new PromocionService();
    @Mock PersonalizacionBotService personalizacionBotService;

    @InjectMocks PedidoService pedidoService;

    Local local;
    Local otroLocal;
    Cliente cliente;
    Producto hamburguesa;   // $5000
    Extra cheddar;          // +$1000, aplicable
    Extra bacon;            // +$500, aplicable

    @BeforeEach
    void setUp() {
        // costoEnvio() es lógica real sobre obtener() (mockeado en cada test que lo necesita).
        lenient().when(personalizacionBotService.costoEnvio(any())).thenCallRealMethod();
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
        when(clienteRepository.findByLocalAndTelefono(any(), anyString())).thenReturn(Optional.of(cliente));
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

        PedidoItemDTO itemSinExtras(Long productoId, int cantidad) {
            // extras_ids no vino (null): distinto de [] explícito
            return PedidoItemDTO.builder().productoId(productoId).cantidad(cantidad).extrasIds(null).build();
        }

        @Test
        @DisplayName("H2: sin extras_ids conserva los extras que tenía el mismo producto")
        void sinExtrasIdsConservaExtras() {
            Pedido existente = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            existente.getItems().get(0).agregarExtra(cheddar);
            existente.getItems().get(0).agregarExtra(bacon);

            Pedido pedido = pedidoService.modificarPedido(50L, dto(itemSinExtras(10L, 3)), TEL_LOCAL, TEL_CLIENTE);

            assertThat(pedido.getItems().get(0).getExtrasSeleccionados())
                    .extracting(pie -> pie.getExtra().getId())
                    .containsExactly(100L, 101L);
            assertThat(pedido.getTotal()).isEqualByComparingTo("19500"); // (5000 + 1000 + 500) × 3
        }

        @Test
        @DisplayName("H2: extras_ids [] explícito quita los extras")
        void extrasVaciosLosQuita() {
            Pedido existente = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            existente.getItems().get(0).agregarExtra(cheddar);

            Pedido pedido = pedidoService.modificarPedido(50L, dto(item(10L, 2)), TEL_LOCAL, TEL_CLIENTE);

            assertThat(pedido.getItems().get(0).getExtrasSeleccionados()).isEmpty();
            assertThat(pedido.getTotal()).isEqualByComparingTo("10000");
        }

        @Test
        @DisplayName("H2: extras_ids nuevos reemplazan a los anteriores")
        void extrasNuevosReemplazan() {
            Pedido existente = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            existente.getItems().get(0).agregarExtra(cheddar);

            Pedido pedido = pedidoService.modificarPedido(50L, dto(item(10L, 1, 101L)), TEL_LOCAL, TEL_CLIENTE);

            assertThat(pedido.getItems().get(0).getExtrasSeleccionados())
                    .extracting(pie -> pie.getExtra().getId())
                    .containsExactly(101L);
        }

        @Test
        @DisplayName("H2: un producto que no estaba en el pedido no hereda extras de otro")
        void otroProductoNoHereda() {
            Pedido existente = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            existente.getItems().get(0).agregarExtra(cheddar);
            Producto papas = Producto.builder().id(11L).nombre("Papas").precio(new BigDecimal("3000")).local(local).build();
            when(productoRepository.findById(11L)).thenReturn(Optional.of(papas));

            Pedido pedido = pedidoService.modificarPedido(50L, dto(itemSinExtras(11L, 1)), TEL_LOCAL, TEL_CLIENTE);

            assertThat(pedido.getItems().get(0).getExtrasSeleccionados()).isEmpty();
            assertThat(pedido.getTotal()).isEqualByComparingTo("3000");
        }

        @Test
        @DisplayName("H2: al conservar se caen los extras que el local desactivó (no bloquea la modificación)")
        void conservaSoloHabilitados() {
            Pedido existente = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            existente.getItems().get(0).agregarExtra(cheddar);
            existente.getItems().get(0).agregarExtra(bacon);
            when(extraRepository.findExtrasDisponiblesParaProducto(10L)).thenReturn(List.of(bacon));

            Pedido pedido = pedidoService.modificarPedido(50L, dto(itemSinExtras(10L, 1)), TEL_LOCAL, TEL_CLIENTE);

            assertThat(pedido.getItems().get(0).getExtrasSeleccionados())
                    .extracting(pie -> pie.getExtra().getId())
                    .containsExactly(101L);
        }

        @Test
        @DisplayName("H3: la hora nueva va a hora_programada; hora_pedido (registro) no cambia")
        void horaVaAProgramada() {
            org.junit.jupiter.api.Assumptions.assumeTrue(
                    com.dioburger.config.ZonaHoraria.ahora().toLocalTime().isBefore(LocalTime.of(23, 0)),
                    "cerca de medianoche no hay una hora 'más tarde hoy' para probar");
            Pedido existente = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            LocalDateTime registro = existente.getHoraPedido();
            LocalDateTime enUnRato = com.dioburger.config.ZonaHoraria.ahora().plusMinutes(30).withSecond(0).withNano(0);
            ModificarPedidoDTO conHora = ModificarPedidoDTO.builder().requestId("MOD-H")
                    .items(List.of(item(10L, 1))).horaPedido(enUnRato.toLocalTime().toString()).build();

            Pedido pedido = pedidoService.modificarPedido(50L, conHora, TEL_LOCAL);

            assertThat(pedido.getHoraProgramada()).isEqualTo(enUnRato);
            assertThat(pedido.getHoraPedido()).isEqualTo(registro);
        }
    }

    // ==================== Hora programada (H3, ADR-017) ====================

    @Nested
    @DisplayName("Hora programada (solo hoy)")
    class HoraProgramada {

        PedidoDTO conHora(String hora) {
            PedidoDTO dto = pedidoDTO(item(10L, 1));
            dto.setHoraPedido(hora);
            return dto;
        }

        @Test
        @DisplayName("hora_pedido de hoy se guarda como hora programada; hora_pedido es el registro")
        void seGuarda() {
            org.junit.jupiter.api.Assumptions.assumeTrue(
                    com.dioburger.config.ZonaHoraria.ahora().toLocalTime().isBefore(LocalTime.of(23, 0)),
                    "cerca de medianoche no hay una hora 'más tarde hoy' para probar");
            LocalDateTime enUnRato = com.dioburger.config.ZonaHoraria.ahora().plusMinutes(45).withSecond(0).withNano(0);

            Pedido pedido = pedidoService.crearPedido(conHora(enUnRato.toLocalTime().toString()), TEL_LOCAL);

            assertThat(pedido.getHoraProgramada()).isEqualTo(enUnRato);
            assertThat(pedido.getHoraPedido()).isBefore(enUnRato);
        }

        @Test
        @DisplayName("Sin hora_pedido no hay hora programada (lo antes posible)")
        void sinHora() {
            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 1)), TEL_LOCAL);
            assertThat(pedido.getHoraProgramada()).isNull();
        }

        @Test
        @DisplayName("Para mañana → 400 claro y no se guarda nada")
        void maniana() {
            String maniana = com.dioburger.config.ZonaHoraria.hoy().plusDays(1) + " 12:00";

            assertThatThrownBy(() -> pedidoService.crearPedido(conHora(maniana), TEL_LOCAL))
                    .isInstanceOf(com.dioburger.exception.HorarioNoDisponibleException.class)
                    .hasMessageContaining("solo se toman pedidos programados para hoy");
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Franja llena → 400 aunque la hora sea válida")
        void franjaLlena() {
            org.junit.jupiter.api.Assumptions.assumeTrue(
                    com.dioburger.config.ZonaHoraria.ahora().toLocalTime().isBefore(LocalTime.of(23, 0)));
            when(pedidoRepository.countPedidosEnIntervalo(any(), any(), any())).thenReturn(5L);
            String enUnRato = com.dioburger.config.ZonaHoraria.ahora().plusMinutes(30).toLocalTime()
                    .withSecond(0).withNano(0).toString();

            assertThatThrownBy(() -> pedidoService.crearPedido(conHora(enUnRato), TEL_LOCAL))
                    .isInstanceOf(com.dioburger.exception.HorarioNoDisponibleException.class)
                    .hasMessageContaining("ya está completo");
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
        @DisplayName("El bot no puede cancelar un pedido LISTO → 403 (solo gestión, ADR-015)")
        void listoNoSeCancela() {
            Pedido pedido = pedidoExistente(EstadoPedido.LISTO, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cancelarPedido(50L, dto, TEL_LOCAL, TEL_CLIENTE))
                    .isInstanceOf(TransicionNoPermitidaException.class);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.LISTO);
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
        @DisplayName("ADR-017: LISTO publica el cambio de estado (el aviso al cliente sale después del commit)")
        void listoRetirarNotifica() {
            pedidoExistente(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR);
            pedidoService.cambiarEstado(50L, EstadoPedido.LISTO, Actor.COCINA);
            verify(eventos).publishEvent(new PedidoEstadoCambiadoEvent(50L, EstadoPedido.EN_PREPARACION, EstadoPedido.LISTO));
        }

        @Test
        @DisplayName("ADR-017: EN_CAMINO publica el cambio de estado")
        void enCaminoNotifica() {
            pedidoExistente(EstadoPedido.LISTO, Modalidad.DELIVERY);
            pedidoService.cambiarEstado(50L, EstadoPedido.EN_CAMINO, Actor.MOSTRADOR);
            verify(eventos).publishEvent(new PedidoEstadoCambiadoEvent(50L, EstadoPedido.LISTO, EstadoPedido.EN_CAMINO));
        }

        @Test
        @DisplayName("ADR-017: un 409 no publica nada (no hay aviso de un cambio que no pasó)")
        void transicionRechazadaNoPublica() {
            pedidoExistente(EstadoPedido.ENTREGADO, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cambiarEstado(50L, EstadoPedido.LISTO, Actor.ADMIN))
                    .isInstanceOf(EstadoPedidoInvalidoException.class);
            verify(eventos, never()).publishEvent(any(Object.class));
        }

        @Test
        @DisplayName("ADR-017: el local saltea LISTO → EN_PREPARACION pasa directo a ENTREGADO (mostrador) y LISTO es 409")
        void salteaListo() {
            when(estadosLocalService.fasesSalteadas(any())).thenReturn(java.util.EnumSet.of(EstadoPedido.LISTO));
            pedidoExistente(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR);

            assertThatThrownBy(() -> pedidoService.cambiarEstado(50L, EstadoPedido.LISTO, Actor.COCINA))
                    .isInstanceOf(EstadoPedidoInvalidoException.class);
            assertThatThrownBy(() -> pedidoService.cambiarEstado(50L, EstadoPedido.ENTREGADO, Actor.COCINA))
                    .isInstanceOf(TransicionNoPermitidaException.class);

            Pedido pedido = pedidoService.cambiarEstado(50L, EstadoPedido.ENTREGADO, Actor.MOSTRADOR);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.ENTREGADO);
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

        @Test
        @DisplayName("ADMIN cancela un LISTO: queda CANCELADO y el stock NO se devuelve (ADR-015)")
        void adminCancelaListoSinDevolverStock() {
            pedidoExistente(EstadoPedido.LISTO, Modalidad.RETIRAR);

            Pedido pedido = pedidoService.cambiarEstado(50L, EstadoPedido.CANCELADO, Actor.ADMIN);

            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.CANCELADO);
            verify(stockService, never()).restaurarStock(any(), anyInt());
            verify(webSocketService).notificarPedidoCancelado(pedido);
        }

        @Test
        @DisplayName("COCINA no puede cancelar un LISTO (403) y el pedido no cambia")
        void cocinaNoCancelaListo() {
            Pedido pedido = pedidoExistente(EstadoPedido.LISTO, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cambiarEstado(50L, EstadoPedido.CANCELADO, Actor.COCINA))
                    .isInstanceOf(TransicionNoPermitidaException.class);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.LISTO);
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Pedir CONFIRMADO → 409 aunque sea ADMIN, y no se guarda")
        void confirmadoRechazado() {
            Pedido pedido = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
            assertThatThrownBy(() -> pedidoService.cambiarEstado(50L, EstadoPedido.CONFIRMADO, Actor.ADMIN))
                    .isInstanceOf(EstadoPedidoInvalidoException.class);
            assertThat(pedido.getEstado()).isEqualTo(EstadoPedido.PENDIENTE);
            verify(pedidoRepository, never()).save(any());
        }
    }

    // ==================== ADR-015: promo, envío y cliente por local ====================

    @Nested
    @DisplayName("Precio de promo, costo de envío y cliente por local (ADR-015)")
    class PromoEnvioCliente {

        PersonalizacionBotDTO conEnvio(String costo) {
            return PersonalizacionBotDTO.builder()
                    .negocio(PersonalizacionBotDTO.Negocio.builder()
                            .costoEnvio(costo != null ? new BigDecimal(costo) : null)
                            .build())
                    .build();
        }

        PedidoDTO delivery(PedidoItemDTO... items) {
            PedidoDTO dto = pedidoDTO(items);
            dto.setModalidad("DELIVERY");
            dto.setDireccionEnvio("Av. Siempre Viva 742");
            return dto;
        }

        @Test
        @DisplayName("Promo vigente: el item se cobra al precio de promo (2 × 4000 = 8000)")
        void promoVigenteCobraPrecioPromo() {
            hamburguesa.setTienePromocion(true);
            hamburguesa.setPrecioPromocion(new BigDecimal("4000"));
            doReturn(true).when(promocionService).esPromocionActiva(any(Producto.class), any(LocalDateTime.class));

            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 2)), TEL_LOCAL);

            assertThat(pedido.getTotal()).isEqualByComparingTo("8000");
            assertThat(pedido.getItems().get(0).getPrecioProducto()).isEqualByComparingTo("4000");
            assertThat(pedido.getItems().get(0).getPrecioUnitario()).isEqualByComparingTo("4000");
        }

        @Test
        @DisplayName("Promo no vigente: se cobra el precio normal (2 × 5000 = 10000)")
        void promoNoVigenteCobraPrecioNormal() {
            hamburguesa.setTienePromocion(true);
            hamburguesa.setPrecioPromocion(new BigDecimal("4000"));
            doReturn(false).when(promocionService).esPromocionActiva(any(Producto.class), any(LocalDateTime.class));

            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 2)), TEL_LOCAL);

            assertThat(pedido.getTotal()).isEqualByComparingTo("10000");
            assertThat(pedido.getItems().get(0).getPrecioProducto()).isEqualByComparingTo("5000");
        }

        @Test
        @DisplayName("Promo vigente con extras: (4000 + 1000) × 2 = 10000")
        void promoConExtras() {
            hamburguesa.setTienePromocion(true);
            hamburguesa.setPrecioPromocion(new BigDecimal("4000"));
            doReturn(true).when(promocionService).esPromocionActiva(any(Producto.class), any(LocalDateTime.class));

            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 2, 100L)), TEL_LOCAL);

            assertThat(pedido.getTotal()).isEqualByComparingTo("10000");
        }

        @Test
        @DisplayName("DELIVERY suma el costo de envío del local y lo guarda en el pedido")
        void deliverySumaEnvio() {
            when(personalizacionBotService.obtener(local)).thenReturn(conEnvio("1500"));

            Pedido pedido = pedidoService.crearPedido(delivery(item(10L, 2)), TEL_LOCAL);

            assertThat(pedido.getCostoEnvio()).isEqualByComparingTo("1500");
            assertThat(pedido.getTotal()).isEqualByComparingTo("11500"); // 2 × 5000 + 1500
        }

        @Test
        @DisplayName("RETIRAR no paga envío aunque el local tenga costo configurado")
        void retirarSinEnvio() {
            when(personalizacionBotService.obtener(local)).thenReturn(conEnvio("1500"));

            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 2)), TEL_LOCAL);

            assertThat(pedido.getCostoEnvio()).isEqualByComparingTo("0");
            assertThat(pedido.getTotal()).isEqualByComparingTo("10000");
        }

        @Test
        @DisplayName("DELIVERY con costo de envío null o 0 = sin costo")
        void deliverySinCostoConfigurado() {
            when(personalizacionBotService.obtener(local)).thenReturn(conEnvio(null));
            Pedido sinCosto = pedidoService.crearPedido(delivery(item(10L, 1)), TEL_LOCAL);
            assertThat(sinCosto.getCostoEnvio()).isEqualByComparingTo("0");
            assertThat(sinCosto.getTotal()).isEqualByComparingTo("5000");

            when(personalizacionBotService.obtener(local)).thenReturn(conEnvio("0"));
            Pedido cero = pedidoService.crearPedido(delivery(item(10L, 1)), TEL_LOCAL);
            assertThat(cero.getTotal()).isEqualByComparingTo("5000");
        }

        @Test
        @DisplayName("Modificar un DELIVERY conserva el envío cobrado al crearlo")
        void modificarConservaEnvio() {
            Pedido existente = pedidoExistente(EstadoPedido.PENDIENTE, Modalidad.DELIVERY);
            existente.setCostoEnvio(new BigDecimal("1500"));

            Pedido pedido = pedidoService.modificarPedido(50L,
                    ModificarPedidoDTO.builder().requestId("MOD-ENV").items(List.of(item(10L, 1))).build(), TEL_LOCAL);

            assertThat(pedido.getTotal()).isEqualByComparingTo("6500"); // 5000 + 1500
        }

        @Test
        @DisplayName("El cliente se busca y se crea dentro del local del pedido")
        void clienteDelLocal() {
            when(clienteRepository.findByLocalAndTelefono(any(), anyString())).thenReturn(Optional.empty());
            when(clienteRepository.save(any(Cliente.class))).thenAnswer(inv -> inv.getArgument(0));

            Pedido pedido = pedidoService.crearPedido(pedidoDTO(item(10L, 1)), TEL_LOCAL);

            verify(clienteRepository).findByLocalAndTelefono(local, TEL_CLIENTE);
            assertThat(pedido.getCliente().getLocal()).isSameAs(local);
            assertThat(pedido.getCliente().getTelefono()).isEqualTo(TEL_CLIENTE);
        }
    }
}
