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
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { type Local, type LocalFormData, PlanSuscripcion } from "@/types/local";
import { RUBROS, RUBRO_IDS } from "@/components/estados/rubros";
import { PLANES, PLANES_ORDEN, estadoPlan, hoyISO } from "./plan";
import { EstadoPlanBadge } from "./badges";

const fechaISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");

/** Mismas reglas que `LocalDTO` del backend. */
const localSchema = z
  .object({
    nombre: z.string().trim().min(3, "Al menos 3 caracteres").max(100, "Hasta 100 caracteres"),
    direccion: z.string().trim().min(5, "Al menos 5 caracteres").max(200, "Hasta 200 caracteres"),
    telefono: z
      .string()
      .trim()
      .regex(/^\+[1-9]\d{1,14}$/, "Formato internacional, por ejemplo +5491187654321"),
    email: z.union([z.literal(""), z.email("El email no es válido")]),
    rubro: z.enum(RUBRO_IDS).optional(),
    planSuscripcion: z.enum(PlanSuscripcion, "Elegí un plan"),
    planActivo: z.boolean(),
    fechaInicioPlan: fechaISO,
    fechaFinPlan: z.union([z.literal(""), fechaISO]),
  })
  .refine((d) => !d.fechaFinPlan || d.fechaFinPlan >= d.fechaInicioPlan, {
    path: ["fechaFinPlan"],
    message: "El vencimiento no puede ser anterior al inicio",
  });

type LocalFormValues = z.infer<typeof localSchema>;

function valoresIniciales(local?: Local): LocalFormValues {
  return {
    nombre: local?.nombre ?? "",
    direccion: local?.direccion ?? "",
    telefono: local?.telefono ?? "",
    email: local?.email ?? "",
    rubro: local?.rubro ?? undefined,
    planSuscripcion: local?.planSuscripcion ?? PlanSuscripcion.BASICO,
    planActivo: local?.planActivo ?? true,
    fechaInicioPlan: local?.fechaInicioPlan?.slice(0, 10) ?? hoyISO(),
    fechaFinPlan: local?.fechaFinPlan?.slice(0, 10) ?? "",
  };
}

/**
 * Alta y edición de un local, con su plan de suscripción.
 * `local` presente = edición. El vencimiento vacío significa plan sin fecha de fin.
 */
