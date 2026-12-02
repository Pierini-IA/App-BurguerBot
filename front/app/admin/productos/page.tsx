"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm, useFieldArray, useWatch, Controller, type Control, type FieldErrors, type UseFormRegister } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Plus, Tag, UtensilsCrossed, X } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { HelpHint } from "@/components/ui/help-hint";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { GestionTabla, frenarClick, type ColumnaGestion } from "@/components/admin/gestion/GestionTabla";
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
import {
  DIAS_SEMANA,
  PRODUCTO_VACIO,
  datosBase,
  datosPromo,
  productoAFormulario,
  productoSchema,
  type ProductoFormValues,
} from "@/components/admin/gestion/producto-form";
import { useProductosStore } from "@/lib/stores/productosStore";
import { useCategoriasStore } from "@/lib/stores/categoriasStore";
import { useIngredientesStore } from "@/lib/stores/ingredientesStore";
import { getErrorMessage } from "@/lib/api/axios";
import { UNIDAD_MEDIDA_LABEL, type Ingrediente, type Producto } from "@/types/producto";
import { cn } from "@/lib/utils";

export default function ProductosPage() {
  const { productos, isLoading, error, fetchProductos, createProducto, updateProducto, deleteProducto, toggleDisponibilidad } =
    useProductosStore();
  const { categorias, fetchCategorias } = useCategoriasStore();
  const { ingredientes, fetchIngredientes } = useIngredientesStore();

  const [busqueda, setBusqueda] = useState("");
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [dialogAbierto, setDialogAbierto] = useState(false);
  const [editando, setEditando] = useState<Producto | null>(null);
  const [aEliminar, setAEliminar] = useState<Producto | null>(null);
  const [alternando, setAlternando] = useState<number | null>(null);

  const form = useForm<ProductoFormValues>({ resolver: zodResolver(productoSchema), defaultValues: PRODUCTO_VACIO });
  const { register, control, handleSubmit, reset, formState } = form;
  const errors = formState.errors;
  const tipo = useWatch({ control, name: "tipoProducto" });
  const tienePromo = useWatch({ control, name: "tienePromocion" });

  useEffect(() => {
    void fetchProductos();
    void fetchCategorias();
    void fetchIngredientes();
  }, [fetchProductos, fetchCategorias, fetchIngredientes]);

  const filas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return [...productos]
      .filter((p) => !filtroCategoria || String(p.categoria?.id ?? "") === filtroCategoria)
      .filter((p) => !q || normalizar(`${p.nombre} ${p.descripcion ?? ""}`).includes(q))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [productos, busqueda, filtroCategoria]);

  const abrirNuevo = () => {
    setEditando(null);
    reset(PRODUCTO_VACIO);
    setDialogAbierto(true);
  };

  const abrirEdicion = (p: Producto) => {
    setEditando(p);
    reset(productoAFormulario(p));
    setDialogAbierto(true);
  };

  const guardar = handleSubmit(async (v) => {
    const descripcion = v.descripcion.trim();
    try {
      if (editando) {
        // PUT parcial: "" borra la descripción y { id: null } quita la categoría.
        await updateProducto(editando.id, {
          ...datosBase(v),
          descripcion,
          categoria: v.categoriaId ? { id: Number(v.categoriaId) } : { id: null },
          ...datosPromo(v),
        });
        toast.success("Producto actualizado");
        setDialogAbierto(false);
        return;
      }

      const creado = await createProducto({
        ...datosBase(v),
        descripcion: descripcion || undefined,
        categoria: v.categoriaId ? { id: Number(v.categoriaId) } : undefined,
      });
      if (v.tienePromocion) {
        // La promo se guarda con el PUT, que es el que la valida.
        try {
          await updateProducto(creado.id, datosPromo(v));
        } catch (e) {
          toast.error(`Producto creado, pero no se pudo guardar la promoción: ${getErrorMessage(e)}`);
          setEditando(creado);
          return;
        }
      }
      toast.success("Producto creado");
      setDialogAbierto(false);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo guardar el producto");
    }
  });

  const alternarDisponible = async (p: Producto) => {
    setAlternando(p.id);
    try {
      await toggleDisponibilidad(p.id);
      toast.success(p.estaAgotado ? `${p.nombre} vuelve a estar disponible` : `${p.nombre} marcado como agotado`);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo cambiar la disponibilidad");
    } finally {
      setAlternando(null);
    }
  };

  const eliminar = async () => {
    if (!aEliminar) return false;
    try {
      await deleteProducto(aEliminar.id);
      toast.success("Producto eliminado");
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo eliminar el producto");
      return false;
    }
  };

  const columnas: ColumnaGestion<Producto>[] = [
    {
      key: "nombre",
      header: "Producto",
      render: (p) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-medium text-foreground">{p.nombre}</p>
            {p.tienePromocion ? (
              <Badge className="bg-primary/20 text-foreground">
                <Tag aria-hidden="true" />
                Promo
              </Badge>
            ) : null}
            {p.esExtra ? <Badge variant="outline">Se vende como extra</Badge> : null}
          </div>
          {p.descripcion ? <p className="line-clamp-1 text-xs text-muted-foreground">{p.descripcion}</p> : null}
        </div>
      ),
    },
    {
      key: "categoria",
      header: "Categoría",
      ocultarEnMovil: true,
      render: (p) => p.categoria?.nombre ?? <span className="text-muted-foreground">—</span>,
    },
    {
      key: "precio",
      header: "Precio",
      align: "right",
      render: (p) => (
        <div className="tabular-nums">
          <p>{p.precio != null ? precioAR.format(Number(p.precioBase ?? p.precio)) : "—"}</p>
          {p.tienePromocion && p.precioPromocion != null ? (
            <p className="text-xs text-muted-foreground">Promo {precioAR.format(Number(p.precioPromocion))}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: "receta",
      header: "Receta",
      ocultarEnMovil: true,
      render: (p) => {
        if (p.tipoProducto === "SIMPLE") return <span className="text-muted-foreground">Simple</span>;
        const n = p.recetas?.length ?? 0;
        return n > 0 ? (
          `${n} ingrediente${n > 1 ? "s" : ""}`
        ) : (
          <span className="text-muted-foreground">Sin receta</span>
        );
      },
    },
    {
      key: "disponible",
      header: "Disponible",
      render: (p) => (
        <div onClick={frenarClick} className="flex items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <span>
                <Switch
                  checked={!p.estaAgotado}
                  disabled={alternando === p.id}
                  onCheckedChange={() => alternarDisponible(p)}
                  aria-label={`${p.nombre} disponible`}
                />
              </span>
            </TooltipTrigger>
            <TooltipContent>{p.estaAgotado ? "Marcar como disponible" : "Marcar como agotado"}</TooltipContent>
          </Tooltip>
        </div>
      ),
    },
    {
      key: "acciones",
      header: <span className="sr-only">Acciones</span>,
      align: "right",
      render: (p) => (
        <AccionesFila nombre={p.nombre} onEditar={() => abrirEdicion(p)} onEliminar={() => setAEliminar(p)} />
      ),
    },
  ];

  const botonNuevo = (
    <Button onClick={abrirNuevo}>
      <Plus aria-hidden="true" />
      Nuevo producto
    </Button>
  );

  const filtrando = !!busqueda || !!filtroCategoria;

  return (
    <div>
      <SectionHeader
        eyebrow="Menú"
        title="Productos"
        icon={UtensilsCrossed}
        description="El menú que ven tus clientes y con el que arma pedidos el bot."
        actions={botonNuevo}
      />

      {productos.length > 0 ? (
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <Buscador value={busqueda} onChange={setBusqueda} label="Buscar productos" />
          <div className="w-full sm:w-56">
            <NativeSelect
              aria-label="Filtrar por categoría"
              value={filtroCategoria}
              onChange={(e) => setFiltroCategoria(e.target.value)}
              className="h-9"
            >
              <option value="">Todas las categorías</option>
              {categorias.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.nombre}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
      ) : null}

      <GestionTabla
        label="Productos"
        columns={columnas}
        rows={filas}
        getRowId={(p) => p.id}
        loading={isLoading}
        error={error}
        onRetry={fetchProductos}
        onRowClick={abrirEdicion}
        rowClassName={(p) => (p.estaAgotado ? "text-muted-foreground" : undefined)}
        empty={
          filtrando && productos.length > 0
            ? { icon: UtensilsCrossed, title: "Sin resultados", description: "Ningún producto coincide con el filtro." }
            : {
                icon: UtensilsCrossed,
                title: "Todavía no hay productos",
                description: "Cargá el primero para empezar a armar el menú.",
                action: botonNuevo,
              }
        }
      />

      <FormularioDialog
        open={dialogAbierto}
        onOpenChange={setDialogAbierto}
        titulo={editando ? "Editar producto" : "Nuevo producto"}
        onSubmit={guardar}
        guardando={formState.isSubmitting}
        textoGuardar={editando ? "Guardar cambios" : "Crear producto"}
        ancho="lg"
      >
        <Campo id="prod-nombre" label="Nombre" error={errors.nombre?.message}>
          <Input {...ariaCampo("prod-nombre", errors.nombre?.message)} autoFocus {...register("nombre")} />
        </Campo>
        <Campo id="prod-descripcion" label="Descripción" error={errors.descripcion?.message}>
          <Textarea rows={2} {...ariaCampo("prod-descripcion", errors.descripcion?.message)} {...register("descripcion")} />
        </Campo>
        <div className="grid gap-5 sm:grid-cols-3">
          <Campo id="prod-precio" label="Precio ($)" error={errors.precio?.message}>
            <Input
              type="number"
              min={0}
              step="any"
              inputMode="decimal"
              {...ariaCampo("prod-precio", errors.precio?.message)}
              {...register("precio")}
            />
          </Campo>
          <Campo id="prod-categoria" label="Categoría">
            <NativeSelect id="prod-categoria" {...register("categoriaId")}>
              <option value="">Sin categoría</option>
              {categorias.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.nombre}
                </option>
              ))}
            </NativeSelect>
          </Campo>
          <Campo
            id="prod-tipo"
            label={
              <span className="inline-flex items-center gap-1">
                Tipo
                <HelpHint label="Qué es el tipo de producto">
                  Con receta: descuenta stock de sus ingredientes al confirmarse un pedido. Simple: no descuenta stock
                  (por ejemplo, una bebida que no controlás).
                </HelpHint>
              </span>
            }
          >
            <NativeSelect id="prod-tipo" {...register("tipoProducto")}>
              <option value="CON_RECETA">Con receta</option>
              <option value="SIMPLE">Simple</option>
            </NativeSelect>
          </Campo>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <SwitchCampo
            control={control}
            name="permiteExtras"
            id="prod-permite-extras"
            label="Permite extras"
            ayuda="El cliente puede sumarle los extras que le asignes en Extras."
          />
          <SwitchCampo
            control={control}
            name="esExtra"
            id="prod-es-extra"
            label="Se vende como extra"
            ayuda="Por ejemplo, unas papas que también se agregan a un combo."
          />
        </div>

        {tipo === "CON_RECETA" ? (
          <RecetaCampos control={control} register={register} errors={errors} ingredientes={ingredientes} />
        ) : (
          <p className="rounded-lg border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
            Un producto simple no tiene receta ni descuenta stock. Al guardar, se quita la receta si tenía.
          </p>
        )}

        <fieldset className="rounded-lg border border-border p-4">
          <legend className="px-1 text-sm font-semibold">Promoción</legend>
          <SwitchCampo
            control={control}
            name="tienePromocion"
            id="prod-promo"
            label="Tiene promoción"
            ayuda="Un precio especial en los días y el horario que elijas."
            sinBorde
          />
          {tienePromo ? (
            <div className="mt-4 flex flex-col gap-5">
              <div className="grid gap-5 sm:grid-cols-3">
                <Campo id="prod-precio-promo" label="Precio de promoción ($)" error={errors.precioPromocion?.message}>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    {...ariaCampo("prod-precio-promo", errors.precioPromocion?.message)}
                    {...register("precioPromocion")}
                  />
                </Campo>
                <Campo id="prod-promo-desde" label="Desde" error={errors.horaInicioPromo?.message}>
                  <Input
                    type="time"
                    {...ariaCampo("prod-promo-desde", errors.horaInicioPromo?.message)}
                    {...register("horaInicioPromo")}
                  />
                </Campo>
                <Campo id="prod-promo-hasta" label="Hasta" error={errors.horaFinPromo?.message}>
                  <Input
                    type="time"
                    {...ariaCampo("prod-promo-hasta", errors.horaFinPromo?.message)}
                    {...register("horaFinPromo")}
                  />
                </Campo>
              </div>
              <DiasCampo control={control} />
            </div>
          ) : null}
        </fieldset>
      </FormularioDialog>

      <ConfirmarEliminar
        open={!!aEliminar}
        titulo="Eliminar producto"
        descripcion={aEliminar ? `¿Eliminar “${aEliminar.nombre}” del menú?` : ""}
        onCancel={() => setAEliminar(null)}
        onConfirm={eliminar}
      />
    </div>
  );
}

