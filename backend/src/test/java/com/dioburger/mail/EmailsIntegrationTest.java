package com.dioburger.mail;

import com.dioburger.model.entity.PasswordResetToken;
import com.dioburger.model.entity.Usuario;
import com.dioburger.model.enums.Rol;
import com.dioburger.repository.PasswordResetTokenRepository;
import com.dioburger.repository.UsuarioRepository;
import com.dioburger.security.CustomUserDetailsService;
import com.dioburger.security.JwtTokenProvider;
import com.dioburger.service.PasswordResetService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.icegreen.greenmail.configuration.GreenMailConfiguration;
import com.icegreen.greenmail.junit5.GreenMailExtension;
import com.icegreen.greenmail.util.ServerSetupTest;
import jakarta.mail.internet.MimeMessage;
import jakarta.mail.internet.MimeMultipart;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.SpyBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.reset;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Capa L11 — emails P0 (ADR-011) contra un SMTP real embebido (GreenMail) y Postgres real.
 *
 * <p>Sin {@code @Transactional}: el envío sale después del commit y en otro hilo, así que cada
 * test confirma sus datos y los borra en {@link #limpiar()}.
 */
@SpringBootTest
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "app.mail.smtp.host=127.0.0.1",
        "app.mail.smtp.port=3025",
        "app.mail.from=Platto <no-reply@platto.test>",
        "app.front-url=https://panel.platto.test/",
        "app.mail.reintento.max-intentos=3"
})
@DisplayName("L11 — Emails transaccionales")
class EmailsIntegrationTest {

    @RegisterExtension
    static GreenMailExtension greenMail = new GreenMailExtension(ServerSetupTest.SMTP)
            .withConfiguration(GreenMailConfiguration.aConfig().withDisabledAuthentication())
            .withPerMethodLifecycle(true);

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JwtTokenProvider jwt;
    @Autowired CustomUserDetailsService userDetailsService;
    @Autowired UsuarioRepository usuarioRepository;
    @Autowired PasswordResetTokenRepository tokenRepository;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired EmailService emailService;
    @Autowired JdbcTemplate jdbc;
    @SpyBean EmailTransport transport;

    private final List<String> usernamesCreados = new ArrayList<>();
    private final List<String> emailsUsados = new ArrayList<>();

    @AfterEach
    void limpiar() {
        reset(transport);
        for (String email : emailsUsados) {
            jdbc.update("DELETE FROM email_envios WHERE destinatario = ?", email);
        }
        for (String username : usernamesCreados) {
            usuarioRepository.findByUsername(username).ifPresent(usuarioRepository::delete);
        }
    }

    // ---------- helpers ----------

    private String unico(String prefijo) {
        return prefijo + UUID.randomUUID().toString().substring(0, 8);
    }

    private String emailUnico() {
        String email = unico("persona_") + "@ejemplo.test";
        emailsUsados.add(email);
        return email;
    }

    private Usuario crearUsuarioConEmail(String email) {
        String username = unico("u_");
        usernamesCreados.add(username);
        return usuarioRepository.save(Usuario.builder()
                .username(username)
                .password(passwordEncoder.encode("vieja-clave-123"))
                .rol(Rol.ROLE_SUPERADMIN)
                .email(email)
                .build());
    }

    private String tokenSuperadmin() {
        return "Bearer " + jwt.generateToken(userDetailsService.loadUserByUsername("superadmin"));
    }

    private MockHttpServletRequestBuilder desdeIp(MockHttpServletRequestBuilder req, String ip) {
        return req.with(r -> {
            r.setRemoteAddr(ip);
            return r;
        });
    }

    private String ipUnica() {
        return "10.0." + (int) (Math.random() * 250) + "." + (int) (Math.random() * 250 + 1);
    }

    /** Texto plano + HTML del mensaje, ya decodificados (recorre el multipart anidado). */
    private static String cuerpoHtml(MimeMessage m) throws Exception {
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

    private static String extraerToken(String cuerpo) {
        Matcher m = Pattern.compile("restablecer\\?token=([A-Za-z0-9_-]{20,})").matcher(cuerpo);
        assertThat(m.find()).as("el email trae el link con el token").isTrue();
        return m.group(1);
    }

    // ---------- bienvenida ----------

    @Test
    @DisplayName("Crear usuario con email por API manda la bienvenida con la marca y sin la contraseña")
    void bienvenidaAlCrearUsuario() throws Exception {
        String email = emailUnico();
        String username = unico("nuevo_");
        usernamesCreados.add(username);

        mvc.perform(post("/api/superadmin/usuarios")
                        .header("Authorization", tokenSuperadmin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", username,
                                "password", "clave-secreta-99",
                                "rol", "ROLE_ADMIN",
                                "telefonoLocal", "+5491187654321",
                                "email", email.toUpperCase()))))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.email").value(email));

