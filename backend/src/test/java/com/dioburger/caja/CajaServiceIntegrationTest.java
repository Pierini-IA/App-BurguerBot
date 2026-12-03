package com.dioburger.caja;

import com.dioburger.exception.NotFoundException;
import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.model.enums.OrigenPedido;
import com.dioburger.repository.ClienteRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.PedidoRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * ADR-022 — caja: apertura, movimientos, resumen y cierre, contra Postgres real (Testcontainers).
 * Cada test corre en una transacción que se revierte.
 *
 * <p>Usa dos locales nuevos (A y B) para que los pedidos de otros tests no se cuelen en la
 * ventana del turno.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class CajaServiceIntegrationTest {

    static final String CAJERO = "mostrador_test";

    @Autowired CajaService cajaService;
    @Autowired CajaRepository cajaRepository;
    @Autowired com.dioburger.salon.PagoMesaRepository pagoMesaRepository;
    @Autowired LocalRepository localRepository;
    @Autowired ClienteRepository clienteRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired EntityManager em;

    Local localA;
    Local localB;
    Cliente clienteA;
    Cliente clienteB;
    LocalDateTime ahora;

    @BeforeEach
    void setUp() {
        localA = local("Caja A");
        localB = local("Caja B");
        clienteA = cliente(localA);
        clienteB = cliente(localB);
        ahora = LocalDateTime.now();
    }

    // ---------- helpers ----------

    Local local(String nombre) {
        return localRepository.save(Local.builder()
                .nombre(nombre + " " + UUID.randomUUID())
                .direccion("Calle falsa 123")
                .telefono("+54900" + (System.nanoTime() % 1_000_000_000L))
                .build());
    }

    Cliente cliente(Local local) {
        return clienteRepository.save(Cliente.builder().local(local)
                .nombre("Cliente caja").telefono("+54911" + (System.nanoTime() % 100_000_000L)).build());
    }

    /** Pedido DELIVERY/RETIRAR registrado a la hora indicada. */
    Pedido pedido(Local local, Cliente cliente, Modalidad modalidad, MedioPago medio, String total,
                  EstadoPedido estado, LocalDateTime hora) {
        return pedidoRepository.save(Pedido.builder()
                .local(local).cliente(cliente)
                .modalidad(modalidad).medioPago(medio)
                .origenPedido(OrigenPedido.LOCAL).total(new BigDecimal(total))
                .estado(estado).horaPedido(hora).requestId(UUID.randomUUID().toString())
                .build());
    }

    /** Comanda de salón; {@code cobradaEn} null = cuenta todavía abierta. */
    Pedido comanda(MedioPago medio, String total, LocalDateTime horaPedido, LocalDateTime cobradaEn, String propina) {
        return pedidoRepository.save(Pedido.builder()
                .local(localA).cliente(clienteA)
                .modalidad(Modalidad.SALON).medioPago(medio)
                .origenPedido(OrigenPedido.LOCAL).total(new BigDecimal(total))
                .estado(cobradaEn != null ? EstadoPedido.ENTREGADO : EstadoPedido.EN_PREPARACION)
                .estadoPago(cobradaEn != null ? EstadoPago.PAGADO : EstadoPago.PENDIENTE)
                .cuentaCerradaEn(cobradaEn)
                .propina(propina != null ? new BigDecimal(propina) : null)
                .horaPedido(horaPedido).requestId(UUID.randomUUID().toString())
                .build());
    }

    /** Abre la caja del local A y corre su apertura {@code horas} hacia atrás. */
    CajaDTO.Detalle abrirHace(Local local, String montoInicial, int horas) {
        CajaDTO.Detalle abierta = cajaService.abrir(local, new CajaDTO.Abrir(new BigDecimal(montoInicial)), CAJERO);
        Caja caja = cajaRepository.findById(abierta.id()).orElseThrow();
        caja.setAbiertaEn(ahora.minusHours(horas));
        cajaRepository.saveAndFlush(caja);
        return abierta;
    }

    CajaDTO.VentaPorMedio venta(CajaDTO.Detalle caja, MedioPago medio) {
        return caja.ventasPorMedio().stream().filter(v -> v.medioPago().equals(medio.name())).findFirst().orElseThrow();
    }

    /**
     * Turno de 3 h en el local A con monto inicial 5000:
     * <ul>
     *   <li>cuentan: RETIRAR efectivo 10000, DELIVERY transferencia 8000, mesa cobrada con débito
     *       20000 (+2000 de propina, pedida antes de abrir la caja) y mesa cobrada en efectivo
     *       6000 (+500 de propina);</li>
     *   <li>no cuentan: un pedido cancelado, uno anterior a la apertura, una comanda con la cuenta
     *       abierta, uno con el pago rechazado y uno del local B.</li>
     * </ul>
     * Movimientos: ingreso 3000 y egreso 1500.
     */
    CajaDTO.Detalle turnoConVentas() {
        CajaDTO.Detalle abierta = abrirHace(localA, "5000", 3);

        pedido(localA, clienteA, Modalidad.RETIRAR, MedioPago.EFECTIVO, "10000", EstadoPedido.ENTREGADO, ahora.minusHours(2));
        pedido(localA, clienteA, Modalidad.DELIVERY, MedioPago.TRANSFERENCIA, "8000", EstadoPedido.EN_CAMINO, ahora.minusHours(1));
        comanda(MedioPago.TARJETA_DEBITO, "20000", ahora.minusHours(5), ahora.minusMinutes(30), "2000");
        comanda(MedioPago.EFECTIVO, "6000", ahora.minusHours(1), ahora.minusMinutes(10), "500");

        pedido(localA, clienteA, Modalidad.RETIRAR, MedioPago.EFECTIVO, "5000", EstadoPedido.CANCELADO, ahora.minusHours(1));
        pedido(localA, clienteA, Modalidad.RETIRAR, MedioPago.EFECTIVO, "7000", EstadoPedido.ENTREGADO, ahora.minusHours(4));
        comanda(MedioPago.EFECTIVO, "12000", ahora.minusHours(1), null, null);
        Pedido rechazado = pedido(localA, clienteA, Modalidad.DELIVERY, MedioPago.QR, "4000", EstadoPedido.PENDIENTE, ahora.minusHours(1));
        rechazado.setEstadoPago(EstadoPago.RECHAZADO);
        pedidoRepository.save(rechazado);
        pedido(localB, clienteB, Modalidad.RETIRAR, MedioPago.EFECTIVO, "99999", EstadoPedido.ENTREGADO, ahora.minusHours(1));
        pedidoRepository.flush();

        cajaService.registrarMovimiento(localA, new CajaDTO.NuevoMovimiento("INGRESO", new BigDecimal("3000"), "Cambio del banco"), CAJERO);
        cajaService.registrarMovimiento(localA, new CajaDTO.NuevoMovimiento("egreso", new BigDecimal("1500"), "  Pago a proveedor  "), CAJERO);
        return abierta;
    }

    // ---------- apertura ----------

    @Test
    @DisplayName("Sin caja abierta: actual vacío; movimientos y cierre → 409")
    void sinCajaAbierta() {
        assertThat(cajaService.actual(localA)).isEmpty();
        assertThatThrownBy(() -> cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("INGRESO", BigDecimal.TEN, "Cambio"), CAJERO))
                .isInstanceOf(CajaEstadoInvalidoException.class);
        assertThatThrownBy(() -> cajaService.cerrar(localA, new CajaDTO.Cerrar(BigDecimal.TEN, null), CAJERO))
                .isInstanceOf(CajaEstadoInvalidoException.class);
    }

    @Test
    @DisplayName("Abrir: queda abierta con quién, cuándo y el monto; abrir otra → 409")
    void abrirDosVeces() {
        CajaDTO.Detalle caja = cajaService.abrir(localA, new CajaDTO.Abrir(new BigDecimal("15000.5")), CAJERO);

        assertThat(caja.abierta()).isTrue();
        assertThat(caja.abiertaPor()).isEqualTo(CAJERO);
        assertThat(caja.abiertaEn()).isNotNull();
        assertThat(caja.montoInicial()).isEqualByComparingTo("15000.50");
        assertThat(caja.efectivoEsperado()).isEqualByComparingTo("15000.50");
        assertThat(caja.totalVentas()).isEqualByComparingTo("0");
        assertThat(caja.pedidos()).isZero();
        assertThat(caja.cerradaEn()).isNull();
        assertThat(caja.diferencia()).isNull();
        assertThat(caja.movimientos()).isEmpty();
        assertThat(caja.ventasPorMedio()).extracting(CajaDTO.VentaPorMedio::medioPago)
                .containsExactly("EFECTIVO", "TRANSFERENCIA", "TARJETA_DEBITO", "TARJETA_CREDITO", "QR", "MERCADO_PAGO");
        assertThat(cajaService.actual(localA).orElseThrow().id()).isEqualTo(caja.id());

        assertThatThrownBy(() -> cajaService.abrir(localA, new CajaDTO.Abrir(BigDecimal.ONE), CAJERO))
                .isInstanceOf(CajaEstadoInvalidoException.class)
                .hasMessageContaining("Ya hay una caja abierta");
    }

    @Test
    @DisplayName("Abrir con monto faltante, negativo o enorme → 400; con 0 se puede")
    void validacionesDeApertura() {
        assertThatThrownBy(() -> cajaService.abrir(localA, new CajaDTO.Abrir(null), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.abrir(localA, null, CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.abrir(localA, new CajaDTO.Abrir(new BigDecimal("-1")), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.abrir(localA, new CajaDTO.Abrir(new BigDecimal("99999999999")), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(cajaService.actual(localA)).isEmpty();

        assertThat(cajaService.abrir(localA, new CajaDTO.Abrir(BigDecimal.ZERO), CAJERO).abierta()).isTrue();
    }

    // ---------- movimientos ----------

    @Test
    @DisplayName("Movimientos: se listan en orden y suman al esperado; inválidos → 400")
    void movimientos() {
        cajaService.abrir(localA, new CajaDTO.Abrir(new BigDecimal("1000")), CAJERO);
        cajaService.registrarMovimiento(localA, new CajaDTO.NuevoMovimiento("INGRESO", new BigDecimal("2500"), "Cambio"), CAJERO);
        CajaDTO.Detalle caja = cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("EGRESO", new BigDecimal("700.25"), "Hielo"), "admin_test");

        assertThat(caja.movimientos()).hasSize(2);
        assertThat(caja.movimientos().get(0).tipo()).isEqualTo("INGRESO");
        assertThat(caja.movimientos().get(0).concepto()).isEqualTo("Cambio");
        assertThat(caja.movimientos().get(0).creadoPor()).isEqualTo(CAJERO);
        assertThat(caja.movimientos().get(1).tipo()).isEqualTo("EGRESO");
        assertThat(caja.movimientos().get(1).monto()).isEqualByComparingTo("700.25");
        assertThat(caja.movimientos().get(1).creadoPor()).isEqualTo("admin_test");
        assertThat(caja.ingresos()).isEqualByComparingTo("2500");
        assertThat(caja.egresos()).isEqualByComparingTo("700.25");
        assertThat(caja.efectivoEsperado()).isEqualByComparingTo("2799.75");

        assertThatThrownBy(() -> cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("INGRESO", BigDecimal.ZERO, "Nada"), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("INGRESO", new BigDecimal("-5"), "Negativo"), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("PRESTAMO", BigDecimal.TEN, "Otro tipo"), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("EGRESO", BigDecimal.TEN, "   "), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("EGRESO", BigDecimal.TEN, "x".repeat(201)), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(cajaService.actual(localA).orElseThrow().movimientos()).hasSize(2);
    }

    // ---------- resumen ----------

    @Test
    @DisplayName("Resumen: ventas por medio, propinas aparte, sin cancelados, rechazados, comandas abiertas ni otros locales")
    void resumenConVariosMedios() {
        turnoConVentas();

        CajaDTO.Detalle caja = cajaService.actual(localA).orElseThrow();

        assertThat(venta(caja, MedioPago.EFECTIVO).cantidad()).isEqualTo(2);
        assertThat(venta(caja, MedioPago.EFECTIVO).total()).isEqualByComparingTo("16000");
        assertThat(venta(caja, MedioPago.TRANSFERENCIA).cantidad()).isEqualTo(1);
        assertThat(venta(caja, MedioPago.TRANSFERENCIA).total()).isEqualByComparingTo("8000");
        assertThat(venta(caja, MedioPago.TARJETA_DEBITO).cantidad()).isEqualTo(1);
        assertThat(venta(caja, MedioPago.TARJETA_DEBITO).total()).isEqualByComparingTo("20000");
        assertThat(venta(caja, MedioPago.TARJETA_CREDITO).cantidad()).isZero();
        assertThat(venta(caja, MedioPago.QR).cantidad()).isZero();
        assertThat(venta(caja, MedioPago.QR).total()).isEqualByComparingTo("0");

        assertThat(caja.pedidos()).isEqualTo(4);
        assertThat(caja.totalVentas()).isEqualByComparingTo("44000");
        assertThat(caja.propinas()).isEqualByComparingTo("2500");
        assertThat(caja.ingresos()).isEqualByComparingTo("3000");
        assertThat(caja.egresos()).isEqualByComparingTo("1500");
        // 5000 inicial + 16000 en efectivo + 3000 − 1500
        assertThat(caja.efectivoEsperado()).isEqualByComparingTo("22500");
        assertThat(caja.movimientos()).extracting(CajaDTO.Movimiento::concepto)
                .containsExactly("Cambio del banco", "Pago a proveedor");
    }

    @Test
    @DisplayName("Cuenta dividida: cada parte va a su medio de pago y el efectivo esperado no se infla")
    void cuentaDivididaSeReparteEntreMedios() {
        abrirHace(localA, "1000", 2);
        LocalDateTime cobro = LocalDateTime.now().minusMinutes(30).truncatedTo(java.time.temporal.ChronoUnit.SECONDS);
        // La comanda queda con el medio del pago más grande (débito); $4.000 entraron en efectivo.
        comanda(MedioPago.TARJETA_DEBITO, "10000", cobro.minusMinutes(40), cobro, null);
        for (Object[] parte : new Object[][]{{MedioPago.TARJETA_DEBITO, "6000"}, {MedioPago.EFECTIVO, "4000"}}) {
            pagoMesaRepository.save(com.dioburger.salon.PagoMesa.builder()
                    .local(localA).cuenta("cuenta-dividida").mesaNumero(1).cerradaEn(cobro)
                    .medioPago((MedioPago) parte[0]).monto(new BigDecimal((String) parte[1]))
                    .totalCuenta(new BigDecimal("10000")).build());
        }

        CajaDTO.Detalle caja = cajaService.actual(localA).orElseThrow();

        assertThat(venta(caja, MedioPago.TARJETA_DEBITO).total()).isEqualByComparingTo("6000");
        assertThat(venta(caja, MedioPago.EFECTIVO).total()).isEqualByComparingTo("4000");
        assertThat(caja.totalVentas()).isEqualByComparingTo("10000");
        assertThat(caja.pedidos()).isEqualTo(1);
        assertThat(caja.efectivoEsperado()).isEqualByComparingTo("5000");
    }

    // ---------- cierre ----------

    @Test
    @DisplayName("Cerrar: guarda contado y diferencia, congela el resumen y permite abrir otra")
    void cerrarCongelaLosNumeros() {
        CajaDTO.Detalle abierta = turnoConVentas();

        CajaDTO.Detalle cerrada = cajaService.cerrar(localA,
                new CajaDTO.Cerrar(new BigDecimal("22000"), "  Faltan 500, se revisa mañana  "), "admin_test");

        assertThat(cerrada.id()).isEqualTo(abierta.id());
        assertThat(cerrada.abierta()).isFalse();
        assertThat(cerrada.cerradaEn()).isNotNull();
        assertThat(cerrada.cerradaPor()).isEqualTo("admin_test");
        assertThat(cerrada.efectivoContado()).isEqualByComparingTo("22000");
        assertThat(cerrada.efectivoEsperado()).isEqualByComparingTo("22500");
        assertThat(cerrada.diferencia()).isEqualByComparingTo("-500");
        assertThat(cerrada.observaciones()).isEqualTo("Faltan 500, se revisa mañana");
        assertThat(cerrada.totalVentas()).isEqualByComparingTo("44000");
        assertThat(cerrada.movimientos()).hasSize(2);
        assertThat(cajaService.actual(localA)).isEmpty();

        // Cambiar un pedido del turno o cargar uno nuevo con hora vieja no toca la caja cerrada.
        Pedido nuevo = pedido(localA, clienteA, Modalidad.RETIRAR, MedioPago.EFECTIVO, "50000",
                EstadoPedido.ENTREGADO, ahora.minusHours(2));
        pedidoRepository.flush();
        em.clear();

        CajaDTO.Detalle releida = cajaService.detalle(localA, abierta.id());
        assertThat(releida.abierta()).isFalse();
        assertThat(releida.totalVentas()).isEqualByComparingTo("44000");
        assertThat(releida.pedidos()).isEqualTo(4);
        assertThat(releida.efectivoEsperado()).isEqualByComparingTo("22500");
        assertThat(releida.diferencia()).isEqualByComparingTo("-500");
        assertThat(venta(releida, MedioPago.EFECTIVO).total()).isEqualByComparingTo("16000");
        assertThat(venta(releida, MedioPago.TARJETA_DEBITO).cantidad()).isEqualTo(1);
        assertThat(releida.movimientos()).hasSize(2);
        assertThat(nuevo.getId()).isNotNull();

        // Sin caja abierta, cerrar otra vez → 409; abrir una nueva sí se puede.
        assertThatThrownBy(() -> cajaService.cerrar(localA, new CajaDTO.Cerrar(BigDecimal.ZERO, null), CAJERO))
                .isInstanceOf(CajaEstadoInvalidoException.class);
        assertThat(cajaService.abrir(localA, new CajaDTO.Abrir(BigDecimal.ZERO), CAJERO).id()).isNotEqualTo(abierta.id());
    }

    @Test
    @DisplayName("Cerrar con el contado justo → diferencia 0; con contado faltante o negativo → 400")
    void cierreExactoYValidaciones() {
        abrirHace(localA, "2000", 1);
        pedido(localA, clienteA, Modalidad.RETIRAR, MedioPago.EFECTIVO, "3000", EstadoPedido.LISTO, ahora.minusMinutes(20));
        pedidoRepository.flush();

        assertThatThrownBy(() -> cajaService.cerrar(localA, new CajaDTO.Cerrar(null, null), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.cerrar(localA, new CajaDTO.Cerrar(new BigDecimal("-1"), null), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> cajaService.cerrar(localA, new CajaDTO.Cerrar(BigDecimal.TEN, "x".repeat(501)), CAJERO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(cajaService.actual(localA)).isPresent();

        CajaDTO.Detalle cerrada = cajaService.cerrar(localA, new CajaDTO.Cerrar(new BigDecimal("5000"), "   "), CAJERO);
        assertThat(cerrada.diferencia()).isEqualByComparingTo("0");
        assertThat(cerrada.observaciones()).isNull();
    }

    // ---------- historial ----------

    @Test
    @DisplayName("Historial: solo cerradas, la más nueva primero, sin movimientos; desde > hasta → 400")
    void historial() {
        abrirHace(localA, "1000", 5);
        cajaService.cerrar(localA, new CajaDTO.Cerrar(new BigDecimal("1000"), null), CAJERO);
        CajaDTO.Detalle segunda = abrirHace(localA, "2000", 2);
        cajaService.cerrar(localA, new CajaDTO.Cerrar(new BigDecimal("2100"), null), CAJERO);
        cajaService.abrir(localA, new CajaDTO.Abrir(new BigDecimal("3000")), CAJERO);

        var historial = cajaService.historial(localA, null, null);
        assertThat(historial).hasSize(2);
        assertThat(historial.get(0).id()).isEqualTo(segunda.id());
        assertThat(historial.get(0).diferencia()).isEqualByComparingTo("100");
        assertThat(historial).allSatisfy(c -> {
            assertThat(c.abierta()).isFalse();
            assertThat(c.movimientos()).isNull();
        });

        LocalDate manana = LocalDate.now().plusDays(1);
        assertThat(cajaService.historial(localA, manana, manana.plusDays(1))).isEmpty();
        assertThatThrownBy(() -> cajaService.historial(localA, manana, LocalDate.now()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    // ---------- multi-tenant ----------

    @Test
    @DisplayName("Tenant: cada local tiene su caja; una caja de otro local → 404")
    void aislamientoEntreLocales() {
        CajaDTO.Detalle deB = cajaService.abrir(localB, new CajaDTO.Abrir(new BigDecimal("500")), "mostrador_b");

        assertThat(cajaService.actual(localA)).isEmpty();
        assertThatThrownBy(() -> cajaService.detalle(localA, deB.id())).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> cajaService.registrarMovimiento(localA,
                new CajaDTO.NuevoMovimiento("EGRESO", BigDecimal.TEN, "Retiro"), CAJERO))
                .isInstanceOf(CajaEstadoInvalidoException.class);

        // A puede abrir la suya aunque B tenga una abierta, y sus movimientos no se mezclan.
        cajaService.abrir(localA, new CajaDTO.Abrir(new BigDecimal("100")), CAJERO);
        cajaService.registrarMovimiento(localA, new CajaDTO.NuevoMovimiento("EGRESO", BigDecimal.TEN, "Retiro"), CAJERO);
        assertThat(cajaService.actual(localB).orElseThrow().movimientos()).isEmpty();
        assertThat(cajaService.actual(localB).orElseThrow().efectivoEsperado()).isEqualByComparingTo("500");
        assertThat(cajaService.historial(localB, null, null)).isEmpty();
    }
}
