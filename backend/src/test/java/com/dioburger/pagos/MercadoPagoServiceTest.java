package com.dioburger.pagos;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.channels.ChannelAdapter;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.ChannelRegistryService;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.inbox.EstadoEnvio;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.service.WebSocketService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.transaction.PlatformTransactionManager;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

/**
 * Lógica de Mercado Pago (ADR-021) con la API, la base y los canales mockeados: cuerpo de la
 * preferencia, fallo al crear el link, y cada caso del webhook (aprobado, no aprobado, otro
 * local, monto distinto, repetido).
 */
@DisplayName("MercadoPagoService - link de pago y webhook")
class MercadoPagoServiceTest {

    static final String TOKEN = "APP_USR-1111111111111111-111111-abcdefabcdef-123456789";
    static final String TEL = "+5491187654321";
    static final String REFERENCIA = "platto-0123456789abcdef0123456789abcdef";

    MercadoPagoCuentaRepository cuentas = mock(MercadoPagoCuentaRepository.class);
    PagoPedidoRepository pagos = mock(PagoPedidoRepository.class);
    PedidoRepository pedidoRepository = mock(PedidoRepository.class);
    LocalRepository localRepository = mock(LocalRepository.class);
    MercadoPagoClient client = mock(MercadoPagoClient.class);
    WebSocketService webSocketService = mock(WebSocketService.class);
    ChannelRegistryService channelRegistry = mock(ChannelRegistryService.class);
    InboxService inboxService = mock(InboxService.class);
    ChannelAdapter whatsapp = mock(ChannelAdapter.class);

    MercadoPagoService service;
    Local local;
    MercadoPagoCuenta cuenta;
    Pedido pedido;

    @BeforeEach
    void setUp() {
        service = new MercadoPagoService(cuentas, pagos, pedidoRepository, localRepository, client, webSocketService,
                channelRegistry, inboxService, mock(PlatformTransactionManager.class), "https://api.platto.test/");
        local = Local.builder().id(7L).nombre("Dio Palermo").telefono(TEL).configuracion(new ConfiguracionLocal()).build();
        cuenta = MercadoPagoCuenta.builder().id(1L).local(local).accessToken(TOKEN).activo(true).build();
        pedido = Pedido.builder()
                .id(50L)
                .local(local)
                .cliente(Cliente.builder().id(3L).nombre("Ana").telefono("5491100000000").build())
                .canal(ChannelName.WHATSAPP)
                .medioPago(MedioPago.MERCADO_PAGO)
                .estadoPago(EstadoPago.PENDIENTE)
                .total(new BigDecimal("12500.00"))
                .build();

        when(cuentas.findByLocal_Id(7L)).thenReturn(Optional.of(cuenta));
        when(localRepository.findByTelefono(TEL)).thenReturn(Optional.of(local));
        when(pedidoRepository.findById(50L)).thenReturn(Optional.of(pedido));
        when(channelRegistry.getAdapter(ChannelName.WHATSAPP)).thenReturn(whatsapp);
        when(whatsapp.send(anyString(), anyString(), any())).thenReturn(ResultadoEnvio.ok());
        when(inboxService.dentroDeVentana(any(), any(), anyString())).thenReturn(true);
    }

    // ==================== Link de pago ====================

    @Nested
    @DisplayName("Link de pago")
    class Link {

