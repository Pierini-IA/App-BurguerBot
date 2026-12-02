"use client";

import { useEffect } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { LoaderCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import type { Local } from "@/types/local";
import { Rol, type Usuario } from "@/types/usuario";
import { ROLES, ROLES_ORDEN } from "./plan";

/** Mismas reglas que `UsuarioCreateDTO` del backend; la contraseña es opcional al editar. */
function crearSchema(editando: boolean) {
  return z
    .object({
      username: z
        .string()
        .trim()
        .min(4, "Al menos 4 caracteres")
        .max(50, "Hasta 50 caracteres")
        .regex(/^[a-zA-Z0-9_]+$/, "Solo letras, números y guión bajo"),
      password: editando
        ? z.union([z.literal(""), z.string().min(8, "Al menos 8 caracteres").max(100, "Hasta 100 caracteres")])
        : z.string().min(8, "Al menos 8 caracteres").max(100, "Hasta 100 caracteres"),
      rol: z.enum(Rol, "Elegí un rol"),
      telefonoLocal: z.string(),
      email: z.union([z.literal(""), z.email("Email inválido").max(150, "Hasta 150 caracteres")]),
    })
    .refine((d) => d.rol === Rol.SUPERADMIN || d.telefonoLocal !== "", {
      path: ["telefonoLocal"],
      message: "Elegí el local al que pertenece",
    });
}

type UsuarioFormValues = z.infer<ReturnType<typeof crearSchema>>;

export interface UsuarioFormResult {
  username: string;
  password?: string;
  rol: Rol;
  telefonoLocal?: string;
  email?: string;
}

function valoresIniciales(usuario?: Usuario): UsuarioFormValues {
  return {
    username: usuario?.username ?? "",
    password: "",
    rol: usuario?.rol ?? Rol.ADMIN,
    telefonoLocal: usuario?.telefonoLocal ?? "",
    email: usuario?.email ?? "",
  };
}

/**
 * Alta y edición de usuarios con los 4 roles. Los roles de local (Admin, Cocina, Mostrador)
 * se asignan a un local, que el backend identifica por su teléfono.
 */
export function UsuarioFormDialog({
  open,
  onOpenChange,
  usuario,
  locales,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  usuario?: Usuario;
  locales: Local[];
  onSubmit: (data: UsuarioFormResult) => Promise<void>;
}) {
  const editando = Boolean(usuario);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<UsuarioFormValues>({
    resolver: zodResolver(crearSchema(editando)),
    defaultValues: valoresIniciales(usuario),
  });

  useEffect(() => {
    if (open) reset(valoresIniciales(usuario));
  }, [open, usuario, reset]);

  const rol = useWatch({ control, name: "rol" });
  const esSuperadmin = rol === Rol.SUPERADMIN;

  const enviar = async (v: UsuarioFormValues) => {
    await onSubmit({
      username: v.username,
      password: v.password || undefined,
      rol: v.rol,
      telefonoLocal: v.rol === Rol.SUPERADMIN ? undefined : v.telefonoLocal,
      email: v.email || (editando ? "" : undefined), // al editar, "" borra el email (ADR-011)
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !isSubmitting && onOpenChange(v)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editando ? "Editar usuario" : "Nuevo usuario"}</DialogTitle>
          <DialogDescription>
            {editando ? "Cambiá el rol, el local o los datos de acceso." : "Creá un acceso y asignale un rol."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(enviar)} noValidate aria-busy={isSubmitting} className="space-y-6">
          <FieldGroup className="gap-5">
            <Field data-invalid={!!errors.username}>
              <FieldLabel htmlFor="usuario-username">Username</FieldLabel>
              <Input
                id="usuario-username"
                className="h-10"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={!!errors.username}
                aria-describedby={errors.username ? "usuario-username-error" : undefined}
                {...register("username")}
              />
              <FieldError id="usuario-username-error" errors={[errors.username]} />
            </Field>

            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="usuario-password">{editando ? "Nueva contraseña" : "Contraseña"}</FieldLabel>
              <Input
                id="usuario-password"
                type="password"
                className="h-10"
                autoComplete="new-password"
                aria-invalid={!!errors.password}
                aria-describedby={errors.password ? "usuario-password-error" : "usuario-password-ayuda"}
                {...register("password")}
              />
              {errors.password ? (
                <FieldError id="usuario-password-error" errors={[errors.password]} />
              ) : (
                <FieldDescription id="usuario-password-ayuda">
                  {editando ? "Dejala vacía para mantener la actual." : "Mínimo 8 caracteres."}
                </FieldDescription>
              )}
            </Field>

            <Field data-invalid={!!errors.rol}>
              <FieldLabel htmlFor="usuario-rol">Rol</FieldLabel>
              <Controller
                name="rol"
                control={control}
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={(v) => {
                      field.onChange(v);
                      if (v === Rol.SUPERADMIN) setValue("telefonoLocal", "", { shouldValidate: false });
                    }}
                  >
                    <SelectTrigger
                      id="usuario-rol"
                      className="h-10 w-full"
                      aria-invalid={!!errors.rol}
                      aria-describedby="usuario-rol-ayuda"
                      onBlur={field.onBlur}
                    >
                      <SelectValue placeholder="Elegí un rol" />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLES_ORDEN.map((r) => (
                        <SelectItem key={r} value={r}>
                          {ROLES[r].nombre}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldDescription id="usuario-rol-ayuda">{ROLES[rol]?.descripcion}</FieldDescription>
              <FieldError errors={[errors.rol]} />
            </Field>

            {esSuperadmin ? null : (
              <Field data-invalid={!!errors.telefonoLocal}>
                <FieldLabel htmlFor="usuario-local">Local</FieldLabel>
                <Controller
                  name="telefonoLocal"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value || undefined} onValueChange={field.onChange} disabled={locales.length === 0}>
                      <SelectTrigger
                        id="usuario-local"
                        className="h-10 w-full"
                        aria-invalid={!!errors.telefonoLocal}
                        aria-describedby={errors.telefonoLocal ? "usuario-local-error" : undefined}
                        onBlur={field.onBlur}
                      >
                        <SelectValue placeholder={locales.length ? "Elegí un local" : "No hay locales cargados"} />
                      </SelectTrigger>
                      <SelectContent>
                        {locales.map((l) => (
                          <SelectItem key={l.id} value={l.telefono}>
                            {l.nombre}
                            <span className="text-muted-foreground">· {l.telefono}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError id="usuario-local-error" errors={[errors.telefonoLocal]} />
              </Field>
            )}

            <Field data-invalid={!!errors.email}>
              <FieldLabel htmlFor="usuario-email">
                Email <span className="font-normal text-muted-foreground">(opcional)</span>
              </FieldLabel>
              <Input
                id="usuario-email"
                type="email"
                className="h-10"
                autoComplete="off"
                placeholder="nombre@ejemplo.com"
                aria-invalid={!!errors.email}
                aria-describedby={errors.email ? "usuario-email-error" : "usuario-email-ayuda"}
                {...register("email")}
              />
              {errors.email ? (
                <FieldError id="usuario-email-error" errors={[errors.email]} />
              ) : (
                <FieldDescription id="usuario-email-ayuda">Para avisos y recuperación de la cuenta.</FieldDescription>
              )}
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" className="h-10 px-4" disabled={isSubmitting}>
              {isSubmitting ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              {editando ? "Guardar cambios" : "Crear"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
