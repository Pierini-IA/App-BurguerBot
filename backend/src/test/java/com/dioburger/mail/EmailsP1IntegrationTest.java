package com.dioburger.mail;

import com.dioburger.ai.AgentEngineService;
import com.dioburger.ai.ChatCompletionResult;
import com.dioburger.ai.OpenAiClient;
import com.dioburger.channels.ChannelName;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.controller.ContactoController;
import com.dioburger.event.BotErrorEvent;
import com.dioburger.event.StockBajoEvent;
import com.dioburger.model.entity.Ingrediente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Rol;
import com.dioburger.model.enums.UnidadMedida;
import com.dioburger.repository.IngredienteRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.repository.UsuarioRepository;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.icegreen.greenmail.configuration.GreenMailConfiguration;
import com.icegreen.greenmail.junit5.GreenMailExtension;
import com.icegreen.greenmail.util.ServerSetupTest;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Executor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Emails P1 (ADR-014) contra GreenMail (SMTP embebido) y Postgres real: stock bajo, errores del
 * bot, resumen diario y formulario de contacto.
 *
 * <p>Sin {@code @Transactional}: los avisos salen después del commit y en otro hilo. Cada test
 * crea su propio local (con email) y un ADMIN y un COCINA con email, y los borra al final.
 *
 * <p><b>Aislamiento.</b> Los envíos salen de a uno por el {@code mailTaskExecutor} y GreenMail
 * se reinicia en cada test en el mismo puerto: un email que un test deja encolado al terminar
 * (p. ej. el semanal de los resúmenes o los acuses de contacto) puede caer en el GreenMail del
 * test siguiente. Por eso cada test espera a que se vacíe la cola antes de terminar y los
 * asserts miran solo los emails dirigidos a SUS destinatarios ({@link #mios(int)}).
 */
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "app.mail.smtp.host=127.0.0.1",
        "app.mail.smtp.port=3025",
        "app.mail.from=Platto <no-reply@platto.test>",
        "app.front-url=https://panel.platto.test/",
        "app.contacto.destino=buzon@platto.test",
        "app.security.contacto.max-por-ip=3",
        "app.security.contacto.max-por-email=2",
        "app.security.contacto.ventana-minutos=60"
})
@DisplayName("L11 — Emails P1: stock bajo, errores del bot, resúmenes y contacto")
class EmailsP1IntegrationTest {

    @RegisterExtension
    static GreenMailExtension greenMail = new GreenMailExtension(ServerSetupTest.SMTP)
            .withConfiguration(GreenMailConfiguration.aConfig().withDisabledAuthentication())
            .withPerMethodLifecycle(true);

    private static final String BUZON = "buzon@platto.test";

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired LocalRepository localRepository;
    @Autowired UsuarioRepository usuarioRepository;
    @Autowired IngredienteRepository ingredienteRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired ApplicationEventPublisher publisher;
    @Autowired PlatformTransactionManager transactionManager;
    @Autowired AgentEngineService agentEngineService;
    @Autowired ResumenesProgramados resumenes;
    @Autowired EmailsTransaccionales emails;
    @Autowired @Qualifier("mailTaskExecutor") Executor mailExecutor;
    @MockBean OpenAiClient openAiClient;

    private Local local;
    private String emailLocal;
    private String emailAdmin;
    private String emailCocina;
    private final List<String> emailsUsados = new ArrayList<>();
    private final List<String> telefonosClientes = new ArrayList<>();

    @BeforeEach
    void crearLocal() {
        String sufijo = UUID.randomUUID().toString().substring(0, 8);
        emailLocal = usar("local_" + sufijo + "@ejemplo.test");
        emailAdmin = usar("admin_" + sufijo + "@ejemplo.test");
        emailCocina = usar("cocina_" + sufijo + "@ejemplo.test");
        emailsUsados.add(BUZON);

        local = localRepository.save(Local.builder()
                .nombre("Local P1 " + sufijo)
                .direccion("Calle Falsa 123")
                .telefono("+54911" + (int) (10_000_000 + Math.random() * 89_999_999))
                .email(emailLocal)
                .build());
        crearUsuario("adm_" + sufijo, Rol.ROLE_ADMIN, emailAdmin);
        crearUsuario("coc_" + sufijo, Rol.ROLE_COCINA, emailCocina);
    }

