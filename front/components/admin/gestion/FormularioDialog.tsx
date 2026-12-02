"use client";

import type { FormEventHandler, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

/**
 * Diálogo con formulario de alta / edición. El submit es un `<button type="submit">` real
 * (Enter envía) y no se puede cerrar mientras guarda.
 */
export function FormularioDialog({
  open,
  onOpenChange,
  titulo,
  descripcion,
  onSubmit,
  guardando,
  textoGuardar,
  ancho = "md",
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  titulo: string;
  descripcion?: ReactNode;
  onSubmit: FormEventHandler<HTMLFormElement>;
  guardando?: boolean;
  textoGuardar: string;
  ancho?: "sm" | "md" | "lg";
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(abierto) => !guardando && onOpenChange(abierto)}>
      <DialogContent
        className={cn(ancho === "sm" && "max-w-sm", ancho === "md" && "max-w-lg", ancho === "lg" && "max-w-2xl")}
      >
        <DialogHeader>
          <DialogTitle>{titulo}</DialogTitle>
          {descripcion ? (
            <DialogDescription>{descripcion}</DialogDescription>
          ) : (
            <DialogDescription className="sr-only">Completá los datos y guardá.</DialogDescription>
          )}
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
          {children}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={guardando}>
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={guardando}>
              {guardando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
              {guardando ? "Guardando…" : textoGuardar}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
