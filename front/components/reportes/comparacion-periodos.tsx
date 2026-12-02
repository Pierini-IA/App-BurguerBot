import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { HelpHint } from "@/components/ui/help-hint";
import { cn } from "@/lib/utils";
import { precioAR } from "@/lib/pedidos/formato";
import { variacion } from "@/lib/reportes/periodos";
import type { ReporteComparacion } from "@/types/reportes";
import { REPORT_CARD } from "./kpi-card";

interface Fila {
  metrica: string;
  actual: number;
  anterior: number;
  formato: (v: number) => string;
  invertir?: boolean;
}

const entero = (v: number) => v.toLocaleString("es-AR");

/** Tabla «este período vs. el anterior» a partir de `/reportes/ventas/comparacion`. */
export function ComparacionPeriodos({
  comparacion,
  actualLabel,
  anteriorLabel,
}: {
  comparacion: ReporteComparacion;
  actualLabel: string;
  anteriorLabel: string;
}) {
  const { periodo1: a, periodo2: p } = comparacion;
  const filas: Fila[] = [
    { metrica: "Ingresos", actual: a.totalVentas, anterior: p.totalVentas, formato: precioAR.format },
    { metrica: "Pedidos con ingreso", actual: a.totalPedidos, anterior: p.totalPedidos, formato: entero },
    { metrica: "Ticket promedio", actual: a.promedioTicket, anterior: p.promedioTicket, formato: precioAR.format },
    { metrica: "Cancelados", actual: a.pedidosCancelados, anterior: p.pedidosCancelados, formato: entero, invertir: true },
  ];

  return (
    <section className={REPORT_CARD} aria-labelledby="comparacion-title">
      <div className="flex items-center gap-2">
        <h2 id="comparacion-title" className="text-lg font-semibold tracking-tight">
          Contra el período anterior
        </h2>
        <HelpHint label="Qué período se compara">
          Se compara el rango elegido con los mismos días inmediatamente anteriores (por ejemplo, los últimos 30 días
          contra los 30 de antes).
        </HelpHint>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {actualLabel} contra {anteriorLabel}.
      </p>

      <div className="relative mt-5 overflow-x-auto">
        <table className="relative w-full min-w-[22rem] text-sm">
          <caption className="sr-only">
            Comparación del período {actualLabel} con el período {anteriorLabel}
          </caption>
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th scope="col" className="pb-2 pr-3 font-medium">Métrica</th>
              <th scope="col" className="pb-2 pr-3 text-right font-medium">Actual</th>
              <th scope="col" className="pb-2 pr-3 text-right font-medium">Anterior</th>
              <th scope="col" className="pb-2 text-right font-medium">Variación</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.metrica} className="border-b border-border/60 last:border-0">
                <th scope="row" className="py-2.5 pr-3 text-left font-medium">{f.metrica}</th>
                <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">{f.formato(f.actual)}</td>
                <td className="py-2.5 pr-3 text-right text-muted-foreground tabular-nums">{f.formato(f.anterior)}</td>
                <td className="py-2.5 text-right">
                  <Variacion actual={f.actual} anterior={f.anterior} invertir={f.invertir} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Variacion({ actual, anterior, invertir = false }: { actual: number; anterior: number; invertir?: boolean }) {
  const delta = variacion(actual, anterior);
  if (delta === null) return <span className="text-xs text-muted-foreground">—<span className="sr-only">sin base de comparación</span></span>;
  if (delta === 0) {
    return (
      <span className="inline-flex items-center gap-0.5 text-xs text-muted-foreground">
        <Minus className="size-3.5" aria-hidden="true" /> 0%
      </span>
    );
  }
  const sube = delta > 0;
  const bueno = invertir ? !sube : sube;
  const Icon = sube ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-semibold tabular-nums",
        bueno ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"
      )}
    >
      <Icon className="size-3.5" strokeWidth={2.2} aria-hidden="true" />
      {sube ? "+" : "−"}
      {Math.abs(delta).toLocaleString("es-AR")}%
    </span>
  );
}
