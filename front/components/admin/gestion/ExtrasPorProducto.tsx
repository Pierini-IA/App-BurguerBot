"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Info, Link2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { HelpHint } from "@/components/ui/help-hint";
import { productosApi } from "@/lib/api/productos";
import { getErrorMessage } from "@/lib/api/axios";
import type { Extra, Producto } from "@/types/producto";
import { precioAR } from "./piezas";
import { cn } from "@/lib/utils";

/**
 * Asignación de extras a un producto. El backend rechaza (400) un pedido con un extra que no
 * esté asociado al producto, así que esta es la lista que manda: lo que no se tilda acá no se
 * puede pedir con ese producto.
 */
export function ExtrasPorProducto({
  productos,
  extras,
  onGuardado,
}: {
  productos: Producto[];
  extras: Extra[];
  onGuardado: () => void;
}) {
  const ordenados = useMemo(() => [...productos].sort((a, b) => a.nombre.localeCompare(b.nombre)), [productos]);
  const [productoId, setProductoId] = useState<string>("");
  const producto = ordenados.find((p) => String(p.id) === productoId) ?? null;

  return (
    <section aria-labelledby="extras-por-producto" className="mt-10 rounded-xl border border-border bg-card p-4 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-brand-ink">
          <Link2 className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 id="extras-por-producto" className="text-lg font-semibold tracking-tight">
            Extras por producto
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Elegí un producto y marcá qué extras se le pueden sumar. Un pedido con un extra que no esté asignado se
            rechaza.
          </p>
        </div>
      </div>

      <div className="mt-5 max-w-md">
        <Label htmlFor="extras-producto" className="mb-2">
          Producto
        </Label>
        <NativeSelect id="extras-producto" value={productoId} onChange={(e) => setProductoId(e.target.value)}>
          <option value="">Elegí un producto…</option>
          {ordenados.map((p) => (
            <option key={p.id} value={String(p.id)}>
              {p.nombre}
              {p.extras && p.extras.length > 0 ? ` (${p.extras.length} extras)` : ""}
            </option>
          ))}
        </NativeSelect>
      </div>

      {producto ? (
        <EditorExtras key={producto.id} producto={producto} extras={extras} onGuardado={onGuardado} />
      ) : (
        <p className="mt-5 text-sm text-muted-foreground">
          {ordenados.length === 0 ? (
            <>
              Todavía no hay productos.{" "}
              <Link href="/admin/productos" className="font-medium text-brand-ink underline underline-offset-4">
                Cargá uno
              </Link>{" "}
              para asignarle extras.
            </>
          ) : (
            "Elegí un producto para ver y cambiar sus extras."
          )}
        </p>
      )}
    </section>
  );
}

function EditorExtras({
  producto,
  extras,
  onGuardado,
}: {
  producto: Producto;
  extras: Extra[];
  onGuardado: () => void;
}) {
  const inicial = useMemo(() => {
    const m = new Map<number, boolean>();
    for (const pe of producto.extras ?? []) if (pe.id?.extraId != null) m.set(pe.id.extraId, !!pe.esObligatorio);
    return m;
  }, [producto]);

  // extraId → obligatorio. Solo están los asignados.
  const [seleccion, setSeleccion] = useState<Map<number, boolean>>(() => new Map(inicial));
  const [guardando, setGuardando] = useState(false);

  const cambios = useMemo(() => {
    if (seleccion.size !== inicial.size) return true;
    for (const [id, ob] of seleccion) if (inicial.get(id) !== ob) return true;
    return false;
  }, [seleccion, inicial]);

  const alternar = (id: number, asignado: boolean) =>
    setSeleccion((prev) => {
      const m = new Map(prev);
      if (asignado) m.set(id, false);
      else m.delete(id);
      return m;
    });

  const setObligatorio = (id: number, ob: boolean) =>
    setSeleccion((prev) => {
      const m = new Map(prev);
      m.set(id, ob);
      return m;
    });

  const guardar = async () => {
    setGuardando(true);
    try {
      await productosApi.asignarExtras(
        producto.id,
        [...seleccion].map(([extraId, esObligatorio]) => ({ extraId, esObligatorio }))
      );
      toast.success(`Extras de ${producto.nombre} guardados`);
      onGuardado();
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudieron guardar los extras");
    } finally {
      setGuardando(false);
    }
  };

  const ordenados = [...extras].sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre));

  return (
    <div className="mt-5">
      {producto.permiteExtras === false ? (
        <p
          role="note"
          className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-muted/60 p-3 text-sm text-foreground"
        >
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span>
            {producto.nombre} tiene desactivado «Permite extras». Podés asignarlos igual, pero activalo en{" "}
            <Link href="/admin/productos" className="font-medium text-brand-ink underline underline-offset-4">
              Productos
            </Link>{" "}
            para que se ofrezcan.
          </span>
        </p>
      ) : null}

      <fieldset>
        <legend className="mb-2 flex items-center gap-1.5 text-sm font-medium">
          Extras disponibles para {producto.nombre}
          <HelpHint label="Qué significa obligatorio">
            Obligatorio: el cliente tiene que elegirlo sí o sí (por ejemplo, el punto de la carne).
          </HelpHint>
        </legend>
        <ul className="divide-y divide-border rounded-lg border border-border">
          {ordenados.map((x) => {
            const asignado = seleccion.has(x.id);
            const idCheck = `extra-asignado-${x.id}`;
            return (
              <li
                key={x.id}
                className={cn(
                  "flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5",
                  asignado && "bg-primary/[0.06]"
                )}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Checkbox
                    id={idCheck}
                    checked={asignado}
                    onCheckedChange={(v) => alternar(x.id, v === true)}
                  />
                  <Label htmlFor={idCheck} className="min-w-0 cursor-pointer font-normal">
                    <span className="truncate font-medium">{x.nombre}</span>
                    <span className="text-muted-foreground tabular-nums">+{precioAR.format(x.precioAdicional ?? 0)}</span>
                    {!x.activo ? <Badge variant="outline">Inactivo</Badge> : null}
                  </Label>
                </div>
                {asignado ? (
                  <div className="flex items-center gap-2">
                    <Switch
                      id={`extra-obligatorio-${x.id}`}
                      checked={seleccion.get(x.id) ?? false}
                      onCheckedChange={(v) => setObligatorio(x.id, v)}
                    />
                    <Label htmlFor={`extra-obligatorio-${x.id}`} className="text-xs font-normal text-muted-foreground">
                      Obligatorio<span className="sr-only"> ({x.nombre})</span>
                    </Label>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {seleccion.size === 0
            ? "Sin extras asignados."
            : `${seleccion.size} ${seleccion.size === 1 ? "extra asignado" : "extras asignados"}`}
          {cambios ? " · cambios sin guardar" : ""}
        </p>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!cambios || guardando} onClick={() => setSeleccion(new Map(inicial))}>
            Descartar
          </Button>
          <Button onClick={guardar} disabled={!cambios || guardando}>
            {guardando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {guardando ? "Guardando…" : "Guardar extras"}
          </Button>
        </div>
      </div>
    </div>
  );
}
