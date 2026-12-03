import { CreditCard } from "lucide-react";
import { EstadoPago, MedioPago, type Pedido } from "@/types/api";
import { cn } from "@/lib/utils";

/** Pedido cobrado con link de Mercado Pago (ADR-021). */
export const esMercadoPago = (pedido: Pick<Pedido, "medioPago">) => pedido.medioPago === MedioPago.MERCADO_PAGO;

/**
 * Chip "Pago: Mercado Pago · Pagado / Pendiente" para tarjetas y detalle. Solo se muestra en
 * pedidos con Mercado Pago: en el resto el cobro es en el mostrador y no hay nada que esperar.
 */
export function PagoMercadoPagoBadge({
  pedido,
  className,
}: {
  pedido: Pick<Pedido, "medioPago" | "estadoPago">;
  className?: string;
}) {
  if (!esMercadoPago(pedido)) return null;
  const pagado = pedido.estadoPago === EstadoPago.PAGADO;
  return (
    <span
      data-testid="pago-mercado-pago"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold",
        pagado
          ? "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200"
          : "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
        className
      )}
    >
      <CreditCard className="size-4" aria-hidden="true" />
      Pago: Mercado Pago · {pagado ? "Pagado" : "Pendiente"}
    </span>
  );
}
