"use client";

import { Bot, Hand, SearchX } from "lucide-react";
import { Bone } from "@/components/ui/bone";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { cn } from "@/lib/utils";
import type { ConversacionInbox } from "@/types/inbox";
import { CanalBadge } from "./canal-badge";
import { horaRelativa, iniciales, nombreCliente } from "./formato";

interface ConversacionListaProps {
  conversaciones: ConversacionInbox[];
  seleccionadaId: number | null;
  onSeleccionar: (conversacion: ConversacionInbox) => void;
  cargando: boolean;
  hayMas: boolean;
  cargandoMas: boolean;
  onCargarMas: () => void;
  usuarioActual: string | null;
  /** Para recalcular las horas relativas sin pedir nada. */
  ahora: number;
  hayFiltros: boolean;
}

/** Columna izquierda del inbox: una fila por conversación, la más reciente arriba. */
export function ConversacionLista({
  conversaciones,
  seleccionadaId,
  onSeleccionar,
  cargando,
  hayMas,
  cargandoMas,
  onCargarMas,
  usuarioActual,
  ahora,
  hayFiltros,
}: ConversacionListaProps) {
  if (cargando) {
    return (
      <div role="status" aria-busy="true" className="flex flex-col">
        <span className="sr-only">Cargando conversaciones…</span>
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-start gap-3 border-b border-border/60 px-4 py-3.5">
            <Bone className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-2">
              <Bone className="h-4 w-2/3" />
              <Bone className="h-3 w-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (conversaciones.length === 0) {
    return (
      <Empty className="m-4 border border-dashed border-border" data-testid="inbox-vacio">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchX />
          </EmptyMedia>
          <EmptyTitle>{hayFiltros ? "Nada con esos filtros" : "Todavía no hay conversaciones"}</EmptyTitle>
          <EmptyDescription>
            {hayFiltros
              ? "Probá con otro estado, canal o búsqueda."
              : "Cuando un cliente le escriba al bot por WhatsApp, Instagram o Messenger, o comente una publicación, la conversación va a aparecer acá."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="flex flex-col">
      <ul aria-label="Conversaciones" className="flex flex-col">
        {conversaciones.map((c) => {
          const nombre = nombreCliente(c);
          const seleccionada = c.id === seleccionadaId;
          const propia = c.estado === "HUMANO" && !!usuarioActual && c.tomadaPor === usuarioActual;
          const autor =
            c.ultimoMensajeAutor === "BOT"
              ? "Bot: "
              : c.ultimoMensajeAutor === "HUMANO"
                ? propia
                  ? "Vos: "
                  : `${c.tomadaPor ?? "Local"}: `
                : "";
          return (
            <li key={c.id} className="border-b border-border/60 last:border-b-0">
              <button
                type="button"
                data-conversacion-id={c.id}
                data-testid="conversacion-item"
                aria-current={seleccionada ? "true" : undefined}
                onClick={() => onSeleccionar(c)}
                className={cn(
                  "flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors outline-none",
                  "hover:bg-muted/60 focus-visible:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset",
                  seleccionada && "bg-primary/10 hover:bg-primary/15"
                )}
              >
                <span
                  aria-hidden="true"
                  className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground"
                >
                  {iniciales(nombre)}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="flex items-baseline gap-2">
                    <span className={cn("truncate", c.noLeidos > 0 ? "font-semibold" : "font-medium")}>{nombre}</span>
                    <time
                      dateTime={c.ultimoMensajeEn}
                      className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums"
                    >
                      {horaRelativa(c.ultimoMensajeEn, ahora)}
                    </time>
                  </span>
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "line-clamp-1 min-w-0 flex-1 text-sm",
                        c.noLeidos > 0 ? "text-foreground" : "text-muted-foreground"
                      )}
                    >
                      {autor}
                      {c.ultimoMensaje ?? ""}
                    </span>
                    {c.noLeidos > 0 ? (
                      <span
                        className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground tabular-nums"
                        data-testid="no-leidos"
                      >
                        {c.noLeidos > 99 ? "99+" : c.noLeidos}
                        <span className="sr-only">{c.noLeidos === 1 ? " mensaje sin leer" : " mensajes sin leer"}</span>
                      </span>
                    ) : null}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <CanalBadge canal={c.canal} />
                    {c.estado === "HUMANO" ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-brand-ink">
                        <Hand className="size-3" aria-hidden="true" />
                        {propia ? "Atendida por vos" : `Atendida por ${c.tomadaPor ?? "una persona"}`}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <Bot className="size-3" aria-hidden="true" />
                        Responde el bot
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {hayMas ? (
        <div className="p-3">
          <Button variant="outline" className="w-full" onClick={onCargarMas} disabled={cargandoMas}>
            {cargandoMas ? "Cargando…" : "Cargar más conversaciones"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
