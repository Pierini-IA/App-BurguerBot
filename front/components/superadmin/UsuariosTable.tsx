"use client";

import { KeyRound, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Usuario } from "@/types/usuario";
import { RolBadge } from "./badges";

function Accion({
  label,
  tooltip,
  onClick,
  destructiva,
  children,
}: {
  label: string;
  tooltip: string;
  onClick: () => void;
  destructiva?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={label}
          onClick={onClick}
          className={destructiva ? "text-destructive hover:bg-destructive/10 hover:text-destructive" : undefined}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

/** Tabla de usuarios con rol, local y acciones (editar, cambiar contraseña, eliminar). */
export function UsuariosTable({
  usuarios,
  usuarioActual,
  onEdit,
  onPassword,
  onDelete,
}: {
  usuarios: Usuario[];
  /** Username de la sesión: no se ofrece eliminarse a uno mismo. */
  usuarioActual?: string;
  onEdit: (u: Usuario) => void;
  onPassword: (u: Usuario) => void;
  onDelete: (u: Usuario) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/50 hover:bg-muted/50">
          <TableHead className="pl-4">Usuario</TableHead>
          <TableHead>Rol</TableHead>
          <TableHead>Local</TableHead>
          <TableHead className="pr-4 text-right">
            <span className="sr-only">Acciones</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {usuarios.map((u) => {
          const yo = u.username === usuarioActual;
          return (
            <TableRow key={u.id ?? u.username}>
              <TableCell className="max-w-[280px] pl-4">
                <p className="truncate font-medium text-foreground">
                  {u.username}
                  {yo ? <span className="ml-2 text-xs font-normal text-muted-foreground">(vos)</span> : null}
                </p>
                {u.email ? <p className="truncate text-xs text-muted-foreground">{u.email}</p> : null}
              </TableCell>
              <TableCell>
                <RolBadge rol={u.rol} />
              </TableCell>
              <TableCell className="max-w-[260px]">
                {u.localNombre ? (
                  <>
                    <p className="truncate text-foreground">{u.localNombre}</p>
                    <p className="truncate text-xs tabular-nums text-muted-foreground">{u.telefonoLocal}</p>
                  </>
                ) : (
                  <span className="text-muted-foreground">Toda la plataforma</span>
                )}
              </TableCell>
              <TableCell className="pr-4">
                <div className="flex justify-end gap-1">
                  <Accion label={`Editar ${u.username}`} tooltip="Editar" onClick={() => onEdit(u)}>
                    <Pencil aria-hidden="true" />
                  </Accion>
                  <Accion label={`Cambiar la contraseña de ${u.username}`} tooltip="Cambiar contraseña" onClick={() => onPassword(u)}>
                    <KeyRound aria-hidden="true" />
                  </Accion>
                  {yo ? null : (
                    <Accion label={`Eliminar ${u.username}`} tooltip="Eliminar" onClick={() => onDelete(u)} destructiva>
                      <Trash2 aria-hidden="true" />
                    </Accion>
                  )}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
