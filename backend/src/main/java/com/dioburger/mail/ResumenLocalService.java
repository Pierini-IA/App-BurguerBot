package com.dioburger.mail;

import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Ingrediente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.Feature;
import com.dioburger.repository.IngredienteRepository;
import com.dioburger.repository.LocalRepository;
import com.dioburger.service.PlanService;
import com.dioburger.service.ReportesService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Arma los números del resumen diario/semanal de un local (ADR-014) con la misma definición de
 * ingresos que el dashboard y los reportes ({@link ReportesService#ESTADOS_CON_INGRESO}).
 *
 * <p>Corre en una transacción de solo lectura (los items de los pedidos son lazy) y devuelve
 * datos planos: el email se encola afuera, porque un INSERT en una transacción read-only falla.
 */
@Service
@RequiredArgsConstructor
public class ResumenLocalService {

    static final int TOP_PRODUCTOS = 5;

    private final LocalRepository localRepository;
    private final IngredienteRepository ingredienteRepository;
    private final ReportesService reportesService;
    private final PlanService planService;
    private final DestinatariosLocal destinatarios;

    /**
     * Ids de los locales que reciben el resumen: plan activo, el resumen prendido en su
     * configuración ({@code resumenDiarioActivo} / {@code resumenSemanalActivo}, ADR-015; sin
     * configuración cuenta como prendido) y, para el semanal, la feature de reportes avanzados (el
     * semanal es un reporte avanzado: mismo gating que {@code /api/reportes}).
     */
    @Transactional(readOnly = true)
    public List<Long> localesHabilitados(boolean semanal) {
        return localRepository.findAll().stream()
                .filter(planService::isPlanActivo)
                .filter(l -> resumenActivo(l, semanal))
                .filter(l -> !semanal || planService.tieneAccesoFeature(l, Feature.REPORTES_AVANZADOS))
                .map(Local::getId)
                .sorted()
                .toList();
    }

    /** Si el local tiene prendido el resumen diario o el semanal (default: prendido). */
    static boolean resumenActivo(Local local, boolean semanal) {
        ConfiguracionLocal config = local.getConfiguracion();
        if (config == null) {
            return true;
        }
        Boolean activo = semanal ? config.getResumenSemanalActivo() : config.getResumenDiarioActivo();
        return !Boolean.FALSE.equals(activo);
    }

    /** Resumen de un local entre dos días inclusive (hora argentina). Vacío si el local no existe. */
    @Transactional(readOnly = true)
    public Optional<ResumenLocal> armar(Long localId, LocalDate desde, LocalDate hasta) {
        return armar(localId, desde, hasta, false);
    }

    /**
     * Igual que {@link #armar(Long, LocalDate, LocalDate)}; con {@code omitirSinPedidos} devuelve
     * vacío si el período no tuvo ningún pedido (en cualquier estado). El resumen diario lo usa:
     * un día sin pedidos no se manda (ADR-015).
     */
    @Transactional(readOnly = true)
    public Optional<ResumenLocal> armar(Long localId, LocalDate desde, LocalDate hasta, boolean omitirSinPedidos) {
        Optional<Local> encontrado = localRepository.findById(localId);
        if (encontrado.isEmpty()) {
            return Optional.empty();
        }
        Local local = encontrado.get();
        List<Pedido> pedidos = reportesService.pedidosDelPeriodo(local, desde, hasta);
        if (omitirSinPedidos && pedidos.isEmpty()) {
            return Optional.empty();
        }
        List<Pedido> conIngreso = pedidos.stream().filter(ReportesService::cuentaComoIngreso).toList();

        BigDecimal ingresos = ReportesService.sumarIngresos(pedidos);
        long cantidad = conIngreso.size();
        BigDecimal ticket = cantidad > 0
                ? ingresos.divide(BigDecimal.valueOf(cantidad), 2, RoundingMode.HALF_UP)
                : BigDecimal.ZERO;
        long cancelados = pedidos.stream().filter(p -> p.getEstado() == EstadoPedido.CANCELADO).count();

        Map<String, Long> unidades = new LinkedHashMap<>();
        conIngreso.stream()
                .flatMap(p -> p.getItems().stream())
                .filter(i -> i.getProducto() != null && i.getCantidad() != null)
                .forEach(i -> unidades.merge(i.getProducto().getNombre(), (long) i.getCantidad(), Long::sum));
        List<ResumenLocal.ProductoVendido> top = unidades.entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed()
                        .thenComparing(Map.Entry.<String, Long>comparingByKey()))
                .limit(TOP_PRODUCTOS)
                .map(e -> new ResumenLocal.ProductoVendido(e.getKey(), e.getValue()))
                .toList();

        List<ResumenLocal.IngredienteBajo> stockBajo = ingredienteRepository.findByLocal(local).stream()
                .filter(ResumenLocalService::estaBajo)
                .sorted(Comparator.comparing(Ingrediente::getNombre))
                .map(i -> new ResumenLocal.IngredienteBajo(i.getNombre(), i.getStockActual(), i.getStockMinimo(),
                        i.getUnidadMedida()))
                .toList();

        return Optional.of(new ResumenLocal(local.getId(), local.getNombre(), desde, hasta, cantidad, ingresos,
                ticket, cancelados, top, stockBajo, destinatarios.localYAdmins(local)));
    }

    private static boolean estaBajo(Ingrediente i) {
        return i.getStockMinimo() != null && i.getStockActual() != null
                && i.getStockActual().compareTo(i.getStockMinimo()) <= 0;
    }
}
