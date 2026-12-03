"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { AlertTriangle, Carrot, Plus, SlidersHorizontal } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { HelpHint } from "@/components/ui/help-hint";
import { GestionTabla, type ColumnaGestion } from "@/components/admin/gestion/GestionTabla";
import { FormularioDialog } from "@/components/admin/gestion/FormularioDialog";
import {
  AccionesFila,
  Buscador,
  Campo,
  ConfirmarEliminar,
  ariaCampo,
  cantidadAR,
  nf,
  normalizar,
} from "@/components/admin/gestion/piezas";
import { useIngredientesStore } from "@/lib/stores/ingredientesStore";
import { getErrorMessage } from "@/lib/api/axios";
import {
  GRUPOS_UNIDAD_MEDIDA,
  UnidadMedida,
  UNIDAD_MEDIDA_CORTA,
  UNIDAD_MEDIDA_LABEL,
  type Ingrediente,
} from "@/types/producto";
import { cn } from "@/lib/utils";

type EstadoStock = "sin-stock" | "bajo" | "ok";

/** Sin stock: 0 o menos. Bajo: en o por debajo del mínimo configurado. */
function estadoStock(i: Ingrediente): EstadoStock {
  const stock = Number(i.stockActual ?? 0);
  if (stock <= 0) return "sin-stock";
  if (i.stockMinimo != null && stock <= Number(i.stockMinimo)) return "bajo";
  return "ok";
}

const ORDEN_ESTADO: Record<EstadoStock, number> = { "sin-stock": 0, bajo: 1, ok: 2 };

const numeroNoNegativo = (opcional: boolean) =>
  z.string().refine((v) => {
    if (v.trim() === "") return opcional;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0;
  }, opcional ? "Usá un número 0 o mayor, o dejalo vacío" : "El stock no puede ser negativo");

const schema = z.object({
  nombre: z.string().trim().min(1, "Ingresá un nombre").max(255, "Máximo 255 caracteres"),
  stockActual: numeroNoNegativo(false),
  stockMinimo: numeroNoNegativo(true),
  unidadMedida: z.enum(UnidadMedida),
});
type FormValues = z.infer<typeof schema>;

const VACIO: FormValues = { nombre: "", stockActual: "0", stockMinimo: "", unidadMedida: UnidadMedida.UNIDAD };

const ajusteSchema = z.object({ stock: numeroNoNegativo(false) });
type AjusteValues = z.infer<typeof ajusteSchema>;

function BadgeEstado({ estado }: { estado: EstadoStock }) {
  if (estado === "sin-stock") return <Badge variant="destructive">Sin stock</Badge>;
  if (estado === "bajo")
    return (
      <Badge className="border-amber-700/40 bg-amber-100 text-amber-900 dark:border-amber-300/40 dark:bg-amber-400/15 dark:text-amber-200">
        <AlertTriangle aria-hidden="true" />
        Stock bajo
      </Badge>
    );
  return <Badge variant="outline">En stock</Badge>;
}

