package com.dioburger.estados;

import com.dioburger.channels.ChannelName;
import com.dioburger.channels.ChannelRegistryService;
import com.dioburger.channels.ResultadoEnvio;
import com.dioburger.inbox.EstadoEnvio;
import com.dioburger.inbox.InboxService;
import com.dioburger.model.entity.Cliente;
import com.dioburger.model.entity.Local;
import com.dioburger.model.entity.Pedido;
import com.dioburger.model.enums.EstadoPedido;
import com.dioburger.model.enums.Modalidad;
import com.dioburger.repository.PedidoRepository;
import lombok.extern.slf4j.Slf4j;
import org.hibernate.Hibernate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.text.NumberFormat;
import java.util.Locale;

/**
 * Aviso al cliente por el canal en que pidió cuando su pedido cambia de estado (ADR-017).
 * Reemplaza el webhook viejo a n8n ({@code WebhookNotificacionService}, borrado).
 *
 * <ol>
 *   <li>Solo pedidos con canal conversacional (WhatsApp, Instagram Direct, Messenger): los del
 *       panel no tienen a quién avisarle.</li>
 *   <li>Solo si el aviso de esa fase está prendido en el local. El de LISTO sale solo en pedidos
 *       para retirar (en delivery el que importa es "en camino"), como el webhook viejo.</li>
 *   <li>Solo dentro de la ventana de 24 h de Meta (el cliente escribió hace menos de 24 h):
 *       fuera de ella no se envía y queda un aviso de sistema en el inbox.</li>
 *   <li>Sale por el adapter del canal (respeta {@code app.meta.dry-run-send}) y se guarda en el
 *       inbox como mensaje del bot, ENVIADO o FALLIDO. Nunca lanza: el cambio de estado ya se
 *       guardó.</li>
 * </ol>
 *
 * <p>Los datos se leen en una transacción corta y el envío a Meta queda fuera de ella.</p>
 */
@Service
@Slf4j
public class AvisoClienteService {

    /** Resultado de un aviso (para logs y tests). */
    public enum Resultado { ENVIADO, FALLIDO, FUERA_DE_VENTANA, NO_APLICA }

    private final PedidoRepository pedidoRepository;
    private final EstadosLocalService estadosLocalService;
    private final InboxService inboxService;
    private final ChannelRegistryService channelRegistry;
    private final TransactionTemplate lectura;

    public AvisoClienteService(PedidoRepository pedidoRepository, EstadosLocalService estadosLocalService,
                               InboxService inboxService, ChannelRegistryService channelRegistry,
                               PlatformTransactionManager transactionManager) {
        this.pedidoRepository = pedidoRepository;
        this.estadosLocalService = estadosLocalService;
        this.inboxService = inboxService;
        this.channelRegistry = channelRegistry;
        this.lectura = new TransactionTemplate(transactionManager);
        this.lectura.setReadOnly(true);
    }

    /** Lo que hace falta para avisar, leído dentro de la transacción. */
    private record Aviso(Local local, ChannelName canal, String clienteId, String nombreCliente,
                         String nombreFase, String texto) {
    }

    /**
     * Avisa al cliente que su pedido pasó a {@code fase}, si corresponde.
     *
     * @return qué pasó con el aviso
     */
    public Resultado avisar(Long pedidoId, EstadoPedido fase) {
        Aviso aviso;
        try {
            aviso = lectura.execute(status -> preparar(pedidoId, fase));
        } catch (Exception e) {
            log.warn("⚠️ No se pudo preparar el aviso del pedido {}: {}", pedidoId, e.getMessage());
            return Resultado.NO_APLICA;
        }
        if (aviso == null) {
            return Resultado.NO_APLICA;
        }

        if (!inboxService.dentroDeVentana(aviso.local(), aviso.canal(), aviso.clienteId())) {
            log.info("📭 Aviso «{}» del pedido {} no enviado: fuera de la ventana de 24 h de {}",
                    aviso.nombreFase(), pedidoId, aviso.canal().getNombreVisible());
            registrarSinFallar(() -> inboxService.registrarAvisoSistema(aviso.local(), aviso.canal(),
                    aviso.clienteId(), aviso.nombreCliente(),
                    "Aviso «" + aviso.nombreFase() + "» del pedido #" + pedidoId + " no enviado: pasaron más de 24 h "
                            + "desde el último mensaje del cliente y " + aviso.canal().getNombreVisible()
                            + " no acepta mensajes libres fuera de esa ventana."));
            return Resultado.FUERA_DE_VENTANA;
        }

        ResultadoEnvio envio;
        try {
            envio = channelRegistry.getAdapter(aviso.canal())
                    .send(aviso.clienteId(), aviso.texto(), aviso.local().getConfiguracion());
        } catch (Exception e) {
            envio = ResultadoEnvio.fallido(e.getMessage());
        }
        boolean enviado = envio != null && envio.enviado();
        if (!enviado) {
            log.warn("⚠️ Meta rechazó el aviso «{}» del pedido {}: {}", aviso.nombreFase(), pedidoId,
                    envio != null ? envio.error() : "sin resultado");
        } else {
            log.info("📨 Aviso «{}» del pedido {} enviado por {}", aviso.nombreFase(), pedidoId,
                    aviso.canal().getNombreVisible());
        }
        registrarSinFallar(() -> inboxService.registrarRespuestaBot(aviso.local(), aviso.canal(), aviso.clienteId(),
                aviso.nombreCliente(), aviso.texto(), enviado ? EstadoEnvio.ENVIADO : EstadoEnvio.FALLIDO));
        return enviado ? Resultado.ENVIADO : Resultado.FALLIDO;
    }

