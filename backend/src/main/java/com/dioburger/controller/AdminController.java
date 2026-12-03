package com.dioburger.controller;

import com.dioburger.exception.MesaOcupadaException;
import com.dioburger.exception.NotFoundException;

import com.dioburger.model.dto.CategoriaDTO;
import com.dioburger.model.dto.ExtraDTO;
import com.dioburger.model.dto.ProductoExtraAsignacionDTO;
import com.dioburger.model.dto.ProductoUpdateDTO;
import com.dioburger.model.entity.*;
import com.dioburger.repository.*;
import com.dioburger.salon.MapaSalonService;
import com.dioburger.service.StockService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.LocalTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Controlador REST para operaciones administrativas.
 * Solo accesible para usuarios con rol ROLE_ADMIN.
 * 
 * Endpoints:
 * - GET /api/admin/productos - Listar productos
 * - POST /api/admin/productos - Crear producto
 * - PUT /api/admin/productos/{id} - Actualizar producto
 * - DELETE /api/admin/productos/{id} - Eliminar producto
 * - PUT /api/admin/ingredientes/{id}/stock - Actualizar stock
 * - GET /api/admin/mesas - Listar mesas
 * - POST /api/admin/mesas - Crear mesa
 * 
 * @author Dio Burger Team
 * @version 2.0.0
 */
@RestController
@RequestMapping("/api/admin")
@RequiredArgsConstructor
@Slf4j
@PreAuthorize("hasRole('ADMIN') or hasRole('SUPERADMIN')")
public class AdminController extends BaseController {

    private final ProductoRepository productoRepository;
    private final IngredienteRepository ingredienteRepository;
    private final MesaRepository mesaRepository;
    private final com.dioburger.repository.PedidoRepository pedidoRepository;
    private final CategoriaRepository categoriaRepository;
    private final ExtraRepository extraRepository;
    private final StockService stockService;
    private final MapaSalonService mapaSalonService;

    // ==================== PRODUCTOS ====================

    /**
     * Lista todos los productos de un local.
     * 
     * @param telefonoLocal Teléfono del local
     * @return Lista de productos
     */
    @GetMapping("/productos")
    public ResponseEntity<List<Producto>> listarProductos(
            @RequestParam(required = false) String telefonoLocal) {
        
        log.info("👨‍💼 Admin lista productos del local: {}", telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);

        List<Producto> productos = productoRepository.findByLocal(local);

        log.info("✅ {} productos encontrados", productos.size());

        return ResponseEntity.ok(productos);
    }

    /**
     * Crea un nuevo producto.
     * 
     * @param telefonoLocal Teléfono del local
     * @param producto Datos del producto
     * @return Producto creado
     */
    @PostMapping("/productos")
    public ResponseEntity<Producto> crearProducto(
            @RequestParam(required = false) String telefonoLocal,
            @RequestBody @Valid Producto producto) {
        
        log.info("👨‍💼 Admin crea producto: {} en local {}", 
                producto.getNombre(), telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);

        producto.setLocal(local);
        producto.setEstaAgotado(false);
        // precio = precio base (PromocionService lee precioBase cuando la promo no está activa).
        producto.setPrecioBase(producto.getPrecio());
        resolverCategoria(producto, producto.getCategoria());
        reemplazarReceta(producto, producto.getRecetas() != null
                ? new ArrayList<>(producto.getRecetas())
                : new ArrayList<>());

        Producto productoGuardado = productoRepository.save(producto);

        // Ajustar disponibilidad según el stock de los ingredientes de la receta.
        stockService.actualizarDisponibilidadProducto(productoGuardado);

        log.info("✅ Producto creado con ID: {}", productoGuardado.getId());

        return ResponseEntity.status(HttpStatus.CREATED).body(productoGuardado);
    }

