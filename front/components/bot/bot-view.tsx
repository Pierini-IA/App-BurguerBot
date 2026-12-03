"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm, useFormState, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { AlertTriangle, Bot } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Bone } from "@/components/ui/bone";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useLocal } from "@/lib/context/LocalContext";
import { getErrorMessage } from "@/lib/api/axios";
import { botApi, erroresDeValidacion, esCancelacion } from "@/lib/api/bot";
import type { PersonalizacionBot, PlantillaBot } from "@/types/bot";
import {
  CAMPOS_VOZ_PLANTILLA,
  aDTO,
  aFormulario,
  botSchema,
  campoDeRuta,
  plantillaQueCoincide,
  type BotFormValues,
} from "./bot-form";
import { BotEditor, EDITOR_CARD } from "./bot-editor";
import { BotSimulador } from "./bot-simulador";
import { BotActivoSwitch } from "./bot-activo-switch";
import { PlanSinBot } from "./plan-sin-bot";

type Carga =
  | { estado: "cargando" }
  | { estado: "error"; mensaje: string }
  | { estado: "ok"; personalizacion: PersonalizacionBot; plantillas: PlantillaBot[] };

/**
 * Admin → Bot (capa L10, ADR-010): editor de la personalización a la izquierda y simulador
 * a la derecha (apilados en móvil). El simulador usa el borrador sin guardar. Sin la feature
 * `BOT_WHATSAPP`, solo el upsell (ADR-015).
 */
export function BotView() {
  const { hasFeature, miLocal, planSuscripcion } = useLocal();
  // ADR-015: sin BOT_WHATSAPP la página queda bloqueada con el upsell (no solo oculta en el
  // sidebar). El backend sigue dejando leer y guardar la personalización con cualquier plan.
  const sinBot = !hasFeature("BOT_WHATSAPP");

  if (sinBot) {
    return (
      <>
        <SectionHeader
          eyebrow="WhatsApp"
          title="Bot"
          icon={Bot}
          description="El bot atiende a tus clientes por WhatsApp, Instagram y Messenger con la voz de tu local: toma pedidos, reservas y responde consultas."
        />
        <section aria-labelledby="bot-upsell-titulo" className={EDITOR_CARD}>
          <h2 id="bot-upsell-titulo" className="sr-only">
            Bot no incluido en el plan
          </h2>
          <PlanSinBot
            planActual={miLocal?.planNombre ?? planSuscripcion}
            titulo="El bot no está incluido en tu plan"
            testId="bot-upsell"
            puedeEditar={false}
          />
        </section>
      </>
    );
  }

  return <BotConFeature />;
}

function BotConFeature() {
  const [carga, setCarga] = useState<Carga>({ estado: "cargando" });
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    Promise.all([botApi.get({ signal: ctrl.signal }), botApi.plantillas({ signal: ctrl.signal })])
      .then(([personalizacion, plantillas]) => setCarga({ estado: "ok", personalizacion, plantillas }))
      .catch((e) => {
        if (!esCancelacion(e)) {
          setCarga({ estado: "error", mensaje: getErrorMessage(e) || "No se pudo cargar la personalización del bot." });
        }
      });
    return () => ctrl.abort();
  }, [recarga]);

  const reintentar = () => {
    setCarga({ estado: "cargando" });
    setRecarga((n) => n + 1);
  };

  return (
    <>
      <SectionHeader
        eyebrow="WhatsApp"
        title="Bot"
        icon={Bot}
        description="Definí cómo habla el bot y qué datos del negocio puede dar. Probá cada cambio en el simulador antes de guardarlo."
        actions={<BotActivoSwitch />}
      />

      {carga.estado === "cargando" ? (
        <BotSkeleton />
      ) : carga.estado === "error" ? (
        <div role="alert" className={`${EDITOR_CARD} flex flex-col items-center gap-3 py-12 text-center`}>
          <AlertTriangle className="size-8 text-destructive" strokeWidth={1.6} aria-hidden="true" />
          <h2 className="text-lg font-semibold">No se pudo cargar el bot</h2>
          <p className="max-w-md text-sm text-muted-foreground">{carga.mensaje}</p>
          <Button onClick={reintentar}>Reintentar</Button>
        </div>
      ) : (
        <BotContenido inicial={carga.personalizacion} plantillas={carga.plantillas} />
      )}
    </>
  );
}

