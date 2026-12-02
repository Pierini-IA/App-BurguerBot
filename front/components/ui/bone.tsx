import { cn } from "@/lib/utils"

/**
 * Hueso de skeleton en gris neutro muy suave. Se usa en lugar de `ui/skeleton` porque ese
 * fondo es `bg-accent`, que en este tema es el naranja de marca. Pulso sutil; sin animación si
 * el usuario pidió reducir movimiento.
 */
export function Bone({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("block animate-pulse rounded-md bg-muted-foreground/10 motion-reduce:animate-none", className)} />
}