    private Aviso preparar(Long pedidoId, EstadoPedido fase) {
        Pedido pedido = pedidoRepository.findById(pedidoId).orElse(null);
        if (pedido == null || fase == null) {
            return null;
        }
        ChannelName canal = pedido.getCanal();
        Cliente cliente = pedido.getCliente();
        Local local = pedido.getLocal();
        if (canal == null || !canal.esConversacional() || cliente == null || local == null
                || cliente.getTelefono() == null || cliente.getTelefono().isBlank()) {
            return null;
        }
        if (fase == EstadoPedido.LISTO && pedido.getModalidad() != Modalidad.RETIRAR) {
            return null;
        }
        ConfigFase config = estadosLocalService.configuracion(local).get(fase);
        if (config == null || !config.avisoActivo() || config.avisoTexto() == null || config.avisoTexto().isBlank()
                || !EstadosLocalService.esAvisable(fase)) {
            return null;
        }
        // El adapter lee las credenciales de la configuración fuera de esta transacción.
        Hibernate.initialize(local.getConfiguracion());
        String texto = renderizar(config.avisoTexto(), nombreParaAviso(cliente.getNombre()), pedido.getId(),
                local.getNombre(), pedido.getTotal());
        return new Aviso(local, canal, cliente.getTelefono(), cliente.getNombre(), config.nombre(), texto);
    }

    /**
     * Reemplaza las variables del aviso. Si no hay nombre real del cliente (Instagram y Messenger
     * no lo mandan: el pedido queda a nombre de "Cliente Instagram"), {@code {nombre}} queda vacío
     * y se acomodan los signos que quedaron sueltos ("¡Hola !" → "¡Hola!").
     */
    static String renderizar(String plantilla, String nombre, Long numero, String local, BigDecimal total) {
        String texto = plantilla
                .replace("{nombre}", nombre == null ? "" : nombre)
                .replace("{numero}", numero == null ? "" : String.valueOf(numero))
                .replace("{local}", local == null ? "" : local)
                .replace("{total}", total == null ? "" : formatearPrecio(total));
        if (nombre == null || nombre.isBlank()) {
            texto = texto
                    .replaceAll("¡\\s*,\\s*", "¡")
                    .replaceAll("\\s+([!?,.])", "$1")
                    .replaceAll(",([!?.])", "$1")
                    .replaceAll("^[\\s,]+", "");
            texto = capitalizarInicio(texto);
        }
        return texto.replaceAll("[ \\t]{2,}", " ").trim();
    }

    /** El nombre "Cliente Instagram"/"Cliente Messenger" es un relleno, no un nombre. */
    static String nombreParaAviso(String nombre) {
        if (nombre == null || nombre.isBlank()) {
            return null;
        }
        for (ChannelName c : ChannelName.values()) {
            if (nombre.equals("Cliente " + c.getNombreVisible())) {
                return null;
            }
        }
        return nombre.trim();
    }

    private static String capitalizarInicio(String texto) {
        int i = texto.startsWith("¡") || texto.startsWith("¿") ? 1 : 0;
        if (texto.length() <= i) {
            return texto;
        }
        return texto.substring(0, i) + texto.substring(i, i + 1).toUpperCase(Locale.ROOT) + texto.substring(i + 1);
    }

    private static String formatearPrecio(BigDecimal total) {
        NumberFormat formato = NumberFormat.getIntegerInstance(Locale.forLanguageTag("es-AR"));
        return "$ " + formato.format(total.setScale(0, java.math.RoundingMode.HALF_UP));
    }

    private void registrarSinFallar(Runnable registro) {
        try {
            registro.run();
        } catch (Exception e) {
            log.warn("⚠️ No se pudo registrar el aviso en el inbox: {}", e.getMessage());
        }
    }
}
