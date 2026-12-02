"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Plus, Sparkles } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { GestionTabla, type ColumnaGestion } from "@/components/admin/gestion/GestionTabla";
import { FormularioDialog } from "@/components/admin/gestion/FormularioDialog";
import {
  AccionesFila,
  Buscador,
  Campo,
  ConfirmarEliminar,
  ariaCampo,
  normalizar,
  precioAR,
} from "@/components/admin/gestion/piezas";
import { ExtrasPorProducto } from "@/components/admin/gestion/ExtrasPorProducto";
import { useExtrasStore } from "@/lib/stores/extrasStore";
import { useCategoriasStore } from "@/lib/stores/categoriasStore";
import { useProductosStore } from "@/lib/stores/productosStore";
import { getErrorMessage } from "@/lib/api/axios";
import type { Extra } from "@/types/producto";

const schema = z.object({
  nombre: z.string().trim().min(1, "Ingresá un nombre").max(100, "Máximo 100 caracteres"),
  descripcion: z.string().max(500, "Máximo 500 caracteres"),
  precio: z.string().refine((v) => {
    const n = Number(v);
    return v.trim() !== "" && Number.isFinite(n) && n >= 0;
  }, "Ingresá un precio de 0 o más"),
  categoriaId: z.string(),
  activo: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

const VACIO: FormValues = { nombre: "", descripcion: "", precio: "", categoriaId: "", activo: true };

export default function ExtrasPage() {
  const { extras, isLoading, error, fetchExtras, createExtra, updateExtra, deleteExtra } = useExtrasStore();
  const { categorias, fetchCategorias } = useCategoriasStore();
  const { productos, fetchProductos } = useProductosStore();

  const [busqueda, setBusqueda] = useState("");
  const [dialogAbierto, setDialogAbierto] = useState(false);
  const [editando, setEditando] = useState<Extra | null>(null);
  const [aEliminar, setAEliminar] = useState<Extra | null>(null);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: VACIO });
  const errors = form.formState.errors;

  useEffect(() => {
    void fetchExtras();
    void fetchCategorias();
    void fetchProductos();
  }, [fetchExtras, fetchCategorias, fetchProductos]);

  /** extraId → cantidad de productos que lo ofrecen. */
  const usoPorExtra = useMemo(() => {
    const uso = new Map<number, number>();
    for (const p of productos) {
      for (const pe of p.extras ?? []) {
        const id = pe.id?.extraId;
        if (id != null) uso.set(id, (uso.get(id) ?? 0) + 1);
      }
    }
    return uso;
  }, [productos]);

  const filas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return [...extras]
      .sort((a, b) => a.nombre.localeCompare(b.nombre))
      .filter((x) => !q || normalizar(`${x.nombre} ${x.descripcion ?? ""} ${x.categoriaNombre ?? ""}`).includes(q));
  }, [extras, busqueda]);

  const abrirNuevo = () => {
    setEditando(null);
    form.reset(VACIO);
    setDialogAbierto(true);
  };

  const abrirEdicion = (x: Extra) => {
    setEditando(x);
    form.reset({
      nombre: x.nombre,
      descripcion: x.descripcion ?? "",
      precio: String(x.precioAdicional ?? ""),
      categoriaId: x.categoriaId ? String(x.categoriaId) : "",
      activo: x.activo,
    });
    setDialogAbierto(true);
  };

  const guardar = form.handleSubmit(async (v) => {
    // El PUT de extras reemplaza todo: se mandan siempre todos los campos.
    const datos = {
      nombre: v.nombre.trim(),
      descripcion: v.descripcion.trim() || undefined,
      precioAdicional: Number(v.precio),
      categoriaId: v.categoriaId ? Number(v.categoriaId) : undefined,
      activo: v.activo,
    };
    try {
      if (editando) {
        await updateExtra(editando.id, datos);
        toast.success("Extra actualizado");
      } else {
        await createExtra(datos);
        toast.success("Extra creado");
      }
      setDialogAbierto(false);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo guardar el extra");
    }
  });

  const eliminar = async () => {
    if (!aEliminar) return false;
    try {
      await deleteExtra(aEliminar.id);
      toast.success("Extra eliminado");
      void fetchProductos();
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo eliminar el extra");
      return false;
    }
  };

  const columnas: ColumnaGestion<Extra>[] = [
    {
      key: "nombre",
      header: "Nombre",
      render: (x) => (
        <div className="min-w-0">
          <p className="font-medium text-foreground">{x.nombre}</p>
          {x.descripcion ? <p className="line-clamp-1 text-xs text-muted-foreground">{x.descripcion}</p> : null}
        </div>
      ),
    },
    {
      key: "precio",
      header: "Precio",
      align: "right",
      render: (x) => <span className="tabular-nums">{precioAR.format(x.precioAdicional ?? 0)}</span>,
    },
    {
      key: "categoria",
      header: "Categoría",
      ocultarEnMovil: true,
      render: (x) => x.categoriaNombre ?? <span className="text-muted-foreground">—</span>,
    },
    {
      key: "productos",
      header: "Productos",
      align: "center",
      ocultarEnMovil: true,
      render: (x) => {
        const n = usoPorExtra.get(x.id) ?? 0;
        return n > 0 ? (
          <span className="tabular-nums">{n}</span>
        ) : (
          <span className="text-xs text-muted-foreground">Sin asignar</span>
        );
      },
    },
    {
      key: "estado",
      header: "Estado",
      render: (x) => (x.activo ? <Badge variant="secondary">Activo</Badge> : <Badge variant="outline">Inactivo</Badge>),
    },
    {
      key: "acciones",
      header: <span className="sr-only">Acciones</span>,
      align: "right",
      render: (x) => (
        <AccionesFila nombre={x.nombre} onEditar={() => abrirEdicion(x)} onEliminar={() => setAEliminar(x)} />
      ),
    },
  ];

  const botonNuevo = (
    <Button onClick={abrirNuevo}>
      <Plus aria-hidden="true" />
      Nuevo extra
    </Button>
  );

  return (
    <div>
      <SectionHeader
        eyebrow="Menú"
        title="Extras"
        icon={Sparkles}
        description="Adicionales que el cliente puede sumar a un producto. Cada producto solo acepta los extras que le asignes abajo."
        actions={botonNuevo}
      />

      {extras.length > 0 ? (
        <div className="mb-4">
          <Buscador value={busqueda} onChange={setBusqueda} label="Buscar extras" />
        </div>
      ) : null}

      <GestionTabla
        label="Extras"
        columns={columnas}
        rows={filas}
        getRowId={(x) => x.id}
        loading={isLoading}
        error={error}
        onRetry={fetchExtras}
        onRowClick={abrirEdicion}
        empty={
          extras.length > 0
            ? { icon: Sparkles, title: "Sin resultados", description: `Ningún extra coincide con “${busqueda}”.` }
            : {
                icon: Sparkles,
                title: "Todavía no hay extras",
                description: "Creá adicionales como “Cheddar extra”, “Bocha de más” o “Leche de almendras”.",
                action: botonNuevo,
              }
        }
      />

      {extras.length > 0 ? (
        <ExtrasPorProducto productos={productos} extras={extras} onGuardado={() => fetchProductos()} />
      ) : null}

      <FormularioDialog
        open={dialogAbierto}
        onOpenChange={setDialogAbierto}
        titulo={editando ? "Editar extra" : "Nuevo extra"}
        onSubmit={guardar}
        guardando={form.formState.isSubmitting}
        textoGuardar={editando ? "Guardar cambios" : "Crear extra"}
      >
        <Campo id="extra-nombre" label="Nombre" error={errors.nombre?.message}>
          <Input {...ariaCampo("extra-nombre", errors.nombre?.message)} autoFocus {...form.register("nombre")} />
        </Campo>
        <Campo id="extra-descripcion" label="Descripción" error={errors.descripcion?.message}>
          <Textarea
            rows={2}
            {...ariaCampo("extra-descripcion", errors.descripcion?.message)}
            {...form.register("descripcion")}
          />
        </Campo>
        <div className="grid gap-5 sm:grid-cols-2">
          <Campo id="extra-precio" label="Precio adicional ($)" error={errors.precio?.message}>
            <Input
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              {...ariaCampo("extra-precio", errors.precio?.message)}
              {...form.register("precio")}
            />
          </Campo>
          <Campo id="extra-categoria" label="Categoría" descripcion="Opcional, para ordenarlos.">
            <NativeSelect {...ariaCampo("extra-categoria", undefined, true)} {...form.register("categoriaId")}>
              <option value="">Sin categoría</option>
              {categorias.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.nombre}
                </option>
              ))}
            </NativeSelect>
          </Campo>
        </div>
        <Controller
          control={form.control}
          name="activo"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div>
                <Label htmlFor="extra-activo">Extra activo</Label>
                <p className="mt-1 text-xs text-muted-foreground">Los inactivos no se ofrecen aunque estén asignados.</p>
              </div>
              <Switch id="extra-activo" checked={field.value} onCheckedChange={field.onChange} />
            </div>
          )}
        />
      </FormularioDialog>

      <ConfirmarEliminar
        open={!!aEliminar}
        titulo="Eliminar extra"
        descripcion={aEliminar ? `¿Eliminar “${aEliminar.nombre}”? Se quita de todos los productos.` : ""}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
      />
    </div>
  );
}
