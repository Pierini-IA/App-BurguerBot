"use client";

import Link from "next/link";
import { BellRing, CloudOff, Receipt, Users } from "lucide-react";
import type { MesaSalon } from "@/lib/api/salon";
import type { ColaDeMesa } from "@/lib/salon/offline";
import { ETIQUETA_ESTADO_MESA, tiempoAbierta } from "@/lib/salon/comanda";
import { precioAR } from "@/lib/pedidos/formato";
import { cn } from "@/lib/utils";

interface TarjetaMesaProps {
  mesa: MesaSalon;
  ahoraMs: number;
  /** Comandas de esta mesa que todavía no llegaron al servidor (ADR-024). */
  cola?: ColaDeMesa;
  /** En el mapa: llena la celda, toma la forma de la mesa y achica la letra. */
  enMapa?: boolean;
}

/**
 * Una mesa del salón, igual en la lista y en el mapa: mismo texto, mismos colores y el mismo
 * nombre accesible (el texto visible más palabras sr-only, sin `aria-label`).
 *
 * Colores: libre (contorno), ocupada (carbón), pidió la cuenta (dorado) y abierta en este
 * celular con la comanda sin enviar (contorno punteado).
 */
export function TarjetaMesa({ mesa: m, ahoraMs, cola, enMapa = false }: TarjetaMesaProps) {
  const libre = m.estado === "LIBRE";
  const cuenta = m.estado === "CUENTA_PEDIDA";
  const sinEnviar = cola?.comandas.length ?? 0;
  const rechazadas = cola?.rechazadas ?? 0;
  // Libre en el servidor pero con una comanda guardada que la abre: se ve ocupada, a confirmar.
  const abiertaLocal = libre && sinEnviar > 0;
  const comensales = abiertaLocal ? (cola?.comensales ?? null) : m.comensales;
  const total = abiertaLocal ? (cola?.total ?? 0) : Number(m.total ?? 0);
  const abierta = tiempoAbierta(m.abiertaEn, ahoraMs);
  const forma = m.forma ?? "CUADRADA";

  return (
    <Link
      href={libre ? `/mozo?mesa=${m.id}&cargar=1` : `/mozo?mesa=${m.id}`}
      data-testid={`mesa-${m.numero}`}
      data-estado={m.estado}
      data-pendiente={sinEnviar > 0 ? "true" : undefined}
      className={cn(
        "relative flex border-2 text-left transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
        enMapa
          ? "w-full flex-col items-center justify-center gap-0.5 overflow-hidden p-1 text-center"
          : "h-32 flex-col justify-between rounded-md p-3",
        enMapa && forma === "CUADRADA" && "h-full rounded-md",
        enMapa && forma === "REDONDA" && "h-full rounded-[35%]",
        enMapa && forma === "RECTANGULAR" && "h-[72%] rounded-md",
        abiertaLocal && "border-dashed border-amber-600 bg-card dark:border-amber-400",
        libre && !abiertaLocal && "border-border bg-card hover:border-foreground/40",
        m.estado === "OCUPADA" && "border-secondary bg-secondary text-secondary-foreground dark:border-foreground/60 dark:bg-accent",
        cuenta && "border-primary bg-primary text-primary-foreground"
      )}
    >
      <span className={cn("flex items-start gap-2", enMapa ? "justify-center" : "justify-between")}>
        <span
          className={cn(
            "font-condensed leading-none font-bold tabular-nums",
            enMapa ? "text-2xl" : "text-4xl"
          )}
        >
          <span className="sr-only">Mesa </span>
          {m.numero}
        </span>
        {m.comandasListas > 0 || sinEnviar > 0 ? (
          <span className={cn("flex flex-col items-end gap-1", enMapa && "absolute top-0.5 right-0.5 gap-0.5")}>
            {m.comandasListas > 0 ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-sm font-semibold",
                  enMapa ? "px-1 text-[10px] leading-tight" : "px-1.5 py-0.5 text-xs",
                  cuenta ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground"
                )}
              >
                <BellRing className={enMapa ? "size-3" : "size-3.5"} aria-hidden="true" />
                {m.comandasListas}
                <span className={enMapa ? "sr-only" : undefined}> {m.comandasListas === 1 ? "lista" : "listas"}</span>
                <span className="sr-only"> para llevar</span>
              </span>
            ) : null}
            {sinEnviar > 0 ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-sm font-semibold",
                  enMapa ? "px-1 text-[10px] leading-tight" : "px-1.5 py-0.5 text-xs",
                  rechazadas > 0
                    ? "bg-destructive text-destructive-foreground"
                    : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-50"
                )}
              >
                <CloudOff className={enMapa ? "size-3" : "size-3.5"} aria-hidden="true" />
                {sinEnviar}
                <span className={enMapa ? "sr-only" : undefined}> sin enviar</span>
                {rechazadas > 0 ? <span className="sr-only">, {rechazadas} con error</span> : null}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>

      <span className={cn("flex flex-col gap-0.5", enMapa && "w-full items-center")}>
        <span className={cn("flex items-center gap-1 font-semibold", enMapa ? "text-[11px] leading-tight" : "text-sm")}>
          {cuenta && !enMapa ? <Receipt className="size-4" aria-hidden="true" /> : null}
          {abiertaLocal ? (
            <span>
              <span className={enMapa ? "sr-only" : undefined}>Ocupada · </span>
              sin enviar
            </span>
          ) : (
            ETIQUETA_ESTADO_MESA[m.estado]
          )}
          {libre && !abiertaLocal ? <span className="sr-only">, tocá para abrirla</span> : null}
        </span>
        {libre && !abiertaLocal ? (
          <span className={cn("flex items-center gap-1 text-muted-foreground", enMapa ? "text-[10px]" : "text-xs")}>
            <Users className={enMapa ? "size-3" : "size-3.5"} aria-hidden="true" />
            para {m.capacidad}
          </span>
        ) : (
          <span
            className={cn(
              "flex gap-2 opacity-90",
              enMapa ? "w-full flex-col items-center gap-0 text-[10px] leading-tight" : "items-center justify-between text-xs"
            )}
          >
            <span className="flex items-center gap-1">
              <Users className={enMapa ? "size-3" : "size-3.5"} aria-hidden="true" />
              {comensales ?? "–"}
              <span className="sr-only"> {comensales === 1 ? "persona" : "personas"}</span>
              {abierta ? ` · ${abierta}` : ""}
            </span>
            <span className="font-mono font-semibold tabular-nums">{precioAR.format(total)}</span>
          </span>
        )}
      </span>
    </Link>
  );
}
