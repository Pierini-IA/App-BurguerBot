package com.dioburger.integration;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.exception.StockInsuficienteException;
import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.PedidoItemDTO;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.OrigenPedido;
import com.dioburger.repository.*;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.dioburger.service.MenuService;
import com.dioburger.service.PedidoService;
import com.dioburger.service.StockService;
import com.jayway.jsonpath.JsonPath;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * ADR-015 — Pedidos y menú, end-to-end contra Postgres real (Testcontainers), con el seed demo
 * y JWT real. Cada test corre en una transacción que se revierte.
 *
 * <ul>
 *   <li>Promo vigente / no vigente cobra distinto y el precio queda congelado en el item.</li>
 *   <li>DELIVERY suma el costo de envío de la personalización del bot; RETIRAR no.</li>
 *   <li>Producto simple (sin receta): disponible con el interruptor prendido, vendible y sin
 *       tocar stock; apagado no se vende.</li>
 *   <li>Cliente único por (local, teléfono) en la base.</li>
 * </ul>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class PedidosMenuIntegrationTest {

    static final String TEL_PALERMO = "+5491187654321";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired CategoriaRepository categoriaRepository;
    @Autowired IngredienteRepository ingredienteRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ClienteRepository clienteRepository;
    @Autowired PedidoService pedidoService;
    @Autowired MenuService menuService;
    @Autowired PersonalizacionBotService personalizacionBotService;
    @Autowired EntityManager em;

    Local palermo;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        palermo.getConfiguracion().setPermiteDelivery(true);
        palermo.getConfiguracion().setPermiteTakeAway(true);
        localRepository.save(palermo);
    }

    // ---------- helpers ----------

    String bearer(String username) {
        return "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(username));
    }

    String telefonoNuevo() {
        return "+54911" + (10_000_000 + System.nanoTime() % 89_999_999);
    }

    /** Producto sin receta (simple) del local. */
    Producto productoSimple(String nombre, String precio, boolean agotado) {
        return productoRepository.save(Producto.builder()
                .local(palermo).nombre(nombre + " " + UUID.randomUUID())
                .precio(new BigDecimal(precio)).precioBase(new BigDecimal(precio))
                .estaAgotado(agotado).build());
    }

    PedidoDTO pedido(String modalidad, Producto producto, int cantidad) {
        return PedidoDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(ClienteDTO.builder().nombre("Cliente ADR-015").telefono(telefonoNuevo()).build())
                .modalidad(modalidad).medioPago("EFECTIVO")
                .direccionEnvio("DELIVERY".equals(modalidad) ? "Gorriti 4500" : null)
                .items(List.of(PedidoItemDTO.builder().productoId(producto.getId()).cantidad(cantidad).build()))
                .build();
    }

    Pedido recargar(Pedido pedido) {
        em.flush();
        em.clear();
        return pedidoRepository.findById(pedido.getId()).orElseThrow();
    }

    // ---------- promo ----------

    @Test
    @DisplayName("Promo vigente (hoy, todo el día): el item se cobra a precio de promo y queda congelado")
    void promoVigenteCobraPrecioDePromo() {
        Producto producto = productoSimple("Combo promo", "1000", false);
        producto.setTienePromocion(true);
        producto.setPrecioPromocion(new BigDecimal("800"));
        productoRepository.save(producto);

        Pedido creado = pedidoService.crearPedido(pedido("RETIRAR", producto, 2), TEL_PALERMO, OrigenPedido.LOCAL);

        Pedido recargado = recargar(creado);
        assertThat(recargado.getTotal()).isEqualByComparingTo("1600");
        assertThat(recargado.getItems().get(0).getPrecioProducto()).isEqualByComparingTo("800");
    }

    @Test
    @DisplayName("Promo no vigente (otro día de la semana): se cobra el precio normal")
    void promoNoVigenteCobraPrecioNormal() {
        Producto producto = productoSimple("Combo sin promo hoy", "1000", false);
        producto.setTienePromocion(true);
        producto.setPrecioPromocion(new BigDecimal("800"));
        producto.setDiasPromocion("[\"" + ZonaHoraria.hoy().getDayOfWeek().plus(3) + "\"]");
        productoRepository.save(producto);

        Pedido creado = pedidoService.crearPedido(pedido("RETIRAR", producto, 2), TEL_PALERMO, OrigenPedido.LOCAL);

        Pedido recargado = recargar(creado);
        assertThat(recargado.getTotal()).isEqualByComparingTo("2000");
        assertThat(recargado.getItems().get(0).getPrecioProducto()).isEqualByComparingTo("1000");
    }

    @Test
    @DisplayName("Terminada la promo, el pedido ya hecho no cambia de precio (precio congelado)")
    void precioCongeladoAunqueTermineLaPromo() {
        Producto producto = productoSimple("Combo congelado", "1000", false);
        producto.setTienePromocion(true);
        producto.setPrecioPromocion(new BigDecimal("800"));
        productoRepository.save(producto);
        Pedido creado = pedidoService.crearPedido(pedido("RETIRAR", producto, 1), TEL_PALERMO, OrigenPedido.LOCAL);

        producto.setTienePromocion(false);
        producto.setPrecio(new BigDecimal("1500"));
        productoRepository.save(producto);

        Pedido recargado = recargar(creado);
        assertThat(recargado.getItems().get(0).getPrecioUnitario()).isEqualByComparingTo("800");
        assertThat(recargado.getItems().get(0).calcularSubtotal()).isEqualByComparingTo("800");
    }

    // ---------- envío ----------

    @Test
    @DisplayName("DELIVERY desde el panel suma el costo de envío del local y lo expone en el JSON")
    void deliverySumaEnvio() throws Exception {
        personalizacionBotService.guardar(palermo, PersonalizacionBotDTO.builder()
                .negocio(PersonalizacionBotDTO.Negocio.builder().costoEnvio(new BigDecimal("1500")).build())
                .build());
        Producto producto = productoSimple("Gaseosa envío", "1000", false);

        String body = mvc.perform(post("/api/local/pedido")
                        .header("Authorization", bearer("admin_palermo"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(new com.fasterxml.jackson.databind.ObjectMapper()
                                .writeValueAsString(pedido("DELIVERY", producto, 2))))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();

        Number id = JsonPath.read(body, "$.id");
        assertThat(new BigDecimal(JsonPath.read(body, "$.costoEnvio").toString())).isEqualByComparingTo("1500");

        Pedido recargado = pedidoRepository.findById(id.longValue()).orElseThrow();
        assertThat(recargado.getCostoEnvio()).isEqualByComparingTo("1500");
        assertThat(recargado.getTotal()).isEqualByComparingTo("3500"); // 2 × 1000 + 1500
    }

    @Test
    @DisplayName("RETIRAR no suma envío aunque el local tenga costo configurado")
    void retirarSinEnvio() {
        personalizacionBotService.guardar(palermo, PersonalizacionBotDTO.builder()
                .negocio(PersonalizacionBotDTO.Negocio.builder().costoEnvio(new BigDecimal("1500")).build())
                .build());
        Producto producto = productoSimple("Gaseosa retiro", "1000", false);

        Pedido recargado = recargar(pedidoService.crearPedido(pedido("RETIRAR", producto, 2), TEL_PALERMO, OrigenPedido.LOCAL));

        assertThat(recargado.getCostoEnvio()).isEqualByComparingTo("0");
        assertThat(recargado.getTotal()).isEqualByComparingTo("2000");
    }

    // ---------- productos simples ----------

    @Test
    @DisplayName("Producto simple prendido: disponible en el panel, el bot y el menú público, y se vende sin tocar stock")
    void productoSimpleDisponibleYVendible() throws Exception {
        Categoria bebidas = categoriaRepository.save(Categoria.builder()
                .local(palermo).nombre("Bebidas ADR-015 " + UUID.randomUUID()).build());
        Producto coca = productoSimple("Coca 500", "1200", false);
        coca.setCategoria(bebidas);
        productoRepository.save(coca);
        Map<Long, BigDecimal> stockAntes = stockDelLocal();

        Pedido creado = pedidoService.crearPedido(pedido("RETIRAR", coca, 3), TEL_PALERMO, OrigenPedido.LOCAL);

        Pedido recargado = recargar(creado);
        assertThat(recargado.getTotal()).isEqualByComparingTo("3600");
        assertThat(stockDelLocal()).isEqualTo(stockAntes);
        // recalcular la disponibilidad (lo hace crear pedido) no le pisa el interruptor
        assertThat(productoRepository.findById(coca.getId()).orElseThrow().getEstaAgotado()).isFalse();

        // Panel / bot: el menú lo da disponible y el bot ve unidades
        assertThat(menuService.obtenerMenuCompleto(TEL_PALERMO).getProductos())
                .anySatisfy(p -> {
                    assertThat(p.getId()).isEqualTo(coca.getId());
                    assertThat(p.getDisponible()).isTrue();
                });
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> conStock =
                (List<Map<String, Object>>) menuService.obtenerHamburguesasConStock(TEL_PALERMO).get("hamburguesas");
        assertThat(conStock)
                .filteredOn(m -> coca.getId().equals(m.get("id")))
                .singleElement()
                .satisfies(m -> assertThat((Integer) m.get("cantidadDisponible")).isEqualTo(StockService.CANTIDAD_PRODUCTO_SIMPLE));

        // Menú público
        String menu = mvc.perform(get("/api/menu/{tel}", TEL_PALERMO))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(menu).contains(coca.getNombre());
    }

    @Test
    @DisplayName("Producto simple apagado: no se vende (400) y sigue apagado")
    void productoSimpleApagadoNoSeVende() {
        Producto agua = productoSimple("Agua", "900", true);

        assertThatThrownBy(() -> pedidoService.crearPedido(pedido("RETIRAR", agua, 1), TEL_PALERMO, OrigenPedido.LOCAL))
                .isInstanceOf(StockInsuficienteException.class);
        assertThat(productoRepository.findById(agua.getId()).orElseThrow().getEstaAgotado()).isTrue();
    }

    Map<Long, BigDecimal> stockDelLocal() {
        em.flush();
        em.clear();
        return ingredienteRepository.findByLocal(palermo).stream()
                .collect(java.util.stream.Collectors.toMap(Ingrediente::getId, Ingrediente::getStockActual,
                        (a, b) -> a, java.util.TreeMap::new));
    }

    // ---------- clientes por local ----------

    @Test
    @DisplayName("Mismo teléfono dos veces en el mismo local → la base lo rechaza (unique local + teléfono)")
    void clienteUnicoPorLocalYTelefono() {
        String tel = telefonoNuevo();
        clienteRepository.saveAndFlush(Cliente.builder().local(palermo).nombre("Uno").telefono(tel).build());

        assertThatThrownBy(() -> clienteRepository.saveAndFlush(
                Cliente.builder().local(palermo).nombre("Dos").telefono(tel).build()))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("Dos pedidos del mismo teléfono en el mismo local reutilizan el cliente")
    void mismoTelefonoMismoLocalReutilizaCliente() {
        Producto producto = productoSimple("Gaseosa cliente", "1000", false);
        String tel = telefonoNuevo();
        PedidoDTO primero = pedido("RETIRAR", producto, 1);
        primero.getCliente().setTelefono(tel);
        PedidoDTO segundo = pedido("RETIRAR", producto, 1);
        segundo.getCliente().setTelefono(tel);

        Pedido a = pedidoService.crearPedido(primero, TEL_PALERMO, OrigenPedido.LOCAL);
        Pedido b = pedidoService.crearPedido(segundo, TEL_PALERMO, OrigenPedido.LOCAL);

        assertThat(a.getCliente().getId()).isEqualTo(b.getCliente().getId());
        assertThat(clienteRepository.findAllByTelefono(tel)).hasSize(1);
    }
}
