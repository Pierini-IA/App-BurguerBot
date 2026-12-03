"use client";

import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Campo, ariaCampo } from "@/components/admin/gestion/piezas";
import { botApi, erroresDeValidacion } from "@/lib/api/bot";
import { getErrorMessage } from "@/lib/api/axios";
import { LIMITES_BOT, type PersonalizacionBot } from "@/types/bot";

/**
 * Costo de envío para los planes sin bot (Básico). El costo vive en la personalización del bot
 * (`negocio.costoEnvio`, ADR-010) y se cobra en todo pedido con delivery, también los del
 * mostrador; sin `BOT_WHATSAPP` la página del bot muestra solo el upsell, así que se edita acá.
 *
 * El PUT de la personalización es un reemplazo total (lo que va `null` vuelve al default):
 * se manda el objeto entero que vino del GET, cambiando solo `negocio.costoEnvio`.
 */

const ID = "cfg-costo-envio";

type Resultado = { ok: true; valor: number | null } | { ok: false; error: string };

/**
 * Lee un monto escrito a la argentina: "1500", "1500,50", "1.500", "1.500,5" (también acepta
 * punto decimal si no hay coma: "1500.5"). Vacío = sin costo (`null`).
 */
export function leerMonto(texto: string): Resultado {
  const t = texto.replace(/[$\s]/g, "");
  if (t === "") return { ok: true, valor: null };
  if (t.startsWith("-")) return { ok: false, error: "El costo no puede ser negativo" };

  let normal: string | null = null;
  if (t.includes(",")) {
    // la coma es el decimal; los puntos, separadores de miles
    if (/^(\d{1,3}(\.\d{3})+|\d+),\d{1,2}$/.test(t)) normal = t.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(t)) {
    normal = t.replace(/\./g, ""); // "1.500" = mil quinientos
  } else if (/^\d+(\.\d{1,2})?$/.test(t)) {
    normal = t;
  }
  if (normal === null) return { ok: false, error: "Ingresá un monto válido (por ejemplo 1500 o 1.500,50)" };

  const n = Number(normal);
  if (!Number.isFinite(n)) return { ok: false, error: "Ingresá un monto válido (por ejemplo 1500 o 1.500,50)" };
  if (n > LIMITES_BOT.costoEnvioMax) return { ok: false, error: "Tiene que estar entre $0 y $1.000.000" };
  return { ok: true, valor: n };
}

/** Monto para el input, con coma decimal (1500.5 → "1500,5"). `null` = vacío. */
const aTexto = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

export function CostoEnvioBasico() {
  const [personalizacion, setPersonalizacion] = useState<PersonalizacionBot | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [error, setError] = useState<string | undefined>();
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async (signal?: AbortSignal) => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const p = await botApi.get({ signal });
      setPersonalizacion(p);
      setTexto(aTexto(p.negocio.costoEnvio));
      setError(undefined);
    } catch (e) {
      if (signal?.aborted) return;
      setErrorCarga(getErrorMessage(e) || "No se pudo cargar el costo de envío");
    } finally {
      if (!signal?.aborted) setCargando(false);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    void cargar(ctrl.signal);
    return () => ctrl.abort();
  }, [cargar]);

  const guardado = personalizacion ? aTexto(personalizacion.negocio.costoEnvio) : "";
  const sucio = texto.trim() !== guardado;

  const guardar = async () => {
    if (!personalizacion || guardando) return;
    const r = leerMonto(texto);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setError(undefined);
    setGuardando(true);
    try {
      const actualizada = await botApi.guardar({
        ...personalizacion,
        negocio: { ...personalizacion.negocio, costoEnvio: r.valor },
      });
      setPersonalizacion(actualizada);
      setTexto(aTexto(actualizada.negocio.costoEnvio));
      toast.success("Costo de envío guardado");
    } catch (e) {
      const porCampo = erroresDeValidacion(e)?.["negocio.costoEnvio"];
      if (porCampo) setError(porCampo);
      toast.error(porCampo ?? (getErrorMessage(e) || "No se pudo guardar el costo de envío"));
    } finally {
      setGuardando(false);
    }
  };

  // El campo vive dentro del form principal: Enter guarda esto y no la configuración.
  const alTeclear = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void guardar();
    }
  };

  if (cargando) {
    return <Skeleton className="h-16 rounded-lg sm:max-w-xs" role="status" aria-label="Cargando el costo de envío" />;
  }

  if (errorCarga || !personalizacion) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p className="text-destructive">{errorCarga ?? "No se pudo cargar el costo de envío"}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
          Reintentar
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
      <Campo
        id={ID}
        label="Costo de envío"
        descripcion="Se suma a cada pedido con delivery. Vacío o 0 = sin costo."
        error={error}
        className="sm:max-w-xs"
      >
        <div className="relative">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground"
          >
            $
          </span>
          <Input
            className="pl-6"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Sin costo"
            value={texto}
            onChange={(e) => {
              setTexto(e.target.value);
              if (error) setError(undefined);
            }}
            onKeyDown={alTeclear}
            {...ariaCampo(ID, error, true)}
          />
        </div>
      </Campo>
      <Button type="button" variant="outline" className="sm:mt-[1.375rem]" disabled={!sucio || guardando} onClick={() => void guardar()}>
        {guardando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        Guardar costo de envío
      </Button>
    </div>
  );
}
