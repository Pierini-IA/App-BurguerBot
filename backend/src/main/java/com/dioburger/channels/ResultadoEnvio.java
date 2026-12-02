package com.dioburger.channels;

/**
 * Resultado de {@link ChannelAdapter#send} (ADR-015): si Meta aceptó el mensaje o no.
 *
 * <p>Los adapters no lanzan cuando Graph API rechaza el envío (ventana de 24 h de WhatsApp,
 * token vencido, comentario borrado): devuelven {@link #fallido} con el motivo, y quien
 * llama decide (el inbox marca el mensaje como fallido). En dry-run el envío es
 * {@link #ok()}.</p>
 *
 * @param enviado true si el mensaje salió (o es un dry-run)
 * @param error   motivo técnico del fallo, para el log (null si salió)
 */
public record ResultadoEnvio(boolean enviado, String error) {

    private static final ResultadoEnvio OK = new ResultadoEnvio(true, null);

    public static ResultadoEnvio ok() {
        return OK;
    }

    public static ResultadoEnvio fallido(String error) {
        return new ResultadoEnvio(false, error != null ? error : "Error desconocido al enviar");
    }
}