        @SuppressWarnings("unchecked")
        @Test
        @DisplayName("Preferencia con un único ítem por el total, referencia aleatoria y notification_url del local")
        void creaPreferencia() {
            when(client.crearPreferencia(eq(TOKEN), any(), anyString()))
                    .thenReturn(Map.of("id", "pref-1", "init_point", "https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-1"));

            MercadoPagoService.LinkDePago link = service.crearLinkDePago(50L);

            assertThat(link.ok()).isTrue();
            assertThat(link.link()).isEqualTo("https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=pref-1");

            ArgumentCaptor<Map<String, Object>> body = ArgumentCaptor.forClass(Map.class);
            ArgumentCaptor<String> idempotencia = ArgumentCaptor.forClass(String.class);
            verify(client).crearPreferencia(eq(TOKEN), body.capture(), idempotencia.capture());

            List<Map<String, Object>> items = (List<Map<String, Object>>) body.getValue().get("items");
            assertThat(items).hasSize(1);
            assertThat(items.get(0))
                    .containsEntry("title", "Pedido #50 — Dio Palermo")
                    .containsEntry("quantity", 1)
                    .containsEntry("currency_id", "ARS")
                    .containsEntry("unit_price", new BigDecimal("12500.00"));
            assertThat(body.getValue()).containsEntry("notification_url",
                    "https://api.platto.test/api/webhooks/mercadopago/" + TEL);

            String referencia = (String) body.getValue().get("external_reference");
            // aleatoria (no el id del pedido): "platto-" + 32 hex
            assertThat(referencia).matches("platto-[0-9a-f]{32}");
            assertThat(idempotencia.getValue()).isEqualTo(referencia);

            // queda guardado en el pedido
            assertThat(pedido.getMpReferencia()).isEqualTo(referencia);
            assertThat(pedido.getMpPreferenceId()).isEqualTo("pref-1");
            assertThat(pedido.getLinkPago()).isEqualTo(link.link());
            verify(pedidoRepository).save(pedido);
        }

        @Test
        @DisplayName("Si el pedido ya tenía link, devuelve el mismo sin llamar a Mercado Pago")
        void idempotente() {
            pedido.setLinkPago("https://mp/link-viejo");
            pedido.setMpReferencia(REFERENCIA);

            assertThat(service.crearLinkDePago(50L).link()).isEqualTo("https://mp/link-viejo");
            verifyNoInteractions(client);
        }

        @Test
        @DisplayName("Si Mercado Pago falla: error, el pedido queda como estaba y no se lanza nada")
        void falloDeMercadoPago() {
            when(client.crearPreferencia(anyString(), any(), anyString()))
                    .thenThrow(new MercadoPagoClient.MercadoPagoException("Mercado Pago rechazó la preferencia (HTTP 401)"));

            MercadoPagoService.LinkDePago link = service.crearLinkDePago(50L);

            assertThat(link.ok()).isFalse();
            assertThat(link.error()).isNotBlank();
            assertThat(pedido.getLinkPago()).isNull();
            assertThat(pedido.getMpReferencia()).isNull();
            verify(pedidoRepository, never()).save(any());
        }

        @Test
        @DisplayName("Local sin Mercado Pago activo → error sin llamar a la API")
        void sinCuentaActiva() {
            cuenta.setActivo(false);

            assertThat(service.crearLinkDePago(50L).ok()).isFalse();
            verifyNoInteractions(client);
        }

        @Test
        @DisplayName("Pedido con otro medio de pago → error")
        void otroMedio() {
            pedido.setMedioPago(MedioPago.EFECTIVO);
            assertThat(service.crearLinkDePago(50L).ok()).isFalse();
            verifyNoInteractions(client);
        }

        @Test
        @DisplayName("Credenciales de prueba (TEST-...) → usa sandbox_init_point")
        void sandbox() {
            cuenta.setAccessToken("TEST-1111111111111111-111111-abcdef");
            when(client.crearPreferencia(anyString(), any(), anyString())).thenReturn(Map.of(
                    "id", "pref-2", "init_point", "https://prod", "sandbox_init_point", "https://sandbox"));
            assertThat(service.crearLinkDePago(50L).link()).isEqualTo("https://sandbox");
        }
    }

    // ==================== Webhook ====================

    @Nested
    @DisplayName("Notificación de pago")
    class Notificacion {

        private Map<String, Object> pago(String status, Object monto, String referencia) {
            return Map.of("id", 999L, "status", status, "transaction_amount", monto,
                    "currency_id", "ARS", "external_reference", referencia);
        }

        @BeforeEach
        void referencia() {
            pedido.setMpReferencia(REFERENCIA);
            when(pagos.buscarPorReferencia(REFERENCIA, 7L)).thenReturn(Optional.of(pedido));
            when(pagos.marcarPagado(eq(50L), eq("999"), any(), eq(EstadoPago.PAGADO))).thenAnswer(inv -> {
                pedido.setEstadoPago(EstadoPago.PAGADO);
                pedido.setMpPaymentId("999");
                return 1;
            });
        }

