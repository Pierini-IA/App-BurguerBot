package com.dioburger.ai;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.channels.ChannelName;
import com.dioburger.model.entity.Local;

/**
 * Contexto fijo con el que se ejecuta cada tool, separado de los argumentos
 * que decide el modelo. El teléfono del cliente y el local NUNCA los decide
 * el LLM: vienen del canal (WhatsApp, Instagram, Messenger) o de la sesión, para que el modelo no
 * pueda "inventar" a nombre de quién se hace un pedido.
 *
 * @param requestSeed     id único del mensaje/evento entrante (ej. wamid de WhatsApp),
 *                        usado para derivar requestIds idempotentes en las tools que
 *                        crean/modifican pedidos y reservas
 * @param simulacion      true en el simulador del panel (ADR-010): las tools que escriben
 *                        no persisten nada y devuelven una respuesta simulada
 * @param personalizacion personalización con la que corre el bot (en el simulador, el
 *                        borrador sin guardar); null = la guardada del local
 * @param canal           canal por el que escribe el cliente (WhatsApp, Instagram Direct,
 *                        Messenger...): {@code derivar_a_humano} avisa por ese mismo canal
 *                        (ADR-016). En WhatsApp, {@code telefonoCliente} es el teléfono; en
 *                        Instagram/Messenger, el IGSID/PSID del cliente.
 */
public record ToolExecutionContext(Local local, String telefonoCliente, String nombreCliente,
                                    boolean commentMode, String requestSeed,
                                    boolean simulacion, PersonalizacionBotDTO personalizacion,
                                    ChannelName canal) {

    public ToolExecutionContext {
        if (canal == null) {
            canal = ChannelName.WHATSAPP;
        }
    }

    /** Contexto por WhatsApp (el canal por defecto). */
    public ToolExecutionContext(Local local, String telefonoCliente, String nombreCliente,
                                boolean commentMode, String requestSeed,
                                boolean simulacion, PersonalizacionBotDTO personalizacion) {
        this(local, telefonoCliente, nombreCliente, commentMode, requestSeed, simulacion, personalizacion,
                ChannelName.WHATSAPP);
    }

    /** Contexto real (no simulación) con la personalización guardada del local. */
    public ToolExecutionContext(Local local, String telefonoCliente, String nombreCliente,
                                boolean commentMode, String requestSeed) {
        this(local, telefonoCliente, nombreCliente, commentMode, requestSeed, false, null, ChannelName.WHATSAPP);
    }
}
