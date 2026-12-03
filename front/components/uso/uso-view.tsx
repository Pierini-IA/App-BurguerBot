"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Bot, DollarSign, MessagesSquare, Percent, RefreshCw, ShoppingBag, Activity } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { HelpHint } from "@/components/ui/help-hint";
import { Button } from "@/components/ui/button";
import { KpiCard, REPORT_CARD } from "@/components/reportes/kpi-card";
import { cn } from "@/lib/utils";
import { getErrorMessage } from "@/lib/api/axios";
import { esCancelacion } from "@/lib/api/reportes";
import { usoApi } from "@/lib/api/uso";
import { precioAR } from "@/lib/pedidos/formato";
import { etiquetaMes, mesActual, pedidosTotales, serieUso, sinActividad, sumarMeses } from "@/lib/uso/mes";
import type { UsoCanal, UsoResumen, UsoTotales } from "@/types/uso";
import { SelectorMes } from "./selector-mes";
import { LeyendaUso, UsoDiarioChart } from "./uso-chart";

/** Textos de ayuda: los mismos criterios que documenta ADR-020. */
export const AYUDA = {
  conversacion:
    "Una conversación es una ventana de 24 horas en la que el cliente escribió. La abre su primer mensaje; todo lo que mande en las 24 horas siguientes cuenta como la misma. Si vuelve a escribir después, es otra. Es como cuenta Meta, así que se puede comparar con su factura. Cuenta en el día en que se abrió.",
  mensajes:
    "Mensajes que mandaron los clientes por WhatsApp, Instagram, Messenger y comentarios. Abajo, las respuestas del bot que Meta aceptó.",
  pedidosBot: "Pedidos que tomó el bot en el chat durante el mes. No cuentan los cancelados.",
  ventasBot:
    "Total de los pedidos del bot confirmados, en preparación, listos, en camino o entregados. Igual que en Reportes: no suman los pendientes ni los cancelados.",
  porcentaje:
    "De todos los pedidos del mes (bot, panel o mostrador y salón, sin cancelados), qué parte entró por el bot.",
  canales: "Conversaciones, mensajes de clientes y pedidos del bot de cada canal de Meta en el mes.",
  derivaciones: "Veces que el bot pasó una conversación a una persona porque no podía resolverla.",
  conPersona: "Conversaciones en las que alguien del local respondió a mano desde el Inbox.",
  reservasBot: "Reservas que tomó el bot para este mes (por la fecha de la reserva), sin las canceladas.",
} as const;

type Resultado = { clave: string } & ({ ok: true; datos: UsoResumen } | { ok: false; mensaje: string });

const entero = (n: number) => n.toLocaleString("es-AR");
const porcentaje = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-AR", { maximumFractionDigits: 1 })}%`);

