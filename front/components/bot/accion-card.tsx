import { CalendarCheck, PencilLine, Search, ShoppingBag, Ban, AlertTriangle, type LucideIcon } from "lucide-react";
import { precioAR } from "@/lib/pedidos/formato";
import { cn } from "@/lib/utils";
import type { AccionSimulada } from "@/types/bot";

/** Lectura segura de un campo de un objeto JSON libre. */
function campo(obj: unknown, clave: string): unknown {
  return obj && typeof obj === "object" && !Array.isArray(obj) ? (obj as Record<string, unknown>)[clave] : undefined;
}

const numero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

const LECTURAS: Record<string, string> = {
  consultar_disponibilidad: "Consultó la disponibilidad",
  consultar_horarios_y_ubicacion: "Consultó horarios y ubicación",
  consultar_estado_pedido: "Consultó el estado de un pedido",
};

interface Descripcion {
  icon: LucideIcon;
  titulo: string;
  detalle?: string;
  error?: string;
}

/** Texto de la tarjeta según la tool y lo que devolvió. */
export function describirAccion(a: AccionSimulada): Descripcion {
  const error = campo(a.resultado, "error");
  const errorTexto = typeof error === "string" ? error : undefined;
  const total = numero(campo(a.resultado, "total"));
  const envio = numero(campo(a.resultado, "costoEnvio"));

  switch (a.tool) {
    case "crear_pedido": {
      const modalidad = campo(a.resultado, "modalidad");
      const partes = [
        modalidad === "DELIVERY" ? "Delivery" : modalidad === "RETIRAR" ? "Retira en el local" : null,
        envio !== null ? `+ envío ${precioAR.format(envio)}` : null,
      ].filter(Boolean);
      return {
        icon: ShoppingBag,
        titulo: errorTexto
          ? "Intentó crear un pedido"
          : total !== null
            ? `Crearía un pedido por ${precioAR.format(total)}`
            : "Crearía un pedido",
        detalle: partes.join(" · ") || undefined,
        error: errorTexto,
      };
    }
    case "modificar_pedido":
      return {
        icon: PencilLine,
        titulo: errorTexto
          ? "Intentó modificar un pedido"
          : total !== null
            ? `Modificaría el pedido (nuevo total ${precioAR.format(total)})`
            : "Modificaría el pedido",
        error: errorTexto,
      };
    case "cancelar_pedido":
      return { icon: Ban, titulo: errorTexto ? "Intentó cancelar un pedido" : "Cancelaría el pedido", error: errorTexto };
    case "crear_reserva": {
      const personas = numero(campo(a.resultado, "numeroPersonas"));
      const hora = campo(a.resultado, "horaReserva");
      let cuando: string | null = null;
      if (typeof hora === "string") {
        const d = new Date(hora);
        if (!Number.isNaN(d.getTime())) {
          cuando = d.toLocaleString("es-AR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
        }
      }
      return {
        icon: CalendarCheck,
        titulo: errorTexto
          ? "Intentó crear una reserva"
          : `Crearía una reserva${personas !== null ? ` para ${personas} ${personas === 1 ? "persona" : "personas"}` : ""}`,
        detalle: cuando ?? undefined,
        error: errorTexto,
      };
    }
    default:
      return {
        icon: Search,
        titulo: LECTURAS[a.tool] ?? `Usó la herramienta «${a.tool}»`,
        error: errorTexto,
      };
  }
}

/**
 * Tarjeta de una acción del bot en el simulador. Las de escritura llevan la etiqueta
 * «simulado»: no se guardó nada ni se avisó a la cocina.
 */
export function AccionCard({ accion }: { accion: AccionSimulada }) {
  const d = describirAccion(accion);
  const Icon = d.error ? AlertTriangle : d.icon;
  return (
    <li
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs",
        d.error ? "border-destructive/40 bg-destructive/5" : "border-border bg-background"
      )}
      data-testid="accion-simulada"
    >
      <Icon
        className={cn("mt-0.5 size-4 shrink-0", d.error ? "text-destructive" : "text-muted-foreground")}
        strokeWidth={1.8}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">
          {d.titulo}
          {accion.simulada ? (
            <span className="ml-1.5 inline-flex items-center rounded-sm border border-border bg-muted px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-foreground">
              <span className="sr-only"> — </span>simulado
            </span>
          ) : null}
        </p>
        {d.detalle ? <p className="mt-0.5 text-muted-foreground">{d.detalle}</p> : null}
        {d.error ? <p className="mt-0.5 text-destructive">{d.error}</p> : null}
      </div>
    </li>
  );
}
