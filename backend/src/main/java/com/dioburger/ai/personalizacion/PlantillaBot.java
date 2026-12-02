package com.dioburger.ai.personalizacion;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.Emojis;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.EstiloCierre;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.LargoRespuesta;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.Registro;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.Tono;
import com.dioburger.ai.personalizacion.PersonalizacionBotDTO.Voz;

/**
 * Plantillas rápidas: presets que llenan solo la voz del bot (no tocan mensajes ni
 * datos del negocio, ni el nombre del bot). CLASICA = los defaults de Platto.
 */
public enum PlantillaBot {

    CLASICA("Clásica", "Cordial y breve, tuteando con vos. Es la voz por defecto de Platto.",
            Tono.AMABLE, Registro.VOS, Emojis.POCOS, LargoRespuesta.CORTO, EstiloCierre.NINGUNO),
    CANCHERA("Canchera", "Relajada y con onda, con emojis y cerrando con una invitación.",
            Tono.CANCHERO, Registro.VOS, Emojis.MUCHOS, LargoRespuesta.CORTO, EstiloCierre.INVITACION),
    PREMIUM("Premium", "Elegante, de usted, sin emojis y agradeciendo al cerrar.",
            Tono.ELEGANTE, Registro.USTED, Emojis.NINGUNO, LargoRespuesta.DETALLADO, EstiloCierre.AGRADECIMIENTO),
    AGIL("Ágil", "Al grano, respuestas mínimas y siempre empujando al siguiente paso.",
            Tono.DIRECTO, Registro.VOS, Emojis.NINGUNO, LargoRespuesta.MUY_CORTO, EstiloCierre.PREGUNTA);

    private final String nombre;
    private final String descripcion;
    private final Tono tono;
    private final Registro registro;
    private final Emojis emojis;
    private final LargoRespuesta largo;
    private final EstiloCierre cierre;

    PlantillaBot(String nombre, String descripcion, Tono tono, Registro registro, Emojis emojis,
                 LargoRespuesta largo, EstiloCierre cierre) {
        this.nombre = nombre;
        this.descripcion = descripcion;
        this.tono = tono;
        this.registro = registro;
        this.emojis = emojis;
        this.largo = largo;
        this.cierre = cierre;
    }

    public String getNombre() {
        return nombre;
    }

    public String getDescripcion() {
        return descripcion;
    }

    /** Voz del preset (sin nombre de bot: lo conserva el editor). */
    public Voz voz() {
        return new Voz(null, tono, registro, emojis, largo, cierre);
    }
}
