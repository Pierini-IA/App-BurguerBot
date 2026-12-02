import { AlertCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MensajeInbox } from "@/types/inbox";
import { fechaHoraCompleta, horaMensaje } from "./formato";

/**
 * Burbuja de un mensaje. Cliente a la izquierda (neutra); bot y personas del local a la
 * derecha: el bot en gris, la respuesta a mano en dorado (texto casi negro, AA). Los avisos de
 * sistema (derivación, devolución automática) van centrados y no son burbujas: el cliente no
 * los ve. Un saliente que Meta rechazó queda marcado como «No enviado» (ADR-015).
 */
export function MensajeBurbuja({
  mensaje,
  nombreCliente,
  usuarioActual,
}: {
  mensaje: MensajeInbox;
  nombreCliente: string;
  usuarioActual: string | null;
}) {
  if (mensaje.autor === "SISTEMA") {
    return (
      <li className="flex justify-center" data-testid="mensaje" data-autor="SISTEMA">
        <p className="inline-flex max-w-[90%] items-start gap-1.5 rounded-full border border-border bg-muted/60 px-3 py-1 text-xs text-muted-foreground">
          <Info className="mt-px size-3.5 shrink-0" strokeWidth={1.8} aria-hidden="true" />
          <span>
            <span className="sr-only">Aviso del sistema: </span>
            {mensaje.texto}
            <span aria-hidden="true"> · </span>
            <time dateTime={mensaje.creadoEn} title={fechaHoraCompleta(mensaje.creadoEn)}>
              {horaMensaje(mensaje.creadoEn)}
            </time>
          </span>
        </p>
      </li>
    );
  }

  const delCliente = mensaje.autor === "CLIENTE";
  const fallido = mensaje.estadoEnvio === "FALLIDO";
  const autor =
    mensaje.autor === "CLIENTE"
      ? nombreCliente
      : mensaje.autor === "BOT"
        ? "Bot"
        : mensaje.usuario && mensaje.usuario === usuarioActual
          ? "Vos"
          : (mensaje.usuario ?? "Local");

  return (
    <li
      className={cn("flex flex-col gap-1", delCliente ? "items-start" : "items-end")}
      data-testid="mensaje"
      data-autor={mensaje.autor}
      data-fallido={fallido ? "true" : undefined}
    >
      <span className="px-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground/80">{autor}</span>
        <span aria-hidden="true"> · </span>
        <time dateTime={mensaje.creadoEn} title={fechaHoraCompleta(mensaje.creadoEn)}>
          {horaMensaje(mensaje.creadoEn)}
        </time>
      </span>
      <p
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-6 whitespace-pre-wrap break-words sm:max-w-[70%]",
          delCliente && "rounded-tl-sm border border-border bg-card text-card-foreground",
          mensaje.autor === "BOT" && "rounded-tr-sm bg-secondary text-secondary-foreground",
          mensaje.autor === "HUMANO" && "rounded-tr-sm bg-primary text-primary-foreground",
          fallido && "opacity-70 ring-2 ring-destructive/60"
        )}
      >
        <span className="sr-only">{autor} dijo: </span>
        {mensaje.texto}
      </p>
      {fallido ? (
        <span className="inline-flex items-center gap-1 px-1 text-xs font-medium text-destructive" data-testid="mensaje-fallido">
          <AlertCircle className="size-3.5" strokeWidth={2} aria-hidden="true" />
          No enviado: WhatsApp/Meta rechazó el mensaje
        </span>
      ) : null}
    </li>
  );
}
