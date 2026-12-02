"use client"

import { useEffect, useState, type ReactNode } from "react"
import { CircleHelp, Lightbulb, X } from "lucide-react"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/**
 * Ícono «?» con una explicación breve al pasar el mouse o enfocar con teclado.
 * Usalo junto a títulos, columnas, filtros o campos cuyo propósito no sea obvio.
 */
export function HelpHint({ children, label = "Más información", side = "top", className }: {
  children: ReactNode
  label?: string
  side?: "top" | "right" | "bottom" | "left"
  className?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn("inline-flex size-4 shrink-0 items-center justify-center rounded-full align-middle text-muted-foreground transition-colors hover:text-primary focus-visible:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40", className)}
        >
          <CircleHelp className="size-3.5" aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={side} className="max-w-72 text-pretty leading-5">{children}</TooltipContent>
    </Tooltip>
  )
}

export interface SectionGuideStep {
  title: string
  description: ReactNode
}

const storageKey = (id: string) => `platto:section-guide:${id}:dismissed`

/**
 * Guía breve «Cómo usar esta sección» para quien entra por primera vez.
 * Se puede ocultar y se recuerda por navegador; si el almacenamiento no está disponible, se muestra igual.
 */
export function SectionGuide({ id, title = "Cómo usar esta sección", intro, steps, className }: {
  id: string
  title?: string
  intro?: ReactNode
  steps: SectionGuideStep[]
  className?: string
}) {
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    try { setDismissed(window.localStorage.getItem(storageKey(id)) === "1") } catch { /* sin almacenamiento: se muestra */ }
  }, [id])

  if (dismissed) {
    return (
      <button
        type="button"
        onClick={() => { setDismissed(false); try { window.localStorage.removeItem(storageKey(id)) } catch { /* opcional */ } }}
        className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded", className)}
      >
        <Lightbulb className="size-3.5" aria-hidden="true" />
        Ver cómo usar esta sección
      </button>
    )
  }

  return (
    <section aria-label={title} className={cn("@container relative rounded-2xl border border-primary/15 bg-primary/[0.04] p-4 sm:p-5", className)}>
      <button
        type="button"
        aria-label="Ocultar guía"
        onClick={() => { setDismissed(true); try { window.localStorage.setItem(storageKey(id), "1") } catch { /* opcional */ } }}
        className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
      <div className="flex items-center gap-2 pr-8">
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Lightbulb className="size-4" aria-hidden="true" /></span>
        <h2 className="text-sm font-semibold text-secondary">{title}</h2>
      </div>
      {intro ? <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">{intro}</p> : null}
      <ol className="mt-3 grid gap-3 @xl:grid-cols-2 @3xl:grid-cols-3">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-3 rounded-xl bg-background/70 p-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{index + 1}</span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-secondary">{step.title}</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
