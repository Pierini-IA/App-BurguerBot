package com.dioburger.service;

import com.dioburger.exception.NotFoundException;
import com.dioburger.mapper.ProductoMapper;
import com.dioburger.model.dto.MenuResponseDTO;
import com.dioburger.model.dto.ProductoDTO;
import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Extra;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Producto;
import com.dioburger.model.entity.ProductoExtra;
import com.dioburger.repository.ProductoRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Servicio para gestionar el menú dinámico del local.
 * Integra la información de productos, stock, horarios y promociones.
 *
 * @author Dio Burger Team
 * @version 2.0
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class MenuService {

    private final ProductoRepository productoRepository;
    private final StockService stockService;
    private final HorarioService horarioService;
    private final ProductoMapper productoMapper;
    private final PromocionService promocionService;
    private final LocalService localService;

    /**
     * Obtiene el menú completo de un local incluyendo:
     * - Información del local
     * - Lista de productos con su disponibilidad actualizada
     * - Horarios disponibles para pedidos
     * - Modalidades permitidas
     * - Si acepta reservas
     *
     * @param telefonoLocal Teléfono único del local (Multi-Tenant ID)
     * @return DTO con toda la información del menú
     * @throws NotFoundException si el local no existe
     */
    public MenuResponseDTO obtenerMenuCompleto(String telefonoLocal) {
        log.info("Obteniendo menú para local: {}", telefonoLocal);

        // 1. Buscar el local
        Local local = localService.buscarPorTelefono(telefonoLocal);

        ConfiguracionLocal config = local.getConfiguracion();

        if (config == null) {
            log.error("El local {} no tiene configuración", local.getNombre());
            throw new NotFoundException("El local no tiene configuración");
        }

        // 2. Actualizar disponibilidad de todos los productos (basado en stock)
        stockService.actualizarDisponibilidadProductos(local);

        // 3. Obtener productos y convertirlos a DTOs
        List<Producto> productos = productoRepository.findByLocal(local);
        List<ProductoDTO> productoDTOs = productos.stream()
                .map(productoMapper::toDTO)
                .collect(Collectors.toList());

        log.info("Productos encontrados: {}", productoDTOs.size());

        // 4. Obtener horarios disponibles
        List<String> horariosSugeridos = horarioService.getHorariosSugeridosPedidos(telefonoLocal);

        // 5. Construir lista de modalidades permitidas
        List<String> modalidadesPermitidas = new ArrayList<>();
        if (config.getPermiteDelivery()) {
            modalidadesPermitidas.add("DELIVERY");
        }
        if (config.getPermiteTakeAway()) {
            modalidadesPermitidas.add("RETIRAR");
        }

        // 6. Construir el DTO de respuesta
        MenuResponseDTO.LocalInfoDTO localInfo = MenuResponseDTO.LocalInfoDTO.builder()
                .nombre(local.getNombre())
                .direccion(local.getDireccion())
                .telefono(local.getTelefono())
                .build();

        MenuResponseDTO response = MenuResponseDTO.builder()
                .local(localInfo)
                .productos(productoDTOs)
                .horariosSugeridos(horariosSugeridos)
                .modalidadesPermitidas(modalidadesPermitidas)
                .permiteReservas(config.getPermiteReservas())
                .build();

        log.info("Menú generado: {} productos, {} horarios disponibles, {} modalidades",
                productoDTOs.size(), horariosSugeridos.size(), modalidadesPermitidas.size());

        return response;
    }

    /**
     * Productos del local con la cantidad que se puede preparar según el stock, el precio
     * vigente (promo incluida) y sus extras habilitados. Lo usan la tool
     * {@code consultar_disponibilidad} del bot y {@code GET /api/bot/productos-disponibles}.
     *
     * <p>Cada producto trae {@code extras}: los extras <b>activos</b> asociados al producto, con
     * {@code id}, {@code nombre}, {@code precio} y {@code obligatorio}. Son los mismos que acepta
     * {@code crear_pedido.extras_ids} (H1, ADR-017): antes el bot no los veía y adivinaba los ids.</p>
     *
     * <p>Transacción de solo lectura propia: el agente llama desde un hilo sin sesión de
     * Hibernate y los extras del producto son lazy.</p>
     *
     * @param telefonoLocal Teléfono único del local (Multi-Tenant ID)
     * @return {@code local}, {@code productos} y los totales {@code totalProductos},
     *         {@code productosConStock} y {@code productosAgotados}
     * @throws NotFoundException si el local no existe
     */
    @Transactional(readOnly = true)
    public Map<String, Object> obtenerProductosConStock(String telefonoLocal) {
        log.info("Consultando productos con stock para local: {}", telefonoLocal);

        Local local = localService.buscarPorTelefono(telefonoLocal);
        List<Producto> productos = productoRepository.findByLocal(local);

        List<Map<String, Object>> lista = productos.stream()
                .map(producto -> {
                    int cantidadDisponible = stockService.calcularCantidadMaximaDisponible(producto);

                    BigDecimal precioActual = promocionService.calcularPrecioActual(producto);
                    boolean enPromocion = promocionService.esPromocionActiva(producto);

                    Map<String, Object> item = new LinkedHashMap<>();
                    item.put("id", producto.getId());
                    item.put("nombre", producto.getNombre());
                    item.put("descripcion", producto.getDescripcion() != null ? producto.getDescripcion() : "");
                    item.put("precioBase", producto.getPrecioBase() != null ? producto.getPrecioBase() : producto.getPrecio());
                    item.put("precioActual", precioActual);
                    item.put("enPromocion", enPromocion);
                    if (enPromocion) {
                        item.put("descuentoPorcentaje", promocionService.calcularPorcentajeDescuento(producto));
                        item.put("infoPromocion", promocionService.obtenerInfoPromocion(producto));
                    }
                    item.put("cantidadDisponible", cantidadDisponible);
                    item.put("extras", extrasHabilitados(producto));
                    return item;
                })
                .collect(Collectors.toList());

        long total = lista.size();
        long conStock = lista.stream().filter(p -> (int) p.get("cantidadDisponible") > 0).count();
        long agotados = total - conStock;

        log.info("Productos procesados: {} total, {} con stock, {} agotados", total, conStock, agotados);

        Map<String, Object> respuesta = new LinkedHashMap<>();
        respuesta.put("local", Map.of("nombre", local.getNombre(), "telefono", local.getTelefono()));
        respuesta.put("productos", lista);
        respuesta.put("totalProductos", total);
        respuesta.put("productosConStock", conStock);
        respuesta.put("productosAgotados", agotados);
        return respuesta;
    }

    /** Extras activos del producto: {@code id}, {@code nombre}, {@code precio}, {@code obligatorio}. */
    private static List<Map<String, Object>> extrasHabilitados(Producto producto) {
        if (producto.getExtras() == null) {
            return List.of();
        }
        List<Map<String, Object>> extras = new ArrayList<>();
        for (ProductoExtra pe : producto.getExtras()) {
            Extra extra = pe.getExtra();
            if (extra == null || !Boolean.TRUE.equals(extra.getActivo())) {
                continue;
            }
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("id", extra.getId());
            e.put("nombre", extra.getNombre());
            e.put("precio", extra.getPrecioAdicional() != null ? extra.getPrecioAdicional() : BigDecimal.ZERO);
            e.put("obligatorio", Boolean.TRUE.equals(pe.getEsObligatorio()));
            extras.add(e);
        }
        return extras;
    }
}