        @Test
        @DisplayName("Aprobado: marca pagado, emite al tablero y avisa al cliente por su chat")
        void aprobado() {
            when(client.obtenerPago(TOKEN, "999")).thenReturn(pago("approved", 12500, REFERENCIA));

            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.PAGADO);

            verify(pagos).marcarPagado(eq(50L), eq("999"), any(), eq(EstadoPago.PAGADO));
            verify(webSocketService).emitirActualizacionPedido(pedido);
            verify(whatsapp).send(eq("5491100000000"), contains("Recibimos tu pago"), any());
            verify(inboxService).registrarRespuestaBot(eq(local), eq(ChannelName.WHATSAPP), eq("5491100000000"),
                    eq("Ana"), contains("#50"), eq(EstadoEnvio.ENVIADO));
        }

        @Test
        @DisplayName("Aprobado fuera de la ventana de 24 h: queda pagado, no se manda nada y hay aviso en el inbox")
        void aprobadoFueraDeVentana() {
            when(client.obtenerPago(TOKEN, "999")).thenReturn(pago("approved", "12500.00", REFERENCIA));
            when(inboxService.dentroDeVentana(any(), any(), anyString())).thenReturn(false);

            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.PAGADO);
            verify(whatsapp, never()).send(anyString(), anyString(), any());
            verify(inboxService).registrarAvisoSistema(eq(local), eq(ChannelName.WHATSAPP), eq("5491100000000"),
                    eq("Ana"), anyString());
        }

        @Test
        @DisplayName("Pendiente o rechazado: no se toca el pedido")
        void noAprobado() {
            when(client.obtenerPago(TOKEN, "999")).thenReturn(pago("pending", 12500, REFERENCIA));

            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.NO_APROBADO);
            verify(pagos, never()).marcarPagado(any(), any(), any(), any());
            verifyNoInteractions(webSocketService, whatsapp);
        }

        @Test
        @DisplayName("La referencia es de un pedido de otro local: no se encuentra y no se marca")
        void otroLocal() {
            Local otro = Local.builder().id(8L).nombre("Otro").telefono("+5491100000099").build();
            MercadoPagoCuenta cuentaOtro = MercadoPagoCuenta.builder().id(2L).local(otro).accessToken(TOKEN).activo(true).build();
            when(localRepository.findByTelefono("+5491100000099")).thenReturn(Optional.of(otro));
            when(cuentas.findByLocal_Id(8L)).thenReturn(Optional.of(cuentaOtro));
            when(pagos.buscarPorReferencia(REFERENCIA, 8L)).thenReturn(Optional.empty());
            when(client.obtenerPago(TOKEN, "999")).thenReturn(pago("approved", 12500, REFERENCIA));

            assertThat(service.procesarPago("+5491100000099", "999"))
                    .isEqualTo(MercadoPagoService.ResultadoNotificacion.PEDIDO_NO_ENCONTRADO);
            verify(pagos, never()).marcarPagado(any(), any(), any(), any());
            assertThat(pedido.getEstadoPago()).isEqualTo(EstadoPago.PENDIENTE);
        }

        @Test
        @DisplayName("Monto distinto al total: se loguea y se ignora")
        void montoDistinto() {
            when(client.obtenerPago(TOKEN, "999")).thenReturn(pago("approved", 100, REFERENCIA));

            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.MONTO_DISTINTO);
            verify(pagos, never()).marcarPagado(any(), any(), any(), any());
            verifyNoInteractions(webSocketService, whatsapp);
        }

        @Test
        @DisplayName("Notificación repetida: la segunda no hace nada (ni emite ni avisa de nuevo)")
        void repetida() {
            when(client.obtenerPago(TOKEN, "999")).thenReturn(pago("approved", 12500, REFERENCIA));

            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.PAGADO);
            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.YA_PAGADO);

            verify(pagos, times(1)).marcarPagado(any(), any(), any(), any());
            verify(webSocketService, times(1)).emitirActualizacionPedido(any());
            verify(whatsapp, times(1)).send(anyString(), anyString(), any());
        }

        @Test
        @DisplayName("Dos notificaciones a la vez: si el UPDATE no cambia filas, no se avisa")
        void carrera() {
            when(client.obtenerPago(TOKEN, "999")).thenReturn(pago("approved", 12500, REFERENCIA));
            when(pagos.marcarPagado(eq(50L), eq("999"), any(), eq(EstadoPago.PAGADO))).thenReturn(0);

            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.YA_PAGADO);
            verifyNoInteractions(webSocketService, whatsapp);
        }

        @Test
        @DisplayName("Local sin Mercado Pago o id de pago raro → no consulta la API")
        void sinCuenta() {
            assertThat(service.procesarPago("+540000000", "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.SIN_CUENTA);
            assertThat(service.procesarPago(TEL, "../../v1/otra-cosa")).isEqualTo(MercadoPagoService.ResultadoNotificacion.ERROR);
            verifyNoInteractions(client);
        }

        @Test
        @DisplayName("Si Mercado Pago no responde → ERROR y el pedido sigue pendiente")
        void apiCaida() {
            when(client.obtenerPago(TOKEN, "999")).thenThrow(new MercadoPagoClient.MercadoPagoException("timeout"));
            assertThat(service.procesarPago(TEL, "999")).isEqualTo(MercadoPagoService.ResultadoNotificacion.ERROR);
            assertThat(pedido.getEstadoPago()).isEqualTo(EstadoPago.PENDIENTE);
        }
    }

    // ==================== Firma, conexión y medios del bot ====================

    @Test
    @DisplayName("Firma: sin secreto no se valida; con secreto, válida o inválida; sin cuenta → SIN_CUENTA")
    void verificarFirma() {
        assertThat(service.verificarFirma(TEL, null, null, "999")).isEqualTo(MercadoPagoService.Verificacion.SIN_SECRETO);

        cuenta.setWebhookSecret("secreto");
        String ts = "1704908010";
        String buena = "ts=" + ts + ",v1=" + MercadoPagoFirma.firmar(MercadoPagoFirma.manifest("999", "req-1", ts), "secreto");
        assertThat(service.verificarFirma(TEL, buena, "req-1", "999")).isEqualTo(MercadoPagoService.Verificacion.VALIDA);
        assertThat(service.verificarFirma(TEL, buena, "req-1", "1000")).isEqualTo(MercadoPagoService.Verificacion.INVALIDA);
        assertThat(service.verificarFirma(TEL, null, "req-1", "999")).isEqualTo(MercadoPagoService.Verificacion.INVALIDA);

        assertThat(service.verificarFirma("+540000000", buena, "req-1", "999")).isEqualTo(MercadoPagoService.Verificacion.SIN_CUENTA);
    }

    @Test
    @DisplayName("Conexión: el token nunca vuelve, solo los últimos 4; la primera vez el token es obligatorio")
    void conexion() {
        MercadoPagoDTO.Conexion c = service.conexion(local);
        assertThat(c.conectado()).isTrue();
        assertThat(c.activo()).isTrue();
        assertThat(c.tokenUltimos4()).isEqualTo("6789");
        assertThat(c.toString()).doesNotContain(TOKEN);

        when(cuentas.findByLocal_Id(9L)).thenReturn(Optional.empty());
        Local nuevo = Local.builder().id(9L).build();
        assertThatThrownBy(() -> service.guardar(nuevo, new MercadoPagoDTO.Guardar(null, null, true)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service.guardar(nuevo, new MercadoPagoDTO.Guardar("corto", null, true)))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("Medios del bot: Mercado Pago entra solo con la cuenta activa")
    void mediosDelBot() {
        PersonalizacionBotDTO base = PersonalizacionBotDTO.defaults();
        assertThat(base.getNegocio().getMediosPago()).doesNotContain(MedioPago.MERCADO_PAGO);

        assertThat(service.conMediosDelLocal(local, base).getNegocio().getMediosPago()).contains(MedioPago.MERCADO_PAGO);
        // la personalización original no se toca
        assertThat(base.getNegocio().getMediosPago()).doesNotContain(MedioPago.MERCADO_PAGO);

        cuenta.setActivo(false);
        assertThat(service.conMediosDelLocal(local, base).getNegocio().getMediosPago())
                .doesNotContain(MedioPago.MERCADO_PAGO)
                .isNotEmpty();
    }
}
