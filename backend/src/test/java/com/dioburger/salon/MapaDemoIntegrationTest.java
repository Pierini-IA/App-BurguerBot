package com.dioburger.salon;

import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import com.dioburger.model.enums.FormaMesa;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.MesaRepository;
import jakarta.persistence.EntityManager;
import org.hibernate.Session;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ADR-024 — las mesas de los locales de demo arrancan ubicadas en el mapa del salón: en una base
 * nueva por el seed ({@code data/initial-data.json}) y en una base que ya existía por la migración
 * V29, que no pisa un mapa que el admin ya empezó a armar. Cada test corre en una transacción que
 * se revierte.
 */
@SpringBootTest
@Transactional
class MapaDemoIntegrationTest {

    static final String TEL_CENTRO = "+5491112345678";
    static final String TEL_PALERMO = "+5491187654321";
    static final String TEL_RECOLETA = "+5491198765432";

    @Autowired LocalRepository localRepository;
    @Autowired MesaRepository mesaRepository;
    @Autowired EntityManager em;

    @Test
    @DisplayName("Base nueva: el seed deja las mesas de demo ubicadas, sin choques y en 2+ sectores")
    void seedUbicaLasMesas() {
        // Cantidad de mesas que siembra el JSON en cada local (numeradas de 1 a N).
        Map<String, Integer> mesasDelSeed = Map.of(TEL_CENTRO, 4, TEL_PALERMO, 8, TEL_RECOLETA, 13);
        for (Map.Entry<String, Integer> e : mesasDelSeed.entrySet()) {
            String tel = e.getKey();
            List<Mesa> mesas = mesasDe(tel);
            assertSinChoquesYDentroDeLaGrilla(tel, mesas);
            List<Mesa> delSeed = mesas.stream().filter(m -> m.getNumero() <= e.getValue()).toList();
            assertThat(delSeed).as(tel).hasSize(e.getValue());
            assertThat(delSeed.stream().filter(m -> !m.estaUbicada()).toList()).as(tel + " sin ubicar").isEmpty();
            assertThat(mesas.stream().map(Mesa::getSector).filter(s -> s != null).distinct().count())
                    .as(tel + " sectores").isGreaterThanOrEqualTo(2);
        }

        Map<Integer, Mesa> recoleta = porNumero(mesasDe(TEL_RECOLETA));
        assertThat(recoleta.get(5).getForma()).isEqualTo(FormaMesa.CUADRADA);
        assertThat(recoleta.get(9).getForma()).isEqualTo(FormaMesa.RECTANGULAR);
        assertThat(recoleta.get(1).getForma()).isEqualTo(FormaMesa.REDONDA);
        assertThat(recoleta.get(1).getSector()).isEqualTo("Vereda");
        assertThat(recoleta.get(5).getSector()).isEqualTo("Salón");
    }

    @Test
    @DisplayName("Base existente: V29 ubica las mesas de demo de un local sin mapa; las nuevas del admin quedan sin ubicar")
    void migracionUbicaLocalSinMapa() {
        Local centro = localRepository.findByTelefono(TEL_CENTRO).orElseThrow();
        List<Mesa> mesas = mesaRepository.findByLocal(centro);
        mesas.forEach(m -> {
            m.setPosX(null);
            m.setPosY(null);
            m.setForma(FormaMesa.CUADRADA);
            m.setSector(null);
        });
        mesaRepository.saveAll(mesas);
        Mesa agregada = mesaRepository.save(Mesa.builder().local(centro).numero(99).capacidad(2).build());

        correrV29();

        List<Mesa> despues = mesasDe(TEL_CENTRO);
        assertSinChoquesYDentroDeLaGrilla(TEL_CENTRO, despues);
        Map<Integer, Mesa> porNumero = porNumero(despues);
        assertUbicada(porNumero.get(3), 0, 0, FormaMesa.CUADRADA, "Salón");
        assertUbicada(porNumero.get(4), 1, 0, FormaMesa.CUADRADA, "Salón");
        assertUbicada(porNumero.get(1), 0, 2, FormaMesa.REDONDA, "Vereda");
        assertUbicada(porNumero.get(2), 1, 2, FormaMesa.REDONDA, "Vereda");
        assertThat(porNumero.get(agregada.getNumero()).estaUbicada()).isFalse();
    }

    @Test
    @DisplayName("Base existente: V29 no pisa un local donde el admin ya ubicó alguna mesa")
    void migracionNoPisaMapaArmado() {
        Local palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        List<Mesa> mesas = mesaRepository.findByLocal(palermo).stream()
                .sorted(Comparator.comparing(Mesa::getNumero)).toList();
        mesas.forEach(m -> {
            m.setPosX(null);
            m.setPosY(null);
            m.setSector(null);
        });
        Mesa armada = mesas.get(0);
        armada.setPosX(10);
        armada.setPosY(10);
        armada.setSector("Patio");
        mesaRepository.saveAll(mesas);

        correrV29();

        for (Mesa m : mesasDe(TEL_PALERMO)) {
            if (m.getId().equals(armada.getId())) {
                assertThat(m.getPosX()).isEqualTo(10);
                assertThat(m.getPosY()).isEqualTo(10);
                assertThat(m.getSector()).isEqualTo("Patio");
            } else {
                assertThat(m.estaUbicada()).as("mesa " + m.getNumero()).isFalse();
                assertThat(m.getSector()).as("mesa " + m.getNumero()).isNull();
            }
        }
    }

    // ---------- helpers ----------

    /** Corre el SQL de V29 sobre la conexión de la transacción del test (se revierte al final). */
    private void correrV29() {
        em.flush();
        em.unwrap(Session.class).doWork(conn -> ScriptUtils.executeSqlScript(conn, new EncodedResource(
                new ClassPathResource("db/migration/V29__mapa_mesas_demo.sql"), StandardCharsets.UTF_8)));
        em.clear();
    }

    private List<Mesa> mesasDe(String telefono) {
        em.clear();
        Local local = localRepository.findByTelefono(telefono).orElseThrow();
        return mesaRepository.findByLocal(local).stream().sorted(Comparator.comparing(Mesa::getNumero)).toList();
    }

    private static Map<Integer, Mesa> porNumero(List<Mesa> mesas) {
        return mesas.stream().collect(Collectors.toMap(Mesa::getNumero, Function.identity()));
    }

    private static void assertSinChoquesYDentroDeLaGrilla(String quien, List<Mesa> mesas) {
        Set<String> celdas = new HashSet<>();
        for (Mesa m : mesas) {
            if (!m.estaUbicada()) {
                continue;
            }
            assertThat(m.getPosX()).as(quien + " mesa " + m.getNumero()).isBetween(0, Mesa.MAPA_COLUMNAS - 1);
            assertThat(m.getPosY()).as(quien + " mesa " + m.getNumero()).isBetween(0, Mesa.MAPA_FILAS - 1);
            assertThat(celdas.add(m.getPosX() + ":" + m.getPosY()))
                    .as(quien + " mesa " + m.getNumero() + " comparte celda").isTrue();
        }
    }

    private static void assertUbicada(Mesa m, int x, int y, FormaMesa forma, String sector) {
        assertThat(m.getPosX()).as("mesa " + m.getNumero() + " x").isEqualTo(x);
        assertThat(m.getPosY()).as("mesa " + m.getNumero() + " y").isEqualTo(y);
        assertThat(m.getForma()).as("mesa " + m.getNumero() + " forma").isEqualTo(forma);
        assertThat(m.getSector()).as("mesa " + m.getNumero() + " sector").isEqualTo(sector);
    }
}
