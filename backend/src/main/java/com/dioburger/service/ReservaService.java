package com.dioburger.service;

import com.dioburger.config.ZonaHoraria;
import com.dioburger.exception.EstadoReservaInvalidoException;
import com.dioburger.exception.HorarioNoDisponibleException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.exception.ReservaDuplicadaException;
import com.dioburger.mapper.ReservaMapper;
import com.dioburger.model.dto.ReservaDTO;
import com.dioburger.model.dto.ReservaResponseDTO;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.EstadoReserva;
import com.dioburger.repository.*;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.*;
import java.util.stream.Collectors;

/**
 * Reservas de mesas (capa L7, ADR-012).
 *
 * <ul>
 *   <li>La reserva guarda su local (V15); el aislamiento por tenant se hace con esa columna.</li>
 *   <li>Una reserva ocupa sus mesas durante una franja {@code [hora, hora + duración)}; la
 *       duración es de cada local ({@code configuracion_local.duracion_reserva_minutos}, V18,
 *       por defecto 120; ADR-015). Solo se valida que el inicio caiga en el horario.
 *       Una mesa está libre para una franja si no tiene reservas activas (CONFIRMADA u
 *       OCUPADA) que se solapen. {@code Mesa.disponible} ya no se toca: significa "mesa
 *       habilitada para reservar".</li>
 *   <li>La hora tiene que caer dentro del horario de reservas del local, alineada a un turno
 *       (apertura + k × intervalo), no en el pasado (hora argentina) y con cupo en el turno
 *       ({@code maxReservasPorIntervalo}).</li>
 *   <li>Registrar gasto y cancelar solo desde CONFIRMADA u OCUPADA; si no → 409.</li>
 * </ul>
 *
 * @author Dio Burger Team
 * @version 2.0
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ReservaService {

    /** Duración de respaldo si el local no tiene configuración o el valor es inválido. */
    public static final int DURACION_DEFAULT_MINUTOS = 120;

    /** Rango válido de la duración por local (mismo CHECK que V18 y que el DTO). */
    public static final int DURACION_MIN_MINUTOS = 15;
    public static final int DURACION_MAX_MINUTOS = 480;

    /** Estados desde los que se puede cancelar o registrar el gasto. */
    private static final Set<EstadoReserva> ESTADOS_ABIERTOS =
            EnumSet.of(EstadoReserva.CONFIRMADA, EstadoReserva.OCUPADA);

    private final ReservaRepository reservaRepository;
    private final MesaRepository mesaRepository;
    private final ClienteRepository clienteRepository;
    private final ReservaMapper reservaMapper;
    private final LocalService localService;

    /**
     * Duración efectiva de una reserva en el local: {@code configuracion_local.duracion_reserva_minutos}
     * (ADR-015). Si no hay configuración o el valor está fuera de [15, 480], 120 minutos.
     */
    public static Duration duracionReserva(ConfiguracionLocal config) {
        Integer minutos = config != null ? config.getDuracionReservaMinutos() : null;
        if (minutos == null || minutos < DURACION_MIN_MINUTOS || minutos > DURACION_MAX_MINUTOS) {
            minutos = DURACION_DEFAULT_MINUTOS;
        }
        return Duration.ofMinutes(minutos);
    }

    /** Duración efectiva de una reserva en el local (ver {@link #duracionReserva(ConfiguracionLocal)}). */
    public static Duration duracionReserva(Local local) {
        return duracionReserva(local != null ? local.getConfiguracion() : null);
    }

    // ==================== CREAR ====================

    /**
     * Crea una reserva asignando mesas libres en la franja pedida. Idempotente por
     * {@code requestId} dentro del mismo local.
     *
     * @throws NotFoundException si el local no existe
     * @throws ReservaDuplicadaException si el requestId ya se usó en otro local
     * @throws IllegalArgumentException si el local no acepta reservas o faltan datos (400)
     * @throws HorarioNoDisponibleException fuera de horario, en el pasado, turno lleno o sin mesas (400)
     */
    @Transactional
    public ReservaResponseDTO crearReserva(String telefonoLocal, ReservaDTO dto) {
        log.info("Iniciando creación de reserva para {} personas en {}",
                dto.getNumeroPersonas(), telefonoLocal);

        Local local = localService.buscarPorTelefono(telefonoLocal);

        // 1. Idempotencia (solo dentro del mismo local: no se devuelve una reserva ajena)
        Optional<Reserva> existente = reservaRepository.findByRequestId(dto.getRequestId());
        if (existente.isPresent()) {
            Reserva r = existente.get();
            if (r.getLocal() == null || !Objects.equals(r.getLocal().getId(), local.getId())) {
                throw new ReservaDuplicadaException("El requestId ya fue usado");
            }
            log.warn("Reserva duplicada detectada con requestId: {}", dto.getRequestId());
            return toDTO(r);
        }

        // 2. El local acepta reservas
        ConfiguracionLocal config = local.getConfiguracion();
        if (config == null || !Boolean.TRUE.equals(config.getPermiteReservas())) {
            throw new IllegalArgumentException("El local no acepta reservas actualmente");
        }
        if (dto.getNumeroPersonas() == null || dto.getNumeroPersonas() <= 0) {
            throw new IllegalArgumentException("El número de personas debe ser mayor a 0");
        }

        // 3. Horario: dentro de la franja de reservas, alineado a un turno, no en el pasado
        LocalDateTime hora = dto.getHoraReserva();
        validarHorario(config, hora);

        // 4. Lock de las mesas del local: serializa reservas simultáneas del mismo local
        List<Mesa> habilitadas = new ArrayList<>(mesaRepository.findHabilitadasForUpdate(local));

        // 5. Cupo del turno
        Integer intervalo = config.getIntervaloMinutosReservas();
        Integer maxPorTurno = config.getMaxReservasPorIntervalo();
        if (maxPorTurno != null && maxPorTurno > 0) {
            LocalDateTime finTurno = hora.plusMinutes(intervalo != null && intervalo > 0 ? intervalo : 1);
            long enTurno = reservaRepository.countActivasEnTurno(
                    local, ReservaRepository.ESTADOS_ACTIVOS, hora, finTurno);
            if (enTurno >= maxPorTurno) {
                throw new HorarioNoDisponibleException(String.format(
                        "El turno de las %s ya tiene el máximo de %d reservas", hora.toLocalTime(), maxPorTurno));
            }
        }

        // 6. Mesas libres en la franja (sin reservas activas que se solapen)
        Duration duracion = duracionReserva(config);
        Set<Long> ocupadas = reservaRepository.findMesasOcupadasEntre(
                local, ReservaRepository.ESTADOS_ACTIVOS, hora.minus(duracion), hora.plus(duracion));
        List<Mesa> libres = habilitadas.stream()
                .filter(m -> !ocupadas.contains(m.getId()))
                .collect(Collectors.toCollection(ArrayList::new));

        if (libres.isEmpty()) {
            throw new HorarioNoDisponibleException("No hay mesas libres para ese horario");
        }

        Set<Mesa> mesasAsignadas = asignarMesas(libres, dto.getNumeroPersonas());
        if (mesasAsignadas.isEmpty()) {
            throw new HorarioNoDisponibleException(
                    String.format("No hay mesas libres para %d personas en ese horario", dto.getNumeroPersonas()));
        }

        // 7. Cliente (único por local + teléfono, ADR-015)
        Cliente cliente = clienteRepository.findByLocalAndTelefono(local, dto.getCliente().getTelefono())
                .orElseGet(() -> {
                    Cliente nuevo = new Cliente();
                    nuevo.setLocal(local);
                    nuevo.setNombre(dto.getCliente().getNombre());
                    nuevo.setTelefono(dto.getCliente().getTelefono());
                    return clienteRepository.save(nuevo);
                });

        // 8. Guardar
        Reserva reserva = new Reserva();
        reserva.setLocal(local);
        reserva.setCliente(cliente);
        reserva.setMesas(mesasAsignadas);
        reserva.setHoraReserva(hora);
        reserva.setNumeroPersonas(dto.getNumeroPersonas());
        reserva.setObservaciones(dto.getObservaciones());
        reserva.setRequestId(dto.getRequestId());
        reserva.setEstado(EstadoReserva.CONFIRMADA);
        reserva.setGastoTotal(BigDecimal.ZERO);

        Reserva guardada = reservaRepository.save(reserva);

        log.info("Reserva creada: ID={}, Local={}, Mesas={}, Hora={}",
                guardada.getId(), local.getId(),
                mesasAsignadas.stream().map(Mesa::getNumero).toList(), hora);

        return toDTO(guardada);
    }

    /**
     * Valida la hora contra el horario de reservas del local (hora argentina).
     *
     * <p>La franja es {@code [horaAperturaReservas, horaCierreReservas)}. Si el cierre es menor o
     * igual a la apertura, la franja cruza la medianoche (12:00–00:00 termina a la medianoche;
     * apertura = cierre es todo el día). Los turnos empiezan en apertura + k × intervalo.</p>
     */
    void validarHorario(ConfiguracionLocal config, LocalDateTime hora) {
        if (hora == null) {
            throw new IllegalArgumentException("La hora de la reserva es obligatoria");
        }
        if (hora.isBefore(ZonaHoraria.ahora())) {
            throw new HorarioNoDisponibleException("No se puede reservar en una hora que ya pasó");
        }

        LocalTime apertura = config.getHoraAperturaReservas();
        LocalTime cierre = config.getHoraCierreReservas();
        if (apertura == null || cierre == null) {
            throw new HorarioNoDisponibleException("El local no tiene configurado el horario de reservas");
        }

        LocalTime t = hora.toLocalTime();
        LocalDate dia = hora.toLocalDate();
        LocalDateTime inicioJornada;
        if (cierre.isAfter(apertura)) {
            if (t.isBefore(apertura) || !t.isBefore(cierre)) {
                throw fueraDeHorario(apertura, cierre);
            }
            inicioJornada = dia.atTime(apertura);
        } else if (!t.isBefore(apertura)) {
            inicioJornada = dia.atTime(apertura);
        } else if (t.isBefore(cierre)) {
            inicioJornada = dia.minusDays(1).atTime(apertura);
        } else {
            throw fueraDeHorario(apertura, cierre);
        }

        Integer intervalo = config.getIntervaloMinutosReservas();
        if (intervalo != null && intervalo > 0) {
            Duration desdeApertura = Duration.between(inicioJornada, hora);
            boolean alineada = desdeApertura.toSecondsPart() == 0 && desdeApertura.toNanosPart() == 0
                    && desdeApertura.toMinutes() % intervalo == 0;
            if (!alineada) {
                throw new HorarioNoDisponibleException(String.format(
                        "Las reservas se toman en turnos de %d minutos desde las %s", intervalo, apertura));
            }
        }
    }

    private static HorarioNoDisponibleException fueraDeHorario(LocalTime apertura, LocalTime cierre) {
        return new HorarioNoDisponibleException(String.format(
                "El horario de reservas es de %s a %s", apertura, cierre));
    }

    /**
     * Asigna mesas para un grupo. Si una sola mesa alcanza, usa la más chica que alcance; si no,
     * junta mesas de mayor a menor capacidad (menos mesas posibles con la estrategia greedy).
     *
     * @return mesas asignadas (vacío si la capacidad total no alcanza)
     */
    Set<Mesa> asignarMesas(List<Mesa> libres, Integer numeroPersonas) {
        Optional<Mesa> unica = libres.stream()
                .filter(m -> m.getCapacidad() >= numeroPersonas)
                .min(Comparator.comparing(Mesa::getCapacidad).thenComparing(Mesa::getNumero));
        if (unica.isPresent()) {
            return new LinkedHashSet<>(List.of(unica.get()));
        }

        List<Mesa> porCapacidad = new ArrayList<>(libres);
        porCapacidad.sort(Comparator.comparing(Mesa::getCapacidad).reversed().thenComparing(Mesa::getNumero));
        Set<Mesa> seleccionadas = new LinkedHashSet<>();
        int capacidad = 0;
        for (Mesa mesa : porCapacidad) {
            if (capacidad >= numeroPersonas) {
                break;
            }
            seleccionadas.add(mesa);
            capacidad += mesa.getCapacidad();
        }
        return capacidad >= numeroPersonas ? seleccionadas : Collections.emptySet();
    }

    // ==================== ESTADO ====================

    /**
     * Registra el gasto total de una reserva y la marca FINALIZADA.
     *
     * @throws NotFoundException si la reserva no existe
     * @throws IllegalArgumentException si el gasto es nulo o negativo (400)
     * @throws EstadoReservaInvalidoException si no está CONFIRMADA u OCUPADA (409)
     */
    @Transactional
    public ReservaResponseDTO registrarGasto(Long reservaId, BigDecimal gasto) {
        if (gasto == null || gasto.signum() < 0) {
            throw new IllegalArgumentException("El gasto no puede ser negativo");
        }
        Reserva reserva = buscar(reservaId);
        exigirAbierta(reserva, "registrar el gasto de");

        reserva.setGastoTotal(gasto);
        reserva.setEstado(EstadoReserva.FINALIZADA);
        log.info("Reserva {} finalizada con gasto ${}", reservaId, gasto);
        return toDTO(reservaRepository.save(reserva));
    }

    /**
     * Cancela una reserva: sus mesas quedan libres para esa franja.
     *
     * @throws NotFoundException si la reserva no existe
     * @throws EstadoReservaInvalidoException si no está CONFIRMADA u OCUPADA (409)
     */
    @Transactional
    public ReservaResponseDTO cancelarReserva(Long reservaId) {
        Reserva reserva = buscar(reservaId);
        exigirAbierta(reserva, "cancelar");

        reserva.setEstado(EstadoReserva.CANCELADA);
        log.info("Reserva {} cancelada", reservaId);
        return toDTO(reservaRepository.save(reserva));
    }

    private void exigirAbierta(Reserva reserva, String accion) {
        if (!ESTADOS_ABIERTOS.contains(reserva.getEstado())) {
            throw new EstadoReservaInvalidoException(String.format(
                    "No se puede %s una reserva %s", accion, reserva.getEstado()));
        }
    }

    private Reserva buscar(Long reservaId) {
        return reservaRepository.findById(reservaId)
                .orElseThrow(() -> new NotFoundException("Reserva no encontrada con ID: " + reservaId));
    }

    // ==================== CONSULTAS ====================

    /**
     * Reserva por id dentro del local (404 si no existe o es de otro local).
     */
    @Transactional(readOnly = true)
    public ReservaResponseDTO obtenerReservaPorId(String telefonoLocal, Long reservaId) {
        Local local = localService.buscarPorTelefono(telefonoLocal);
        Reserva reserva = reservaRepository.findByIdAndLocal(reservaId, local)
                .orElseThrow(() -> new NotFoundException("Reserva no encontrada con ID: " + reservaId));
        return toDTO(reserva);
    }

    /**
     * Reservas del local entre dos días (ambos inclusive), ordenadas por hora.
     */
    @Transactional(readOnly = true)
    public List<ReservaResponseDTO> listarReservas(Local local, LocalDate desde, LocalDate hasta) {
        LocalDate fin = hasta != null ? hasta : desde;
        return reservaRepository.findDelLocalEntre(local, desde.atStartOfDay(), fin.plusDays(1).atStartOfDay())
                .stream()
                .map(this::toDTO)
                .toList();
    }

    private ReservaResponseDTO toDTO(Reserva reserva) {
        ReservaResponseDTO dto = reservaMapper.toResponseDTO(reserva);
        if (dto != null && reserva.getHoraReserva() != null) {
            dto.setHoraFin(reserva.getHoraReserva().plus(duracionReserva(reserva.getLocal())));
        }
        return dto;
    }
}
