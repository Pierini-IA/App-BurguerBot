import {
  Armchair,
  BarChart3,
  Bot,
  CalendarDays,
  Carrot,
  ChefHat,
  CirclePlus,
  Inbox,
  ConciergeBell,
  LayoutDashboard,
  ListChecks,
  ReceiptText,
  Settings,
  Store,
  Tags,
  UsersRound,
  UtensilsCrossed,
} from "lucide-react";
import type { ShellNavItem, ShellNavSection } from "./app-shell";
import { canAccess } from "@/lib/auth/route-access";
import type { Rol } from "@/types/usuario";

/** Ítem del panel de admin, con la `Feature` del plan que lo habilita (si aplica). */
type AdminNavItem = ShellNavItem & { requiredFeature?: string };

/**
 * Navegación única del panel de admin (reemplaza el menú de `app/admin/layout.tsx`
 * y el `AdminSidebar` que quedó sin uso).
 */
const adminSections: { label: string; items: AdminNavItem[] }[] = [
  {
    label: "Operación",
    items: [
      { name: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
      { name: "Pedidos", href: "/admin/pedidos", icon: ReceiptText },
      { name: "Inbox", href: "/admin/inbox", icon: Inbox, requiredFeature: "BOT_WHATSAPP" },
      { name: "Panel de cocina", href: "/cocina", icon: ChefHat },
      { name: "Mostrador", href: "/mostrador", icon: ConciergeBell },
    ],
  },
  {
    label: "Menú",
    items: [
      { name: "Productos", href: "/admin/productos", icon: UtensilsCrossed },
      { name: "Categorías", href: "/admin/categorias", icon: Tags },
      { name: "Extras", href: "/admin/extras", icon: CirclePlus },
      { name: "Ingredientes", href: "/admin/ingredientes", icon: Carrot },
    ],
  },
  {
    label: "Local",
    items: [
      {
        name: "Reservas",
        href: "/admin/reservas",
        icon: CalendarDays,
        requiredFeature: "SISTEMA_RESERVAS",
      },
      { name: "Mesas", href: "/admin/mesas", icon: Armchair },
      {
        name: "Bot",
        href: "/admin/bot",
        icon: Bot,
        requiredFeature: "BOT_WHATSAPP",
      },
      {
        name: "Reportes",
        href: "/admin/reportes",
        icon: BarChart3,
        badge: "PREMIUM",
        requiredFeature: "REPORTES_AVANZADOS",
      },
      { name: "Estados de pedidos", href: "/admin/estados", icon: ListChecks },
      { name: "Configuración", href: "/admin/configuracion", icon: Settings },
    ],
  },
];

/**
 * Secciones del admin filtradas por las features del plan del local y por el rol
 * (ej. SUPERADMIN entra al panel pero no a cocina ni a mostrador).
 */
export function adminNav(hasFeature: (feature: string) => boolean, rol?: Rol | null): ShellNavSection[] {
  return adminSections.map((section) => ({
    label: section.label,
    items: section.items
      .filter((item) => !item.requiredFeature || hasFeature(item.requiredFeature))
      .filter((item) => !rol || canAccess(item.href, rol))
      .map(({ name, href, icon, match, badge }): ShellNavItem => ({ name, href, icon, match, badge })),
  }));
}

export const superadminNav: ShellNavSection[] = [
  {
    label: "Plataforma",
    items: [
      { name: "Resumen", href: "/superadmin", icon: LayoutDashboard },
      { name: "Locales", href: "/superadmin/locales", icon: Store, match: "prefix" },
      { name: "Usuarios", href: "/superadmin/usuarios", icon: UsersRound, match: "prefix" },
    ],
  },
];
