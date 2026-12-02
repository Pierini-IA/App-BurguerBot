package com.dioburger.service;

import com.dioburger.config.ZonaHoraria;
import com.dioburger.exception.EstadoReservaInvalidoException;
import com.dioburger.exception.HorarioNoDisponibleException;
import com.dioburger.exception.NotFoundException;
import com.dioburger.exception.ReservaDuplicadaException;
import com.dioburger.mapper.ReservaMapper;
import com.dioburger.model.dto.ClienteDTO;
import com.dioburger.model.dto.ReservaDTO;
import com.dioburger.model.dto.ReservaResponseDTO;
import com.dioburger.model.entity.*;
import com.dioburger.model.enums.EstadoReserva;
import com.dioburger.repository.ClienteRepository;
import com.dioburger.repository.MesaRepository;
import com.dioburger.repository.ReservaRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.util.*;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

/**
 * Tests unitarios de ReservaService (L7, ADR-012): franja horaria, turnos, cupo, solapamiento,
 * asignación de mesas, estados e idempotencia por local. El solapamiento contra Postgres real
 * se prueba en {@code integration/ReservasIntegrationTest}.
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
@DisplayName("ReservaService - Tests Unitarios")
class ReservaServiceTest {

    static final String TEL = "549349366512";

    @Mock private ReservaRepository reservaRepository;
    @Mock private MesaRepository mesaRepository;
    @Mock private ClienteRepository clienteRepository;
    @Mock private ReservaMapper reservaMapper;
    @Mock private LocalService localService;

    @InjectMocks
    private ReservaService reservaService;

    private Local local;
    private ConfiguracionLocal config;
    private Cliente cliente;
    private Mesa mesa2p;
    private Mesa mesa4p;
    private Mesa mesa6p;
    private ReservaDTO dto;
    /** Un día futuro fijo a las 20:00 (turno válido: 19:00 + 2 × 30'). */
    private LocalDateTime hora;

    @BeforeEach
    void setUp() {
        local = new Local();
        local.setId(1L);
        local.setNombre("Dio Burger Central");
        local.setTelefono(TEL);

        config = new ConfiguracionLocal();
        config.setPermiteReservas(true);
        config.setHoraAperturaReservas(LocalTime.of(19, 0));
        config.setHoraCierreReservas(LocalTime.of(23, 0));
        config.setIntervaloMinutosReservas(30);
        config.setMaxReservasPorIntervalo(4);
        local.setConfiguracion(config);

        cliente = Cliente.builder().id(1L).nombre("Juan Pérez").telefono("549123456789").build();

        mesa2p = mesa(1L, 1, 2);
        mesa4p = mesa(2L, 2, 4);
        mesa6p = mesa(3L, 3, 6);

        hora = ZonaHoraria.hoy().plusDays(7).atTime(20, 0);
        dto = ReservaDTO.builder()
                .requestId("REQ-12345-abc")
                .cliente(ClienteDTO.builder().nombre("Juan Pérez").telefono("549123456789").build())
                .numeroPersonas(4)
                .horaReserva(hora)
                .observaciones("Mesa cerca de la ventana")
                .build();

        when(localService.buscarPorTelefono(TEL)).thenReturn(local);
        when(reservaRepository.findByRequestId(anyString())).thenReturn(Optional.empty());
        when(mesaRepository.findHabilitadasForUpdate(local)).thenReturn(List.of(mesa2p, mesa4p, mesa6p));
        when(reservaRepository.findMesasOcupadasEntre(any(), any(), any(), any())).thenReturn(Set.of());
        when(reservaRepository.countActivasEnTurno(any(), any(), any(), any())).thenReturn(0L);
        when(clienteRepository.findByLocalAndTelefono(any(), anyString())).thenReturn(Optional.of(cliente));
        when(reservaRepository.save(any(Reserva.class))).thenAnswer(inv -> inv.getArgument(0));
        when(reservaMapper.toResponseDTO(any(Reserva.class))).thenAnswer(inv -> {
            Reserva r = inv.getArgument(0);
            return ReservaResponseDTO.builder().id(r.getId()).estado(r.getEstado())
                    .horaReserva(r.getHoraReserva()).build();
        });
    }

    private Mesa mesa(Long id, int numero, int capacidad) {
        return Mesa.builder().id(id).numero(numero).capacidad(capacidad).disponible(true).local(local).build();
    }

    private Reserva guardada() {
        ArgumentCaptor<Reserva> captor = ArgumentCaptor.forClass(Reserva.class);
        verify(reservaRepository).save(captor.capture());
        return captor.getValue();
    }

    // ==================== CREAR ====================

    @Test
    @DisplayName("crea la reserva CONFIRMADA con el local propio y la mesa más chica que alcanza")
    void crea_conLocalYMesaJusta() {
        ReservaResponseDTO res = reservaService.crearReserva(TEL, dto);

        Reserva r = guardada();
        assertThat(r.getLocal()).isSameAs(local);
        assertThat(r.getEstado()).isEqualTo(EstadoReserva.CONFIRMADA);
        assertThat(r.getMesas()).containsExactly(mesa4p);
        assertThat(r.getGastoTotal()).isEqualByComparingTo("0");
        assertThat(res.getHoraFin()).isEqualTo(hora.plusMinutes(120));
    }

    @Test
    @DisplayName("no toca Mesa.disponible (la ocupación es por franja)")
    void noTocaDisponible() {
        reservaService.crearReserva(TEL, dto);
        assertThat(List.of(mesa2p, mesa4p, mesa6p)).allMatch(Mesa::getDisponible);
    }

    @Test
    @DisplayName("consulta el solapamiento con ventana (hora - duración, hora + duración) y estados activos")
    void consultaSolapamientoConDuracion() {
        reservaService.crearReserva(TEL, dto);
        verify(reservaRepository).findMesasOcupadasEntre(local, ReservaRepository.ESTADOS_ACTIVOS,
                hora.minusMinutes(120), hora.plusMinutes(120));
    }

    @Test
    @DisplayName("excluye las mesas ocupadas en la franja")
    void excluyeMesasOcupadas() {
        when(reservaRepository.findMesasOcupadasEntre(any(), any(), any(), any())).thenReturn(Set.of(2L));
        reservaService.crearReserva(TEL, dto);
        assertThat(guardada().getMesas()).containsExactly(mesa6p);
    }

    @Test
    @DisplayName("todas las mesas ocupadas en la franja → HorarioNoDisponible")
    void todasOcupadas() {
        when(reservaRepository.findMesasOcupadasEntre(any(), any(), any(), any())).thenReturn(Set.of(1L, 2L, 3L));
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.crearReserva(TEL, dto));
        verify(reservaRepository, never()).save(any());
    }

    @Test
    @DisplayName("grupo grande junta mesas de mayor a menor capacidad")
    void juntaMesas() {
        dto.setNumeroPersonas(9);
        reservaService.crearReserva(TEL, dto);
        assertThat(guardada().getMesas()).containsExactly(mesa6p, mesa4p);
    }

    @Test
    @DisplayName("capacidad total insuficiente → HorarioNoDisponible")
    void capacidadInsuficiente() {
        dto.setNumeroPersonas(13);
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.crearReserva(TEL, dto));
        verify(reservaRepository, never()).save(any());
    }

    @Test
    @DisplayName("idempotencia: mismo requestId en el mismo local devuelve la reserva existente")
    void idempotente() {
        Reserva existente = Reserva.builder().id(9L).local(local).requestId(dto.getRequestId())
                .estado(EstadoReserva.CONFIRMADA).horaReserva(hora).build();
        when(reservaRepository.findByRequestId(dto.getRequestId())).thenReturn(Optional.of(existente));

        ReservaResponseDTO res = reservaService.crearReserva(TEL, dto);

        assertEquals(9L, res.getId());
        verify(reservaRepository, never()).save(any());
    }

    @Test
    @DisplayName("requestId usado en otro local → ReservaDuplicada (no devuelve la reserva ajena)")
    void requestIdDeOtroLocal() {
        Local otro = Local.builder().id(2L).build();
        Reserva ajena = Reserva.builder().id(9L).local(otro).requestId(dto.getRequestId()).build();
        when(reservaRepository.findByRequestId(dto.getRequestId())).thenReturn(Optional.of(ajena));

        assertThrows(ReservaDuplicadaException.class, () -> reservaService.crearReserva(TEL, dto));
        verify(reservaMapper, never()).toResponseDTO(any());
    }

    @Test
    @DisplayName("local que no acepta reservas → IllegalArgument (400)")
    void localSinReservas() {
        config.setPermiteReservas(false);
        assertThrows(IllegalArgumentException.class, () -> reservaService.crearReserva(TEL, dto));
        verify(reservaRepository, never()).save(any());
    }

    @Test
    @DisplayName("cliente nuevo se crea")
    void clienteNuevo() {
        when(clienteRepository.findByLocalAndTelefono(any(), anyString())).thenReturn(Optional.empty());
        when(clienteRepository.save(any(Cliente.class))).thenAnswer(inv -> inv.getArgument(0));

        reservaService.crearReserva(TEL, dto);

        verify(clienteRepository).save(argThat(c -> "549123456789".equals(c.getTelefono())));
    }

    @Test
    @DisplayName("turno lleno (maxReservasPorIntervalo) → HorarioNoDisponible")
    void turnoLleno() {
        when(reservaRepository.countActivasEnTurno(eq(local), any(), eq(hora), eq(hora.plusMinutes(30)))).thenReturn(4L);
        HorarioNoDisponibleException ex = assertThrows(HorarioNoDisponibleException.class,
                () -> reservaService.crearReserva(TEL, dto));
        assertThat(ex.getMessage()).contains("máximo");
    }

    // ==================== HORARIO ====================

    @Test
    @DisplayName("antes de la apertura → fuera de horario")
    void antesDeApertura() {
        dto.setHoraReserva(hora.withHour(18).withMinute(30));
        HorarioNoDisponibleException ex = assertThrows(HorarioNoDisponibleException.class,
                () -> reservaService.crearReserva(TEL, dto));
        assertThat(ex.getMessage()).contains("19:00").contains("23:00");
    }

    @Test
    @DisplayName("a la hora de cierre → fuera de horario (cierre exclusivo)")
    void enCierre() {
        dto.setHoraReserva(hora.withHour(23).withMinute(0));
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.crearReserva(TEL, dto));
    }

    @Test
    @DisplayName("hora no alineada al turno → HorarioNoDisponible")
    void noAlineada() {
        dto.setHoraReserva(hora.withMinute(15));
        HorarioNoDisponibleException ex = assertThrows(HorarioNoDisponibleException.class,
                () -> reservaService.crearReserva(TEL, dto));
        assertThat(ex.getMessage()).contains("30 minutos");
    }

    @Test
    @DisplayName("hora en el pasado → HorarioNoDisponible")
    void enElPasado() {
        dto.setHoraReserva(ZonaHoraria.hoy().minusDays(1).atTime(20, 0));
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.crearReserva(TEL, dto));
    }

    @Test
    @DisplayName("franja que cruza la medianoche (12:00–00:00 y 20:00–02:00)")
    void cruzaMedianoche() {
        LocalDate dia = ZonaHoraria.hoy().plusDays(7);
        config.setHoraAperturaReservas(LocalTime.of(12, 0));
        config.setHoraCierreReservas(LocalTime.MIDNIGHT);
        assertDoesNotThrow(() -> reservaService.validarHorario(config, dia.atTime(23, 30)));
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.validarHorario(config, dia.atTime(11, 30)));

        config.setHoraAperturaReservas(LocalTime.of(20, 0));
        config.setHoraCierreReservas(LocalTime.of(2, 0));
        assertDoesNotThrow(() -> reservaService.validarHorario(config, dia.atTime(1, 30)));
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.validarHorario(config, dia.atTime(2, 0)));
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.validarHorario(config, dia.atTime(1, 45)));
    }

    @Test
    @DisplayName("sin horario de reservas configurado → HorarioNoDisponible")
    void sinHorario() {
        config.setHoraAperturaReservas(null);
        assertThrows(HorarioNoDisponibleException.class, () -> reservaService.crearReserva(TEL, dto));
    }

    @Test
    @DisplayName("duración de respaldo 120' sin configuración o con un valor fuera de [15, 480]")
    void duracionDefault() {
        assertThat(ReservaService.duracionReserva((ConfiguracionLocal) null)).isEqualTo(Duration.ofMinutes(120));
        config.setDuracionReservaMinutos(null);
        assertThat(ReservaService.duracionReserva(config)).isEqualTo(Duration.ofMinutes(120));
        config.setDuracionReservaMinutos(5);
        assertThat(ReservaService.duracionReserva(config)).isEqualTo(Duration.ofMinutes(120));
        config.setDuracionReservaMinutos(600);
        assertThat(ReservaService.duracionReserva(config)).isEqualTo(Duration.ofMinutes(120));
        config.setDuracionReservaMinutos(90);
        assertThat(ReservaService.duracionReserva(local)).isEqualTo(Duration.ofMinutes(90));
    }

    @Test
    @DisplayName("duración por local: la ventana de solapamiento y horaFin usan la del local (ADR-015)")
    void duracionPorLocal() {
        config.setDuracionReservaMinutos(90);

        ReservaResponseDTO res = reservaService.crearReserva(TEL, dto);

        verify(reservaRepository).findMesasOcupadasEntre(local, ReservaRepository.ESTADOS_ACTIVOS,
                hora.minusMinutes(90), hora.plusMinutes(90));
        assertThat(res.getHoraFin()).isEqualTo(hora.plusMinutes(90));
    }

    @Test
    @DisplayName("duración por local: solo se valida el inicio (22:30 con cierre 23:00 y 3 h de duración)")
    void duracionSoloValidaInicio() {
        config.setDuracionReservaMinutos(180);
        dto.setHoraReserva(hora.withHour(22).withMinute(30));

        ReservaResponseDTO res = reservaService.crearReserva(TEL, dto);

        assertThat(res.getHoraFin()).isEqualTo(hora.withHour(22).withMinute(30).plusMinutes(180));
    }

    // ==================== ESTADO ====================

    @ParameterizedTest(name = "registrarGasto desde {0} → FINALIZADA")
    @EnumSource(value = EstadoReserva.class, names = {"CONFIRMADA", "OCUPADA"})
    void registrarGasto_ok(EstadoReserva estado) {
        Reserva r = Reserva.builder().id(1L).estado(estado).horaReserva(hora).build();
        when(reservaRepository.findById(1L)).thenReturn(Optional.of(r));

        reservaService.registrarGasto(1L, new BigDecimal("15000"));

        assertThat(r.getEstado()).isEqualTo(EstadoReserva.FINALIZADA);
        assertThat(r.getGastoTotal()).isEqualByComparingTo("15000");
    }

    @ParameterizedTest(name = "registrarGasto desde {0} → 409")
    @EnumSource(value = EstadoReserva.class, names = {"FINALIZADA", "CANCELADA"})
    void registrarGasto_estadoInvalido(EstadoReserva estado) {
        Reserva r = Reserva.builder().id(1L).estado(estado).gastoTotal(BigDecimal.TEN).build();
        when(reservaRepository.findById(1L)).thenReturn(Optional.of(r));

        assertThrows(EstadoReservaInvalidoException.class,
                () -> reservaService.registrarGasto(1L, new BigDecimal("15000")));
        assertThat(r.getEstado()).isEqualTo(estado);
        assertThat(r.getGastoTotal()).isEqualByComparingTo("10");
        verify(reservaRepository, never()).save(any());
    }

    @Test
    @DisplayName("registrarGasto negativo → IllegalArgument (400)")
    void registrarGasto_negativo() {
        assertThrows(IllegalArgumentException.class,
                () -> reservaService.registrarGasto(1L, new BigDecimal("-1")));
    }

    @Test
    @DisplayName("registrarGasto de reserva inexistente → NotFound")
    void registrarGasto_noExiste() {
        when(reservaRepository.findById(999L)).thenReturn(Optional.empty());
        assertThrows(NotFoundException.class, () -> reservaService.registrarGasto(999L, BigDecimal.TEN));
    }

    @ParameterizedTest(name = "cancelar desde {0} → CANCELADA")
    @EnumSource(value = EstadoReserva.class, names = {"CONFIRMADA", "OCUPADA"})
    void cancelar_ok(EstadoReserva estado) {
        Reserva r = Reserva.builder().id(1L).estado(estado).horaReserva(hora).build();
        when(reservaRepository.findById(1L)).thenReturn(Optional.of(r));

        reservaService.cancelarReserva(1L);

        assertThat(r.getEstado()).isEqualTo(EstadoReserva.CANCELADA);
    }

    @ParameterizedTest(name = "cancelar desde {0} → 409")
    @EnumSource(value = EstadoReserva.class, names = {"FINALIZADA", "CANCELADA"})
    void cancelar_estadoInvalido(EstadoReserva estado) {
        Reserva r = Reserva.builder().id(1L).estado(estado).build();
        when(reservaRepository.findById(1L)).thenReturn(Optional.of(r));

        assertThrows(EstadoReservaInvalidoException.class, () -> reservaService.cancelarReserva(1L));
        assertThat(r.getEstado()).isEqualTo(estado);
    }

    @Test
    @DisplayName("cancelar reserva inexistente → NotFound")
    void cancelar_noExiste() {
        when(reservaRepository.findById(999L)).thenReturn(Optional.empty());
        assertThrows(NotFoundException.class, () -> reservaService.cancelarReserva(999L));
    }

    // ==================== CONSULTAS ====================

    @Test
    @DisplayName("obtenerReservaPorId busca dentro del local")
    void obtener_porLocal() {
        Reserva r = Reserva.builder().id(1L).local(local).horaReserva(hora).build();
        when(reservaRepository.findByIdAndLocal(1L, local)).thenReturn(Optional.of(r));

        assertEquals(1L, reservaService.obtenerReservaPorId(TEL, 1L).getId());
    }

    @Test
    @DisplayName("obtenerReservaPorId de otro local (o inexistente) → NotFound")
    void obtener_otroLocal() {
        when(reservaRepository.findByIdAndLocal(1L, local)).thenReturn(Optional.empty());
        assertThrows(NotFoundException.class, () -> reservaService.obtenerReservaPorId(TEL, 1L));
    }

    @Test
    @DisplayName("listarReservas usa [desde 00:00, hasta+1 00:00)")
    void listar_rango() {
        LocalDate d = LocalDate.of(2026, 12, 2);
        when(reservaRepository.findDelLocalEntre(any(), any(), any())).thenReturn(List.of());

        reservaService.listarReservas(local, d, d.plusDays(2));

        verify(reservaRepository).findDelLocalEntre(local, d.atStartOfDay(), d.plusDays(3).atStartOfDay());
    }
}