export function UsoView() {
  const [mes, setMes] = useState(() => mesActual());
  const [recarga, setRecarga] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const clave = `${mes}|${recarga}`;

  useEffect(() => {
    const ctrl = new AbortController();
    usoApi
      .getDelLocal(mes, { signal: ctrl.signal })
      .then((datos) => setResultado({ clave, ok: true, datos }))
      .catch((e) => {
        if (!esCancelacion(e)) setResultado({ clave, ok: false, mensaje: getErrorMessage(e) || "No se pudo cargar el uso del canal." });
      });
    return () => ctrl.abort();
  }, [clave, mes]);

  const actual = resultado?.clave === clave ? resultado : null;
  const cargando = actual === null;

  return (
    <>
      <SectionHeader
        eyebrow="Negocio"
        title="Uso del canal"
        icon={Activity}
        description="Cuánto se usó el chat con clientes (WhatsApp, Instagram y Messenger) en el mes: conversaciones, mensajes y pedidos que tomó el bot."
        actions={
          <>
            <SelectorMes mes={mes} onChange={setMes} />
            <Button variant="outline" size="lg" onClick={() => setRecarga((n) => n + 1)} disabled={cargando}>
              <RefreshCw className={cn(cargando && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
              Actualizar
            </Button>
          </>
        }
      />

      <p className="mb-6 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
        Cómo se cuenta una conversación
        <HelpHint label="Cómo se cuenta una conversación">{AYUDA.conversacion}</HelpHint>
      </p>

      {cargando ? (
        <UsoSkeleton />
      ) : !actual.ok ? (
        <div role="alert" className={cn(REPORT_CARD, "flex flex-col items-center gap-3 py-12 text-center")}>
          <AlertTriangle className="size-8 text-destructive" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="text-lg font-semibold">No se pudo cargar el uso del canal</h2>
          <p className="max-w-md text-sm text-muted-foreground">{actual.mensaje}</p>
          <Button onClick={() => setRecarga((n) => n + 1)}>Reintentar</Button>
        </div>
      ) : sinActividad(actual.datos.totales) ? (
        <SinActividad datos={actual.datos} onVerMes={setMes} />
      ) : (
        <Contenido datos={actual.datos} />
      )}
    </>
  );
}

function Contenido({ datos }: { datos: UsoResumen }) {
  const { totales: t, anterior: a } = datos;
  const serie = useMemo(() => serieUso(datos.diario), [datos.diario]);
  const mesLabel = etiquetaMes(datos.mes);
  const anteriorLabel = etiquetaMes(a.mes);

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <KpiCard
          featured
          title="Conversaciones"
          icon={MessagesSquare}
          value={entero(t.conversaciones)}
          actual={t.conversaciones}
          anterior={a.conversaciones}
          hint={AYUDA.conversacion}
        />
        <KpiCard
          title="Mensajes de clientes"
          icon={Bot}
          value={entero(t.mensajesCliente)}
          actual={t.mensajesCliente}
          anterior={a.mensajesCliente}
          hint={`${AYUDA.mensajes} Este mes: ${entero(t.mensajesBot)} del bot y ${entero(t.mensajesPersona)} a mano.`}
        />
        <KpiCard
          title="Pedidos por el bot"
          icon={ShoppingBag}
          value={entero(t.pedidosBot)}
          actual={t.pedidosBot}
          anterior={a.pedidosBot}
          hint={AYUDA.pedidosBot}
        />
        <KpiCard
          title="Ventas por el bot"
          icon={DollarSign}
          value={precioAR.format(t.ventasBot)}
          actual={t.ventasBot}
          anterior={a.ventasBot}
          hint={AYUDA.ventasBot}
        />
        <KpiCard
          title="Pedidos que entraron por el bot"
          icon={Percent}
          value={porcentaje(t.porcentajePedidosBot)}
          actual={t.porcentajePedidosBot ?? 0}
          anterior={a.porcentajePedidosBot ?? undefined}
          hint={AYUDA.porcentaje}
        />
      </div>

      <section className={REPORT_CARD} aria-labelledby="uso-diario-title">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 id="uso-diario-title" className="text-lg font-semibold tracking-tight">
              Por día
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">Conversaciones abiertas y pedidos del bot, {mesLabel}</p>
          </div>
          <LeyendaUso />
        </div>
        <figure className="relative mt-5">
          <figcaption className="sr-only">
            {`En ${mesLabel} hubo ${entero(t.conversaciones)} conversaciones y ${entero(t.pedidosBot)} pedidos por el bot. El detalle día por día está en «Ver datos en tabla».`}
          </figcaption>
          <UsoDiarioChart datos={serie} />
          <TablaDatos titulo={`Uso por día, ${mesLabel}`}>
            <thead>
              <tr>
                <th scope="col">Día</th>
                <th scope="col">Conversaciones</th>
                <th scope="col">Pedidos por el bot</th>
              </tr>
            </thead>
            <tbody>
              {serie.map((p) => (
                <tr key={p.fecha}>
                  <th scope="row" className="first-letter:uppercase">{p.etiquetaLarga}</th>
                  <td>{p.conversaciones}</td>
                  <td>{p.pedidosBot}</td>
                </tr>
              ))}
            </tbody>
          </TablaDatos>
        </figure>
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <PorCanal canales={datos.porCanal} />
        <Comparacion actual={t} anterior={a} mesLabel={mesLabel} anteriorLabel={anteriorLabel} />
      </div>
    </div>
  );
}

function PorCanal({ canales }: { canales: UsoCanal[] }) {
  const max = Math.max(1, ...canales.map((c) => c.conversaciones));
  return (
    <section className={REPORT_CARD} aria-labelledby="uso-canales-title">
      <div className="flex items-center gap-2">
        <h2 id="uso-canales-title" className="text-lg font-semibold tracking-tight">
          Por canal
        </h2>
        <HelpHint label="Qué muestra «Por canal»">{AYUDA.canales}</HelpHint>
      </div>
      {canales.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Ningún cliente escribió por chat este mes.</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {canales.map((c) => (
            <li key={c.canal} data-testid={`canal-${c.canal}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-sm font-medium">{c.nombre}</p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  <span className="font-semibold text-foreground">{entero(c.conversaciones)}</span> conv. ·{" "}
                  {entero(c.mensajesCliente)} mens. · {entero(c.pedidosBot)} ped.
                </p>
              </div>
              <div aria-hidden="true" className="mt-1.5 h-1.5 w-full rounded-[1px] bg-muted">
                <div className="h-full rounded-[1px] bg-brand-ink" style={{ width: `${(c.conversaciones / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Comparacion({
  actual,
  anterior,
  mesLabel,
  anteriorLabel,
}: {
  actual: UsoTotales;
  anterior: UsoTotales;
  mesLabel: string;
  anteriorLabel: string;
}) {
  const filas: Array<{ id: string; label: string; ayuda?: string; a: string; b: string }> = [
    { id: "pedidos-bot", label: "Pedidos por el bot", ayuda: AYUDA.pedidosBot, a: entero(actual.pedidosBot), b: entero(anterior.pedidosBot) },
    { id: "pedidos-manuales", label: "Pedidos del panel y mostrador", a: entero(actual.pedidosManuales), b: entero(anterior.pedidosManuales) },
    { id: "pedidos-salon", label: "Comandas del salón", a: entero(actual.pedidosSalon), b: entero(anterior.pedidosSalon) },
    { id: "pedidos-total", label: "Pedidos en total", a: entero(pedidosTotales(actual)), b: entero(pedidosTotales(anterior)) },
    { id: "ventas-bot", label: "Ventas por el bot", ayuda: AYUDA.ventasBot, a: precioAR.format(actual.ventasBot), b: precioAR.format(anterior.ventasBot) },
    { id: "reservas-bot", label: "Reservas por el bot", ayuda: AYUDA.reservasBot, a: entero(actual.reservasBot), b: entero(anterior.reservasBot) },
    { id: "mensajes-bot", label: "Respuestas del bot", a: entero(actual.mensajesBot), b: entero(anterior.mensajesBot) },
    { id: "derivaciones", label: "Derivadas a una persona", ayuda: AYUDA.derivaciones, a: entero(actual.derivaciones), b: entero(anterior.derivaciones) },
    { id: "con-persona", label: "Atendidas a mano", ayuda: AYUDA.conPersona, a: entero(actual.conversacionesConPersona), b: entero(anterior.conversacionesConPersona) },
  ];

  return (
    <section className={REPORT_CARD} aria-labelledby="uso-comparacion-title">
      <h2 id="uso-comparacion-title" className="text-lg font-semibold tracking-tight">
        Contra el mes anterior
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">Pedidos por origen, reservas y atención a mano.</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm [&_td]:py-2 [&_td]:pl-3 [&_td]:text-right [&_td]:tabular-nums [&_th]:py-2 [&_th]:text-left [&_th]:font-medium [&_thead_th]:text-xs [&_thead_th]:text-muted-foreground [&_thead_th:not(:first-child)]:pl-3 [&_thead_th:not(:first-child)]:text-right [&_tr]:border-b [&_tr]:border-border/60">
          <caption className="sr-only">{`Comparación de ${mesLabel} con ${anteriorLabel}`}</caption>
          <thead>
            <tr>
              <th scope="col">Métrica</th>
              <th scope="col" className="first-letter:uppercase">{mesLabel}</th>
              <th scope="col" className="first-letter:uppercase">{anteriorLabel}</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => (
              <tr key={f.id} data-testid={`fila-${f.id}`}>
                <th scope="row">
                  <span className="inline-flex items-center gap-1.5">
                    {f.label}
                    {f.ayuda ? <HelpHint label={`Qué cuenta «${f.label}»`}>{f.ayuda}</HelpHint> : null}
                  </span>
                </th>
                <td className="font-semibold">{f.a}</td>
                <td className="text-muted-foreground">{f.b}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SinActividad({ datos, onVerMes }: { datos: UsoResumen; onVerMes: (mes: string) => void }) {
  const anteriorConUso = !sinActividad(datos.anterior);
  const esMesActual = datos.mes === mesActual();
  return (
    <section
      aria-labelledby="uso-vacio-title"
      className={cn(REPORT_CARD, "flex flex-col items-center gap-3 border-dashed py-14 text-center")}
    >
      <span className="grid size-11 place-items-center rounded-sm bg-primary/15 text-brand-ink">
        <MessagesSquare className="size-5" strokeWidth={1.7} aria-hidden="true" />
      </span>
      <h2 id="uso-vacio-title" className="text-lg font-semibold">
        Sin actividad del canal en {etiquetaMes(datos.mes)}
      </h2>
      <p className="max-w-md text-sm text-muted-foreground">
        {esMesActual
          ? "Todavía no escribió ningún cliente este mes. Cuando lleguen mensajes por WhatsApp, Instagram o Messenger y el bot tome pedidos, los vas a ver acá."
          : "Ese mes no hubo mensajes de clientes ni pedidos. Probá con otro mes."}
      </p>
      {anteriorConUso ? (
        <Button variant="outline" onClick={() => onVerMes(sumarMeses(datos.mes, -1))}>
          Ver {etiquetaMes(datos.anterior.mes)}
        </Button>
      ) : null}
    </section>
  );
}

function UsoSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-4">
      <span className="sr-only">Cargando el uso del canal…</span>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-32 animate-pulse rounded-sm bg-muted-foreground/10 motion-reduce:animate-none" />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-sm bg-muted-foreground/10 motion-reduce:animate-none" />
    </div>
  );
}

/** Tabla de datos del gráfico, plegada por defecto (alternativa accesible y para copiar números). */
function TablaDatos({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <details className="group mt-4 border-t border-border pt-3">
      <summary className="inline-flex select-none items-center gap-1 rounded-sm text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60">
        <span className="group-open:hidden">Ver datos en tabla</span>
        <span className="hidden group-open:inline">Ocultar tabla</span>
      </summary>
      <div className="relative mt-3 max-h-80 overflow-auto outline-none focus-visible:ring-3 focus-visible:ring-ring/50" tabIndex={0} role="region" aria-label={titulo}>
        <table className="w-full text-sm [&_td]:py-1.5 [&_td]:text-right [&_td]:tabular-nums [&_th]:py-1.5 [&_th]:pr-3 [&_th]:text-left [&_th]:font-medium [&_thead_th]:sticky [&_thead_th]:top-0 [&_thead_th]:bg-card [&_thead_th]:text-xs [&_thead_th]:text-muted-foreground [&_thead_th:not(:first-child)]:text-right [&_tr]:border-b [&_tr]:border-border/60">
          <caption className="sr-only">{titulo}</caption>
          {children}
        </table>
      </div>
    </details>
  );
}
