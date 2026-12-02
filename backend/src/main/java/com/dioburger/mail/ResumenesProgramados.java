package com.dioburger.mail;

import com.dioburger.config.ZonaHoraria;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.temporal.TemporalAdjusters;
import java.util.List;
import java.util.Optional;

/**
 * Resúmenes por email (ADR-014), en hora argentina:
 * <ul>
 *   <li><b>Diario</b> ({@code app.mail.resumen.diario.cron}, 08:00): el día anterior, a todos
 *       los locales con plan activo. Si ese día no hubo pedidos no se manda (ADR-015).</li>
 *   <li><b>Semanal</b> ({@code app.mail.resumen.semanal.cron}, lunes 08:30): lunes a domingo de
 *       la semana anterior, solo a locales con {@code REPORTES_AVANZADOS} (PREMIUM). Se manda
 *       aunque no haya habido pedidos.</li>
 * </ul>
 * Cada local puede apagar cualquiera de los dos desde su configuración
 * ({@code resumenDiarioActivo} / {@code resumenSemanalActivo}, V18).
 * {@code app.mail.resumen.habilitado=false} los apaga sin tocar los cron (los tests lo usan).
 * El dedupe por (local, tipo, fecha) evita duplicados si el cron corre dos veces.
 *
 * <p>Este bean no es transaccional: los números se arman en {@link ResumenLocalService}
 * (lectura) y cada email se encola fuera de esa transacción.
 */
@Component
@Slf4j
public class ResumenesProgramados {

    private final ResumenLocalService resumenLocalService;
    private final EmailsTransaccionales emails;
    private final boolean habilitado;

    public ResumenesProgramados(ResumenLocalService resumenLocalService,
                                EmailsTransaccionales emails,
                                @Value("${app.mail.resumen.habilitado:true}") boolean habilitado) {
        this.resumenLocalService = resumenLocalService;
        this.emails = emails;
        this.habilitado = habilitado;
    }

    @Scheduled(cron = "${app.mail.resumen.diario.cron:0 0 8 * * *}", zone = "America/Argentina/Buenos_Aires")
    public void diarioProgramado() {
        if (!habilitado) {
            return;
        }
        enviarDiario(ZonaHoraria.hoy().minusDays(1));
    }

    @Scheduled(cron = "${app.mail.resumen.semanal.cron:0 30 8 * * MON}", zone = "America/Argentina/Buenos_Aires")
    public void semanalProgramado() {
        if (!habilitado) {
            return;
        }
        LocalDate lunesPasado = ZonaHoraria.hoy()
                .with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
                .minusWeeks(1);
        enviarSemanal(lunesPasado);
    }

    /**
     * Manda el resumen de un día a todos los locales con plan activo.
     *
     * @return cuántos emails se encolaron (los repetidos por dedupe no cuentan)
     */
    public int enviarDiario(LocalDate dia) {
        return enviar(false, dia, dia);
    }

    /**
     * Manda el resumen de la semana que empieza en {@code lunes} (lunes a domingo).
     *
     * @return cuántos emails se encolaron (los repetidos por dedupe no cuentan)
     */
    public int enviarSemanal(LocalDate lunes) {
        return enviar(true, lunes, lunes.plusDays(6));
    }

    private int enviar(boolean semanal, LocalDate desde, LocalDate hasta) {
        List<Long> locales;
        try {
            locales = resumenLocalService.localesHabilitados(semanal);
        } catch (Exception e) {
            log.error("📧 No se pudieron listar los locales para el resumen {}: {}",
                    semanal ? "semanal" : "diario", e.getMessage(), e);
            return 0;
        }
        int encolados = 0;
        for (Long localId : locales) {
            // Un local con problemas no corta el resto.
            try {
                // El diario de un día sin pedidos no se manda; el semanal sí (ADR-015).
                Optional<ResumenLocal> resumen = resumenLocalService.armar(localId, desde, hasta, !semanal);
                if (resumen.isEmpty()) {
                    continue;
                }
                for (DestinatariosLocal.Destinatario d : resumen.get().destinatarios()) {
                    if (emails.resumen(d, resumen.get(), semanal)) {
                        encolados++;
                    }
                }
            } catch (Exception e) {
                log.error("📧 Falló el resumen {} del local {}: {}",
                        semanal ? "semanal" : "diario", localId, e.getMessage(), e);
            }
        }
        log.info("📧 Resumen {} {} → {}: {} emails encolados en {} locales",
                semanal ? "semanal" : "diario", desde, hasta, encolados, locales.size());
        return encolados;
    }
}
