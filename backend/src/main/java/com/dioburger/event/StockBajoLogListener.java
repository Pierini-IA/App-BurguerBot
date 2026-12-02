package com.dioburger.event;

import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;

/**
 * Listener provisorio de {@link StockBajoEvent}: solo deja registro en el log.
 *
 * <p>Corre después del commit (si el pedido hace rollback, no hubo descuento y no se avisa).
 * La capa de emails lo reemplaza o agrega su propio listener con la misma fase.
 */
@Component
@Slf4j
public class StockBajoLogListener {

    @TransactionalEventListener(fallbackExecution = true)
    public void onStockBajo(StockBajoEvent event) {
        log.warn("Stock bajo en local {}: {} quedó en {} {} (mínimo {})",
                event.localId(), event.nombreIngrediente(), event.stockActual(),
                event.unidadMedida(), event.stockMinimo());
    }
}
