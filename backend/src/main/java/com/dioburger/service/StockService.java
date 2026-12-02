package com.dioburger.service;

import com.dioburger.event.StockBajoEvent;
import com.dioburger.exception.NotFoundException;
import com.dioburger.exception.StockInsuficienteException;
import com.dioburger.model.entity.*;
import com.dioburger.repository.IngredienteRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.repository.RecetaRepository;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * Servicio para gestionar el stock de ingredientes y la disponibilidad de productos.
 * Implementa la lógica de negocio para verificar stock, descontar ingredientes
 * y actualizar el estado de disponibilidad de los productos.
 *
 * <p><b>Concurrencia (ADR-008).</b> Descontar y restaurar stock bloquean las filas de los
 * ingredientes involucrados con {@code SELECT ... FOR UPDATE} (orden por id, sin deadlocks) y
 * recién entonces validan y modifican. Dos pedidos simultáneos sobre el último stock se
 * serializan: el segundo ve el stock ya descontado y recibe {@link StockInsuficienteException}.
 *
 * @author Dio Burger Team
 * @version 2.0
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class StockService {

    private final RecetaRepository recetaRepository;
    private final IngredienteRepository ingredienteRepository;
    private final ProductoRepository productoRepository;
    private final EntityManager entityManager;
    private final ApplicationEventPublisher eventPublisher;

    /** Un producto y cuántas unidades se descuentan o restauran. */
    private record Linea(Producto producto, Integer cantidad) {
    }

    /**
     * Unidades que se informan como disponibles de un producto simple (sin receta) prendido: no
     * tiene tope de stock, pero el menú y el bot esperan un número (ADR-015).
     */
    public static final int CANTIDAD_PRODUCTO_SIMPLE = 99;

    /**
     * Verifica si hay stock suficiente para preparar un producto.
     * Itera sobre todas las recetas del producto y verifica que cada
     * ingrediente tenga stock >= cantidadRequerida.
     *
     * <p><b>Producto simple (sin receta, ADR-015):</b> está disponible siempre que su
     * interruptor de disponibilidad esté prendido ({@code estaAgotado = false}); no depende ni
     * descuenta stock. Por eso recalcular la disponibilidad no le pisa el interruptor.
     *
     * @param producto Producto a verificar
     * @return true si hay stock suficiente, false si algún ingrediente está agotado
     */
    public boolean verificarDisponibilidad(Producto producto) {
        List<Receta> recetas = recetaRepository.findByProducto(producto);

        if (recetas.isEmpty()) {
            return simpleDisponible(producto);
        }

        for (Receta receta : recetas) {
            Ingrediente ingrediente = receta.getIngrediente();
            BigDecimal stockActual = ingrediente.getStockActual();
            BigDecimal cantidadRequerida = receta.getCantidadRequerida();

            if (stockActual.compareTo(cantidadRequerida) < 0) {
                log.info("Ingrediente {} insuficiente para producto {}: requerido={}, actual={}",
                        ingrediente.getNombre(), producto.getNombre(),
                        cantidadRequerida, stockActual);
                return false;
            }
        }

        return true;
    }

    /**
     * Descuenta el stock de ingredientes para una lista de items de pedido.
     * Valida la suficiencia de TODOS los ingredientes (sumando lo que piden todos los items)
     * antes de modificar ninguno: si algo falta, lanza la excepción sin tocar el stock.
     *
     * @param items Lista de items del pedido
     * @throws StockInsuficienteException si no hay stock suficiente para algún ingrediente
     */
    @Transactional
    public void descontarStock(List<PedidoItem> items) {
        descontar(items.stream().map(i -> new Linea(i.getProducto(), i.getCantidad())).toList());
        log.info("Stock descontado exitosamente para {} items", items.size());
    }

    /**
     * Descuenta stock para una cantidad específica de un producto.
     * Valida suficiencia antes de descontar.
     *
     * @param producto Producto cuyo stock se va a descontar
     * @param cantidad Cantidad de unidades
     * @throws StockInsuficienteException si no alcanza el stock de algún ingrediente
     */
    @Transactional
    public void descontarStock(Producto producto, Integer cantidad) {
        descontar(List.of(new Linea(producto, cantidad)));
    }

    /**
     * Restaura stock para una cantidad específica de un producto.
     * Se usa al cancelar o modificar pedidos. También bloquea las filas, para no perder
     * un descuento concurrente (lost update).
     *
     * @param producto Producto cuyo stock se va a restaurar
     * @param cantidad Cantidad de unidades a restaurar
     */
    @Transactional
    public void restaurarStock(Producto producto, Integer cantidad) {
        log.info("Restaurando stock para {} x{}", producto.getNombre(), cantidad);

        Map<Long, BigDecimal> aRestaurar = calcularConsumo(List.of(new Linea(producto, cantidad)));
        if (!aRestaurar.isEmpty()) {
            Map<Long, Ingrediente> bloqueados = bloquear(aRestaurar.keySet());
            aRestaurar.forEach((id, cantidadTotal) -> {
                Ingrediente ingrediente = bloqueados.get(id);
                BigDecimal stockAnterior = ingrediente.getStockActual();
                ingrediente.setStockActual(stockAnterior.add(cantidadTotal));
                log.info("Stock restaurado para {}: {} -> {} {}", ingrediente.getNombre(),
                        stockAnterior, ingrediente.getStockActual(), ingrediente.getUnidadMedida());
            });
            ingredienteRepository.saveAll(bloqueados.values());
        }

        // Actualizar disponibilidad del producto
        actualizarDisponibilidadProducto(producto);
    }

    /**
     * Actualiza el estado 'estaAgotado' de todos los productos de un local
     * basándose en la disponibilidad real de stock de ingredientes.
     * Este método se debe llamar después de cada operación que modifique el stock.
     *
     * @param local Local cuyos productos se van a actualizar
     */
    @Transactional
    public void actualizarDisponibilidadProductos(Local local) {
        List<Producto> productos = productoRepository.findByLocal(local);

        log.info("Actualizando disponibilidad de {} productos del local {}",
                productos.size(), local.getNombre());

        int productosAgotados = 0;

        for (Producto producto : productos) {
            boolean disponible = verificarDisponibilidad(producto);
            boolean estadoAnterior = producto.getEstaAgotado();

            producto.setEstaAgotado(!disponible);
            productoRepository.save(producto);

            if (!disponible) {
                productosAgotados++;
            }

            if (estadoAnterior != !disponible) {
                log.info("Estado de {} cambiado: agotado={}", producto.getNombre(), !disponible);
            }
        }

        log.info("Actualización completada: {} productos disponibles, {} agotados",
                productos.size() - productosAgotados, productosAgotados);
    }

    /**
     * Verifica si hay stock suficiente para N unidades de un producto.
     * Es una consulta sin lock: sirve para rechazar temprano, pero la garantía real la da
     * {@link #descontarStock(Producto, Integer)}, que vuelve a validar con las filas bloqueadas.
     *
     * @param producto Producto a verificar
     * @param cantidad Cantidad de unidades
     * @return true si hay stock suficiente, false si no
     */
    public boolean verificarStock(Producto producto, Integer cantidad) {
        List<Receta> recetas = recetaRepository.findByProducto(producto);

        if (recetas.isEmpty()) {
            // Producto simple: sin tope de stock, solo el interruptor (ADR-015)
            return simpleDisponible(producto);
        }

        for (Receta receta : recetas) {
            Ingrediente ingrediente = receta.getIngrediente();
            BigDecimal stockActual = ingrediente.getStockActual();
            BigDecimal cantidadRequerida = receta.getCantidadRequerida().multiply(BigDecimal.valueOf(cantidad));

            if (stockActual.compareTo(cantidadRequerida) < 0) {
                log.info("Ingrediente {} insuficiente para {} x{}: requerido={}, actual={}",
                        ingrediente.getNombre(), producto.getNombre(), cantidad,
                        cantidadRequerida, stockActual);
                return false;
            }
        }

        return true;
    }

    /**
     * Actualiza la disponibilidad de un producto específico.
     *
     * @param producto Producto a actualizar
     */
    @Transactional
    public void actualizarDisponibilidadProducto(Producto producto) {
        boolean disponible = verificarDisponibilidad(producto);
        producto.setEstaAgotado(!disponible);
        productoRepository.save(producto);

        log.info("Disponibilidad actualizada para {}: agotado={}",
                producto.getNombre(), !disponible);
    }

    /**
     * Calcula cuántas unidades de un producto se pueden preparar con el stock actual.
     * Retorna la cantidad máxima basándose en el ingrediente más limitante.
     *
     * @param producto Producto a calcular
     * @return Cantidad máxima de unidades que se pueden preparar
     */
    // readOnly: recorre la receta y toca `ingrediente`, que es un proxy lazy. El
    // agente de IA llama a esto desde el hilo del buffer de mensajes, donde no hay
    // sesión de Hibernate abierta: sin transacción propia salta LazyInitializationException.
    @Transactional(readOnly = true)
    public int calcularCantidadMaximaDisponible(Producto producto) {
        List<Receta> recetas = recetaRepository.findByProducto(producto);

        if (recetas.isEmpty()) {
            // Producto simple: sin tope de stock (ADR-015); 0 solo si está apagado
            return simpleDisponible(producto) ? CANTIDAD_PRODUCTO_SIMPLE : 0;
        }

        int cantidadMaxima = Integer.MAX_VALUE;

        for (Receta receta : recetas) {
            Ingrediente ingrediente = receta.getIngrediente();
            BigDecimal stockDisponible = ingrediente.getStockActual();
            BigDecimal cantidadRequerida = receta.getCantidadRequerida();

            if (cantidadRequerida.compareTo(BigDecimal.ZERO) <= 0) {
                // Si no requiere cantidad, no limita la producción
                continue;
            }

            // Calcular cuántas unidades se pueden hacer con este ingrediente
            int unidadesPosibles = stockDisponible.divide(cantidadRequerida, 0, RoundingMode.DOWN).intValue();

            // El ingrediente más limitante determina la cantidad máxima
            cantidadMaxima = Math.min(cantidadMaxima, unidadesPosibles);
        }

        // Si ningún ingrediente limita, retornar 0 para seguridad
        return cantidadMaxima == Integer.MAX_VALUE ? 0 : cantidadMaxima;
    }

    // ==================== internos ====================

    /**
     * Disponibilidad de un producto simple (sin receta): su interruptor. {@code estaAgotado}
     * null cuenta como prendido (default de la entidad).
     */
    private boolean simpleDisponible(Producto producto) {
        return !Boolean.TRUE.equals(producto.getEstaAgotado());
    }

    /**
     * Núcleo del descuento: bloquea, valida todo y recién después descuenta.
     */
    private void descontar(List<Linea> lineas) {
        Map<Long, BigDecimal> consumo = calcularConsumo(lineas);
        if (consumo.isEmpty()) {
            return; // productos sin receta o cantidades en 0: nada que descontar
        }

        Map<Long, Ingrediente> bloqueados = bloquear(consumo.keySet());

        // 1) Validar suficiencia de todos los ingredientes antes de modificar ninguno.
        consumo.forEach((id, requerido) -> {
            Ingrediente ingrediente = bloqueados.get(id);
            if (ingrediente.getStockActual().compareTo(requerido) < 0) {
                String mensaje = String.format(
                        "Stock insuficiente para %s: requerido=%.2f %s, disponible=%.2f %s",
                        ingrediente.getNombre(),
                        requerido, ingrediente.getUnidadMedida(),
                        ingrediente.getStockActual(), ingrediente.getUnidadMedida());
                log.warn(mensaje);
                throw new StockInsuficienteException(mensaje);
            }
        });

        // 2) Descontar y avisar si alguno cruzó su mínimo.
        consumo.forEach((id, requerido) -> {
            Ingrediente ingrediente = bloqueados.get(id);
            BigDecimal stockAnterior = ingrediente.getStockActual();
            BigDecimal nuevoStock = stockAnterior.subtract(requerido);
            ingrediente.setStockActual(nuevoStock);

            log.info("Stock actualizado para {}: {} -> {} {}", ingrediente.getNombre(),
                    stockAnterior, nuevoStock, ingrediente.getUnidadMedida());

            publicarSiCruzoMinimo(ingrediente, stockAnterior, nuevoStock);
        });

        ingredienteRepository.saveAll(bloqueados.values());
    }

    /**
     * Suma, por ingrediente, lo que consumen todas las líneas según sus recetas.
     * Orden por id de ingrediente (el mismo orden en que se toman los locks).
     */
    private Map<Long, BigDecimal> calcularConsumo(List<Linea> lineas) {
        Map<Long, BigDecimal> consumo = new TreeMap<>();
        for (Linea linea : lineas) {
            Integer cantidad = linea.cantidad();
            if (cantidad == null || cantidad < 0) {
                throw new IllegalArgumentException("Cantidad inválida para "
                        + linea.producto().getNombre() + ": " + cantidad);
            }
            if (cantidad == 0) {
                continue;
            }
            for (Receta receta : recetaRepository.findByProducto(linea.producto())) {
                BigDecimal total = receta.getCantidadRequerida().multiply(BigDecimal.valueOf(cantidad));
                // getId() de un proxy lazy no inicializa la entidad.
                consumo.merge(receta.getIngrediente().getId(), total, BigDecimal::add);
            }
        }
        return consumo;
    }

    /**
     * Toma el lock de escritura de los ingredientes (orden por id) y devuelve su estado real.
     *
     * <p>{@code flush} primero: si esta misma transacción ya modificó stock (por ejemplo,
     * modificar un pedido restaura y después descuenta), esos cambios tienen que estar en la base
     * antes de releer. {@code refresh} después: si la entidad ya estaba en el contexto de
     * persistencia, la query con lock devuelve la instancia cacheada con el stock viejo; el
     * refresh la pisa con lo que hay en la fila bloqueada.
     */
    private Map<Long, Ingrediente> bloquear(Set<Long> ids) {
        entityManager.flush();
        List<Ingrediente> ingredientes = ingredienteRepository.findAllByIdForUpdate(ids);
        ingredientes.forEach(entityManager::refresh);

        Map<Long, Ingrediente> porId = ingredientes.stream()
                .collect(Collectors.toMap(Ingrediente::getId, Function.identity()));
        for (Long id : ids) {
            if (!porId.containsKey(id)) {
                throw new NotFoundException("Ingrediente no encontrado con ID: " + id);
            }
        }
        return porId;
    }

    /**
     * Publica {@link StockBajoEvent} solo en el cruce: antes estaba por encima del mínimo y
     * ahora quedó en o por debajo. Así un ingrediente ya bajo no genera un aviso por pedido.
     */
    private void publicarSiCruzoMinimo(Ingrediente ingrediente, BigDecimal anterior, BigDecimal nuevo) {
        BigDecimal minimo = ingrediente.getStockMinimo();
        if (minimo == null) {
            return;
        }
        if (anterior.compareTo(minimo) > 0 && nuevo.compareTo(minimo) <= 0) {
            Long localId = ingrediente.getLocal() != null ? ingrediente.getLocal().getId() : null;
            eventPublisher.publishEvent(new StockBajoEvent(localId, ingrediente.getId(),
                    ingrediente.getNombre(), nuevo, minimo, ingrediente.getUnidadMedida()));
        }
    }
}
