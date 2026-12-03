package com.dioburger.config;

import com.dioburger.model.entity.Mesa;
import com.dioburger.model.enums.FormaMesa;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * ADR-024 — distribución de las mesas de demo en el mapa del salón, sin Spring ni base: las
 * mesas de {@code data/initial-data.json} (base nueva) quedan ubicadas dentro de la grilla, sin
 * compartir celda, con forma válida y al menos dos sectores por local; y la migración V29 (bases
 * que ya existían) usa exactamente la misma distribución.
 */
class DemoMapaSeedTest {

    /** Una tupla de V29: {@code ('+549...', numero, pos_x, pos_y, 'FORMA', 'Sector')}. */
    private static final Pattern TUPLA_V29 = Pattern.compile(
            "\\('(\\+\\d+)',\\s*(\\d+),\\s*(\\d+),\\s*(\\d+),\\s*'([A-Z]+)',\\s*'([^']+)'\\)");

    record Ubicacion(int x, int y, String forma, String sector) {
    }

    private static JsonNode locales() throws Exception {
        try (InputStream in = new ClassPathResource("data/initial-data.json").getInputStream()) {
            return new ObjectMapper().readTree(in).get("locales");
        }
    }

    @Test
    @DisplayName("Seed: cada local de demo con mesas las tiene todas ubicadas, sin choques y con 2+ sectores")
    void seedUbicaLasMesasDeDemo() throws Exception {
        int localesConMesas = 0;
        for (JsonNode local : locales()) {
            JsonNode mesas = local.get("mesas");
            if (mesas == null || mesas.isEmpty()) {
                continue;
            }
            localesConMesas++;
            String nombre = local.get("nombre").asText();
            Set<String> celdas = new HashSet<>();
            Set<String> sectores = new HashSet<>();
            Set<String> formas = new HashSet<>();
            for (JsonNode mesa : mesas) {
                String quien = nombre + " mesa " + mesa.get("numero").asInt();
                assertThat(mesa.hasNonNull("posX") && mesa.hasNonNull("posY")).as(quien + " ubicada").isTrue();
                int x = mesa.get("posX").asInt();
                int y = mesa.get("posY").asInt();
                assertThat(x).as(quien + " posX").isBetween(0, Mesa.MAPA_COLUMNAS - 1);
                assertThat(y).as(quien + " posY").isBetween(0, Mesa.MAPA_FILAS - 1);
                assertThat(celdas.add(x + ":" + y)).as(quien + " comparte celda").isTrue();
                String forma = mesa.get("forma").asText();
                assertThat(FormaMesa.valueOf(forma)).as(quien + " forma").isNotNull();
                formas.add(forma);
                String sector = mesa.get("sector").asText();
                assertThat(sector).as(quien + " sector").isNotBlank().hasSizeLessThanOrEqualTo(40);
                sectores.add(sector);
            }
            assertThat(sectores).as(nombre + " sectores").hasSizeGreaterThanOrEqualTo(2);
            assertThat(formas).as(nombre + " formas").hasSizeGreaterThanOrEqualTo(2);
        }
        assertThat(localesConMesas).isGreaterThanOrEqualTo(3);
    }

    @Test
    @DisplayName("V29 ubica las mismas mesas que el seed, en el mismo lugar, forma y sector")
    void migracionCoincideConElSeed() throws Exception {
        Map<String, Ubicacion> seed = new HashMap<>();
        for (JsonNode local : locales()) {
            JsonNode mesas = local.get("mesas");
            if (mesas == null) {
                continue;
            }
            String tel = local.get("telefono").asText();
            for (JsonNode mesa : mesas) {
                seed.put(tel + "#" + mesa.get("numero").asInt(), new Ubicacion(mesa.get("posX").asInt(),
                        mesa.get("posY").asInt(), mesa.get("forma").asText(), mesa.get("sector").asText()));
            }
        }

        String sql;
        try (InputStream in = new ClassPathResource("db/migration/V29__mapa_mesas_demo.sql").getInputStream()) {
            sql = new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
        Map<String, Ubicacion> migracion = new HashMap<>();
        Matcher m = TUPLA_V29.matcher(sql);
        while (m.find()) {
            String clave = m.group(1) + "#" + m.group(2);
            assertThat(migracion.put(clave, new Ubicacion(Integer.parseInt(m.group(3)),
                    Integer.parseInt(m.group(4)), m.group(5), m.group(6)))).as(clave + " repetida en V29").isNull();
        }

        assertThat(migracion).isNotEmpty().isEqualTo(seed);
    }
}
