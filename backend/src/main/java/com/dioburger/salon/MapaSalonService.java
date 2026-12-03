package com.dioburger.salon;

import com.dioburger.exception.NotFoundException;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Mesa;
import com.dioburger.model.enums.FormaMesa;
import com.dioburger.repository.MesaRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Mapa del salón (ADR-024): dónde está cada mesa en una grilla lógica de
 * {@link Mesa#MAPA_COLUMNAS} x {@link Mesa#MAPA_FILAS} celdas, su forma y su sector.
 *
 * <p>El admin arma el mapa entero en pantalla y lo guarda de una: {@link #guardar} recibe todas
 * las mesas que cambió y valida el resultado final (pertenencia, límites y que dos mesas no
 * compartan celda) antes de escribir nada.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class MapaSalonService {

    static final int SECTOR_MAX = 40;

    private final MesaRepository mesaRepository;

    /** Una mesa del mapa tal como la manda el front. posX y posY en null = sin ubicar. */
    public record PosicionMesa(Long id, Integer posX, Integer posY, String forma, String sector) {
    }

    /**
     * Guarda posiciones, forma y sector. Las mesas del local que no vienen en la lista quedan
     * como estaban (y cuentan para el choque de celdas).
     *
     * @return todas las mesas del local, por número
     * @throws NotFoundException        alguna mesa no existe o es de otro local (404)
     * @throws IllegalArgumentException mesa repetida, posición fuera de la grilla o a medias,
     *                                  forma inválida, sector muy largo o dos mesas en la misma
     *                                  celda (400)
     */
    @Transactional
    public List<Mesa> guardar(Local local, List<PosicionMesa> posiciones) {
        if (posiciones == null) {
            throw new IllegalArgumentException("Mandá la lista de mesas del mapa");
        }
        Map<Long, Mesa> mesas = new HashMap<>();
        for (Mesa mesa : mesaRepository.findByLocal(local)) {
            mesas.put(mesa.getId(), mesa);
        }

        // 1. Validar todo sin tocar las entidades: si algo falla no queda nada a medio escribir.
        Map<Long, PosicionMesa> cambios = new HashMap<>();
        for (PosicionMesa p : posiciones) {
            if (p == null || p.id() == null) {
                throw new IllegalArgumentException("Hay una mesa sin id");
            }
            Mesa mesa = mesas.get(p.id());
            if (mesa == null) {
                // Otro local o inexistente: mismo 404 en los dos casos (ADR-001).
                throw new NotFoundException("Mesa " + p.id() + " no encontrada");
            }
            if (cambios.containsKey(p.id())) {
                throw new IllegalArgumentException("La mesa " + mesa.getNumero() + " viene repetida");
            }
            validarPosicion(mesa, p.posX(), p.posY());
            cambios.put(p.id(), new PosicionMesa(p.id(), p.posX(), p.posY(),
                    parsearForma(p.forma()).name(), normalizarSector(p.sector())));
        }

        // 2. Choques sobre el estado final (incluye las mesas que no vinieron en la lista).
        List<Mesa> ordenadas = mesas.values().stream().sorted(Comparator.comparing(Mesa::getNumero)).toList();
        Map<String, Mesa> ocupadas = new HashMap<>();
        for (Mesa mesa : ordenadas) {
            PosicionMesa cambio = cambios.get(mesa.getId());
            Integer x = cambio != null ? cambio.posX() : mesa.getPosX();
            Integer y = cambio != null ? cambio.posY() : mesa.getPosY();
            if (x == null || y == null) {
                continue;
            }
            Mesa otra = ocupadas.putIfAbsent(x + ":" + y, mesa);
            if (otra != null) {
                throw new IllegalArgumentException("Las mesas " + otra.getNumero() + " y " + mesa.getNumero()
                        + " quedaron en el mismo lugar del mapa");
            }
        }

        // 3. Escribir.
        for (Mesa mesa : ordenadas) {
            PosicionMesa cambio = cambios.get(mesa.getId());
            if (cambio != null) {
                mesa.setPosX(cambio.posX());
                mesa.setPosY(cambio.posY());
                mesa.setForma(FormaMesa.valueOf(cambio.forma()));
                mesa.setSector(cambio.sector());
            }
        }
        mesaRepository.saveAll(ordenadas);
        log.info("🗺️ Mapa del salón guardado en el local {} ({} mesas cambiadas)", local.getId(), posiciones.size());
        return ordenadas;
    }

    private static void validarPosicion(Mesa mesa, Integer x, Integer y) {
        if (x == null && y == null) {
            return;
        }
        if (x == null || y == null) {
            throw new IllegalArgumentException("La mesa " + mesa.getNumero() + " tiene la posición incompleta");
        }
        if (x < 0 || x >= Mesa.MAPA_COLUMNAS || y < 0 || y >= Mesa.MAPA_FILAS) {
            throw new IllegalArgumentException("La mesa " + mesa.getNumero() + " quedó fuera del mapa");
        }
    }

    private static FormaMesa parsearForma(String valor) {
        if (valor == null || valor.isBlank()) {
            return FormaMesa.CUADRADA;
        }
        try {
            return FormaMesa.valueOf(valor.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Forma de mesa inválida: " + valor);
        }
    }

    private static String normalizarSector(String sector) {
        if (sector == null || sector.isBlank()) {
            return null;
        }
        String limpio = sector.trim();
        if (limpio.length() > SECTOR_MAX) {
            throw new IllegalArgumentException("El sector puede tener hasta " + SECTOR_MAX + " caracteres");
        }
        return limpio;
    }
}
