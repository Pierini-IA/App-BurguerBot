"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  CalendarDays,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Receipt,
  RefreshCw,
  Users,
  X,
} from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Bone } from "@/components/ui/bone";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { PlanSinReservas } from "@/components/reservas/plan-sin-reservas";
import { esPlanSinReservas, reservasApi } from "@/lib/api/reservas";
import { configuracionApi } from "@/lib/api/configuracion";
import { getErrorMessage } from "@/lib/api/axios";
import { useLocal } from "@/lib/context/LocalContext";
import { fechaISO, horaCorta, precioAR } from "@/lib/pedidos/formato";
import { EstadoReserva, type ReservaResponseDTO } from "@/types/api";
import type { MiConfiguracion } from "@/types/local";

const ESTADO_LABEL: Record<EstadoReserva, string> = {
  [EstadoReserva.CONFIRMADA]: "Confirmada",
  [EstadoReserva.OCUPADA]: "En mesa",
  [EstadoReserva.FINALIZADA]: "Finalizada",
  [EstadoReserva.CANCELADA]: "Cancelada",
};

/** Estados desde los que se puede cancelar o registrar el gasto (ADR-012). */
const ABIERTAS = new Set<EstadoReserva>([EstadoReserva.CONFIRMADA, EstadoReserva.OCUPADA]);

function EstadoBadge({ estado }: { estado: EstadoReserva }) {
  if (estado === EstadoReserva.CANCELADA) return <Badge variant="destructive">{ESTADO_LABEL[estado]}</Badge>;
  if (estado === EstadoReserva.FINALIZADA) return <Badge variant="secondary">{ESTADO_LABEL[estado]}</Badge>;
  return <Badge variant="outline">{ESTADO_LABEL[estado]}</Badge>;
}

function sumarDias(fecha: string, dias: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return fechaISO(new Date(y, m - 1, d + dias));
}

