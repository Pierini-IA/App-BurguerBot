package com.dioburger.integration;

import com.dioburger.ai.BurgerToolsService;
import com.dioburger.ai.ToolExecutionContext;
import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.PedidoDTO;
import com.dioburger.model.dto.PedidoItemDTO;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.*;
import com.dioburger.repository.*;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.dioburger.service.PedidoService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L5 — máquina de estados de pedidos end-to-end (ADR-007).
 *
 * <p>Postgres real (Testcontainers), usuarios reales del seed ({@code admin_palermo},
 * {@code cocina_palermo}, {@code superadmin}) más un MOSTRADOR creado en el test, JWT real.
 * Cada test corre en una transacción que se revierte.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class PedidoEstadosIntegrationTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String MOSTRADOR = "mostrador_palermo_l5";

    /**
     * Especificación de ADR-007 (con los cambios de ADR-015) escrita a mano: transición →
     * usuarios que pueden ejecutarla. CONFIRMADO no es destino de nada.
     */
    static final Map<String, Set<String>> ESPERADO = Map.of(
            "PENDIENTE>EN_PREPARACION", Set.of("superadmin", "admin_palermo", "cocina_palermo"),
            "CONFIRMADO>EN_PREPARACION", Set.of("superadmin", "admin_palermo", "cocina_palermo"),
            "EN_PREPARACION>LISTO", Set.of("superadmin", "admin_palermo", "cocina_palermo"),
            "LISTO>EN_CAMINO", Set.of("superadmin", "admin_palermo", MOSTRADOR),
            "LISTO>ENTREGADO", Set.of("superadmin", "admin_palermo", MOSTRADOR),
            "EN_CAMINO>ENTREGADO", Set.of("superadmin", "admin_palermo", MOSTRADOR),
            "PENDIENTE>CANCELADO", Set.of("superadmin", "admin_palermo"),
            "CONFIRMADO>CANCELADO", Set.of("superadmin", "admin_palermo"),
            "EN_PREPARACION>CANCELADO", Set.of("superadmin", "admin_palermo"),
            "LISTO>CANCELADO", Set.of("superadmin", "admin_palermo")
    );

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired RecetaRepository recetaRepository;
    @Autowired IngredienteRepository ingredienteRepository;
    @Autowired ExtraRepository extraRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ClienteRepository clienteRepository;
    @Autowired UsuarioRepository usuarioRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired PedidoService pedidoService;
    @Autowired BurgerToolsService burgerToolsService;
    @Autowired EntityManager em;

    Local palermo;
    Cliente cliente;

    @BeforeEach
    void setUp() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        if (usuarioRepository.findByUsername(MOSTRADOR).isEmpty()) {
            usuarioRepository.save(Usuario.builder()
                    .username(MOSTRADOR).password(passwordEncoder.encode("x"))
                    .rol(Rol.ROLE_MOSTRADOR).local(palermo).build());
        }
        cliente = clienteRepository.save(Cliente.builder().local(palermo)
                .nombre("Cliente L5").telefono("+54911" + System.nanoTime() % 100_000_000).build());
    }

    // ---------- helpers ----------

    String bearer(String username) {
        return "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername(username));
    }

    Pedido pedido(EstadoPedido estado, Modalidad modalidad) {
        return pedidoRepository.save(Pedido.builder()
                .local(palermo).cliente(cliente).estado(estado)
                .modalidad(modalidad).medioPago(MedioPago.EFECTIVO)
                .origenPedido(OrigenPedido.LOCAL).total(new BigDecimal("1000"))
                .horaPedido(LocalDateTime.now()).requestId(UUID.randomUUID().toString())
                .build());
    }

    /** Pedido con un item real (producto con receta) para medir el stock. */
    Pedido pedidoConItem(EstadoPedido estado, Producto producto, int cantidad) {
        Pedido pedido = Pedido.builder()
                .local(palermo).cliente(cliente).estado(estado)
                .modalidad(Modalidad.RETIRAR).medioPago(MedioPago.EFECTIVO)
                .origenPedido(OrigenPedido.LOCAL).total(new BigDecimal("1000"))
                .horaPedido(LocalDateTime.now()).requestId(UUID.randomUUID().toString())
                .build();
        pedido.getItems().add(PedidoItem.builder().pedido(pedido).producto(producto).cantidad(cantidad).build());
        return pedidoRepository.save(pedido);
    }

    Producto productoConReceta() {
        return productoRepository.findByLocal(palermo).stream()
                .filter(p -> !recetaRepository.findByProducto(p).isEmpty())
                .findFirst().orElseThrow();
    }

    Receta primeraReceta(Producto producto) {
        return recetaRepository.findByProducto(producto).get(0);
    }

    BigDecimal stock(Ingrediente ingrediente) {
        return ingredienteRepository.findById(ingrediente.getId()).orElseThrow().getStockActual();
    }

    // ---------- tabla completa por rol (HTTP + JWT reales) ----------

    static Stream<Arguments> combinaciones() {
        List<String> usuarios = List.of("superadmin", "admin_palermo", "cocina_palermo", MOSTRADOR);
        return Stream.of(EstadoPedido.values()).flatMap(desde ->
                Stream.of(EstadoPedido.values()).flatMap(hacia ->
                        usuarios.stream().map(u -> Arguments.of(u, desde, hacia))));
    }

    @ParameterizedTest(name = "{0}: {1} → {2}")
    @MethodSource("combinaciones")
    @DisplayName("PATCH /api/cocina/pedidos/{id}/estado respeta la tabla de ADR-007 (200 / 403 / 409)")
    void tablaDeTransicionesPorRol(String usuario, EstadoPedido desde, EstadoPedido hacia) throws Exception {
        Pedido pedido = pedido(desde, Modalidad.DELIVERY);
        Set<String> habilitados = ESPERADO.get(desde + ">" + hacia);

        int esperado = habilitados == null ? 409 : habilitados.contains(usuario) ? 200 : 403;

        var req = patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                .param("nuevoEstado", hacia.name())
                .header("Authorization", bearer(usuario));
        if (usuario.equals("superadmin")) {
            req.param("telefonoLocal", TEL_PALERMO);
        }
        mvc.perform(req).andExpect(status().is(esperado));

        em.flush();
        em.clear();
        EstadoPedido final_ = pedidoRepository.findById(pedido.getId()).orElseThrow().getEstado();
        assertThat(final_).isEqualTo(esperado == 200 ? hacia : desde);
    }

    @Test
    @DisplayName("EN_CAMINO en un pedido RETIRAR → 409 aunque lo pida el ADMIN")
    void enCaminoRetirar409() throws Exception {
        Pedido pedido = pedido(EstadoPedido.LISTO, Modalidad.RETIRAR);
        mvc.perform(patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                        .param("nuevoEstado", "EN_CAMINO")
                        .header("Authorization", bearer("admin_palermo")))
                .andExpect(status().isConflict());
    }

    // ---------- cancelación restaura stock ----------

    @Test
    @DisplayName("ADMIN cancela desde el panel → el stock de los ingredientes vuelve")
    void adminCancelaRestauraStock() throws Exception {
        Producto producto = productoConReceta();
        Receta receta = primeraReceta(producto);
        BigDecimal antes = stock(receta.getIngrediente());
        Pedido pedido = pedidoConItem(EstadoPedido.EN_PREPARACION, producto, 3);

        mvc.perform(patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                        .param("nuevoEstado", "CANCELADO")
                        .header("Authorization", bearer("admin_palermo")))
                .andExpect(status().isOk());

        em.flush();
        em.clear();
        assertThat(stock(receta.getIngrediente()))
                .isEqualByComparingTo(antes.add(receta.getCantidadRequerida().multiply(BigDecimal.valueOf(3))));
        assertThat(pedidoRepository.findById(pedido.getId()).orElseThrow().getEstado())
                .isEqualTo(EstadoPedido.CANCELADO);
    }

    @Test
    @DisplayName("ADR-015: ADMIN cancela un LISTO → 200, CANCELADO y el stock NO vuelve")
    void adminCancelaListoSinDevolverStock() throws Exception {
        Producto producto = productoConReceta();
        Receta receta = primeraReceta(producto);
        BigDecimal antes = stock(receta.getIngrediente());
        Pedido pedido = pedidoConItem(EstadoPedido.LISTO, producto, 2);

        mvc.perform(patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                        .param("nuevoEstado", "CANCELADO")
                        .header("Authorization", bearer("admin_palermo")))
                .andExpect(status().isOk());

        em.flush();
        em.clear();
        assertThat(stock(receta.getIngrediente())).isEqualByComparingTo(antes);
        assertThat(pedidoRepository.findById(pedido.getId()).orElseThrow().getEstado())
                .isEqualTo(EstadoPedido.CANCELADO);
    }

    @Test
    @DisplayName("ADR-015: COCINA no cancela un LISTO → 403 y el pedido sigue LISTO")
    void cocinaNoCancelaListo() throws Exception {
        Pedido pedido = pedido(EstadoPedido.LISTO, Modalidad.RETIRAR);

        mvc.perform(patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                        .param("nuevoEstado", "CANCELADO")
                        .header("Authorization", bearer("cocina_palermo")))
                .andExpect(status().isForbidden());

        em.flush();
        em.clear();
        assertThat(pedidoRepository.findById(pedido.getId()).orElseThrow().getEstado())
                .isEqualTo(EstadoPedido.LISTO);
    }

    @Test
    @DisplayName("ADR-015: pedir CONFIRMADO → 409 incluso para ADMIN; un CONFIRMADO viejo pasa a EN_PREPARACION")
    void confirmadoFueraDelFlujo() throws Exception {
        Pedido pendiente = pedido(EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
        mvc.perform(patch("/api/cocina/pedidos/" + pendiente.getId() + "/estado")
                        .param("nuevoEstado", "CONFIRMADO")
                        .header("Authorization", bearer("admin_palermo")))
                .andExpect(status().isConflict());

        Pedido viejo = pedido(EstadoPedido.CONFIRMADO, Modalidad.RETIRAR);
        mvc.perform(patch("/api/cocina/pedidos/" + viejo.getId() + "/estado")
                        .param("nuevoEstado", "EN_PREPARACION")
                        .header("Authorization", bearer("cocina_palermo")))
                .andExpect(status().isOk());

        em.flush();
        em.clear();
        assertThat(pedidoRepository.findById(pendiente.getId()).orElseThrow().getEstado())
                .isEqualTo(EstadoPedido.PENDIENTE);
        assertThat(pedidoRepository.findById(viejo.getId()).orElseThrow().getEstado())
                .isEqualTo(EstadoPedido.EN_PREPARACION);
    }

    @Test
    @DisplayName("COCINA no puede cancelar: 403 y el stock no cambia")
    void cocinaNoCancela() throws Exception {
        Producto producto = productoConReceta();
        Receta receta = primeraReceta(producto);
        BigDecimal antes = stock(receta.getIngrediente());
        Pedido pedido = pedidoConItem(EstadoPedido.PENDIENTE, producto, 2);

        mvc.perform(patch("/api/cocina/pedidos/" + pedido.getId() + "/estado")
                        .param("nuevoEstado", "CANCELADO")
                        .header("Authorization", bearer("cocina_palermo")))
                .andExpect(status().isForbidden());

        em.flush();
        em.clear();
        assertThat(stock(receta.getIngrediente())).isEqualByComparingTo(antes);
    }

    // ---------- extras ----------

    @Test
    @DisplayName("Crear pedido con extras: se guardan en pedido_item_extras y se suman al total")
    void extrasPersistidosYCobrados() {
        Producto producto = productoConReceta();
        Extra extra = extraRepository.save(Extra.builder()
                .local(palermo).nombre("Extra L5").precioAdicional(new BigDecimal("750")).activo(true).build());
        em.persist(new ProductoExtra(producto, extra, false));
        em.flush();

        Pedido creado = pedidoService.crearPedido(PedidoDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(ClienteDTO.builder().nombre("Ana").telefono(cliente.getTelefono()).build())
                .modalidad("RETIRAR").medioPago("EFECTIVO")
                .items(List.of(PedidoItemDTO.builder().productoId(producto.getId()).cantidad(2)
                        .extrasIds(List.of(extra.getId())).build()))
                .build(), TEL_PALERMO, OrigenPedido.LOCAL);

        em.flush();
        em.clear();

        Pedido recargado = pedidoRepository.findById(creado.getId()).orElseThrow();
        BigDecimal esperado = producto.getPrecio().add(new BigDecimal("750")).multiply(BigDecimal.valueOf(2));
        assertThat(recargado.getTotal()).isEqualByComparingTo(esperado);
        assertThat(recargado.getItems()).hasSize(1);
        assertThat(recargado.getItems().get(0).getExtrasSeleccionados())
                .extracting(pie -> pie.getExtra().getId())
                .containsExactly(extra.getId());
    }

    @Test
    @DisplayName("Extra no asociado al producto → 400 desde el panel")
    void extraNoAplicable() {
        Producto producto = productoConReceta();
        Extra suelto = extraRepository.save(Extra.builder()
                .local(palermo).nombre("Suelto L5").precioAdicional(BigDecimal.TEN).activo(true).build());

        PedidoDTO dto = PedidoDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(ClienteDTO.builder().nombre("Ana").telefono(cliente.getTelefono()).build())
                .modalidad("RETIRAR").medioPago("EFECTIVO")
                .items(List.of(PedidoItemDTO.builder().productoId(producto.getId()).cantidad(1)
                        .extrasIds(List.of(suelto.getId())).build()))
                .build();

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> pedidoService.crearPedido(dto, TEL_PALERMO, OrigenPedido.LOCAL))
                .isInstanceOf(IllegalArgumentException.class);
    }

    // ---------- bot: solo pedidos del mismo teléfono ----------

    @Test
    @DisplayName("El bot no cancela pedidos de otro teléfono; sí los del mismo, restaurando stock")
    void botSoloCancelaPedidosDelMismoTelefono() {
        palermo.getConfiguracion().setMinutosAnticipacionCancelacion(0);
        Producto producto = productoConReceta();
        Receta receta = primeraReceta(producto);
        BigDecimal antes = stock(receta.getIngrediente());
        Pedido pedido = pedidoConItem(EstadoPedido.PENDIENTE, producto, 1);
        String args = "{\"pedido_id\":" + pedido.getId() + "}";

        String ajeno = burgerToolsService.execute("cancelar_pedido", args,
                new ToolExecutionContext(palermo, "+5491100001111", "Intruso", false, "seed-1"));
        assertThat(ajeno).contains("error");
        em.flush();
        assertThat(pedidoRepository.findById(pedido.getId()).orElseThrow().getEstado())
                .isEqualTo(EstadoPedido.PENDIENTE);

        String propio = burgerToolsService.execute("cancelar_pedido", args,
                new ToolExecutionContext(palermo, cliente.getTelefono(), "Ana", false, "seed-2"));
        assertThat(propio).contains("CANCELADO");

        em.flush();
        em.clear();
        assertThat(stock(receta.getIngrediente()))
                .isEqualByComparingTo(antes.add(receta.getCantidadRequerida()));
    }

    @Test
    @DisplayName("El bot no modifica pedidos de otro teléfono")
    void botNoModificaPedidoAjeno() {
        Producto producto = productoConReceta();
        Pedido pedido = pedidoConItem(EstadoPedido.PENDIENTE, producto, 1);
        String args = "{\"pedido_id\":" + pedido.getId()
                + ",\"items\":[{\"producto_id\":" + producto.getId() + ",\"cantidad\":5}]}";

        String resultado = burgerToolsService.execute("modificar_pedido", args,
                new ToolExecutionContext(palermo, "+5491100001111", "Intruso", false, "seed-3"));

        assertThat(resultado).contains("error");
        em.flush();
        em.clear();
        assertThat(pedidoRepository.findById(pedido.getId()).orElseThrow().getItems().get(0).getCantidad())
                .isEqualTo(1);
    }
}
