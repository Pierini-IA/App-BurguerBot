import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { RotateCw, SearchX, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { TableRowsSkeleton } from "@/components/skeletons/view-skeletons";

/** Marco de las tablas del panel: borde, fondo de card y scroll horizontal en pantallas chicas. */
export function TablaPanel({ children, label }: { children: ReactNode; label: string }) {
  return (
    <section aria-label={label} className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="overflow-x-auto">{children}</div>
    </section>
  );
}

export function CargandoTabla({ cols }: { cols: number }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Cargando…</span>
      <TableRowsSkeleton rows={5} cols={cols} />
    </div>
  );
}

export function EstadoVacio({
  icon: Icon,
  titulo,
  descripcion,
  accion,
}: {
  icon: LucideIcon;
  titulo: string;
  descripcion: ReactNode;
  accion?: ReactNode;
}) {
  return (
    <Empty className="py-14">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="bg-primary/15 text-brand-ink">
          <Icon aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle className="text-base font-semibold">{titulo}</EmptyTitle>
        <EmptyDescription>{descripcion}</EmptyDescription>
      </EmptyHeader>
      {accion ? <EmptyContent>{accion}</EmptyContent> : null}
    </Empty>
  );
}

export function SinResultados({ termino, onLimpiar }: { termino: string; onLimpiar: () => void }) {
  return (
    <EstadoVacio
      icon={SearchX}
      titulo="Sin resultados"
      descripcion={<>No hay coincidencias para “{termino}”.</>}
      accion={
        <Button variant="outline" onClick={onLimpiar}>
          Limpiar búsqueda
        </Button>
      }
    />
  );
}

export function ErrorCarga({ mensaje, onReintentar }: { mensaje: string; onReintentar: () => void }) {
  return (
    <div role="alert">
      <EstadoVacio
        icon={TriangleAlert}
        titulo="No pudimos cargar los datos"
        descripcion={mensaje}
        accion={
          <Button variant="outline" onClick={onReintentar}>
            <RotateCw aria-hidden="true" />
            Reintentar
          </Button>
        }
      />
    </div>
  );
}
