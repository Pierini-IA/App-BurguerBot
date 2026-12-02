"use client";

import { Loader2 } from "lucide-react";
import type { EstadoPedido, Pedido } from "@/types/api";
import type { Rol } from "@/types/usuario";
import type { FlujoEstados } from "@/types/estados";
import type { AccionPedido } from "@/lib/cocina/acciones";
import { ColumnaPedidos } from "./ColumnaPedidos";
import { PedidoCard } from "./PedidoCard";

export interface ColumnaTablero {
  id: string;
  titulo: string;
  estados: readonly EstadoPedido[];
  vacio: string;
  acento?: "neutro" | "marca" | "hecho";
  /** Clase del punto de color del estado del local (ADR-017). */
  punto?: string;
}

interface TableroOperativoProps {
  /** Nombre accesible del tablero (no se muestra). */
  titulo: string;
  columnas: readonly ColumnaTablero[];
  pedidos: readonly Pedido[];
  variante: "cocina" | "mostrador";
  rol: Rol | undefined;
  /** Flujo del local: transiciones efectivas para los botones (ADR-017). */
  flujo?: FlujoEstados;
  ahoraMs: number;
  cargando: boolean;
  error: string | null;
  onReintentar: () => void;
  procesando: ReadonlySet<number>;
  recien: ReadonlySet<number>;
  onAccion: (pedido: Pedido, accion: AccionPedido) => void;
  onImprimir?: (pedido: Pedido) => void;
}

/**
 * Tablero en columnas por estado. En tablet horizontal entran todas; en pantallas
 * angostas se deslizan de costado (scroll-snap) sin perder ninguna.
 */
export function TableroOperativo({
  titulo,
  columnas,
  pedidos,
  variante,
  rol,
  flujo,
  ahoraMs,
  cargando,
  error,
  onReintentar,
  procesando,
  recien,
  onAccion,
  onImprimir,
}: TableroOperativoProps) {
  if (cargando) {
    return (
      <main className="flex flex-1 items-center justify-center" aria-busy="true">
        <Loader2 className="size-10 animate-spin text-muted-foreground" aria-hidden="true" />
        <span className="sr-only">Cargando pedidos…</span>
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex flex-1 items-center justify-center p-6">
        <div className="max-w-sm text-center" role="alert">
          <p className="mb-4 text-lg">{error}</p>
          <button
            type="button"
            onClick={onReintentar}
            className="inline-flex min-h-14 items-center justify-center rounded-xl border-2 border-foreground/70 px-6 text-lg font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring"
          >
            Reintentar
          </button>
        </div>
      </main>
    );
  }

  return (
    <main
      aria-label={titulo}
      className="grid min-h-0 flex-1 snap-x auto-cols-[minmax(19rem,1fr)] grid-flow-col gap-4 overflow-x-auto p-4"
    >
      {columnas.map((col) => {
        const estados = new Set<EstadoPedido>(col.estados);
        const deColumna = pedidos.filter((p) => estados.has(p.estado));
        return (
          <ColumnaPedidos
            key={col.id}
            id={col.id}
            titulo={col.titulo}
            cantidad={deColumna.length}
            vacio={col.vacio}
            acento={col.acento}
            punto={col.punto}
          >
            {deColumna.map((pedido) => (
              <PedidoCard
                key={pedido.id}
                pedido={pedido}
                rol={rol}
                flujo={flujo}
                ahoraMs={ahoraMs}
                variante={variante}
                procesando={procesando.has(pedido.id)}
                recienLlegado={recien.has(pedido.id)}
                onAccion={onAccion}
                onImprimir={onImprimir}
              />
            ))}
          </ColumnaPedidos>
        );
      })}
    </main>
  );
}
