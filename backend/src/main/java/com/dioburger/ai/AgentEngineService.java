package com.dioburger.ai;

import com.dioburger.ai.personalizacion.PersonalizacionBotDTO;
import com.dioburger.ai.personalizacion.PersonalizacionBotService;
import com.dioburger.channels.NormalizedMessage;
import com.dioburger.config.ZonaHoraria;
import com.dioburger.event.BotErrorEvent;
import com.dioburger.model.dto.MenuCompletoDTO;
import com.dioburger.model.entity.Local;
import com.dioburger.pagos.MercadoPagoService;
import com.dioburger.service.CatalogoService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Motor de IA: conecta {@link RouterService} (intención), {@link PromptManagerService}
 * (system prompt), {@link BurgerToolsService} (tools) y {@link OpenAiClient} (chat
 * completions) en el loop de tool-calling que produce la respuesta final del bot.
 *
 * <p>Además del flujo real (canales de Meta) expone {@link #simular}, que corre el mismo
 * loop con una personalización en borrador, sin memoria y con las tools de escritura en
 * modo simulación (ADR-010).</p>
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class AgentEngineService {

    private static final int MAX_TOOL_ITERATIONS = 6;
    private static final String FALLBACK_RESPONSE =
            "Perdón, tuve un problema para procesarlo. ¿Podés reformular tu mensaje?";
    /** Teléfono ficticio del cliente del simulador: no coincide con ningún pedido real. */
    public static final String TELEFONO_SIMULADOR = "SIMULADOR";

    private final RouterService routerService;
    private final PromptManagerService promptManagerService;
    private final BurgerToolsService burgerToolsService;
    private final OpenAiClient openAiClient;
    private final CatalogoService catalogoService;
    private final MemoriaConversacionService memoriaConversacionService;
    private final PersonalizacionBotService personalizacionBotService;
    private final ApplicationEventPublisher eventPublisher;

    @Value("${app.openai.model:gpt-4.1-mini}")
    private String model;

    /**
     * Suma (o saca) Mercado Pago de los medios que ofrece el bot según la cuenta del local
     * (ADR-021). Por campo y opcional: no toca el constructor.
     */
    @Autowired(required = false)
    private MercadoPagoService mercadoPagoService;

    /**
     * Procesa un mensaje ya normalizado y devuelve el texto de respuesta a enviar por el canal.
     *
     * @param message     mensaje normalizado (chat de WhatsApp/Instagram/Messenger o comentario)
     * @param local       local (tenant) al que pertenece la conversación
     * @param commentMode true si viene de un comentario público (tools de solo lectura)
     */
    public String processMessage(NormalizedMessage message, Local local, boolean commentMode) {
        if (!message.hasText()) {
            // Puede pasar si el mensaje era solo una imagen y Gemini no pudo describirla
            // (fallo de red, API key mal configurada, etc.) - no tiene sentido llamar a OpenAI sin texto.
            return "No pude leer bien tu mensaje. ¿Podés escribirlo en texto, por favor?";
        }

        PersonalizacionBotDTO personalizacion = conMediosDelLocal(local, personalizacionBotService.obtener(local));
        RouterService.Intent intent = routerService.classify(message.text());
        String systemPrompt = promptManagerService.buildSystemPrompt(
                local, cargarMenu(local), intent, commentMode, message.postCaption(), personalizacion,
                message.channel());
        List<ToolDefinition> tools = burgerToolsService.getDefinitions(
                commentMode, personalizacion.getNegocio().getMediosPago());

        ToolExecutionContext context = new ToolExecutionContext(
                local,
                message.senderId(),
                message.senderName(),
                commentMode,
                message.externalMessageId(),
                false,
                personalizacion,
                message.channel()
        );

        List<ChatMessage> messages = new ArrayList<>();
        messages.add(ChatMessage.system(systemPrompt));
        // El historial va entre el system y el mensaje nuevo, para que el modelo lea la
        // conversacion en orden. Los comentarios publicos son de una sola vuelta: ahi no
        // hay conversacion que recordar.
        if (!commentMode) {
            messages.addAll(memoriaConversacionService.recuperar(local, message.senderId()));
        }
        messages.add(ChatMessage.user(message.text()));

        Resultado resultado = loop(messages, tools, context);
        // Si OpenAI fallo, el texto es un aviso de error y no una respuesta real:
        // guardarlo ensuciaria el contexto de los mensajes siguientes.
        if (resultado.ok() && !commentMode) {
            memoriaConversacionService.guardarTurno(local, message.senderId(), message.text(), resultado.respuesta());
        }
        if (!resultado.ok()) {
            // Aviso al ADMIN (ADR-014): el motor solo publica el evento, el email lo arma otro.
            avisarError(local, message, resultado.respuesta() == null
                    ? BotErrorEvent.Tipo.MAX_ITERACIONES : BotErrorEvent.Tipo.MODELO_NO_RESPONDE);
        }
        if (!resultado.ok() && resultado.respuesta() == null) {
            log.warn("⚠️ Se alcanzó el máximo de iteraciones de tool-calling ({}) para el mensaje de {}",
                    MAX_TOOL_ITERATIONS, message.senderId());
            return FALLBACK_RESPONSE;
        }
        return resultado.respuesta();
    }

    /**
     * Simulador del panel: corre el bot con una personalización en borrador (sin guardar).
     * No lee ni escribe la memoria de conversaciones, las tools de escritura no persisten y
     * no se envía nada por ningún canal (el llamador devuelve el texto por HTTP).
     *
     * @param historial conversación hasta ahora; el último mensaje tiene que ser del cliente
     */
    public Simulacion simular(Local local, PersonalizacionBotDTO borrador, List<ChatMessage> historial) {
        PersonalizacionBotDTO personalizacion = conMediosDelLocal(local, borrador.conDefaults());
        String ultimoTexto = historial.isEmpty() ? "" : historial.get(historial.size() - 1).content();

        RouterService.Intent intent = routerService.classify(ultimoTexto);
        String systemPrompt = promptManagerService.buildSystemPrompt(
                local, cargarMenu(local), intent, false, null, personalizacion);
        List<ToolDefinition> tools = burgerToolsService.getDefinitions(
                false, personalizacion.getNegocio().getMediosPago());

        ToolExecutionContext context = new ToolExecutionContext(
                local, TELEFONO_SIMULADOR, "Cliente de prueba", false,
                "sim-" + UUID.randomUUID(), true, personalizacion);

        List<ChatMessage> messages = new ArrayList<>();
        messages.add(ChatMessage.system(systemPrompt));
        messages.addAll(historial);

        Resultado resultado = loop(messages, tools, context);
        String respuesta = resultado.respuesta() != null ? resultado.respuesta() : FALLBACK_RESPONSE;
        return new Simulacion(respuesta, resultado.acciones());
    }

    // ==================== Loop de tool-calling ====================

    private Resultado loop(List<ChatMessage> messages, List<ToolDefinition> tools, ToolExecutionContext context) {
        List<AccionTool> acciones = new ArrayList<>();
        for (int i = 0; i < MAX_TOOL_ITERATIONS; i++) {
            ChatCompletionResult result = openAiClient.chatCompletion(messages, tools, model);

            if (!result.hasToolCalls()) {
                String respuesta = result.content() != null ? result.content() : FALLBACK_RESPONSE;
                return new Resultado(respuesta, !"error".equals(result.finishReason()), acciones);
            }

            messages.add(ChatMessage.assistantToolCalls(result.toolCalls()));

            for (ToolCall toolCall : result.toolCalls()) {
                String toolResult = burgerToolsService.execute(toolCall.name(), toolCall.argumentsJson(), context);
                messages.add(ChatMessage.toolResult(toolCall.id(), toolResult));
                acciones.add(new AccionTool(toolCall.name(), toolCall.argumentsJson(), toolResult,
                        context.simulacion() && BurgerToolsService.TOOLS_DE_ESCRITURA.contains(toolCall.name())));
            }
        }
        return new Resultado(null, false, acciones);
    }

    private PersonalizacionBotDTO conMediosDelLocal(Local local, PersonalizacionBotDTO personalizacion) {
        return mercadoPagoService != null ? mercadoPagoService.conMediosDelLocal(local, personalizacion) : personalizacion;
    }

    private MenuCompletoDTO cargarMenu(Local local) {
        try {
            return catalogoService.obtenerCatalogoCompleto(local.getTelefono());
        } catch (Exception e) {
            log.warn("⚠️ No se pudo cargar el menú para el prompt del bot: {}", e.getMessage());
            return null;
        }
    }

    private void avisarError(Local local, NormalizedMessage message, BotErrorEvent.Tipo tipo) {
        try {
            eventPublisher.publishEvent(new BotErrorEvent(local.getId(), message.channel(), tipo, ZonaHoraria.ahora()));
        } catch (Exception e) {
            log.warn("⚠️ No se pudo publicar el aviso de error del bot: {}", e.getMessage());
        }
    }

    private record Resultado(String respuesta, boolean ok, List<AccionTool> acciones) {
    }

    /** Tool que ejecutó el bot. {@code simulada} = era de escritura y no se persistió. */
    public record AccionTool(String tool, String argumentosJson, String resultadoJson, boolean simulada) {
    }

    /** Respuesta del simulador. */
    public record Simulacion(String respuesta, List<AccionTool> acciones) {
    }
}
