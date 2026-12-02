package com.dioburger.mail;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.Executor;

/**
 * Envío de emails transaccionales con registro, dedupe y reintento (ADR-011).
 *
 * <h2>API</h2>
 * <ul>
 *   <li>{@link #encolar(Solicitud)}: registra el email en {@code email_envios} y lo manda
 *       en segundo plano. Si ya existe un registro con la misma {@code dedupeKey}, no hace
 *       nada y devuelve {@code false}. Si se llama dentro de una transacción, el registro
 *       forma parte de ella y el envío sale <b>después del commit</b> (si la transacción
 *       hace rollback, no sale nada).</li>
 *   <li>{@link #reintentarPendientes()}: lo corre un {@code @Scheduled}; reenvía los FALLIDO
 *       (y PENDIENTE colgados) que guardan cuerpo y no llegaron al tope de intentos.</li>
 * </ul>
 *
 * <p>Los emails con datos sensibles ({@code reintentable = false}, por ejemplo el link de
 * recuperar contraseña) no guardan el cuerpo en la base y por lo tanto no se reintentan.
 */
@Service
@Slf4j
public class EmailService {

    /**
     * Pedido de envío.
     *
     * @param destinatario dirección de destino
     * @param tipo         tipo (queda registrado para auditoría)
     * @param dedupeKey    clave lógica única: el mismo valor nunca se manda dos veces
     *                     (por ejemplo {@code "bienvenida-usuario:42"})
     * @param contenido    asunto + HTML + texto (ver {@link PlantillaEmail})
     * @param reintentable si es {@code false}, el cuerpo no se persiste y no hay reintento
     */
    public record Solicitud(String destinatario, TipoEmail tipo, String dedupeKey,
                            EmailContenido contenido, boolean reintentable) {
        public Solicitud {
            Objects.requireNonNull(destinatario, "destinatario");
            Objects.requireNonNull(tipo, "tipo");
            Objects.requireNonNull(dedupeKey, "dedupeKey");
            Objects.requireNonNull(contenido, "contenido");
        }
    }

    private final EmailEnvioRepository repository;
    private final JdbcTemplate jdbc;
    private final EmailTransport transport;
    private final Executor executor;
    private final int maxIntentos;
    private final Clock clock;

    public EmailService(EmailEnvioRepository repository,
                        JdbcTemplate jdbc,
                        EmailTransport transport,
                        @Qualifier("mailTaskExecutor") Executor executor,
                        @Value("${app.mail.reintento.max-intentos:5}") int maxIntentos) {
        this.repository = repository;
        this.jdbc = jdbc;
        this.transport = transport;
        this.executor = executor;
        this.maxIntentos = maxIntentos;
        this.clock = Clock.systemDefaultZone();
    }

    /**
     * Registra y manda (en segundo plano) un email.
     *
     * @return {@code true} si se registró; {@code false} si ya existía esa {@code dedupeKey}
     */
    public boolean encolar(Solicitud s) {
        String destinatario = s.destinatario().trim().toLowerCase(Locale.ROOT);
        EmailContenido c = s.contenido();
        LocalDateTime ahora = LocalDateTime.now(clock);

        List<Long> ids = jdbc.queryForList("""
                        INSERT INTO email_envios
                            (destinatario, tipo, asunto, dedupe_key, estado, intentos,
                             cuerpo_html, cuerpo_texto, creado_en, actualizado_en)
                        VALUES (?, ?, ?, ?, 'PENDIENTE', 0, ?, ?, ?, ?)
                        ON CONFLICT (dedupe_key) DO NOTHING
                        RETURNING id
                        """, Long.class,
                destinatario, s.tipo().name(), truncar(c.asunto(), 255), s.dedupeKey(),
                s.reintentable() ? c.html() : null, s.reintentable() ? c.texto() : null,
                Timestamp.valueOf(ahora), Timestamp.valueOf(ahora));

        if (ids.isEmpty()) {
            log.info("📧 Email {} ya registrado (dedupe '{}'): no se manda de nuevo", s.tipo(), s.dedupeKey());
            return false;
        }
        Long id = ids.get(0);
        Runnable envio = () -> executor.execute(() -> intentar(id, destinatario, c));

        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    envio.run();
                }
            });
        } else {
            envio.run();
        }
        return true;
    }

    /**
     * Reintenta los FALLIDO (y los PENDIENTE de hace más de 10 minutos) que guardan cuerpo,
     * hasta {@code app.mail.reintento.max-intentos}. Corre en el hilo del scheduler, de a uno.
     *
     * @return cuántos se enviaron bien en esta pasada
     */
    @Scheduled(initialDelayString = "${app.mail.reintento.intervalo-ms:300000}",
            fixedDelayString = "${app.mail.reintento.intervalo-ms:300000}")
    public int reintentarPendientes() {
        List<EmailEnvio> candidatos = repository.findParaReintentar(
                maxIntentos, LocalDateTime.now(clock).minusMinutes(10));
        int enviados = 0;
        for (EmailEnvio e : candidatos) {
            log.info("📧 Reintentando email {} #{} (intento {})", e.getTipo(), e.getId(), e.getIntentos() + 1);
            if (intentar(e.getId(), e.getDestinatario(),
                    new EmailContenido(e.getAsunto(), e.getCuerpoHtml(), e.getCuerpoTexto()))) {
                enviados++;
            }
        }
        return enviados;
    }

    /** Estado actual de un envío por su clave de dedupe (para tests y diagnóstico). */
    public Optional<EmailEnvio> buscar(String dedupeKey) {
        return repository.findByDedupeKey(dedupeKey);
    }

    private boolean intentar(Long id, String destinatario, EmailContenido c) {
        try {
            transport.enviar(destinatario, c.asunto(), c.html(), c.texto());
            jdbc.update("""
                    UPDATE email_envios
                    SET estado = 'ENVIADO', intentos = intentos + 1, ultimo_error = NULL,
                        enviado_en = ?, actualizado_en = ?
                    WHERE id = ?
                    """, ahora(), ahora(), id);
            log.info("📧 Email #{} enviado a {}", id, destinatario);
            return true;
        } catch (Exception ex) {
            String error = ex.getClass().getSimpleName() + ": " + ex.getMessage();
            log.warn("📧 Falló el envío del email #{} a {}: {}", id, destinatario, error);
            try {
                jdbc.update("""
                        UPDATE email_envios
                        SET estado = 'FALLIDO', intentos = intentos + 1, ultimo_error = ?, actualizado_en = ?
                        WHERE id = ?
                        """, truncar(error, 1000), ahora(), id);
            } catch (Exception dbEx) {
                log.error("📧 No se pudo registrar el fallo del email #{}: {}", id, dbEx.getMessage());
            }
            return false;
        }
    }

    private Timestamp ahora() {
        return Timestamp.valueOf(LocalDateTime.now(clock));
    }

    private static String truncar(String s, int max) {
        if (s == null) {
            return null;
        }
        return s.length() <= max ? s : s.substring(0, max);
    }
}