    @AfterEach
    void limpiar() throws InterruptedException {
        // Antes de que GreenMail se apague (sus callbacks corren después de este método): que
        // los envíos que este test dejó encolados lleguen acá y no al GreenMail del siguiente.
        esperarColaDeMails();
        for (String email : emailsUsados) {
            jdbc.update("DELETE FROM email_envios WHERE destinatario = ?", email);
        }
        if (local != null && local.getId() != null) {
            Long id = local.getId();
            jdbc.update("DELETE FROM pedido_items WHERE pedido_id IN (SELECT id FROM pedidos WHERE local_id = ?)", id);
            jdbc.update("DELETE FROM pedidos WHERE local_id = ?", id);
            jdbc.update("DELETE FROM productos WHERE local_id = ?", id);
            jdbc.update("DELETE FROM ingredientes WHERE local_id = ?", id);
            jdbc.update("DELETE FROM usuarios WHERE local_id = ?", id);
            jdbc.update("DELETE FROM locales WHERE id = ?", id);
        }
        for (String tel : telefonosClientes) {
            jdbc.update("DELETE FROM clientes WHERE telefono = ?", tel);
        }
    }

    // ==================== stock bajo ====================

    @Test
    @DisplayName("Stock bajo: avisa al local y a sus ADMIN (no a COCINA) una sola vez por día e ingrediente")
    void stockBajoUnaVezPorDia() throws Exception {
        Ingrediente pan = ingredienteRepository.save(Ingrediente.builder()
                .local(local).nombre("Pan brioche").stockActual(new BigDecimal("2"))
                .stockMinimo(new BigDecimal("5")).unidadMedida(UnidadMedida.UNIDAD).build());
        StockBajoEvent evento = new StockBajoEvent(local.getId(), pan.getId(), "Pan brioche",
                new BigDecimal("2"), new BigDecimal("5"), UnidadMedida.UNIDAD);

        // Dos cruces del mínimo el mismo día, cada uno en su transacción (como dos pedidos).
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        tx.executeWithoutResult(s -> publisher.publishEvent(evento));
        tx.executeWithoutResult(s -> publisher.publishEvent(evento));

        MimeMessage[] recibidos = mios(2);
        assertThat(recibidos).hasSize(2);
        assertThat(destinatarios(recibidos)).containsExactlyInAnyOrder(emailLocal, emailAdmin);

        MimeMessage m = recibidos[0];
        assertThat(m.getSubject()).contains("Stock bajo").contains("Pan brioche").contains(local.getNombre());
        String cuerpo = cuerpo(m);
        assertThat(cuerpo).contains("Stock actual").contains("2 unidad").contains("5 unidad")
                .contains("panel.platto.test/admin/ingredientes");

        String prefijo = "stock-bajo:" + local.getId() + ":" + pan.getId() + ":" + ZonaHoraria.hoy() + ":%";
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key LIKE ?",
                Integer.class, prefijo)).isEqualTo(2);

        // Otro día es otra clave: vuelve a avisar.
        DestinatariosLocal.Destinatario admin = new DestinatariosLocal.Destinatario("u-test", emailAdmin);
        assertThat(emails.stockBajo(admin, local.getNombre(), evento, ZonaHoraria.hoy().plusDays(1))).isTrue();
        assertThat(emails.stockBajo(admin, local.getNombre(), evento, ZonaHoraria.hoy().plusDays(1))).isFalse();
    }

    @Test
    @DisplayName("Stock bajo publicado en una transacción que hace rollback no avisa")
    void stockBajoConRollbackNoAvisa() throws Exception {
        StockBajoEvent evento = new StockBajoEvent(local.getId(), 999_999L, "Fantasma",
                new BigDecimal("0"), new BigDecimal("1"), UnidadMedida.UNIDAD);
        TransactionTemplate tx = new TransactionTemplate(transactionManager);
        tx.executeWithoutResult(s -> {
            publisher.publishEvent(evento);
            s.setRollbackOnly();
        });
        Thread.sleep(500);
        assertThat(mios(0)).isEmpty();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key LIKE ?",
                Integer.class, "stock-bajo:" + local.getId() + ":999999:%")).isZero();
    }

    // ==================== errores del bot ====================

    @Test
    @DisplayName("Error del bot: OpenAI caído avisa al ADMIN y al local una vez por hora y tipo, sin datos del cliente")
    void errorDelBotConDedupe() throws Exception {
        when(openAiClient.chatCompletion(any(), any(), any()))
                .thenReturn(new ChatCompletionResult("Perdón, tuve un problema para procesar tu mensaje.", null, "error"));
        Local detached = localRepository.findById(local.getId()).orElseThrow();

        // Dos mensajes fallidos seguidos: mismo tipo y misma hora → un email por destinatario.
        agentEngineService.processMessage(mensaje("Quiero dos burgers dobles"), detached, false);
        agentEngineService.processMessage(mensaje("Hola? sigo esperando"), detached, false);

        MimeMessage[] recibidos = mios(2);
        assertThat(recibidos).hasSize(2);
        // ADMIN y email del local (ADR-015); COCINA no.
        assertThat(destinatarios(recibidos)).containsExactlyInAnyOrder(emailAdmin, emailLocal);
        String cuerpo = cuerpo(recibidos[0]);
        assertThat(cuerpo).contains("WhatsApp").contains("modelo de IA");
        assertThat(cuerpo).doesNotContain("5491155550000").doesNotContain("Cliente Secreto")
                .doesNotContain("burgers dobles");

        // Otro tipo de error en la misma hora sí avisa (de nuevo a los dos).
        publisher.publishEvent(new BotErrorEvent(local.getId(), ChannelName.INSTAGRAM_COMMENT,
                BotErrorEvent.Tipo.PROCESAMIENTO, ZonaHoraria.ahora()));
        publisher.publishEvent(new BotErrorEvent(local.getId(), ChannelName.INSTAGRAM_COMMENT,
                BotErrorEvent.Tipo.PROCESAMIENTO, ZonaHoraria.ahora()));
        assertThat(mios(4)).hasSize(4);

        // La hora siguiente es otra clave.
        DestinatariosLocal.Destinatario admin = new DestinatariosLocal.Destinatario("u-test", emailAdmin);
        BotErrorEvent masTarde = new BotErrorEvent(local.getId(), ChannelName.WHATSAPP,
                BotErrorEvent.Tipo.MODELO_NO_RESPONDE, ZonaHoraria.ahora().plusHours(1));
        assertThat(emails.errorBot(admin, local.getNombre(), masTarde)).isTrue();
        assertThat(emails.errorBot(admin, local.getNombre(), masTarde)).isFalse();
    }

    @Test
    @DisplayName("Error del bot sin ADMIN con email cae al email del local")
    void errorDelBotSinAdminCaeAlLocal() throws Exception {
        jdbc.update("UPDATE usuarios SET email = NULL WHERE local_id = ? AND rol = 'ROLE_ADMIN'", local.getId());
        publisher.publishEvent(new BotErrorEvent(local.getId(), ChannelName.WHATSAPP,
                BotErrorEvent.Tipo.MAX_ITERACIONES, ZonaHoraria.ahora()));
        assertThat(destinatarios(mios(1))).containsExactly(emailLocal);
    }

    @Test
    @DisplayName("Error del bot: si el ADMIN usa el mismo email que el local, sale un solo email")
    void errorDelBotSinDuplicarEmail() throws Exception {
        jdbc.update("UPDATE usuarios SET email = ? WHERE local_id = ? AND rol = 'ROLE_ADMIN'",
                emailLocal.toUpperCase(), local.getId());
        publisher.publishEvent(new BotErrorEvent(local.getId(), ChannelName.WHATSAPP,
                BotErrorEvent.Tipo.MODELO_NO_RESPONDE, ZonaHoraria.ahora()));
        MimeMessage[] recibidos = mios(1);
        assertThat(recibidos).hasSize(1);
        assertThat(destinatarios(recibidos)).containsExactly(emailLocal);
    }

    // ==================== resumen diario ====================

    @Test
    @DisplayName("Resumen diario: ingresos, pedidos, ticket, top productos y stock bajo correctos; no se duplica")
    void resumenDiario() throws Exception {
        LocalDate ayer = ZonaHoraria.hoy().minusDays(1);
        Long burger = producto("Burger Doble", "5000");
        Long papas = producto("Papas", "2000");
        Long cliente = cliente();

        pedido(cliente, "CONFIRMADO", "1000.00", ayer.atTime(13, 0), Map.of(burger, 2));
        pedido(cliente, "ENTREGADO", "500.00", ayer.atTime(21, 30), Map.of(papas, 1, burger, 1));
        pedido(cliente, "PENDIENTE", "9999.00", ayer.atTime(22, 0), Map.of(papas, 9));      // no es ingreso
        pedido(cliente, "CANCELADO", "700.00", ayer.atTime(12, 0), Map.of(papas, 7));       // no es ingreso
        pedido(cliente, "ENTREGADO", "8888.00", ayer.plusDays(1).atTime(0, 0), Map.of(papas, 5)); // otro día

        ingredienteRepository.save(Ingrediente.builder().local(local).nombre("Cheddar")
                .stockActual(new BigDecimal("1")).stockMinimo(new BigDecimal("10"))
                .unidadMedida(UnidadMedida.FETA).build());
        ingredienteRepository.save(Ingrediente.builder().local(local).nombre("Lechuga")
                .stockActual(new BigDecimal("50")).stockMinimo(new BigDecimal("10"))
                .unidadMedida(UnidadMedida.HOJA).build());

        int primera = resumenes.enviarDiario(ayer);
        assertThat(primera).isGreaterThanOrEqualTo(2);
        assertThat(greenMail.waitForIncomingEmail(10_000, 2)).isTrue();
        Thread.sleep(500);

        List<MimeMessage> mios = Arrays.stream(greenMail.getReceivedMessages())
                .filter(m -> List.of(emailLocal, emailAdmin, emailCocina).contains(destinatario(m)))
                .toList();
        assertThat(mios).hasSize(2);
        assertThat(mios.stream().map(EmailsP1IntegrationTest::destinatario).toList())
                .containsExactlyInAnyOrder(emailLocal, emailAdmin);

        MimeMessage m = mios.get(0);
        assertThat(m.getSubject()).startsWith("Resumen del " + ayer.format(java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy")))
                .contains(local.getNombre());
        String cuerpo = cuerpo(m);
        assertThat(cuerpo)
                .contains("Pedidos: 2")
                .contains("Ingresos: $ 1.500,00")
                .contains("Ticket promedio: $ 750,00")
                .contains("Cancelados: 1")
                .contains("1. Burger Doble: 3 unidades")
                .contains("2. Papas: 1 unidad")
                .contains("Cheddar: 1 feta (mínimo 10)")
                .doesNotContain("Lechuga")
                .doesNotContain("9.999")
                .doesNotContain("8.888");

        // Segunda corrida (cron repetido u otra instancia): no se manda de nuevo.
        assertThat(resumenes.enviarDiario(ayer)).isZero();
        Thread.sleep(500);
        assertThat(Arrays.stream(greenMail.getReceivedMessages())
                .filter(x -> List.of(emailLocal, emailAdmin).contains(destinatario(x))).count()).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key LIKE ?",
                Integer.class, "resumen-diario:" + local.getId() + ":" + ayer + ":%")).isEqualTo(2);
    }

    @Test
    @DisplayName("Resumen diario: local con plan inactivo no recibe; semanal solo con REPORTES_AVANZADOS")
    void resumenRespetaPlan() throws Exception {
        LocalDate ayer = ZonaHoraria.hoy().minusDays(1);
        jdbc.update("UPDATE locales SET plan_activo = FALSE WHERE id = ?", local.getId());
        resumenes.enviarDiario(ayer);
        Thread.sleep(800);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key LIKE ?",
                Integer.class, "resumen-diario:" + local.getId() + ":%")).isZero();

        LocalDate lunes = ayer.with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.MONDAY));
        jdbc.update("UPDATE locales SET plan_activo = TRUE, plan_suscripcion = 'BASICO' WHERE id = ?", local.getId());
        resumenes.enviarSemanal(lunes);
        Thread.sleep(800);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key LIKE ?",
                Integer.class, "resumen-semanal:" + local.getId() + ":%")).isZero();

        jdbc.update("UPDATE locales SET plan_suscripcion = 'PREMIUM' WHERE id = ?", local.getId());
        resumenes.enviarSemanal(lunes);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key LIKE ?",
                Integer.class, "resumen-semanal:" + local.getId() + ":" + lunes + ":%")).isEqualTo(2);
    }

    // ==================== resúmenes: preferencias del local (ADR-015) ====================

    @Test
    @DisplayName("Resumen diario: un día sin pedidos no se envía; el semanal sí, aunque no haya pedidos")
    void resumenDiarioSinPedidosNoSeEnvia() throws Exception {
        LocalDate ayer = ZonaHoraria.hoy().minusDays(1);
        resumenes.enviarDiario(ayer);
        Thread.sleep(500);
        assertThat(envios("resumen-diario:" + local.getId() + ":%")).isZero();

        // Un pedido de otro día no cuenta para ayer.
        pedido(cliente(), "ENTREGADO", "1000.00", ayer.minusDays(1).atTime(20, 0), Map.of(producto("Burger", "1000"), 1));
        resumenes.enviarDiario(ayer);
        Thread.sleep(500);
        assertThat(envios("resumen-diario:" + local.getId() + ":%")).isZero();

        // El local nuevo es PREMIUM (default del builder): el semanal sale igual con 0 pedidos.
        LocalDate lunes = ayer.with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.MONDAY))
                .minusWeeks(1);
        resumenes.enviarSemanal(lunes);
        assertThat(envios("resumen-semanal:" + local.getId() + ":" + lunes + ":%")).isEqualTo(2);
    }

    @Test
    @DisplayName("Resumen diario apagado en la configuración del local: no se envía aunque haya pedidos")
    void resumenDiarioApagadoNoSeEnvia() throws Exception {
        configuracion(false, true);
        LocalDate ayer = ZonaHoraria.hoy().minusDays(1);
        pedido(cliente(), "ENTREGADO", "1000.00", ayer.atTime(20, 0), Map.of(producto("Burger", "1000"), 1));

        resumenes.enviarDiario(ayer);
        Thread.sleep(500);
        assertThat(envios("resumen-diario:" + local.getId() + ":%")).isZero();

        // Prendido de nuevo, sale.
        jdbc.update("UPDATE configuracion_local SET resumen_diario_activo = TRUE WHERE local_id = ?", local.getId());
        resumenes.enviarDiario(ayer);
        assertThat(envios("resumen-diario:" + local.getId() + ":" + ayer + ":%")).isEqualTo(2);
    }

    @Test
    @DisplayName("Resumen semanal apagado en la configuración del local: no se envía")
    void resumenSemanalApagadoNoSeEnvia() throws Exception {
        configuracion(true, false);
        LocalDate lunes = ZonaHoraria.hoy().with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.MONDAY))
                .minusWeeks(1);
        pedido(cliente(), "ENTREGADO", "1000.00", lunes.atTime(20, 0), Map.of(producto("Burger", "1000"), 1));

        resumenes.enviarSemanal(lunes);
        Thread.sleep(500);
        assertThat(envios("resumen-semanal:" + local.getId() + ":%")).isZero();

        // El diario de ese lunes (con pedidos) sí sale: cada interruptor es independiente.
        resumenes.enviarDiario(lunes);
        assertThat(envios("resumen-diario:" + local.getId() + ":" + lunes + ":%")).isEqualTo(2);
    }

    // ==================== contacto ====================

    @Test
    @DisplayName("Contacto: 200, mensaje al buzón y acuse al remitente sin repetir lo que escribió")
    void contactoOk() throws Exception {
        String remitente = usar("cliente_" + UUID.randomUUID().toString().substring(0, 8) + "@ejemplo.test");
        contacto(ipUnica(), body("Ana Pérez", remitente, "+54 9 11 5555-0000", "Burgers Ana",
                "Quiero ver una demo con mi menú, tengo dos sucursales.", null))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value(ContactoController.MENSAJE_OK));

        assertThat(greenMail.waitForIncomingEmail(10_000, 2)).isTrue();
        Map<String, MimeMessage> porDestino = new HashMap<>();
        for (MimeMessage m : greenMail.getReceivedMessages()) {
            porDestino.put(destinatario(m), m);
        }
        assertThat(porDestino).containsOnlyKeys(BUZON, remitente);

        String alBuzon = cuerpo(porDestino.get(BUZON));
        assertThat(porDestino.get(BUZON).getSubject()).contains("Ana Pérez");
        assertThat(alBuzon).contains(remitente).contains("Burgers Ana").contains("+54 9 11 5555-0000")
                .contains("dos sucursales");

        String acuse = cuerpo(porDestino.get(remitente));
        assertThat(acuse).contains("Gracias").doesNotContain("dos sucursales").doesNotContain("Ana Pérez");
    }

    @Test
    @DisplayName("Contacto: body inválido → 400 y no manda nada")
    void contactoInvalido() throws Exception {
        String ip = ipUnica();
        contacto(ip, body("Ana", "no-es-un-email", null, null, "Quiero una demo por favor", null))
                .andExpect(status().isBadRequest());
        contacto(ip, body("", "ana@ejemplo.test", null, null, "Quiero una demo por favor", null))
                .andExpect(status().isBadRequest());
        contacto(ip, body("Ana", "ana@ejemplo.test", null, null, "corto", null))
                .andExpect(status().isBadRequest());
        contacto(ip, body("Ana", "ana@ejemplo.test", null, null, "x".repeat(2001), null))
                .andExpect(status().isBadRequest());
        contacto(ip, body("Ana", "ana@ejemplo.test", "llamame", null, "Quiero una demo por favor", null))
                .andExpect(status().isBadRequest());
        contacto(ip, body("A".repeat(101), "ana@ejemplo.test", null, null, "Quiero una demo por favor", null))
                .andExpect(status().isBadRequest());

        Thread.sleep(500);
        assertThat(greenMail.getReceivedMessages()).isEmpty();
    }

    @Test
    @DisplayName("Contacto: honeypot completo → 200 igual y no manda nada")
    void contactoHoneypot() throws Exception {
        String remitente = usar("bot_" + UUID.randomUUID().toString().substring(0, 8) + "@ejemplo.test");
        contacto(ipUnica(), body("Bot", remitente, null, null, "Compre seguidores baratos ya mismo", "https://spam.test"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value(ContactoController.MENSAJE_OK));
        Thread.sleep(500);
        // Solo los emails de ESTE contacto: otros tests del mismo contexto pueden dejar envíos
        // asíncronos que llegan a GreenMail justo ahora (antes esto era intermitente).
        assertThat(Arrays.stream(greenMail.getReceivedMessages())
                .filter(m -> destinatario(m).equalsIgnoreCase(remitente)
                        || com.icegreen.greenmail.util.GreenMailUtil.getWholeMessage(m).contains("Compre seguidores")))
                .isEmpty();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE destinatario = ?",
                Integer.class, remitente)).isZero();
    }

    @Test
    @DisplayName("Contacto: rate limit por IP y por email → 429")
    void contactoRateLimit() throws Exception {
        // Por IP (máx. 3): emails distintos desde la misma IP.
        String ip = ipUnica();
        for (int i = 0; i < 3; i++) {
            String r = usar("ip" + i + "_" + UUID.randomUUID().toString().substring(0, 6) + "@ejemplo.test");
            contacto(ip, body("Ana", r, null, null, "Quiero una demo por favor", null)).andExpect(status().isOk());
        }
        contacto(ip, body("Ana", usar("ip9_" + UUID.randomUUID().toString().substring(0, 6) + "@ejemplo.test"),
                null, null, "Quiero una demo por favor", null))
                .andExpect(status().isTooManyRequests());

        // Por email (máx. 2): mismo email desde IPs distintas.
        String mismo = usar("mismo_" + UUID.randomUUID().toString().substring(0, 6) + "@ejemplo.test");
        contacto(ipUnica(), body("Ana", mismo, null, null, "Quiero una demo por favor", null)).andExpect(status().isOk());
        contacto(ipUnica(), body("Ana", mismo, null, null, "Quiero una demo por favor", null)).andExpect(status().isOk());
        contacto(ipUnica(), body("Ana", mismo.toUpperCase(), null, null, "Quiero una demo por favor", null))
                .andExpect(status().isTooManyRequests());

        Thread.sleep(500);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE destinatario = ?",
                Integer.class, mismo)).isEqualTo(2);
    }

    // ==================== helpers ====================

    private String usar(String email) {
        emailsUsados.add(email);
        return email;
    }

    /**
     * Emails recibidos dirigidos a los destinatarios de ESTE test (local, ADMIN, COCINA). Espera
     * hasta 10 s a que lleguen al menos {@code esperados} y después medio segundo más, para que
     * un email de más (un dedupe que no funcionó) también aparezca. Ignora lo que otros tests
     * hayan dejado caer en GreenMail.
     */
    private MimeMessage[] mios(int esperados) throws InterruptedException {
        List<String> propios = List.of(emailLocal, emailAdmin, emailCocina);
        long limite = System.currentTimeMillis() + 10_000;
        while (filtrar(propios).length < esperados && System.currentTimeMillis() < limite) {
            Thread.sleep(100);
        }
        assertThat(filtrar(propios).length)
                .as("emails recibidos para %s", propios)
                .isGreaterThanOrEqualTo(esperados);
        Thread.sleep(500);
        return filtrar(propios);
    }

    private static MimeMessage[] filtrar(List<String> propios) {
        return Arrays.stream(greenMail.getReceivedMessages())
                .filter(m -> propios.contains(destinatario(m)))
                .toArray(MimeMessage[]::new);
    }

    /** Espera (hasta 15 s) a que el executor de mails no tenga envíos en curso ni en cola. */
    private void esperarColaDeMails() throws InterruptedException {
        if (!(mailExecutor instanceof ThreadPoolTaskExecutor pool)) {
            Thread.sleep(500);
            return;
        }
        long limite = System.currentTimeMillis() + 15_000;
        while ((pool.getActiveCount() > 0 || !pool.getThreadPoolExecutor().getQueue().isEmpty())
                && System.currentTimeMillis() < limite) {
            Thread.sleep(100);
        }
    }

    /** Cantidad de emails registrados cuya dedupe_key cumple el patrón LIKE. */
    private int envios(String patron) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key LIKE ?", Integer.class, patron);
    }

    /** Crea la configuración del local (se borra en cascada con el local) con los resúmenes indicados. */
    private void configuracion(boolean diario, boolean semanal) {
        jdbc.update("""
                        INSERT INTO configuracion_local (local_id, hora_apertura, hora_cierre, hora_apertura_reservas,
                                                         hora_cierre_reservas, resumen_diario_activo, resumen_semanal_activo)
                        VALUES (?, TIME '19:00', TIME '23:00', TIME '19:00', TIME '23:00', ?, ?)
                        """, local.getId(), diario, semanal);
    }

    private void crearUsuario(String username, Rol rol, String email) {
        usuarioRepository.save(Usuario.builder()
                .username(username)
                .password(passwordEncoder.encode("clave-de-prueba-1"))
                .rol(rol)
                .local(local)
                .email(email)
                .build());
    }

    private NormalizedMessage mensaje(String texto) {
        return new NormalizedMessage(ChannelName.WHATSAPP, "5491155550000", "Cliente Secreto", texto,
                List.of(), "wamid.test-" + UUID.randomUUID(), null, null, Instant.now());
    }

    private Long producto(String nombre, String precio) {
        return jdbc.queryForObject(
                "INSERT INTO productos (local_id, nombre, precio, esta_agotado) VALUES (?, ?, ?, FALSE) RETURNING id",
                Long.class, local.getId(), nombre, new BigDecimal(precio));
    }

    private Long cliente() {
        String tel = "+54911" + (int) (10_000_000 + Math.random() * 89_999_999);
        telefonosClientes.add(tel);
        // V17: el cliente es del local (único por local + teléfono, ADR-015)
        return jdbc.queryForObject("INSERT INTO clientes (local_id, nombre, telefono) VALUES (?, ?, ?) RETURNING id",
                Long.class, local.getId(), "Cliente resumen", tel);
    }

    private void pedido(Long clienteId, String estado, String total, LocalDateTime hora, Map<Long, Integer> items) {
        Long pedidoId = jdbc.queryForObject("""
                        INSERT INTO pedidos (local_id, cliente_id, modalidad, estado, medio_pago, estado_pago,
                                             origen_pedido, total, hora_pedido, request_id)
                        VALUES (?, ?, 'RETIRAR', ?, 'EFECTIVO', 'PENDIENTE', 'LOCAL', ?, ?, ?)
                        RETURNING id
                        """, Long.class,
                local.getId(), clienteId, estado, new BigDecimal(total), Timestamp.valueOf(hora),
                "test-resumen-" + UUID.randomUUID());
        items.forEach((productoId, cantidad) -> jdbc.update(
                "INSERT INTO pedido_items (pedido_id, producto_id, cantidad) VALUES (?, ?, ?)",
                pedidoId, productoId, cantidad));
    }

    private ResultActions contacto(String ip, Map<String, Object> body) throws Exception {
        return mvc.perform(post("/api/public/contacto")
                .with(r -> {
                    r.setRemoteAddr(ip);
                    return r;
                })
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body)));
    }

    private static Map<String, Object> body(String nombre, String email, String telefono, String negocio,
                                            String mensaje, String sitioWeb) {
        Map<String, Object> b = new HashMap<>();
        b.put("nombre", nombre);
        b.put("email", email);
        b.put("telefono", telefono);
        b.put("negocio", negocio);
        b.put("mensaje", mensaje);
        b.put("sitioWeb", sitioWeb);
        return b;
    }

    private static String ipUnica() {
        return "10.9." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250 + 1);
    }

    private static List<String> destinatarios(MimeMessage[] mensajes) {
        return Arrays.stream(mensajes).map(EmailsP1IntegrationTest::destinatario).toList();
    }

    private static String destinatario(MimeMessage m) {
        try {
            return m.getAllRecipients()[0].toString();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Texto plano + HTML del mensaje, ya decodificados (recorre el multipart anidado). */
    private static String cuerpo(MimeMessage m) throws Exception {
        StringBuilder sb = new StringBuilder();
        juntarPartes(m.getContent(), sb);
        return sb.toString();
    }

    private static void juntarPartes(Object contenido, StringBuilder sb) throws Exception {
        if (contenido instanceof MimeMultipart mm) {
            for (int i = 0; i < mm.getCount(); i++) {
                juntarPartes(mm.getBodyPart(i).getContent(), sb);
            }
        } else if (contenido instanceof String texto) {
            sb.append(texto).append('\n');
        }
    }
}
