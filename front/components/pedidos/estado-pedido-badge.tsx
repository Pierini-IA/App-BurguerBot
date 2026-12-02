"use client";

import { EstadoPedido } from "@/types/api";
import type { FlujoEstados } from "@/types/estados";
import { useFlujoEstados } from "@/lib/hooks/useFlujoEstados";
import { nombreEstado, puntoEstado } from "@/lib/pedidos/flujo";
import { cn } from "@/lib/utils";

/**
 * Estado del pedido con el nombre y el color que eligió el local (ADR-017). El texto va siempre
 * en `foreground` (contraste AA en claro y oscuro); el color solo vive en el punto, que es
 * decorativo: la etiqueta ya dice el estado.
 *
 * Sin `flujo`, lee el del local del usuario (`useFlujoEstados`; mientras carga, Clásico).
 */
export function EstadoPedidoBadge({
  estado,
  className,
  flujo,
}: {
  estado: EstadoPedido;
  className?: string;
  flujo?: FlujoEstados;
}) {
  const delLocal = useFlujoEstados();
  const f = flujo ?? delLocal;
  return (
    <span
      data-estado={estado}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-background px-2.5 text-xs font-medium text-foreground",
        estado === EstadoPedido.CANCELADO && "border-destructive/40",
        className
      )}
    >
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", puntoEstado(f, estado))} />
      {nombreEstado(f, estado)}
    </span>
  );
}