    /**
     * Actualiza un producto existente con semántica parcial: lo que no viene (null) no se toca.
     * Ver {@link ProductoUpdateDTO} para el detalle de categoría, receta y promoción.
     *
     * <p>Primero se resuelven y validan todas las referencias (categoría, ingredientes) y la
     * promoción resultante; recién después se modifica el producto. Así, ante cualquier 400
     * el producto queda intacto.</p>
     *
     * @param id ID del producto
     * @param cambios Campos a modificar
     * @return Producto actualizado
     */
    @PutMapping("/productos/{id}")
    public ResponseEntity<Producto> actualizarProducto(
            @PathVariable Long id,
            @RequestBody @Valid ProductoUpdateDTO cambios) {

        log.info("👨‍💼 Admin actualiza producto ID: {}", id);

        Producto productoExistente = buscarProducto(id);
        Local local = productoExistente.getLocal();

        // 1) Resolver y validar sin mutar nada.
        boolean cambiaCategoria = cambios.getCategoria() != null;
        Categoria nuevaCategoria = cambiaCategoria && cambios.getCategoria().getId() != null
                ? categoriaDelLocal(cambios.getCategoria().getId(), local)
                : null;
        List<Receta> nuevaReceta = cambios.getRecetas() != null
                ? construirReceta(productoExistente, cambios.getRecetas())
                : null;
        validarPromocion(productoExistente, cambios);

        // 2) Aplicar solo lo que vino.
        if (cambios.getNombre() != null) {
            productoExistente.setNombre(cambios.getNombre().trim());
        }
        if (cambios.getDescripcion() != null) {
            String descripcion = cambios.getDescripcion().trim();
            productoExistente.setDescripcion(descripcion.isEmpty() ? null : descripcion);
        }
        if (cambios.getPrecio() != null) {
            productoExistente.setPrecio(cambios.getPrecio());
            productoExistente.setPrecioBase(cambios.getPrecio());
        }
        if (cambiaCategoria) {
            productoExistente.setCategoria(nuevaCategoria);
        }
        if (cambios.getTipoProducto() != null) {
            productoExistente.setTipoProducto(cambios.getTipoProducto());
        }
        if (cambios.getPermiteExtras() != null) {
            productoExistente.setPermiteExtras(cambios.getPermiteExtras());
        }
        if (cambios.getEsExtra() != null) {
            productoExistente.setEsExtra(cambios.getEsExtra());
        }
        if (cambios.getTienePromocion() != null) {
            productoExistente.setTienePromocion(cambios.getTienePromocion());
        }
        if (cambios.getPrecioPromocion() != null) {
            productoExistente.setPrecioPromocion(cambios.getPrecioPromocion());
        }
        if (Boolean.TRUE.equals(cambios.getQuitarHorarioPromo())) {
            // Sin horario = la promo vale todo el día. Si además vienen horas, se pisan abajo.
            productoExistente.setHoraInicioPromo(null);
            productoExistente.setHoraFinPromo(null);
        }
        if (cambios.getHoraInicioPromo() != null) {
            productoExistente.setHoraInicioPromo(cambios.getHoraInicioPromo());
        }
        if (cambios.getHoraFinPromo() != null) {
            productoExistente.setHoraFinPromo(cambios.getHoraFinPromo());
        }
        if (cambios.getDiasPromocion() != null) {
            productoExistente.setDiasPromocion(serializarDias(cambios.getDiasPromocion()));
        }
        if (productoExistente.getPrecioBase() == null) {
            productoExistente.setPrecioBase(productoExistente.getPrecio());
        }
        if (nuevaReceta != null) {
            // Mutar la colección existente (no reemplazarla) mantiene el orphanRemoval.
            productoExistente.getRecetas().clear();
            productoExistente.getRecetas().addAll(nuevaReceta);
        }

        Producto productoActualizado = productoRepository.save(productoExistente);

        // Actualizar disponibilidad basada en stock
        stockService.actualizarDisponibilidadProducto(productoActualizado);

        log.info("✅ Producto actualizado: {}", productoActualizado.getNombre());

        return ResponseEntity.ok(productoActualizado);
    }

    /**
     * Elimina un producto.
     * 
     * @param id ID del producto
     * @return Response vacía
     */
    @DeleteMapping("/productos/{id}")
    public ResponseEntity<Void> eliminarProducto(@PathVariable Long id) {
        
        log.info("👨‍💼 Admin elimina producto ID: {}", id);

                productoRepository.delete(buscarProducto(id));

        log.info("✅ Producto eliminado");

        return ResponseEntity.noContent().build();
    }

    /**
     * Alterna la disponibilidad de un producto (agotado / disponible).
     * Marca manual: la usa el panel para "cortar" un producto sin borrarlo.
     *
     * @param id ID del producto
     * @return Producto con el nuevo valor de {@code estaAgotado}
     */
    @PatchMapping("/productos/{id}/disponibilidad")
    public ResponseEntity<Producto> cambiarDisponibilidadProducto(@PathVariable Long id) {

        log.info("👨‍💼 Admin alterna disponibilidad del producto ID: {}", id);

        Producto producto = buscarProducto(id);

        boolean nuevoEstadoAgotado = !Boolean.TRUE.equals(producto.getEstaAgotado());
        producto.setEstaAgotado(nuevoEstadoAgotado);

        Producto actualizado = productoRepository.save(producto);

        log.info("✅ Producto '{}' ahora está {}",
                actualizado.getNombre(), nuevoEstadoAgotado ? "AGOTADO" : "DISPONIBLE");

        return ResponseEntity.ok(actualizado);
    }

    // ==================== INGREDIENTES ====================

    /**
     * Lista todos los ingredientes de un local.
     * 
     * @param telefonoLocal Teléfono del local
     * @return Lista de ingredientes
     */
    @GetMapping("/ingredientes")
    public ResponseEntity<List<Ingrediente>> listarIngredientes(
            @RequestParam(required = false) String telefonoLocal) {
        
        log.info("👨‍💼 Admin lista ingredientes del local: {}", telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);

        List<Ingrediente> ingredientes = ingredienteRepository.findByLocal(local);

        log.info("✅ {} ingredientes encontrados", ingredientes.size());

        return ResponseEntity.ok(ingredientes);
    }

    /**
     * Actualiza el stock de un ingrediente.
     * 
     * @param id ID del ingrediente
     * @param nuevoStock Nuevo valor de stock
     * @return Ingrediente actualizado
     */
    @PutMapping("/ingredientes/{id}/stock")
    public ResponseEntity<Ingrediente> actualizarStock(
            @PathVariable Long id,
            @RequestParam BigDecimal nuevoStock) {
        
        log.info("👨‍💼 Admin actualiza stock del ingrediente ID: {} a {}", id, nuevoStock);

        if (nuevoStock.signum() < 0) {
            throw new IllegalArgumentException("El stock no puede ser negativo"); // → 400
        }

        Ingrediente ingrediente = buscarIngrediente(id);

        BigDecimal stockAnterior = ingrediente.getStockActual();
        ingrediente.setStockActual(nuevoStock);

        Ingrediente ingredienteActualizado = ingredienteRepository.save(ingrediente);

        log.info("✅ Stock actualizado de {} a {} para ingrediente: {}", 
                stockAnterior, nuevoStock, ingrediente.getNombre());

        // Actualizar disponibilidad de productos que usan este ingrediente
        stockService.actualizarDisponibilidadProductos(ingrediente.getLocal());

        return ResponseEntity.ok(ingredienteActualizado);
    }

