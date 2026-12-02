import { Bike, CalendarClock, ChefHat, ClipboardList, ConciergeBell, LineChart, Package, UsersRound } from "lucide-react";
import { Reveal, Stagger, StaggerItem } from "./motion";

const features = [
  {
    icon: ChefHat,
    title: "Cocina en tiempo real",
    text: "Los pedidos de todos los canales entran solos a la pantalla de la cocina, por orden de llegada, y cambian de estado con un toque.",
  },
  {
    icon: ConciergeBell,
    title: "Mostrador y comandas",
    text: "Cargá pedidos del salón o para llevar e imprimí la comanda desde el mismo panel.",
  },
  {
    icon: ClipboardList,
    title: "Menú, extras y promos",
    text: "Armá tu carta con precios, extras y promos por día y horario. La promo vigente se cobra al precio de promo.",
  },
  {
    icon: Package,
    title: "Stock por receta",
    text: "Cuando falta un ingrediente, el producto se marca agotado y el bot deja de ofrecerlo. Las bebidas y otros productos simples no necesitan receta.",
  },
  {
    icon: Bike,
    title: "Delivery con costo de envío",
    text: "Definí tus zonas y el costo de envío: el bot lo informa y se suma solo al total del pedido.",
  },
  {
    icon: CalendarClock,
    title: "Mesas y reservas",
    text: "Organizá las mesas del local y tomá reservas desde el panel o por chat, en los planes que lo incluyen.",
  },
  {
    icon: LineChart,
    title: "Dashboard y reportes",
    text: "Mirá cómo viene el día de un vistazo y, en Premium, los reportes de ventas y los productos más pedidos.",
  },
  {
    icon: UsersRound,
    title: "Un usuario para cada rol",
    text: "Administración, mostrador y cocina entran con su usuario y ven solo lo que les toca.",
  },
];

export function Features() {
  return (
    <section id="funcionalidades" aria-labelledby="funcionalidades-titulo" className="scroll-mt-20 bg-muted/60 py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <Reveal className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[.16em] text-brand-ink">Funcionalidades</p>
          <h2 id="funcionalidades-titulo" className="mt-3 text-4xl font-bold tracking-[-.03em] sm:text-5xl">
            Todo el local en un solo panel.
          </h2>
          <p className="mt-5 text-muted-foreground">
            Lo que hoy anotás en papel, en planillas y en el chat del celular, ordenado en un lugar. Sirve igual para una pizzería, un café o una cervecería.
          </p>
        </Reveal>
        <Stagger as="ul" className="mt-10 grid gap-3 sm:mt-14 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
          {features.map(({ icon: Icon, title, text }) => (
            <StaggerItem as="li" key={title} className="grid grid-cols-[auto_1fr] gap-x-4 rounded-2xl border border-border bg-card p-5 sm:block sm:p-6">
              <span className="row-span-2 grid size-11 place-items-center rounded-xl bg-primary/15 text-brand-ink">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h3 className="text-lg font-semibold sm:mt-5">{title}</h3>
              <p className="mt-1 text-sm leading-6 text-muted-foreground sm:mt-2">{text}</p>
            </StaggerItem>
          ))}
        </Stagger>
      </div>
    </section>
  );
}
