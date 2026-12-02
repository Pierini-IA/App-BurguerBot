"use client";

import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableRowsSkeleton } from "@/components/skeletons/view-skeletons";
import { cn } from "@/lib/utils";

export interface ColumnaGestion<T> {
  key: string;
  header: ReactNode;
  render: (row: T) => ReactNode;
  align?: "left" | "center" | "right";
  className?: string;
  /** Oculta la columna en pantallas chicas (la info suele repetirse en la primera). */
  ocultarEnMovil?: boolean;
}

const alignClass = { left: "text-left", center: "text-center", right: "text-right" } as const;

/**
 * Tabla de las pantallas de gestión del admin con sus cuatro estados: cargando (skeleton),
 * error con reintento, vacío con acción y datos. La fila se puede clickear para editar, pero
 * cada fila tiene además sus botones: el click en la fila es un atajo de mouse, no el único camino.
 */
export function GestionTabla<T>({
  label,
  columns,
  rows,
  getRowId,
  loading,
  error,
  onRetry,
  onRowClick,
  rowClassName,
  empty,
}: {
  /** Nombre accesible de la tabla. */
  label: string;
  columns: ColumnaGestion<T>[];
  rows: T[];
  getRowId: (row: T) => string | number;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
  empty: { icon: LucideIcon; title: string; description: ReactNode; action?: ReactNode };
}) {
  const cargandoInicial = loading && rows.length === 0;

  if (error && rows.length === 0 && !loading) {
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5" role="alert">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon" className="bg-destructive/10 text-destructive">
              <AlertTriangle aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No pudimos cargar los datos</EmptyTitle>
            <EmptyDescription>{error}</EmptyDescription>
          </EmptyHeader>
          {onRetry ? (
            <EmptyContent>
              <Button variant="outline" onClick={onRetry}>
                <RotateCw aria-hidden="true" />
                Reintentar
              </Button>
            </EmptyContent>
          ) : null}
        </Empty>
      </div>
    );
  }

  if (cargandoInicial) {
    return (
      <div className="overflow-hidden rounded-xl border border-border bg-card" role="status" aria-busy="true">
        <span className="sr-only">Cargando…</span>
        <TableRowsSkeleton rows={5} cols={Math.min(columns.length, 5)} />
      </div>
    );
  }

  if (rows.length === 0) {
    const Icon = empty.icon;
    return (
      <div className="rounded-xl border border-dashed border-border bg-card">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon" className="bg-primary/15 text-brand-ink">
              <Icon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{empty.title}</EmptyTitle>
            <EmptyDescription>{empty.description}</EmptyDescription>
          </EmptyHeader>
          {empty.action ? <EmptyContent>{empty.action}</EmptyContent> : null}
        </Empty>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((c) => (
              <TableHead
                key={c.key}
                className={cn(alignClass[c.align ?? "left"], c.ocultarEnMovil && "hidden md:table-cell", c.className)}
              >
                {c.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={getRowId(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={cn(onRowClick && "cursor-pointer", rowClassName?.(row))}
            >
              {columns.map((c) => (
                <TableCell
                  key={c.key}
                  className={cn(alignClass[c.align ?? "left"], c.ocultarEnMovil && "hidden md:table-cell", c.className)}
                >
                  {c.render(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** Evita que el click en un control de la fila dispare también el click de la fila. */
export function frenarClick(e: { stopPropagation: () => void }) {
  e.stopPropagation();
}