    /**
     * Crea un nuevo ingrediente.
     * 
     * @param telefonoLocal Teléfono del local
     * @param ingrediente Datos del ingrediente
     * @return Ingrediente creado
     */
    @PostMapping("/ingredientes")
    public ResponseEntity<Ingrediente> crearIngrediente(
            @RequestParam(required = false) String telefonoLocal,
            @RequestBody @Valid Ingrediente ingrediente) {
        
        log.info("👨‍💼 Admin crea ingrediente: {} en local {}", 
                ingrediente.getNombre(), telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);

        ingrediente.setLocal(local);

        Ingrediente ingredienteGuardado = ingredienteRepository.save(ingrediente);

        log.info("✅ Ingrediente creado con ID: {}", ingredienteGuardado.getId());

        return ResponseEntity.status(HttpStatus.CREATED).body(ingredienteGuardado);
    }

    /**
     * Actualiza los datos de un ingrediente (nombre, stock, unidad de medida).
     * Para ajustar únicamente el stock existe {@code PUT /ingredientes/{id}/stock}.
     *
     * @param id ID del ingrediente
     * @param ingrediente Datos actualizados
     * @return Ingrediente actualizado
     */
    @PutMapping("/ingredientes/{id}")
    public ResponseEntity<Ingrediente> actualizarIngrediente(
            @PathVariable Long id,
            @RequestBody @Valid Ingrediente ingrediente) {

        log.info("👨‍💼 Admin actualiza ingrediente ID: {}", id);

        Ingrediente existente = buscarIngrediente(id);

        existente.setNombre(ingrediente.getNombre());
        if (ingrediente.getStockActual() != null) {
            existente.setStockActual(ingrediente.getStockActual());
        }
        if (ingrediente.getUnidadMedida() != null) {
            existente.setUnidadMedida(ingrediente.getUnidadMedida());
        }
        // El PUT reemplaza los campos editables: stockMinimo null = sin alerta de stock bajo.
        existente.setStockMinimo(ingrediente.getStockMinimo());

        Ingrediente actualizado = ingredienteRepository.save(existente);

        // El cambio de stock puede afectar la disponibilidad de productos que lo usan.
        stockService.actualizarDisponibilidadProductos(actualizado.getLocal());

        log.info("✅ Ingrediente actualizado: {}", actualizado.getNombre());

        return ResponseEntity.ok(actualizado);
    }

    /**
     * Elimina un ingrediente.
     * Falla si el ingrediente está siendo usado en la receta de algún producto.
     *
     * @param id ID del ingrediente
     * @return Response vacía
     */
    @DeleteMapping("/ingredientes/{id}")
    public ResponseEntity<Void> eliminarIngrediente(@PathVariable Long id) {

        log.info("👨‍💼 Admin elimina ingrediente ID: {}", id);

                ingredienteRepository.delete(buscarIngrediente(id));

        log.info("✅ Ingrediente eliminado");

        return ResponseEntity.noContent().build();
    }

    // ==================== MESAS ====================

    /**
     * Lista todas las mesas de un local.
     * 
     * @param telefonoLocal Teléfono del local
     * @return Lista de mesas
     */
    @GetMapping("/mesas")
    public ResponseEntity<List<Mesa>> listarMesas(
            @RequestParam(required = false) String telefonoLocal) {
        
        log.info("👨‍💼 Admin lista mesas del local: {}", telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);

        List<Mesa> mesas = mesaRepository.findByLocal(local);

        log.info("✅ {} mesas encontradas", mesas.size());

        return ResponseEntity.ok(mesas);
    }

    /**
     * Guarda el mapa del salón (ADR-024): posición, forma y sector de las mesas, todo junto.
     * Cuerpo: {@code [{id, posX, posY, forma, sector}]}; posX/posY en null = sin ubicar.
     * Mesa de otro local → 404; dos mesas en la misma celda o fuera de la grilla → 400.
     *
     * @return todas las mesas del local, por número
     */
    @PutMapping("/mesas/mapa")
    public ResponseEntity<List<Mesa>> guardarMapaSalon(
            @RequestParam(required = false) String telefonoLocal,
            @RequestBody List<MapaSalonService.PosicionMesa> posiciones) {

        Local local = obtenerLocal(telefonoLocal);
        log.info("👨‍💼 Admin guarda el mapa del salón del local {} ({} mesas)", local.getId(),
                posiciones != null ? posiciones.size() : 0);
        return ResponseEntity.ok(mapaSalonService.guardar(local, posiciones));
    }

    /**
     * Crea una nueva mesa.
     *
     * @param telefonoLocal Teléfono del local
     * @param mesa Datos de la mesa
     * @return Mesa creada
     */
    @PostMapping("/mesas")
    public ResponseEntity<Mesa> crearMesa(
            @RequestParam(required = false) String telefonoLocal,
            @RequestBody @Valid Mesa mesa) {
        
        log.info("👨‍💼 Admin crea mesa #{} en local {}", 
                mesa.getNumero(), telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);
        validarNumeroMesaLibre(mesa.getNumero(), local, null);

        mesa.setLocal(local);
        mesa.setDisponible(true);

        Mesa mesaGuardada = mesaRepository.save(mesa);

        log.info("✅ Mesa creada con ID: {}", mesaGuardada.getId());

        return ResponseEntity.status(HttpStatus.CREATED).body(mesaGuardada);
    }

