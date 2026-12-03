"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  CalendarDays,
  ChevronRight,
  LayoutDashboard,
  Package,
  Receipt,
  RefreshCw,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Bone } from "@/components/ui/bone";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { KpiCard } from "@/components/dashboard/kpi-card";
import { EstadoPedidoBadge } from "@/components/pedidos/estado-pedido-badge";
import { useLocal } from "@/lib/context/LocalContext";
import { usePedidosSocket } from "@/lib/hooks/usePedidosSocket";
import { estadisticasApi } from "@/lib/api/estadisticas";
import { pedidosApi } from "@/lib/api/pedidos";
import { ingredientesApi } from "@/lib/api/ingredientes";
import { getErrorMessage } from "@/lib/api/axios";
import { EstadoPedido, type EstadisticasDelDia, type Pedido } from "@/types/api";
import type { Ingrediente } from "@/types/producto";
import { UNIDAD_MEDIDA_CORTA } from "@/types/producto";
import { cantidadAR } from "@/components/admin/gestion/piezas";
import { cantidadItems, horaCorta, precioAR } from "@/lib/pedidos/formato";
import { cn } from "@/lib/utils";

const ULTIMOS_PEDIDOS = 5;
const INGREDIENTES_A_VIGILAR = 4;
/** Espera antes de recalcular los KPIs tras un evento en vivo (agrupa ráfagas de eventos). */
const ESPERA_REFRESCO_MS = 800;

/** Mismos estados que no generan ingreso en el backend (ReportesService.ESTADOS_CON_INGRESO). */
const SIN_INGRESO = new Set<EstadoPedido>([EstadoPedido.PENDIENTE, EstadoPedido.CANCELADO]);
const EN_CURSO = new Set<EstadoPedido>([
  EstadoPedido.PENDIENTE,
  EstadoPedido.CONFIRMADO,
  EstadoPedido.EN_PREPARACION,
  EstadoPedido.LISTO,
  EstadoPedido.EN_CAMINO,
]);

