import type { CSSProperties, ReactNode } from "react";

import { Carrusel, type Diapositiva } from "./carrusel";
import { ComentariosIcon, InstagramIcon, MessengerIcon, WhatsAppIcon } from "./channel-icons";

/**
 * Contenido de los tres carruseles (rubros, canales y funcionalidades). Cada tarjeta trae una
 * mini escena hecha con UI simplificada; las piezas con `lp-*` se animan con CSS cuando la
 * tarjeta queda activa. Datos ficticios.
 */

const orden = (i: number) => ({ "--i": i }) as CSSProperties;

type Icono = typeof WhatsAppIcon;

/* ---------- Rubros ---------- */

function PedidoMini({ Icon, canal, mensaje, pedido, total }: { Icon: Icono; canal: string; mensaje: string; pedido: string; total: string }) {
  return (
    <div className="flex h-full flex-col text-[13px]">
      <p className="lp-in flex items-center gap-1.5 text-xs text-lp-muted" style={orden(0)}>
        <Icon className="size-4" /> {canal}
      </p>
      <p className="lp-in mt-2 max-w-[92%] rounded-[3px] border border-lp-line bg-lp-raise px-2.5 py-1.5 leading-[1.35]" style={orden(1)}>
        {mensaje}
      </p>
      <p className="lp-in mt-auto flex items-baseline justify-between gap-3 border-t border-dashed border-lp-line-strong pt-2" style={orden(2)}>
        <span className="truncate font-condensed text-[15px] font-semibold">{pedido}</span>
        <span className="shrink-0 font-semibold text-lp-gold-ink">{total}</span>
      </p>
    </div>
  );
}

const rubros: Diapositiva[] = [
  {
    id: "cafe",
    titulo: "Cafés",
    texto: "Encargos para retirar y pedidos de la mañana, sin atender el celular detrás de la barra.",
    visual: <PedidoMini Icon={InstagramIcon} canal="Instagram" mensaje="¿Me guardás 6 medialunas para retirar a las 10?" pedido="6 Medialunas, retira 10:00" total="$ 7.200" />,
  },
  {
    id: "pizzeria",
    titulo: "Pizzerías",
    texto: "Los viernes a la noche el bot atiende todos los chats a la vez y suma el envío.",
    visual: <PedidoMini Icon={WhatsAppIcon} canal="WhatsApp" mensaje="Una grande de muzza y 2 fainá, con envío." pedido="Grande muzza + 2 Fainá" total="$ 19.700" />,
  },
  {
    id: "restaurante",
    titulo: "Restaurantes",
    texto: "Reservas por chat y pedidos para llevar, con las mesas del salón en el mismo panel.",
    visual: <PedidoMini Icon={WhatsAppIcon} canal="WhatsApp" mensaje="Mesa para 4 el sábado a las 21, ¿hay lugar?" pedido="Reserva sáb 21:00, 4 personas" total="Confirmada" />,
  },
  {
    id: "rotiseria",
    titulo: "Rotiserías",
    texto: "Pedidos con horario de retiro, para que la cocina sepa qué sale primero.",
    visual: <PedidoMini Icon={MessengerIcon} canal="Messenger" mensaje="Un pollo al spiedo con papas para las 21." pedido="Pollo al spiedo + Papas" total="$ 21.000" />,
  },
  {
    id: "hamburgueseria",
    titulo: "Hamburgueserías",
    texto: "Extras y combos bien cobrados: el bot suma el cheddar, el bacon y la bebida.",
    visual: <PedidoMini Icon={WhatsAppIcon} canal="WhatsApp" mensaje="Dos dobles con cheddar y unas papas." pedido="2 Doble cheddar + Papas" total="$ 24.800" />,
  },
  {
    id: "cerveceria",
    titulo: "Cervecerías",
    texto: "Pedidos para la mesa y reservas para el after, con el stock al día.",
    visual: <PedidoMini Icon={InstagramIcon} canal="Instagram" mensaje="2 pintas de IPA y unas rabas para la mesa 6." pedido="2 Pinta IPA + Rabas" total="$ 18.900" />,
  },
  {
    id: "heladeria",
    titulo: "Heladerías",
    texto: "Kilos y cuartos con sus gustos, y el bot avisa si un gusto se terminó.",
    visual: <PedidoMini Icon={WhatsAppIcon} canal="WhatsApp" mensaje="1 kg: dulce de leche, chocolate y limón." pedido="1 kg, 3 gustos" total="$ 14.500" />,
  },
  {
    id: "dark-kitchen",
    titulo: "Dark kitchens",
    texto: "Sin salón y sin mostrador: todos los pedidos entran por chat y van directo a la cocina.",
    visual: <PedidoMini Icon={MessengerIcon} canal="Messenger" mensaje="2 bowls de pollo teriyaki, sin sésamo." pedido="2 Bowl teriyaki" total="$ 23.600" />,
  },
];

