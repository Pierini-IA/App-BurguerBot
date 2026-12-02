package com.dioburger.service;

import com.dioburger.event.StockBajoEvent;
import com.dioburger.exception.StockInsuficienteException;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.UnidadMedida;
import com.dioburger.repository.IngredienteRepository;
import com.dioburger.repository.ProductoRepository;
import com.dioburger.repository.RecetaRepository;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/**
 * Tests unitarios para StockService.
 * Valida la lógica de verificación y descuento de stock.
 *
 * @author Dio Burger Team
 * @version 1.0.0
 */
@ExtendWith(MockitoExtension.class)
@DisplayName("StockService - Tests Unitarios")
class StockServiceTest {

    @Mock
    private RecetaRepository recetaRepository;

    @Mock
    private IngredienteRepository ingredienteRepository;

    @Mock
    private ProductoRepository productoRepository;

    @Mock
    private EntityManager entityManager;

    @Mock
    private ApplicationEventPublisher eventPublisher;

    @InjectMocks
    private StockService stockService;

    private Producto producto;
    private Ingrediente ingredientePan;
    private Ingrediente ingredienteCarne;
    private Ingrediente ingredienteQueso;
    private Receta recetaPan;
    private Receta recetaCarne;
    private Receta recetaQueso;

    @BeforeEach
    void setUp() {
        // Producto: Hamburguesa Clásica
        producto = new Producto();
        producto.setId(1L);
        producto.setNombre("Hamburguesa Clásica");

        // Ingrediente: Pan
        ingredientePan = new Ingrediente();
        ingredientePan.setId(1L);
        ingredientePan.setNombre("Pan");
        ingredientePan.setUnidadMedida(UnidadMedida.UNIDAD);
        ingredientePan.setStockActual(BigDecimal.valueOf(100));

        // Ingrediente: Carne (porciones de 150g cada una)
        ingredienteCarne = new Ingrediente();
        ingredienteCarne.setId(2L);
        ingredienteCarne.setNombre("Carne");
        ingredienteCarne.setUnidadMedida(UnidadMedida.PORCION);
        ingredienteCarne.setStockActual(BigDecimal.valueOf(50)); // 50 porciones

        // Ingrediente: Queso
        ingredienteQueso = new Ingrediente();
        ingredienteQueso.setId(3L);
        ingredienteQueso.setNombre("Queso");
        ingredienteQueso.setUnidadMedida(UnidadMedida.FETA);
        ingredienteQueso.setStockActual(BigDecimal.valueOf(100)); // 100 fetas

        // Receta: 2 panes por hamburguesa
        recetaPan = new Receta();
        recetaPan.setId(1L);
        recetaPan.setProducto(producto);
        recetaPan.setIngrediente(ingredientePan);
        recetaPan.setCantidadRequerida(BigDecimal.valueOf(2));

        // Receta: 1 porción de carne por hamburguesa
        recetaCarne = new Receta();
        recetaCarne.setId(2L);
        recetaCarne.setProducto(producto);
        recetaCarne.setIngrediente(ingredienteCarne);
        recetaCarne.setCantidadRequerida(BigDecimal.ONE);

        // Receta: 2 fetas de queso por hamburguesa
        recetaQueso = new Receta();
        recetaQueso.setId(3L);
        recetaQueso.setProducto(producto);
        recetaQueso.setIngrediente(ingredienteQueso);
        recetaQueso.setCantidadRequerida(BigDecimal.valueOf(2));
    }

    // ==================== TESTS - verificarDisponibilidad ====================

    @Test
    @DisplayName("verificarDisponibilidad - Producto simple (sin receta) prendido está disponible (ADR-015)")
    void verificarDisponibilidad_productoSimplePrendido_retornaTrue() {
        producto.setEstaAgotado(false);
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of());

