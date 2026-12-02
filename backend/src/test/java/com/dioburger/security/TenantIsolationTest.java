package com.dioburger.security;

import com.dioburger.model.entity.*;
import com.dioburger.model.enums.*;
import com.dioburger.repository.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L1 — aislamiento multi-tenant (ADR-001).
 *
 * <p>Usa los datos demo sembrados por {@code DataInitializer} (Postgres real vía Testcontainers):
 * un usuario del local Palermo intenta leer/modificar recursos del local Recoleta. Todo debe
 * responder 403 (si pide otro local por teléfono) o 404 (si pide un recurso ajeno por id), y
 * el recurso ajeno no debe cambiar. Cada test corre en una transacción que se revierte.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class TenantIsolationTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired IngredienteRepository ingredienteRepository;
    @Autowired MesaRepository mesaRepository;
    @Autowired CategoriaRepository categoriaRepository;
    @Autowired ExtraRepository extraRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ClienteRepository clienteRepository;
    @Autowired UsuarioRepository usuarioRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired com.dioburger.service.PedidoService pedidoService;

    Local recoleta;
    Producto productoRecoleta;
    Ingrediente ingredienteRecoleta;
    Mesa mesaRecoleta;
    Categoria categoriaRecoleta;
    Extra extraRecoleta;
    Pedido pedidoRecoleta;

    @BeforeEach
    void datosDelOtroLocal() {
        recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        productoRecoleta = productoRepository.findByLocal(recoleta).get(0);
        ingredienteRecoleta = ingredienteRepository.findByLocal(recoleta).get(0);
        mesaRecoleta = mesaRepository.findByLocal(recoleta).get(0);

        categoriaRecoleta = categoriaRepository.save(Categoria.builder()
                .local(recoleta).nombre("Cat test " + UUID.randomUUID()).build());
        extraRecoleta = extraRepository.save(Extra.builder()
                .local(recoleta).nombre("Extra test").precioAdicional(new BigDecimal("100"))
                .categoria(categoriaRecoleta).build());

        Cliente cliente = clienteRepository.save(Cliente.builder().local(recoleta)
                .nombre("Cliente test").telefono("+54911" + System.nanoTime() % 100_000_000).build());
        pedidoRecoleta = pedidoRepository.save(Pedido.builder()
                .local(recoleta).cliente(cliente)
                .modalidad(Modalidad.RETIRAR).medioPago(MedioPago.EFECTIVO)
                .origenPedido(OrigenPedido.LOCAL).total(new BigDecimal("1000"))
                .horaPedido(LocalDateTime.now()).requestId(UUID.randomUUID().toString())
                .build());
    }

    // ---------- helpers ----------

    String token(String username) {
        return jwt.generateToken(userDetailsService.loadUserByUsername(username));
    }

    MockHttpServletRequestBuilder como(String username, MockHttpServletRequestBuilder req) {
        return req.header("Authorization", "Bearer " + token(username));
    }

    // ---------- pedir otro local por teléfono → 403 ----------

    @Test
    @DisplayName("ADMIN de Palermo no puede listar productos de Recoleta pidiéndolos por teléfono")
    void adminNoListaOtroLocalPorTelefono() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/admin/productos").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("COCINA de Palermo no puede ver pedidos de Recoleta")
    void cocinaNoVePedidosDeOtroLocal() throws Exception {
        mvc.perform(como("cocina_palermo", get("/api/cocina/pedidos").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Reportes de otro local → 403")
    void reportesDeOtroLocal() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/local/estadisticas/dia").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("Sin telefonoLocal, el ADMIN opera sobre su propio local")
    void sinTelefonoUsaElLocalPropio() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/admin/productos")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].nombre").isNotEmpty())
                // Todos los productos devueltos son de Palermo
                .andExpect(jsonPath("$[*].local.telefono",
                        org.hamcrest.Matchers.everyItem(org.hamcrest.Matchers.is(TEL_PALERMO))));
    }

    // ---------- recurso ajeno por id → 404 y sin cambios ----------

    @Test
    void productoAjeno_noSeActualiza() throws Exception {
        String nombreOriginal = productoRecoleta.getNombre();
        mvc.perform(como("admin_palermo", put("/api/admin/productos/" + productoRecoleta.getId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"HACKEADO\",\"precio\":1}")))
                .andExpect(status().isNotFound());
        assertThat(productoRepository.findById(productoRecoleta.getId()).orElseThrow().getNombre())
                .isEqualTo(nombreOriginal);
    }

    @Test
    void productoAjeno_noSeBorra() throws Exception {
        mvc.perform(como("admin_palermo", delete("/api/admin/productos/" + productoRecoleta.getId())))
                .andExpect(status().isNotFound());
        assertThat(productoRepository.existsById(productoRecoleta.getId())).isTrue();
    }

    @Test
    void productoAjeno_noCambiaDisponibilidad() throws Exception {
        mvc.perform(como("admin_palermo", patch("/api/admin/productos/" + productoRecoleta.getId() + "/disponibilidad")))
                .andExpect(status().isNotFound());
    }

    @Test
    void productoAjeno_noListaSusExtras() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/admin/productos/" + productoRecoleta.getId() + "/extras")))
                .andExpect(status().isNotFound());
    }

    @Test
    void ingredienteAjeno_noCambiaStock() throws Exception {
        BigDecimal stockOriginal = ingredienteRecoleta.getStockActual();
        mvc.perform(como("admin_palermo", put("/api/admin/ingredientes/" + ingredienteRecoleta.getId() + "/stock")
                        .param("nuevoStock", "0")))
                .andExpect(status().isNotFound());
        assertThat(ingredienteRepository.findById(ingredienteRecoleta.getId()).orElseThrow().getStockActual())
                .isEqualByComparingTo(stockOriginal);
    }

    @Test
    void ingredienteAjeno_noSeBorra() throws Exception {
        mvc.perform(como("admin_palermo", delete("/api/admin/ingredientes/" + ingredienteRecoleta.getId())))
                .andExpect(status().isNotFound());
        assertThat(ingredienteRepository.existsById(ingredienteRecoleta.getId())).isTrue();
    }

    @Test
    void mesaAjena_noSeModificaNiBorra() throws Exception {
        mvc.perform(como("admin_palermo", put("/api/admin/mesas/" + mesaRecoleta.getId())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"numero\":999,\"capacidad\":1,\"disponible\":false}")))
                .andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", delete("/api/admin/mesas/" + mesaRecoleta.getId())))
                .andExpect(status().isNotFound());
        assertThat(mesaRepository.existsById(mesaRecoleta.getId())).isTrue();
    }

    @Test
    void categoriaYExtraAjenos_404() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/admin/categorias/" + categoriaRecoleta.getId())))
                .andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", delete("/api/admin/categorias/" + categoriaRecoleta.getId())))
                .andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", get("/api/admin/extras/" + extraRecoleta.getId())))
                .andExpect(status().isNotFound());
        mvc.perform(como("admin_palermo", delete("/api/admin/extras/" + extraRecoleta.getId())))
                .andExpect(status().isNotFound());
        assertThat(extraRepository.existsById(extraRecoleta.getId())).isTrue();
    }

    @Test
    void pedidoAjeno_cocinaNoLoVeNiLoMueve() throws Exception {
        mvc.perform(como("cocina_palermo", get("/api/cocina/pedidos/" + pedidoRecoleta.getId())))
                .andExpect(status().isNotFound());
        mvc.perform(como("cocina_palermo", patch("/api/cocina/pedidos/" + pedidoRecoleta.getId() + "/estado")
                        .param("nuevoEstado", "ENTREGADO")))
                .andExpect(status().isNotFound());
        assertThat(pedidoRepository.findById(pedidoRecoleta.getId()).orElseThrow().getEstado())
                .isEqualTo(EstadoPedido.PENDIENTE);
    }

    @Test
    void pedidoAjeno_panelNoLoVe() throws Exception {
        mvc.perform(como("admin_palermo", get("/api/local/pedidos/" + pedidoRecoleta.getId())))
                .andExpect(status().isNotFound());
    }

    // ---------- clientes por local (ADR-015) ----------

    @Test
    @DisplayName("ADR-015: el mismo teléfono en Palermo es otro cliente; el de Recoleta no cambia y el bot no ve sus pedidos")
    void clientePorLocal_mismoTelefonoNoCruzaLocales() {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        Cliente deRecoleta = pedidoRecoleta.getCliente();
        String tel = deRecoleta.getTelefono();
        Producto productoPalermo = productoRepository.findByLocal(palermo).get(0);

        Pedido enPalermo = pedidoService.crearPedido(com.dioburger.model.dto.PedidoDTO.builder()
                .requestId(UUID.randomUUID().toString())
                .cliente(com.dioburger.model.dto.ClienteDTO.builder().nombre("Nombre que cargó Palermo").telefono(tel).build())
                .modalidad("RETIRAR").medioPago("EFECTIVO")
                .items(java.util.List.of(com.dioburger.model.dto.PedidoItemDTO.builder()
                        .productoId(productoPalermo.getId()).cantidad(1).build()))
                .build(), TEL_PALERMO, OrigenPedido.LOCAL);

        // Dos clientes, uno por local; el de Recoleta conserva su nombre
        assertThat(enPalermo.getCliente().getId()).isNotEqualTo(deRecoleta.getId());
        assertThat(enPalermo.getCliente().getLocal().getId()).isEqualTo(palermo.getId());
        assertThat(clienteRepository.findAllByTelefono(tel)).hasSize(2);
        assertThat(clienteRepository.findByLocalAndTelefono(recoleta, tel).orElseThrow().getNombre())
                .isEqualTo("Cliente test");
        assertThat(clienteRepository.findByLocalAndTelefono(palermo, tel).orElseThrow().getNombre())
                .isEqualTo("Nombre que cargó Palermo");

        // "¿Cómo va mi pedido?" en cada local solo ve los pedidos de ese local
        assertThat(pedidoService.obtenerUltimoPedidoCliente(TEL_PALERMO, tel).orElseThrow().getId())
                .isEqualTo(enPalermo.getId());
        assertThat(pedidoService.obtenerUltimoPedidoCliente(TEL_RECOLETA, tel).orElseThrow().getId())
                .isEqualTo(pedidoRecoleta.getId());
    }

    // ---------- superadmin ----------

    @Test
    void superadminEligeLocalPorTelefono() throws Exception {
        mvc.perform(como("superadmin", get("/api/admin/productos").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isOk());
    }

    @Test
    void superadminSinTelefono_400() throws Exception {
        mvc.perform(como("superadmin", get("/api/admin/productos")))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("Ninguna respuesta de usuarios expone el hash de la contraseña")
    void noSeExponePassword() throws Exception {
        String body = mvc.perform(como("superadmin", get("/api/superadmin/usuarios")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(body).doesNotContain("password").doesNotContain("$2a$");
    }

    // ---------- roles ----------

    @Test
    void cocinaNoEntraAlPanelAdmin() throws Exception {
        mvc.perform(como("cocina_palermo", get("/api/admin/productos")))
                .andExpect(status().isForbidden());
    }

    @Test
    void mostradorVePedidosDeSuLocalPeroNoElPanelAdmin() throws Exception {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        usuarioRepository.save(Usuario.builder()
                .username("mostrador_palermo_test").password(passwordEncoder.encode("x"))
                .rol(Rol.ROLE_MOSTRADOR).local(palermo).build());

        mvc.perform(como("mostrador_palermo_test", get("/api/cocina/pedidos")))
                .andExpect(status().isOk());
        mvc.perform(como("mostrador_palermo_test", get("/api/admin/productos")))
                .andExpect(status().isForbidden());
        mvc.perform(como("mostrador_palermo_test", get("/api/cocina/pedidos").param("telefonoLocal", TEL_RECOLETA)))
                .andExpect(status().isForbidden());
    }

    @Test
    void sinToken_401o403() throws Exception {
        int status = mvc.perform(get("/api/admin/productos")).andReturn().getResponse().getStatus();
        assertThat(status).isIn(401, 403);
    }
}