    /**
     * Actualiza una mesa existente.
     * 
     * @param id ID de la mesa
     * @param mesa Datos actualizados
     * @return Mesa actualizada
     */
    @PutMapping("/mesas/{id}")
    public ResponseEntity<Mesa> actualizarMesa(
            @PathVariable Long id,
            @RequestBody @Valid Mesa mesa) {
        
        log.info("👨‍💼 Admin actualiza mesa ID: {}", id);

        Mesa mesaExistente = buscarMesa(id);
        validarNumeroMesaLibre(mesa.getNumero(), mesaExistente.getLocal(), mesaExistente.getId());
        // Una mesa con gente sentada no se puede deshabilitar: desaparecería del salón con la
        // cuenta abierta (ADR-019).
        if (mesaExistente.estaAbierta() && !Boolean.TRUE.equals(mesa.getDisponible())) {
            throw new MesaOcupadaException("La mesa " + mesaExistente.getNumero()
                    + " está abierta en el salón: cobrá o mové la cuenta antes de deshabilitarla");
        }

        mesaExistente.setNumero(mesa.getNumero());
        mesaExistente.setCapacidad(mesa.getCapacidad());
        mesaExistente.setDisponible(mesa.getDisponible());

        Mesa mesaActualizada = mesaRepository.save(mesaExistente);

        log.info("✅ Mesa actualizada: #{}", mesaActualizada.getNumero());

        return ResponseEntity.ok(mesaActualizada);
    }

    /**
     * Elimina una mesa.
     * 
     * @param id ID de la mesa
     * @return Response vacía
     */
    /**
     * El número de mesa es único por local (constraint {@code local_id, numero}). Se valida antes
     * de guardar para responder 400 con un mensaje claro en vez del 500 de la constraint.
     */
    private void validarNumeroMesaLibre(Integer numero, Local local, Long idPropio) {
        if (numero == null) {
            return;
        }
        mesaRepository.findByNumeroAndLocal(numero, local)
                .filter(otra -> !otra.getId().equals(idPropio))
                .ifPresent(otra -> {
                    throw new IllegalArgumentException("Ya existe la mesa " + numero + " en este local");
                });
    }

    @DeleteMapping("/mesas/{id}")
    public ResponseEntity<Void> eliminarMesa(@PathVariable Long id) {
        
        log.info("👨‍💼 Admin elimina mesa ID: {}", id);

        Mesa mesa = buscarMesa(id);
        // Mesa abierta en el salón → 409 (ADR-019). Tampoco se borra una mesa con comandas en
        // el historial: los pedidos la referencian; para sacarla de uso se deshabilita.
        if (mesa.estaAbierta()) {
            throw new MesaOcupadaException("La mesa " + mesa.getNumero()
                    + " está abierta en el salón: cobrá o mové la cuenta antes de eliminarla");
        }
        if (pedidoRepository.existsByMesa(mesa)) {
            throw new MesaOcupadaException("La mesa " + mesa.getNumero()
                    + " tiene pedidos en el historial y no se puede eliminar: deshabilitala");
        }
        mesaRepository.delete(mesa);

        log.info("✅ Mesa eliminada");

        return ResponseEntity.noContent().build();
    }

    // ==================== CATEGORÍAS ====================

    /**
     * Lista todas las categorías de un local.
     * 
     * @param telefonoLocal Teléfono del local
     * @param soloActivas Si true, solo retorna categorías activas
     * @return Lista de categorías
     */
    @GetMapping("/categorias")
    public ResponseEntity<List<CategoriaDTO>> listarCategorias(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam(defaultValue = "false") Boolean soloActivas) {
        
        log.info("📂 Admin lista categorías del local: {} (soloActivas: {})", telefonoLocal, soloActivas);

        Local local = obtenerLocal(telefonoLocal);

        List<Categoria> categorias = soloActivas 
            ? categoriaRepository.findByLocalAndActivoOrderByOrdenAsc(local, true)
            : categoriaRepository.findByLocalOrderByOrdenAsc(local);

        List<CategoriaDTO> categoriasDTO = categorias.stream()
            .map(this::convertirCategoriaADTO)
            .collect(Collectors.toList());

        log.info("✅ {} categorías encontradas", categoriasDTO.size());

        return ResponseEntity.ok(categoriasDTO);
    }

    /**
     * Obtiene una categoría por ID.
     * 
     * @param id ID de la categoría
     * @return Categoría encontrada
     */
    @GetMapping("/categorias/{id}")
    public ResponseEntity<CategoriaDTO> obtenerCategoria(@PathVariable Long id) {
        
        log.info("📂 Admin obtiene categoría ID: {}", id);

        Categoria categoria = buscarCategoria(id);

        CategoriaDTO dto = convertirCategoriaADTO(categoria);

        log.info("✅ Categoría encontrada: {}", categoria.getNombre());

        return ResponseEntity.ok(dto);
    }

    /**
     * Crea una nueva categoría.
     * 
     * @param telefonoLocal Teléfono del local
     * @param categoriaDTO Datos de la categoría
     * @return Categoría creada
     */
    @PostMapping("/categorias")
    public ResponseEntity<CategoriaDTO> crearCategoria(
            @RequestParam(required = false) String telefonoLocal,
            @RequestBody @Valid CategoriaDTO categoriaDTO) {
        
        log.info("📂 Admin crea categoría: {} en local {}", categoriaDTO.getNombre(), telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);

        // Validar que no exista una categoría con el mismo nombre en el local
        if (categoriaRepository.existsByNombreAndLocal(categoriaDTO.getNombre(), local)) {
            throw new IllegalArgumentException(
                "Ya existe una categoría con el nombre: " + categoriaDTO.getNombre()
            );
        }

        Categoria categoria = Categoria.builder()
            .nombre(categoriaDTO.getNombre())
            .descripcion(categoriaDTO.getDescripcion())
            .orden(categoriaDTO.getOrden() != null ? categoriaDTO.getOrden() : 0)
            .activo(categoriaDTO.getActivo() != null ? categoriaDTO.getActivo() : true)
            .local(local)
            .build();

        Categoria saved = categoriaRepository.save(categoria);

        log.info("✅ Categoría creada: {} (ID: {})", saved.getNombre(), saved.getId());

        return ResponseEntity.status(HttpStatus.CREATED).body(convertirCategoriaADTO(saved));
    }

