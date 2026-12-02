package com.dioburger.ai;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.Emojis;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.EstiloCierre;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.LargoRespuesta;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.Registro;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.Tono;
import com.dioburger.ai.personalizacion.PlantillaBot;
import com.dioburger.model.dto.ExtraDTO;
import com.dioburger.model.dto.MenuCompletoDTO;
import com.dioburger.model.dto.ProductoDTO;
import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.MedioPago;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.fail;

/**
 * Capa L10 — system prompt por capas (ADR-010). Snapshots en
 * {@code src/test/resources/prompts/}: si falta uno, el test lo genera y falla para que se
 * revise y se commitee.
 */
class PromptManagerServiceTest {

    private final PromptManagerService service = new PromptManagerService();

    private static Local local() {
        ConfiguracionLocal config = ConfiguracionLocal.builder()
                .horaApertura(LocalTime.of(19, 0))
                .horaCierre(LocalTime.of(23, 30))
                .horaAperturaReservas(LocalTime.of(20, 0))
                .horaCierreReservas(LocalTime.of(23, 0))
                .permiteDelivery(true)
                .permiteTakeAway(true)
                .permiteReservas(false)
                .build();
        return Local.builder()
                .id(7L)
                .nombre("La Esquina de Prueba")
                .direccion("Av. Siempre Viva 742")
                .telefono("+5491100000000")
                .configuracion(config)
                .build();
    }

    private static MenuCompletoDTO menu() {
        MenuCompletoDTO menu = new MenuCompletoDTO();
        menu.setCategorias(List.of(MenuCompletoDTO.CategoriaConProductosDTO.builder()
                .nombre("Hamburguesas")
                .productos(List.of(
                        ProductoDTO.builder().id(1L).nombre("Clásica").precio(new BigDecimal("8500")).disponible(true)
                                .extrasDisponibles(List.of(
                                        ExtraDTO.builder().id(10L).nombre("Cheddar extra")
                                                .precioAdicional(new BigDecimal("900.00")).activo(true).esObligatorio(false).build(),
                                        ExtraDTO.builder().id(11L).nombre("Punto de la carne")
                                                .precioAdicional(BigDecimal.ZERO).activo(true).esObligatorio(true).build(),
                                        // inactivo: no se muestra
                                        ExtraDTO.builder().id(12L).nombre("Huevo")
                                                .precioAdicional(new BigDecimal("700")).activo(false).build()))
                                .build(),
                        ProductoDTO.builder().id(2L).nombre("Doble").precio(new BigDecimal("11000")).disponible(true).build(),
                        ProductoDTO.builder().id(3L).nombre("Agotada").precio(new BigDecimal("1")).disponible(false).build()))
                .build()));
        return menu;
    }

    private static PersonalizacionBotDTO personalizado() {
        return PersonalizacionBotDTO.builder()
                .plantilla(PlantillaBot.PREMIUM)
                .voz(new PersonalizacionBotDTO.Voz("Tito", Tono.ELEGANTE, Registro.USTED, Emojis.NINGUNO,
                        LargoRespuesta.DETALLADO, EstiloCierre.AGRADECIMIENTO))
                .mensajes(new PersonalizacionBotDTO.Mensajes("¡Bienvenido a La Esquina!", "Ahora estamos cerrados,\nvolvé a las 19."))
                .negocio(new PersonalizacionBotDTO.Negocio(List.of("Palermo", "Colegiales"), new BigDecimal("1500.00"),
                        List.of(MedioPago.EFECTIVO, MedioPago.QR), "Tenemos opción vegana.",
                        List.of("2x1 los martes")))
                .build();
    }

    private String prompt(PersonalizacionBotDTO p) {
        return service.buildSystemPrompt(local(), menu(), RouterService.Intent.PEDIDO, false, null, p);
    }

    @Test
    @DisplayName("H1 (ADR-017): sin extras habilitados no aparece la línea de extras ni la indicación")
    void sinExtras_sinLinea() {
        MenuCompletoDTO sinExtras = new MenuCompletoDTO();
        sinExtras.setCategorias(List.of(MenuCompletoDTO.CategoriaConProductosDTO.builder()
                .nombre("Otros")
                .productos(List.of(ProductoDTO.builder().id(5L).nombre("Café").precio(new BigDecimal("2000"))
                        .disponible(true)
                        .extrasDisponibles(List.of(ExtraDTO.builder().id(9L).nombre("Leche de almendras")
                                .precioAdicional(new BigDecimal("500")).activo(false).build()))
                        .build()))
                .build()));
        String p = service.buildSystemPrompt(local(), sinExtras, RouterService.Intent.PEDIDO, false, null,
                PersonalizacionBotDTO.defaults());
        assertThat(p).contains("[id=5] Café - $2000").doesNotContain("extras:").doesNotContain("extras_ids");
        assertThat(PromptManagerService.lineaExtras(List.of())).isNull();
    }

    @Test
    @DisplayName("Snapshot: personalización por defecto (sin bloque de personalización)")
    void snapshot_default() throws IOException {
        assertSnapshot("prompt-default.txt", prompt(PersonalizacionBotDTO.defaults()));
    }

    @Test
    @DisplayName("Snapshot: personalización completa")
    void snapshot_personalizado() throws IOException {
        assertSnapshot("prompt-personalizado.txt", prompt(personalizado()));
    }