/* ---------- Canales ---------- */

function ChatMini({ Icon, origen, entrada, respuesta }: { Icon: Icono; origen: string; entrada: ReactNode; respuesta: string }) {
  return (
    <div className="flex h-full flex-col gap-2 text-[13px] leading-[1.35]">
      <p className="lp-in flex items-center gap-1.5 text-xs text-lp-muted" style={orden(0)}>
        <Icon className="size-4" /> {origen}
      </p>
      <div className="lp-in max-w-[88%] rounded-[3px] border border-lp-line bg-lp-raise px-2.5 py-1.5" style={orden(1)}>
        {entrada}
      </div>
      <p className="lp-in ml-auto max-w-[88%] rounded-[3px] border border-lp-gold/60 bg-lp-gold/10 px-2.5 py-1.5" style={orden(2)}>
        {respuesta}
      </p>
    </div>
  );
}

const canales: Diapositiva[] = [
  {
    id: "whatsapp",
    acento: "#25D366",
    titulo: "WhatsApp",
    texto: "Pedidos y reservas por chat, con el número de tu local.",
    visual: <ChatMini Icon={WhatsAppIcon} origen="Chat de WhatsApp" entrada="¿Tienen la promo de los martes?" respuesta="¡Sí! Dos medianas de muzza a $ 15.900. ¿Te armo el pedido?" />,
  },
  {
    id: "instagram",
    acento: "#D62976",
    titulo: "Instagram Direct",
    texto: "Pedidos por mensaje directo desde el perfil de tu local.",
    visual: <ChatMini Icon={InstagramIcon} origen="Mensaje directo" entrada="Hola! ¿Hacen envíos a Almagro?" respuesta="Sí, el envío a Almagro sale $ 1.300. ¿Qué te mando?" />,
  },
  {
    id: "messenger",
    acento: "#A033FF",
    titulo: "Messenger",
    texto: "Pedidos desde la página de Facebook, con el mismo bot y el mismo menú.",
    visual: <ChatMini Icon={MessengerIcon} origen="Página de Facebook" entrada="¿Hasta qué hora toman pedidos?" respuesta="Hoy hasta las 23:30. ¿Querés ver el menú?" />,
  },
  {
    id: "comentarios",
    acento: "#1877F2",
    titulo: "Comentarios",
    texto: "Responde los comentarios de tus publicaciones de Instagram y Facebook.",
    visual: (
      <ChatMini
        Icon={ComentariosIcon}
        origen="Comentario en una publicación"
        entrada={
          <>
            <span className="font-semibold">@flor.pz</span> ¿Precio de la de jamón y morrones?
          </>
        }
        respuesta="¡Hola Flor! La grande sale $ 13.400."
      />
    ),
  },
];

/* ---------- Funcionalidades ---------- */

function CocinaMini() {
  return (
    <div className="grid h-full grid-cols-3 gap-2 overflow-hidden">
      {[
        ["#131", "2 Doble cheddar"],
        ["#132", "1 Grande muzza"],
        ["#133", "4 Medialuna"],
      ].map(([n, it], i) => (
        <div key={n} className="lp-slide self-start rounded-[3px] border border-lp-line-strong bg-lp-panel p-2" style={orden(i)}>
          <p className="font-condensed text-lg font-bold leading-none">{n}</p>
          <p className="mt-1 font-condensed text-xs font-semibold leading-4">{it}</p>
          <p className={`mt-2 h-0.5 ${i === 0 ? "bg-[var(--acento)]" : "bg-lp-line-strong"}`} />
        </div>
      ))}
    </div>
  );
}

