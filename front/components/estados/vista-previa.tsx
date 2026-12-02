"use client";

import { useId, useState } from "react";
import { EstadoPedido } from "@/types/api";
import type { FasePedido, FlujoEstados } from "@/types/estados";
import { NativeSelect } from "@/components/ui/native-select";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { estaSalteada, faseLocal, puntoEstado, tituloColumna } from "@/lib/pedidos/flujo";
import { renderizarAviso } from "./validacion";

interface Columna {
  id: string;
  titulo: string;
  estados: EstadoPedido[];
}

/**
 * Columnas que quedarían en cocina y en mostrador con el borrador: los pasos salteados no
 * aparecen (igual que en los tableros reales, que solo las muestran si quedaron pedidos ahí).
 */
function columnas(flujo: FlujoEstados): { cocina: Columna[]; mostrador: Columna[] } {
  const visible = (e: EstadoPedido) => !estaSalteada(flujo, e);
  const cocina: Columna[] = [
    { id: "nuevos", titulo: tituloColumna(flujo, EstadoPedido.PENDIENTE, "Nuevos"), estados: [EstadoPedido.PENDIENTE] },
    {
      id: "preparacion",
      titulo: tituloColumna(flujo, EstadoPedido.EN_PREPARACION, "En preparación"),
      estados: [EstadoPedido.EN_PREPARACION],
    },
    { id: "listos", titulo: tituloColumna(flujo, EstadoPedido.LISTO, "Listos"), estados: [EstadoPedido.LISTO] },
  ].filter((c) => visible(c.estados[0]));
  const mostrador: Columna[] = [
    {
      id: "en-cocina",
      titulo: "En cocina",
      estados: [EstadoPedido.PENDIENTE, EstadoPedido.EN_PREPARACION].filter(visible),
    },
    {
      id: "listos",
      titulo: tituloColumna(flujo, EstadoPedido.LISTO, "Listos para entregar"),
      estados: [EstadoPedido.LISTO],
    },
    { id: "en-camino", titulo: tituloColumna(flujo, EstadoPedido.EN_CAMINO, "En camino"), estados: [EstadoPedido.EN_CAMINO] },
  ].filter((c) => c.id === "en-cocina" || visible(c.estados[0]));
  return { cocina, mostrador };
}

function Tablero({ titulo, cols, flujo }: { titulo: string; cols: Columna[]; flujo: FlujoEstados }) {
  return (
    <div>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">{titulo}</h3>
      <ul className="grid auto-cols-fr grid-flow-col gap-2" aria-label={`Columnas de ${titulo.toLowerCase()}`}>
        {cols.map((c) => (
          <li key={c.id} className="min-w-0 rounded-md border-2 border-border bg-muted/40 p-2">
            <p className="truncate text-sm font-semibold text-foreground">{c.titulo}</p>
            <div className="mt-2 flex flex-col gap-1.5" aria-hidden="true">
              {c.estados.map((e) => (
                <div key={e} className="flex items-center gap-1.5 rounded-sm border border-border bg-background px-1.5 py-1">
                  <span className={cn("size-2 shrink-0 rounded-full", puntoEstado(flujo, e))} />
                  <span className="truncate text-[11px] text-muted-foreground">{faseLocal(flujo, e).nombre}</span>
                </div>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Vista previa del borrador: tableros y el aviso tal como le llega al cliente. */
export function VistaPrevia({ flujo, nombreLocal }: { flujo: FlujoEstados; nombreLocal: string }) {
  const { cocina, mostrador } = columnas(flujo);
  const conAviso = flujo.fases.filter((f) => f.avisable && f.avisoActivo && (f.avisoTexto ?? "").trim());
  const [elegida, setElegida] = useState<FasePedido | null>(null);
  const actual = conAviso.find((f) => f.fase === elegida) ?? conAviso[0];
  const idSelect = useId();

  return (
    <section
      aria-labelledby="vista-previa-titulo"
      className="flex flex-col gap-5 rounded-xl border-2 border-border p-5"
      data-testid="vista-previa"
    >
      <h2 id="vista-previa-titulo" className="text-base font-semibold text-foreground">
        Vista previa
      </h2>
      <Tablero titulo="Cocina" cols={cocina} flujo={flujo} />
      <Tablero titulo="Mostrador" cols={mostrador} flujo={flujo} />

      <div className="flex flex-col gap-3 border-t border-border/60 pt-4">
        <h3 className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">Aviso al cliente</h3>
        {actual ? (
          <>
            {conAviso.length > 1 ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={idSelect}>Ver el aviso de</Label>
                <NativeSelect
                  id={idSelect}
                  value={actual.fase}
                  onChange={(e) => setElegida(e.target.value as FasePedido)}
                >
                  {conAviso.map((f) => (
                    <option key={f.fase} value={f.fase}>
                      {f.nombre}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : null}
            <div className="rounded-lg border-2 border-border bg-muted/40 p-3">
              <p className="text-[11px] text-muted-foreground">Ana · ejemplo, pedido #128</p>
              <p
                className="mt-2 max-w-[90%] rounded-lg rounded-tl-sm border border-primary/40 bg-background px-3 py-2 text-sm text-foreground"
                data-testid="aviso-renderizado"
              >
                {renderizarAviso(actual.avisoTexto ?? "", nombreLocal)}
              </p>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Ningún aviso está prendido: el cliente no recibe mensajes cuando cambia el estado.</p>
        )}
        <p className="text-xs text-muted-foreground">
          Sale por el canal en el que pidió (WhatsApp, Instagram o Messenger) y solo si escribió en las últimas 24 h.
        </p>
      </div>
    </section>
  );
}
