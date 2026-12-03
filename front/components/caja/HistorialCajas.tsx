"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { HelpHint } from "@/components/ui/help-hint";
import { cajaApi, type Caja } from "@/lib/api/caja";
import { getErrorMessage } from "@/lib/api/axios";
import { fechaISO, hace, hoy } from "@/lib/pedidos/formato";
import { AYUDA_DIFERENCIA, fechaHoraCorta, pesos } from "@/lib/caja/caja";
import { ArqueoCaja, Diferencia, ListaMovimientos, TARJETA_CAJA, TilesCaja } from "./ResumenCaja";

/** Turnos cerrados del local (solo ADMIN), la más nueva primero. Cada fila abre el detalle. */
export function HistorialCajas() {
  const [desde, setDesde] = useState(() => fechaISO(hace(30)));
  const [hasta, setHasta] = useState(() => fechaISO(hoy()));
  const [cajas, setCajas] = useState<Caja[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<number | null>(null);

  const cargar = useCallback(async (rango: { desde: string; hasta: string }, signal?: AbortSignal) => {
    try {
      setCajas(await cajaApi.historial(rango, { signal }));
      setError(null);
    } catch (e) {
      if (signal?.aborted) return;
      setError(getErrorMessage(e) || "No se pudo cargar el historial");
      setCajas([]);
    }
  }, []);

  useEffect(() => {
    const control = new AbortController();
    cajaApi
      .historial({ desde: fechaISO(hace(30)), hasta: fechaISO(hoy()) }, { signal: control.signal })
      .then((lista) => {
        setCajas(lista);
        setError(null);
      })
      .catch((e) => {
        if (control.signal.aborted) return;
        setError(getErrorMessage(e) || "No se pudo cargar el historial");
        setCajas([]);
      });
    return () => control.abort();
  }, []);

  const buscar = (e: React.FormEvent) => {
    e.preventDefault();
    if (desde && hasta && desde > hasta) {
      setError("La fecha desde no puede ser posterior a la fecha hasta.");
      return;
    }
    setCajas(null);
    void cargar({ desde, hasta });
  };

  return (
    <div className="flex flex-col gap-4" data-testid="historial-cajas">
      <form onSubmit={buscar} className="flex flex-wrap items-end gap-3" aria-label="Filtrar el historial por fecha">
        <div>
          <label htmlFor="historial-desde" className="mb-1 block text-xs font-medium text-muted-foreground">
            Desde
          </label>
          <Input id="historial-desde" type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="h-11 w-40 rounded-md" />
        </div>
        <div>
          <label htmlFor="historial-hasta" className="mb-1 block text-xs font-medium text-muted-foreground">
            Hasta
          </label>
          <Input id="historial-hasta" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="h-11 w-40 rounded-md" />
        </div>
        <Button type="submit" variant="outline" className="h-11 rounded-md">
          Buscar
        </Button>
      </form>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {cajas === null ? (
        <p role="status" className="py-8 text-center text-sm text-muted-foreground">
          Cargando el historial…
        </p>
      ) : cajas.length === 0 ? (
        <p className={TARJETA_CAJA + " text-sm text-muted-foreground"}>No hay cajas cerradas en esas fechas.</p>
      ) : (
        <div className="rounded-md border border-border bg-card">
          <Table aria-label="Cajas cerradas">
            <TableHeader>
              <TableRow>
                <TableHead>Turno</TableHead>
                <TableHead>Quién</TableHead>
                <TableHead className="text-right">Ventas</TableHead>
                <TableHead className="text-right">Esperado</TableHead>
                <TableHead className="text-right">Contado</TableHead>
                <TableHead className="text-right">
                  <span className="inline-flex items-center gap-1.5">
                    Diferencia
                    <HelpHint label="Qué es la diferencia">{AYUDA_DIFERENCIA}</HelpHint>
                  </span>
                </TableHead>
                <TableHead>
                  <span className="sr-only">Detalle</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {cajas.map((c) => (
                <TableRow key={c.id} className="cursor-pointer" onClick={() => setAbierta(c.id)} data-testid={`historial-caja-${c.id}`}>
                  <TableCell className="whitespace-nowrap">
                    {fechaHoraCorta(c.abiertaEn)}
                    <span className="block text-xs text-muted-foreground">hasta {fechaHoraCorta(c.cerradaEn)}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {c.abiertaPor}
                    {c.cerradaPor && c.cerradaPor !== c.abiertaPor ? (
                      <span className="block text-xs text-muted-foreground">cerró {c.cerradaPor}</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{pesos(c.totalVentas)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pesos(c.efectivoEsperado)}</TableCell>
                  <TableCell className="text-right tabular-nums">{pesos(c.efectivoContado)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Diferencia valor={Number(c.diferencia ?? 0)} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-9 rounded-md"
                      aria-label={`Ver la caja del ${fechaHoraCorta(c.abiertaEn)}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setAbierta(c.id);
                      }}
                    >
                      <ChevronRight aria-hidden="true" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <DetalleCajaDialog cajaId={abierta} onCerrar={() => setAbierta(null)} />
    </div>
  );
}

/** Detalle de una caja cerrada: arqueo, números del turno y movimientos. */
function DetalleCajaDialog({ cajaId, onCerrar }: { cajaId: number | null; onCerrar: () => void }) {
  const [caja, setCaja] = useState<Caja | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cajaId == null) return;
    const control = new AbortController();
    cajaApi
      .detalle(cajaId, { signal: control.signal })
      .then((c) => {
        setCaja(c);
        setError(null);
      })
      .catch((e) => {
        if (!control.signal.aborted) setError(getErrorMessage(e) || "No se pudo cargar la caja");
      });
    return () => control.abort();
  }, [cajaId]);

  const visible = caja && caja.id === cajaId ? caja : null;

  return (
    <Dialog
      open={cajaId != null}
      onOpenChange={(o) => {
        if (!o) {
          setCaja(null);
          setError(null);
          onCerrar();
        }
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-condensed text-2xl tracking-wide">Detalle de la caja</DialogTitle>
          <DialogDescription>
            {visible
              ? `${fechaHoraCorta(visible.abiertaEn)} → ${fechaHoraCorta(visible.cerradaEn)} · abrió ${visible.abiertaPor}${visible.cerradaPor ? `, cerró ${visible.cerradaPor}` : ""}`
              : "Cargando…"}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        {visible ? (
          <div className="flex flex-col gap-4">
            {!visible.abierta ? <ArqueoCaja caja={visible} /> : null}
            <TilesCaja caja={visible} />
            <section aria-labelledby="detalle-movimientos" className={TARJETA_CAJA}>
              <h3 id="detalle-movimientos" className="text-sm font-semibold">
                Ingresos y egresos de efectivo
              </h3>
              <ListaMovimientos movimientos={visible.movimientos ?? []} />
            </section>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
