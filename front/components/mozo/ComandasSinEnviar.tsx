"use client";

import { useState } from "react";
import { CloudOff, Loader2, RotateCw, Trash2, TriangleAlert } from "lucide-react";
import type { ComandaEnCola } from "@/lib/salon/offline";
import { horaDeCache } from "@/lib/salon/offline";
import { precioAR } from "@/lib/pedidos/formato";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

interface ComandasSinEnviarProps {
  numeroMesa: number;
  comandas: ComandaEnCola[];
  onReintentar: (id: string) => void;
  onDescartar: (id: string) => void;
}

/**
 * Comandas de una mesa que todavía no llegaron a cocina (ADR-024). Se ven distintas de las
 * enviadas (borde punteado) y cada una se puede reintentar o descartar. Una que el servidor
 * rechazó muestra el motivo y no se reintenta sola.
 */
export function ComandasSinEnviar({ numeroMesa, comandas, onReintentar, onDescartar }: ComandasSinEnviarProps) {
  const [aDescartar, setADescartar] = useState<ComandaEnCola | null>(null);
  if (comandas.length === 0) return null;

  return (
    <section
      aria-label={`Comandas sin enviar de la mesa ${numeroMesa}`}
      className="max-h-[45dvh] flex-none overflow-y-auto border-b border-border bg-background"
    >
      <ul className="mx-auto flex max-w-2xl flex-col gap-3 p-4">
        {comandas.map((c) => {
          const rechazada = c.estado === "RECHAZADA";
          const enviando = c.estado === "ENVIANDO";
          return (
            <li
              key={c.id}
              data-testid="comanda-sin-enviar"
              data-estado={c.estado}
              className={cn(
                "rounded-md border-2 border-dashed bg-card",
                rechazada ? "border-destructive" : "border-amber-600 dark:border-amber-400"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
                <p className="text-sm font-semibold">
                  Comanda sin enviar
                  <span className="font-normal text-muted-foreground"> · cargada {horaDeCache(c.creadaEn)}</span>
                </p>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-semibold",
                    rechazada
                      ? "bg-destructive text-destructive-foreground"
                      : "bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-50"
                  )}
                >
                  {rechazada ? (
                    <TriangleAlert className="size-3.5" aria-hidden="true" />
                  ) : enviando ? (
                    <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden="true" />
                  ) : (
                    <CloudOff className="size-3.5" aria-hidden="true" />
                  )}
                  {rechazada ? "Rechazada" : enviando ? "Enviando…" : "Esperando señal"}
                </span>
              </div>
              <ul className="flex flex-col gap-1 px-3 py-2 text-sm">
                {c.resumen.map((item, i) => (
                  <li key={i}>
                    <span className="font-mono font-semibold tabular-nums">{item.cantidad}×</span> {item.producto}
                  </li>
                ))}
                {c.abreMesa ? (
                  <li className="text-xs text-muted-foreground">
                    Abre la mesa para {c.cuerpo.comensales} {c.cuerpo.comensales === 1 ? "persona" : "personas"}
                  </li>
                ) : null}
                <li className="text-xs text-muted-foreground">Total estimado {precioAR.format(c.total)}</li>
              </ul>
              {rechazada && c.error ? (
                <p role="alert" className="mx-3 mb-2 rounded-md bg-destructive/10 px-2 py-1.5 text-sm text-destructive">
                  El local no la aceptó: {c.error}
                </p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 border-t border-border p-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  disabled={enviando}
                  onClick={() => setADescartar(c)}
                >
                  <Trash2 aria-hidden="true" />
                  Descartar
                </Button>
                <Button type="button" className="h-11" disabled={enviando} onClick={() => onReintentar(c.id)}>
                  <RotateCw aria-hidden="true" />
                  Reintentar ahora
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      <AlertDialog open={!!aDescartar} onOpenChange={(abierto) => !abierto && setADescartar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Descartar la comanda?</AlertDialogTitle>
            <AlertDialogDescription>
              No llegó a cocina. Si la descartás se borra de este celular y no se puede recuperar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (aDescartar) onDescartar(aDescartar.id);
                setADescartar(null);
              }}
            >
              Descartar comanda
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
