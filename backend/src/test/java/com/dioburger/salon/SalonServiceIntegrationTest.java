package com.dioburger.salon;

import com.dioburger.exception.MesaOcupadaException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.exception.StockInsuficienteException;
import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.PedidoItemDTO;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.enums.EstadoPago;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.MedioPago;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.model.enums.OrigenPedido;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.MesaRepository;
import com.dioburger.repository.PedidoRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.salon.SalonDTO.EstadoMesa;
import com.dioburger.service.PedidoService;
import com.dioburger.service.PedidoStateMachine.Actor;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * ADR-019 — salón: mesas y comandas, contra Postgres real (Testcontainers) con el seed demo.
 * Cada test corre en una transacción que se revierte.
 *
 * <p>Local A = Palermo (8 mesas en el seed), local B = Recoleta.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class SalonServiceIntegrationTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";
    static final String MOZO = "mozo_palermo";

    @Autowired SalonService salonService;
    @Autowired PedidoService pedidoService;
    @Autowired LocalRepository localRepository;
    @Autowired MesaRepository mesaRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired EntityManager em;

    Local palermo;
    Local recoleta;
    Mesa mesa1;
    Mesa mesa2;
    Mesa mesaRecoleta;
    Producto burger;
    Producto gaseosa;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        List<Mesa> mesas = mesaRepository.findByLocal(palermo).stream()
                .sorted(Comparator.comparing(Mesa::getNumero)).toList();
        mesa1 = mesas.get(0);
        mesa2 = mesas.get(1);
        mesaRecoleta = mesaRepository.findByLocal(recoleta).get(0);
        burger = producto(palermo, "Burger salón", "10000", false);
        gaseosa = producto(palermo, "Gaseosa salón", "2500", false);
    }

    // ---------- helpers ----------

    Producto producto(Local local, String nombre, String precio, boolean agotado) {
        return productoRepository.save(Producto.builder()
                .local(local).nombre(nombre + " " + UUID.randomUUID())
                .precio(new BigDecimal(precio)).precioBase(new BigDecimal(precio))
                .estaAgotado(agotado).build());
    }

    SalonDTO.NuevaComanda comanda(Integer comensales, Producto producto, int cantidad) {
        return new SalonDTO.NuevaComanda(comensales,
                List.of(new SalonDTO.ItemNuevo(producto.getId(), cantidad, null, "sin cebolla")));
    }

    SalonDTO.Mesa abrir(Mesa mesa) {
        return salonService.crearComanda(palermo, mesa.getId(), comanda(3, burger, 2), MOZO);
    }

    Pedido pedido(Long id) {
        em.flush();
        em.clear();
        return pedidoRepository.findById(id).orElseThrow();
    }

    Mesa mesa(Long id) {
        em.flush();
        em.clear();
        return mesaRepository.findById(id).orElseThrow();
    }

    void llevarA(Long pedidoId, EstadoPedido estado) {
        pedidoService.cambiarEstado(pedidoId, EstadoPedido.EN_PREPARACION, Actor.COCINA);
        if (estado == EstadoPedido.LISTO) {
            pedidoService.cambiarEstado(pedidoId, EstadoPedido.LISTO, Actor.COCINA);
        }
    }

    // ---------- lectura ----------

    @Test
    @DisplayName("Grilla: mesas habilitadas por número; las libres van sin sesión, total 0 y sin detalle")
    void grillaDeMesasLibres() {
        Mesa deshabilitada = mesaRepository.findByLocal(palermo).stream()
                .max(Comparator.comparing(Mesa::getNumero)).orElseThrow();
        deshabilitada.setDisponible(false);
        mesaRepository.saveAndFlush(deshabilitada);

        List<SalonDTO.Mesa> mesas = salonService.listarMesas(palermo);

        assertThat(mesas).extracting(SalonDTO.Mesa::numero).isSorted().doesNotContain(deshabilitada.getNumero());
        assertThat(mesas).allSatisfy(m -> {
            assertThat(m.estado()).isEqualTo(EstadoMesa.LIBRE);
            assertThat(m.comensales()).isNull();
            assertThat(m.abiertaEn()).isNull();
            assertThat(m.mozo()).isNull();
            assertThat(m.total()).isEqualByComparingTo("0");
            assertThat(m.comandas()).isZero();
            assertThat(m.comandasListas()).isZero();
            assertThat(m.comandasDetalle()).isNull();
        });
    }

    // ---------- abrir mesa / comandas ----------

    @Test
    @DisplayName("Primera comanda: abre la mesa (comensales, mozo, hora) y crea un pedido SALON sin envío")
    void primeraComandaAbreLaMesa() {
        SalonDTO.Mesa detalle = abrir(mesa1);

        assertThat(detalle.estado()).isEqualTo(EstadoMesa.OCUPADA);
        assertThat(detalle.comensales()).isEqualTo(3);
        assertThat(detalle.mozo()).isEqualTo(MOZO);
        assertThat(detalle.abiertaEn()).isNotNull();
        assertThat(detalle.total()).isEqualByComparingTo("20000");
        assertThat(detalle.comandas()).isEqualTo(1);
        assertThat(detalle.comandasListas()).isZero();
        assertThat(detalle.comandasDetalle()).hasSize(1);

        SalonDTO.Comanda comanda = detalle.comandasDetalle().get(0);
        assertThat(comanda.estado()).isEqualTo("PENDIENTE");
        assertThat(comanda.estadoNombre()).isNotBlank();
        assertThat(comanda.total()).isEqualByComparingTo("20000");
        assertThat(comanda.items()).singleElement().satisfies(item -> {
            assertThat(item.cantidad()).isEqualTo(2);
            assertThat(item.producto()).isEqualTo(burger.getNombre());
            assertThat(item.extras()).isEmpty();
            assertThat(item.observaciones()).isEqualTo("sin cebolla");
            assertThat(item.subtotal()).isEqualByComparingTo("20000");
        });

        Pedido pedido = pedido(comanda.id());
        assertThat(pedido.getModalidad()).isEqualTo(Modalidad.SALON);
        assertThat(pedido.getOrigenPedido()).isEqualTo(OrigenPedido.LOCAL);
        assertThat(pedido.getCanal()).isNull();
        assertThat(pedido.getCostoEnvio()).isEqualByComparingTo("0");
        assertThat(pedido.getHoraProgramada()).isNull();
        assertThat(pedido.getEstadoPago()).isEqualTo(EstadoPago.PENDIENTE);
        assertThat(pedido.getMesaNumero()).isEqualTo(mesa1.getNumero());
        assertThat(pedido.getCuentaCerradaEn()).isNull();

        // La grilla refleja la mesa ocupada
        assertThat(salonService.listarMesas(palermo)).filteredOn(m -> m.id().equals(mesa1.getId()))
                .singleElement().satisfies(m -> {
                    assertThat(m.estado()).isEqualTo(EstadoMesa.OCUPADA);
                    assertThat(m.comandas()).isEqualTo(1);
                    assertThat(m.total()).isEqualByComparingTo("20000");
                });
    }

    @Test
    @DisplayName("Abrir sin comensales, comensales < 1, sin ítems o con cantidad 0 → 400 y la mesa sigue libre")
    void validacionesDeLaComanda() {
        Long id = mesa1.getId();
        assertThatThrownBy(() -> salonService.crearComanda(palermo, id, comanda(null, burger, 1), MOZO))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("comensales");
        assertThatThrownBy(() -> salonService.crearComanda(palermo, id, comanda(0, burger, 1), MOZO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> salonService.crearComanda(palermo, id, new SalonDTO.NuevaComanda(2, List.of()), MOZO))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("al menos un producto");
        assertThatThrownBy(() -> salonService.crearComanda(palermo, id, new SalonDTO.NuevaComanda(2, null), MOZO))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> salonService.crearComanda(palermo, id, comanda(2, burger, 0), MOZO))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("cantidad");

        assertThat(salonService.detalle(palermo, id).estado()).isEqualTo(EstadoMesa.LIBRE);
        assertThat(salonService.detalle(palermo, id).comandasDetalle()).isEmpty();
    }

    @Test
    @DisplayName("Producto sin stock: mismo error que cualquier pedido (StockInsuficienteException)")
    void productoAgotado() {
        Producto agotado = producto(palermo, "Agotado salón", "5000", true);
        assertThatThrownBy(() -> salonService.crearComanda(palermo, mesa1.getId(), comanda(2, agotado, 1), MOZO))
                .isInstanceOf(StockInsuficienteException.class);
    }

    @Test
    @DisplayName("Segunda comanda: comensales opcional (si viene, actualiza), suma a la cuenta y va primera")
    void segundaComanda() {
        Long primera = abrir(mesa1).comandasDetalle().get(0).id();

        SalonDTO.Mesa sinComensales = salonService.crearComanda(palermo, mesa1.getId(), comanda(null, gaseosa, 2), MOZO);
        assertThat(sinComensales.comensales()).isEqualTo(3);
        assertThat(sinComensales.comandas()).isEqualTo(2);
        assertThat(sinComensales.total()).isEqualByComparingTo("25000");
        assertThat(sinComensales.comandasDetalle()).hasSize(2);
        assertThat(sinComensales.comandasDetalle().get(1).id()).isEqualTo(primera);
        assertThat(sinComensales.mozo()).isEqualTo(MOZO);

        SalonDTO.Mesa conComensales = salonService.crearComanda(palermo, mesa1.getId(), comanda(5, gaseosa, 1), "admin_palermo");
        assertThat(conComensales.comensales()).isEqualTo(5);
        assertThat(conComensales.comandas()).isEqualTo(3);
        assertThat(conComensales.total()).isEqualByComparingTo("27500");
        // El mozo de la mesa es el que la abrió
        assertThat(conComensales.mozo()).isEqualTo(MOZO);
    }

    @Test
    @DisplayName("Una comanda cancelada no se lista ni suma; cancelar la última libera la mesa")
    void comandaCancelada() {
        Long primera = abrir(mesa1).comandasDetalle().get(0).id();
        Long segunda = salonService.crearComanda(palermo, mesa1.getId(), comanda(null, gaseosa, 1), MOZO)
                .comandasDetalle().get(0).id();

        pedidoService.cambiarEstado(segunda, EstadoPedido.CANCELADO, Actor.ADMIN);
        SalonDTO.Mesa detalle = salonService.detalle(palermo, mesa1.getId());
        assertThat(detalle.estado()).isEqualTo(EstadoMesa.OCUPADA);
        assertThat(detalle.comandasDetalle()).extracting(SalonDTO.Comanda::id).containsExactly(primera);
        assertThat(detalle.total()).isEqualByComparingTo("20000");

        pedidoService.cambiarEstado(primera, EstadoPedido.CANCELADO, Actor.ADMIN);
        assertThat(mesa(mesa1.getId()).estaAbierta()).isFalse();
        assertThat(salonService.detalle(palermo, mesa1.getId()).estado()).isEqualTo(EstadoMesa.LIBRE);
    }

    // ---------- entregar comanda ----------

    @Test
    @DisplayName("Entregar: solo desde LISTO (si no, 409); queda ENTREGADA pero sigue en la cuenta")
    void entregarComanda() {
        Long comandaId = abrir(mesa1).comandasDetalle().get(0).id();

        assertThatThrownBy(() -> salonService.entregarComanda(palermo, mesa1.getId(), comandaId))
                .isInstanceOf(MesaOcupadaException.class);

        llevarA(comandaId, EstadoPedido.LISTO);
        assertThat(salonService.detalle(palermo, mesa1.getId()).comandasListas()).isEqualTo(1);

        SalonDTO.Mesa detalle = salonService.entregarComanda(palermo, mesa1.getId(), comandaId);
        assertThat(detalle.comandasListas()).isZero();
        assertThat(detalle.comandas()).isEqualTo(1);
        assertThat(detalle.total()).isEqualByComparingTo("20000");
        assertThat(detalle.comandasDetalle().get(0).estado()).isEqualTo("ENTREGADO");
        assertThat(pedido(comandaId).getCuentaCerradaEn()).isNull();

        // Ya entregada → 409
        assertThatThrownBy(() -> salonService.entregarComanda(palermo, mesa1.getId(), comandaId))
                .isInstanceOf(MesaOcupadaException.class);
    }

    @Test
    @DisplayName("Entregar una comanda de otra mesa, un pedido que no es de salón o uno inexistente → 404")
    void entregarComandaAjena() {
        abrir(mesa1);
        Long comandaMesa2 = abrir(mesa2).comandasDetalle().get(0).id();
        llevarA(comandaMesa2, EstadoPedido.LISTO);

        assertThatThrownBy(() -> salonService.entregarComanda(palermo, mesa1.getId(), comandaMesa2))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.entregarComanda(palermo, mesa1.getId(), 999_999_999L))
                .isInstanceOf(NotFoundException.class);

        palermo.getConfiguracion().setPermiteTakeAway(true);
        localRepository.save(palermo);
        Pedido retiro = pedidoService.crearPedido(PedidoDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(ClienteDTO.builder().nombre("Cliente retiro").telefono("+5491100000099").build())
                .modalidad("RETIRAR").medioPago("EFECTIVO")
                .items(List.of(PedidoItemDTO.builder().productoId(burger.getId()).cantidad(1).build()))
                .build(), TEL_PALERMO, OrigenPedido.LOCAL);
        assertThatThrownBy(() -> salonService.entregarComanda(palermo, mesa1.getId(), retiro.getId()))
                .isInstanceOf(NotFoundException.class);
        assertThat(pedido(comandaMesa2).getEstado()).isEqualTo(EstadoPedido.LISTO);
    }

    // ---------- pedir cuenta ----------

    @Test
    @DisplayName("Pedir cuenta: CUENTA_PEDIDA; mandar más ítems la vuelve a OCUPADA; mesa libre → 409")
    void pedirCuenta() {
        assertThatThrownBy(() -> salonService.pedirCuenta(palermo, mesa1.getId()))
                .isInstanceOf(MesaOcupadaException.class);

        abrir(mesa1);
        assertThat(salonService.pedirCuenta(palermo, mesa1.getId()).estado()).isEqualTo(EstadoMesa.CUENTA_PEDIDA);
        assertThat(mesa(mesa1.getId()).getCuentaPedidaEn()).isNotNull();

        SalonDTO.Mesa conMasItems = salonService.crearComanda(palermo, mesa1.getId(), comanda(null, gaseosa, 1), MOZO);
        assertThat(conMasItems.estado()).isEqualTo(EstadoMesa.OCUPADA);
        assertThat(mesa(mesa1.getId()).getCuentaPedidaEn()).isNull();
    }

    // ---------- cobrar ----------

    @Test
    @DisplayName("Cobrar con propina: cierra y paga todas las comandas (también la ya entregada), "
            + "propina en la última y mesa libre")
    void cobrarConPropina() {
        Long primera = abrir(mesa1).comandasDetalle().get(0).id();
        llevarA(primera, EstadoPedido.LISTO);
        salonService.entregarComanda(palermo, mesa1.getId(), primera);
        Long segunda = salonService.crearComanda(palermo, mesa1.getId(), comanda(null, gaseosa, 2), MOZO)
                .comandasDetalle().get(0).id();
        salonService.pedirCuenta(palermo, mesa1.getId());

        SalonDTO.Cobro cobro = salonService.cobrar(palermo, mesa1.getId(),
                new SalonDTO.Cobrar("tarjeta_debito", new BigDecimal("1500.00")));

        assertThat(cobro.mesaId()).isEqualTo(mesa1.getId());
        assertThat(cobro.numero()).isEqualTo(mesa1.getNumero());
        assertThat(cobro.total()).isEqualByComparingTo("25000");
        assertThat(cobro.propina()).isEqualByComparingTo("1500");
        assertThat(cobro.medioPago()).isEqualTo("TARJETA_DEBITO");
        assertThat(cobro.comandas()).isEqualTo(2);

        for (Long id : List.of(primera, segunda)) {
            Pedido p = pedido(id);
            assertThat(p.getEstado()).isEqualTo(EstadoPedido.ENTREGADO);
            assertThat(p.getEstadoPago()).isEqualTo(EstadoPago.PAGADO);
            assertThat(p.getMedioPago()).isEqualTo(MedioPago.TARJETA_DEBITO);
            assertThat(p.getCuentaCerradaEn()).isNotNull();
            assertThat(p.getMesaNumero()).isEqualTo(mesa1.getNumero());
        }
        assertThat(pedido(segunda).getPropina()).isEqualByComparingTo("1500");
        assertThat(pedido(primera).getPropina()).isNull();
        // La propina no se suma al total del pedido
        assertThat(pedido(segunda).getTotal()).isEqualByComparingTo("5000");

        Mesa libre = mesa(mesa1.getId());
        assertThat(libre.getAbiertaEn()).isNull();
        assertThat(libre.getComensales()).isNull();
        assertThat(libre.getCuentaPedidaEn()).isNull();
        assertThat(libre.getMozo()).isNull();
        SalonDTO.Mesa detalle = salonService.detalle(palermo, mesa1.getId());
        assertThat(detalle.estado()).isEqualTo(EstadoMesa.LIBRE);
        assertThat(detalle.comandasDetalle()).isEmpty();

        // La mesa se puede volver a abrir y la cuenta nueva arranca de cero
        assertThat(abrir(mesa1).total()).isEqualByComparingTo("20000");
    }

    @Test
    @DisplayName("Cobrar: sin propina va 0; mesa libre → 409; medio de pago inválido o propina negativa → 400")
    void cobrarCasosDeError() {
        assertThatThrownBy(() -> salonService.cobrar(palermo, mesa1.getId(), new SalonDTO.Cobrar("EFECTIVO", null)))
                .isInstanceOf(MesaOcupadaException.class);

        Long comandaId = abrir(mesa1).comandasDetalle().get(0).id();
        assertThatThrownBy(() -> salonService.cobrar(palermo, mesa1.getId(), new SalonDTO.Cobrar("BITCOIN", null)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> salonService.cobrar(palermo, mesa1.getId(), new SalonDTO.Cobrar(null, null)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> salonService.cobrar(palermo, mesa1.getId(),
                new SalonDTO.Cobrar("EFECTIVO", new BigDecimal("-1"))))
                .isInstanceOf(IllegalArgumentException.class);
        assertThat(pedido(comandaId).getCuentaCerradaEn()).isNull();

        SalonDTO.Cobro cobro = salonService.cobrar(palermo, mesa1.getId(), new SalonDTO.Cobrar("EFECTIVO", null));
        assertThat(cobro.propina()).isEqualByComparingTo("0");
        assertThat(cobro.comandas()).isEqualTo(1);
        // PENDIENTE → ENTREGADO directo: cerrar la cuenta termina la comanda
        assertThat(pedido(comandaId).getEstado()).isEqualTo(EstadoPedido.ENTREGADO);
        assertThat(pedido(comandaId).getPropina()).isNull();

        assertThatThrownBy(() -> salonService.cobrar(palermo, mesa1.getId(), new SalonDTO.Cobrar("EFECTIVO", null)))
                .isInstanceOf(MesaOcupadaException.class);
    }

    // ---------- mover ----------

    @Test
    @DisplayName("Mover: la sesión y las comandas abiertas pasan al destino y el origen queda libre")
    void mover() {
        Long comandaId = abrir(mesa1).comandasDetalle().get(0).id();
        salonService.pedirCuenta(palermo, mesa1.getId());
        java.time.LocalDateTime abiertaEn = mesa(mesa1.getId()).getAbiertaEn();

        SalonDTO.Mesa destino = salonService.mover(palermo, mesa1.getId(), mesa2.getId());

        assertThat(destino.id()).isEqualTo(mesa2.getId());
        assertThat(destino.estado()).isEqualTo(EstadoMesa.CUENTA_PEDIDA);
        assertThat(destino.comensales()).isEqualTo(3);
        assertThat(destino.mozo()).isEqualTo(MOZO);
        assertThat(destino.abiertaEn()).isEqualTo(abiertaEn).isNotNull();
        assertThat(destino.total()).isEqualByComparingTo("20000");
        assertThat(destino.comandasDetalle()).extracting(SalonDTO.Comanda::id).containsExactly(comandaId);

        assertThat(pedido(comandaId).getMesaNumero()).isEqualTo(mesa2.getNumero());
        assertThat(mesa(mesa1.getId()).estaAbierta()).isFalse();
        assertThat(salonService.detalle(palermo, mesa1.getId()).estado()).isEqualTo(EstadoMesa.LIBRE);
    }

    @Test
    @DisplayName("Mover: origen libre o destino ocupado → 409; mesa de otro local o inexistente → 404; misma mesa → 400")
    void moverCasosDeError() {
        assertThatThrownBy(() -> salonService.mover(palermo, mesa1.getId(), mesa2.getId()))
                .isInstanceOf(MesaOcupadaException.class);

        abrir(mesa1);
        abrir(mesa2);
        assertThatThrownBy(() -> salonService.mover(palermo, mesa1.getId(), mesa2.getId()))
                .isInstanceOf(MesaOcupadaException.class);
        assertThatThrownBy(() -> salonService.mover(palermo, mesa1.getId(), mesaRecoleta.getId()))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.mover(palermo, mesaRecoleta.getId(), mesa1.getId()))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.mover(palermo, mesa1.getId(), 999_999_999L))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.mover(palermo, mesa1.getId(), mesa1.getId()))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> salonService.mover(palermo, mesa1.getId(), null))
                .isInstanceOf(IllegalArgumentException.class);

        assertThat(salonService.detalle(palermo, mesa1.getId()).comandas()).isEqualTo(1);
        assertThat(salonService.detalle(palermo, mesa2.getId()).comandas()).isEqualTo(1);
    }

    // ---------- aislamiento entre locales ----------

    @Test
    @DisplayName("Tenant: desde el local A no se lee ni se toca una mesa del local B (404) y B no cambia")
    void aislamientoEntreLocales() {
        Long ajena = mesaRecoleta.getId();

        assertThatThrownBy(() -> salonService.detalle(palermo, ajena)).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.crearComanda(palermo, ajena, comanda(2, burger, 1), MOZO))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.pedirCuenta(palermo, ajena)).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.cobrar(palermo, ajena, new SalonDTO.Cobrar("EFECTIVO", null)))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> salonService.entregarComanda(palermo, ajena, 1L)).isInstanceOf(NotFoundException.class);

        assertThat(mesa(ajena).estaAbierta()).isFalse();
        assertThat(salonService.listarMesas(palermo)).extracting(SalonDTO.Mesa::id).doesNotContain(ajena);

        // Un producto del local B no entra en una comanda del local A
        Producto productoAjeno = producto(recoleta, "Producto Recoleta", "9000", false);
        assertThatThrownBy(() -> salonService.crearComanda(palermo, mesa1.getId(), comanda(2, productoAjeno, 1), MOZO))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("no pertenece al local");
    }

    // ---------- SALON solo desde una mesa ----------

    @Test
    @DisplayName("Un pedido SALON sin mesa (bot o alta manual del panel) se rechaza")
    void salonSinMesaSeRechaza() {
        PedidoDTO dto = PedidoDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(ClienteDTO.builder().nombre("Cliente bot").telefono("+5491100000098").build())
                .modalidad("SALON").medioPago("EFECTIVO")
                .items(List.of(PedidoItemDTO.builder().productoId(burger.getId()).cantidad(1).build()))
                .build();
        assertThatThrownBy(() -> pedidoService.crearPedido(dto, TEL_PALERMO, OrigenPedido.BOT))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("mesa");
    }
}
