import { Bone } from "@/components/ui/bone";
import { REPORT_CARD } from "./kpi-card";

/** Huesos de KPIs, gráfico, ranking y comparación mientras cargan los reportes. */
export function ReportesSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className="relative">
      <span className="sr-only">Cargando reportes…</span>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className={REPORT_CARD}>
            <Bone className="h-3 w-24" />
            <Bone className="mt-6 h-9 w-32" />
            <Bone className="mt-3 h-3 w-36" />
          </div>
        ))}
      </div>
      <div className={`${REPORT_CARD} mt-4`}>
        <Bone className="h-5 w-40" />
        <Bone className="mt-2 h-3 w-64 max-w-full" />
        <Bone className="mt-6 h-64 w-full sm:h-72" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className={REPORT_CARD}>
            <Bone className="h-5 w-48" />
            {Array.from({ length: 5 }).map((__, j) => (
              <Bone key={j} className="mt-5 h-6 w-full" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
