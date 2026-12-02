package com.dioburger.estados;

import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionPhase;
import org.springframework.transaction.event.TransactionalEventListener;

import java.util.concurrent.Executor;

/**
 * Manda el aviso al cliente cuando un pedido cambia de estado (ADR-017): después del commit
 * (si el cambio se revierte, no se avisa nada) y en segundo plano, en el pool de Meta, para que
 * la llamada a Graph API no demore la respuesta del panel. Cualquier error queda en el log y en
 * el inbox como FALLIDO; el cambio de estado ya está guardado.
 */
@Component
@Slf4j
public class AvisoEstadoListener {

    private final AvisoClienteService avisoClienteService;
    private final Executor executor;

    public AvisoEstadoListener(AvisoClienteService avisoClienteService,
                               @Qualifier("metaTaskExecutor") Executor executor) {
        this.avisoClienteService = avisoClienteService;
        this.executor = executor;
    }

    @TransactionalEventListener(phase = TransactionPhase.AFTER_COMMIT)
    public void alCambiarEstado(PedidoEstadoCambiadoEvent evento) {
        try {
            executor.execute(() -> {
                try {
                    avisoClienteService.avisar(evento.pedidoId(), evento.hacia());
                } catch (Exception e) {
                    log.warn("⚠️ No se pudo avisar al cliente el cambio de estado del pedido {}: {}",
                            evento.pedidoId(), e.getMessage());
                }
            });
        } catch (Exception e) {
            log.warn("⚠️ No se pudo encolar el aviso del pedido {}: {}", evento.pedidoId(), e.getMessage());
        }
    }
}