    /**
     * Actualiza una categoría existente.
     * 
     * @param id ID de la categoría
     * @param categoriaDTO Datos actualizados
     * @return Categoría actualizada
     */
    @PutMapping("/categorias/{id}")
    public ResponseEntity<CategoriaDTO> actualizarCategoria(
            @PathVariable Long id,
            @RequestBody @Valid CategoriaDTO categoriaDTO) {
        
        log.info("📂 Admin actualiza categoría ID: {}", id);

        Categoria categoria = buscarCategoria(id);

        // Validar nombre único (si cambió)
        if (!categoria.getNombre().equals(categoriaDTO.getNombre())) {
            if (categoriaRepository.existsByNombreAndLocal(categoriaDTO.getNombre(), categoria.getLocal())) {
                throw new IllegalArgumentException(
                    "Ya existe una categoría con el nombre: " + categoriaDTO.getNombre()
                );
            }
        }

        categoria.setNombre(categoriaDTO.getNombre());
        categoria.setDescripcion(categoriaDTO.getDescripcion());
        categoria.setOrden(categoriaDTO.getOrden());
        categoria.setActivo(categoriaDTO.getActivo());

        Categoria updated = categoriaRepository.save(categoria);

        log.info("✅ Categoría actualizada: {}", updated.getNombre());

        return ResponseEntity.ok(convertirCategoriaADTO(updated));
    }

    /**
     * Elimina una categoría.
     * 
     * @param id ID de la categoría
     * @return Respuesta vacía
     */
    @DeleteMapping("/categorias/{id}")
    public ResponseEntity<Void> eliminarCategoria(@PathVariable Long id) {
        
        log.info("📂 Admin elimina categoría ID: {}", id);

        Categoria categoria = buscarCategoria(id);

        categoriaRepository.delete(categoria);

        log.info("✅ Categoría eliminada: {}", categoria.getNombre());

        return ResponseEntity.noContent().build();
    }

    // ==================== EXTRAS ====================

    /**
     * Lista todos los extras de un local.
     * 
     * @param telefonoLocal Teléfono del local
     * @param soloActivos Si true, solo retorna extras activos
     * @param categoriaId Filtrar por categoría (opcional)
     * @return Lista de extras
     */
    @GetMapping("/extras")
    public ResponseEntity<List<ExtraDTO>> listarExtras(
            @RequestParam(required = false) String telefonoLocal,
            @RequestParam(defaultValue = "false") Boolean soloActivos,
            @RequestParam(required = false) Long categoriaId) {
        
        log.info("🍟 Admin lista extras del local: {} (soloActivos: {}, categoriaId: {})", 
            telefonoLocal, soloActivos, categoriaId);

        Local local = obtenerLocal(telefonoLocal);

        List<Extra> extras;

        if (categoriaId != null) {
            Categoria categoria = buscarCategoria(categoriaId);
            
            extras = soloActivos 
                ? extraRepository.findByCategoriaAndActivo(categoria, true)
                : extraRepository.findByCategoria(categoria);
        } else {
            extras = soloActivos 
                ? extraRepository.findByLocalAndActivo(local, true)
                : extraRepository.findByLocal(local);
        }

        List<ExtraDTO> extrasDTO = extras.stream()
            .map(this::convertirExtraADTO)
            .collect(Collectors.toList());

        log.info("✅ {} extras encontrados", extrasDTO.size());

        return ResponseEntity.ok(extrasDTO);
    }

    /**
     * Obtiene un extra por ID.
     * 
     * @param id ID del extra
     * @return Extra encontrado
     */
    @GetMapping("/extras/{id}")
    public ResponseEntity<ExtraDTO> obtenerExtra(@PathVariable Long id) {
        
        log.info("🍟 Admin obtiene extra ID: {}", id);

        Extra extra = buscarExtra(id);

        ExtraDTO dto = convertirExtraADTO(extra);

        log.info("✅ Extra encontrado: {}", extra.getNombre());

        return ResponseEntity.ok(dto);
    }

    /**
     * Crea un nuevo extra.
     * 
     * @param telefonoLocal Teléfono del local
     * @param extraDTO Datos del extra
     * @return Extra creado
     */
    @PostMapping("/extras")
    public ResponseEntity<ExtraDTO> crearExtra(
            @RequestParam(required = false) String telefonoLocal,
            @RequestBody @Valid ExtraDTO extraDTO) {
        
        log.info("🍟 Admin crea extra: {} en local {}", extraDTO.getNombre(), telefonoLocal);

        Local local = obtenerLocal(telefonoLocal);

        // Validar que no exista un extra con el mismo nombre en el local
        if (extraRepository.existsByNombreAndLocal(extraDTO.getNombre(), local)) {
            throw new IllegalArgumentException(
                "Ya existe un extra con el nombre: " + extraDTO.getNombre()
            );
        }

        Extra extra = Extra.builder()
            .nombre(extraDTO.getNombre())
            .descripcion(extraDTO.getDescripcion())
            .precioAdicional(extraDTO.getPrecioAdicional())
            .activo(extraDTO.getActivo() != null ? extraDTO.getActivo() : true)
            .local(local)
            .build();

        // Asociar a categoría si se especifica
        if (extraDTO.getCategoriaId() != null) {
            Categoria categoria = buscarCategoria(extraDTO.getCategoriaId());
            extra.setCategoria(categoria);
        }

        Extra saved = extraRepository.save(extra);

        log.info("✅ Extra creado: {} (ID: {}) - Precio: ${}", 
            saved.getNombre(), saved.getId(), saved.getPrecioAdicional());

        return ResponseEntity.status(HttpStatus.CREATED).body(convertirExtraADTO(saved));
    }

