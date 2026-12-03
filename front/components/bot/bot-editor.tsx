"use client";

import type { ReactNode } from "react";
import { Controller, useFormState, useWatch, type FieldError, type UseFormReturn } from "react-hook-form";
import { Loader2, MessageSquareText, Mic, Save, Store, Wand2, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  EMOJIS,
  ESTILOS_CIERRE,
  LARGOS_RESPUESTA,
  LIMITES_BOT,
  MEDIOS_PAGO_BOT,
  REGISTROS,
  TONOS,
  type PlantillaBot,
  type PlantillaBotId,
} from "@/types/bot";
import { ETIQUETAS, type BotFormValues } from "./bot-form";
import { ChipsInput } from "./chips-input";
import { PlantillasSelector } from "./plantillas-selector";

type CampoVoz = "tono" | "registro" | "emojis" | "largoRespuesta" | "estiloCierre";

export const EDITOR_CARD = "rounded-2xl border border-border bg-card p-5 text-card-foreground sm:p-6";

/**
 * Primer mensaje de error de un campo, sea simple o una lista (zod pone los errores de cada
 * elemento por índice y el de la lista completa en `message` o `root`).
 */
function mensajeDe(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const e = error as Partial<FieldError> & { root?: FieldError } & Record<string, unknown>;
  if (typeof e.message === "string" && e.message) return e.message;
  if (e.root?.message) return e.root.message;
  for (const v of Object.values(e)) {
    if (v && typeof v === "object" && typeof (v as FieldError).message === "string") return (v as FieldError).message;
  }
  return undefined;
}

function aria(id: string, error?: string, extras: (string | null)[] = []) {
  const describedBy = [...extras, error ? `${id}-error` : null].filter(Boolean).join(" ");
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy || undefined,
  } as const;
}

function ErrorCampo({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
      {error}
    </p>
  );
}

/** Contador de caracteres; se pone en rojo si se pasa del límite. */
function Contador({ id, largo, max }: { id: string; largo: number; max: number }) {
  const pasado = largo > max;
  return (
    <p id={`${id}-contador`} className={cn("text-right text-xs tabular-nums", pasado ? "font-medium text-destructive" : "text-muted-foreground")}>
      {largo}/{max}
      <span className="sr-only"> caracteres</span>
    </p>
  );
}