export default function DashboardPage() {
  const { telefonoLocal, nombreLocal, hasFeature } = useLocal();

  const [stats, setStats] = useState<EstadisticasDelDia | null>(null);
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [ingredientes, setIngredientes] = useState<Ingrediente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    if (!telefonoLocal) return;
    setCargando(true);
    setError(null);
    try {
      const [statsData, pedidosData, ingredientesData] = await Promise.all([
        estadisticasApi.getDelDia(telefonoLocal),
        pedidosApi.getDelDia(telefonoLocal),
        ingredientesApi.getAll(),
      ]);
      setStats(statsData);
      setPedidos(pedidosData);
      setIngredientes(ingredientesData);
    } catch (e) {
      setError(getErrorMessage(e) || "No se pudo cargar el resumen del día");
    } finally {
      setCargando(false);
    }
  }, [telefonoLocal]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // --- Tiempo real: cada evento actualiza la lista y recalcula los KPIs en silencio. ---
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refrescarStats = useCallback(() => {
    if (!telefonoLocal) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      estadisticasApi
        .getDelDia(telefonoLocal)
        .then(setStats)
        .catch(() => {
          /* si falla, quedan los últimos KPIs; el botón Actualizar reintenta */
        });
    }, ESPERA_REFRESCO_MS);
  }, [telefonoLocal]);
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const alCambiarPedido = useCallback(
    (p: Pedido) => {
      setPedidos((prev) => (prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev]));
      refrescarStats();
    },
    [refrescarStats]
  );

  const { conectado } = usePedidosSocket({
    telefonoLocal,
    onNuevoPedido: alCambiarPedido,
    onActualizacion: alCambiarPedido,
    onModificado: alCambiarPedido,
    onCancelado: alCambiarPedido,
    onRepartidorAsignado: alCambiarPedido,
  });

  // --- Derivados ---
  const conIngreso = useMemo(() => pedidos.filter((p) => !SIN_INGRESO.has(p.estado)).length, [pedidos]);
  const enCurso = useMemo(() => pedidos.filter((p) => EN_CURSO.has(p.estado)).length, [pedidos]);
  const ticketPromedio = stats && conIngreso > 0 ? stats.ingresosPedidos / conIngreso : null;

  const ultimosPedidos = useMemo(
    () =>
      [...pedidos]
        .sort((a, b) => new Date(b.horaPedido).getTime() - new Date(a.horaPedido).getTime())
        .slice(0, ULTIMOS_PEDIDOS),
    [pedidos]
  );

  const aVigilar = useMemo(
    () => [...ingredientes].sort((a, b) => (a.stockActual ?? 0) - (b.stockActual ?? 0)).slice(0, INGREDIENTES_A_VIGILAR),
    [ingredientes]
  );

  const tieneReservas = hasFeature("SISTEMA_RESERVAS");
  const listo = !cargando && stats !== null;
  const sinMovimiento = listo && stats.totalPedidos === 0 && stats.totalReservas === 0;

  const header = (
    <SectionHeader
      eyebrow="Resumen"
      icon={LayoutDashboard}
      title="Dashboard"
      description={nombreLocal ? `Cómo viene el día de hoy en ${nombreLocal}.` : "Cómo viene el día de hoy."}
      actions={
        <>
          <EnVivo conectado={conectado} />
          <Button variant="outline" onClick={() => void cargar()} disabled={cargando} aria-label="Actualizar dashboard">
            <RefreshCw className={cn(cargando && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
            Actualizar
          </Button>
        </>
      }
    />
  );

  if (error) {
    return (
      <div>
        {header}
        <Empty className="border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <LayoutDashboard aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No se pudo cargar el resumen</EmptyTitle>
            <EmptyDescription>{error}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button onClick={() => void cargar()}>Reintentar</Button>
          </EmptyContent>
        </Empty>
      </div>
    );
  }

  return (
    <div aria-busy={cargando}>
      {header}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          featured
          testId="kpi-ingresos"
          title="Ingresos de hoy"
          icon={Wallet}
          value={listo ? precioAR.format(stats.ingresosTotal ?? 0) : null}
          caption={
            listo
              ? stats.ingresosReservas > 0
                ? `Pedidos ${precioAR.format(stats.ingresosPedidos)} · Reservas ${precioAR.format(stats.ingresosReservas)}`
                : "Pedidos confirmados en adelante"
              : undefined
          }
          hint="Suma los pedidos del día que ya generan ingreso (no cuenta los pendientes ni los cancelados) y el gasto de las reservas. Coincide con Reportes."
        />
        <KpiCard
          testId="kpi-pedidos"
          title="Pedidos de hoy"
          icon={ShoppingBag}
          value={listo ? String(stats.totalPedidos) : null}
          caption={listo ? (enCurso === 1 ? "1 en curso" : `${enCurso} en curso`) : undefined}
          hint="Todos los pedidos del día, en cualquier estado."
        />
        <KpiCard
          testId="kpi-reservas"
          title="Reservas de hoy"
          icon={CalendarDays}
          value={listo ? String(stats.totalReservas) : null}
          caption={listo ? (tieneReservas ? "Con horario de hoy" : "Tu plan no incluye reservas") : undefined}
        />
        <KpiCard
          testId="kpi-ticket"
          title="Ticket promedio"
          icon={Receipt}
          value={listo ? (ticketPromedio !== null ? precioAR.format(ticketPromedio) : "—") : null}
          caption={
            listo
              ? conIngreso > 0
                ? `Sobre ${conIngreso} pedido${conIngreso === 1 ? "" : "s"} con ingreso`
                : "Sin pedidos con ingreso todavía"
              : undefined
          }
          hint="Ingresos por pedidos dividido la cantidad de pedidos que generan ingreso."
        />
      </div>

      {sinMovimiento ? (
        <Empty className="mt-6 border border-border bg-card" data-testid="dashboard-vacio">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <ShoppingBag aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Todavía no hay movimiento hoy</EmptyTitle>
            <EmptyDescription>
              Cuando entre el primer pedido (por el bot o cargado en el local) lo vas a ver acá en el momento.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild variant="outline">
              <Link href="/admin/pedidos">Ir a Pedidos</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Panel title="Últimos pedidos" href="/admin/pedidos" verTodoLabel="Ver todo: pedidos" className="lg:col-span-2">
          {cargando ? (
            <FilasSkeleton n={4} />
          ) : ultimosPedidos.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">Todavía no entró ningún pedido hoy.</p>
          ) : (
            <ul className="divide-y divide-border/70">
              {ultimosPedidos.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-14 shrink-0 text-sm font-bold tabular-nums">#{p.id}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.cliente?.nombre ?? "Sin datos"}</p>
                      <p className="text-xs text-muted-foreground">
                        {horaCorta(p.horaPedido)} · {cantidadItems(p)} ítem{cantidadItems(p) !== 1 ? "s" : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="hidden text-sm font-semibold tabular-nums sm:inline">
                      {precioAR.format(p.total ?? 0)}
                    </span>
                    <EstadoPedidoBadge estado={p.estado} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Stock bajo" href="/admin/ingredientes" verTodoLabel="Ver todo: ingredientes">
          {cargando ? (
            <FilasSkeleton n={4} />
          ) : aVigilar.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">Todavía no cargaste ingredientes.</p>
          ) : (
            <ul className="divide-y divide-border/70">
              {aVigilar.map((i) => {
                const agotado = (i.stockActual ?? 0) <= 0;
                return (
                  <li key={i.id} className="flex items-baseline justify-between gap-3 py-3">
                    <span className="flex min-w-0 items-center gap-2 text-sm">
                      <Package className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate">{i.nombre}</span>
                    </span>
                    <span className={cn("shrink-0 text-sm font-semibold tabular-nums", agotado && "text-destructive")}>
                      {cantidadAR(Number(i.stockActual ?? 0))} {UNIDAD_MEDIDA_CORTA[i.unidadMedida]}
                      {agotado ? <span className="sr-only"> (sin stock)</span> : null}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function EnVivo({ conectado }: { conectado: boolean }) {
  return (
    <span
      className="inline-flex h-8 items-center gap-2 rounded-lg border border-border px-2.5 text-xs font-medium text-muted-foreground"
      role="status"
    >
      <span
        aria-hidden="true"
        className={cn("size-2 rounded-full", conectado ? "bg-emerald-500" : "bg-muted-foreground/50")}
      />
      {conectado ? "En vivo" : "Sin conexión en vivo"}
    </span>
  );
}

function Panel({
  title,
  href,
  verTodoLabel,
  className,
  children,
}: {
  title: string;
  href: string;
  verTodoLabel: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className={cn("rounded-2xl border border-border bg-card p-5 sm:p-6", className)}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="truncate text-base font-semibold">{title}</h2>
        <Link
          href={href}
          aria-label={verTodoLabel}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md text-sm font-medium text-brand-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Ver todo
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      {children}
    </section>
  );
}

function FilasSkeleton({ n }: { n: number }) {
  return (
    <div className="py-1">
      {Array.from({ length: n }).map((_, i) => (
        <Bone key={i} className="my-3 h-9 w-full" />
      ))}
    </div>
  );
}
