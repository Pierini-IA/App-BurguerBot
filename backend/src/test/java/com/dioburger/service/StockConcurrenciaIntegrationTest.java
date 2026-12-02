package com.dioburger.service;

import com.dioburger.exception.StockInsuficienteException;
import com.dioburger.model.dto.CancelarPedidoDTO;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.*;
import com.dioburger.repository.*;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Capa L4 — stock bajo concurrencia, contra Postgres real (Testcontainers). ADR-008.
 *
 * <p><b>Sin {@code @Transactional}</b> a propósito: cada hilo tiene que abrir y commitear su propia
 * transacción para que los locks de fila ({@code SELECT ... FOR UPDATE}) compitan de verdad.
 * Cada test crea su ingrediente/producto/receta en el local demo de Palermo y los borra en
 * {@link #limpiar()}.
 */
@SpringBootTest
class StockConcurrenciaIntegrationTest {

    static final String TEL_PALERMO = "+5491187654321";

    @Autowired StockService stockService;
    @Autowired PedidoService pedidoService;
    @Autowired TransactionTemplate tx;
    @Autowired LocalRepository localRepository;
    @Autowired IngredienteRepository ingredienteRepository;
    @Autowired ProductoRepository productoRepository;
    @Autowired RecetaRepository recetaRepository;
    @Autowired PedidoRepository pedidoRepository;
    @Autowired ClienteRepository clienteRepository;

    Local palermo;
    Ingrediente ingrediente;
    Producto producto;
    final List<Long> pedidosCreados = new ArrayList<>();
    final List<Long> clientesCreados = new ArrayList<>();

    @BeforeEach
    void crearProductoConReceta() {
        palermo = localRepository.findByTelefono(TEL_PALERMO).orElseThrow();
        ingrediente = ingredienteRepository.save(Ingrediente.builder()
                .local(palermo).nombre("Medallón concurrencia " + UUID.randomUUID())
                .stockActual(BigDecimal.ONE).unidadMedida(UnidadMedida.UNIDAD).build());
        producto = productoRepository.save(Producto.builder()
                .local(palermo).nombre("Burger concurrencia " + UUID.randomUUID())
                .precio(new BigDecimal("1000")).build());
        recetaRepository.save(Receta.builder()
                .producto(producto).ingrediente(ingrediente).cantidadRequerida(BigDecimal.ONE).build());
    }

    @AfterEach
    void limpiar() {
        tx.executeWithoutResult(s -> {
            pedidosCreados.forEach(pedidoRepository::deleteById);
            clientesCreados.forEach(clienteRepository::deleteById);
            recetaRepository.deleteAll(recetaRepository.findByProducto(producto));
            productoRepository.deleteById(producto.getId());
            ingredienteRepository.deleteById(ingrediente.getId());
        });
    }

    BigDecimal stockEnBase() {
        return ingredienteRepository.findById(ingrediente.getId()).orElseThrow().getStockActual();
    }

    void setStock(String valor) {
        tx.executeWithoutResult(s -> {
            Ingrediente i = ingredienteRepository.findById(ingrediente.getId()).orElseThrow();
            i.setStockActual(new BigDecimal(valor));
        });
    }

    @Test
    @DisplayName("Dos pedidos simultáneos sobre la última unidad: uno pasa, el otro falla, stock 0")
    void dosHilosSobreElUltimoStock() throws Exception {
        // El primero que toma el lock retiene la transacción abierta un rato: el segundo queda
        // bloqueado en el SELECT ... FOR UPDATE y, cuando entra, ya ve el stock en 0.
        // Sin el lock los dos leerían 1 y ambos "descontarían" (lost update).
        CountDownLatch largada = new CountDownLatch(1);
        AtomicInteger exitos = new AtomicInteger();
        AtomicInteger rechazos = new AtomicInteger();
        List<Throwable> inesperados = new CopyOnWriteArrayList<>();

        Runnable pedido = () -> {
            try {
                largada.await();
                tx.executeWithoutResult(s -> {
                    stockService.descontarStock(producto, 1);
                    dormir(300);
                });
                exitos.incrementAndGet();
            } catch (StockInsuficienteException e) {
                rechazos.incrementAndGet();
            } catch (Throwable t) {
                inesperados.add(t);
            }
        };

        ExecutorService pool = Executors.newFixedThreadPool(2);
        Future<?> f1 = pool.submit(pedido);
        Future<?> f2 = pool.submit(pedido);
        largada.countDown();
        f1.get(30, TimeUnit.SECONDS);
        f2.get(30, TimeUnit.SECONDS);
        pool.shutdown();

        assertThat(inesperados).isEmpty();
        assertThat(exitos.get()).isEqualTo(1);
        assertThat(rechazos.get()).isEqualTo(1);
        assertThat(stockEnBase()).isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("Diez pedidos simultáneos con stock 3: exactamente 3 pasan y el stock nunca queda negativo")
    void muchosHilosNuncaDejanStockNegativo() throws Exception {
        setStock("3");
        int hilos = 10;
        CountDownLatch largada = new CountDownLatch(1);
        AtomicInteger exitos = new AtomicInteger();
        AtomicInteger rechazos = new AtomicInteger();
        List<Throwable> inesperados = new CopyOnWriteArrayList<>();

        ExecutorService pool = Executors.newFixedThreadPool(hilos);
        List<Future<?>> futuros = new ArrayList<>();
        for (int i = 0; i < hilos; i++) {
            futuros.add(pool.submit(() -> {
                try {
                    largada.await();
                    stockService.descontarStock(producto, 1);
                    exitos.incrementAndGet();
                } catch (StockInsuficienteException e) {
                    rechazos.incrementAndGet();
                } catch (Throwable t) {
                    inesperados.add(t);
                }
            }));
        }
        largada.countDown();
        for (Future<?> f : futuros) {
            f.get(30, TimeUnit.SECONDS);
        }
        pool.shutdown();

        assertThat(inesperados).isEmpty();
        assertThat(exitos.get()).isEqualTo(3);
        assertThat(rechazos.get()).isEqualTo(7);
        assertThat(stockEnBase()).isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("Restaurar y descontar en la misma transacción (modificar pedido) ve el stock restaurado")
    void restaurarYDescontarEnLaMismaTransaccion() {
        setStock("0");

        tx.executeWithoutResult(s -> {
            stockService.restaurarStock(producto, 1);   // 0 -> 1 (sin flush todavía)
            stockService.descontarStock(producto, 1);   // tiene que ver el 1, no el 0 de la base
        });

        assertThat(stockEnBase()).isEqualByComparingTo("0");
    }

    @Test
    @DisplayName("Cancelar un pedido restaura el stock de sus ingredientes")
    void cancelarPedidoRestauraStock() {
        // Pedido de 1 unidad ya descontado: stock 1 -> 0
        stockService.descontarStock(producto, 1);
        assertThat(stockEnBase()).isEqualByComparingTo("0");

        Long pedidoId = tx.execute(s -> {
            Cliente cliente = clienteRepository.save(Cliente.builder().local(palermo)
                    .nombre("Cliente stock").telefono("+54911" + System.nanoTime() % 100_000_000).build());
            clientesCreados.add(cliente.getId());
            Pedido pedido = Pedido.builder()
                    .local(palermo).cliente(cliente)
                    .modalidad(Modalidad.RETIRAR).medioPago(MedioPago.EFECTIVO)
                    .origenPedido(OrigenPedido.LOCAL).total(new BigDecimal("1000"))
                    // En el futuro: cualquier anticipación mínima de cancelación se cumple.
                    .horaPedido(LocalDateTime.now().plusDays(2))
                    .requestId(UUID.randomUUID().toString())
                    .build();
            pedido.getItems().add(PedidoItem.builder().pedido(pedido).producto(producto).cantidad(1).build());
            return pedidoRepository.save(pedido).getId();
        });
        pedidosCreados.add(pedidoId);

        CancelarPedidoDTO dto = new CancelarPedidoDTO();
        dto.setRequestId(UUID.randomUUID().toString());
        pedidoService.cancelarPedido(pedidoId, dto, TEL_PALERMO);

        assertThat(stockEnBase()).isEqualByComparingTo("1");
        assertThat(productoRepository.findById(producto.getId()).orElseThrow().getEstaAgotado()).isFalse();
    }

    static void dormir(long ms) {
        try {
            Thread.sleep(ms);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
