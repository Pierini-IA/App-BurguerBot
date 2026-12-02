package com.dioburger.mail;

import org.springframework.web.util.HtmlUtils;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Plantilla transaccional única de Platto: dorado sobre carbón, una columna de 560 px.
 *
 * <p>Hecha para clientes de mail (Gmail, Outlook, Apple Mail): solo tablas y estilos inline,
 * sin CSS externo, sin flex/grid, sin imágenes (el logo es texto, así no depende de que el
 * cliente cargue imágenes). Todo lo variable se escapa: los textos son siempre texto plano.
 *
 * <pre>{@code
 * EmailContenido c = PlantillaEmail.builder("Tu cuenta en Platto")
 *         .preheader("Ya podés ingresar al panel")
 *         .titulo("¡Bienvenido, Juan!")
 *         .parrafo("Ya tenés usuario en Platto.")
 *         .dato("Usuario", "juan")
 *         .boton("Ingresar al panel", "https://app/login")
 *         .nota("Si no esperabas este email, ignoralo.")
 *         .build();
 * }</pre>
 */
public final class PlantillaEmail {

    // Paleta de la marca (front/app/globals.css) llevada a hex: los clientes de mail no
    // entienden oklch.
    static final String CARBON = "#1c1915";
    static final String CARBON_SUAVE = "#2a2620";
    static final String DORADO = "#e3b341";
    static final String DORADO_TEXTO = "#8a6414";
    static final String FONDO = "#f6f3ec";
    static final String TEXTO = "#1c1915";
    static final String TEXTO_SUAVE = "#6b645a";
    static final String BORDE = "#e7e1d4";

    private static final String FUENTE =
            "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

    private PlantillaEmail() {
    }

    public static Builder builder(String asunto) {
        return new Builder(asunto);
    }

    public static final class Builder {
        private final String asunto;
        private String preheader = "";
        private String titulo = "";
        private final List<Bloque> bloques = new ArrayList<>();
        private String botonTexto;
        private String botonUrl;
        private final List<String> notas = new ArrayList<>();

        private Builder(String asunto) {
            this.asunto = Objects.requireNonNull(asunto, "asunto");
        }

        /** Texto que los clientes muestran como vista previa al lado del asunto. */
        public Builder preheader(String texto) {
            this.preheader = texto == null ? "" : texto;
            return this;
        }

        public Builder titulo(String texto) {
            this.titulo = texto == null ? "" : texto;
            return this;
        }

        public Builder parrafo(String texto) {
            bloques.add(new Bloque(null, texto));
            return this;
        }

        /** Fila "etiqueta: valor" destacada (usuario, local, horario...). */
        public Builder dato(String etiqueta, String valor) {
            bloques.add(new Bloque(etiqueta, valor));
            return this;
        }

        /** Botón principal (uno solo). La URL también va como texto, por si el botón no se ve. */
        public Builder boton(String texto, String url) {
            this.botonTexto = texto;
            this.botonUrl = url;
            return this;
        }

        /** Texto chico al final del cuerpo (avisos de seguridad, "si no fuiste vos..."). */
        public Builder nota(String texto) {
            notas.add(texto);
            return this;
        }

        public EmailContenido build() {
            return new EmailContenido(asunto, html(), texto());
        }

