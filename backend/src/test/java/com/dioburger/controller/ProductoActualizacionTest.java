package com.dioburger.controller;

import com.dioburger.model.entity.*;
import com.dioburger.model.enums.TipoProducto;
import com.dioburger.repository.*;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.dioburger.service.PromocionService;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L3 — {@code PUT /api/admin/productos/{id}} con semántica parcial.
 *
 * <p>Integración real (Postgres vía Testcontainers, usuario demo con JWT). Cada test arma un
 * producto propio del local Palermo con categoría y receta de dos ingredientes, lo modifica por
 * la API y relee el estado desde la base ({@code flush + clear}) para no leer la caché de
 * Hibernate. Cada test corre en una transacción que se revierte.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ProductoActualizacionTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";
    static final BigDecimal PRECIO = new BigDecimal("5000.00");

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired EntityManager em;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired IngredienteRepository ingredienteRepository;
    @Autowired CategoriaRepository categoriaRepository;
    @Autowired PromocionService promocionService;

    Local palermo;
    Local recoleta;
    Categoria categoria;
    Ingrediente pan;
    Ingrediente carne;
    Ingrediente otroIngredientePalermo;
    Long productoId;

    @BeforeEach
    void productoConCategoriaYReceta() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        List<Ingrediente> ingredientes = ingredienteRepository.findByLocal(palermo);
        assertThat(ingredientes).hasSizeGreaterThanOrEqualTo(3);
        pan = ingredientes.get(0);
        carne = ingredientes.get(1);
        otroIngredientePalermo = ingredientes.get(2);

        categoria = categoriaRepository.save(Categoria.builder()
                .local(palermo).nombre("Cat L3 " + UUID.randomUUID()).build());

        Producto producto = Producto.builder()
                .local(palermo)
                .categoria(categoria)
                .nombre("Burger L3")
                .descripcion("Descripción original")
                .precio(PRECIO)
                .precioBase(PRECIO)
                .recetas(new ArrayList<>())
                .build();
        producto.getRecetas().add(Receta.builder().producto(producto).ingrediente(pan)
                .cantidadRequerida(new BigDecimal("1.00")).build());
        producto.getRecetas().add(Receta.builder().producto(producto).ingrediente(carne)
                .cantidadRequerida(new BigDecimal("2.00")).build());
        productoId = productoRepository.save(producto).getId();
        em.flush();
        em.clear();
    }

    // ---------- helpers ----------

    ResultActions putProducto(String body) throws Exception {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername("admin_palermo"));
        return mvc.perform(put("/api/admin/productos/" + productoId)
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    /** Relee el producto desde la base, no desde el contexto de persistencia. */
    Producto recargar() {
        em.flush();
        em.clear();
        return productoRepository.findById(productoId).orElseThrow();
    }

    /** Receta como mapa ingredienteId → cantidad, para comparar sin depender del orden. */
    static Map<Long, BigDecimal> receta(Producto p) {
        return p.getRecetas().stream().collect(Collectors.toMap(
                r -> r.getIngrediente().getId(), r -> r.getCantidadRequerida().stripTrailingZeros()));
    }

    void assertIntacto(Producto p) {
        assertThat(p.getNombre()).isEqualTo("Burger L3");
        assertThat(p.getDescripcion()).isEqualTo("Descripción original");
        assertThat(p.getPrecio()).isEqualByComparingTo(PRECIO);
        assertThat(p.getCategoria().getId()).isEqualTo(categoria.getId());
        assertThat(p.getTienePromocion()).isFalse();
        assertThat(p.getTipoProducto()).isEqualTo(TipoProducto.CON_RECETA);
        assertThat(p.getPermiteExtras()).isTrue();
        assertThat(receta(p)).containsExactlyInAnyOrderEntriesOf(Map.of(
                pan.getId(), new BigDecimal("1"),
                carne.getId(), new BigDecimal("2")));
    }

    // ---------- parcial: lo que no viene no se toca ----------

    @Test
    @DisplayName("Cambiar solo el precio no altera nombre, descripción, categoría ni receta")
    void soloPrecio_noTocaLoDemas() throws Exception {
        putProducto("{\"precio\": 6500}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.precio").value(6500));

        Producto p = recargar();
        assertThat(p.getPrecio()).isEqualByComparingTo("6500");
        assertThat(p.getPrecioBase()).isEqualByComparingTo("6500");
        assertThat(p.getNombre()).isEqualTo("Burger L3");
        assertThat(p.getDescripcion()).isEqualTo("Descripción original");
        assertThat(p.getCategoria().getId()).isEqualTo(categoria.getId());
        assertThat(receta(p)).hasSize(2);
    }

    @Test
    @DisplayName("Cambiar solo el nombre no vacía la receta (bug histórico)")
    void soloNombre_noVaciaReceta() throws Exception {
        putProducto("{\"nombre\": \"  Burger renombrada  \"}").andExpect(status().isOk());

        Producto p = recargar();
        assertThat(p.getNombre()).isEqualTo("Burger renombrada");
        assertThat(p.getPrecio()).isEqualByComparingTo(PRECIO);
        assertThat(receta(p)).containsExactlyInAnyOrderEntriesOf(Map.of(
                pan.getId(), new BigDecimal("1"),
                carne.getId(), new BigDecimal("2")));
    }

    @Test
    @DisplayName("Body vacío: 200 y el producto queda igual")
    void bodyVacio_noCambiaNada() throws Exception {
        putProducto("{}").andExpect(status().isOk());
        assertIntacto(recargar());
    }

    // ---------- receta ----------

    @Test
    @DisplayName("recetas: [] explícito vacía la receta")
    void recetasVacia_vaciaLaReceta() throws Exception {
        putProducto("{\"recetas\": []}").andExpect(status().isOk());

        Producto p = recargar();
        assertThat(p.getRecetas()).isEmpty();
        assertThat(p.getNombre()).isEqualTo("Burger L3");
    }

    @Test
    @DisplayName("recetas con items reemplaza la receta completa")
    void recetas_reemplaza() throws Exception {
        putProducto("{\"recetas\": [{\"ingrediente\": {\"id\": " + otroIngredientePalermo.getId()
                + "}, \"cantidadRequerida\": 3}]}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.recetas.length()").value(1));

        assertThat(receta(recargar())).containsExactlyEntriesOf(Map.of(
                otroIngredientePalermo.getId(), new BigDecimal("3")));
    }

    // ---------- descripción y categoría ----------

    @Test
    @DisplayName("descripcion vacía la borra; categoria {id:null} la quita")
    void descripcionVaciaYQuitarCategoria() throws Exception {
        putProducto("{\"descripcion\": \"\", \"categoria\": {\"id\": null}}").andExpect(status().isOk());

        Producto p = recargar();
        assertThat(p.getDescripcion()).isNull();
        assertThat(p.getCategoria()).isNull();
        assertThat(receta(p)).hasSize(2);
    }

    @Test
    @DisplayName("Cambiar a otra categoría del mismo local")
    void cambiarCategoria() throws Exception {
        Categoria otra = categoriaRepository.save(Categoria.builder()
                .local(palermo).nombre("Otra L3 " + UUID.randomUUID()).build());

        putProducto("{\"categoria\": {\"id\": " + otra.getId() + "}}").andExpect(status().isOk());

        assertThat(recargar().getCategoria().getId()).isEqualTo(otra.getId());
    }

    // ---------- promos y flags ----------

    @Test
    @DisplayName("Promoción, tipoProducto, permiteExtras y esExtra se guardan")
    void promosYFlags_seGuardan() throws Exception {
        putProducto("""
                {"tienePromocion": true, "precioPromocion": 4000,
                 "horaInicioPromo": "18:00", "horaFinPromo": "21:00",
                 "diasPromocion": ["FRIDAY", "MONDAY", "FRIDAY"],
                 "tipoProducto": "SIMPLE", "permiteExtras": false, "esExtra": true}
                """)
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tienePromocion").value(true))
                .andExpect(jsonPath("$.tipoProducto").value("SIMPLE"));

        Producto p = recargar();
        assertThat(p.getTienePromocion()).isTrue();
        assertThat(p.getPrecioPromocion()).isEqualByComparingTo("4000");
        assertThat(p.getHoraInicioPromo()).isEqualTo(LocalTime.of(18, 0));
        assertThat(p.getHoraFinPromo()).isEqualTo(LocalTime.of(21, 0));
        assertThat(p.getDiasPromocion()).isEqualTo("[\"MONDAY\",\"FRIDAY\"]");
        assertThat(p.getTipoProducto()).isEqualTo(TipoProducto.SIMPLE);
        assertThat(p.getPermiteExtras()).isFalse();
        assertThat(p.getEsExtra()).isTrue();
        // El resto, intacto
        assertThat(p.getNombre()).isEqualTo("Burger L3");
        assertThat(receta(p)).hasSize(2);
        // El formato de días es el que entiende PromocionService (porcentaje usa precioBase)
        assertThat(promocionService.calcularPorcentajeDescuento(p)).isEqualByComparingTo("20");
    }

    @Test
    @DisplayName("Desactivar la promo no exige precio de promoción y conserva la configuración")
    void desactivarPromo() throws Exception {
        putProducto("{\"tienePromocion\": true, \"precioPromocion\": 4000}").andExpect(status().isOk());
        putProducto("{\"tienePromocion\": false}").andExpect(status().isOk());

        Producto p = recargar();
        assertThat(p.getTienePromocion()).isFalse();
        assertThat(p.getPrecioPromocion()).isEqualByComparingTo("4000");
    }

    @Test
    @DisplayName("quitarHorarioPromo borra el horario (la promo vale todo el día); sin el flag, null no toca")
    void quitarHorarioPromo_borraElHorario() throws Exception {
        putProducto("""
                {"tienePromocion": true, "precioPromocion": 4000,
                 "horaInicioPromo": "18:00", "horaFinPromo": "21:00"}
                """).andExpect(status().isOk());

        // Sin el flag, mandar solo el precio no toca el horario.
        putProducto("{\"tienePromocion\": true, \"precioPromocion\": 3900}").andExpect(status().isOk());
        assertThat(recargar().getHoraInicioPromo()).isEqualTo(LocalTime.of(18, 0));

        putProducto("{\"tienePromocion\": true, \"precioPromocion\": 3900, \"quitarHorarioPromo\": true}")
                .andExpect(status().isOk());

        Producto p = recargar();
        assertThat(p.getHoraInicioPromo()).isNull();
        assertThat(p.getHoraFinPromo()).isNull();
        assertThat(p.getPrecioPromocion()).isEqualByComparingTo("3900");
    }

    // ---------- validación → 400 y sin cambios ----------

    @ParameterizedTest
    @ValueSource(strings = {
            "{\"precio\": 0}",
            "{\"precio\": -10}",
            "{\"nombre\": \"   \"}",
            "{\"nombre\": \"\"}",
            "{\"precioPromocion\": 0}",
            "{\"recetas\": [{\"ingrediente\": {\"id\": 1}, \"cantidadRequerida\": 0}]}",
            "{\"recetas\": [{\"cantidadRequerida\": 1}]}",
            "{\"recetas\": [{\"ingrediente\": {}, \"cantidadRequerida\": 1}]}",
            "{\"recetas\": [null]}",
            "{\"tienePromocion\": true}",
            "{\"tienePromocion\": true, \"precioPromocion\": 5000}",
            "{\"tienePromocion\": true, \"precioPromocion\": 4000, \"horaInicioPromo\": \"18:00\"}",
            "{\"tienePromocion\": true, \"precioPromocion\": 4000, \"horaInicioPromo\": \"21:00\", \"horaFinPromo\": \"18:00\"}",
            "{\"diasPromocion\": [\"FUNDAY\"]}",
            "{\"tipoProducto\": \"COMBO\"}",
            "{\"precio\": \"caro\"}"
    })
    @DisplayName("Datos inválidos → 400 y el producto no cambia")
    void invalido_400(String body) throws Exception {
        putProducto(body).andExpect(status().isBadRequest());
        assertIntacto(recargar());
    }

    @Test
    @DisplayName("Ingrediente repetido en la receta → 400")
    void ingredienteRepetido_400() throws Exception {
        putProducto("{\"recetas\": [{\"ingrediente\": {\"id\": " + pan.getId() + "}, \"cantidadRequerida\": 1},"
                + "{\"ingrediente\": {\"id\": " + pan.getId() + "}, \"cantidadRequerida\": 2}]}")
                .andExpect(status().isBadRequest());
        assertIntacto(recargar());
    }

    // ---------- aislamiento entre locales (ADR-001) ----------

    @Test
    @DisplayName("Categoría de otro local → 400 y nada cambia (ni los otros campos del body)")
    void categoriaDeOtroLocal_rechazada() throws Exception {
        Categoria ajena = categoriaRepository.save(Categoria.builder()
                .local(recoleta).nombre("Ajena L3 " + UUID.randomUUID()).build());

        putProducto("{\"nombre\": \"HACK\", \"categoria\": {\"id\": " + ajena.getId() + "}}")
                .andExpect(status().isBadRequest());
        assertIntacto(recargar());
    }

    @Test
    @DisplayName("Ingrediente de otro local en la receta → 400 y la receta no cambia")
    void ingredienteDeOtroLocal_rechazado() throws Exception {
        Ingrediente ajeno = ingredienteRepository.findByLocal(recoleta).get(0);

        putProducto("{\"precio\": 1, \"recetas\": [{\"ingrediente\": {\"id\": " + pan.getId()
                + "}, \"cantidadRequerida\": 1}, {\"ingrediente\": {\"id\": " + ajeno.getId()
                + "}, \"cantidadRequerida\": 1}]}")
                .andExpect(status().isBadRequest());
        assertIntacto(recargar());
    }

    @Test
    @DisplayName("Ingrediente inexistente → 400")
    void ingredienteInexistente_rechazado() throws Exception {
        putProducto("{\"recetas\": [{\"ingrediente\": {\"id\": 999999999}, \"cantidadRequerida\": 1}]}")
                .andExpect(status().isBadRequest());
        assertIntacto(recargar());
    }
}
