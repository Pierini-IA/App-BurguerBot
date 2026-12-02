package com.dioburger.controller;

import com.dioburger.model.entity.*;
import com.dioburger.repository.*;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@code PUT /api/admin/productos/{id}/extras}: reemplaza los extras asociados a un producto.
 *
 * <p>Integración real (Postgres vía Testcontainers, usuario demo con JWT). Cada test corre en una
 * transacción que se revierte y relee el estado con {@code flush + clear}.</p>
 */
@SpringBootTest
@AutoConfigureMockMvc
@Transactional
class ProductoExtrasAsignacionTest {

    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired MockMvc mvc;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired EntityManager em;
    @Autowired LocalRepository localRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired ExtraRepository extraRepository;

    Long productoId;
    Extra bacon;
    Extra cheddar;
    Extra huevo;
    Extra deRecoleta;

    @BeforeEach
    void productoConUnExtra() {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        Local recoleta = localRepository.findByTelefono(TEL_RECOLETA).orElseThrow();
        String suf = UUID.randomUUID().toString().substring(0, 8);
        bacon = extraRepository.save(extra(palermo, "Bacon " + suf));
        cheddar = extraRepository.save(extra(palermo, "Cheddar " + suf));
        huevo = extraRepository.save(extra(palermo, "Huevo " + suf));
        deRecoleta = extraRepository.save(extra(recoleta, "Ajeno " + suf));

        Producto producto = Producto.builder()
                .local(palermo).nombre("Burger extras " + suf)
                .precio(new BigDecimal("5000")).precioBase(new BigDecimal("5000"))
                .build();
        productoRepository.save(producto);
        producto.getExtras().add(new ProductoExtra(producto, bacon, false));
        productoId = producto.getId();
        em.flush();
        em.clear();
    }

    static Extra extra(Local local, String nombre) {
        return Extra.builder().local(local).nombre(nombre)
                .precioAdicional(new BigDecimal("800")).activo(true).build();
    }

    ResultActions putExtras(String body) throws Exception {
        String token = jwt.generateToken(userDetailsService.loadUserByUsername("admin_palermo"));
        return mvc.perform(put("/api/admin/productos/" + productoId + "/extras")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    /** extraId → esObligatorio, leído de la base. */
    Map<Long, Boolean> asociados() {
        em.flush();
        em.clear();
        return productoRepository.findById(productoId).orElseThrow().getExtras().stream()
                .collect(Collectors.toMap(pe -> pe.getExtra().getId(), ProductoExtra::getEsObligatorio));
    }

    @Test
    @DisplayName("Reemplaza: quita, mantiene (cambiando obligatoriedad) y agrega")
    void reemplazaAsociaciones() throws Exception {
        putExtras("[{\"extraId\": " + bacon.getId() + ", \"esObligatorio\": true},"
                + " {\"extraId\": " + cheddar.getId() + "}]")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

        assertThat(asociados()).containsExactlyInAnyOrderEntriesOf(Map.of(
                bacon.getId(), true,
                cheddar.getId(), false));

        putExtras("[{\"extraId\": " + huevo.getId() + "}]").andExpect(status().isOk());
        assertThat(asociados()).containsExactlyInAnyOrderEntriesOf(Map.of(huevo.getId(), false));
    }

    @Test
    @DisplayName("Lista vacía quita todos los extras")
    void vacia_quitaTodo() throws Exception {
        putExtras("[]").andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
        assertThat(asociados()).isEmpty();
    }

    @Test
    @DisplayName("Extra de otro local → 400 y no cambia nada")
    void extraDeOtroLocal_400() throws Exception {
        putExtras("[{\"extraId\": " + cheddar.getId() + "}, {\"extraId\": " + deRecoleta.getId() + "}]")
                .andExpect(status().isBadRequest());
        assertThat(asociados()).containsExactlyEntriesOf(Map.of(bacon.getId(), false));
    }

    @Test
    @DisplayName("Extra repetido → 400 y no cambia nada")
    void repetido_400() throws Exception {
        putExtras("[{\"extraId\": " + cheddar.getId() + "}, {\"extraId\": " + cheddar.getId() + "}]")
                .andExpect(status().isBadRequest());
        assertThat(asociados()).containsExactlyEntriesOf(Map.of(bacon.getId(), false));
    }
}
