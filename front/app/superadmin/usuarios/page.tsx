"use client";

import { useEffect, useMemo, useState } from "react";
import { Plus, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-layout";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Buscador } from "@/components/superadmin/Buscador";
import { ConfirmarEliminacion } from "@/components/superadmin/ConfirmarEliminacion";
import { PasswordDialog } from "@/components/superadmin/PasswordDialog";
import { UsuarioFormDialog, type UsuarioFormResult } from "@/components/superadmin/UsuarioFormDialog";
import { UsuariosTable } from "@/components/superadmin/UsuariosTable";
import { CargandoTabla, ErrorCarga, EstadoVacio, SinResultados, TablaPanel } from "@/components/superadmin/estados";
import { ROLES, ROLES_ORDEN } from "@/components/superadmin/plan";
import { useAuth } from "@/lib/hooks/useAuth";
import { useLocalesStore } from "@/lib/stores/localesStore";
import { useUsuariosStore } from "@/lib/stores/usuariosStore";
import type { Rol, Usuario } from "@/types/usuario";

const mensajeDe = (e: unknown, porDefecto: string) => (e instanceof Error && e.message) || porDefecto;

const TODOS = "todos";

/** Gestión de usuarios del SuperAdmin: alta, edición, cambio de contraseña y baja. */
export default function UsuariosPage() {
  const { user } = useAuth();
  const { usuarios, isLoading, error, fetchUsuarios, createUsuario, updateUsuario, deleteUsuario, changePassword } =
    useUsuariosStore();
  const { locales, fetchLocales } = useLocalesStore();

  const [cargado, setCargado] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [filtroRol, setFiltroRol] = useState<Rol | typeof TODOS>(TODOS);
  const [form, setForm] = useState<{ open: boolean; usuario?: Usuario }>({ open: false });
  const [paraPassword, setParaPassword] = useState<Usuario | null>(null);
  const [aEliminar, setAEliminar] = useState<Usuario | null>(null);

  useEffect(() => {
    fetchUsuarios().finally(() => setCargado(true));
    fetchLocales();
  }, [fetchUsuarios, fetchLocales]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return usuarios.filter(
      (u) =>
        (filtroRol === TODOS || u.rol === filtroRol) &&
        (!q ||
          u.username.toLowerCase().includes(q) ||
          (u.localNombre ?? "").toLowerCase().includes(q) ||
          (u.email ?? "").toLowerCase().includes(q))
    );
  }, [usuarios, busqueda, filtroRol]);

  const guardar = async (data: UsuarioFormResult) => {
    const editado = form.usuario;
    try {
      if (editado?.id) {
        await updateUsuario(editado.id, data);
        toast.success("Usuario actualizado", { description: data.username });
      } else {
        await createUsuario({ ...data, password: data.password ?? "" });
        toast.success("Usuario creado", { description: data.username });
      }
      setForm((f) => ({ ...f, open: false }));
      // el backend completa localNombre: recargamos para mostrarlo
      fetchUsuarios();
    } catch (e) {
      toast.error(editado ? "No se pudo actualizar el usuario" : "No se pudo crear el usuario", {
        description: mensajeDe(e, "Revisá los datos e intentá de nuevo."),
      });
    }
  };

  const cambiarPassword = async (password: string) => {
    if (!paraPassword?.id) return;
    try {
      await changePassword(paraPassword.id, password);
      toast.success("Contraseña cambiada", { description: paraPassword.username });
      setParaPassword(null);
    } catch (e) {
      toast.error("No se pudo cambiar la contraseña", { description: mensajeDe(e, "Intentá de nuevo.") });
    }
  };

  const eliminar = async () => {
    if (!aEliminar?.id) return;
    try {
      await deleteUsuario(aEliminar.id);
      toast.success("Usuario eliminado", { description: aEliminar.username });
      setAEliminar(null);
    } catch (e) {
      toast.error("No se pudo eliminar el usuario", { description: mensajeDe(e, "Intentá de nuevo.") });
    }
  };

  const cargando = !cargado || (isLoading && usuarios.length === 0);
  const hayFiltro = busqueda.trim() !== "" || filtroRol !== TODOS;

  let contenido;
  if (cargando) {
    contenido = <CargandoTabla cols={3} />;
  } else if (error && usuarios.length === 0) {
    contenido = <ErrorCarga mensaje={error} onReintentar={() => fetchUsuarios()} />;
  } else if (usuarios.length === 0) {
    contenido = (
      <EstadoVacio
        icon={UsersRound}
        titulo="Todavía no hay usuarios"
        descripcion="Creá los accesos de cada local: administración, cocina y mostrador."
        accion={
          <Button onClick={() => setForm({ open: true })}>
            <Plus aria-hidden="true" />
            Crear el primer usuario
          </Button>
        }
      />
    );
  } else if (filtrados.length === 0) {
    contenido = (
      <SinResultados
        termino={busqueda.trim() || (filtroRol !== TODOS ? ROLES[filtroRol].nombre : "")}
        onLimpiar={() => {
          setBusqueda("");
          setFiltroRol(TODOS);
        }}
      />
    );
  } else {
    contenido = (
      <UsuariosTable
        usuarios={filtrados}
        usuarioActual={user?.username}
        onEdit={(usuario) => setForm({ open: true, usuario })}
        onPassword={setParaPassword}
        onDelete={setAEliminar}
      />
    );
  }

  return (
    <>
      <SectionHeader
        eyebrow="Plataforma"
        title="Usuarios"
        icon={UsersRound}
        description={
          cargando
            ? "Los accesos de cada local y de la administración de Platto."
            : `${usuarios.length} ${usuarios.length === 1 ? "usuario" : "usuarios"}${
                hayFiltro ? ` · mostrando ${filtrados.length}` : ""
              }. Cada rol ve solo su parte del sistema.`
        }
        actions={
          <Button className="h-10 px-4" onClick={() => setForm({ open: true })}>
            <Plus aria-hidden="true" />
            Nuevo usuario
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <Buscador
          value={busqueda}
          onChange={setBusqueda}
          label="Buscar usuarios"
          placeholder="Buscar por usuario, local o email"
        />
        <Select value={filtroRol} onValueChange={(v) => setFiltroRol(v as Rol | typeof TODOS)}>
          <SelectTrigger aria-label="Filtrar por rol" className="h-10 w-full bg-card sm:w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos los roles</SelectItem>
            {ROLES_ORDEN.map((r) => (
              <SelectItem key={r} value={r}>
                {ROLES[r].nombre}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <TablaPanel label="Listado de usuarios">{contenido}</TablaPanel>

      <UsuarioFormDialog
        key={form.usuario?.id ?? "nuevo"}
        open={form.open}
        onOpenChange={(open) => setForm((f) => ({ ...f, open }))}
        usuario={form.usuario}
        locales={locales}
        onSubmit={guardar}
      />

      <PasswordDialog
        open={paraPassword !== null}
        onOpenChange={(open) => !open && setParaPassword(null)}
        username={paraPassword?.username}
        onSubmit={cambiarPassword}
      />

      <ConfirmarEliminacion
        open={aEliminar !== null}
        onOpenChange={(open) => !open && setAEliminar(null)}
        titulo="¿Eliminar este usuario?"
        descripcion={
          <>
            <strong className="font-semibold text-foreground">{aEliminar?.username}</strong> no va a poder volver a
            ingresar. Esta acción no se puede deshacer.
          </>
        }
        onConfirm={eliminar}
      />
    </>
  );
}