    @Test
    @DisplayName("ADR-016: el contexto nombra el canal (Instagram, Messenger) y con WhatsApp el prompt no cambia")
    void contexto_porCanal() {
        PersonalizacionBotDTO p = PersonalizacionBotDTO.defaults();
        String porDefecto = prompt(p);
        String whatsapp = service.buildSystemPrompt(local(), menu(), RouterService.Intent.PEDIDO, false, null, p,
                com.dioburger.channels.ChannelName.WHATSAPP);
        String instagram = service.buildSystemPrompt(local(), menu(), RouterService.Intent.PEDIDO, false, null, p,
                com.dioburger.channels.ChannelName.INSTAGRAM_DM);
        String messenger = service.buildSystemPrompt(local(), menu(), RouterService.Intent.PEDIDO, false, null, p,
                com.dioburger.channels.ChannelName.MESSENGER);

        assertThat(whatsapp).isEqualTo(porDefecto).contains("Estás charlando por WhatsApp con un cliente.");
        assertThat(instagram).contains("Estás charlando por Instagram con un cliente.")
                .doesNotContain("Estás charlando por WhatsApp")
                .contains("derivar_a_humano");
        assertThat(messenger).contains("Estás charlando por Messenger con un cliente.");
        // Solo cambia el nombre del canal: mismas tools, reglas y memoria que WhatsApp.
        assertThat(instagram.replace("por Instagram con un cliente", "por WhatsApp con un cliente"))
                .isEqualTo(porDefecto);
        assertThat(messenger.replace("por Messenger con un cliente", "por WhatsApp con un cliente"))
                .isEqualTo(porDefecto);
    }

    @Test
    @DisplayName("Default (o JSON vacío, o plantilla Clásica) no emite el bloque de personalización")
    void default_sinBloque() {
        String porDefecto = prompt(PersonalizacionBotDTO.defaults());
        assertThat(porDefecto).doesNotContain("[PERSONALIZACIÓN]");
        assertThat(prompt(new PersonalizacionBotDTO())).isEqualTo(porDefecto);
        assertThat(prompt(null)).isEqualTo(porDefecto);

        PersonalizacionBotDTO clasica = PersonalizacionBotDTO.builder().voz(PlantillaBot.CLASICA.voz()).build();
        assertThat(prompt(clasica)).isEqualTo(porDefecto);
    }

    @Test
    @DisplayName("Cambiar un solo campo agrega exactamente una línea y el resto del prompt no cambia")
    void unCampo_unaLinea() {
        PersonalizacionBotDTO soloUsted = PersonalizacionBotDTO.builder()
                .voz(PersonalizacionBotDTO.Voz.builder().registro(Registro.USTED).build())
                .build().conDefaults();

        assertThat(service.lineasPersonalizacion(soloUsted)).containsExactly("Tratá al cliente de usted (nunca de vos).");

        String porDefecto = prompt(PersonalizacionBotDTO.defaults());
        String conUsted = prompt(soloUsted);
        String bloque = "[PERSONALIZACIÓN]\nEstas indicaciones del local ajustan la voz de arriba:\n"
                + "- Tratá al cliente de usted (nunca de vos).\n\n";
        assertThat(conUsted.replace(bloque, "")).isEqualTo(porDefecto);
    }

    @Test
    @DisplayName("Las capas van en orden y el producto es Platto, sin 'Dio Burger' hardcodeado")
    void capas_enOrden() {
        String p = prompt(personalizado());
        int base = p.indexOf("Sos el asistente virtual de \"La Esquina de Prueba\"");
        int perso = p.indexOf("[PERSONALIZACIÓN]");
        int datos = p.indexOf("[DATOS DEL NEGOCIO]");
        int contexto = p.indexOf("[CONTEXTO]");
        int reglas = p.indexOf("[REGLAS]");
        assertThat(base).isZero();
        assertThat(perso).isGreaterThan(base);
        assertThat(datos).isGreaterThan(perso);
        assertThat(contexto).isGreaterThan(datos);
        assertThat(reglas).isGreaterThan(contexto);
        assertThat(p).contains("Platto").doesNotContainIgnoringCase("dio burger");
        assertThat(p).contains("no lo inventes");
        // textos del local en una sola línea (no pueden abrir "secciones" nuevas en el prompt)
        assertThat(p).contains("\"Ahora estamos cerrados, volvé a las 19.\"");
        assertThat(p).contains("- Medios de pago aceptados: efectivo, QR\n");
        assertThat(p).contains("- Costo de envío: $1500\n");
        // el producto no disponible no aparece
        assertThat(p).doesNotContain("Agotada");
    }

    @Test
    @DisplayName("Comentario público: reglas extra y sin pista de intención")
    void modoComentario() {
        String p = service.buildSystemPrompt(local(), menu(), RouterService.Intent.CONSULTA_GENERAL, true,
                "Nueva\nburger", PersonalizacionBotDTO.defaults());
        assertThat(p).contains("NUNCA crees pedidos").contains("\"Nueva burger\"").doesNotContain("Pista de intención");
    }

    // ==================== Snapshots ====================

    private void assertSnapshot(String nombre, String actual) throws IOException {
        try (InputStream in = getClass().getResourceAsStream("/prompts/" + nombre)) {
            if (in == null) {
                Path destino = Path.of("src", "test", "resources", "prompts", nombre);
                Files.createDirectories(destino.getParent());
                Files.writeString(destino, actual, StandardCharsets.UTF_8);
                fail("No existía el snapshot " + nombre + ": se generó en " + destino + ". Revisalo y volvé a correr.");
            }
            String esperado = new String(in.readAllBytes(), StandardCharsets.UTF_8).replace("\r\n", "\n");
            assertThat(actual).isEqualTo(esperado);
        }
    }
}
