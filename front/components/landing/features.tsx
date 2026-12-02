import { CalendarClock, ChefHat, ClipboardList, ConciergeBell, LineChart, Package } from "lucide-react";
import { Reveal, Stagger, StaggerItem } from "./motion";

const features = [
  {
    icon: ChefHat,
    title: "Panel de cocina en tiempo real",
    text: "Los pedidos entran solos a la pantalla de la cocina, ordenados por llegada, y se pasan a en preparación o listo con un toque.",
  },
  {
    icon: ConciergeBell,
    title: "Mostrador y comandas",
    text: "Cargá pedidos del salón o para llevar e imprimí la comanda del pedido desde el mismo panel.",
  },
  {
    icon: ClipboardList,
    title: "Menú, extras y categorías",
    text: "Armá tu carta con precios, extras y categorías. Lo que cambies se refleja en el bot al momento.",
  },
  {
    icon: Package,
    title: "Stock por ingrediente",
    text: "Cada producto tiene su receta. Cuando falta un ingrediente, el producto se marca agotado y el bot deja de ofrecerlo.",
  },
  {
    icon: CalendarClock,
    title: "Mesas y reservas",
    text: "Organizá las mesas del local y tomá reservas, también por WhatsApp en los planes que lo incluyen.",
  },
  {
    icon: LineChart,
    title: "Dashboard y reportes",
    text: "Mirá cómo viene el día de un vistazo y, en Premium, los reportes de ventas y los productos más pedidos.",
  },
];

export function Features() {
  return (
    <section id="funcionalidades" className="scroll-mt-20 bg-muted/60 py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-brand-ink">Funcionalidades</p>
          <h2 className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">Todo el local en un solo panel.</h2>
          <p className="mt-5 text-muted-foreground">
            Lo que hoy anotás en papel, en planillas y en el chat del celular, ordenado en un lugar.
          </p>
        </Reveal>
        <Stagger as="ul" className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, text }) => (
            <StaggerItem as="li" key={title} className="rounded-2xl border border-border bg-card p-7">
              <span className="grid size-11 place-items-center rounded-xl bg-primary/15 text-brand-ink">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="mt-5 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{text}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  );
}
