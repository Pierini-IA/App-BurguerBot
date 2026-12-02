"use client";

import { useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/**
 * Lista de textos cortos como chips (zonas de envío, promos). Se agrega con Enter o con el
 * botón; cada chip tiene su botón de quitar con nombre accesible. Valida largo, repetidos y
 * cantidad antes de agregar, así la lista nunca tiene valores que el backend rechace.
 */
export function ChipsInput({
  id,
  label,
  value,
  onChange,
  maxItems,
  maxLength,
  placeholder,
  error,
  descripcion,
  nombreItem,
}: {
  id: string;
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  maxItems: number;
  maxLength: number;
  placeholder?: string;
  /** Error del formulario (zod o backend). */
  error?: string;
  descripcion?: string;
  /** Para los anuncios y los botones de quitar, ej. "zona". */
  nombreItem: string;
}) {
  const [texto, setTexto] = useState("");
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const lleno = value.length >= maxItems;
  const mensajeError = errorLocal ?? error;

  const agregar = () => {
    const limpio = texto.replace(/\s+/g, " ").trim();
    if (!limpio) {
      setErrorLocal("Escribí algo antes de agregar");
      return;
    }
    if (limpio.length > maxLength) {
      setErrorLocal(`Máximo ${maxLength} caracteres`);
      return;
    }
    if (value.some((v) => v.toLowerCase() === limpio.toLowerCase())) {
      setErrorLocal("Ya está en la lista");
      return;
    }
    if (lleno) {
      setErrorLocal(`Hasta ${maxItems} en total`);
      return;
    }
    onChange([...value, limpio]);
    setTexto("");
    setErrorLocal(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault(); // no enviar el formulario
      agregar();
    }
  };

  const quitar = (i: number) => onChange(value.filter((_, j) => j !== i));

  const describedBy = [descripcion ? `${id}-ayuda` : null, `${id}-contador`, mensajeError ? `${id}-error` : null]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="grid gap-2" data-invalid={mensajeError ? true : undefined}>
      <label htmlFor={id} className="text-sm font-medium leading-snug">
        {label}
      </label>
      {descripcion ? (
        <p id={`${id}-ayuda`} className="-mt-1 text-sm text-muted-foreground">
          {descripcion}
        </p>
      ) : null}

      {value.length > 0 ? (
        <ul aria-label={label} className="flex flex-wrap gap-1.5">
          {value.map((v, i) => (
            <li
              key={`${v}-${i}`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-muted py-0.5 pl-3 pr-0.5 text-sm"
            >
              <span className="truncate">{v}</span>
              <button
                type="button"
                onClick={() => quitar(i)}
                aria-label={`Quitar ${nombreItem} «${v}»`}
                className="grid size-6 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex gap-2">
        <Input
          id={id}
          value={texto}
          onChange={(e) => {
            setTexto(e.target.value);
            if (errorLocal) setErrorLocal(null);
          }}
          onKeyDown={onKeyDown}
          placeholder={lleno ? `Llegaste al máximo de ${maxItems}` : placeholder}
          disabled={lleno}
          maxLength={maxLength + 20}
          aria-invalid={mensajeError ? true : undefined}
          aria-describedby={describedBy}
          className="h-9"
        />
        <Button type="button" variant="outline" className="h-9" onClick={agregar} disabled={lleno}>
          <Plus aria-hidden="true" />
          Agregar
        </Button>
      </div>
      <p id={`${id}-contador`} className="text-xs text-muted-foreground">
        <span className="tabular-nums">{value.length}</span> de {maxItems}
        {texto.length > 0 ? (
          <span className={cn("ml-2 tabular-nums", texto.length > maxLength && "font-medium text-destructive")}>
            · {texto.length}/{maxLength} caracteres
          </span>
        ) : null}
      </p>
      {mensajeError ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {mensajeError}
        </p>
      ) : null}
    </div>
  );
}
