package com.dioburger.uso;

import com.dioburger.channels.ChannelName;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.inbox.AutorMensaje;
import com.dioburger.inbox.DireccionMensaje;
import com.dioburger.inbox.EstadoEnvio;
import com.dioburger.inbox.InboxConversacion;
import com.dioburger.inbox.InboxConversacionRepository;
import com.dioburger.inbox.InboxMensaje;
import com.dioburger.inbox.InboxMensajeRepository;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.Reserva;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.EstadoReserva;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.model.enums.OrigenPedido;
import com.dioburger.repository.ClienteRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.repository.ReservaRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.YearMonth;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * ADR-020 — medición del uso del canal, contra Postgres real (Testcontainers) con el seed demo.
 * Los datos se cargan en marzo de 2025 (el seed no tiene actividad ahí) y cada test corre en una
 * transacción que se revierte.
 */
@SpringBootTest
@Transactional
class UsoServiceIntegrationTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";
    static final YearMonth MARZO = YearMonth.of(2025, 3);

    @Autowired UsoService usoService;
    @Autowired InboxService inboxService;
    @Autowired LocalRepository localRepository;
    @Autowired InboxConversacionRepository conversacionRepository;
    @Autowired InboxMensajeRepository mensajeRepository;
    @Autowired ClienteRepository clienteRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ReservaRepository reservaRepository;
    @Autowired EntityManager em;

    Local palermo;
    Local recoleta;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
    }

    // ---------- helpers ----------

    static LocalDateTime t(String isoLocal) {
        return LocalDateTime.parse(isoLocal);
    }

    InboxConversacion conversacion(Local local, ChannelName canal) {
        return conversacionRepository.save(InboxConversacion.builder()
                .local(local).canal(canal).clienteExternoId("uso-" + UUID.randomUUID())
                .ultimoMensajeEn(t("2025-03-01T00:00:00")).creadaEn(t("2025-01-01T00:00:00"))
                .build());
    }

    InboxMensaje mensaje(InboxConversacion c, AutorMensaje autor, String texto, EstadoEnvio envio, LocalDateTime cuando) {
        DireccionMensaje direccion = switch (autor) {
            case CLIENTE -> DireccionMensaje.ENTRANTE;
            case SISTEMA -> DireccionMensaje.SISTEMA;
            default -> DireccionMensaje.SALIENTE;
        };
        return mensajeRepository.save(InboxMensaje.builder()
                .conversacion(c).local(c.getLocal()).direccion(direccion).autor(autor)
                .texto(texto).estadoEnvio(envio).creadoEn(cuando).build());
    }

    void delCliente(InboxConversacion c, String... cuando) {
        for (String iso : cuando) {
            mensaje(c, AutorMensaje.CLIENTE, "hola", null, t(iso));
        }
    }

    Cliente cliente(Local local) {
        return clienteRepository.save(Cliente.builder()
                .local(local).nombre("Cliente uso").telefono("+54911" + (10000000 + (int) (Math.random() * 89999999)))
                .build());
    }

    Pedido pedido(Local local, OrigenPedido origen, Modalidad modalidad, EstadoPedido estado, String total,
                  ChannelName canal, LocalDateTime hora) {
        return pedidoRepository.save(Pedido.builder()
                .local(local).cliente(cliente(local))
                .modalidad(modalidad).estado(estado).medioPago(MedioPago.EFECTIVO)
                .origenPedido(origen).canal(canal)
                .total(new BigDecimal(total)).horaPedido(hora)
                .requestId("uso-" + UUID.randomUUID())
                .build());
    }

    Reserva reserva(Local local, String requestId, EstadoReserva estado, LocalDateTime hora) {
        return reservaRepository.save(Reserva.builder()
                .local(local).cliente(cliente(local))
                .horaReserva(hora).numeroPersonas(2).estado(estado)
                .requestId(requestId)
                .build());
    }

    UsoDTO.Resumen resumen(Local local, YearMonth mes) {
        em.flush();
        em.clear();
        return usoService.resumen(local, mes);
    }

    // ---------- ventanas de 24 h ----------

    @Test
    @DisplayName("Ventanas: lo que el cliente manda dentro de las 24 h del primer mensaje es la misma conversación")
    void iniciosDeVentana() {
        List<LocalDateTime> inicios = UsoService.iniciosDeVentana(List.of(
                t("2025-03-10T10:00:00"),
                t("2025-03-10T20:00:00"),
                t("2025-03-11T09:59:59"),   // 23:59:59 después: misma ventana
                t("2025-03-11T10:00:00"),   // 24 h justas: abre otra
                t("2025-03-11T12:00:00"),
                t("2025-03-15T08:00:00")));

        assertThat(inicios).containsExactly(
                t("2025-03-10T10:00:00"), t("2025-03-11T10:00:00"), t("2025-03-15T08:00:00"));
        assertThat(UsoService.iniciosDeVentana(List.of())).isEmpty();
    }

    @Test
    @DisplayName("Bordes del mes en hora argentina: la ventana cuenta en el mes en que se abrió")
    void bordesDelMes() {
        InboxConversacion wa = conversacion(palermo, ChannelName.WHATSAPP);
        delCliente(wa,
                "2025-02-28T23:30:00",  // abre en febrero
                "2025-03-01T10:00:00",  // misma ventana de febrero: el mensaje cuenta en marzo, la conversación no
                "2025-03-01T23:30:00",  // 24 h después: abre la primera de marzo
                "2025-03-31T23:59:00",  // abre la última de marzo
                "2025-04-01T00:00:00"); // ya es abril
        InboxConversacion ig = conversacion(palermo, ChannelName.INSTAGRAM_DM);
        delCliente(ig, "2025-03-15T12:00:00");

        UsoDTO.Resumen r = resumen(palermo, MARZO);

        assertThat(r.mes()).isEqualTo("2025-03");
        assertThat(r.telefonoLocal()).isEqualTo(TEL_PALERMO);
        assertThat(r.totales().conversaciones()).isEqualTo(3);
        assertThat(r.totales().mensajesCliente()).isEqualTo(4);
        assertThat(r.diario()).hasSize(31);
        assertThat(r.diario().get(0).fecha()).isEqualTo(LocalDate.of(2025, 3, 1));
        assertThat(r.diario().get(0).conversaciones()).isEqualTo(1);
        assertThat(r.diario().get(14).conversaciones()).isEqualTo(1);
        assertThat(r.diario().get(30).conversaciones()).isEqualTo(1);
        assertThat(r.diario().stream().mapToLong(UsoDTO.Dia::conversaciones).sum()).isEqualTo(3);

        assertThat(r.porCanal()).extracting(UsoDTO.Canal::canal).containsExactly("WHATSAPP", "INSTAGRAM_DM");
        assertThat(r.porCanal().get(0).conversaciones()).isEqualTo(2);
        assertThat(r.porCanal().get(0).mensajesCliente()).isEqualTo(3);
        assertThat(r.porCanal().get(0).nombre()).isEqualTo("WhatsApp");
        assertThat(r.porCanal().get(1).conversaciones()).isEqualTo(1);

        // El mes anterior viaja para comparar: la ventana de febrero cuenta allá.
        assertThat(r.anterior().mes()).isEqualTo("2025-02");
        assertThat(r.anterior().conversaciones()).isEqualTo(1);
        assertThat(r.anterior().mensajesCliente()).isEqualTo(1);

        // El mensaje del 1/4 00:00 cae en la ventana abierta el 31/3 23:59: en abril cuenta como
        // mensaje, no como conversación.
        UsoDTO.Resumen abril = resumen(palermo, YearMonth.of(2025, 4));
        assertThat(abril.totales().conversaciones()).isZero();
        assertThat(abril.totales().mensajesCliente()).isEqualTo(1);
    }

    // ---------- mensajes, derivaciones, pedidos y reservas ----------

    @Test
    @DisplayName("Mensajes del bot (sin FALLIDO), respuestas a mano y derivaciones")
    void mensajesYDerivaciones() {
        InboxConversacion c = conversacion(palermo, ChannelName.WHATSAPP);
        delCliente(c, "2025-03-05T12:00:00");
        mensaje(c, AutorMensaje.BOT, "¡Hola!", EstadoEnvio.ENVIADO, t("2025-03-05T12:00:05"));
        mensaje(c, AutorMensaje.BOT, "No salió", EstadoEnvio.FALLIDO, t("2025-03-05T12:00:06"));
        mensaje(c, AutorMensaje.SISTEMA, "El bot derivó la conversación a una persona. Motivo: reclamo", null,
                t("2025-03-05T12:01:00"));
        mensaje(c, AutorMensaje.SISTEMA, "Volvió al bot por inactividad", null, t("2025-03-05T14:00:00"));
        mensaje(c, AutorMensaje.HUMANO, "Te atiendo yo", EstadoEnvio.ENVIADO, t("2025-03-05T12:05:00"));
        mensaje(c, AutorMensaje.HUMANO, "¿Algo más?", EstadoEnvio.ENVIADO, t("2025-03-05T12:06:00"));

        UsoDTO.Totales tot = resumen(palermo, MARZO).totales();

        assertThat(tot.mensajesCliente()).isEqualTo(1);
        assertThat(tot.mensajesBot()).isEqualTo(1);
        assertThat(tot.mensajesPersona()).isEqualTo(2);
        assertThat(tot.derivaciones()).isEqualTo(1);
        assertThat(tot.conversacionesConPersona()).isEqualTo(1);
    }

    @Test
    @DisplayName("Las derivaciones reales del bot (InboxService) se cuentan en el mes actual")
    void derivacionRealDelInbox() {
        YearMonth actual = YearMonth.now(ZonaHoraria.ZONA);
        long antes = resumen(palermo, actual).totales().derivaciones();

        assertThat(inboxService.derivarAHumano(palermo, ChannelName.WHATSAPP, "uso-" + UUID.randomUUID(), "reclamo"))
                .isTrue();

        assertThat(resumen(palermo, actual).totales().derivaciones()).isEqualTo(antes + 1);
    }

    @Test
    @DisplayName("Pedidos: bot / manuales / salón sin cancelados; ventas con la regla de ingreso de reportes")
    void pedidos() {
        pedido(palermo, OrigenPedido.BOT, Modalidad.DELIVERY, EstadoPedido.PENDIENTE, "1000",
                ChannelName.WHATSAPP, t("2025-03-02T21:00:00"));
        pedido(palermo, OrigenPedido.BOT, Modalidad.RETIRAR, EstadoPedido.ENTREGADO, "2000",
                ChannelName.INSTAGRAM_DM, t("2025-03-02T22:00:00"));
        pedido(palermo, OrigenPedido.BOT, Modalidad.RETIRAR, EstadoPedido.CANCELADO, "5000",
                ChannelName.WHATSAPP, t("2025-03-03T22:00:00"));
        pedido(palermo, OrigenPedido.LOCAL, Modalidad.RETIRAR, EstadoPedido.CONFIRMADO, "1500",
                null, t("2025-03-04T13:00:00"));
        pedido(palermo, OrigenPedido.LOCAL, Modalidad.SALON, EstadoPedido.ENTREGADO, "3000",
                null, t("2025-03-04T14:00:00"));
        // Fuera del mes (hora argentina): 1/4 00:00 ya es abril.
        pedido(palermo, OrigenPedido.BOT, Modalidad.RETIRAR, EstadoPedido.ENTREGADO, "9999",
                ChannelName.WHATSAPP, t("2025-04-01T00:00:00"));

        UsoDTO.Resumen r = resumen(palermo, MARZO);
        UsoDTO.Totales tot = r.totales();

        assertThat(tot.pedidosBot()).isEqualTo(2);
        assertThat(tot.ventasBot()).isEqualByComparingTo("2000");
        assertThat(tot.pedidosManuales()).isEqualTo(1);
        assertThat(tot.ventasManuales()).isEqualByComparingTo("1500");
        assertThat(tot.pedidosSalon()).isEqualTo(1);
        assertThat(tot.ventasSalon()).isEqualByComparingTo("3000");
        assertThat(tot.porcentajePedidosBot()).isEqualTo(50.0);

        assertThat(r.diario().get(1).pedidosBot()).isEqualTo(2);
        assertThat(r.diario().get(2).pedidosBot()).isZero();
        assertThat(r.porCanal()).extracting(UsoDTO.Canal::canal).containsExactlyInAnyOrder("WHATSAPP", "INSTAGRAM_DM");
        assertThat(r.porCanal()).allSatisfy(c -> assertThat(c.pedidosBot()).isEqualTo(1));
    }

    @Test
    @DisplayName("Mes sin actividad: todo en cero, porcentaje null y la serie con todos los días")
    void mesVacio() {
        UsoDTO.Resumen r = resumen(palermo, YearMonth.of(2024, 2));

        assertThat(r.totales().conversaciones()).isZero();
        assertThat(r.totales().pedidosBot()).isZero();
        assertThat(r.totales().ventasBot()).isEqualByComparingTo("0");
        assertThat(r.totales().porcentajePedidosBot()).isNull();
        assertThat(r.porCanal()).isEmpty();
        assertThat(r.diario()).hasSize(29);
    }

    @Test
    @DisplayName("Reservas del bot: requestId de la tool, por fecha de reserva, sin canceladas")
    void reservasDelBot() {
        reserva(palermo, "wamid." + UUID.randomUUID() + ":crear-reserva", EstadoReserva.CONFIRMADA,
                t("2025-03-20T21:00:00"));
        reserva(palermo, "wamid." + UUID.randomUUID() + ":crear-reserva", EstadoReserva.CANCELADA,
                t("2025-03-21T21:00:00"));
        reserva(palermo, UUID.randomUUID().toString(), EstadoReserva.CONFIRMADA, t("2025-03-22T21:00:00"));

        assertThat(resumen(palermo, MARZO).totales().reservasBot()).isEqualTo(1);
    }

    // ---------- tenant ----------

    @Test
    @DisplayName("Aislamiento: lo de Recoleta no aparece en Palermo; el listado del superadmin separa por local")
    void aislamientoYListado() {
        delCliente(conversacion(palermo, ChannelName.WHATSAPP), "2025-03-10T12:00:00");
        InboxConversacion r1 = conversacion(recoleta, ChannelName.WHATSAPP);
        delCliente(r1, "2025-03-10T12:00:00", "2025-03-12T12:00:00");
        delCliente(conversacion(recoleta, ChannelName.MESSENGER), "2025-03-11T12:00:00");
        pedido(recoleta, OrigenPedido.BOT, Modalidad.RETIRAR, EstadoPedido.ENTREGADO, "4000",
                ChannelName.WHATSAPP, t("2025-03-10T13:00:00"));

        UsoDTO.Totales dePalermo = resumen(palermo, MARZO).totales();
        assertThat(dePalermo.conversaciones()).isEqualTo(1);
        assertThat(dePalermo.pedidosBot()).isZero();

        em.flush();
        UsoDTO.PorLocal listado = usoService.porLocal(MARZO);
        assertThat(listado.mes()).isEqualTo("2025-03");
        assertThat(listado.locales()).hasSize((int) localRepository.count());
        assertThat(listado.locales().get(0).telefono()).isEqualTo(TEL_RECOLETA);

        UsoDTO.FilaLocal filaRecoleta = listado.locales().get(0);
        assertThat(filaRecoleta.totales().conversaciones()).isEqualTo(3);
        assertThat(filaRecoleta.totales().pedidosBot()).isEqualTo(1);
        assertThat(filaRecoleta.totales().ventasBot()).isEqualByComparingTo("4000");
        assertThat(filaRecoleta.plan()).isNotBlank();

        UsoDTO.FilaLocal filaPalermo = listado.locales().stream()
                .filter(f -> f.telefono().equals(TEL_PALERMO)).findFirst().orElseThrow();
        assertThat(filaPalermo.totales().conversaciones()).isEqualTo(1);
        assertThat(filaPalermo.totales().pedidosBot()).isZero();
    }

    @Test
    @DisplayName("parsearMes: vacío = mes actual en Argentina; formato inválido = IllegalArgumentException (400)")
    void parsearMes() {
        assertThat(UsoService.parsearMes(null)).isEqualTo(YearMonth.now(ZonaHoraria.ZONA));
        assertThat(UsoService.parsearMes(" ")).isEqualTo(YearMonth.now(ZonaHoraria.ZONA));
        assertThat(UsoService.parsearMes("2025-03")).isEqualTo(MARZO);
        assertThatThrownBy(() -> UsoService.parsearMes("2025-13")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> UsoService.parsearMes("marzo")).isInstanceOf(IllegalArgumentException.class);
    }
}
