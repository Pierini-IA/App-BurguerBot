"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Armchair, Plus, Users } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { GestionTabla, frenarClick, type ColumnaGestion } from "@/components/admin/gestion/GestionTabla";
import { FormularioDialog } from "@/components/admin/gestion/FormularioDialog";
import { AccionesFila, Campo, ConfirmarEliminar, ariaCampo } from "@/components/admin/gestion/piezas";
import { mesasApi } from "@/lib/api/mesas";
import { getErrorMessage } from "@/lib/api/axios";
import type { Mesa } from "@/types/api";
import { cn } from "@/lib/utils";
import { EditorMapa } from "./editor-mapa";

type Pestana = "lista" | "mapa";
const PESTANAS: Array<{ valor: Pestana; nombre: string }> = [
  { valor: "lista", nombre: "Lista" },
  { valor: "mapa", nombre: "Mapa" },
];

const entero = (min: number, max: number, msg: string) =>
  z.string().refine((v) => {
    const n = Number(v);
    return v.trim() !== "" && Number.isInteger(n) && n >= min && n <= max;
  }, msg);

const schema = z.object({
  numero: entero(1, 9999, "Usá un número entero de 1 a 9999"),
  capacidad: entero(1, 50, "Usá un número entero de 1 a 50"),
  disponible: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

const VACIO: FormValues = { numero: "", capacidad: "4", disponible: true };

const disponibleDe = (m: Mesa) => m.disponible ?? !m.ocupada;

export default function MesasPage() {
  const [mesas, setMesas] = useState<Mesa[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogAbierto, setDialogAbierto] = useState(false);
  const [editando, setEditando] = useState<Mesa | null>(null);
  const [aEliminar, setAEliminar] = useState<Mesa | null>(null);
  const [alternando, setAlternando] = useState<number | null>(null);
  const [pestana, setPestana] = useState<Pestana>("lista");
  const pestanas = useRef(new Map<Pestana, HTMLButtonElement>());

  // Pestañas con el patrón de WAI-ARIA: flechas para moverse entre "Lista" y "Mapa".
  const alTeclearPestana = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = PESTANAS.findIndex((p) => p.valor === pestana);
    let j = i;
    if (e.key === "ArrowRight") j = (i + 1) % PESTANAS.length;
    else if (e.key === "ArrowLeft") j = (i - 1 + PESTANAS.length) % PESTANAS.length;
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = PESTANAS.length - 1;
    else return;
    e.preventDefault();
    setPestana(PESTANAS[j].valor);
    pestanas.current.get(PESTANAS[j].valor)?.focus();
  };

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: VACIO });
  const errors = form.formState.errors;

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      setMesas(await mesasApi.getAll());
    } catch (e) {
      setError(getErrorMessage(e) || "No se pudieron cargar las mesas");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const filas = useMemo(() => [...mesas].sort((a, b) => a.numero - b.numero), [mesas]);
  const capacidadTotal = useMemo(
    () => mesas.filter(disponibleDe).reduce((acc, m) => acc + (m.capacidad ?? 0), 0),
    [mesas]
  );

  const siguienteNumero = () => (mesas.length ? Math.max(...mesas.map((m) => m.numero)) + 1 : 1);

  const abrirNueva = () => {
    setEditando(null);
    form.reset({ ...VACIO, numero: String(siguienteNumero()) });
    setDialogAbierto(true);
  };

  const abrirEdicion = (m: Mesa) => {
    setEditando(m);
    form.reset({ numero: String(m.numero), capacidad: String(m.capacidad), disponible: disponibleDe(m) });
    setDialogAbierto(true);
  };

  const reemplazar = (m: Mesa) => setMesas((prev) => prev.map((x) => (x.id === m.id ? m : x)));

  const guardar = form.handleSubmit(async (v) => {
    const numero = Number(v.numero);
    if (mesas.some((m) => m.numero === numero && m.id !== editando?.id)) {
      form.setError("numero", { message: `Ya existe la mesa ${numero}` });
      return;
    }
    // El PUT pisa los tres campos: se mandan siempre.
    const datos = { numero, capacidad: Number(v.capacidad), disponible: v.disponible };
    try {
      if (editando) {
        reemplazar(await mesasApi.update(editando.id, datos));
        toast.success(`Mesa ${numero} actualizada`);
      } else {
        const creada = await mesasApi.create(datos);
        // El alta siempre la deja disponible: si se pidió lo contrario, se ajusta.
        const final = v.disponible ? creada : await mesasApi.update(creada.id, datos);
        setMesas((prev) => [...prev, final]);
        toast.success(`Mesa ${numero} creada`);
      }
      setDialogAbierto(false);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo guardar la mesa");
    }
  });

  const alternarDisponible = async (m: Mesa) => {
    setAlternando(m.id);
    try {
      const nuevo = !disponibleDe(m);
      reemplazar(await mesasApi.update(m.id, { numero: m.numero, capacidad: m.capacidad, disponible: nuevo }));
      toast.success(nuevo ? `Mesa ${m.numero} habilitada para reservas` : `Mesa ${m.numero} fuera de servicio`);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo cambiar la mesa");
    } finally {
      setAlternando(null);
    }
  };

  const eliminar = async () => {
    if (!aEliminar) return false;
    try {
      await mesasApi.delete(aEliminar.id);
      setMesas((prev) => prev.filter((m) => m.id !== aEliminar.id));
      toast.success(`Mesa ${aEliminar.numero} eliminada`);
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo eliminar la mesa. Puede tener reservas asociadas.");
      return false;
    }
  };

  const columnas: ColumnaGestion<Mesa>[] = [
    {
      key: "numero",
      header: "Mesa",
      render: (m) => <p className="font-medium text-foreground">Mesa {m.numero}</p>,
    },
    {
      key: "capacidad",
      header: "Capacidad",
      render: (m) => (
        <span className="inline-flex items-center gap-1.5">
          <Users className="size-4 text-muted-foreground" aria-hidden="true" />
          <span className="tabular-nums">{m.capacidad}</span>
          <span className="text-muted-foreground">{m.capacidad === 1 ? "persona" : "personas"}</span>
        </span>
      ),
    },
    {
      key: "disponible",
      header: "Acepta reservas",
      render: (m) => (
        <div className="flex items-center gap-2" onClick={frenarClick}>
          <Switch
            checked={disponibleDe(m)}
            disabled={alternando === m.id}
            onCheckedChange={() => alternarDisponible(m)}
            aria-label={`Mesa ${m.numero} acepta reservas`}
          />
          <span className="hidden text-xs text-muted-foreground sm:inline">
            {disponibleDe(m) ? "Sí" : "Fuera de servicio"}
          </span>
        </div>
      ),
    },
    {
      key: "acciones",
      header: <span className="sr-only">Acciones</span>,
      align: "right",
      render: (m) => (
        <AccionesFila nombre={`mesa ${m.numero}`} onEditar={() => abrirEdicion(m)} onEliminar={() => setAEliminar(m)} />
      ),
    },
  ];

  const botonNueva = (
    <Button onClick={abrirNueva}>
      <Plus aria-hidden="true" />
      Nueva mesa
    </Button>
  );

  return (
    <div>
      <SectionHeader
        eyebrow="Salón"
        title="Mesas"
        icon={Armchair}
        description="Las mesas del local y cuántas personas entran en cada una. Las reservas solo usan las mesas habilitadas."
        actions={botonNueva}
      />

      <div role="tablist" aria-label="Ver las mesas" className="mb-4 flex gap-1 border-b border-border">
        {PESTANAS.map((p) => {
          const activa = pestana === p.valor;
          return (
            <button
              key={p.valor}
              ref={(el) => {
                if (el) pestanas.current.set(p.valor, el);
              }}
              type="button"
              role="tab"
              id={`mesas-tab-${p.valor}`}
              aria-selected={activa}
              aria-controls={`mesas-panel-${p.valor}`}
              tabIndex={activa ? 0 : -1}
              onClick={() => setPestana(p.valor)}
              onKeyDown={alTeclearPestana}
              className={cn(
                "-mb-px h-11 border-b-2 px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                activa ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {p.nombre}
            </button>
          );
        })}
      </div>

      {pestana === "mapa" ? (
        <div role="tabpanel" id="mesas-panel-mapa" aria-labelledby="mesas-tab-mapa">
          {cargando ? (
            <p className="text-sm text-muted-foreground" role="status">
              Cargando las mesas…
            </p>
          ) : error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : mesas.length === 0 ? (
            <p className="text-sm text-muted-foreground">Primero cargá las mesas en la pestaña Lista.</p>
          ) : (
            <EditorMapa mesas={mesas} onGuardado={setMesas} />
          )}
        </div>
      ) : (
        <div role="tabpanel" id="mesas-panel-lista" aria-labelledby="mesas-tab-lista">
          {mesas.length > 0 ? (
            <p className="mb-4 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground tabular-nums">{mesas.filter(disponibleDe).length}</span> de{" "}
              <span className="tabular-nums">{mesas.length}</span> mesas habilitadas ·{" "}
              <span className="font-semibold text-foreground tabular-nums">{capacidadTotal}</span> lugares para reservar
            </p>
          ) : null}

          <GestionTabla
            label="Mesas"
            columns={columnas}
            rows={filas}
            getRowId={(m) => m.id}
            loading={cargando}
            error={error}
            onRetry={cargar}
            onRowClick={abrirEdicion}
            empty={{
              icon: Armchair,
              title: "Todavía no hay mesas",
              description: "Cargá las mesas del salón para poder tomar reservas.",
              action: botonNueva,
            }}
          />
        </div>
      )}

      <FormularioDialog
        open={dialogAbierto}
        onOpenChange={setDialogAbierto}
        titulo={editando ? `Editar mesa ${editando.numero}` : "Nueva mesa"}
        onSubmit={guardar}
        guardando={form.formState.isSubmitting}
        textoGuardar={editando ? "Guardar cambios" : "Crear mesa"}
        ancho="sm"
      >
        <div className="grid grid-cols-2 gap-4">
          <Campo id="mesa-numero" label="Número" error={errors.numero?.message}>
            <Input
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              autoFocus
              {...ariaCampo("mesa-numero", errors.numero?.message)}
              {...form.register("numero")}
            />
          </Campo>
          <Campo id="mesa-capacidad" label="Capacidad" error={errors.capacidad?.message}>
            <Input
              type="number"
              min={1}
              max={50}
              step={1}
              inputMode="numeric"
              {...ariaCampo("mesa-capacidad", errors.capacidad?.message)}
              {...form.register("capacidad")}
            />
          </Campo>
        </div>
        <Controller
          control={form.control}
          name="disponible"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div>
                <Label htmlFor="mesa-disponible">Acepta reservas</Label>
                <p className="mt-1 text-xs text-muted-foreground">Apagala si la mesa está fuera de servicio.</p>
              </div>
              <Switch id="mesa-disponible" checked={field.value} onCheckedChange={field.onChange} />
            </div>
          )}
        />
      </FormularioDialog>

      <ConfirmarEliminar
        open={!!aEliminar}
        titulo="Eliminar mesa"
        descripcion={aEliminar ? `¿Eliminar la mesa ${aEliminar.numero}?` : ""}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
      />
    </div>
  );
}
