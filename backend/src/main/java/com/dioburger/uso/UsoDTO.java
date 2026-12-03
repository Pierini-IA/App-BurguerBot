package com.dioburger.uso;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/**
 * Contratos de {@code /api/local/uso} y {@code /api/superadmin/uso} (ADR-020). Los nombres de los
 * campos son los que consume el panel: no renombrar sin cambiar el front.
 */
public final class UsoDTO {

    private UsoDTO() {
    }

    /**
     * Totales del canal de un local en un mes.
     *
     * @param conversaciones           ventanas de 24 h en las que el cliente escribió (ver ADR-020)
     * @param mensajesCliente          mensajes que mandaron los clientes
     * @param mensajesBot              respuestas del bot que Meta aceptó (las FALLIDO no cuentan)
     * @param mensajesPersona          respuestas a mano desde el inbox que Meta aceptó
     * @param pedidosBot               pedidos tomados por el bot, sin los cancelados
     * @param ventasBot                total de esos pedidos que cuenta como ingreso (como en reportes)
     * @param pedidosManuales          pedidos cargados en el panel o el mostrador (no salón), sin cancelados
     * @param ventasManuales           ingreso de esos pedidos
     * @param pedidosSalon             comandas del salón (ADR-019), sin canceladas
     * @param ventasSalon              ingreso de esas comandas
     * @param porcentajePedidosBot     % de los pedidos del mes que entraron por el bot (null si no hubo pedidos)
     * @param reservasBot              reservas tomadas por el bot para ese mes, sin las canceladas
     * @param derivaciones             veces que el bot derivó una conversación a una persona
     * @param conversacionesConPersona conversaciones en las que una persona respondió a mano
     */
    public record Totales(String mes,
                          long conversaciones,
                          long mensajesCliente,
                          long mensajesBot,
                          long mensajesPersona,
                          long pedidosBot,
                          BigDecimal ventasBot,
                          long pedidosManuales,
                          BigDecimal ventasManuales,
                          long pedidosSalon,
                          BigDecimal ventasSalon,
                          Double porcentajePedidosBot,
                          long reservasBot,
                          long derivaciones,
                          long conversacionesConPersona) {
    }

    /**
     * Uso por canal de Meta en el mes. Solo aparecen los canales con actividad.
     *
     * @param canal  valor de {@code ChannelName} (WHATSAPP, INSTAGRAM_DM, MESSENGER...)
     * @param nombre nombre para mostrar ("WhatsApp", "Instagram"...)
     */
    public record Canal(String canal, String nombre, long conversaciones, long mensajesCliente, long pedidosBot) {
    }

    /** Un día del mes (todos los días, aunque no haya actividad). */
    public record Dia(LocalDate fecha, long conversaciones, long pedidosBot) {
    }

    /**
     * Respuesta de {@code GET /api/local/uso}.
     *
     * @param mes      mes consultado (YYYY-MM)
     * @param totales  totales del mes
     * @param anterior totales del mes anterior, para comparar
     * @param porCanal desglose por canal, de más a menos conversaciones
     * @param diario   serie diaria del mes
     */
    public record Resumen(String mes, String localNombre, String telefonoLocal,
                          Totales totales, Totales anterior, List<Canal> porCanal, List<Dia> diario) {
    }

    /** Una fila de {@code GET /api/superadmin/uso}. */
    public record FilaLocal(Long localId, String nombre, String telefono, String plan, Totales totales) {
    }

    /** Respuesta de {@code GET /api/superadmin/uso}: un local por fila, de más a menos conversaciones. */
    public record PorLocal(String mes, List<FilaLocal> locales) {
    }
}