/** "Miércoles, 2 de diciembre": solo la primera letra en mayúscula (con `capitalize` de CSS quedaba "2 De Diciembre"). */
function fechaLarga(fecha: string): string {
  const [y, m, d] = fecha.split("-").map(Number);
  const texto = new Date(y, m - 1, d).toLocaleDateString("es-AR", { weekday: "long", day: "numeric", month: "long" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** "19:00:00" → minutos desde medianoche. */
function aMinutos(hora: string): number {
  const [h, m] = hora.split(":").map(Number);
  return h * 60 + (m || 0);
}

function deMinutos(min: number): string {
  const n = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
}

/**
 * Turnos de reserva del local: apertura + k × intervalo hasta el cierre (exclusivo).
 * Si el cierre es menor o igual a la apertura, la franja cruza la medianoche (como en el backend).
 */
function turnosDelLocal(config: MiConfiguracion | null): string[] {
  if (!config?.horaAperturaReservas || !config.horaCierreReservas) return [];
  const intervalo = (config.intervaloMinutosReservas ?? 0) > 0 ? (config.intervaloMinutosReservas as number) : 30;
  const inicio = aMinutos(config.horaAperturaReservas);
  let fin = aMinutos(config.horaCierreReservas);
  if (fin <= inicio) fin += 1440;
  const turnos: string[] = [];
  for (let t = inicio; t < fin; t += intervalo) turnos.push(deMinutos(t));
  return turnos;
}

type FormReserva = { nombre: string; telefono: string; hora: string; personas: string; observaciones: string };

const FORM_VACIO: FormReserva = { nombre: "", telefono: "", hora: "", personas: "2", observaciones: "" };

export default function ReservasPage() {
  const { telefonoLocal, miLocal, planSuscripcion } = useLocal();
  const tel = telefonoLocal ?? undefined;

  const [fecha, setFecha] = useState(() => fechaISO(new Date()));
  const [reservas, setReservas] = useState<ReservaResponseDTO[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** El plan no incluye SISTEMA_RESERVAS (o está vencido): el backend respondió 402 (ADR-015). */
  const [sinPlan, setSinPlan] = useState(false);
  const [config, setConfig] = useState<MiConfiguracion | null>(null);

  // Nueva reserva
  const [creando, setCreando] = useState(false);
  const [form, setForm] = useState<FormReserva>(FORM_VACIO);
  const [requestId, setRequestId] = useState("");
  const [errorForm, setErrorForm] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  // Registrar gasto
  const [gastoDe, setGastoDe] = useState<ReservaResponseDTO | null>(null);
  const [gasto, setGasto] = useState("");
  const [errorGasto, setErrorGasto] = useState<string | null>(null);

  // Cancelar (confirmación en dos pasos)
  const [confirmarCancelar, setConfirmarCancelar] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      setReservas(await reservasApi.getDelDia(fecha, tel));
      setSinPlan(false);
    } catch (e) {
      if (esPlanSinReservas(e)) {
        setSinPlan(true);
      } else {
        setError(getErrorMessage(e) || "No se pudieron cargar las reservas");
      }
    } finally {
      setCargando(false);
    }
  }, [fecha, tel]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    // Horario de reservas para sugerir turnos; si no se puede leer (p. ej. SUPERADMIN), se carga la hora a mano.
    configuracionApi
      .get()
      .then(setConfig)
      .catch(() => setConfig(null));
  }, []);

  const todosLosTurnos = useMemo(() => turnosDelLocal(config), [config]);
  // Hoy no se ofrecen los turnos que ya pasaron: el backend los rechaza ("una hora que ya pasó").
  // La reserva se guarda como `${fecha}T${hora}`, así que un turno de madrugada (00:30) es de esta fecha.
  const turnos = (() => {
    if (fecha !== fechaISO(new Date())) return todosLosTurnos;
    const ahora = new Date();
    const minutosAhora = ahora.getHours() * 60 + ahora.getMinutes();
    return todosLosTurnos.filter((t) => aMinutos(t) > minutosAhora);
  })();

  const resumen = useMemo(() => {
    const activas = reservas.filter((r) => ABIERTAS.has(r.estado));
    return {
      activas: activas.length,
      personas: activas.reduce((acc, r) => acc + r.numeroPersonas, 0),
      gasto: reservas
        .filter((r) => r.estado === EstadoReserva.FINALIZADA)
        .reduce((acc, r) => acc + (r.gastoTotal ?? 0), 0),
    };
  }, [reservas]);

  const abrirNueva = () => {
    setForm({ ...FORM_VACIO, hora: turnos[0] ?? "" });
    setRequestId(crypto.randomUUID()); // uno por intento: reintentar el mismo envío no duplica
    setErrorForm(null);
    setCreando(true);
  };

  const crear = async (e: FormEvent) => {
    e.preventDefault();
    const personas = Number(form.personas);
    if (!form.nombre.trim() || !form.telefono.trim()) return setErrorForm("Nombre y teléfono son obligatorios.");
    if (!form.hora) return setErrorForm("Elegí un horario.");
    if (!Number.isInteger(personas) || personas < 1) return setErrorForm("La cantidad de personas tiene que ser mayor a 0.");

    setGuardando(true);
    setErrorForm(null);
    try {
      const creada = await reservasApi.create(
        {
          requestId,
          cliente: { nombre: form.nombre.trim(), telefono: form.telefono.trim() },
          horaReserva: `${fecha}T${form.hora}:00`,
          numeroPersonas: personas,
          observaciones: form.observaciones.trim() || undefined,
        },
        tel
      );
      const mesas = [...creada.mesas].map((m) => m.numero).sort((a, b) => a - b).join(", ");
      toast.success(`Reserva confirmada: ${form.hora} · mesa${creada.mesas.length > 1 ? "s" : ""} ${mesas}`);
      setCreando(false);
      void cargar();
    } catch (err) {
      setErrorForm(getErrorMessage(err) || "No se pudo crear la reserva");
    } finally {
      setGuardando(false);
    }
  };

  const cancelar = async (r: ReservaResponseDTO) => {
    setOcupado(r.id);
    try {
      await reservasApi.cancelar(r.id, tel);
      toast.success(`Reserva de ${r.cliente.nombre} cancelada`);
      setConfirmarCancelar(null);
      void cargar();
    } catch (err) {
      toast.error(getErrorMessage(err) || "No se pudo cancelar la reserva");
      void cargar();
    } finally {
      setOcupado(null);
    }
  };

  const abrirGasto = (r: ReservaResponseDTO) => {
    setGastoDe(r);
    setGasto("");
    setErrorGasto(null);
  };

  const registrarGasto = async (e: FormEvent) => {
    e.preventDefault();
    if (!gastoDe) return;
    const monto = Number(gasto.replace(",", "."));
    if (gasto.trim() === "" || !Number.isFinite(monto) || monto < 0) return setErrorGasto("Ingresá un monto válido (0 o más).");

    setOcupado(gastoDe.id);
    setErrorGasto(null);
    try {
      await reservasApi.registrarGasto(gastoDe.id, monto, tel);
      toast.success(`Gasto de ${precioAR.format(monto)} registrado`);
      setGastoDe(null);
      void cargar();
    } catch (err) {
      setErrorGasto(getErrorMessage(err) || "No se pudo registrar el gasto");
    } finally {
      setOcupado(null);
    }
  };

  const esHoy = fecha === fechaISO(new Date());

  if (sinPlan) {
    return (
      <>
        <SectionHeader
          eyebrow="Local"
          title="Reservas"
          icon={CalendarDays}
          description="Turnos, mesas y gasto por reserva, desde el panel o por chat con el bot."
        />
        <PlanSinReservas planActual={miLocal?.planNombre ?? planSuscripcion} />
      </>
    );
  }

  return (
    <>
      <SectionHeader
        eyebrow="Local"
        title="Reservas"
        icon={CalendarDays}
        description={
          config?.horaAperturaReservas && config.horaCierreReservas
            ? `Turnos de ${config.intervaloMinutosReservas ?? 30} min entre las ${config.horaAperturaReservas.slice(0, 5)} y las ${config.horaCierreReservas.slice(0, 5)}. Las mesas se asignan solas según la capacidad y lo que esté libre en esa franja.`
            : "Las mesas se asignan solas según la capacidad y lo que esté libre en esa franja."
        }
        actions={
          <Button onClick={abrirNueva} size="lg">
            <CalendarPlus data-icon="inline-start" />
            Nueva reserva
          </Button>
        }
      />

      {config && !config.permiteReservas ? (
        <p className="mb-4 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
          Las reservas están desactivadas en la configuración del local: no se van a poder crear nuevas.
        </p>
      ) : null}

      {/* Selector de día */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <Button variant="outline" size="icon" aria-label="Día anterior" onClick={() => setFecha((f) => sumarDias(f, -1))}>
          <ChevronLeft />
        </Button>
        <Input
          type="date"
          aria-label="Día"
          value={fecha}
          onChange={(e) => e.target.value && setFecha(e.target.value)}
          className="h-8 w-auto"
        />
        <Button variant="outline" size="icon" aria-label="Día siguiente" onClick={() => setFecha((f) => sumarDias(f, 1))}>
          <ChevronRight />
        </Button>
        {!esHoy ? (
          <Button variant="ghost" onClick={() => setFecha(fechaISO(new Date()))}>
            Hoy
          </Button>
        ) : null}
        <span className="text-sm text-muted-foreground">{fechaLarga(fecha)}</span>
        <Button variant="ghost" size="icon" aria-label="Actualizar" className="ml-auto" onClick={() => void cargar()}>
          <RefreshCw className={cargando ? "animate-spin" : undefined} />
        </Button>
      </div>

      {/* Resumen del día */}
      <div className="mb-5 grid grid-cols-3 gap-3">
        {[
          { label: "Reservas activas", valor: String(resumen.activas) },
          { label: "Personas esperadas", valor: String(resumen.personas) },
          { label: "Gasto registrado", valor: precioAR.format(resumen.gasto) },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            {cargando ? (
              <Bone className="mt-2 h-6 w-14" />
            ) : (
              <p className="mt-1 text-lg font-semibold tabular-nums">{s.valor}</p>
            )}
          </div>
        ))}
      </div>

      {/* Listado */}
      {error ? (
        <Empty className="border border-border">
          <EmptyHeader>
            <EmptyTitle>No se pudieron cargar las reservas</EmptyTitle>
            <EmptyDescription>{error}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={() => void cargar()}>
              Reintentar
            </Button>
          </EmptyContent>
        </Empty>
      ) : cargando ? (
        <div className="overflow-hidden rounded-xl border border-border bg-card" role="status" aria-busy="true">
          <span className="sr-only">Cargando…</span>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 border-b border-border/60 px-4 py-4 last:border-b-0">
              <Bone className="h-5 w-14" />
              <Bone className="h-4 flex-1" />
              <Bone className="h-4 w-20" />
            </div>
          ))}
        </div>
      ) : reservas.length === 0 ? (
        <Empty className="border border-dashed border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDays />
            </EmptyMedia>
            <EmptyTitle>Sin reservas para este día</EmptyTitle>
            <EmptyDescription>Las reservas que entren por el panel o por el bot van a aparecer acá.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={abrirNueva}>
              <CalendarPlus data-icon="inline-start" />
              Nueva reserva
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <ul className="overflow-hidden rounded-xl border border-border bg-card">
          {reservas.map((r) => {
            const abierta = ABIERTAS.has(r.estado);
            const mesas = [...r.mesas].sort((a, b) => a.numero - b.numero);
            return (
              <li
                key={r.id}
                className={`flex flex-col gap-3 border-b border-border/60 px-4 py-4 last:border-b-0 sm:flex-row sm:items-center sm:gap-5 ${
                  abierta ? "" : "opacity-70"
                }`}
              >
                <div className="flex items-baseline gap-2 sm:w-32 sm:shrink-0 sm:flex-col sm:gap-0.5">
                  <span className="text-lg font-semibold tabular-nums">{horaCorta(r.horaReserva)}</span>
                  {r.horaFin ? (
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Clock className="size-3" aria-hidden="true" />
                      hasta {horaCorta(r.horaFin)}
                    </span>
                  ) : null}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">{r.cliente.nombre}</span>
                    <EstadoBadge estado={r.estado} />
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Users className="size-3.5" aria-hidden="true" />
                      {r.numeroPersonas} {r.numeroPersonas === 1 ? "persona" : "personas"}
                    </span>
                    <span>
                      {mesas.length > 1 ? "Mesas" : "Mesa"} {mesas.map((m) => m.numero).join(" + ")}
                    </span>
                    <span>{r.cliente.telefono}</span>
                    {r.estado === EstadoReserva.FINALIZADA && r.gastoTotal != null ? (
                      <span className="font-medium text-foreground">{precioAR.format(r.gastoTotal)}</span>
                    ) : null}
                  </p>
                  {r.observaciones ? <p className="mt-1 text-sm italic text-muted-foreground">“{r.observaciones}”</p> : null}
                </div>

                {abierta ? (
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button variant="outline" size="sm" onClick={() => abrirGasto(r)} disabled={ocupado === r.id}>
                      <Receipt data-icon="inline-start" />
                      Registrar gasto
                    </Button>
                    {confirmarCancelar === r.id ? (
                      <>
                        <Button variant="destructive" size="sm" onClick={() => void cancelar(r)} disabled={ocupado === r.id}>
                          Confirmar cancelación
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setConfirmarCancelar(null)}>
                          Volver
                        </Button>
                      </>
                    ) : (
                      <Button variant="ghost" size="sm" onClick={() => setConfirmarCancelar(r.id)}>
                        <X data-icon="inline-start" />
                        Cancelar
                      </Button>
                    )}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {/* Nueva reserva */}
      <Sheet open={creando} onOpenChange={setCreando}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <form onSubmit={crear} className="flex min-h-full flex-col">
            <SheetHeader>
              <SheetTitle>Nueva reserva</SheetTitle>
              <SheetDescription>{fechaLarga(fecha)}</SheetDescription>
            </SheetHeader>
            <FieldGroup className="px-4">
              <Field>
                <FieldLabel htmlFor="res-nombre">Nombre</FieldLabel>
                <Input
                  id="res-nombre"
                  autoComplete="off"
                  value={form.nombre}
                  onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="res-telefono">Teléfono</FieldLabel>
                <Input
                  id="res-telefono"
                  type="tel"
                  autoComplete="off"
                  placeholder="+54 9 11 …"
                  value={form.telefono}
                  onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                  required
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field>
                  <FieldLabel htmlFor="res-hora">Horario</FieldLabel>
                  {todosLosTurnos.length > 0 && turnos.length === 0 ? (
                    <p className="flex h-8 items-center text-sm text-muted-foreground">
                      No quedan turnos hoy. Elegí otro día.
                    </p>
                  ) : turnos.length > 0 ? (
                    <select
                      id="res-hora"
                      value={form.hora}
                      onChange={(e) => setForm({ ...form, hora: e.target.value })}
                      className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                    >
                      {turnos.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id="res-hora"
                      type="time"
                      value={form.hora}
                      onChange={(e) => setForm({ ...form, hora: e.target.value })}
                      required
                    />
                  )}
                </Field>
                <Field>
                  <FieldLabel htmlFor="res-personas">Personas</FieldLabel>
                  <Input
                    id="res-personas"
                    type="number"
                    min={1}
                    inputMode="numeric"
                    value={form.personas}
                    onChange={(e) => setForm({ ...form, personas: e.target.value })}
                    required
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor="res-obs">Observaciones</FieldLabel>
                <Input
                  id="res-obs"
                  maxLength={500}
                  placeholder="Cumpleaños, silla para bebé…"
                  value={form.observaciones}
                  onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                />
                <FieldDescription>
                  La reserva ocupa la mesa un tiempo fijo; si no hay mesas libres en ese horario, probá otro turno.
                </FieldDescription>
              </Field>
              {errorForm ? <FieldError>{errorForm}</FieldError> : null}
            </FieldGroup>
            <SheetFooter>
              <Button type="submit" size="lg" disabled={guardando}>
                {guardando ? "Reservando…" : "Confirmar reserva"}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setCreando(false)}>
                Cancelar
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {/* Registrar gasto */}
      <Sheet open={gastoDe !== null} onOpenChange={(o) => !o && setGastoDe(null)}>
        <SheetContent className="w-full sm:max-w-md">
          <form onSubmit={registrarGasto} className="flex min-h-full flex-col">
            <SheetHeader>
              <SheetTitle>Registrar gasto</SheetTitle>
              <SheetDescription>
                {gastoDe
                  ? `${gastoDe.cliente.nombre} · ${horaCorta(gastoDe.horaReserva)} · ${gastoDe.numeroPersonas} personas. La reserva queda finalizada.`
                  : null}
              </SheetDescription>
            </SheetHeader>
            <FieldGroup className="px-4">
              <Field>
                <FieldLabel htmlFor="res-gasto">Total consumido (ARS)</FieldLabel>
                <Input
                  id="res-gasto"
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  autoFocus
                  value={gasto}
                  onChange={(e) => setGasto(e.target.value)}
                  required
                />
              </Field>
              {errorGasto ? <FieldError>{errorGasto}</FieldError> : null}
            </FieldGroup>
            <SheetFooter>
              <Button type="submit" size="lg" disabled={gastoDe !== null && ocupado === gastoDe.id}>
                Registrar y finalizar
              </Button>
              <Button type="button" variant="ghost" onClick={() => setGastoDe(null)}>
                Cancelar
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