export default function IngredientesPage() {
  const { ingredientes, isLoading, error, fetchIngredientes, createIngrediente, updateIngrediente, ajustarStock, deleteIngrediente } =
    useIngredientesStore();

  const [busqueda, setBusqueda] = useState("");
  const [soloBajos, setSoloBajos] = useState(false);
  const [dialogAbierto, setDialogAbierto] = useState(false);
  const [editando, setEditando] = useState<Ingrediente | null>(null);
  const [ajuste, setAjuste] = useState<Ingrediente | null>(null);
  const [aEliminar, setAEliminar] = useState<Ingrediente | null>(null);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: VACIO });
  const errors = form.formState.errors;
  const ajusteForm = useForm<AjusteValues>({ resolver: zodResolver(ajusteSchema), defaultValues: { stock: "0" } });

  useEffect(() => {
    void fetchIngredientes();
  }, [fetchIngredientes]);

  const enAlerta = useMemo(() => ingredientes.filter((i) => estadoStock(i) !== "ok"), [ingredientes]);

  const filas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return [...ingredientes]
      .filter((i) => !soloBajos || estadoStock(i) !== "ok")
      .filter((i) => !q || normalizar(i.nombre).includes(q))
      .sort(
        (a, b) => ORDEN_ESTADO[estadoStock(a)] - ORDEN_ESTADO[estadoStock(b)] || a.nombre.localeCompare(b.nombre)
      );
  }, [ingredientes, busqueda, soloBajos]);

  const abrirNuevo = () => {
    setEditando(null);
    form.reset(VACIO);
    setDialogAbierto(true);
  };

  const abrirEdicion = (i: Ingrediente) => {
    setEditando(i);
    form.reset({
      nombre: i.nombre,
      stockActual: nf(Number(i.stockActual ?? 0)),
      stockMinimo: i.stockMinimo != null ? nf(Number(i.stockMinimo)) : "",
      unidadMedida: i.unidadMedida ?? UnidadMedida.UNIDAD,
    });
    setDialogAbierto(true);
  };

  const guardar = form.handleSubmit(async (v) => {
    // Vacío = sin alerta de stock bajo (el PUT reemplaza el valor, null lo borra).
    const minimo = v.stockMinimo.trim() === "" ? null : Number(v.stockMinimo);
    const datos = {
      nombre: v.nombre.trim(),
      stockActual: Number(v.stockActual),
      unidadMedida: v.unidadMedida,
      stockMinimo: minimo,
    };
    try {
      if (editando) {
        await updateIngrediente(editando.id, datos);
        toast.success("Ingrediente actualizado");
      } else {
        await createIngrediente(datos);
        toast.success("Ingrediente creado");
      }
      setDialogAbierto(false);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo guardar el ingrediente");
    }
  });

  const abrirAjuste = (i: Ingrediente) => {
    setAjuste(i);
    ajusteForm.reset({ stock: nf(Number(i.stockActual ?? 0)) });
  };

  const guardarAjuste = ajusteForm.handleSubmit(async (v) => {
    if (!ajuste) return;
    try {
      await ajustarStock(ajuste.id, Number(v.stock));
      toast.success(`Stock de ${ajuste.nombre} actualizado`);
      setAjuste(null);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo ajustar el stock");
    }
  });

  const eliminar = async () => {
    if (!aEliminar) return false;
    try {
      await deleteIngrediente(aEliminar.id);
      toast.success("Ingrediente eliminado");
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo eliminar. Puede estar en la receta de un producto.");
      return false;
    }
  };

  const unidad = (i: Ingrediente) => UNIDAD_MEDIDA_CORTA[i.unidadMedida] ?? i.unidadMedida;

  const columnas: ColumnaGestion<Ingrediente>[] = [
    {
      key: "nombre",
      header: "Ingrediente",
      render: (i) => <p className="font-medium text-foreground">{i.nombre}</p>,
    },
    {
      key: "stock",
      header: "Stock",
      render: (i) => (
        <span className="inline-flex items-baseline gap-1.5">
          <span className="font-semibold tabular-nums">{cantidadAR(Number(i.stockActual ?? 0))}</span>
          <span className="text-xs text-muted-foreground">{unidad(i)}</span>
        </span>
      ),
    },
    {
      key: "minimo",
      header: (
        <span className="inline-flex items-center gap-1">
          Mínimo
          <HelpHint label="Qué es el stock mínimo">
            Cuando el stock queda en este valor o menos, el ingrediente se marca como stock bajo.
          </HelpHint>
        </span>
      ),
      ocultarEnMovil: true,
      render: (i) =>
        i.stockMinimo != null ? (
          <span className="tabular-nums">{cantidadAR(Number(i.stockMinimo))}</span>
        ) : (
          <span className="text-muted-foreground">Sin mínimo</span>
        ),
    },
    { key: "estado", header: "Estado", render: (i) => <BadgeEstado estado={estadoStock(i)} /> },
    {
      key: "acciones",
      header: <span className="sr-only">Acciones</span>,
      align: "right",
      render: (i) => (
        <AccionesFila nombre={i.nombre} onEditar={() => abrirEdicion(i)} onEliminar={() => setAEliminar(i)}>
          <Button variant="outline" size="sm" onClick={() => abrirAjuste(i)} aria-label={`Ajustar stock de ${i.nombre}`}>
            <SlidersHorizontal aria-hidden="true" />
            <span aria-hidden="true">Ajustar</span>
          </Button>
        </AccionesFila>
      ),
    },
  ];

  const botonNuevo = (
    <Button onClick={abrirNuevo}>
      <Plus aria-hidden="true" />
      Nuevo ingrediente
    </Button>
  );

  return (
    <div>
      <SectionHeader
        eyebrow="Stock"
        title="Ingredientes"
        icon={Carrot}
        description="Los insumos que consumen las recetas. Al confirmarse un pedido, el stock baja solo."
        actions={botonNuevo}
      />

      {enAlerta.length > 0 ? (
        <div
          role="status"
          className="mb-4 flex items-start gap-3 rounded-xl border border-amber-700/30 bg-amber-50 p-4 text-amber-950 dark:border-amber-300/30 dark:bg-amber-400/10 dark:text-amber-100"
        >
          <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <p className="text-sm leading-6">
            <strong className="font-semibold">
              {enAlerta.length === 1 ? "1 ingrediente" : `${enAlerta.length} ingredientes`} en o por debajo del mínimo.
            </strong>{" "}
            Reponelos para que los productos que los usan no se agoten.
          </p>
        </div>
      ) : null}

      {ingredientes.length > 0 ? (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Buscador value={busqueda} onChange={setBusqueda} label="Buscar ingredientes" />
          <div className="flex items-center gap-2">
            <Switch id="solo-bajos" checked={soloBajos} onCheckedChange={setSoloBajos} />
            <Label htmlFor="solo-bajos">Solo stock bajo o agotado</Label>
          </div>
        </div>
      ) : null}

      <GestionTabla
        label="Ingredientes"
        columns={columnas}
        rows={filas}
        getRowId={(i) => i.id}
        loading={isLoading}
        error={error}
        onRetry={fetchIngredientes}
        onRowClick={abrirEdicion}
        rowClassName={(i) =>
          cn(
            estadoStock(i) === "bajo" && "bg-amber-50/70 dark:bg-amber-400/5",
            estadoStock(i) === "sin-stock" && "bg-destructive/5"
          )
        }
        empty={
          ingredientes.length > 0
            ? { icon: Carrot, title: "Sin resultados", description: "Ningún ingrediente coincide con el filtro." }
            : {
                icon: Carrot,
                title: "Todavía no hay ingredientes",
                description: "Cargá los insumos para poder armar recetas y controlar el stock.",
                action: botonNuevo,
              }
        }
      />

      <FormularioDialog
        open={dialogAbierto}
        onOpenChange={setDialogAbierto}
        titulo={editando ? "Editar ingrediente" : "Nuevo ingrediente"}
        onSubmit={guardar}
        guardando={form.formState.isSubmitting}
        textoGuardar={editando ? "Guardar cambios" : "Crear ingrediente"}
      >
        <Campo id="ing-nombre" label="Nombre" error={errors.nombre?.message}>
          <Input {...ariaCampo("ing-nombre", errors.nombre?.message)} autoFocus {...form.register("nombre")} />
        </Campo>
        <div className="grid gap-5 sm:grid-cols-2">
          <Campo id="ing-stock" label="Stock actual" error={errors.stockActual?.message}>
            <Input
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              {...ariaCampo("ing-stock", errors.stockActual?.message)}
              {...form.register("stockActual")}
            />
          </Campo>
          <Campo id="ing-unidad" label="Unidad de medida" error={errors.unidadMedida?.message}>
            <NativeSelect {...ariaCampo("ing-unidad", errors.unidadMedida?.message)} {...form.register("unidadMedida")}>
              {GRUPOS_UNIDAD_MEDIDA.map((grupo) => (
                <optgroup key={grupo.titulo} label={grupo.titulo}>
                  {grupo.unidades.map((u) => (
                    <option key={u} value={u}>
                      {UNIDAD_MEDIDA_LABEL[u]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </NativeSelect>
          </Campo>
        </div>
        <Campo
          id="ing-minimo"
          label="Stock mínimo"
          descripcion={
            editando?.stockMinimo != null
              ? "Si lo vaciás queda en 0: solo se marca cuando se agota."
              : "Opcional. En este valor o menos se marca como stock bajo."
          }
          error={errors.stockMinimo?.message}
        >
          <Input
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            {...ariaCampo("ing-minimo", errors.stockMinimo?.message, true)}
            {...form.register("stockMinimo")}
          />
        </Campo>
      </FormularioDialog>

      <FormularioDialog
        open={!!ajuste}
        onOpenChange={(abierto) => !abierto && setAjuste(null)}
        titulo={ajuste ? `Ajustar stock — ${ajuste.nombre}` : "Ajustar stock"}
        descripcion="Cargá el stock que hay ahora (no la diferencia)."
        onSubmit={guardarAjuste}
        guardando={ajusteForm.formState.isSubmitting}
        textoGuardar="Guardar stock"
        ancho="sm"
      >
        <Campo
          id="ajuste-stock"
          label="Stock actual"
          descripcion={ajuste ? `Unidad: ${unidad(ajuste)}` : undefined}
          error={ajusteForm.formState.errors.stock?.message}
        >
          <Input
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            autoFocus
            {...ariaCampo("ajuste-stock", ajusteForm.formState.errors.stock?.message, true)}
            {...ajusteForm.register("stock")}
          />
        </Campo>
      </FormularioDialog>

      <ConfirmarEliminar
        open={!!aEliminar}
        titulo="Eliminar ingrediente"
        descripcion={aEliminar ? `¿Eliminar “${aEliminar.nombre}”? No se puede si está en alguna receta.` : ""}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
      />
    </div>
  );
}
