package com.dioburger.mail;

import com.dioburger.config.ZonaHoraria;
import com.dioburger.event.BotErrorEvent;
import com.dioburger.event.StockBajoEvent;
import com.dioburger.model.entity.Local;
import com.dioburger.repository.LocalRepository;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.Optional;

/**
 * Emails de aviso al local disparados por eventos de dominio (ADR-014): stock bajo y errores
 * del bot. El stock y el motor del bot no saben nada de emails: publican su evento y este
 * listener decide a quién y con qué dedupe.
 *
 * <p><b>Por qué una transacción nueva.</b> En la fase AFTER_COMMIT la transacción original ya
 * se confirmó, pero su conexión sigue atada al hilo: un INSERT ahí no se confirmaría nunca y la
 * sincronización "después del commit" de {@link EmailService} no se dispararía. Con
 * {@code REQUIRES_NEW} el registro en {@code email_envios} se confirma y el envío sale al
 * terminar. Se usa un {@link TransactionTemplate} (y no {@code @Transactional}) para que el
 * try/catch envuelva también el commit.
 *
 * <p>Nunca propaga excepciones: un problema con los emails no puede afectar al pedido ni a la
 * respuesta del bot.
 */
@Component
@Slf4j
public class AvisosLocalListener {

    private final LocalRepository localRepository;
    private final DestinatariosLocal destinatarios;
    private final EmailsTransaccionales emails;
    private final TransactionTemplate nuevaTransaccion;

    public AvisosLocalListener(LocalRepository localRepository,
                               DestinatariosLocal destinatarios,
                               EmailsTransaccionales emails,
                               PlatformTransactionManager transactionManager) {
        this.localRepository = localRepository;
        this.destinatarios = destinatarios;
        this.emails = emails;
        this.nuevaTransaccion = new TransactionTemplate(transactionManager);
        this.nuevaTransaccion.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    /**
     * Stock bajo: después del commit del descuento (si el pedido hace rollback no hubo descuento
     * y no se avisa). Va al email del local y a sus ADMIN, una vez por día por ingrediente.
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onStockBajo(StockBajoEvent event) {
        try {
            nuevaTransaccion.executeWithoutResult(status -> {
                Optional<Local> local = buscarLocal(event.localId());
                if (local.isEmpty()) {
                    return;
                }
                List<DestinatariosLocal.Destinatario> lista = destinatarios.localYAdmins(local.get());
                if (lista.isEmpty()) {
                    log.info("📧 Stock bajo en local {} sin destinatarios con email: no se avisa", event.localId());
                    return;
                }
                for (DestinatariosLocal.Destinatario d : lista) {
                    emails.stockBajo(d, local.get().getNombre(), event, ZonaHoraria.hoy());
                }
            });
        } catch (Exception e) {
            log.error("📧 No se pudo encolar el aviso de stock bajo (local {}, ingrediente {}): {}",
                    event.localId(), event.ingredienteId(), e.getMessage(), e);
        }
    }

    /**
     * Error del bot: se publica fuera de transacción (hilo del webhook), por eso
     * {@code fallbackExecution}. Va a los ADMIN del local con email y también al email del local
     * (ADR-015; sin repetir direcciones), una vez por hora por tipo de error.
     */
    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT, fallbackExecution = true)
    public void onBotError(BotErrorEvent event) {
        try {
            nuevaTransaccion.executeWithoutResult(status -> {
                Optional<Local> local = buscarLocal(event.localId());
                if (local.isEmpty()) {
                    return;
                }
                List<DestinatariosLocal.Destinatario> lista = destinatarios.erroresBot(local.get());
                if (lista.isEmpty()) {
                    log.info("📧 Error del bot en local {} sin destinatarios con email: no se avisa", event.localId());
                    return;
                }
                for (DestinatariosLocal.Destinatario d : lista) {
                    emails.errorBot(d, local.get().getNombre(), event);
                }
            });
        } catch (Exception e) {
            log.error("📧 No se pudo encolar el aviso de error del bot (local {}): {}",
                    event.localId(), e.getMessage(), e);
        }
    }

    private Optional<Local> buscarLocal(Long localId) {
        if (localId == null) {
            return Optional.empty();
        }
        return localRepository.findById(localId);
    }
}