function StockMini() {
  const items = [
    ["Muzzarella", 0.12, true],
    ["Harina", 0.64, false],
    ["Salsa de tomate", 0.48, false],
  ] as const;
  return (
    <ul className="flex h-full flex-col justify-center gap-3 text-xs">
      {items.map(([n, v, bajo]) => (
        <li key={n}>
          <p className="flex justify-between">
            <span className="font-medium">{n}</span>
            {bajo ? <span className="lp-in font-semibold text-lp-gold-ink" style={orden(8)}>Stock bajo</span> : null}
          </p>
          <span className="mt-1 block h-1.5 bg-lp-line">
            <span className={`block h-full origin-left ${bajo ? "lp-drain bg-[var(--acento)]" : "bg-lp-line-strong"}`} style={{ transform: `scaleX(${v})` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

function ReservasMini() {
  const ocupadas = [1, 4, 5, 7];
  return (
    <div className="flex h-full flex-col">
      <div className="grid flex-1 grid-cols-4 gap-2">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="relative grid place-items-center rounded-[3px] border border-lp-line-strong font-condensed text-sm font-semibold">
            {ocupadas.includes(i) ? (
              <span className="lp-in absolute inset-0 rounded-[2px] bg-[color-mix(in_oklch,var(--acento)_28%,transparent)]" style={orden(ocupadas.indexOf(i))} />
            ) : null}
            <span className="relative">{i + 1}</span>
          </div>
        ))}
      </div>
      <p className="lp-in mt-2 text-xs" style={orden(4)}>
        <span className="font-semibold">Mesa 8</span> <span className="text-lp-muted">reservada por chat para las 21:00</span>
      </p>
    </div>
  );
}

function InboxMini() {
  return (
    <ul className="flex h-full flex-col justify-center divide-y divide-lp-line border-y border-lp-line text-xs">
      {[
        ["Martina", "El pedido llegó frío", "Tomada por vos", true],
        ["@juli.cafe", "¿Hacen tortas por encargo?", "Atiende el bot", false],
        ["Diego", "Listo, confirmado", "Atiende el bot", false],
      ].map(([n, m, e, tomada], i) => (
        <li key={n as string} className="flex items-baseline justify-between gap-2 py-2">
          <span className="min-w-0 truncate">
            <span className="font-semibold">{n}</span> <span className="text-lp-muted">{m}</span>
          </span>
          <span className={tomada ? "lp-in shrink-0 font-semibold text-lp-gold-ink" : "shrink-0 text-lp-muted"} style={orden(i + 1)}>
            {e}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ReportesMini() {
  const barras = [30, 45, 38, 60, 52, 74, 90];
  return (
    <div className="flex h-full flex-col">
      <p className="text-xs text-lp-muted">Ventas de la semana</p>
      <div className="mt-2 flex flex-1 items-end gap-2">
        {barras.map((h, i) => (
          <span key={i} className={`lp-grow-y flex-1 ${i === barras.length - 1 ? "bg-[var(--acento)]" : "bg-lp-line-strong"}`} style={{ height: `${h}%`, ...orden(i) }} />
        ))}
      </div>
    </div>
  );
}

function EmailsMini() {
  return (
    <ul className="flex h-full flex-col justify-center gap-2 text-xs">
      {[
        ["Stock bajo", "La muzzarella llegó a su mínimo"],
        ["Resumen diario", "48 pedidos y $ 612.400 ayer"],
        ["Resumen semanal", "Lo más vendido de la semana"],
      ].map(([t, d], i) => (
        <li key={t} className="lp-in flex gap-2 rounded-[3px] border border-lp-line bg-lp-panel px-2.5 py-1.5" style={orden(i)}>
          <span className="font-semibold">{t}</span>
          <span className="truncate text-lp-muted">{d}</span>
        </li>
      ))}
    </ul>
  );
}

const funciones: Diapositiva[] = [
  {
    id: "cocina",
    acento: "#F97316",
    titulo: "Cocina en tiempo real",
    texto: "Los pedidos de todos los canales entran solos a la pantalla de la cocina y cambian de estado con un toque.",
    visual: <CocinaMini />,
  },
  {
    id: "stock",
    acento: "#EF4444",
    titulo: "Stock por receta",
    texto: "Cuando falta un ingrediente, el producto se marca agotado y el bot deja de ofrecerlo. Las bebidas no necesitan receta.",
    visual: <StockMini />,
  },
  {
    id: "reservas",
    acento: "#14B8A6",
    titulo: "Mesas y reservas",
    texto: "Organizá las mesas del local y tomá reservas desde el panel o por chat, en los planes que lo incluyen.",
    visual: <ReservasMini />,
  },
  {
    id: "inbox",
    acento: "#3B82F6",
    titulo: "Inbox con toma humana",
    texto: "Todas las conversaciones en una bandeja. Tomás la que quieras y después se la devolvés al bot.",
    visual: <InboxMini />,
  },
  {
    id: "reportes",
    acento: "#A855F7",
    titulo: "Dashboard y reportes",
    texto: "Cómo viene el día de un vistazo y, en Premium, los reportes de ventas y lo más pedido.",
    visual: <ReportesMini />,
  },
  {
    id: "emails",
    acento: "#22C55E",
    titulo: "Avisos por email",
    texto: "Stock bajo, errores del bot y resúmenes diarios o semanales, sin entrar al panel.",
    visual: <EmailsMini />,
  },
];

export function CarruselRubros() {
  return <Carrusel etiqueta="Rubros gastronómicos" diapositivas={rubros} />;
}

export function CarruselCanales() {
  return <Carrusel etiqueta="Canales donde atiende el bot" diapositivas={canales} intervalo={4500} />;
}

export function CarruselFunciones() {
  return <Carrusel etiqueta="Funcionalidades del panel" diapositivas={funciones} intervalo={5500} />;
}