function Seccion({
  id,
  titulo,
  descripcion,
  icon: Icon,
  children,
}: {
  id: string;
  titulo: string;
  descripcion: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-titulo`} className={EDITOR_CARD}>
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
          <Icon className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </span>
        <div>
          <h2 id={`${id}-titulo`} className="text-base font-semibold tracking-tight">
            {titulo}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{descripcion}</p>
        </div>
      </div>
      <div className="mt-5 grid gap-5">{children}</div>
    </section>
  );
}

export function BotEditor({
  form,
  plantillas,
  plantillaActual,
  onAplicarPlantilla,
  onSubmit,
  guardando,
}: {
  form: UseFormReturn<BotFormValues>;
  plantillas: PlantillaBot[];
  plantillaActual: PlantillaBotId | null;
  onAplicarPlantilla: (p: PlantillaBot) => void;
  onSubmit: () => void;
  guardando: boolean;
}) {
  // Sin el compilador de React en este componente: memorizaba los `register(...)` y, después de
  // `form.reset` al guardar, los campos no se volvían a registrar; el formulario dejaba de notar
  // los cambios y "Guardar cambios" quedaba deshabilitado hasta recargar.
  "use no memo";
  const { register, control } = form;
  // Hook y no `form.formState`: el compilador de React memorizaba la lectura del proxy.
  const formState = useFormState({ control });
  const errors = formState.errors;
  const sucio = formState.isDirty;

  const [nombreBot, saludo, fueraDeHorario, notas] = useWatch({
    control,
    name: ["voz.nombreBot", "mensajes.saludo", "mensajes.fueraDeHorario", "negocio.notas"],
  });

  const err = {
    nombreBot: errors.voz?.nombreBot?.message,
    tono: errors.voz?.tono?.message,
    registro: errors.voz?.registro?.message,
    emojis: errors.voz?.emojis?.message,
    largoRespuesta: errors.voz?.largoRespuesta?.message,
    estiloCierre: errors.voz?.estiloCierre?.message,
    saludo: errors.mensajes?.saludo?.message,
    fueraDeHorario: errors.mensajes?.fueraDeHorario?.message,
    zonasEnvio: mensajeDe(errors.negocio?.zonasEnvio),
    costoEnvio: errors.negocio?.costoEnvio?.message,
    mediosPago: mensajeDe(errors.negocio?.mediosPago),
    notas: errors.negocio?.notas?.message,
    promosDestacadas: mensajeDe(errors.negocio?.promosDestacadas),
  };

  const selectVoz = (campo: CampoVoz, label: string, opciones: readonly string[]) => {
    const id = `bot-${campo}`;
    const etiquetas = ETIQUETAS[campo] as Record<string, string>;
    return (
      <div className="grid gap-2">
        <label htmlFor={id} className="text-sm font-medium leading-snug">
          {label}
        </label>
        <NativeSelect className="h-9" {...aria(id, err[campo])} {...register(`voz.${campo}`)}>
          {opciones.map((o) => (
            <option key={o} value={o}>
              {etiquetas[o]}
            </option>
          ))}
        </NativeSelect>
        <ErrorCampo id={id} error={err[campo]} />
      </div>
    );
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      noValidate
      aria-label="Personalización del bot"
      className="grid gap-4"
    >
      <Seccion
        id="sec-plantillas"
        titulo="Plantillas rápidas"
        descripcion="Un punto de partida para la voz del bot. Después podés ajustar cada detalle."
        icon={Wand2}
      >
        <PlantillasSelector plantillas={plantillas} actual={plantillaActual} onAplicar={onAplicarPlantilla} />
      </Seccion>

      <Seccion id="sec-voz" titulo="Voz" descripcion="Cómo se presenta y cómo habla con tus clientes." icon={Mic}>
        <div className="grid gap-2">
          <label htmlFor="bot-nombreBot" className="text-sm font-medium leading-snug">
            Nombre del bot <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <Input
            className="h-9"
            placeholder="Ej.: Tomi de Platto"
            autoComplete="off"
            {...aria("bot-nombreBot", err.nombreBot, ["bot-nombreBot-ayuda", "bot-nombreBot-contador"])}
            {...register("voz.nombreBot")}
          />
          <div className="flex items-start justify-between gap-3">
            <p id="bot-nombreBot-ayuda" className="text-xs text-muted-foreground">
              Si lo dejás vacío, se presenta como el asistente virtual del local.
            </p>
            <Contador id="bot-nombreBot" largo={nombreBot?.length ?? 0} max={LIMITES_BOT.nombreBot} />
          </div>
          <ErrorCampo id="bot-nombreBot" error={err.nombreBot} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {selectVoz("tono", "Tono", TONOS)}
          {selectVoz("registro", "Trato", REGISTROS)}
          {selectVoz("emojis", "Emojis", EMOJIS)}
          {selectVoz("largoRespuesta", "Largo de las respuestas", LARGOS_RESPUESTA)}
          {selectVoz("estiloCierre", "Cómo cierra cada mensaje", ESTILOS_CIERRE)}
        </div>
      </Seccion>

      <Seccion
        id="sec-mensajes"
        titulo="Mensajes"
        descripcion="Textos que el bot usa como guía. Vacío = el bot responde a su manera."
        icon={MessageSquareText}
      >
        <TextoLargo
          id="bot-saludo"
          label="Saludo de bienvenida"
          placeholder="Ej.: ¡Hola! Bienvenido a La Esquina. ¿Qué te gustaría pedir hoy?"
          largo={saludo?.length ?? 0}
          max={LIMITES_BOT.saludo}
          error={err.saludo}
          registro={register("mensajes.saludo")}
        />
        <TextoLargo
          id="bot-fueraDeHorario"
          label="Fuera de horario"
          placeholder="Ej.: Ahora estamos cerrados. Abrimos de martes a domingo de 19 a 24 h."
          ayuda="Qué contesta cuando el local está cerrado. Vacío = informa el horario."
          largo={fueraDeHorario?.length ?? 0}
          max={LIMITES_BOT.fueraDeHorario}
          error={err.fueraDeHorario}
          registro={register("mensajes.fueraDeHorario")}
        />
      </Seccion>

      <Seccion
        id="sec-negocio"
        titulo="Negocio"
        descripcion="Datos que el bot puede dar. Lo que no esté acá, no lo inventa."
        icon={Store}
      >
        <Controller
          control={control}
          name="negocio.zonasEnvio"
          render={({ field }) => (
            <ChipsInput
              id="bot-zonasEnvio"
              label="Zonas de envío"
              descripcion="Barrios o zonas donde hacés delivery. Vacío = el bot no promete zonas."
              nombreItem="zona"
              placeholder="Ej.: Palermo"
              value={field.value}
              onChange={field.onChange}
              maxItems={LIMITES_BOT.zonasEnvio}
              maxLength={LIMITES_BOT.zona}
              error={err.zonasEnvio}
            />
          )}
        />

        <div className="grid gap-2 sm:max-w-xs">
          <label htmlFor="bot-costoEnvio" className="text-sm font-medium leading-snug">
            Costo de envío <span className="font-normal text-muted-foreground">(opcional)</span>
          </label>
          <div className="relative">
            <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-sm text-muted-foreground">
              $
            </span>
            <Input
              className="h-9 pl-6"
              inputMode="decimal"
              placeholder="Sin informar"
              autoComplete="off"
              {...aria("bot-costoEnvio", err.costoEnvio, ["bot-costoEnvio-ayuda"])}
              {...register("negocio.costoEnvio")}
            />
          </div>
          <p id="bot-costoEnvio-ayuda" className="text-xs text-muted-foreground">
            Costo fijo de 0 a 1.000.000. Vacío = el bot no da un costo.
          </p>
          <ErrorCampo id="bot-costoEnvio" error={err.costoEnvio} />
        </div>

        <Controller
          control={control}
          name="negocio.mediosPago"
          render={({ field }) => (
            <fieldset
              aria-describedby={["bot-mediosPago-ayuda", err.mediosPago ? "bot-mediosPago-error" : null].filter(Boolean).join(" ")}
              className="grid gap-2"
            >
              <legend className="text-sm font-medium leading-snug">Medios de pago aceptados</legend>
              <p id="bot-mediosPago-ayuda" className="text-xs text-muted-foreground">
                El bot solo ofrece y acepta estos al tomar un pedido.
              </p>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {MEDIOS_PAGO_BOT.map((m) => {
                  const id = `bot-medio-${m}`;
                  const marcado = field.value.includes(m);
                  return (
                    <div key={m} className="flex items-center gap-2.5 rounded-lg border border-border px-3 py-2">
                      <Checkbox
                        id={id}
                        checked={marcado}
                        onCheckedChange={(v) =>
                          field.onChange(
                            v === true
                              ? MEDIOS_PAGO_BOT.filter((x) => x === m || field.value.includes(x))
                              : field.value.filter((x) => x !== m)
                          )
                        }
                        onBlur={field.onBlur}
                      />
                      <label htmlFor={id} className="flex-1 cursor-pointer text-sm">
                        {ETIQUETAS.mediosPago[m]}
                      </label>
                    </div>
                  );
                })}
              </div>
              <ErrorCampo id="bot-mediosPago" error={err.mediosPago} />
            </fieldset>
          )}
        />

        <TextoLargo
          id="bot-notas"
          label="Notas del negocio"
          placeholder="Ej.: Tenemos opción vegana. No hay estacionamiento."
          ayuda="Información extra que el bot puede usar al responder."
          largo={notas?.length ?? 0}
          max={LIMITES_BOT.notas}
          error={err.notas}
          registro={register("negocio.notas")}
          filas={3}
        />

        <Controller
          control={control}
          name="negocio.promosDestacadas"
          render={({ field }) => (
            <ChipsInput
              id="bot-promosDestacadas"
              label="Promos destacadas"
              descripcion="El bot las menciona cuando venga al caso."
              nombreItem="promo"
              placeholder="Ej.: 2x1 en cafés los martes"
              value={field.value}
              onChange={field.onChange}
              maxItems={LIMITES_BOT.promosDestacadas}
              maxLength={LIMITES_BOT.promo}
              error={err.promosDestacadas}
            />
          )}
        />
      </Seccion>

      {/* Barra de guardado: queda pegada abajo mientras se edita */}
      <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-3 rounded-2xl border border-border bg-card/95 p-4 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground" aria-live="polite" data-testid="estado-guardado">
          {sucio ? (
            <>
              <span className="mr-2 inline-block size-2 rounded-full bg-primary align-middle" aria-hidden="true" />
              Tenés cambios sin guardar. El simulador ya los usa.
            </>
          ) : (
            "Todo guardado."
          )}
        </p>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="lg" onClick={() => form.reset()} disabled={!sucio || guardando}>
            Descartar
          </Button>
          <Button type="submit" size="lg" disabled={!sucio || guardando}>
            {guardando ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Save aria-hidden="true" />}
            {guardando ? "Guardando…" : "Guardar cambios"}
          </Button>
        </div>
      </div>
    </form>
  );
}

function TextoLargo({
  id,
  label,
  placeholder,
  ayuda,
  largo,
  max,
  error,
  registro,
  filas = 2,
}: {
  id: string;
  label: string;
  placeholder?: string;
  ayuda?: string;
  largo: number;
  max: number;
  error?: string;
  registro: ReturnType<UseFormReturn<BotFormValues>["register"]>;
  filas?: number;
}) {
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-sm font-medium leading-snug">
        {label} <span className="font-normal text-muted-foreground">(opcional)</span>
      </label>
      <Textarea
        rows={filas}
        placeholder={placeholder}
        {...aria(id, error, [ayuda ? `${id}-ayuda` : null, `${id}-contador`])}
        {...registro}
      />
      <div className="flex items-start justify-between gap-3">
        {ayuda ? (
          <p id={`${id}-ayuda`} className="text-xs text-muted-foreground">
            {ayuda}
          </p>
        ) : (
          <span />
        )}
        <Contador id={id} largo={largo} max={max} />
      </div>
      <ErrorCampo id={id} error={error} />
    </div>
  );
}