export function LocalFormDialog({
  open,
  onOpenChange,
  local,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  local?: Local;
  onSubmit: (data: LocalFormData) => Promise<void>;
}) {
  const editando = Boolean(local);
  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LocalFormValues>({
    resolver: zodResolver(localSchema),
    defaultValues: valoresIniciales(local),
  });

  useEffect(() => {
    if (open) reset(valoresIniciales(local));
  }, [open, local, reset]);

  const [planSuscripcion, planActivo, fechaFinPlan] = useWatch({
    control,
    name: ["planSuscripcion", "planActivo", "fechaFinPlan"],
  });
  const vistaPrevia = estadoPlan({ planSuscripcion, planActivo, fechaFinPlan: fechaFinPlan || null });

  const enviar = async (values: LocalFormValues) => {
    // Email: en el alta, vacío = sin email; al editar, "" lo borra (contrato de ADR-011).
    const email = values.email.trim() || (editando ? "" : undefined);
    await onSubmit({ ...values, email, fechaFinPlan: values.fechaFinPlan || null });
  };

  const err = (name: keyof LocalFormValues) => (errors[name] ? `local-${name}-error` : undefined);

  return (
    <Dialog open={open} onOpenChange={(v) => !isSubmitting && onOpenChange(v)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editando ? "Editar local" : "Nuevo local"}</DialogTitle>
          <DialogDescription>
            {editando
              ? "Actualizá los datos del local y su plan de suscripción."
              : "Cargá el local y elegí con qué plan arranca."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(enviar)} noValidate aria-busy={isSubmitting} className="space-y-6">
          <FieldSet>
            <FieldLegend variant="label" className="text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">
              Datos del local
            </FieldLegend>
            <FieldGroup className="gap-5">
              <Field data-invalid={!!errors.nombre}>
                <FieldLabel htmlFor="local-nombre">Nombre del local</FieldLabel>
                <Input
                  id="local-nombre"
                  className="h-10"
                  autoComplete="off"
                  aria-invalid={!!errors.nombre}
                  aria-describedby={err("nombre")}
                  {...register("nombre")}
                />
                <FieldError id="local-nombre-error" errors={[errors.nombre]} />
              </Field>

              <Field data-invalid={!!errors.direccion}>
                <FieldLabel htmlFor="local-direccion">Dirección</FieldLabel>
                <Textarea
                  id="local-direccion"
                  rows={2}
                  aria-invalid={!!errors.direccion}
                  aria-describedby={err("direccion")}
                  {...register("direccion")}
                />
                <FieldError id="local-direccion-error" errors={[errors.direccion]} />
              </Field>

              <Field data-invalid={!!errors.telefono}>
                <FieldLabel htmlFor="local-telefono">Teléfono de WhatsApp</FieldLabel>
                <Input
                  id="local-telefono"
                  className="h-10"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="+5491187654321"
                  aria-invalid={!!errors.telefono}
                  aria-describedby={errors.telefono ? "local-telefono-error" : "local-telefono-ayuda"}
                  {...register("telefono")}
                />
                {errors.telefono ? (
                  <FieldError id="local-telefono-error" errors={[errors.telefono]} />
                ) : (
                  <FieldDescription id="local-telefono-ayuda">
                    En formato internacional. Identifica al local ante los usuarios y el bot.
                  </FieldDescription>
                )}
              </Field>

              <Field data-invalid={!!errors.email}>
                <FieldLabel htmlFor="local-email">Email de contacto (opcional)</FieldLabel>
                <Input
                  id="local-email"
                  type="email"
                  className="h-10"
                  autoComplete="off"
                  aria-invalid={!!errors.email}
                  aria-describedby={errors.email ? "local-email-error" : "local-email-ayuda"}
                  {...register("email")}
                />
                {errors.email ? (
                  <FieldError id="local-email-error" errors={[errors.email]} />
                ) : (
                  <FieldDescription id="local-email-ayuda">
                    Si lo cargás al crear el local, recibe un email de bienvenida.
                  </FieldDescription>
                )}
              </Field>

              <Field>
                <FieldLabel htmlFor="local-rubro">Rubro</FieldLabel>
                <Controller
                  name="rubro"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value ?? ""} onValueChange={field.onChange}>
                      <SelectTrigger
                        id="local-rubro"
                        className="h-10 w-full"
                        aria-describedby="local-rubro-ayuda"
                        onBlur={field.onBlur}
                      >
                        <SelectValue placeholder="Elegí el rubro" />
                      </SelectTrigger>
                      <SelectContent>
                        {RUBROS.map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldDescription id="local-rubro-ayuda">
                  {editando
                    ? "Es informativo: cambiarlo no toca los estados ni el bot (eso lo edita el admin del local)."
                    : "Precarga los estados, los avisos y el saludo del bot de ese rubro. Todo se puede cambiar después."}
                </FieldDescription>
              </Field>
            </FieldGroup>
          </FieldSet>

          <FieldSet className="border-t border-border/60 pt-5">
            <div className="flex items-center justify-between gap-3">
              <FieldLegend variant="label" className="mb-0 text-xs font-semibold uppercase tracking-[.14em] text-muted-foreground">
                Plan de suscripción
              </FieldLegend>
              <EstadoPlanBadge estado={vistaPrevia} />
            </div>
            <FieldGroup className="gap-5">
              <Field data-invalid={!!errors.planSuscripcion}>
                <FieldLabel htmlFor="local-plan">Plan</FieldLabel>
                <Controller
                  name="planSuscripcion"
                  control={control}
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger id="local-plan" className="h-10 w-full" aria-invalid={!!errors.planSuscripcion} onBlur={field.onBlur}>
                        <SelectValue placeholder="Elegí un plan" />
                      </SelectTrigger>
                      <SelectContent>
                        {PLANES_ORDEN.map((plan) => (
                          <SelectItem key={plan} value={plan}>
                            {PLANES[plan].nombre}
                            <span className="text-muted-foreground">· {PLANES[plan].precio}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError errors={[errors.planSuscripcion]} />
              </Field>

              <Field orientation="horizontal" className="rounded-lg border border-border p-3">
                <div className="flex flex-1 flex-col gap-1">
                  <FieldLabel htmlFor="local-activo">Plan activo</FieldLabel>
                  <FieldDescription id="local-activo-ayuda">
                    Si lo desactivás, el local queda suspendido aunque el plan no haya vencido.
                  </FieldDescription>
                </div>
                <Controller
                  name="planActivo"
                  control={control}
                  render={({ field }) => (
                    <Switch
                      id="local-activo"
                      checked={field.value}
                      onCheckedChange={field.onChange}
                      onBlur={field.onBlur}
                      aria-describedby="local-activo-ayuda"
                    />
                  )}
                />
              </Field>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field data-invalid={!!errors.fechaInicioPlan}>
                  <FieldLabel htmlFor="local-inicio">Inicio del plan</FieldLabel>
                  <Input
                    id="local-inicio"
                    type="date"
                    className="h-10"
                    aria-invalid={!!errors.fechaInicioPlan}
                    aria-describedby={err("fechaInicioPlan")}
                    {...register("fechaInicioPlan")}
                  />
                  <FieldError id="local-fechaInicioPlan-error" errors={[errors.fechaInicioPlan]} />
                </Field>
                <Field data-invalid={!!errors.fechaFinPlan}>
                  <FieldLabel htmlFor="local-fin">Vencimiento</FieldLabel>
                  <Input
                    id="local-fin"
                    type="date"
                    className="h-10"
                    aria-invalid={!!errors.fechaFinPlan}
                    aria-describedby={errors.fechaFinPlan ? "local-fechaFinPlan-error" : "local-fin-ayuda"}
                    {...register("fechaFinPlan")}
                  />
                  {errors.fechaFinPlan ? (
                    <FieldError id="local-fechaFinPlan-error" errors={[errors.fechaFinPlan]} />
                  ) : (
                    <FieldDescription id="local-fin-ayuda">Vacío = sin vencimiento.</FieldDescription>
                  )}
                </Field>
              </div>
            </FieldGroup>
          </FieldSet>

          <DialogFooter>
            <Button type="button" variant="outline" className="h-10 px-4" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" className="h-10 px-4" disabled={isSubmitting}>
              {isSubmitting ? <LoaderCircle className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              {editando ? "Guardar cambios" : "Crear local"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
