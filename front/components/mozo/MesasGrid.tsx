"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BellRing, LayoutGrid, Map as MapaIcono } from "lucide-react";
import type { MesaSalon } from "@/lib/api/salon";
import { resumenSalon } from "@/lib/salon/comanda";
import { estaUbicada, hayMapa, sectoresDe } from "@/lib/salon/mapa";
import type { ColaDeMesa } from "@/lib/salon/offline";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TarjetaMesa } from "./TarjetaMesa";
import { MapaSalon } from "./MapaSalon";

interface MesasGridProps {
  mesas: MesaSalon[];
  cargando: boolean;
  error: string | null;
  ahoraMs: number;
  esAdmin: boolean;
  onReintentar: () => void;
  /** Comandas sin enviar por mesa (ADR-024). */
  cola?: Map<number, ColaDeMesa>;
}

type Vista = "lista" | "mapa";

/** Preferencia de vista del mozo en este celular. */
const CLAVE_VISTA = "platto:mozo:vista";

function leerVista(): Vista {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(CLAVE_VISTA) === "mapa" ? "mapa" : "lista";
  } catch {
    return "lista";
  }
}

function guardarVista(v: Vista) {
  try {
    window.localStorage.setItem(CLAVE_VISTA, v);
  } catch {
    // Sin almacenamiento la elección dura lo que la pantalla abierta.
  }
}

const SIN_COLA = new Map<number, ColaDeMesa>();

const chip = (activo: boolean) =>
  cn(
    "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-4",
    activo
      ? "border-secondary bg-secondary text-secondary-foreground dark:border-foreground/40"
      : "border-border text-muted-foreground hover:bg-muted"
  );

/**
 * Las mesas del salón, en lista o en el mapa (ADR-024). El estado se lee por el texto y, de
 * lejos, por el color: libre (contorno), ocupada (carbón) y pidió la cuenta (dorado).
 */
export function MesasGrid({ mesas, cargando, error, ahoraMs, esAdmin, onReintentar, cola = SIN_COLA }: MesasGridProps) {
  const r = resumenSalon(mesas);
  const [vistaElegida, setVistaElegida] = useState<Vista>(leerVista);
  const [sector, setSector] = useState<string | null>(null);

  const conMapa = hayMapa(mesas);
  const vista: Vista = conMapa ? vistaElegida : "lista";
  const sectores = useMemo(() => sectoresDe(mesas), [mesas]);
  const sectorActivo = sector && sectores.includes(sector) ? sector : null;

  const elegirVista = (v: Vista) => {
    setVistaElegida(v);
    guardarVista(v);
  };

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

  const delSector = sectorActivo ? mesas.filter((m) => (m.sector?.trim() ?? "") === sectorActivo) : mesas;
  const enMapa = delSector.filter(estaUbicada);
  const sinUbicar = delSector.filter((m) => !estaUbicada(m));

  const listaDeTarjetas = (lista: MesaSalon[], etiqueta: string) => (
    <ul aria-label={etiqueta} className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
      {lista.map((m) => (
        <li key={m.id}>
          <TarjetaMesa mesa={m} ahoraMs={ahoraMs} cola={cola.get(m.id)} />
        </li>
      ))}
    </ul>
  );

  return (
    <main className="min-h-0 flex-1 overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-2">
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" data-testid="resumen-salon">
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
        {conMapa ? (
          <div role="group" aria-label="Ver las mesas como" className="flex gap-1">
            <button type="button" aria-pressed={vista === "lista"} onClick={() => elegirVista("lista")} className={chip(vista === "lista")}>
              <LayoutGrid aria-hidden="true" />
              Lista
            </button>
            <button type="button" aria-pressed={vista === "mapa"} onClick={() => elegirVista("mapa")} className={chip(vista === "mapa")}>
              <MapaIcono aria-hidden="true" />
              Mapa
            </button>
          </div>
        ) : null}
      </div>

      {vista === "lista" ? (
        listaDeTarjetas(mesas, "Mesas del salón")
      ) : (
        <>
          {sectores.length > 1 ? (
            <div
              role="group"
              aria-label="Filtrar por sector"
              className="flex gap-2 overflow-x-auto px-4 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {[null, ...sectores].map((s) => (
                <button
                  key={s ?? "todos"}
                  type="button"
                  aria-pressed={sectorActivo === s}
                  onClick={() => setSector(s)}
                  className={chip(sectorActivo === s)}
                >
                  {s ?? "Todos"}
                </button>
              ))}
            </div>
          ) : null}
          <div className="p-4">
            {enMapa.length > 0 ? (
              <MapaSalon mesas={enMapa} ahoraMs={ahoraMs} cola={cola} />
            ) : (
              <p className="text-sm text-muted-foreground">No hay mesas ubicadas en este sector.</p>
            )}
          </div>
          {sinUbicar.length > 0 ? (
            <section aria-labelledby="mozo-sin-ubicar">
              <h2 id="mozo-sin-ubicar" className="px-4 font-mono text-xs tracking-widest text-muted-foreground uppercase">
                Sin ubicar en el mapa
              </h2>
              {listaDeTarjetas(sinUbicar, "Mesas sin ubicar")}
            </section>
          ) : null}
        </>
      )}

      <p className="px-4 pb-6 text-xs text-muted-foreground">
        Tocá una mesa libre para abrirla y cargar la primera comanda. Las ocupadas muestran la cuenta.
      </p>
    </main>
  );
}
