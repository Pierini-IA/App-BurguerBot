import { Trophy } from "lucide-react";
import { HelpHint } from "@/components/ui/help-hint";
import { precioAR } from "@/lib/pedidos/formato";
import type { ProductoTop } from "@/types/reportes";
import { REPORT_CARD } from "./kpi-card";

/**
 * Ranking de productos por unidades vendidas. Es una lista con barras proporcionales (no un
 * gráfico SVG), así los lectores de pantalla la leen como una lista ordenada.
 */
export function TopProductos({ productos }: { productos: ProductoTop[] }) {
  const max = Math.max(1, ...productos.map((p) => p.cantidadVendida));
  const totalUnidades = productos.reduce((s, p) => s + p.cantidadVendida, 0);

  return (
    <section className={REPORT_CARD} aria-labelledby="top-productos-title">
      <div className="flex items-center gap-2">
        <h2 id="top-productos-title" className="text-lg font-semibold tracking-tight">
          Productos más vendidos
        </h2>
        <HelpHint label="Cómo se arma el ranking">
          Ordenados por unidades vendidas en el rango, contando los mismos pedidos que los ingresos (todo salvo
          pendientes y cancelados). El importe es aproximado: usa el precio actual del producto y no suma extras.
        </HelpHint>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">Qué sale más en tu local.</p>

      {productos.length === 0 ? (
        <div className="mt-8 flex flex-col items-center gap-2 py-6 text-center">
          <Trophy className="size-8 text-muted-foreground/50" strokeWidth={1.5} aria-hidden="true" />
          <p className="text-sm text-muted-foreground">Todavía no hay productos vendidos en este rango.</p>
        </div>
      ) : (
        <ol className="mt-6 space-y-4">
          {productos.map((p, i) => {
            const pct = Math.round((p.cantidadVendida / max) * 100);
            const share = totalUnidades ? Math.round((p.cantidadVendida / totalUnidades) * 100) : 0;
            return (
              <li key={p.producto} className="relative">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-baseline gap-2.5">
                    <span
                      className={
                        i === 0
                          ? "grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground"
                          : "grid size-6 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold text-muted-foreground"
                      }
                      aria-hidden="true"
                    >
                      {i + 1}
                    </span>
                    <span className="truncate font-medium">{p.producto}</span>
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    <strong className="font-semibold text-foreground">{p.cantidadVendida.toLocaleString("es-AR")}</strong> u. ·{" "}
                    {precioAR.format(p.totalVentas)}
                  </span>
                </div>
                <div className="ml-[2.125rem] mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div className="h-full rounded-full bg-brand-ink" style={{ width: `${pct}%` }} />
                </div>
                <span className="sr-only">{share}% de las unidades del ranking</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
