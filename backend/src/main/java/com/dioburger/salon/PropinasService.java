package com.dioburger.salon;

import com.dioburger.model.entity.Local;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Reporte de propinas del salón (ADR-023), a partir de {@code pagos_mesa}: una cuenta cobrada
 * es una mesa cobrada, con su total, su propina y el mozo que la abrió.
 */
@Service
@RequiredArgsConstructor
public class PropinasService {

    private static final BigDecimal CIEN = BigDecimal.valueOf(100);

    private final PagoMesaRepository pagoMesaRepository;

    /**
     * Respuesta de {@code GET /api/reportes/propinas}.
     *
     * @param mesasCobradas       cuentas cobradas en el rango
     * @param mesasConPropina     de esas, las que dejaron propina
     * @param porcentajePromedio  promedio del % de propina sobre el total de la cuenta, contando
     *                            solo las mesas que dejaron propina (un decimal)
     * @param porMozo             lo mismo por mozo, de más propina a menos; {@code mozo} null =
     *                            cuentas cobradas antes de que se guardara el mozo
     */
    public record ReportePropinas(LocalDate desde, LocalDate hasta, BigDecimal totalPropinas, BigDecimal facturado,
                                  int mesasCobradas, int mesasConPropina, BigDecimal porcentajePromedio,
                                  List<PropinasMozo> porMozo) {
    }

    public record PropinasMozo(String mozo, BigDecimal totalPropinas, BigDecimal facturado, int mesasCobradas,
                               int mesasConPropina, BigDecimal porcentajePromedio) {
    }

    /** Una cuenta cobrada, armada con sus filas de {@code pagos_mesa}. */
    private record Cuenta(String mozo, BigDecimal total, BigDecimal propina) {
    }

    /**
     * Propinas de las cuentas cerradas entre {@code desde} y {@code hasta} inclusive (días de
     * Argentina, como el resto de los reportes).
     *
     * @throws IllegalArgumentException faltan las fechas o {@code desde} es posterior a {@code hasta} (400)
     */
    @Transactional(readOnly = true)
    public ReportePropinas reporte(Local local, LocalDate desde, LocalDate hasta) {
        if (desde == null || hasta == null) {
            throw new IllegalArgumentException("Indicá desde y hasta");
        }
        if (desde.isAfter(hasta)) {
            throw new IllegalArgumentException("La fecha desde no puede ser posterior a hasta");
        }
        List<PagoMesa> pagos = pagoMesaRepository
                .findByLocalAndCerradaEnGreaterThanEqualAndCerradaEnLessThanOrderByCerradaEnAscIdAsc(
                        local, desde.atStartOfDay(), hasta.plusDays(1).atStartOfDay());

        Map<String, Cuenta> cuentas = new LinkedHashMap<>();
        for (PagoMesa pago : pagos) {
            BigDecimal propina = pago.getPropina() != null ? pago.getPropina() : BigDecimal.ZERO;
            cuentas.merge(pago.getCuenta(),
                    new Cuenta(pago.getMozo(), pago.getTotalCuenta(), propina),
                    (a, b) -> new Cuenta(a.mozo() != null ? a.mozo() : b.mozo(), a.total(), a.propina().add(b.propina())));
        }

        Map<String, List<Cuenta>> porMozo = new LinkedHashMap<>();
        for (Cuenta cuenta : cuentas.values()) {
            porMozo.computeIfAbsent(cuenta.mozo(), k -> new ArrayList<>()).add(cuenta);
        }
        List<PropinasMozo> filas = porMozo.entrySet().stream()
                .map(e -> resumen(e.getKey(), e.getValue()))
                .sorted(Comparator.comparing(PropinasMozo::totalPropinas).reversed()
                        .thenComparing(PropinasMozo::mozo, Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)))
                .toList();

        PropinasMozo total = resumen(null, new ArrayList<>(cuentas.values()));
        return new ReportePropinas(desde, hasta, total.totalPropinas(), total.facturado(), total.mesasCobradas(),
                total.mesasConPropina(), total.porcentajePromedio(), filas);
    }

    private static PropinasMozo resumen(String mozo, List<Cuenta> cuentas) {
        BigDecimal propinas = BigDecimal.ZERO;
        BigDecimal facturado = BigDecimal.ZERO;
        BigDecimal sumaPorcentajes = BigDecimal.ZERO;
        int conPropina = 0;
        int conPorcentaje = 0;
        for (Cuenta cuenta : cuentas) {
            BigDecimal total = Objects.requireNonNullElse(cuenta.total(), BigDecimal.ZERO);
            facturado = facturado.add(total);
            propinas = propinas.add(cuenta.propina());
            if (cuenta.propina().signum() > 0) {
                conPropina++;
                if (total.signum() > 0) {
                    sumaPorcentajes = sumaPorcentajes.add(cuenta.propina().multiply(CIEN).divide(total, 4, RoundingMode.HALF_UP));
                    conPorcentaje++;
                }
            }
        }
        BigDecimal promedio = conPorcentaje == 0
                ? BigDecimal.ZERO.setScale(1)
                : sumaPorcentajes.divide(BigDecimal.valueOf(conPorcentaje), 1, RoundingMode.HALF_UP);
        return new PropinasMozo(mozo, propinas, facturado, cuentas.size(), conPropina, promedio);
    }
}
