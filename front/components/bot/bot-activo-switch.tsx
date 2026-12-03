"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { getErrorMessage } from "@/lib/api/axios";
import { botApi, esCancelacion } from "@/lib/api/bot";

/**
 * Interruptor «Bot activo» (`botActivo` de la configuración del local, ADR-005). Pausado, el
 * webhook de Meta no le contesta a nadie. Se guarda al toque, sin pasar por «Guardar cambios».
 */
export function BotActivoSwitch() {
  const [activo, setActivo] = useState<boolean | null>(null);
  const [cambiando, setCambiando] = useState(false);
  const [noDisponible, setNoDisponible] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    botApi
      .getActivo({ signal: ctrl.signal })
      .then(setActivo)
      .catch((e) => {
        if (!esCancelacion(e)) setNoDisponible(true);
      });
    return () => ctrl.abort();
  }, []);

  const cambiar = async (nuevo: boolean) => {
    setCambiando(true);
    const anterior = activo;
    setActivo(nuevo); // optimista
    try {
      const guardado = await botApi.setActivo(nuevo);
      setActivo(guardado);
      toast.success(guardado ? "Bot activado: ya responde en WhatsApp" : "Bot pausado: no va a responder mensajes");
    } catch (e) {
      setActivo(anterior);
      toast.error(getErrorMessage(e) || "No se pudo cambiar el estado del bot");
    } finally {
      setCambiando(false);
    }
  };

  const cargando = activo === null && !noDisponible;

  return (
    <div className="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-2.5">
      <div className="min-w-0">
        <label htmlFor="bot-activo" className="block text-sm font-medium leading-tight">
          Bot activo
        </label>
        <p id="bot-activo-estado" className="mt-0.5 text-xs text-muted-foreground" aria-live="polite">
          {noDisponible
            ? "No se pudo leer el estado"
            : cargando
              ? "Cargando…"
              : activo
                ? "Responde en tus canales"
                : "Pausado: no responde"}
        </p>
      </div>
      <span
        aria-hidden="true"
        className={cn(
          "size-2 shrink-0 rounded-full",
          activo ? "bg-emerald-500" : activo === false ? "bg-muted-foreground" : "bg-transparent"
        )}
      />
      <Switch
        id="bot-activo"
        checked={activo === true}
        disabled={cargando || noDisponible || cambiando}
        onCheckedChange={(v) => void cambiar(v)}
        aria-describedby="bot-activo-estado"
      />
    </div>
  );
}
