"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, LogOut, Menu, X, type LucideIcon } from "lucide-react";
import { PlattoLogo, PlattoMark } from "@/components/brand/platto-logo";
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
}

export interface ShellNavSection {
  label: string;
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

// ---------------------------------------------------------------------------
// Estado del sidebar colapsado, persistido en localStorage (sin setState en efectos).
// ---------------------------------------------------------------------------
const COLLAPSED_KEY = "platto-sidebar-collapsed";
const listeners = new Set<() => void>();

function subscribeCollapsed(callback: () => void) {
  listeners.add(callback);
  window.addEventListener("storage", callback);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", callback);
  };
}

function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === "true";
  } catch {
    return false;
  }
}

function writeCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, String(value));
  } catch {
    /* sin almacenamiento: el estado dura lo que la pestaña */
  }
  listeners.forEach((listener) => listener());
}

function useCollapsed() {
  return useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
}

function initialsOf(value: string) {
  const parts = value.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
}

// Estilos compartidos entre la barra de escritorio y el menú mobile.
const itemBase =
  "flex w-full items-center gap-2.5 rounded-md text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const itemIdle = "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground";
const itemActive = "bg-sidebar-primary font-medium text-sidebar-primary-foreground";
const sectionLabel = "px-3 pb-1 pt-3 text-[11px] font-medium text-frame-muted";

function RailTooltip({ label, collapsed, children }: { label: string; collapsed: boolean; children: ReactNode }) {
  if (!collapsed) return <>{children}</>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  );
}

function isActive(item: ShellNavItem, pathname: string) {
  return item.match === "prefix" ? pathname === item.href || pathname.startsWith(item.href + "/") : pathname === item.href;
}

/**
 * Shell del panel estilo Pierini: marco carbón con sidebar (240px, 72px colapsado) y la
 * página como hoja flotante redondeada. En mobile, barra superior y menú a pantalla completa.
 */
