import { Bone } from "@/components/ui/bone";

/**
 * Skeletons por vista, con huesos grises neutros (`Bone`), nunca dorados.
 * Se usan en los `loading.tsx` de cada ruta mientras carga la pantalla.
 */

function HeaderSkeleton() {
  return (
    <div className="mb-6 border-b border-border/60 pb-6 sm:mb-8 sm:pb-7">
      <Bone className="h-3 w-20" />
      <Bone className="mt-4 h-8 w-56" />
      <Bone className="mt-3 h-[3px] w-9" />
      <Bone className="mt-3 h-4 w-80 max-w-full" />
    </div>
  );
}

function Status() {
  return <span className="sr-only">Cargando…</span>;
}

export function DashboardSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <Status />
      <HeaderSkeleton />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5">
            <Bone className="h-3 w-24" />
            <Bone className="mt-4 h-8 w-20" />
            <Bone className="mt-3 h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5">
            <Bone className="h-4 w-40" />
            {Array.from({ length: 4 }).map((__, j) => (
              <Bone key={j} className="mt-4 h-9 w-full" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function TableRowsSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 border-b border-border/60 px-4 py-3.5 last:border-b-0">
          {Array.from({ length: cols }).map((__, c) => (
            <Bone key={c} className={c === 0 ? "h-4 flex-[2]" : "h-4 flex-1"} />
          ))}
        </div>
      ))}
    </>
  );
}

export function TableSkeleton({ rows = 6, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-busy="true">
      <Status />
      <HeaderSkeleton />
      <div className="mb-4 flex gap-3">
        <Bone className="h-10 w-64 max-w-full" />
        <Bone className="h-10 w-28" />
      </div>
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex gap-4 border-b border-border bg-muted/50 px-4 py-3">
          {Array.from({ length: cols }).map((_, c) => (
            <Bone key={c} className="h-3 flex-1" />
          ))}
        </div>
        <TableRowsSkeleton rows={rows} cols={cols} />
      </div>
    </div>
  );
}

export function FormSkeleton({ sections = 3 }: { sections?: number }) {
  return (
    <div role="status" aria-busy="true">
      <Status />
      <HeaderSkeleton />
      <div className="grid gap-4">
        {Array.from({ length: sections }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5">
            <Bone className="h-4 w-48" />
            <Bone className="mt-2 h-3 w-72 max-w-full" />
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Bone className="h-10 w-full" />
              <Bone className="h-10 w-full" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
