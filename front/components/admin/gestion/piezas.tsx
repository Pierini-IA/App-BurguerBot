"use client";

import { useState, type ReactNode } from "react";
import { Loader2, Pencil, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { frenarClick } from "./GestionTabla";

/** Botones de editar / eliminar de una fila, con nombre accesible que incluye el ítem. */
export function AccionesFila({
  nombre,
  onEditar,
  onEliminar,
  children,
}: {
  nombre: string;
  onEditar: () => void;
  onEliminar: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-end gap-1 whitespace-nowrap" onClick={frenarClick}>
      {children}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Editar ${nombre}`} onClick={onEditar}>
            <Pencil aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Editar</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Eliminar ${nombre}`}
            onClick={onEliminar}
            className="hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Eliminar</TooltipContent>
      </Tooltip>
    </div>
  );
}

/**
 * Confirmación de borrado. Mantiene el diálogo abierto mientras borra y lo cierra solo si
 * `onConfirm` termina sin error (el error lo informa quien llama, con un toast).
 */
export function ConfirmarEliminar({
  open,
  titulo,
  descripcion,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  titulo: string;
  descripcion: ReactNode;
  onCancel: () => void;
  onConfirm: () => Promise<boolean>;
}) {
  const [borrando, setBorrando] = useState(false);

  const confirmar = async () => {
    setBorrando(true);
    try {
      const ok = await onConfirm();
      if (ok) onCancel();
    } finally {
      setBorrando(false);
    }
  };

  return (
    <AlertDialog open={open} onOpenChange={(abierto) => !abierto && !borrando && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{titulo}</AlertDialogTitle>
          <AlertDialogDescription>{descripcion}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={borrando}>Cancelar</AlertDialogCancel>
          {/* Botón común (no AlertDialogAction) para no cerrar antes de que termine el borrado. */}
          <Button
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={confirmar}
            disabled={borrando}
          >
            {borrando ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            {borrando ? "Eliminando…" : "Eliminar"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Campo de formulario: etiqueta asociada, ayuda y error anunciado. */
export function Campo({
  id,
  label,
  descripcion,
  error,
  children,
  className,
}: {
  id: string;
  label: ReactNode;
  descripcion?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {descripcion ? <FieldDescription id={`${id}-ayuda`}>{descripcion}</FieldDescription> : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  );
}

/** Props de accesibilidad para el control de un `Campo`. */
export function ariaCampo(id: string, error?: string, conAyuda?: boolean) {
  const describedBy = [conAyuda ? `${id}-ayuda` : null, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy || undefined,
  } as const;
}

/** Buscador de la barra de herramientas de una lista. */
export function Buscador({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  placeholder?: string;
}) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={placeholder ?? "Buscar…"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 pl-8"
      />
    </div>
  );
}

/** Normaliza para buscar sin importar mayúsculas ni acentos. */
export function normalizar(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export const precioAR = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 0,
});

/** Número sin ceros de más (2 → "2", 2.5 → "2.5"). */
export const nf = (n: number) => (Number.isInteger(n) ? String(n) : String(parseFloat(n.toFixed(2))));

const CANTIDAD_AR = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });

/** Cantidad para mostrar, con coma decimal (12.5 → "12,5"). Los inputs `type="number"` siguen con `nf`. */
export const cantidadAR = (n: number) => CANTIDAD_AR.format(n);
