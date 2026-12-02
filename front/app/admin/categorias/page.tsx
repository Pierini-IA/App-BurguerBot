"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { FolderTree, Plus } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
} from "@/components/admin/gestion/piezas";
import { useCategoriasStore } from "@/lib/stores/categoriasStore";
import { getErrorMessage } from "@/lib/api/axios";
import type { Categoria } from "@/types/producto";

const schema = z.object({
  nombre: z.string().trim().min(1, "Ingresá un nombre").max(100, "Máximo 100 caracteres"),
  descripcion: z.string().max(500, "Máximo 500 caracteres"),
  orden: z
    .string()
    .refine((v) => v.trim() === "" || (Number.isInteger(Number(v)) && Number(v) >= 0), "Usá un número entero, 0 o mayor"),
  activo: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

const VACIO: FormValues = { nombre: "", descripcion: "", orden: "0", activo: true };

export default function CategoriasPage() {
  const { categorias, isLoading, error, fetchCategorias, createCategoria, updateCategoria, deleteCategoria } =
    useCategoriasStore();

  const [busqueda, setBusqueda] = useState("");
  const [dialogAbierto, setDialogAbierto] = useState(false);
  const [editando, setEditando] = useState<Categoria | null>(null);
  const [aEliminar, setAEliminar] = useState<Categoria | null>(null);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: VACIO });
  const { register, handleSubmit, reset, control, formState } = form;
  const errors = formState.errors;

  useEffect(() => {
    void fetchCategorias();
  }, [fetchCategorias]);

  const filas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return [...categorias]
      .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0) || a.nombre.localeCompare(b.nombre))
      .filter((c) => !q || normalizar(`${c.nombre} ${c.descripcion ?? ""}`).includes(q));
  }, [categorias, busqueda]);

  const abrirNueva = () => {
    setEditando(null);
    reset(VACIO);
    setDialogAbierto(true);
  };

  const abrirEdicion = (c: Categoria) => {
    setEditando(c);
    reset({ nombre: c.nombre, descripcion: c.descripcion ?? "", orden: String(c.orden ?? 0), activo: c.activo });
    setDialogAbierto(true);
  };

  const guardar = handleSubmit(async (v) => {
    const datos = {
      nombre: v.nombre.trim(),
      descripcion: v.descripcion.trim() || undefined,
      orden: v.orden.trim() === "" ? 0 : Number(v.orden),
      activo: v.activo,
    };
    try {
      if (editando) {
        await updateCategoria(editando.id, datos);
        toast.success("Categoría actualizada");
      } else {
        await createCategoria(datos);
        toast.success("Categoría creada");
      }
      setDialogAbierto(false);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo guardar la categoría");
    }
  });

  const eliminar = async () => {
    if (!aEliminar) return false;
    try {
      await deleteCategoria(aEliminar.id);
      toast.success("Categoría eliminada");
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo eliminar la categoría");
      return false;
    }
  };

  const columnas: ColumnaGestion<Categoria>[] = [
    {
      key: "nombre",
      header: "Nombre",
      render: (c) => (
        <div className="min-w-0">
          <p className="font-medium text-foreground">{c.nombre}</p>
          {c.descripcion ? <p className="line-clamp-1 text-xs text-muted-foreground">{c.descripcion}</p> : null}
        </div>
      ),
    },
    { key: "orden", header: "Orden", align: "center", ocultarEnMovil: true, render: (c) => c.orden ?? 0 },
    {
      key: "productos",
      header: "Productos",
      align: "center",
      ocultarEnMovil: true,
      render: (c) => <span className="tabular-nums">{c.cantidadProductos ?? 0}</span>,
    },
    {
      key: "estado",
      header: "Estado",
      render: (c) =>
        c.activo ? <Badge variant="secondary">Activa</Badge> : <Badge variant="outline">Inactiva</Badge>,
    },
    {
      key: "acciones",
      header: <span className="sr-only">Acciones</span>,
      align: "right",
      render: (c) => (
        <AccionesFila nombre={c.nombre} onEditar={() => abrirEdicion(c)} onEliminar={() => setAEliminar(c)} />
      ),
    },
  ];

  const botonNueva = (
    <Button onClick={abrirNueva}>
      <Plus aria-hidden="true" />
      Nueva categoría
    </Button>
  );

  return (
    <div>
      <SectionHeader
        eyebrow="Menú"
        title="Categorías"
        icon={FolderTree}
        description="Las secciones en las que se agrupa el menú. El orden define cómo las ve el cliente."
        actions={botonNueva}
      />

      {categorias.length > 0 ? (
        <div className="mb-4">
          <Buscador value={busqueda} onChange={setBusqueda} label="Buscar categorías" />
        </div>
      ) : null}

      <GestionTabla
        label="Categorías"
        columns={columnas}
        rows={filas}
        getRowId={(c) => c.id}
        loading={isLoading}
        error={error}
        onRetry={fetchCategorias}
        onRowClick={abrirEdicion}
        empty={
          busqueda && categorias.length > 0
            ? { icon: FolderTree, title: "Sin resultados", description: `Ninguna categoría coincide con “${busqueda}”.` }
            : {
                icon: FolderTree,
                title: "Todavía no hay categorías",
                description: "Creá la primera para empezar a ordenar el menú.",
                action: botonNueva,
              }
        }
      />

      <FormularioDialog
        open={dialogAbierto}
        onOpenChange={setDialogAbierto}
        titulo={editando ? "Editar categoría" : "Nueva categoría"}
        onSubmit={guardar}
        guardando={formState.isSubmitting}
        textoGuardar={editando ? "Guardar cambios" : "Crear categoría"}
      >
        <Campo id="cat-nombre" label="Nombre" error={errors.nombre?.message}>
          <Input {...ariaCampo("cat-nombre", errors.nombre?.message)} autoFocus {...register("nombre")} />
        </Campo>
        <Campo id="cat-descripcion" label="Descripción" error={errors.descripcion?.message}>
          <Textarea {...ariaCampo("cat-descripcion", errors.descripcion?.message)} rows={2} {...register("descripcion")} />
        </Campo>
        <Campo
          id="cat-orden"
          label="Orden"
          descripcion="Menor número, aparece primero."
          error={errors.orden?.message}
        >
          <Input
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            {...ariaCampo("cat-orden", errors.orden?.message, true)}
            {...register("orden")}
          />
        </Campo>
        <Controller
          control={control}
          name="activo"
          render={({ field }) => (
            <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
              <div>
                <Label htmlFor="cat-activo">Categoría activa</Label>
                <p className="mt-1 text-xs text-muted-foreground">Las inactivas no se muestran en el menú.</p>
              </div>
              <Switch id="cat-activo" checked={field.value} onCheckedChange={field.onChange} />
            </div>
          )}
        />
      </FormularioDialog>

      <ConfirmarEliminar
        open={!!aEliminar}
        titulo="Eliminar categoría"
        descripcion={
          aEliminar ? `¿Eliminar “${aEliminar.nombre}”? Los productos que la usen quedan sin categoría.` : ""
        }
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
      />
    </div>
  );
}
