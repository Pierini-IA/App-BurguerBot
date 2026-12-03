package com.dioburger.estados;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.model.entity.Local;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.Rol;
import com.dioburger.service.PedidoStateMachine;
import com.dioburger.service.PedidoStateMachine.Actor;
import com.dioburger.service.WebSocketService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static com.dioburger.model.enums.EstadoPedido.*;

/**
 * Estados editables v1 (ADR-017): lee y guarda cómo ve cada local las fases fijas del sistema
 * (nombre, color, aviso al cliente y pasos salteados), aplica plantillas por rubro y arma el
 * flujo efectivo que consume el front.
 *
 * <p>Un local sin filas (o con alguna fase faltante) se lee con la plantilla {@link
 * PlantillaEstados#CLASICO}: así los locales que crea el seed, o uno viejo, se comportan como
 * siempre sin migrar nada más.</p>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class EstadosLocalService {

    /** Fases del sistema, en el orden en que avanza un pedido (CONFIRMADO no es fase, ADR-015). */
    public static final List<EstadoPedido> FASES = List.of(
            PENDIENTE, EN_PREPARACION, LISTO, EN_CAMINO, ENTREGADO, CANCELADO);

    /** Variables que acepta el texto del aviso. */
    public static final List<String> VARIABLES = List.of("{nombre}", "{numero}", "{local}", "{total}");

    private static final Pattern VARIABLE = Pattern.compile("\\{([^{}]*)}");

    private static final Map<EstadoPedido, String> NOMBRE_SISTEMA = Map.of(
            PENDIENTE, "Nuevo",
            EN_PREPARACION, "En preparación",
            LISTO, "Listo",
            EN_CAMINO, "Despacho (en camino)",
            ENTREGADO, "Entregado",
            CANCELADO, "Cancelado");

    private static final Map<EstadoPedido, String> AYUDA = Map.of(
            PENDIENTE, "Entró el pedido y nadie lo empezó. No lleva aviso: el bot ya confirma el pedido al tomarlo.",
            EN_PREPARACION, "Se está preparando. Si lo salteás, el pedido pasa de nuevo a listo con un solo toque.",
            LISTO, "Terminado, espera el retiro o el reparto. El aviso sale solo en pedidos para retirar. "
                    + "Si lo salteás, el pedido pasa de preparación a en camino o entregado.",
            EN_CAMINO, "Solo delivery: el pedido salió con el repartidor. Si lo salteás, el delivery pasa directo a entregado.",
            ENTREGADO, "Final: el pedido se entregó.",
            CANCELADO, "Final: el pedido se anuló. El aviso sale cuando se cancela desde el panel.");

    private final EstadoLocalRepository repository;
    private final PedidoStateMachine stateMachine;
    private final PersonalizacionBotService personalizacionBotService;
    private final WebSocketService webSocketService;

    // ==================== Lectura ====================

    /** Configuración de las seis fases del local (lo que falte, con la plantilla Clásico). */
    @Transactional(readOnly = true)
    public Map<EstadoPedido, ConfigFase> configuracion(Local local) {
        Map<EstadoPedido, ConfigFase> config = new EnumMap<>(EstadoPedido.class);
        if (local != null && local.getId() != null) {
            for (EstadoLocal fila : repository.findByLocal_Id(local.getId())) {
                config.put(fila.getFase(), fila.aConfig());
            }
        }
        for (EstadoPedido fase : FASES) {
            config.putIfAbsent(fase, PlantillaEstados.CLASICO.fase(fase));
        }
        return config;
    }

    /** Pasos que el local saltea (vacío = flujo Clásico). */
    @Transactional(readOnly = true)
    public Set<EstadoPedido> fasesSalteadas(Local local) {
        Set<EstadoPedido> salteados = EnumSet.noneOf(EstadoPedido.class);
        configuracion(local).values().stream()
                .filter(ConfigFase::salteado)
                .filter(c -> PedidoStateMachine.SALTEABLES.contains(c.fase()))
                .forEach(c -> salteados.add(c.fase()));
        return salteados;
    }

    /** Flujo efectivo del local: fases con su presentación y transiciones para el panel. */
    @Transactional(readOnly = true)
    public EstadosLocalDTO.Flujo flujo(Local local) {
        Map<EstadoPedido, ConfigFase> config = configuracion(local);
        Set<EstadoPedido> salteados = EnumSet.noneOf(EstadoPedido.class);
        config.values().stream().filter(ConfigFase::salteado)
                .filter(c -> PedidoStateMachine.SALTEABLES.contains(c.fase()))
                .forEach(c -> salteados.add(c.fase()));

        List<EstadosLocalDTO.Fase> fases = FASES.stream().map(f -> {
            ConfigFase c = config.get(f);
            return new EstadosLocalDTO.Fase(f, c.nombre(), c.color(), c.avisoActivo(), c.avisoTexto(),
                    c.salteado(), PedidoStateMachine.SALTEABLES.contains(f), esAvisable(f),
                    NOMBRE_SISTEMA.get(f), AYUDA.get(f));
        }).toList();

        List<EstadosLocalDTO.Transicion> transiciones = stateMachine.transiciones(salteados).stream()
                .map(t -> new EstadosLocalDTO.Transicion(t.desde(), t.hacia(), rolesDelPanel(t.actores()),
                        t.hacia() == EN_CAMINO))
                .filter(t -> !t.roles().isEmpty())
                .toList();

        return new EstadosLocalDTO.Flujo(local != null ? local.getRubro() : null, fases, transiciones,
                PaletaEstados.TOKENS, VARIABLES);
    }

    /** Plantillas de estados y rubros disponibles. */
    public EstadosLocalDTO.Catalogo catalogo() {
        List<EstadosLocalDTO.Opcion> plantillas = Arrays.stream(PlantillaEstados.values())
                .map(p -> new EstadosLocalDTO.Opcion(p.name(), p.getNombre(), p.getDescripcion()))
                .toList();
        List<EstadosLocalDTO.Opcion> rubros = Arrays.stream(Rubro.values())
                .map(r -> new EstadosLocalDTO.Opcion(r.name(), r.getNombre(),
                        "Plantilla de estados: " + r.getPlantilla().getNombre()))
                .toList();
        return new EstadosLocalDTO.Catalogo(plantillas, rubros);
    }

    // ==================== Escritura ====================

    /**
     * Guarda la configuración de las fases que vengan (las que no vienen quedan como estaban).
     *
     * @throws IllegalArgumentException (400) fase repetida o inexistente, color fuera de la
     *         paleta, paso no salteable, saltear preparación y listo a la vez, aviso activo sin
     *         texto o en una fase sin aviso, o una variable desconocida en el texto
     */
    @Transactional
    public EstadosLocalDTO.Flujo guardar(Local local, EstadosLocalDTO.Guardar dto) {
        Map<EstadoPedido, ConfigFase> actual = configuracion(local);
        Set<EstadoPedido> vistas = EnumSet.noneOf(EstadoPedido.class);
        for (EstadosLocalDTO.FaseEditable f : dto.fases()) {
            if (f == null || f.fase() == null || !FASES.contains(f.fase())) {
                throw new IllegalArgumentException("Fase inválida: " + (f != null ? f.fase() : null)
                        + ". Las fases son " + FASES);
            }
            if (!vistas.add(f.fase())) {
                throw new IllegalArgumentException("La fase " + f.fase() + " vino repetida");
            }
            actual.put(f.fase(), validar(f));
        }
        validarConjunto(actual);
        persistir(local, actual);
        log.info("🎨 Estados del local {} actualizados", local.getId());
        avisarCambio(local);
        return flujo(local);
    }

    /** Reemplaza la configuración del local por la de una plantilla (todo editable después). */
    @Transactional
    public EstadosLocalDTO.Flujo aplicarPlantilla(Local local, PlantillaEstados plantilla) {
        Map<EstadoPedido, ConfigFase> config = new EnumMap<>(EstadoPedido.class);
        for (EstadoPedido fase : FASES) {
            config.put(fase, plantilla.fase(fase));
        }
        persistir(local, config);
        log.info("🎨 Local {}: plantilla de estados {} aplicada", local.getId(), plantilla);
        avisarCambio(local);
        return flujo(local);
    }

    /**
     * Alta de un local (superadmin, con el local ya guardado): precarga la plantilla de estados
     * del rubro y, si el bot no tiene saludo, el saludo sugerido. Sin rubro = Clásico.
     */
    @Transactional
    public void inicializarLocal(Local local, Rubro rubro) {
        PlantillaEstados plantilla = rubro != null ? rubro.getPlantilla() : PlantillaEstados.CLASICO;
        Map<EstadoPedido, ConfigFase> config = new EnumMap<>(EstadoPedido.class);
        for (EstadoPedido fase : FASES) {
            config.put(fase, plantilla.fase(fase));
        }
        persistir(local, config);

        if (plantilla.getSaludoBot() != null && local.getConfiguracion() != null) {
            PersonalizacionBotDTO personalizacion = personalizacionBotService.obtener(local);
            if (personalizacion.getMensajes().getSaludo() == null) {
                personalizacion.getMensajes().setSaludo(plantilla.getSaludoBot());
                personalizacionBotService.guardar(local, personalizacion);
            }
        }
    }

    // ==================== Auxiliares ====================

    private ConfigFase validar(EstadosLocalDTO.FaseEditable f) {
        EstadoPedido fase = f.fase();
        String nombre = f.nombre() == null ? "" : f.nombre().replaceAll("\\s+", " ").trim();
        if (nombre.isEmpty()) {
            throw new IllegalArgumentException("El nombre de " + NOMBRE_SISTEMA.get(fase) + " es obligatorio");
        }
        if (nombre.length() > 30) {
            throw new IllegalArgumentException("El nombre de " + NOMBRE_SISTEMA.get(fase) + " no puede superar 30 caracteres");
        }
        if (!PaletaEstados.esValido(f.color())) {
            throw new IllegalArgumentException("Color inválido para " + nombre + ". Opciones: " + PaletaEstados.TOKENS);
        }
        if (f.salteado() && !PedidoStateMachine.SALTEABLES.contains(fase)) {
            throw new IllegalArgumentException("El paso " + NOMBRE_SISTEMA.get(fase) + " no se puede saltear");
        }
        String texto = f.avisoTexto() == null ? null : f.avisoTexto().trim();
        if (texto != null && texto.isEmpty()) {
            texto = null;
        }
        if (texto != null && texto.length() > 300) {
            throw new IllegalArgumentException("El aviso de " + nombre + " no puede superar 300 caracteres");
        }
        if (f.avisoActivo()) {
            if (!esAvisable(fase)) {
                throw new IllegalArgumentException("La fase " + NOMBRE_SISTEMA.get(fase) + " no lleva aviso al cliente");
            }
            if (texto == null) {
                throw new IllegalArgumentException("Escribí el aviso de " + nombre + " o apagalo");
            }
        }
        if (texto != null) {
            Matcher m = VARIABLE.matcher(texto);
            while (m.find()) {
                if (!VARIABLES.contains(m.group())) {
                    throw new IllegalArgumentException("Variable desconocida en el aviso de " + nombre + ": "
                            + m.group() + ". Podés usar " + String.join(", ", VARIABLES));
                }
            }
        }
        return new ConfigFase(fase, nombre, f.color(), f.avisoActivo(), texto, f.salteado());
    }

    private static void validarConjunto(Map<EstadoPedido, ConfigFase> config) {
        if (config.get(EN_PREPARACION).salteado() && config.get(LISTO).salteado()) {
            throw new IllegalArgumentException(
                    "No podés saltear «" + config.get(EN_PREPARACION).nombre() + "» y «"
                            + config.get(LISTO).nombre() + "» a la vez: el pedido tiene que pasar por uno de los dos");
        }
    }

    private void persistir(Local local, Map<EstadoPedido, ConfigFase> config) {
        Map<EstadoPedido, EstadoLocal> filas = new EnumMap<>(EstadoPedido.class);
        repository.findByLocal_Id(local.getId()).forEach(f -> filas.put(f.getFase(), f));
        LocalDateTime ahora = LocalDateTime.now();
        for (EstadoPedido fase : FASES) {
            ConfigFase c = config.get(fase);
            EstadoLocal fila = filas.getOrDefault(fase, EstadoLocal.builder().local(local).fase(fase).build());
            fila.setNombre(c.nombre());
            fila.setColor(c.color());
            fila.setAvisoActivo(c.avisoActivo() && esAvisable(fase));
            fila.setAvisoTexto(c.avisoTexto());
            fila.setSalteado(c.salteado() && PedidoStateMachine.SALTEABLES.contains(fase));
            fila.setActualizadoEn(ahora);
            repository.save(fila);
        }
    }

    /** NUEVO no avisa: el pedido se crea por el bot (que ya lo confirma en la charla) o en el panel. */
    static boolean esAvisable(EstadoPedido fase) {
        return fase != PENDIENTE;
    }

    private static List<String> rolesDelPanel(Set<Actor> actores) {
        List<String> roles = new ArrayList<>();
        for (Actor a : Actor.values()) {
            if (!actores.contains(a)) {
                continue;
            }
            switch (a) {
                case SUPERADMIN -> roles.add(Rol.ROLE_SUPERADMIN.name());
                case ADMIN -> roles.add(Rol.ROLE_ADMIN.name());
                case COCINA -> roles.add(Rol.ROLE_COCINA.name());
                case MOSTRADOR -> roles.add(Rol.ROLE_MOSTRADOR.name());
                case MOZO -> roles.add(Rol.ROLE_MOZO.name());
                case BOT -> { /* el bot no usa el panel */ }
            }
        }
        return roles;
    }

    /** Los tableros abiertos recargan el flujo (después del commit, para que lean lo nuevo). */
    private void avisarCambio(Local local) {
        String telefono = local.getTelefono();
        Runnable enviar = () -> {
            try {
                webSocketService.notificarEstadosActualizados(telefono);
            } catch (Exception e) {
                log.warn("⚠️ No se pudo avisar el cambio de estados del local {}: {}", local.getId(), e.getMessage());
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    enviar.run();
                }
            });
        } else {
            enviar.run();
        }
    }
}
