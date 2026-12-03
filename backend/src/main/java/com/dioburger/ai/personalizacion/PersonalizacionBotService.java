package com.dioburger.ai.personalizacion;

import com.dioburger.exception.NotFoundException;
import com.dioburger.model.entity.ConfiguracionLocal;
import com.dioburger.model.entity.Local;
import com.dioburger.repository.LocalRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Arrays;
import java.util.List;

/**
 * Lee y guarda la personalización del bot de un local (columna JSONB
 * {@code configuracion_local.personalizacion}, ADR-010). Siempre devuelve la versión
 * normalizada (con defaults), así el prompt y el editor ven lo mismo.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class PersonalizacionBotService {

    private final ObjectMapper objectMapper;
    private final LocalRepository localRepository;

    /** Personalización vigente del local, con defaults. Nunca lanza por JSON roto. */
    /**
     * Costo de envío del local para pedidos DELIVERY (ADR-015): el de la personalización si es
     * mayor a cero; si no, cero. Lo usan el alta de pedidos y el menú público.
     */
    public java.math.BigDecimal costoEnvio(Local local) {
        PersonalizacionBotDTO p = obtener(local);
        java.math.BigDecimal costo = p != null && p.getNegocio() != null ? p.getNegocio().getCostoEnvio() : null;
        return costo != null && costo.signum() > 0 ? costo : java.math.BigDecimal.ZERO;
    }

    public PersonalizacionBotDTO obtener(Local local) {
        ConfiguracionLocal config = local != null ? local.getConfiguracion() : null;
        if (config == null || config.getPersonalizacion() == null || config.getPersonalizacion().isBlank()) {
            return PersonalizacionBotDTO.defaults();
        }
        try {
            PersonalizacionBotDTO guardada = objectMapper.readValue(config.getPersonalizacion(), PersonalizacionBotDTO.class);
            return guardada != null ? guardada.conDefaults() : PersonalizacionBotDTO.defaults();
        } catch (JsonProcessingException e) {
            log.warn("⚠️ Personalización del bot ilegible para el local {}: se usan los defaults ({})",
                    local.getId(), e.getOriginalMessage());
            return PersonalizacionBotDTO.defaults();
        }
    }

    /** Reemplaza la personalización (PUT completo: lo que llega null vuelve al default). */
    @Transactional
    public PersonalizacionBotDTO guardar(Local local, PersonalizacionBotDTO dto) {
        ConfiguracionLocal config = local.getConfiguracion();
        if (config == null) {
            throw new NotFoundException("El local no tiene configuración");
        }
        PersonalizacionBotDTO normalizada = (dto != null ? dto : new PersonalizacionBotDTO()).conDefaults();
        try {
            config.setPersonalizacion(objectMapper.writeValueAsString(normalizada));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("No se pudo serializar la personalización del bot", e);
        }
        localRepository.save(local); // cascade -> configuración
        return normalizada;
    }

    public List<PlantillaDTO> plantillas() {
        return Arrays.stream(PlantillaBot.values())
                .map(p -> new PlantillaDTO(p, p.getNombre(), p.getDescripcion(), p.voz()))
                .toList();
    }

    /** Plantilla tal como la ve el editor. */
    public record PlantillaDTO(PlantillaBot id, String nombre, String descripcion, PersonalizacionBotDTO.Voz voz) {
    }
}
