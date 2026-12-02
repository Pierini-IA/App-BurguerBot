"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { CLASE_PUNTO, NOMBRE_COLOR } from "@/lib/pedidos/flujo";
import type { ColorEstado, FaseEditable, FaseLocal } from "@/types/estados";
import { AYUDA_VARIABLE, MAX_AVISO, MAX_NOMBRE, VARIABLES, type ErroresFase } from "./validacion";

interface Props {
  meta: FaseLocal;
  valor: FaseEditable;
  paleta: string[];
  errores?: ErroresFase;
  onChange: (cambio: Partial<FaseEditable>) => void;
}

/** Edición de una fase: nombre, color, aviso al cliente y si se saltea (ADR-017). */
export function FaseEditor({ meta, valor, paleta, errores, onChange }: Props) {
  const id = `fase-${meta.fase.toLowerCase()}`;
  const texto = valor.avisoTexto ?? "";
  const errNombre = errores?.nombre;
  const errAviso = errores?.aviso;

  const agregarVariable = (v: string) => {
    const base = texto.trimEnd();
    onChange({ avisoTexto: (base ? `${base} ${v}` : v).slice(0, MAX_AVISO) });
  };

  return (
    <section
      aria-labelledby={`${id}-titulo`}
      data-testid={id}
      className={cn("rounded-xl border-2 border-border p-5", valor.salteado && "border-dashed opacity-90")}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id={`${id}-titulo`} className="flex items-center gap-2 text-base font-semibold text-foreground">
            <span aria-hidden="true" className={cn("size-2.5 rounded-full", CLASE_PUNTO[valor.color as ColorEstado])} />
            {valor.nombre.trim() || meta.nombreSistema}
            {valor.salteado ? (
              <span className="rounded-sm border border-border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                Salteado
              </span>
            ) : null}
          </h2>
          <p className="mt-1 text-xs uppercase tracking-[.14em] text-muted-foreground">Fase: {meta.nombreSistema}</p>
          {meta.ayuda ? <p className="mt-2 max-w-prose text-sm text-muted-foreground">{meta.ayuda}</p> : null}
        </div>
      </div>

      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-nombre`}>Nombre visible</Label>
          <Input
            id={`${id}-nombre`}
            value={valor.nombre}
            maxLength={MAX_NOMBRE}
            autoComplete="off"
            aria-invalid={!!errNombre}
            aria-describedby={errNombre ? `${id}-nombre-error` : `${id}-nombre-ayuda`}
            onChange={(e) => onChange({ nombre: e.target.value })}
          />
          {errNombre ? (
            <p id={`${id}-nombre-error`} role="alert" className="text-sm text-destructive">
              {errNombre}
            </p>
          ) : (
            <p id={`${id}-nombre-ayuda`} className="text-xs text-muted-foreground">
              Lo ven la cocina, el mostrador, el panel y la comanda. Hasta {MAX_NOMBRE} caracteres.
            </p>
          )}
        </div>

        <fieldset>
          <legend className="mb-2 text-sm font-medium text-foreground">Color</legend>
          <div className="flex flex-wrap gap-2">
            {paleta.map((token) => {
              const color = token as ColorEstado;
              const inputId = `${id}-color-${token}`;
              return (
                <div key={token}>
                  <input
                    type="radio"
                    id={inputId}
                    name={`${id}-color`}
                    value={token}
                    checked={valor.color === token}
                    onChange={() => onChange({ color: token })}
                    className="peer sr-only"
                  />
                  <label
                    htmlFor={inputId}
                    title={NOMBRE_COLOR[color] ?? token}
                    className="flex cursor-pointer items-center gap-1.5 rounded-md border-2 border-border px-2 py-1 text-xs text-foreground peer-checked:border-primary peer-checked:bg-primary/10 peer-focus-visible:ring-3 peer-focus-visible:ring-ring/60"
                  >
                    <span aria-hidden="true" className={cn("size-3 rounded-full", CLASE_PUNTO[color])} />
                    {NOMBRE_COLOR[color] ?? token}
                  </label>
                </div>
              );
            })}
          </div>
        </fieldset>

        {meta.avisable ? (
          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <Label htmlFor={`${id}-aviso`}>Avisarle al cliente</Label>
                <p id={`${id}-aviso-ayuda`} className="mt-1 text-sm text-muted-foreground">
                  Le llega un mensaje por el canal en que pidió cuando el pedido pasa a esta fase.
                </p>
              </div>
              <Switch
                id={`${id}-aviso`}
                checked={valor.avisoActivo}
                onCheckedChange={(v) => onChange({ avisoActivo: v })}
                aria-describedby={`${id}-aviso-ayuda`}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-texto`}>Texto del aviso</Label>
              <Textarea
                id={`${id}-texto`}
                rows={2}
                value={texto}
                maxLength={MAX_AVISO}
                disabled={!valor.avisoActivo}
                aria-invalid={!!errAviso}
                aria-describedby={`${id}-texto-ayuda${errAviso ? ` ${id}-texto-error` : ""}`}
                onChange={(e) => onChange({ avisoTexto: e.target.value })}
              />
              <div className="flex flex-wrap items-center gap-1.5" id={`${id}-texto-ayuda`}>
                <span className="text-xs text-muted-foreground">
                  {texto.length}/{MAX_AVISO} · Variables:
                </span>
                {VARIABLES.map((v) => (
                  <button
                    key={v}
                    type="button"
                    disabled={!valor.avisoActivo}
                    onClick={() => agregarVariable(v)}
                    aria-label={`Agregar ${v} (${AYUDA_VARIABLE[v]}) al aviso de ${valor.nombre || meta.nombreSistema}`}
                    className="rounded-sm border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] text-foreground hover:border-primary focus-visible:ring-3 focus-visible:ring-ring/60 focus-visible:outline-none disabled:opacity-50"
                  >
                    {v}
                  </button>
                ))}
              </div>
              {errAviso ? (
                <p id={`${id}-texto-error`} role="alert" className="text-sm text-destructive">
                  {errAviso}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Esta fase no lleva aviso: el bot ya confirma el pedido al tomarlo.</p>
        )}

        {meta.salteable ? (
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <Label htmlFor={`${id}-saltear`}>Saltear este paso</Label>
              <p id={`${id}-saltear-ayuda`} className="mt-1 text-sm text-muted-foreground">
                El paso desaparece de los tableros y el botón avanza directo al siguiente.
              </p>
            </div>
            <Switch
              id={`${id}-saltear`}
              checked={valor.salteado}
              onCheckedChange={(v) => onChange({ salteado: v })}
              aria-describedby={`${id}-saltear-ayuda`}
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
