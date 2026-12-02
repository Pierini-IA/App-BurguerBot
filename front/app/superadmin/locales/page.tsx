"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, Store } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-layout";
import { Buscador } from "@/components/superadmin/Buscador";
import { ConfirmarEliminacion } from "@/components/superadmin/ConfirmarEliminacion";
import { LocalesTable } from "@/components/superadmin/LocalesTable";
import { LocalFormDialog } from "@/components/superadmin/LocalFormDialog";
import { CargandoTabla, ErrorCarga, EstadoVacio, SinResultados, TablaPanel } from "@/components/superadmin/estados";
import { estadoPlan } from "@/components/superadmin/plan";
import { useLocalesStore } from "@/lib/stores/localesStore";
import type { Local, LocalFormData } from "@/types/local";

const mensajeDe = (e: unknown, porDefecto: string) => (e instanceof Error && e.message) || porDefecto;

/** Gestión de locales del SuperAdmin: alta, edición (con plan de suscripción) y baja. */
export default function LocalesPage() {
  const { locales, isLoading, error, fetchLocales, createLocal, updateLocal, deleteLocal } = useLocalesStore();
  const [cargado, setCargado] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [form, setForm] = useState<{ open: boolean; local?: Local }>({ open: false });
  const [aEliminar, setAEliminar] = useState<Local | null>(null);

  useEffect(() => {
    fetchLocales().finally(() => setCargado(true));
  }, [fetchLocales]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return locales;
    return locales.filter(
      (l) => l.nombre.toLowerCase().includes(q) || l.direccion.toLowerCase().includes(q) || l.telefono.includes(q)
    );
  }, [locales, busqueda]);

  const vencidos = useMemo(() => locales.filter((l) => estadoPlan(l) === "vencido").length, [locales]);

  const guardar = async (data: LocalFormData) => {
    try {
      if (form.local) {
        await updateLocal(form.local.id, data);
        toast.success("Local actualizado", { description: data.nombre });
      } else {
        await createLocal(data);
        toast.success("Local creado", { description: data.nombre });
      }
      setForm((f) => ({ ...f, open: false }));
    } catch (e) {
      toast.error(form.local ? "No se pudo actualizar el local" : "No se pudo crear el local", {
        description: mensajeDe(e, "Revisá los datos e intentá de nuevo."),
      });
    }
  };

  const eliminar = async () => {
    if (!aEliminar) return;
    try {
      await deleteLocal(aEliminar.id);
      toast.success("Local eliminado", { description: aEliminar.nombre });
      setAEliminar(null);
    } catch (e) {
      toast.error("No se pudo eliminar el local", { description: mensajeDe(e, "Intentá de nuevo en unos segundos.") });
    }
  };

  const cargando = !cargado || (isLoading && locales.length === 0);

  let contenido;
  if (cargando) {
    contenido = <CargandoTabla cols={5} />;
  } else if (error && locales.length === 0) {
    contenido = <ErrorCarga mensaje={error} onReintentar={() => fetchLocales()} />;
  } else if (locales.length === 0) {
    contenido = (
      <EstadoVacio
        icon={Store}
        titulo="Todavía no hay locales"
        descripcion="Creá el primer local para darle acceso a Platto y asignarle usuarios."
        accion={
          <Button onClick={() => setForm({ open: true })}>
            <Plus aria-hidden="true" />
            Crear el primer local
          </Button>
        }
      />
    );
  } else if (filtrados.length === 0) {
    contenido = <SinResultados termino={busqueda.trim()} onLimpiar={() => setBusqueda("")} />;
  } else {
    contenido = <LocalesTable locales={filtrados} onEdit={(local) => setForm({ open: true, local })} onDelete={setAEliminar} />;
  }

  return (
    <>
      <SectionHeader
        eyebrow="Plataforma"
        title="Locales"
        icon={Store}
        description={
          cargando
            ? "Los locales que usan Platto, con su plan de suscripción."
            : `${locales.length} ${locales.length === 1 ? "local" : "locales"}${
                vencidos ? ` · ${vencidos} con el plan vencido` : ""
              }. Desde acá definís el plan de cada uno y si está activo.`
        }
        actions={
          <Button className="h-10 px-4" onClick={() => setForm({ open: true })}>
            <Plus aria-hidden="true" />
            Nuevo local
          </Button>
        }
      />

      <div className="mb-4">
        <Buscador
          value={busqueda}
          onChange={setBusqueda}
          label="Buscar locales"
          placeholder="Buscar por nombre, dirección o teléfono"
        />
      </div>

      <TablaPanel label="Listado de locales">{contenido}</TablaPanel>

      <LocalFormDialog
        open={form.open}
        onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
        local={form.local}
        onSubmit={guardar}
      />

      <ConfirmarEliminacion
        open={aEliminar !== null}
        onOpenChange={(open) => !open && setAEliminar(null)}
        titulo="¿Eliminar este local?"
        descripcion={
          <>
            Se va a eliminar <strong className="font-semibold text-foreground">{aEliminar?.nombre}</strong> con su
            configuración. Esta acción no se puede deshacer.
          </>
        }
        onConfirm={eliminar}
      />
    </>
  );
}