        private String html() {
            StringBuilder cuerpo = new StringBuilder();
            if (!titulo.isBlank()) {
                cuerpo.append("<h1 style=\"margin:0 0 20px 0;font-family:").append(FUENTE)
                        .append(";font-size:24px;line-height:32px;font-weight:700;color:").append(TEXTO)
                        .append(";letter-spacing:-0.5px;\">").append(esc(titulo)).append("</h1>");
            }
            boolean enTablaDatos = false;
            for (Bloque b : bloques) {
                if (b.etiqueta() == null) {
                    if (enTablaDatos) {
                        cuerpo.append("</table>");
                        enTablaDatos = false;
                    }
                    cuerpo.append("<p style=\"margin:0 0 16px 0;font-family:").append(FUENTE)
                            .append(";font-size:15px;line-height:24px;color:").append(TEXTO).append(";\">")
                            .append(esc(b.texto())).append("</p>");
                } else {
                    if (!enTablaDatos) {
                        cuerpo.append("<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" ")
                                .append("style=\"margin:4px 0 20px 0;background-color:").append(FONDO)
                                .append(";border:1px solid ").append(BORDE).append(";border-radius:8px;\">");
                        enTablaDatos = true;
                    }
                    cuerpo.append("<tr><td style=\"padding:10px 16px;font-family:").append(FUENTE)
                            .append(";font-size:13px;line-height:20px;color:").append(TEXTO_SUAVE)
                            .append(";width:40%;\">").append(esc(b.etiqueta())).append("</td>")
                            .append("<td style=\"padding:10px 16px;font-family:").append(FUENTE)
                            .append(";font-size:14px;line-height:20px;font-weight:600;color:").append(TEXTO)
                            .append(";\">").append(esc(b.texto())).append("</td></tr>");
                }
            }
            if (enTablaDatos) {
                cuerpo.append("</table>");
            }
            if (botonTexto != null && botonUrl != null) {
                String url = esc(botonUrl);
                cuerpo.append("<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"margin:8px 0 24px 0;\"><tr>")
                        .append("<td align=\"center\" bgcolor=\"").append(DORADO)
                        .append("\" style=\"border-radius:8px;background-color:").append(DORADO).append(";\">")
                        .append("<a href=\"").append(url).append("\" target=\"_blank\" style=\"display:inline-block;padding:14px 28px;font-family:")
                        .append(FUENTE).append(";font-size:15px;font-weight:700;line-height:20px;color:").append(CARBON)
                        .append(";text-decoration:none;border-radius:8px;\">").append(esc(botonTexto)).append("</a>")
                        .append("</td></tr></table>")
                        .append("<p style=\"margin:0 0 16px 0;font-family:").append(FUENTE)
                        .append(";font-size:12px;line-height:18px;color:").append(TEXTO_SUAVE)
                        .append(";\">Si el botón no funciona, copiá este enlace en el navegador:<br>")
                        .append("<a href=\"").append(url).append("\" style=\"color:").append(DORADO_TEXTO)
                        .append(";word-break:break-all;\">").append(url).append("</a></p>");
            }
            for (String nota : notas) {
                cuerpo.append("<p style=\"margin:16px 0 0 0;padding-top:16px;border-top:1px solid ").append(BORDE)
                        .append(";font-family:").append(FUENTE).append(";font-size:12px;line-height:18px;color:")
                        .append(TEXTO_SUAVE).append(";\">").append(esc(nota)).append("</p>");
            }

            return "<!DOCTYPE html>"
                    + "<html lang=\"es\"><head><meta charset=\"UTF-8\">"
                    + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                    + "<meta name=\"color-scheme\" content=\"light\"><meta name=\"supported-color-schemes\" content=\"light\">"
                    + "<title>" + esc(asunto) + "</title></head>"
                    + "<body style=\"margin:0;padding:0;background-color:" + CARBON + ";\">"
                    // Preheader oculto
                    + "<div style=\"display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:"
                    + CARBON + ";opacity:0;\">" + esc(preheader) + "</div>"
                    + "<table role=\"presentation\" width=\"100%\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" bgcolor=\"" + CARBON
                    + "\" style=\"background-color:" + CARBON + ";\"><tr><td align=\"center\" style=\"padding:32px 16px;\">"
                    + "<table role=\"presentation\" width=\"560\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\" style=\"width:100%;max-width:560px;\">"
                    // Encabezado: isotipo + marca
                    + "<tr><td style=\"padding:0 4px 24px 4px;\">"
                    + "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" border=\"0\"><tr>"
                    + "<td width=\"36\" height=\"36\" align=\"center\" valign=\"middle\" bgcolor=\"" + DORADO
                    + "\" style=\"width:36px;height:36px;border-radius:10px;background-color:" + DORADO
                    + ";font-family:" + FUENTE + ";font-size:18px;font-weight:800;color:" + CARBON + ";\">P</td>"
                    + "<td style=\"padding-left:10px;font-family:" + FUENTE + ";font-size:20px;font-weight:700;color:#f7f4ee;letter-spacing:-0.5px;\">Platto</td>"
                    + "</tr></table></td></tr>"
                    // Tarjeta
                    + "<tr><td bgcolor=\"#ffffff\" style=\"background-color:#ffffff;border-radius:12px;border-top:4px solid " + DORADO
                    + ";padding:32px 32px 28px 32px;\">" + cuerpo + "</td></tr>"
                    // Pie
                    + "<tr><td style=\"padding:20px 4px 0 4px;font-family:" + FUENTE + ";font-size:12px;line-height:18px;color:#a39b8d;\">"
                    + "Platto · Pedidos, cocina y bot de WhatsApp<br>Este es un email automático, no hace falta responderlo."
                    + "</td></tr>"
                    + "</table></td></tr></table></body></html>";
        }

        private String texto() {
            StringBuilder t = new StringBuilder();
            if (!titulo.isBlank()) {
                t.append(titulo).append("\n\n");
            }
            for (Bloque b : bloques) {
                if (b.etiqueta() == null) {
                    t.append(b.texto()).append("\n\n");
                } else {
                    t.append(b.etiqueta()).append(": ").append(b.texto()).append('\n');
                }
            }
            if (botonTexto != null && botonUrl != null) {
                t.append('\n').append(botonTexto).append(": ").append(botonUrl).append("\n\n");
            }
            for (String nota : notas) {
                t.append(nota).append("\n\n");
            }
            t.append("—\nPlatto · Pedidos, cocina y bot de WhatsApp");
            return t.toString();
        }
    }

    private record Bloque(String etiqueta, String texto) {
    }

    static String esc(String s) {
        return s == null ? "" : HtmlUtils.htmlEscape(s, "UTF-8");
    }
}
