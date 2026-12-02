import { EstadoPedido } from "@/types/api";
import { ETIQUETA_ESTADO } from "@/lib/pedidos/formato";
import { cn } from "@/lib/utils";

/**
 * Color del punto de cada estado. El texto va siempre en `foreground` (contraste AA en claro y
 * oscuro); el color solo vive en el punto, que es decorativo: la etiqueta ya dice el estado.
 */
const PUNTO: Record<EstadoPedido, string> = {
  [EstadoPedido.PENDIENTE]: "bg-muted-foreground",
  [EstadoPedido.CONFIRMADO]: "bg-sky-500",
  [EstadoPedido.EN_PREPARACION]: "bg-primary",
  [EstadoPedido.LISTO]: "bg-emerald-500",
  [EstadoPedido.EN_CAMINO]: "bg-violet-500",
  [EstadoPedido.ENTREGADO]: "bg-foreground/40",
  [EstadoPedido.CANCELADO]: "bg-destructive",
};

export function EstadoPedidoBadge({ estado, className }: { estado: EstadoPedido; className?: string }) {
  return (
    <span
      data-estado={estado}
      className={cn(
        "inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground",
        estado === EstadoPedido.CANCELADO && "border-destructive/40",
        className
      )}
    >
      <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", PUNTO[estado])} />
      {ETIQUETA_ESTADO[estado] ?? estado}
    </span>
  );
}