    /**
     * Actualiza un extra existente.
     * 
     * @param id ID del extra
     * @param extraDTO Datos actualizados
     * @return Extra actualizado
     */
    @PutMapping("/extras/{id}")
    public ResponseEntity<ExtraDTO> actualizarExtra(
            @PathVariable Long id,
            @RequestBody @Valid ExtraDTO extraDTO) {
        
        log.info("🍟 Admin actualiza extra ID: {}", id);

        Extra extra = buscarExtra(id);

        // Validar nombre único (si cambió)
        if (!extra.getNombre().equals(extraDTO.getNombre())) {
            if (extraRepository.existsByNombreAndLocal(extraDTO.getNombre(), extra.getLocal())) {
                throw new IllegalArgumentException(
                    "Ya existe un extra con el nombre: " + extraDTO.getNombre()
                );
            }
        }

        extra.setNombre(extraDTO.getNombre());
        extra.setDescripcion(extraDTO.getDescripcion());
        extra.setPrecioAdicional(extraDTO.getPrecioAdicional());
        extra.setActivo(extraDTO.getActivo());

        // Actualizar categoría
        if (extraDTO.getCategoriaId() != null) {
            Categoria categoria = buscarCategoria(extraDTO.getCategoriaId());
            extra.setCategoria(categoria);
        } else {
            extra.setCategoria(null);
        }

        Extra updated = extraRepository.save(extra);

        log.info("✅ Extra actualizado: {} - Precio: ${}", updated.getNombre(), updated.getPrecioAdicional());

        return ResponseEntity.ok(convertirExtraADTO(updated));
    }

    /**
     * Elimina un extra.
     * 
     * @param id ID del extra
     * @return Respuesta vacía
     */
    @DeleteMapping("/extras/{id}")
    public ResponseEntity<Void> eliminarExtra(@PathVariable Long id) {
        
        log.info("🍟 Admin elimina extra ID: {}", id);

        Extra extra = buscarExtra(id);

        extraRepository.delete(extra);

        log.info("✅ Extra eliminado: {}", extra.getNombre());

        return ResponseEntity.noContent().build();
    }

    /**
     * Lista los extras disponibles para un producto específico.
     * 
     * @param productoId ID del producto
     * @return Lista de extras del producto
     */
    @GetMapping("/productos/{productoId}/extras")
    public ResponseEntity<List<ExtraDTO>> listarExtrasDeProducto(@PathVariable Long productoId) {
        
        log.info("🍟 Admin lista extras del producto ID: {}", productoId);

        buscarProducto(productoId); // valida existencia y pertenencia al local

        List<Extra> extras = extraRepository.findExtrasDisponiblesParaProducto(productoId);

        List<ExtraDTO> extrasDTO = extras.stream()
            .map(this::convertirExtraADTO)
            .collect(Collectors.toList());

        log.info("✅ {} extras encontrados para el producto", extrasDTO.size());

        return ResponseEntity.ok(extrasDTO);
    }

    /**
     * Reemplaza los extras asociados a un producto (los que el cliente puede sumarle).
     * Body: {@code [{"extraId": 1, "esObligatorio": false}, ...]}; {@code []} quita todos.
     *
     * <p>Se aplica la diferencia (alta, baja y cambio de obligatoriedad) para no borrar y volver
     * a insertar la misma fila. Extra inexistente, de otro local o repetido → 400 sin cambios.</p>
     *
     * @param productoId ID del producto
     * @param asignaciones extras que quedan asociados
     * @return extras asociados (activos e inactivos) con su obligatoriedad
     */
    @PutMapping("/productos/{productoId}/extras")
    @Transactional
    public ResponseEntity<List<ExtraDTO>> asignarExtrasAProducto(
            @PathVariable Long productoId,
            @RequestBody List<ProductoExtraAsignacionDTO> asignaciones) {

        log.info("🍟 Admin asigna {} extras al producto ID: {}",
                asignaciones == null ? 0 : asignaciones.size(), productoId);

        Producto producto = buscarProducto(productoId);
        if (asignaciones == null) {
            throw new IllegalArgumentException("Falta la lista de extras");
        }

        // 1) Resolver y validar todo antes de tocar el producto.
        Map<Long, Boolean> nuevas = new LinkedHashMap<>();
        Map<Long, Extra> extrasPorId = new HashMap<>();
        for (ProductoExtraAsignacionDTO a : asignaciones) {
            if (a == null || a.getExtraId() == null) {
                throw new IllegalArgumentException("Falta el id del extra");
            }
            if (nuevas.containsKey(a.getExtraId())) {
                throw new IllegalArgumentException("El extra " + a.getExtraId() + " está repetido");
            }
            Extra extra = extraRepository.findById(a.getExtraId())
                    .filter(e -> esDelLocal(e.getLocal(), producto.getLocal()))
                    .orElseThrow(() -> new IllegalArgumentException(
                            "Extra no encontrado con ID: " + a.getExtraId()));
            nuevas.put(extra.getId(), Boolean.TRUE.equals(a.getEsObligatorio()));
            extrasPorId.put(extra.getId(), extra);
        }

        // 2) Bajas y cambios de obligatoriedad sobre lo existente.
        for (ProductoExtra pe : new ArrayList<>(producto.getExtras())) {
            Long extraId = pe.getExtra().getId();
            if (!nuevas.containsKey(extraId)) {
                producto.removerExtra(pe.getExtra());
            } else {
                pe.setEsObligatorio(nuevas.remove(extraId));
            }
        }
        // 3) Altas (lo que quedó en el mapa). Solo del lado del producto: si se agrega también a
        //    extra.productoExtras, las dos cascadas intentan persistir la misma fila.
        nuevas.forEach((extraId, obligatorio) ->
                producto.getExtras().add(new ProductoExtra(producto, extrasPorId.get(extraId), obligatorio)));

        // El producto está gestionado dentro de la transacción: el flush persiste altas y bajas.
        productoRepository.flush();

        List<ExtraDTO> resultado = producto.getExtras().stream()
                .map(pe -> {
                    ExtraDTO dto = convertirExtraADTO(pe.getExtra());
                    dto.setEsObligatorio(pe.getEsObligatorio());
                    return dto;
                })
                .collect(Collectors.toList());

        log.info("✅ Producto {} con {} extras asociados", productoId, resultado.size());

        return ResponseEntity.ok(resultado);
    }

