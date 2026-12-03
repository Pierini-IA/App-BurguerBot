import {
  Activity,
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
  Wallet,
} from "lucide-react";
import type { ShellNavItem, ShellNavSection } from "./app-shell";
import { canAccess } from "@/lib/auth/route-access";
import type { Rol } from "@/types/usuario";

/** Ítem del panel de admin, con la `Feature` del plan que lo habilita (si aplica). */
type AdminNavItem = ShellNavItem & { requiredFeature?: string };
type AdminNavSection = Omit<ShellNavSection, "items"> & { items: AdminNavItem[] };

/**
 * Navegación única del panel de admin: cinco secciones en la barra superior y, dentro de cada
 * una, sus pantallas como subtabs. La `description` de cada ítem es el texto de su tooltip.
 */
const adminSections: AdminNavSection[] = [
  {
    label: "Inicio",
    icon: LayoutDashboard,
    description: "Resumen del día: ventas, pedidos en curso y stock bajo.",
    items: [
      {
        name: "Dashboard",
        href: "/admin/dashboard",
        icon: LayoutDashboard,
        description: "Resumen del día: ventas, pedidos en curso y stock bajo.",
      },
    ],
  },
  {
    label: "Pedidos",
    icon: ReceiptText,
    description: "Pedidos, chats con clientes, cocina y mostrador.",
    items: [
      {
        name: "Pedidos",
        href: "/admin/pedidos",
        icon: ReceiptText,
        description: "Todos los pedidos del local, con su detalle y estado.",
      },
      {
        name: "Inbox",
        href: "/admin/inbox",
        icon: Inbox,
        requiredFeature: "BOT_WHATSAPP",
        description: "Chats de WhatsApp, Instagram y Messenger. Podés tomar una conversación y responder vos.",
      },
      {
        name: "Cocina",
        href: "/cocina",
        icon: ChefHat,
        external: true,
        description: "Tablero de cocina a pantalla completa, para la tablet de la cocina.",
      },
      {
        name: "Mostrador",
        href: "/mostrador",
        icon: ConciergeBell,
        external: true,
        description: "Tablero del mostrador a pantalla completa: entregas, retiros y pedidos a mano.",
      },
    ],
  },
  {
    label: "Menú",
    icon: UtensilsCrossed,
    description: "Lo que vendés: productos, categorías, extras e ingredientes.",
    items: [
      {
        name: "Productos",
        href: "/admin/productos",
        icon: UtensilsCrossed,
        description: "Lo que ofrecés, con precio, promo, receta y extras.",
      },
      {
        name: "Categorías",
        href: "/admin/categorias",
        icon: Tags,
        description: "Los grupos en que se ordena el menú (ej. Hamburguesas, Bebidas).",
      },
      {
        name: "Extras",
        href: "/admin/extras",
        icon: CirclePlus,
        description: "Agregados con precio que el cliente suma a un producto.",
      },
      {
        name: "Ingredientes",
        href: "/admin/ingredientes",
        icon: Carrot,
        description: "Stock de ingredientes. Se descuenta solo con cada venta.",
      },
    ],
  },
  {
    label: "Salón",
    icon: Armchair,
    description: "Mesas del local, personal y reservas.",
    items: [
      {
        name: "Mesas",
        href: "/admin/mesas",
        icon: Armchair,
        description: "Las mesas del local y su capacidad.",
      },
      {
        name: "Mozo",
        href: "/mozo",
        icon: ConciergeBell,
        external: true,
        description: "La pantalla del mozo: abrir mesas, cargar comandas y cobrar.",
      },
      {
        name: "Personal",
        href: "/admin/personal",
        icon: UsersRound,
        description: "Mozos, mostrador y cocina del local. Definí el PIN para entrar rápido en el salón.",
      },
      {
        name: "Reservas",
        href: "/admin/reservas",
        icon: CalendarDays,
        requiredFeature: "SISTEMA_RESERVAS",
        description: "Reservas por día y franja horaria.",
      },
    ],
  },
  {
    label: "Negocio",
    icon: Store,
    description: "Reportes, bot, estados de pedidos y configuración del local.",
    items: [
      {
        name: "Reportes",
        href: "/admin/reportes",
        icon: BarChart3,
        badge: "PREMIUM",
        requiredFeature: "REPORTES_AVANZADOS",
        description: "Ventas por período, productos más vendidos y horas pico.",
      },
      {
        name: "Caja",
        href: "/admin/caja",
        icon: Wallet,
        description: "Abrir y cerrar la caja del turno, ingresos y egresos de efectivo y arqueo.",
      },
      {
        name: "Bot",
        href: "/admin/bot",
        icon: Bot,
        requiredFeature: "BOT_WHATSAPP",
        description: "Cómo habla el bot y qué datos del negocio puede dar. Incluye un simulador.",
      },
      {
        name: "Uso del canal",
        href: "/admin/uso",
        icon: Activity,
        requiredFeature: "BOT_WHATSAPP",
        description: "Conversaciones, mensajes y pedidos que tomó el bot en el mes.",
      },
      {
        name: "Estados de pedidos",
        href: "/admin/estados",
        icon: ListChecks,
        description: "Nombres, colores y avisos al cliente de cada paso del pedido.",
      },
      {
        name: "Configuración",
        href: "/admin/configuracion",
        icon: Settings,
        description: "Horarios, modalidades, canales de Meta, impresión y emails.",
      },
    ],
  },
];

/**
 * Secciones del admin filtradas por las features del plan del local y por el rol
 * (ej. SUPERADMIN entra al panel pero no a cocina ni a mostrador). Una sección que se queda
 * sin pantallas no se muestra.
 */
export function adminNav(hasFeature: (feature: string) => boolean, rol?: Rol | null): ShellNavSection[] {
  return adminSections
    .map((section) => ({
      ...section,
      items: section.items
        .filter((item) => !item.requiredFeature || hasFeature(item.requiredFeature))
        .filter((item) => !rol || canAccess(item.href, rol))
        .map((item): ShellNavItem => {
          const visible: AdminNavItem = { ...item };
          delete visible.requiredFeature;
          return visible;
        }),
    }))
    .filter((section) => section.items.length > 0);
}

export const superadminNav: ShellNavSection[] = [
  {
    label: "Resumen",
    icon: LayoutDashboard,
    description: "Estado general de la plataforma.",
    items: [
      { name: "Resumen", href: "/superadmin", icon: LayoutDashboard, description: "Estado general de la plataforma." },
    ],
  },
  {
    label: "Locales",
    icon: Store,
    description: "Alta, plan y estado de cada local.",
    items: [
      {
        name: "Locales",
        href: "/superadmin/locales",
        icon: Store,
        match: "prefix",
        description: "Alta, plan y estado de cada local.",
      },
    ],
  },
  {
    label: "Usuarios",
    icon: UsersRound,
    description: "Usuarios de todos los locales y sus roles.",
    items: [
      {
        name: "Usuarios",
        href: "/superadmin/usuarios",
        icon: UsersRound,
        match: "prefix",
        description: "Usuarios de todos los locales y sus roles.",
      },
    ],
  },
  {
    label: "Uso",
    icon: Activity,
    description: "Conversaciones y pedidos del bot de cada local, por mes.",
    items: [
      {
        name: "Uso por local",
        href: "/superadmin/uso",
        icon: Activity,
        description: "Conversaciones y pedidos del bot de cada local, por mes.",
      },
    ],
  },
];
