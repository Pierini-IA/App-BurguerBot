"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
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
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";

const schema = z
  .object({
    password: z.string().min(8, "Al menos 8 caracteres").max(100, "Hasta 100 caracteres"),
    confirmacion: z.string(),
  })
  .refine((d) => d.password === d.confirmacion, { path: ["confirmacion"], message: "Las contraseñas no coinciden" });

type Values = z.infer<typeof schema>;

/** Cambio de contraseña de un usuario por parte del SuperAdmin. */
export function PasswordDialog({
  open,
  onOpenChange,
  username,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  username?: string;
  onSubmit: (password: string) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: "", confirmacion: "" } });

  useEffect(() => {
    if (open) reset({ password: "", confirmacion: "" });
  }, [open, reset]);

  return (
    <Dialog open={open} onOpenChange={(v) => !isSubmitting && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cambiar contraseña</DialogTitle>
          <DialogDescription>
            Nueva contraseña para <strong className="font-semibold text-foreground">{username}</strong>. La sesión
            actual del usuario no se cierra.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => onSubmit(v.password))} noValidate aria-busy={isSubmitting} className="space-y-6">
          <FieldGroup className="gap-5">
            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="pw-nueva">Nueva contraseña</FieldLabel>
              <Input
                id="pw-nueva"
                type="password"
                className="h-10"
                autoComplete="new-password"
                aria-invalid={!!errors.password}
                aria-describedby={errors.password ? "pw-nueva-error" : undefined}
                {...register("password")}
              />
              <FieldError id="pw-nueva-error" errors={[errors.password]} />
            </Field>
            <Field data-invalid={!!errors.confirmacion}>
              <FieldLabel htmlFor="pw-confirmacion">Repetir contraseña</FieldLabel>
              <Input
                id="pw-confirmacion"
                type="password"
                className="h-10"
                autoComplete="new-password"
                aria-invalid={!!errors.confirmacion}
                aria-describedby={errors.confirmacion ? "pw-confirmacion-error" : undefined}
                {...register("confirmacion")}
              />
              <FieldError id="pw-confirmacion-error" errors={[errors.confirmacion]} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" className="h-10 px-4" disabled={isSubmitting}>
              {isSubmitting ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              Cambiar contraseña
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