export function AppShell({ children, sections, area, account, onLogout }: AppShellProps) {
  const pathname = usePathname();
  const collapsed = useCollapsed();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = (variant: "desktop" | "mobile") =>
    sections.map((section, index) => (
      <div key={section.label}>
        <p className={cn(sectionLabel, variant === "desktop" && collapsed && "hidden")}>{section.label}</p>
        {variant === "desktop" && collapsed && index > 0 ? (
          <div className="mx-3 my-2 h-px bg-sidebar-border" aria-hidden="true" />
        ) : null}
        {section.items.map((item) => {
          const Icon = item.icon;
          const active = isActive(item, pathname);
          const compact = variant === "desktop" && collapsed;
          return (
            <RailTooltip key={item.href} label={item.name} collapsed={compact}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                aria-label={compact ? item.name : undefined}
                onClick={variant === "mobile" ? () => setMobileOpen(false) : undefined}
                className={cn(
                  itemBase,
                  variant === "mobile" ? "h-10 px-3" : "mt-0.5 h-9",
                  variant === "desktop" && (compact ? "justify-center px-0" : "justify-start px-3"),
                  active ? itemActive : itemIdle
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                <span className={cn(compact && "hidden")}>{item.name}</span>
                {item.badge && !compact ? (
                  <span
                    className={cn(
                      "ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold tracking-wide",
                      active ? "bg-sidebar-primary-foreground/15" : "bg-sidebar-accent text-frame-muted"
                    )}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </Link>
            </RailTooltip>
          );
        })}
      </div>
    ));

  const accountBlock = (compact: boolean) => (
    <div className={cn("flex min-w-0 items-center gap-3", compact ? "justify-center" : "px-2")}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sidebar-primary/20 text-xs font-semibold text-sidebar-primary">
        {initialsOf(account.name)}
      </span>
      <div className={cn("min-w-0", compact && "hidden")}>
        <p className="truncate text-sm font-medium text-sidebar-foreground">{account.name}</p>
        <p className="truncate text-xs text-frame-muted">
          {account.detail}
          {account.plan ? <span className="ml-1.5 rounded bg-sidebar-accent px-1.5 py-px text-[10px] font-semibold uppercase">{account.plan}</span> : null}
        </p>
      </div>
    </div>
  );

  const footerActions = (compact: boolean, onAction?: () => void) => (
    <>
      <RailTooltip label="Cambiar tema" collapsed={compact}>
        <ThemeToggle
          showLabel={!compact}
          className={cn(itemBase, itemIdle, "h-9", compact ? "justify-center px-0" : "justify-start px-3")}
        />
      </RailTooltip>
      <RailTooltip label="Cerrar sesión" collapsed={compact}>
        <button
          type="button"
          onClick={() => {
            onAction?.();
            onLogout();
          }}
          // Solo hace falta aria-label en el riel compacto (sin texto visible); con texto,
          // el nombre accesible sale del propio texto y coincide con lo que se ve.
          aria-label={compact ? "Cerrar sesión" : undefined}
          className={cn(itemBase, itemIdle, "h-9", compact ? "justify-center px-0" : "justify-start px-3")}
        >
          <LogOut className="size-4 shrink-0" aria-hidden="true" />
          <span className={cn(compact && "hidden")}>Cerrar sesión</span>
        </button>
      </RailTooltip>
    </>
  );

  return (
    <div className="flex h-dvh min-w-0 flex-col overflow-hidden bg-frame md:flex-row">
      {/* Barra superior mobile */}
      <header className="relative z-50 flex h-12 shrink-0 items-center justify-between bg-sidebar px-2.5 text-sidebar-foreground md:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen((open) => !open)}
          aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={mobileOpen}
          className="grid size-9 place-items-center rounded-md hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
        </button>
        <PlattoLogo tone="light" className="[&>span:first-child]:size-7" />
        <span className="size-9" aria-hidden="true" />
      </header>

      {mobileOpen ? (
        <div className="fixed inset-x-0 bottom-0 top-12 z-40 flex flex-col bg-sidebar text-sidebar-foreground md:hidden">
          <div className="border-b border-sidebar-border px-2 py-3">{accountBlock(false)}</div>
          <nav className="min-h-0 flex-1 overflow-y-auto px-2 pb-3" aria-label="Navegación principal">
            {navLinks("mobile")}
          </nav>
          <div className="border-t border-sidebar-border p-2">{footerActions(false, () => setMobileOpen(false))}</div>
        </div>
      ) : null}

      {/* Sidebar de escritorio */}
      <aside
        className={cn(
          "relative z-20 hidden shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width] duration-300 ease-in-out motion-reduce:transition-none md:flex",
          collapsed ? "w-[72px]" : "w-60"
        )}
      >
        <div className={cn("flex shrink-0 items-center pb-5 pt-5", collapsed ? "justify-center px-2" : "px-5")}>
          {collapsed ? <PlattoMark /> : <PlattoLogo tone="light" subtitle={area} />}
        </div>
        <button
          type="button"
          onClick={() => writeCollapsed(!collapsed)}
          aria-label={collapsed ? "Expandir menú" : "Contraer menú"}
          aria-expanded={!collapsed}
          className="absolute right-0 top-1/2 z-30 grid size-6 -translate-y-1/2 translate-x-1/2 place-items-center rounded-full border border-sidebar-border bg-sidebar text-frame-muted shadow-md transition hover:bg-sidebar-primary hover:text-sidebar-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring"
        >
          {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
        </button>

        <div className="border-b border-sidebar-border p-2 pb-3">{accountBlock(collapsed)}</div>

        <nav className="min-h-0 flex-1 overflow-y-auto px-2 py-1" aria-label="Navegación principal">
          {navLinks("desktop")}
        </nav>

        <div className="border-t border-sidebar-border p-2">{footerActions(collapsed)}</div>
      </aside>

      {/* Hoja de contenido flotante */}
      <main className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-background md:my-2 md:mr-2 md:rounded-xl">
        <div className={sectionContentClass}>{children}</div>
      </main>
    </div>
  );
}
