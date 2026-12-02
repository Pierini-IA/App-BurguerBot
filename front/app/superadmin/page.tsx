"use client";

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { ArrowRight, CircleCheck, LayoutDashboard, Store, TriangleAlert, UsersRound } from "lucide-react";
import { Bone } from "@/components/ui/bone";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-layout";
import { EstadoPlanBadge, PlanBadge } from "@/components/superadmin/badges";
import { ErrorCarga } from "@/components/superadmin/estados";
import { PLANES, PLANES_ORDEN, ROLES, ROLES_ORDEN, estadoPlan, formatearFecha } from "@/components/superadmin/plan";
import { useLocalesStore } from "@/lib/stores/localesStore";
import { useUsuariosStore } from "@/lib/stores/usuariosStore";

function Kpi({ titulo, valor, detalle, icon: Icon }: { titulo: string; valor: number; detalle: string; icon: LucideIcon }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{titulo}</p>
        <span className="grid size-8 place-items-center rounded-lg bg-muted text-foreground">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-3 text-3xl font-semibold tabular-nums tracking-tight text-foreground">{valor}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detalle}</p>
    </div>
  );
}

/** Barra de distribución: proporción sobre el total, con el número siempre visible como texto. */
function Distribucion({ items, total }: { items: { label: string; valor: number }[]; total: number }) {
  return (
    <ul className="space-y-4">
      {items.map(({ label, valor }) => (
        <li key={label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="text-foreground">{label}</span>
            <span className="font-medium tabular-nums text-foreground">{valor}</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div className="h-full rounded-full bg-primary" style={{ width: total ? `${(valor / total) * 100}%` : 0 }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Panel({ titulo, children, accion }: { titulo: string; children: React.ReactNode; accion?: React.ReactNode }) {
  const id = useId();
  return (
    <section className="rounded-xl border border-border bg-card p-5" aria-labelledby={id}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={id} className="text-base font-semibold text-foreground">
          {titulo}
        </h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

function ResumenSkeleton() {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Cargando…</span>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5">
            <Bone className="h-3 w-24" />
            <Bone className="mt-4 h-8 w-16" />
            <Bone className="mt-3 h-3 w-32" />
          </div>
        ))}
      </div>
      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-xl border border-border bg-card p-5">
            <Bone className="h-4 w-40" />
            {Array.from({ length: 3 }).map((__, j) => (
              <Bone key={j} className="mt-5 h-6 w-full" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Resumen del SuperAdmin: totales, estado de los planes y distribución por plan y rol. */
export default function SuperAdminPage() {
  const { locales, error: errorLocales, fetchLocales } = useLocalesStore();
  const { usuarios, error: errorUsuarios, fetchUsuarios } = useUsuariosStore();
  const [cargado, setCargado] = useState(false);

  useEffect(() => {
    Promise.all([fetchLocales(), fetchUsuarios()]).finally(() => setCargado(true));
  }, [fetchLocales, fetchUsuarios]);

  const resumen = useMemo(() => {
    const conEstado = locales.map((l) => ({ local: l, estado: estadoPlan(l) }));
    const vigentes = conEstado.filter((x) => x.estado === "activo" || x.estado === "por-vencer").length;
    const atencion = conEstado
      .filter((x) => x.estado !== "activo")
      .sort((a, b) => (a.local.fechaFinPlan ?? "9999").localeCompare(b.local.fechaFinPlan ?? "9999"));
    return {
      vigentes,
      atencion,
      vencidos: conEstado.filter((x) => x.estado === "vencido" || x.estado === "suspendido").length,
      porPlan: PLANES_ORDEN.map((p) => ({ label: PLANES[p].nombre, valor: locales.filter((l) => l.planSuscripcion === p).length })),
      porRol: ROLES_ORDEN.map((r) => ({ label: ROLES[r].nombre, valor: usuarios.filter((u) => u.rol === r).length })),
    };
  }, [locales, usuarios]);

  const error = errorLocales ?? errorUsuarios;

  return (
    <>
      <SectionHeader
        eyebrow="Plataforma"
        title="Resumen"
        icon={LayoutDashboard}
        description="El estado de los locales que usan Platto y de sus planes de suscripción."
      />

      {!cargado ? (
        <ResumenSkeleton />
      ) : error && locales.length === 0 && usuarios.length === 0 ? (
        <div className="rounded-xl border border-border bg-card">
          <ErrorCarga
            mensaje={error}
            onReintentar={() => {
              fetchLocales();
              fetchUsuarios();
            }}
          />
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi titulo="Locales totales" valor={locales.length} detalle="Dados de alta en Platto" icon={Store} />
            <Kpi titulo="Planes vigentes" valor={resumen.vigentes} detalle="Activos y sin vencer" icon={CircleCheck} />
            <Kpi titulo="Vencidos o suspendidos" valor={resumen.vencidos} detalle="Sin acceso a las funciones del plan" icon={TriangleAlert} />
            <Kpi titulo="Usuarios totales" valor={usuarios.length} detalle="De todos los roles" icon={UsersRound} />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <Panel
              titulo="Planes que requieren atención"
              accion={
                <Button asChild variant="ghost" size="sm">
                  <Link href="/superadmin/locales">
                    Ver locales <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              }
            >
              {resumen.atencion.length === 0 ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <CircleCheck className="size-4 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                  Todos los planes están al día.
                </p>
              ) : (
                <ul className="divide-y divide-border/60">
                  {resumen.atencion.slice(0, 6).map(({ local, estado }) => (
                    <li key={local.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{local.nombre}</p>
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <PlanBadge plan={local.planSuscripcion} />
                          <span>Vence {formatearFecha(local.fechaFinPlan, "sin fecha")}</span>
                        </p>
                      </div>
                      <EstadoPlanBadge estado={estado} />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel titulo="Locales por plan">
              <Distribucion items={resumen.porPlan} total={locales.length} />
            </Panel>

            <Panel titulo="Usuarios por rol">
              <Distribucion items={resumen.porRol} total={usuarios.length} />
            </Panel>
          </div>
        </>
      )}
    </>
  );
}