        assertTrue(stockService.verificarDisponibilidad(producto));
        assertTrue(stockService.verificarStock(producto, 50));
        verify(ingredienteRepository, never()).findAllByIdForUpdate(any());
    }

    @Test
    @DisplayName("verificarDisponibilidad - Producto simple apagado no está disponible")
    void verificarDisponibilidad_productoSimpleApagado_retornaFalse() {
        producto.setEstaAgotado(true);
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of());

        assertFalse(stockService.verificarDisponibilidad(producto));
        assertFalse(stockService.verificarStock(producto, 1));
        assertEquals(0, stockService.calcularCantidadMaximaDisponible(producto));
    }

    @Test
    @DisplayName("actualizarDisponibilidadProductos - no le pisa el interruptor a un producto simple")
    void actualizarDisponibilidad_respetaInterruptorDeSimple() {
        Local local = Local.builder().id(1L).nombre("Local").build();
        Producto prendido = Producto.builder().id(7L).nombre("Coca 500").estaAgotado(false).build();
        Producto apagado = Producto.builder().id(8L).nombre("Agua").estaAgotado(true).build();
        when(productoRepository.findByLocal(local)).thenReturn(List.of(prendido, apagado));
        when(recetaRepository.findByProducto(any(Producto.class))).thenReturn(List.of());

        stockService.actualizarDisponibilidadProductos(local);

        assertFalse(prendido.getEstaAgotado());
        assertTrue(apagado.getEstaAgotado());
    }

    @Test
    @DisplayName("verificarDisponibilidad - Stock suficiente retorna true")
    void verificarDisponibilidad_stockSuficiente_retornaTrue() {
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));

        boolean disponible = stockService.verificarDisponibilidad(producto);

        assertTrue(disponible);
        verify(recetaRepository, times(1)).findByProducto(producto);
    }

    @Test
    @DisplayName("verificarDisponibilidad - Stock insuficiente de un ingrediente retorna false")
    void verificarDisponibilidad_stockInsuficiente_retornaFalse() {
        // Pan con stock insuficiente (solo 1 unidad, requiere 2)
        ingredientePan.setStockActual(BigDecimal.ONE);

        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));

        boolean disponible = stockService.verificarDisponibilidad(producto);

        assertFalse(disponible);
        verify(recetaRepository, times(1)).findByProducto(producto);
    }

    @Test
    @DisplayName("verificarDisponibilidad - Stock exacto retorna true")
    void verificarDisponibilidad_stockExacto_retornaTrue() {
        // Stock exacto: 2 panes, 1 porción carne, 2 fetas queso
        ingredientePan.setStockActual(BigDecimal.valueOf(2));
        ingredienteCarne.setStockActual(BigDecimal.ONE);
        ingredienteQueso.setStockActual(BigDecimal.valueOf(2));

        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));

        boolean disponible = stockService.verificarDisponibilidad(producto);

        assertTrue(disponible);
    }

    @Test
    @DisplayName("verificarDisponibilidad - Stock cero retorna false")
    void verificarDisponibilidad_stockCero_retornaFalse() {
        ingredienteQueso.setStockActual(BigDecimal.ZERO);

        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));

        boolean disponible = stockService.verificarDisponibilidad(producto);

        assertFalse(disponible);
    }

    @Test
    @DisplayName("verificarDisponibilidad - Múltiples ingredientes insuficientes retorna false")
    void verificarDisponibilidad_multipleIngredientesInsuficientes_retornaFalse() {
        ingredientePan.setStockActual(BigDecimal.ONE);
        ingredienteQueso.setStockActual(BigDecimal.valueOf(10));

        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));

        boolean disponible = stockService.verificarDisponibilidad(producto);

        assertFalse(disponible);
    }

    // ==================== TESTS - descontarStock ====================
    // El descuento bloquea las filas con IngredienteRepository.findAllByIdForUpdate (ADR-008).
    // Acá el repo es un mock que devuelve las mismas instancias; la concurrencia real se prueba
    // contra Postgres en StockConcurrenciaIntegrationTest.

    /** El "SELECT ... FOR UPDATE" mockeado devuelve los ingredientes pedidos, ordenados por id. */
    private void stubLock() {
        List<Ingrediente> todos = List.of(ingredientePan, ingredienteCarne, ingredienteQueso);
        when(ingredienteRepository.findAllByIdForUpdate(any())).thenAnswer(inv -> {
            Collection<Long> ids = inv.getArgument(0);
            return todos.stream().filter(i -> ids.contains(i.getId())).toList();
        });
    }

    private PedidoItem item(int cantidad) {
        PedidoItem item = new PedidoItem();
        item.setProducto(producto);
        item.setCantidad(cantidad);
        return item;
    }

    @Test
    @DisplayName("descontarStock - Descuenta correctamente el stock de un item")
    void descontarStock_unItem_descontaCorrectamente() {
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        stockService.descontarStock(List.of(item(1)));

        // 1 hamburguesa = 2 panes + 1 porción + 2 fetas
        assertEquals(BigDecimal.valueOf(98), ingredientePan.getStockActual());
        assertEquals(BigDecimal.valueOf(49), ingredienteCarne.getStockActual());
        assertEquals(BigDecimal.valueOf(98), ingredienteQueso.getStockActual());

        verify(entityManager).flush();
        verify(entityManager, times(3)).refresh(any(Ingrediente.class));
        verify(ingredienteRepository).saveAll(any());
    }

    @Test
    @DisplayName("descontarStock - Descuenta correctamente con cantidad mayor a 1")
    void descontarStock_cantidadMayor_descontaCorrectamente() {
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        stockService.descontarStock(List.of(item(5)));

        assertEquals(BigDecimal.valueOf(90), ingredientePan.getStockActual()); // 100 - (2*5)
        assertEquals(BigDecimal.valueOf(45), ingredienteCarne.getStockActual()); // 50 - (1*5)
        assertEquals(BigDecimal.valueOf(90), ingredienteQueso.getStockActual()); // 100 - (2*5)
    }

    @Test
    @DisplayName("descontarStock - Múltiples items se suman y se bloquea una sola vez")
    void descontarStock_multipleItems_descontaCorrectamente() {
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        stockService.descontarStock(List.of(item(2), item(3)));

        // Total: 5 hamburguesas (2+3) = 10 panes + 5 porciones + 10 fetas
        assertEquals(BigDecimal.valueOf(90), ingredientePan.getStockActual());
        assertEquals(BigDecimal.valueOf(45), ingredienteCarne.getStockActual());
        assertEquals(BigDecimal.valueOf(90), ingredienteQueso.getStockActual());

        verify(ingredienteRepository, times(1)).findAllByIdForUpdate(any());
    }

    @Test
    @DisplayName("descontarStock - Stock insuficiente lanza StockInsuficienteException y no toca nada")
    void descontarStock_stockInsuficiente_lanzaException() {
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        // Requiere 60 porciones de carne, solo hay 50
        assertThrows(StockInsuficienteException.class,
                () -> stockService.descontarStock(List.of(item(60))));

        assertEquals(BigDecimal.valueOf(100), ingredientePan.getStockActual());
        assertEquals(BigDecimal.valueOf(50), ingredienteCarne.getStockActual());
        assertEquals(BigDecimal.valueOf(100), ingredienteQueso.getStockActual());
        verify(ingredienteRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("descontarStock - Falta el último ingrediente: valida todo antes de descontar")
    void descontarStock_stockInsuficienteUltimoIngrediente_noDescuentaLosAnteriores() {
        ingredienteQueso.setStockActual(BigDecimal.ONE); // Solo 1 feta, requiere 2
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        assertThrows(StockInsuficienteException.class,
                () -> stockService.descontarStock(List.of(item(1))));

        // Antes se descontaba pan y carne y se confiaba en el rollback; ahora no se toca nada.
        assertEquals(BigDecimal.valueOf(100), ingredientePan.getStockActual());
        assertEquals(BigDecimal.valueOf(50), ingredienteCarne.getStockActual());
        verify(ingredienteRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("descontarStock - Dos items que juntos superan el stock fallan aunque cada uno alcance")
    void descontarStock_sumaDeItemsSuperaStock_lanzaException() {
        ingredienteCarne.setStockActual(BigDecimal.valueOf(4));
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        assertThrows(StockInsuficienteException.class,
                () -> stockService.descontarStock(List.of(item(3), item(2))));
        assertEquals(BigDecimal.valueOf(4), ingredienteCarne.getStockActual());
    }

    @Test
    @DisplayName("descontarStock - Stock exacto descuenta hasta cero")
    void descontarStock_stockExacto_descontaHastaCero() {
        ingredientePan.setStockActual(BigDecimal.valueOf(2));
        ingredienteCarne.setStockActual(BigDecimal.ONE);
        ingredienteQueso.setStockActual(BigDecimal.valueOf(2));
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        stockService.descontarStock(List.of(item(1)));

        assertEquals(0, BigDecimal.ZERO.compareTo(ingredientePan.getStockActual()));
        assertEquals(0, BigDecimal.ZERO.compareTo(ingredienteCarne.getStockActual()));
        assertEquals(0, BigDecimal.ZERO.compareTo(ingredienteQueso.getStockActual()));
    }

    @Test
    @DisplayName("descontarStock - Producto sin recetas no descuenta ni bloquea nada")
    void descontarStock_productoSinRecetas_noDescontaNada() {
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of());

        stockService.descontarStock(List.of(item(5)));

        verify(ingredienteRepository, never()).findAllByIdForUpdate(any());
        verify(ingredienteRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("descontarStock - Cantidad cero no descuenta stock")
    void descontarStock_cantidadCero_noDescontaStock() {
        stockService.descontarStock(List.of(item(0)));

        assertEquals(BigDecimal.valueOf(100), ingredientePan.getStockActual());
        assertEquals(BigDecimal.valueOf(50), ingredienteCarne.getStockActual());
        assertEquals(BigDecimal.valueOf(100), ingredienteQueso.getStockActual());
        verify(ingredienteRepository, never()).findAllByIdForUpdate(any());
    }

    @Test
    @DisplayName("descontarStock - Cantidad negativa → IllegalArgumentException")
    void descontarStock_cantidadNegativa_lanzaIllegalArgument() {
        assertThrows(IllegalArgumentException.class,
                () -> stockService.descontarStock(producto, -1));
    }

    @Test
    @DisplayName("descontarStock(producto, cantidad) - valida suficiencia antes de descontar")
    void descontarStockProducto_stockInsuficiente_lanzaExceptionSinDescontar() {
        ingredienteCarne.setStockActual(BigDecimal.valueOf(2));
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        assertThrows(StockInsuficienteException.class,
                () -> stockService.descontarStock(producto, 3));

        // Antes esta variante no validaba y dejaba el stock en -1.
        assertEquals(BigDecimal.valueOf(2), ingredienteCarne.getStockActual());
        assertEquals(BigDecimal.valueOf(100), ingredientePan.getStockActual());
    }

    // ==================== TESTS - evento de stock bajo ====================

    @Test
    @DisplayName("StockBajoEvent - se publica al cruzar el mínimo")
    void descontarStock_cruzaMinimo_publicaEvento() {
        ingredienteCarne.setStockMinimo(BigDecimal.valueOf(48));
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of(recetaCarne));
        stubLock();

        stockService.descontarStock(producto, 2); // 50 -> 48

        ArgumentCaptor<StockBajoEvent> captor = ArgumentCaptor.forClass(StockBajoEvent.class);
        verify(eventPublisher).publishEvent(captor.capture());
        StockBajoEvent evento = captor.getValue();
        assertEquals(2L, evento.ingredienteId());
        assertEquals("Carne", evento.nombreIngrediente());
        assertEquals(0, BigDecimal.valueOf(48).compareTo(evento.stockActual()));
        assertEquals(0, BigDecimal.valueOf(48).compareTo(evento.stockMinimo()));
    }

    @Test
    @DisplayName("StockBajoEvent - no se repite si el ingrediente ya estaba bajo")
    void descontarStock_yaEstabaBajo_noRepiteEvento() {
        ingredienteCarne.setStockActual(BigDecimal.valueOf(5));
        ingredienteCarne.setStockMinimo(BigDecimal.valueOf(10));
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of(recetaCarne));
        stubLock();

        stockService.descontarStock(producto, 1);

        verify(eventPublisher, never()).publishEvent(any());
    }

    @Test
    @DisplayName("StockBajoEvent - sin mínimo configurado no se publica")
    void descontarStock_sinMinimo_noPublica() {
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of(recetaCarne));
        stubLock();

        stockService.descontarStock(producto, 50); // queda en 0

        verify(eventPublisher, never()).publishEvent(any());
    }

    // ==================== TESTS - restaurarStock ====================

    @Test
    @DisplayName("restaurarStock - suma lo que consume la receta y bloquea las filas")
    void restaurarStock_sumaStock() {
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        stockService.restaurarStock(producto, 3);

        assertEquals(BigDecimal.valueOf(106), ingredientePan.getStockActual());
        assertEquals(BigDecimal.valueOf(53), ingredienteCarne.getStockActual());
        assertEquals(BigDecimal.valueOf(106), ingredienteQueso.getStockActual());
        verify(ingredienteRepository).findAllByIdForUpdate(any());
    }

    // ==================== TESTS - ingrediente limitante ====================

    @Test
    @DisplayName("calcularCantidadMaximaDisponible - manda el ingrediente más limitante")
    void calcularCantidadMaxima_ingredienteLimitante() {
        ingredientePan.setStockActual(BigDecimal.valueOf(9));   // 9 / 2 = 4
        ingredienteCarne.setStockActual(BigDecimal.valueOf(7)); // 7 / 1 = 7
        ingredienteQueso.setStockActual(BigDecimal.valueOf(20)); // 20 / 2 = 10
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));

        assertEquals(4, stockService.calcularCantidadMaximaDisponible(producto));
    }

    @Test
    @DisplayName("calcularCantidadMaximaDisponible - redondea hacia abajo con decimales")
    void calcularCantidadMaxima_decimales_redondeaAbajo() {
        ingredienteCarne.setStockActual(new BigDecimal("3.70"));
        recetaCarne.setCantidadRequerida(new BigDecimal("1.25")); // 2.96 → 2
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of(recetaCarne));

        assertEquals(2, stockService.calcularCantidadMaximaDisponible(producto));
    }

    @Test
    @DisplayName("calcularCantidadMaximaDisponible - simple (sin receta) prendido da el tope fijo")
    void calcularCantidadMaxima_sinReceta_topeFijo() {
        producto.setEstaAgotado(false);
        when(recetaRepository.findByProducto(producto)).thenReturn(List.of());

        assertEquals(StockService.CANTIDAD_PRODUCTO_SIMPLE, stockService.calcularCantidadMaximaDisponible(producto));
    }

    // ==================== TESTS - Edge Cases ====================

    @Test
    @DisplayName("verificarDisponibilidad - Producto con un solo ingrediente")
    void verificarDisponibilidad_unSoloIngrediente_funciona() {
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan));

        boolean disponible = stockService.verificarDisponibilidad(producto);

        assertTrue(disponible);
    }

    @Test
    @DisplayName("descontarStock - Descuento con decimales funciona correctamente")
    void descontarStock_conDecimales_funciona() {
        ingredienteCarne.setStockActual(BigDecimal.valueOf(50.50));
        recetaCarne.setCantidadRequerida(BigDecimal.valueOf(1.25));
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaCarne));
        stubLock();

        stockService.descontarStock(List.of(item(2))); // 2.50 porciones

        // 50.50 - (1.25 * 2) = 48.00
        assertEquals(0, BigDecimal.valueOf(48.00).compareTo(ingredienteCarne.getStockActual()));
    }

    @Test
    @DisplayName("descontarStock - Exception contiene información detallada")
    void descontarStock_exception_contieneDetalles() {
        ingredienteQueso.setStockActual(BigDecimal.ONE); // Solo 1 feta
        when(recetaRepository.findByProducto(producto))
                .thenReturn(List.of(recetaPan, recetaCarne, recetaQueso));
        stubLock();

        StockInsuficienteException exception = assertThrows(
                StockInsuficienteException.class,
                () -> stockService.descontarStock(List.of(item(1)))
        );

        assertTrue(exception.getMessage().contains("Queso"));
        assertTrue(exception.getMessage().contains("2")); // Cantidad requerida
        assertTrue(exception.getMessage().contains("1")); // Stock disponible
        assertTrue(exception.getMessage().contains("FETA")); // Unidad
    }
}