    // ==================== MÉTODOS AUXILIARES ====================

    /**
     * Asocia la categoría al producto resolviéndola por ID.
     * Si {@code categoriaEntrada} es null o sin ID, deja el producto sin categoría.
     *
     * @param producto        producto destino
     * @param categoriaEntrada categoría del body (se usa solo su ID)
     */
    private void resolverCategoria(Producto producto, Categoria categoriaEntrada) {
        if (categoriaEntrada == null || categoriaEntrada.getId() == null) {
            producto.setCategoria(null);
            return;
        }
        producto.setCategoria(categoriaDelLocal(categoriaEntrada.getId(), producto.getLocal()));
    }

    /**
     * Busca una categoría referenciada desde el body de otro recurso.
     * Si no existe o es de otro local → 400 con el mismo mensaje (no revela que existe).
     */
    private Categoria categoriaDelLocal(Long categoriaId, Local local) {
        return categoriaRepository.findById(categoriaId)
                .filter(c -> esDelLocal(c.getLocal(), local))
                .orElseThrow(() -> new IllegalArgumentException(
                        "Categoría no encontrada con ID: " + categoriaId));
    }

    /**
     * Busca un ingrediente referenciado desde una receta.
     * Si no existe o es de otro local → 400 con el mismo mensaje (no revela que existe).
     */
    private Ingrediente ingredienteDelLocal(Long ingredienteId, Local local) {
        return ingredienteRepository.findById(ingredienteId)
                .filter(i -> esDelLocal(i.getLocal(), local))
                .orElseThrow(() -> new IllegalArgumentException(
                        "Ingrediente no encontrado con ID: " + ingredienteId));
    }

    /**
     * Arma la nueva receta de un producto a partir del body del PUT, sin tocar el producto.
     * Rechaza ingredientes repetidos o de otro local.
     */
    private List<Receta> construirReceta(Producto producto, List<ProductoUpdateDTO.RecetaItem> items) {
        List<Receta> receta = new ArrayList<>();
        Set<Long> vistos = new HashSet<>();
        for (ProductoUpdateDTO.RecetaItem item : items) {
            Long ingredienteId = item.getIngrediente().getId();
            if (!vistos.add(ingredienteId)) {
                throw new IllegalArgumentException(
                        "El ingrediente " + ingredienteId + " está repetido en la receta");
            }
            receta.add(Receta.builder()
                    .producto(producto)
                    .ingrediente(ingredienteDelLocal(ingredienteId, producto.getLocal()))
                    .cantidadRequerida(item.getCantidadRequerida())
                    .build());
        }
        return receta;
    }

    /**
     * Valida la promoción tal como quedaría después de aplicar los cambios.
     * Si la promo queda activa: precio de promo obligatorio y menor al precio;
     * horario con inicio y fin, o ninguno, e inicio anterior al fin.
     */
    private void validarPromocion(Producto actual, ProductoUpdateDTO cambios) {
        boolean tienePromo = Boolean.TRUE.equals(
                cambios.getTienePromocion() != null ? cambios.getTienePromocion() : actual.getTienePromocion());
        if (!tienePromo) {
            return;
        }
        BigDecimal precio = cambios.getPrecio() != null ? cambios.getPrecio() : actual.getPrecio();
        BigDecimal precioPromo = cambios.getPrecioPromocion() != null
                ? cambios.getPrecioPromocion() : actual.getPrecioPromocion();
        if (precioPromo == null) {
            throw new IllegalArgumentException("La promoción necesita un precio de promoción");
        }
        if (precio != null && precioPromo.compareTo(precio) >= 0) {
            throw new IllegalArgumentException("El precio de promoción debe ser menor al precio del producto");
        }
        boolean quitarHorario = Boolean.TRUE.equals(cambios.getQuitarHorarioPromo());
        LocalTime inicio = cambios.getHoraInicioPromo() != null
                ? cambios.getHoraInicioPromo() : (quitarHorario ? null : actual.getHoraInicioPromo());
        LocalTime fin = cambios.getHoraFinPromo() != null
                ? cambios.getHoraFinPromo() : (quitarHorario ? null : actual.getHoraFinPromo());
        if ((inicio == null) != (fin == null)) {
            throw new IllegalArgumentException("El horario de la promoción necesita inicio y fin");
        }
        if (inicio != null && !inicio.isBefore(fin)) {
            throw new IllegalArgumentException("La hora de inicio de la promoción debe ser anterior a la de fin");
        }
    }

    /**
     * Serializa los días de promoción al formato que lee {@code PromocionService}
     * ({@code ["MONDAY","FRIDAY"]}). Lista vacía = todos los días (se guarda null).
     */
    private static String serializarDias(List<DayOfWeek> dias) {
        List<DayOfWeek> limpios = dias.stream()
                .filter(Objects::nonNull)
                .distinct()
                .sorted()
                .toList();
        if (limpios.isEmpty()) {
            return null;
        }
        return limpios.stream()
                .map(d -> "\"" + d.name() + "\"")
                .collect(Collectors.joining(",", "[", "]"));
    }