        assertThat(greenMail.waitForIncomingEmail(10_000, 1)).isTrue();
        MimeMessage[] recibidos = greenMail.getReceivedMessages();
        assertThat(recibidos).hasSize(1);
        MimeMessage m = recibidos[0];
        assertThat(m.getAllRecipients()[0].toString()).isEqualTo(email);
        assertThat(m.getFrom()[0].toString()).contains("no-reply@platto.test");
        assertThat(m.getSubject()).isEqualTo("Tu cuenta en Platto está lista");
        String cuerpo = cuerpoHtml(m);
        assertThat(cuerpo).contains(username).contains("Platto").contains("panel.platto.test/login");
        assertThat(cuerpo).doesNotContain("clave-secreta-99");

        Long id = usuarioRepository.findByUsername(username).orElseThrow().getId();
        EmailEnvio envio = esperarEstado("bienvenida-usuario:" + id, EstadoEmail.ENVIADO);
        assertThat(envio.getTipo()).isEqualTo(TipoEmail.BIENVENIDA_USUARIO);
        assertThat(envio.getIntentos()).isEqualTo(1);
    }

    @Test
    @DisplayName("Crear usuario sin email no manda nada; email repetido → 400")
    void usuarioSinEmailYEmailRepetido() throws Exception {
        String username = unico("sinmail_");
        usernamesCreados.add(username);
        mvc.perform(post("/api/superadmin/usuarios")
                        .header("Authorization", tokenSuperadmin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", username, "password", "clave-secreta-99",
                                "rol", "ROLE_COCINA", "telefonoLocal", "+5491187654321"))))
                .andExpect(status().isCreated());

        String email = emailUnico();
        crearUsuarioConEmail(email);
        String otro = unico("dup_");
        usernamesCreados.add(otro);
        mvc.perform(post("/api/superadmin/usuarios")
                        .header("Authorization", tokenSuperadmin())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of(
                                "username", otro, "password", "clave-secreta-99",
                                "rol", "ROLE_COCINA", "telefonoLocal", "+5491187654321",
                                "email", email.toUpperCase()))))
                .andExpect(status().isBadRequest());

        Thread.sleep(500);
        assertThat(greenMail.getReceivedMessages()).isEmpty();
    }

    // ---------- recuperar / restablecer ----------

    @Test
    @DisplayName("Recuperar con email inexistente responde 200 igual y no manda nada")
    void recuperarEmailInexistente() throws Exception {
        String email = emailUnico();
        String respuestaInexistente = mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        Thread.sleep(1000);
        assertThat(greenMail.getReceivedMessages()).isEmpty();
        assertThat(jdbc.queryForObject(
                "SELECT COUNT(*) FROM email_envios WHERE destinatario = ?", Integer.class, email)).isZero();

        // Misma respuesta que para un email que sí existe.
        String existente = emailUnico();
        crearUsuarioConEmail(existente);
        String respuestaExistente = mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + existente + "\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(respuestaExistente).isEqualTo(respuestaInexistente);
    }

    @Test
    @DisplayName("Flujo completo: recuperar → email con link → restablecer → login con la nueva")
    void flujoCompletoDeReset() throws Exception {
        String email = emailUnico();
        Usuario u = crearUsuarioConEmail(email);

        mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"" + email.toUpperCase() + "\"}"))
                .andExpect(status().isOk());

        assertThat(greenMail.waitForIncomingEmail(10_000, 1)).isTrue();
        MimeMessage m = greenMail.getReceivedMessages()[0];
        assertThat(m.getSubject()).isEqualTo("Restablecé tu contraseña de Platto");
        String cuerpo = cuerpoHtml(m);
        assertThat(cuerpo).contains("https://panel.platto.test/restablecer?token=");
        String token = extraerToken(cuerpo);

        // En la base solo está el hash, y el email sensible no guarda el cuerpo.
        PasswordResetToken guardado = tokenRepository.findByTokenHash(PasswordResetService.hash(token)).orElseThrow();
        assertThat(guardado.getTokenHash()).isNotEqualTo(token).hasSize(64);
        assertThat(guardado.getExpiraEn()).isBetween(LocalDateTime.now().plusMinutes(28), LocalDateTime.now().plusMinutes(31));
        EmailEnvio envio = esperarEstado("reset-password:" + guardado.getId(), EstadoEmail.ENVIADO);
        assertThat(envio.getCuerpoHtml()).isNull();
        assertThat(envio.getCuerpoTexto()).isNull();
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM password_reset_tokens WHERE token_hash = ?",
                Integer.class, token)).isZero();

        mvc.perform(desdeIp(post("/api/auth/restablecer"), ipUnica())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("token", token, "password", "nueva-clave-456"))))
                .andExpect(status().isOk());

        assertThat(passwordEncoder.matches("nueva-clave-456",
                usuarioRepository.findById(u.getId()).orElseThrow().getPassword())).isTrue();

        mvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("username", u.getUsername(), "password", "nueva-clave-456"))))
                .andExpect(status().isOk());
    }

    @Test
    @DisplayName("Token reutilizado, vencido, inventado o reemplazado por uno nuevo → 400 y la contraseña no cambia")
    void tokenReutilizadoOVencido() throws Exception {
        String email = emailUnico();
        Usuario u = crearUsuarioConEmail(email);

        mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isOk());
        assertThat(greenMail.waitForIncomingEmail(10_000, 1)).isTrue();
        String token = extraerToken(cuerpoHtml(greenMail.getReceivedMessages()[0]));

        // Primer uso: OK. Segundo uso: 400.
        restablecer(token, "primera-clave-111").andExpect(status().isOk());
        restablecer(token, "segunda-clave-222").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(PasswordResetService.MENSAJE_TOKEN_INVALIDO));
        assertThat(passwordEncoder.matches("primera-clave-111",
                usuarioRepository.findById(u.getId()).orElseThrow().getPassword())).isTrue();

        // Vencido: se fuerza la expiración en la base.
        mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isOk());
        assertThat(greenMail.waitForIncomingEmail(10_000, 2)).isTrue();
        String vencido = extraerToken(cuerpoHtml(greenMail.getReceivedMessages()[1]));
        jdbc.update("UPDATE password_reset_tokens SET expira_en = ? WHERE token_hash = ?",
                LocalDateTime.now().minusMinutes(1), PasswordResetService.hash(vencido));
        restablecer(vencido, "tercera-clave-333").andExpect(status().isBadRequest());

        // Pedir uno nuevo invalida el anterior sin usar.
        mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isOk());
        assertThat(greenMail.waitForIncomingEmail(10_000, 3)).isTrue();
        String viejo = extraerToken(cuerpoHtml(greenMail.getReceivedMessages()[2]));
        mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isOk());
        assertThat(greenMail.waitForIncomingEmail(10_000, 4)).isTrue();
        restablecer(viejo, "cuarta-clave-444").andExpect(status().isBadRequest());

        // Inventado
        restablecer("token-que-no-existe-en-ningun-lado", "quinta-clave-555").andExpect(status().isBadRequest());

        assertThat(passwordEncoder.matches("primera-clave-111",
                usuarioRepository.findById(u.getId()).orElseThrow().getPassword())).isTrue();
    }

    @Test
    @DisplayName("Recuperar tiene rate limit por email e IP → 429, igual exista o no la cuenta")
    void rateLimitRecuperar() throws Exception {
        String ip = ipUnica();
        String email = emailUnico();
        for (int i = 0; i < 3; i++) {
            mvc.perform(desdeIp(post("/api/auth/recuperar"), ip)
                    .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"))
                    .andExpect(status().isOk());
        }
        mvc.perform(desdeIp(post("/api/auth/recuperar"), ip)
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isTooManyRequests());
        // Otra IP no queda bloqueada.
        mvc.perform(desdeIp(post("/api/auth/recuperar"), ipUnica())
                .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"" + email + "\"}"))
                .andExpect(status().isOk());
    }

    // ---------- dedupe y reintento ----------

    @Test
    @DisplayName("Dedupe: la misma dedupe_key no se manda dos veces")
    void dedupe() throws Exception {
        String email = emailUnico();
        String clave = "test-dedupe:" + UUID.randomUUID();
        EmailContenido c = PlantillaEmail.builder("Prueba dedupe").titulo("Hola").parrafo("Uno").build();

        assertThat(emailService.encolar(new EmailService.Solicitud(email, TipoEmail.BIENVENIDA_USUARIO, clave, c, true))).isTrue();
        assertThat(emailService.encolar(new EmailService.Solicitud(email, TipoEmail.BIENVENIDA_USUARIO, clave, c, true))).isFalse();

        assertThat(greenMail.waitForIncomingEmail(10_000, 1)).isTrue();
        Thread.sleep(500);
        assertThat(greenMail.getReceivedMessages()).hasSize(1);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM email_envios WHERE dedupe_key = ?", Integer.class, clave))
                .isEqualTo(1);
    }

    @Test
    @DisplayName("Reintento: un FALLIDO se reenvía en la pasada programada; tope de intentos respetado")
    void reintentoDeFallido() throws Exception {
        String email = emailUnico();
        String clave = "test-reintento:" + UUID.randomUUID();
        EmailContenido c = PlantillaEmail.builder("Prueba reintento").titulo("Hola").parrafo("Reintento").build();

        doThrow(new jakarta.mail.MessagingException("SMTP caído")).when(transport)
                .enviar(anyString(), anyString(), anyString(), anyString());
        emailService.encolar(new EmailService.Solicitud(email, TipoEmail.BIENVENIDA_USUARIO, clave, c, true));

        EmailEnvio fallido = esperarEstado(clave, EstadoEmail.FALLIDO);
        assertThat(fallido.getIntentos()).isEqualTo(1);
        assertThat(fallido.getUltimoError()).contains("SMTP caído");
        assertThat(greenMail.getReceivedMessages()).isEmpty();

        // El SMTP vuelve: la pasada de reintento lo manda.
        reset(transport);
        emailService.reintentarPendientes();
        assertThat(greenMail.waitForIncomingEmail(10_000, 1)).isTrue();
        EmailEnvio enviado = emailService.buscar(clave).orElseThrow();
        assertThat(enviado.getEstado()).isEqualTo(EstadoEmail.ENVIADO);
        assertThat(enviado.getIntentos()).isEqualTo(2);
        assertThat(enviado.getUltimoError()).isNull();

        // Un ENVIADO no se vuelve a mandar.
        emailService.reintentarPendientes();
        Thread.sleep(300);
        assertThat(greenMail.getReceivedMessages()).hasSize(1);

        // Tope: con max-intentos=3, un FALLIDO con 3 intentos ya no se toca.
        String clave2 = "test-tope:" + UUID.randomUUID();
        doThrow(new jakarta.mail.MessagingException("SMTP caído")).when(transport)
                .enviar(anyString(), anyString(), anyString(), anyString());
        emailService.encolar(new EmailService.Solicitud(email, TipoEmail.BIENVENIDA_USUARIO, clave2, c, true));
        esperarEstado(clave2, EstadoEmail.FALLIDO);
        emailService.reintentarPendientes();
        emailService.reintentarPendientes();
        assertThat(emailService.buscar(clave2).orElseThrow().getIntentos()).isEqualTo(3);
        emailService.reintentarPendientes();
        assertThat(emailService.buscar(clave2).orElseThrow().getIntentos()).isEqualTo(3);
        assertThat(emailService.buscar(clave2).orElseThrow().getEstado()).isEqualTo(EstadoEmail.FALLIDO);
    }

    @Test
    @DisplayName("Un email sensible que falla no se reintenta (no guarda el cuerpo)")
    void sensibleNoSeReintenta() throws Exception {
        String email = emailUnico();
        String clave = "test-sensible:" + UUID.randomUUID();
        EmailContenido c = PlantillaEmail.builder("Secreto").parrafo("token=abc").build();
        doThrow(new jakarta.mail.MessagingException("SMTP caído")).when(transport)
                .enviar(anyString(), anyString(), anyString(), anyString());
        emailService.encolar(new EmailService.Solicitud(email, TipoEmail.RECUPERAR_PASSWORD, clave, c, false));
        esperarEstado(clave, EstadoEmail.FALLIDO);

        reset(transport);
        emailService.reintentarPendientes();
        Thread.sleep(300);
        assertThat(greenMail.getReceivedMessages()).isEmpty();
        assertThat(emailService.buscar(clave).orElseThrow().getIntentos()).isEqualTo(1);
    }

    // ---------- helpers de espera ----------

    private org.springframework.test.web.servlet.ResultActions restablecer(String token, String password) throws Exception {
        return mvc.perform(desdeIp(post("/api/auth/restablecer"), ipUnica())
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", password))));
    }

    private EmailEnvio esperarEstado(String dedupeKey, EstadoEmail estado) throws InterruptedException {
        long limite = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < limite) {
            var e = emailService.buscar(dedupeKey);
            if (e.isPresent() && e.get().getEstado() == estado) {
                return e.get();
            }
            Thread.sleep(100);
        }
        throw new AssertionError("El email " + dedupeKey + " no llegó a " + estado);
    }

}
