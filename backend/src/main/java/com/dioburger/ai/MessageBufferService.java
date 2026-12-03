package com.dioburger.ai;

import com.dioburger.channels.NormalizedMessage;
import com.dioburger.model.entity.Local;
import jakarta.annotation.PreDestroy;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/**
 * Agrupa mensajes seguidos de un chat privado (WhatsApp, Instagram, Messenger) del mismo cliente (típico cuando alguien
 * escribe su pedido en varios mensajes cortos) antes de invocar al agente de IA,
 * para no generar una respuesta fragmentada por cada mensaje individual.
 *
 * <p>Ventana deslizante con tope: cada mensaje nuevo reinicia una espera corta
 * ({@code app.bot.buffer.espera-ms}); si el cliente sigue escribiendo sin pausa, el grupo se
 * entrega igual cuando pasa el tope ({@code app.bot.buffer.maximo-ms}) desde el primer mensaje.
 * Así la respuesta sale a los pocos segundos del último mensaje y nunca queda esperando
 * indefinidamente.
 *
 * Best-effort: no garantiza orden estricto bajo carrera extrema, pero es más
 * que suficiente para el volumen de un local de comida.
 *
 * @author Dio Burger Team
 * @version 1.1.0
 */
@Service
@Slf4j
public class MessageBufferService {

    private final long esperaMs;
    private final long maximoMs;

    private final ScheduledExecutorService scheduler = Executors.newScheduledThreadPool(2, runnable -> {
        Thread thread = new Thread(runnable, "meta-buffer-scheduler");
        thread.setDaemon(true);
        return thread;
    });

    private final ConcurrentHashMap<String, BufferEntry> buffers = new ConcurrentHashMap<>();

    public MessageBufferService(@Value("${app.bot.buffer.espera-ms:2000}") long esperaMs,
                                @Value("${app.bot.buffer.maximo-ms:8000}") long maximoMs) {
        this.esperaMs = Math.max(0, esperaMs);
        this.maximoMs = Math.max(0, maximoMs);
    }

    public void buffer(Local local, NormalizedMessage message, Consumer<NormalizedMessage> onFlush) {
        String key = local.getTelefono() + "::" + message.channel() + "::" + message.senderId();

        buffers.compute(key, (k, existing) -> {
            long ahora = System.nanoTime();
            // Si el flush anterior ya arrancó (cancel falla), este mensaje abre un grupo nuevo.
            boolean agrupa = existing != null && existing.future.cancel(false);
            NormalizedMessage merged = agrupa ? existing.message.merge(message) : message;
            long inicio = agrupa ? existing.inicioNanos : ahora;
            long demora = demoraHastaEntregar(esperaMs, maximoMs,
                    TimeUnit.NANOSECONDS.toMillis(ahora - inicio));
            ScheduledFuture<?> future = scheduler.schedule(() -> {
                // Solo se saca la entrada si sigue siendo la de este grupo: si mientras tanto
                // llegó otro mensaje y abrió un grupo nuevo, ese no se pisa.
                buffers.computeIfPresent(k, (kk, actual) -> actual.message == merged ? null : actual);
                try {
                    onFlush.accept(merged);
                } catch (Exception e) {
                    log.error("❌ Error procesando mensaje agrupado de {}: {}", merged.senderId(), e.getMessage(), e);
                }
            }, demora, TimeUnit.MILLISECONDS);
            return new BufferEntry(merged, inicio, future);
        });
    }

    /**
     * Cuánto esperar antes de entregar el grupo: la espera corta, salvo que el tope desde el
     * primer mensaje del grupo esté más cerca. {@code maximoMs <= 0} desactiva el tope.
     *
     * @param transcurridoMs tiempo desde el primer mensaje del grupo
     */
    static long demoraHastaEntregar(long esperaMs, long maximoMs, long transcurridoMs) {
        if (maximoMs <= 0) {
            return esperaMs;
        }
        return Math.max(0, Math.min(esperaMs, maximoMs - transcurridoMs));
    }

    @PreDestroy
    public void shutdown() {
        scheduler.shutdownNow();
    }

    private record BufferEntry(NormalizedMessage message, long inicioNanos, ScheduledFuture<?> future) {
    }
}
