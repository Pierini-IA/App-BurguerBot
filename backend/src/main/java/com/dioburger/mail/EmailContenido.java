package com.dioburger.mail;

/** Email ya renderizado: asunto, cuerpo HTML y alternativa en texto plano. */
public record EmailContenido(String asunto, String html, String texto) {
}