function BotContenido({ inicial, plantillas }: { inicial: PersonalizacionBot; plantillas: PlantillaBot[] }) {
  // Sin el compilador de React acá (ver BotEditor): después de `form.reset` los campos tienen
  // que volver a registrarse en cada render.
  "use no memo";
  const { hasFeature, miLocal, planSuscripcion } = useLocal();
  const form = useForm<BotFormValues>({
    resolver: zodResolver(botSchema),
    defaultValues: aFormulario(inicial),
  });
  const [guardando, setGuardando] = useState(false);
  const [pendiente, setPendiente] = useState<PlantillaBot | null>(null);

  const voz = useWatch({ control: form.control, name: "voz" });
  const plantillaActual = plantillaQueCoincide(voz, plantillas);
  // `useFormState` y no `form.formState`: con el compilador de React, leer el proxy quedaba
  // memorizado y después de guardar una vez los cambios nuevos no volvían a marcar el formulario.
  const { isDirty: sucio } = useFormState({ control: form.control });

  // avisar si se cierra la pestaña con cambios sin guardar
  useEffect(() => {
    if (!sucio) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [sucio]);

  /** Marca en el editor los errores del backend; devuelve los que no corresponden a un campo. */
  const aplicarErrores = useCallback(
    (errores: Record<string, string>): string[] => {
      const sueltos: string[] = [];
      let primero = true;
      for (const [ruta, mensaje] of Object.entries(errores)) {
        const campo = campoDeRuta(ruta);
        if (campo) {
          form.setError(campo, { type: "server", message: mensaje }, { shouldFocus: primero });
          primero = false;
        } else if (!ruta.startsWith("mensajes")) {
          sueltos.push(mensaje);
        }
      }
      return sueltos;
    },
    [form]
  );

  const aplicarPlantilla = (p: PlantillaBot) => {
    const opts = { shouldDirty: true, shouldValidate: true } as const;
    form.setValue("voz.tono", p.voz.tono, opts);
    form.setValue("voz.registro", p.voz.registro, opts);
    form.setValue("voz.emojis", p.voz.emojis, opts);
    form.setValue("voz.largoRespuesta", p.voz.largoRespuesta, opts);
    form.setValue("voz.estiloCierre", p.voz.estiloCierre, opts);
    toast.success(`Plantilla «${p.nombre}» aplicada`, {
      description: "Probala en el simulador y guardá los cambios para que el bot la use.",
    });
  };

  const pedirPlantilla = (p: PlantillaBot) => {
    if (p.id === plantillaActual) {
      toast.info(`La plantilla «${p.nombre}» ya está en uso`);
      return;
    }
    const vozEditada = CAMPOS_VOZ_PLANTILLA.some((c) => form.getFieldState(`voz.${c}`).isDirty);
    // pisa algo que el usuario tocó o una voz a medida: confirmar antes
    if (vozEditada || plantillaActual === null) {
      setPendiente(p);
      return;
    }
    aplicarPlantilla(p);
  };

  const guardar = form.handleSubmit(
    async (valores) => {
      setGuardando(true);
      try {
        const guardada = await botApi.guardar(aDTO(valores, plantillas));
        form.reset(aFormulario(guardada));
        toast.success("Personalización guardada", { description: "El bot ya responde con estos cambios." });
      } catch (e) {
        const errores = erroresDeValidacion(e);
        if (errores) {
          const sueltos = aplicarErrores(errores);
          toast.error("Revisá los campos marcados", {
            description: sueltos.length ? sueltos.join(" ") : undefined,
          });
        } else {
          toast.error(getErrorMessage(e) || "No se pudo guardar la personalización");
        }
      } finally {
        setGuardando(false);
      }
    },
    () => {
      toast.error("Revisá los campos marcados antes de guardar");
    }
  );

  const obtenerBorrador = useCallback(async () => {
    const ok = await form.trigger();
    return ok ? aDTO(form.getValues(), plantillas) : null;
  }, [form, plantillas]);

  const onErroresBorrador = useCallback(
    (errores: Record<string, string>) => {
      aplicarErrores(errores);
    },
    [aplicarErrores]
  );

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <BotEditor
        form={form}
        plantillas={plantillas}
        plantillaActual={plantillaActual}
        onAplicarPlantilla={pedirPlantilla}
        onSubmit={guardar}
        guardando={guardando}
      />

      <div className="lg:sticky lg:top-4">
        <BotSimulador
          obtenerBorrador={obtenerBorrador}
          onErroresBorrador={onErroresBorrador}
          sinFeature={!hasFeature("BOT_WHATSAPP")}
          planActual={miLocal?.planNombre ?? planSuscripcion}
        />
      </div>

      <AlertDialog open={!!pendiente} onOpenChange={(abierto) => !abierto && setPendiente(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Aplicar la plantilla «{pendiente?.nombre}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Reemplaza el tono, el trato, los emojis, el largo de las respuestas y el cierre que tenés ahora. El nombre
              del bot, los mensajes y los datos del negocio no cambian. Hasta que guardes, podés descartar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendiente) aplicarPlantilla(pendiente);
                setPendiente(null);
              }}
            >
              Aplicar plantilla
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function BotSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      <span className="sr-only">Cargando…</span>
      <div className="grid gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <Bone className="h-4 w-40" />
            <Bone className="mt-2 h-3 w-72 max-w-full" />
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Bone className="h-16 w-full" />
              <Bone className="h-16 w-full" />
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <Bone className="h-4 w-28" />
        <Bone className="mt-2 h-3 w-60 max-w-full" />
        <Bone className="mt-5 h-[26rem] w-full rounded-xl" />
      </div>
    </div>
  );
}
