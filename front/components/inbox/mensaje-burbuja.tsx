import { cn } from "@/lib/utils";
import type { MensajeInbox } from "@/types/inbox";
import { fechaHoraCompleta, horaMensaje } from "./formato";

/**
 * Burbuja de un mensaje. Cliente a la izquierda (neutra); bot y personas del local a la
 * derecha: el bot en gris, la respuesta a mano en dorado (texto casi negro, AA).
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
  const delCliente = mensaje.autor === "CLIENTE";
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
          mensaje.autor === "HUMANO" && "rounded-tr-sm bg-primary text-primary-foreground"
        )}
      >
        <span className="sr-only">{autor} dijo: </span>
        {mensaje.texto}
      </p>
    </li>
  );
}