function SwitchCampo({
  control,
  name,
  id,
  label,
  ayuda,
  sinBorde,
}: {
  control: Control<ProductoFormValues>;
  name: "permiteExtras" | "esExtra" | "tienePromocion";
  id: string;
  label: string;
  ayuda: string;
  sinBorde?: boolean;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className={cn("flex items-center justify-between gap-4", !sinBorde && "rounded-lg border border-border p-3")}>
          <div>
            <Label htmlFor={id}>{label}</Label>
            <p id={`${id}-ayuda`} className="mt-1 text-xs text-muted-foreground">
              {ayuda}
            </p>
          </div>
          <Switch id={id} aria-describedby={`${id}-ayuda`} checked={field.value} onCheckedChange={field.onChange} />
        </div>
      )}
    />
  );
}

function DiasCampo({ control }: { control: Control<ProductoFormValues> }) {
  return (
    <Controller
      control={control}
      name="diasPromocion"
      render={({ field }) => {
        const elegidos = new Set(field.value);
        const alternar = (dia: string) => {
          const s = new Set(elegidos);
          if (s.has(dia)) s.delete(dia);
          else s.add(dia);
          field.onChange(DIAS_SEMANA.map((d) => d.valor).filter((d) => s.has(d)));
        };
        return (
          <fieldset>
            <legend className="mb-2 text-sm font-medium">Días</legend>
            <div className="flex flex-wrap gap-2">
              {DIAS_SEMANA.map((d) => {
                const activo = elegidos.has(d.valor);
                return (
                  <button
                    key={d.valor}
                    type="button"
                    aria-pressed={activo}
                    aria-label={d.largo}
                    onClick={() => alternar(d.valor)}
                    className={cn(
                      "h-8 min-w-12 rounded-lg border px-2.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                      activo
                        ? "border-brand-ink bg-primary text-primary-foreground"
                        : "border-input bg-background text-foreground hover:bg-muted dark:bg-input/30"
                    )}
                  >
                    {d.corto}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {elegidos.size === 0 ? "Sin días marcados: la promo vale todos los días." : "La promo vale solo los días marcados."}
            </p>
          </fieldset>
        );
      }}
    />
  );
}

/**
 * Receta: qué ingredientes consume el producto y cuánto. Eso es lo que descuenta stock al
 * confirmarse un pedido. Cantidad > 0 y sin ingredientes repetidos (lo valida el schema).
 */
function RecetaCampos({
  control,
  register,
  errors,
  ingredientes,
}: {
  control: Control<ProductoFormValues>;
  register: UseFormRegister<ProductoFormValues>;
  errors: FieldErrors<ProductoFormValues>;
  ingredientes: Ingrediente[];
}) {
  const { fields, append, remove } = useFieldArray({ control, name: "receta" });
  const receta = useWatch({ control, name: "receta" });
  const ordenados = useMemo(() => [...ingredientes].sort((a, b) => a.nombre.localeCompare(b.nombre)), [ingredientes]);
  const usados = new Set((receta ?? []).map((r) => r.ingredienteId).filter(Boolean));

  return (
    <fieldset className="rounded-lg border border-border p-4">
      <legend className="px-1 text-sm font-semibold">Receta</legend>
      {fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sin ingredientes: el producto no descuenta stock.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {fields.map((f, i) => {
            const fila = errors.receta?.[i];
            const ing = ingredientes.find((x) => String(x.id) === receta?.[i]?.ingredienteId);
            const idIng = `receta-${f.id}-ingrediente`;
            const idCant = `receta-${f.id}-cantidad`;
            return (
              <li key={f.id} className="grid grid-cols-[1fr_7rem_auto] items-start gap-2">
                <Campo id={idIng} label="Ingrediente" error={fila?.ingredienteId?.message} className="gap-1.5">
                  <NativeSelect
                    {...ariaCampo(idIng, fila?.ingredienteId?.message)}
                    {...register(`receta.${i}.ingredienteId` as const)}
                  >
                    <option value="">Elegí…</option>
                    {ordenados.map((x) => (
                      <option
                        key={x.id}
                        value={String(x.id)}
                        disabled={String(x.id) !== receta?.[i]?.ingredienteId && usados.has(String(x.id))}
                      >
                        {x.nombre}
                      </option>
                    ))}
                  </NativeSelect>
                </Campo>
                <Campo
                  id={idCant}
                  label="Cantidad"
                  descripcion={ing ? UNIDAD_MEDIDA_LABEL[ing.unidadMedida] : undefined}
                  error={fila?.cantidad?.message}
                  className="gap-1.5"
                >
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    {...ariaCampo(idCant, fila?.cantidad?.message, !!ing)}
                    {...register(`receta.${i}.cantidad` as const)}
                  />
                </Campo>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="mt-6"
                  aria-label={`Quitar ${ing?.nombre ?? `ingrediente ${i + 1}`} de la receta`}
                  onClick={() => remove(i)}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="mt-3"
        onClick={() => append({ ingredienteId: "", cantidad: "1" })}
        disabled={ingredientes.length === 0 || fields.length >= ingredientes.length}
      >
        <Plus aria-hidden="true" />
        Agregar ingrediente
      </Button>
      {ingredientes.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">Cargá ingredientes primero para armar recetas.</p>
      ) : null}
    </fieldset>
  );
}