    /**
     * Reemplaza por completo la receta de un producto al crearlo (POST).
     * Cada item del body aporta solo el ID del ingrediente y la cantidad requerida;
     * el ingrediente se resuelve contra la base y la relación inversa se completa acá.
     * Mutar la colección existente (en vez de reemplazarla) mantiene el orphanRemoval.
     *
     * <p>Mismas reglas que el PUT ({@link ProductoUpdateDTO.RecetaItem}): una línea sin
     * ingrediente, con un ingrediente inexistente o de otro local, repetido, o sin cantidad
     * positiva responde 400. Antes la línea sin ingrediente se descartaba en silencio y el
     * producto quedaba con una receta distinta de la que se cargó (ADR-017).</p>
     *
     * @param producto producto destino
     * @param entrada  items de receta del body
     * @throws IllegalArgumentException (400) si alguna línea no es válida
     */
    private void reemplazarReceta(Producto producto, List<Receta> entrada) {
        // Primero se valida todo; recién después se toca la colección del producto.
        List<Receta> nueva = new ArrayList<>();
        Set<Long> vistos = new HashSet<>();
        int linea = 0;
        for (Receta item : entrada != null ? entrada : List.<Receta>of()) {
            linea++;
            if (item == null || item.getIngrediente() == null || item.getIngrediente().getId() == null) {
                throw new IllegalArgumentException(
                        "La línea " + linea + " de la receta no tiene ingrediente");
            }
            Long ingredienteId = item.getIngrediente().getId();
            if (!vistos.add(ingredienteId)) {
                throw new IllegalArgumentException(
                        "El ingrediente " + ingredienteId + " está repetido en la receta");
            }
            if (item.getCantidadRequerida() == null || item.getCantidadRequerida().signum() <= 0) {
                throw new IllegalArgumentException(
                        "La línea " + linea + " de la receta necesita una cantidad mayor a 0");
            }
            Ingrediente ingrediente = ingredienteDelLocal(ingredienteId, producto.getLocal());

            nueva.add(Receta.builder()
                    .producto(producto)
                    .ingrediente(ingrediente)
                    .cantidadRequerida(item.getCantidadRequerida())
                    .build());
        }

        // En creación (no-args + @Builder.Default de Lombok) la lista llega null.
        if (producto.getRecetas() == null) {
            producto.setRecetas(new ArrayList<>());
        } else {
            producto.getRecetas().clear();
        }
        producto.getRecetas().addAll(nueva);
    }

    /**
     * Convierte una entidad Categoria a CategoriaDTO.
     * 
     * @param categoria Entidad Categoria
     * @return CategoriaDTO
     */
    private CategoriaDTO convertirCategoriaADTO(Categoria categoria) {
        return CategoriaDTO.builder()
            .id(categoria.getId())
            .nombre(categoria.getNombre())
            .descripcion(categoria.getDescripcion())
            .orden(categoria.getOrden())
            .activo(categoria.getActivo())
            .localId(categoria.getLocal().getId())
            .localNombre(categoria.getLocal().getNombre())
            .cantidadProductos(categoria.getProductos() != null ? categoria.getProductos().size() : 0)
            .cantidadExtras(categoria.getExtras() != null ? categoria.getExtras().size() : 0)
            .build();
    }

    /**
     * Convierte una entidad Extra a ExtraDTO.
     * 
     * @param extra Entidad Extra
     * @return ExtraDTO
     */
    private ExtraDTO convertirExtraADTO(Extra extra) {
        return ExtraDTO.builder()
            .id(extra.getId())
            .nombre(extra.getNombre())
            .descripcion(extra.getDescripcion())
            .precioAdicional(extra.getPrecioAdicional())
            .activo(extra.getActivo())
            .localId(extra.getLocal().getId())
            .localNombre(extra.getLocal().getNombre())
            .categoriaId(extra.getCategoria() != null ? extra.getCategoria().getId() : null)
            .categoriaNombre(extra.getCategoria() != null ? extra.getCategoria().getNombre() : null)
            .build();
    }

    // ==================== BÚSQUEDAS CON AISLAMIENTO DE TENANT ====================
    // Todo recurso por id se busca acá: si no existe o es de otro local → 404 (ADR-001).

    private Producto buscarProducto(Long id) {
        Producto p = productoRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Producto no encontrado"));
        verificarPertenencia(p.getLocal(), "Producto " + id);
        return p;
    }

    private Ingrediente buscarIngrediente(Long id) {
        Ingrediente i = ingredienteRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Ingrediente no encontrado"));
        verificarPertenencia(i.getLocal(), "Ingrediente " + id);
        return i;
    }

    private Mesa buscarMesa(Long id) {
        Mesa m = mesaRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Mesa no encontrada"));
        verificarPertenencia(m.getLocal(), "Mesa " + id);
        return m;
    }

    private Categoria buscarCategoria(Long id) {
        Categoria c = categoriaRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Categoría no encontrada"));
        verificarPertenencia(c.getLocal(), "Categoría " + id);
        return c;
    }

    private Extra buscarExtra(Long id) {
        Extra e = extraRepository.findById(id)
                .orElseThrow(() -> new NotFoundException("Extra no encontrado"));
        verificarPertenencia(e.getLocal(), "Extra " + id);
        return e;
    }

    /** Compara locales por id (seguro con proxies lazy). */
    private static boolean esDelLocal(Local recurso, Local esperado) {
        return recurso != null && esperado != null && recurso.getId().equals(esperado.getId());
    }
}

