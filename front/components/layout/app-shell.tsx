"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { ArrowUpRight, LogOut, type LucideIcon } from "lucide-react";
import { PlattoLogo } from "@/components/brand/platto-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { sectionContentClass } from "@/components/ui/section-layout";
import { cn } from "@/lib/utils";

export interface ShellNavItem {
  name: string;
  href: string;
  icon: LucideIcon;
  /** `exact` (default) marca activo solo en esa ruta; `prefix`, también en sus subrutas. */
  match?: "exact" | "prefix";
  badge?: string;
  /** Una línea que explica la pantalla; se muestra como tooltip (nunca reemplaza al nombre). */
  description?: string;
  /** Sale del panel a una pantalla completa (cocina, mostrador): lleva una flecha. */
  external?: boolean;
}

export interface ShellNavSection {
  label: string;
  icon: LucideIcon;
  description?: string;
  items: ShellNavItem[];
}

interface AppShellProps {
  children: ReactNode;
  sections: ShellNavSection[];
  /** Texto bajo el logo (ej. "Panel del local"). */
  area: string;
  account: { name: string; detail?: string | null; plan?: string | null };
  onLogout: () => void;
}

function initialsOf(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

function isActive(item: ShellNavItem, pathname: string) {
  return item.match === "prefix" ? pathname === item.href || pathname.startsWith(item.href + "/") : pathname === item.href;
}

/** La sección queda marcada también en las subrutas de sus pantallas (ej. un detalle). */
function inSection(section: ShellNavSection, pathname: string) {
  return section.items.some((item) => pathname === item.href || pathname.startsWith(item.href + "/"));
}

// El tooltip espera un poco más que el resto de la app: en la barra se pasa el mouse de largo.
const TOOLTIP_DELAY = 400;

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring";
const iconButton = cn(
  "grid size-10 shrink-0 place-items-center rounded-md text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground",
  focusRing
);

/** Envuelve un control con su tooltip. En pantallas táctiles no aparece: nada esencial va acá. */
function Hint({ text, side = "bottom", children }: { text?: string; side?: "bottom" | "top"; children: ReactNode }) {
  if (!text) return <>{children}</>;
  return (
    <Tooltip delayDuration={TOOLTIP_DELAY}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} sideOffset={4}>
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * Shell del panel: marco carbón con navegación horizontal y la página como hoja flotante.
 *
 * - Barra superior: logo, secciones y cuenta. Desde 640 px las secciones van arriba.
 * - Subtabs: las pantallas de la sección activa, en una fila propia (scroll horizontal si no entran).
 * - Debajo de 640 px las secciones bajan a una barra inferior fija, al alcance del pulgar.
 */
export function AppShell({ children, sections, area, account, onLogout }: AppShellProps) {
  const pathname = usePathname();
  const current = sections.find((section) => inSection(section, pathname)) ?? null;
  const subtabs = current && current.items.length > 1 ? current.items : [];

  // En pantallas angostas el subtab activo puede quedar fuera de la fila: se lo trae a la vista.
  const activeTab = useRef<HTMLAnchorElement | null>(null);
  useEffect(() => {
    activeTab.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [pathname]);

  return (
    <div className="flex h-dvh min-w-0 flex-col overflow-hidden bg-frame">
      <header className="relative z-30 shrink-0 bg-sidebar text-sidebar-foreground">
        <div className="flex h-14 items-stretch gap-2 px-3 sm:gap-4 sm:px-4">
          <Link
            href={sections[0]?.items[0]?.href ?? "/"}
            className={cn("flex shrink-0 items-center rounded-md", focusRing)}
          >
            <PlattoLogo tone="light" className="[&>span:first-child]:size-8 xl:hidden" />
            <PlattoLogo tone="light" subtitle={area} className="hidden [&>span:first-child]:size-8 xl:inline-flex" />
          </Link>

          {/* Secciones (tablet y escritorio) */}
          <nav className="hidden min-w-0 flex-1 items-stretch sm:flex" aria-label="Navegación principal">
            <ul className="flex min-w-0 items-stretch gap-0.5 md:gap-1">
              {sections.map((section) => {
                const Icon = section.icon;
                const active = section === current;
                return (
                  <li key={section.label} className="flex">
                    <Hint text={section.description}>
                      <Link
                        href={section.items[0].href}
                        aria-current={active ? (section.items.length > 1 ? "true" : "page") : undefined}
                        className={cn(
                          "relative flex items-center gap-2 rounded-md px-2.5 text-sm transition-colors md:px-3",
                          focusRing,
                          active
                            ? "font-medium text-sidebar-primary"
                            : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                        )}
                      >
                        <Icon className="hidden size-4 shrink-0 md:block" aria-hidden="true" />
                        {section.label}
                        {active ? (
                          <span className="absolute inset-x-2.5 bottom-0 h-0.5 bg-sidebar-primary md:inset-x-3" aria-hidden="true" />
                        ) : null}
                      </Link>
                    </Hint>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Cuenta y acciones */}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <div className="mr-1 hidden min-w-0 text-right lg:block">
              <p className="max-w-44 truncate text-sm font-medium leading-tight">{account.detail ?? account.name}</p>
              <p className="max-w-44 truncate text-xs leading-tight text-frame-muted">
                {account.detail ? account.name : null}
                {account.plan ? (
                  <span className="ml-1.5 rounded-sm bg-sidebar-accent px-1.5 py-px text-[10px] font-semibold uppercase">
                    {account.plan}
                  </span>
                ) : null}
              </p>
            </div>
            <Hint text={[account.name, account.detail, account.plan ? `Plan ${account.plan}` : null].filter(Boolean).join(" · ")}>
              <span
                tabIndex={0}
                role="img"
                aria-label={`Sesión de ${account.name}${account.detail ? `, ${account.detail}` : ""}`}
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-full bg-sidebar-primary/20 text-xs font-semibold text-sidebar-primary",
                  focusRing
                )}
              >
                {initialsOf(account.name)}
              </span>
            </Hint>
            <Hint text="Cambiar entre modo claro y oscuro">
              <span className="inline-flex">
                <ThemeToggle className={iconButton} />
              </span>
            </Hint>
            <Hint text="Cerrar sesión">
              <button type="button" onClick={onLogout} aria-label="Cerrar sesión" className={iconButton}>
                <LogOut className="size-4" aria-hidden="true" />
              </button>
            </Hint>
          </div>
        </div>

        {/* Subtabs de la sección activa */}
        {subtabs.length > 0 ? (
          <nav
            aria-label={`Pantallas de ${current?.label}`}
            className="border-t border-sidebar-border [scrollbar-width:none] overflow-x-auto [&::-webkit-scrollbar]:hidden"
          >
            <ul className="flex w-max min-w-full items-stretch gap-1 px-2 sm:px-3">
              {subtabs.map((item) => {
                const Icon = item.icon;
                const active = isActive(item, pathname) || (!subtabs.some((i) => isActive(i, pathname)) && pathname.startsWith(item.href + "/"));
                return (
                  <li key={item.href} className="flex">
                    <Hint text={item.description}>
                      <Link
                        href={item.href}
                        ref={active ? activeTab : undefined}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "relative flex h-11 items-center gap-2 whitespace-nowrap px-3 text-sm transition-colors sm:h-10",
                          focusRing,
                          active ? "font-medium text-sidebar-foreground" : "text-frame-muted hover:text-sidebar-foreground"
                        )}
                      >
                        <Icon className="size-4 shrink-0" aria-hidden="true" />
                        {item.name}
                        {item.badge ? (
                          <span className="rounded-sm bg-sidebar-accent px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-frame-muted">
                            {item.badge}
                          </span>
                        ) : null}
                        {item.external ? <ArrowUpRight className="size-3.5 shrink-0 opacity-70" aria-hidden="true" /> : null}
                        {active ? <span className="absolute inset-x-3 bottom-0 h-0.5 bg-sidebar-primary" aria-hidden="true" /> : null}
                      </Link>
                    </Hint>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : null}
      </header>

      {/* Hoja de contenido flotante */}
      {/* tabIndex: la hoja scrollea por dentro, así que tiene que poder recibir foco para moverla con el teclado. */}
      <main
        tabIndex={0}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-background focus-visible:outline-none sm:mx-2 sm:mb-2 sm:rounded-xl"
      >
        <div className={sectionContentClass}>{children}</div>
      </main>

      {/* Secciones (celular): barra inferior fija */}
      <nav
        aria-label="Navegación principal"
        className="shrink-0 border-t border-sidebar-border bg-sidebar pb-[env(safe-area-inset-bottom)] text-sidebar-foreground sm:hidden"
      >
        <ul className="grid auto-cols-fr grid-flow-col">
          {sections.map((section) => {
            const Icon = section.icon;
            const active = section === current;
            return (
              <li key={section.label} className="flex">
                <Link
                  href={section.items[0].href}
                  aria-current={active ? (section.items.length > 1 ? "true" : "page") : undefined}
                  className={cn(
                    "relative flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[11px] transition-colors",
                    focusRing,
                    active ? "font-medium text-sidebar-primary" : "text-sidebar-foreground/75"
                  )}
                >
                  {active ? <span className="absolute inset-x-4 top-0 h-0.5 bg-sidebar-primary" aria-hidden="true" /> : null}
                  <Icon className="size-5 shrink-0" aria-hidden="true" />
                  <span className="max-w-full truncate px-1">{section.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
