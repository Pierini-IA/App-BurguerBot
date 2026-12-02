"use client";

import { AlertDialog } from "radix-ui";
import { EstadoPedido, type Pedido } from "@/types/api";

interface ConfirmarCancelacionProps {
  pedido: Pedido | null;
  onConfirmar: (pedido: Pedido) => void;
  onCerrar: () => void;
}

const BOTON =
  "inline-flex min-h-14 items-center justify-center rounded-xl px-6 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/**
 * Confirmación para cancelar un pedido (solo ADMIN/SUPERADMIN, ADR-007). Cancelar un LISTO
 * no devuelve stock (ADR-015) y el texto lo avisa.
 * El foco arranca en "Volver" para que un toque de más no cancele nada.
 */
export function ConfirmarCancelacion({ pedido, onConfirmar, onCerrar }: ConfirmarCancelacionProps) {
  return (
    <AlertDialog.Root open={!!pedido} onOpenChange={(abierto) => !abierto && onCerrar()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-50 bg-black/60 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <AlertDialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border bg-card p-6 text-card-foreground shadow-xl data-[state=open]:animate-in data-[state=open]:zoom-in-95">
          <AlertDialog.Title className="text-xl font-semibold">
            ¿Cancelar el pedido #{pedido?.id}?
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-base text-muted-foreground">
            {pedido?.estado === EstadoPedido.LISTO
              ? "El pedido ya está listo: sale de los tableros y el stock de sus ingredientes no se devuelve, porque la comida ya se preparó. No se puede deshacer."
              : "El pedido sale de los tableros y se devuelve el stock de sus ingredientes. No se puede deshacer."}
          </AlertDialog.Description>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <AlertDialog.Cancel className={`${BOTON} border border-border bg-background hover:bg-muted`}>
              Volver
            </AlertDialog.Cancel>
            <AlertDialog.Action
              className={`${BOTON} bg-destructive text-white hover:bg-destructive/90 dark:text-destructive-foreground`}
              onClick={() => pedido && onConfirmar(pedido)}
            >
              Sí, cancelar pedido
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
