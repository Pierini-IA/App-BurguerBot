"use client";

import Link from "next/link";
import { BellRing, Receipt, Users } from "lucide-react";
import type { MesaSalon } from "@/lib/api/salon";
import { ETIQUETA_ESTADO_MESA, resumenSalon, tiempoAbierta } from "@/lib/salon/comanda";
import { precioAR } from "@/lib/pedidos/formato";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface MesasGridProps {
  mesas: MesaSalon[];
  cargando: boolean;
  error: string | null;
  ahoraMs: number;
  esAdmin: boolean;
  onReintentar: () => void;
}

/**
 * Las mesas del salón. El estado se lee por el texto y, de lejos, por el color:
 * libre (contorno), ocupada (carbón) y pidió la cuenta (dorado).
 */
export function MesasGrid({ mesas, cargando, error, ahoraMs, esAdmin, onReintentar }: MesasGridProps) {
  const r = resumenSalon(mesas);

  if (cargando) {
    return (
      <main className="flex-1 p-4" aria-busy="true">
        <p className="sr-only" role="status">
          Cargando las mesas…
        </p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-32 rounded-md bg-muted motion-safe:animate-pulse" />
          ))}
        </div>
      </main>
    );
  }

  if (error && mesas.length === 0) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p role="alert" className="text-sm text-destructive">
          No pudimos traer las mesas: {error}
        </p>
        <Button variant="outline" size="lg" onClick={onReintentar}>
          Reintentar
        </Button>
      </main>
    );
  }

  if (mesas.length === 0) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="font-condensed text-2xl font-bold">Todavía no hay mesas</p>
        <p className="max-w-xs text-sm text-muted-foreground">
          {esAdmin ? "Cargalas desde el panel y aparecen acá al instante." : "Pedile al encargado que las cargue desde el panel, en Salón → Mesas."}
        </p>
        {esAdmin ? (
          <Link href="/admin/mesas" className="mt-2 text-sm font-medium underline underline-offset-4">
            Ir a Mesas
          </Link>
        ) : null}
      </main>
    );
  }

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 text-sm" data-testid="resumen-salon">
        <span>
          <strong className="tabular-nums">{r.ocupadas + r.cuenta}</strong> ocupadas
        </span>
        <span>
          <strong className="tabular-nums">{r.libres}</strong> libres
        </span>
        {r.cuenta > 0 ? (
          <span>
            <strong className="tabular-nums">{r.cuenta}</strong> {r.cuenta === 1 ? "pidió" : "pidieron"} la cuenta
          </span>
        ) : null}
        {r.listas > 0 ? (
          <span className="inline-flex items-center gap-1 font-medium">
            <BellRing className="size-4 text-brand-ink" aria-hidden="true" />
            <span className="tabular-nums">{r.listas}</span> para llevar
          </span>
        ) : null}
      </p>

      <ul aria-label="Mesas del salón" className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {mesas.map((m) => {
          const abierta = tiempoAbierta(m.abiertaEn, ahoraMs);
          const libre = m.estado === "LIBRE";
          const cuenta = m.estado === "CUENTA_PEDIDA";
          return (
            <li key={m.id}>
              <Link
                href={libre ? `/mozo?mesa=${m.id}&cargar=1` : `/mozo?mesa=${m.id}`}
                data-testid={`mesa-${m.numero}`}
                data-estado={m.estado}
                className={cn(
                  "relative flex h-32 flex-col justify-between rounded-md border-2 p-3 text-left transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
                  libre && "border-border bg-card hover:border-foreground/40",
                  m.estado === "OCUPADA" && "border-secondary bg-secondary text-secondary-foreground dark:border-foreground/60 dark:bg-accent",
                  cuenta && "border-primary bg-primary text-primary-foreground"
                )}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-condensed text-4xl leading-none font-bold tabular-nums">
                    <span className="sr-only">Mesa </span>
                    {m.numero}
                  </span>
                  {m.comandasListas > 0 ? (
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-semibold",
                        cuenta ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground"
                      )}
                    >
                      <BellRing className="size-3.5" aria-hidden="true" />
                      {m.comandasListas} {m.comandasListas === 1 ? "lista" : "listas"}
                      <span className="sr-only"> para llevar</span>
                    </span>
                  ) : null}
                </span>

                <span className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1 text-sm font-semibold">
                    {cuenta ? <Receipt className="size-4" aria-hidden="true" /> : null}
                    {ETIQUETA_ESTADO_MESA[m.estado]}
                    {libre ? <span className="sr-only">, tocá para abrirla</span> : null}
                  </span>
                  {libre ? (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Users className="size-3.5" aria-hidden="true" />
                      para {m.capacidad}
                    </span>
                  ) : (
                    <span className="flex items-center justify-between gap-2 text-xs opacity-90">
                      <span className="flex items-center gap-1">
                        <Users className="size-3.5" aria-hidden="true" />
                        {m.comensales ?? "–"}
                        <span className="sr-only"> {m.comensales === 1 ? "persona" : "personas"}</span>
                        {abierta ? ` · ${abierta}` : ""}
                      </span>
                      <span className="font-mono font-semibold tabular-nums">{precioAR.format(Number(m.total ?? 0))}</span>
                    </span>
                  )}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      <p className="px-4 pb-6 text-xs text-muted-foreground">
        Tocá una mesa libre para abrirla y cargar la primera comanda. Las ocupadas muestran la cuenta.
      </p>
    </main>
  );
}
