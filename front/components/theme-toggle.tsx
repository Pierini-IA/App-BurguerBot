"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";

/**
 * Botón claro/oscuro. Muestra los dos íconos y CSS elige cuál se ve según `.dark`,
 * así no hay salto de hidratación ni hace falta esperar al montaje. El texto oculto con
 * `display: none` no entra en el nombre accesible, así que el lector anuncia solo el visible.
 */
export function ThemeToggle({ className, showLabel = false }: { className?: string; showLabel?: boolean }) {
  const { resolvedTheme, setTheme } = useTheme();
  const next = resolvedTheme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      // Con texto visible, el nombre accesible es ese texto ("Modo oscuro" / "Modo claro"):
      // un aria-label distinto rompe la regla label-content-name-mismatch de axe (WCAG 2.5.3).
      aria-label={showLabel ? undefined : "Cambiar entre modo claro y oscuro"}
      className={cn(
        "inline-flex items-center gap-2.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className
      )}
    >
      <Sun className="hidden size-4 shrink-0 dark:block" aria-hidden="true" />
      <Moon className="size-4 shrink-0 dark:hidden" aria-hidden="true" />
      {showLabel ? (
        <span>
          <span className="dark:hidden">Modo oscuro</span>
          <span className="hidden dark:inline">Modo claro</span>
        </span>
      ) : null}
    </button>
  );
}
