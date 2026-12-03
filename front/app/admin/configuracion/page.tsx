"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Controller, useForm, useWatch, type Control } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import Link from "next/link";
import { toast } from "sonner";
import { AlertCircle, Copy, Eye, EyeOff, Info, Loader2, Settings } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Campo, ariaCampo } from "@/components/admin/gestion/piezas";
import { CostoEnvioBasico } from "@/components/configuracion/costo-envio-basico";
import { MercadoPagoConexion } from "@/components/configuracion/mercado-pago";
import { configuracionApi } from "@/lib/api/configuracion";
import { getErrorMessage } from "@/lib/api/axios";
import { useLocal } from "@/lib/context/LocalContext";
import { env } from "@/lib/config/env";
import type { MiConfiguracion } from "@/types/local";

// ---------------------------------------------------------------------------
// Validación: los límites salen de `ConfiguracionLocalDTO` del backend.
// Los números viajan como texto en el form; "" = "no cambiar" (el PUT es parcial).
// ---------------------------------------------------------------------------

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const hora = z.string().regex(HORA, "Usá el formato HH:MM");
const horaOpcional = z.string().refine((v) => v === "" || HORA.test(v), "Usá el formato HH:MM");

const enteroOpcional = (min: number, max: number) =>
  z.string().refine((v) => {
    if (v.trim() === "") return true;
    const n = Number(v);
    return Number.isInteger(n) && n >= min && n <= max;
  }, `Usá un número entero de ${min} a ${max}`);

const urlOpcional = z
  .string()
  .max(500, "Máximo 500 caracteres")
  .refine((v) => v.trim() === "" || /^https?:\/\/\S+$/i.test(v.trim()), "Tiene que empezar con http:// o https://");

const texto = (max: number) => z.string().max(max, `Máximo ${max} caracteres`);

const schema = z.object({
  horaApertura: hora,
  horaCierre: hora,
  intervaloMinutosPedidos: enteroOpcional(5, 240),
  maxPedidosPorIntervalo: enteroOpcional(1, 1000),

  permiteTakeAway: z.boolean(),
  permiteDelivery: z.boolean(),
  permiteReservas: z.boolean(),

  horaAperturaReservas: horaOpcional,
  horaCierreReservas: horaOpcional,
  intervaloMinutosReservas: enteroOpcional(5, 240),
  maxReservasPorIntervalo: enteroOpcional(1, 1000),
  duracionReservaMinutos: enteroOpcional(15, 480),
  minutosAnticipacionCancelacion: enteroOpcional(0, 1440),

  resumenDiarioActivo: z.boolean(),
  resumenSemanalActivo: z.boolean(),

  botActivo: z.boolean(),
  waPhoneId: texto(100),
  waAccessToken: texto(500),
  fbPageId: texto(100),
  fbPageAccessToken: texto(500),
  igToken: texto(500),
  igAccountId: texto(100),
  instagramDmActivo: z.boolean(),
  messengerActivo: z.boolean(),

  impresionActiva: z.boolean(),
  urlWebhookImpresora: urlOpcional,
  urlWebhookAsignacionDelivery: urlOpcional,
});

type FormValues = z.infer<typeof schema>;

const hhmm = (v: string | null | undefined, porDefecto = "") => (v ? v.slice(0, 5) : porDefecto);
const num = (v: number | null | undefined) => (v == null ? "" : String(v));

/** Pasa la respuesta del backend al estado del form. Los tokens arrancan vacíos (= no cambiar). */
function aFormulario(c: MiConfiguracion): FormValues {
  return {
    horaApertura: hhmm(c.horaApertura, "20:00"),
    horaCierre: hhmm(c.horaCierre, "23:00"),
    intervaloMinutosPedidos: num(c.intervaloMinutosPedidos),
    maxPedidosPorIntervalo: num(c.maxPedidosPorIntervalo),
    permiteTakeAway: c.permiteTakeAway ?? true,
    permiteDelivery: c.permiteDelivery ?? false,
    permiteReservas: c.permiteReservas ?? false,
    horaAperturaReservas: hhmm(c.horaAperturaReservas),
    horaCierreReservas: hhmm(c.horaCierreReservas),
    intervaloMinutosReservas: num(c.intervaloMinutosReservas),
    maxReservasPorIntervalo: num(c.maxReservasPorIntervalo),
    duracionReservaMinutos: num(c.duracionReservaMinutos),
    minutosAnticipacionCancelacion: num(c.minutosAnticipacionCancelacion),
    resumenDiarioActivo: c.resumenDiarioActivo ?? true,
    resumenSemanalActivo: c.resumenSemanalActivo ?? true,
    botActivo: c.botActivo ?? true,
    waPhoneId: c.waPhoneId ?? "",
    waAccessToken: "",
    fbPageId: c.fbPageId ?? "",
    fbPageAccessToken: "",
    igToken: "",
    igAccountId: c.igAccountId ?? "",
    instagramDmActivo: c.instagramDmActivo ?? false,
    messengerActivo: c.messengerActivo ?? false,
    impresionActiva: c.impresionActiva ?? false,
    urlWebhookImpresora: c.urlWebhookImpresora ?? "",
    urlWebhookAsignacionDelivery: c.urlWebhookAsignacionDelivery ?? "",
  };
}

/** Arma el PUT parcial: horas con segundos, números vacíos y tokens vacíos no se mandan. */
function aPayload(v: FormValues): Partial<MiConfiguracion> {
  const conSegundos = (h: string) => (h ? `${h}:00` : undefined);
  const entero = (s: string) => (s.trim() === "" ? undefined : Number(s));
  const token = (s: string) => (s.trim() === "" ? undefined : s.trim());
  return {
    horaApertura: conSegundos(v.horaApertura),
    horaCierre: conSegundos(v.horaCierre),
    intervaloMinutosPedidos: entero(v.intervaloMinutosPedidos),
    maxPedidosPorIntervalo: entero(v.maxPedidosPorIntervalo),
    permiteTakeAway: v.permiteTakeAway,
    permiteDelivery: v.permiteDelivery,
    permiteReservas: v.permiteReservas,
    horaAperturaReservas: conSegundos(v.horaAperturaReservas),
    horaCierreReservas: conSegundos(v.horaCierreReservas),
    intervaloMinutosReservas: entero(v.intervaloMinutosReservas),
    maxReservasPorIntervalo: entero(v.maxReservasPorIntervalo),
    duracionReservaMinutos: entero(v.duracionReservaMinutos),
    minutosAnticipacionCancelacion: entero(v.minutosAnticipacionCancelacion),
    resumenDiarioActivo: v.resumenDiarioActivo,
    resumenSemanalActivo: v.resumenSemanalActivo,
    botActivo: v.botActivo,
    waPhoneId: v.waPhoneId.trim(),
    fbPageId: v.fbPageId.trim(),
    igAccountId: v.igAccountId.trim(),
    instagramDmActivo: v.instagramDmActivo,
    messengerActivo: v.messengerActivo,
    impresionActiva: v.impresionActiva,
    urlWebhookImpresora: v.urlWebhookImpresora.trim(),
    urlWebhookAsignacionDelivery: v.urlWebhookAsignacionDelivery.trim(),
    waAccessToken: token(v.waAccessToken),
    fbPageAccessToken: token(v.fbPageAccessToken),
    igToken: token(v.igToken),
  };
}

const VACIO: FormValues = aFormulario({});

export default function ConfiguracionPage() {
  const { telefonoLocal, hasFeature } = useLocal();
  const conReservas = hasFeature("SISTEMA_RESERVAS");
  const conBot = hasFeature("BOT_WHATSAPP");
  const conReportes = hasFeature("REPORTES_AVANZADOS");

  const [config, setConfig] = useState<MiConfiguracion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verTokens, setVerTokens] = useState(false);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: VACIO });
  const { errors, isDirty, isSubmitting } = form.formState;
  // el costo de envío solo tiene sentido si el local hace delivery (sigue al interruptor en vivo)
  const conDelivery = useWatch({ control: form.control, name: "permiteDelivery" });

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const c = await configuracionApi.get();
      setConfig(c);
      form.reset(aFormulario(c));
    } catch (e) {
      setError(getErrorMessage(e) || "No se pudo cargar la configuración");
    } finally {
      setCargando(false);
    }
  }, [form]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Callback URL de cada canal para pegar en la app de Meta (una por objeto: whatsapp, page, instagram).
  const webhookUrls = useMemo(() => {
    if (!telefonoLocal) return { whatsapp: "", messenger: "", instagram: "" };
    const base = env.apiUrl.replace(/\/api\/?$/, "");
    const url = (canal: string) => `${base}/api/webhooks/meta/${canal}/${telefonoLocal}`;
    return { whatsapp: url("whatsapp"), messenger: url("messenger"), instagram: url("instagram") };
  }, [telefonoLocal]);
  const webhookUrl = webhookUrls.whatsapp;
  // Mercado Pago (ADR-021): la notification_url que llevan los links de pago del local.
  const webhookMercadoPago = telefonoLocal
    ? `${env.apiUrl.replace(/\/api\/?$/, "")}/api/webhooks/mercadopago/${telefonoLocal}`
    : "";

  const copiar = async (valor: string) => {
    try {
      await navigator.clipboard.writeText(valor);
      toast.success("Copiado al portapapeles");
    } catch {
      toast.error("No se pudo copiar");
    }
  };

  const guardar = form.handleSubmit(async (v) => {
    try {
      const actualizada = await configuracionApi.update(aPayload(v));
      setConfig(actualizada);
      form.reset(aFormulario(actualizada));
      toast.success("Configuración guardada");
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo guardar la configuración");
    }
  });

  const encabezado = (
    <SectionHeader
      eyebrow="Local"
      title="Configuración"
      icon={Settings}
      description="Horarios, modalidades, reservas, el bot, la conexión con Meta, Mercado Pago y los emails."
    />
  );

  if (error) {
    return (
      <div>
        {encabezado}
        <div className="flex flex-col items-center gap-4 rounded-xl border border-border px-6 py-12 text-center">
          <AlertCircle className="size-8 text-destructive" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">No se pudo cargar la configuración</p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          </div>
          <Button onClick={cargar}>Reintentar</Button>
        </div>
      </div>
    );
  }

  if (cargando) {
    return (
      <div>
        {encabezado}
        <div className="flex max-w-3xl flex-col gap-4" role="status" aria-label="Cargando la configuración">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-44 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const tipoToken = verTokens ? "text" : "password";
  const ayudaToken = (configurado?: boolean) =>
    configurado ? "Ya hay un token guardado. Dejalo vacío para no cambiarlo." : "Todavía no hay token cargado.";
  const placeholderToken = (configurado?: boolean) => (configurado ? "•••••••••••• (guardado)" : undefined);

  const botonVerTokens = (
    <Button
      type="button"
      variant="outline"
      size="sm"
      onClick={() => setVerTokens((v) => !v)}
      aria-pressed={verTokens}
    >
      {verTokens ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      {verTokens ? "Ocultar tokens" : "Ver tokens"}
    </Button>
  );

  return (
    <div>
      {encabezado}

      <form onSubmit={guardar} noValidate className="flex max-w-3xl flex-col gap-5">
        <Seccion titulo="Horarios de atención" descripcion="En qué horario el local toma pedidos.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo id="cfg-apertura" label="Abre" error={errors.horaApertura?.message}>
              <Input type="time" {...ariaCampo("cfg-apertura", errors.horaApertura?.message)} {...form.register("horaApertura")} />
            </Campo>
            <Campo id="cfg-cierre" label="Cierra" error={errors.horaCierre?.message}>
              <Input type="time" {...ariaCampo("cfg-cierre", errors.horaCierre?.message)} {...form.register("horaCierre")} />
            </Campo>
            <Campo
              id="cfg-intervalo-pedidos"
              label="Franja de pedidos (minutos)"
              descripcion="Entre 5 y 240."
              error={errors.intervaloMinutosPedidos?.message}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={5}
                max={240}
                {...ariaCampo("cfg-intervalo-pedidos", errors.intervaloMinutosPedidos?.message, true)}
                {...form.register("intervaloMinutosPedidos")}
              />
            </Campo>
            <Campo
              id="cfg-max-pedidos"
              label="Pedidos por franja"
              descripcion="Tope de pedidos que la cocina acepta en cada franja (1 a 1000)."
              error={errors.maxPedidosPorIntervalo?.message}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={1000}
                {...ariaCampo("cfg-max-pedidos", errors.maxPedidosPorIntervalo?.message, true)}
                {...form.register("maxPedidosPorIntervalo")}
              />
            </Campo>
          </div>
        </Seccion>

        <Seccion titulo="Modalidades" descripcion="Cómo puede pedir el cliente.">
          <Interruptor control={form.control} name="permiteTakeAway" id="cfg-takeaway" label="Retiro en el local" />
          <Interruptor control={form.control} name="permiteDelivery" id="cfg-delivery" label="Delivery" />
          {conBot && conDelivery ? (
            <p className="-mt-2 text-sm text-muted-foreground">
              El costo de envío se configura en{" "}
              <Link href="/admin/bot" className="font-medium text-foreground underline underline-offset-4">
                Bot
              </Link>
              .
            </p>
          ) : null}
          <Interruptor
            control={form.control}
            name="permiteReservas"
            id="cfg-reservas"
            label={conReservas ? "Reservas de mesa" : "Reservas de mesa (requiere plan Estándar o superior)"}
            disabled={!conReservas}
          />
        </Seccion>

        {/* Sin bot no hay página del bot para editarlo: el costo de envío se carga acá (se guarda aparte). */}
        {!conBot && conDelivery ? (
          <Seccion
            titulo="Envío"
            descripcion="Lo que se cobra por el delivery. Se guarda con su propio botón, aparte del resto de la configuración."
          >
            <CostoEnvioBasico />
          </Seccion>
        ) : null}

        <Seccion
          titulo="Reservas"
          descripcion={
            conReservas
              ? "Horario y capacidad de las franjas de reserva."
              : "Disponible desde el plan Estándar."
          }
        >
          <fieldset disabled={!conReservas} className="grid gap-4 disabled:opacity-60 sm:grid-cols-2">
            <legend className="sr-only">Franjas de reserva</legend>
            <Campo id="cfg-reservas-desde" label="Primera franja" error={errors.horaAperturaReservas?.message}>
              <Input
                type="time"
                {...ariaCampo("cfg-reservas-desde", errors.horaAperturaReservas?.message)}
                {...form.register("horaAperturaReservas")}
              />
            </Campo>
            <Campo id="cfg-reservas-hasta" label="Última franja" error={errors.horaCierreReservas?.message}>
              <Input
                type="time"
                {...ariaCampo("cfg-reservas-hasta", errors.horaCierreReservas?.message)}
                {...form.register("horaCierreReservas")}
              />
            </Campo>
            <Campo
              id="cfg-intervalo-reservas"
              label="Intervalo entre turnos (minutos)"
              descripcion="Cada cuánto empieza un turno de reserva (5 a 240)."
              error={errors.intervaloMinutosReservas?.message}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={5}
                max={240}
                {...ariaCampo("cfg-intervalo-reservas", errors.intervaloMinutosReservas?.message, true)}
                {...form.register("intervaloMinutosReservas")}
              />
            </Campo>
            <Campo
              id="cfg-max-reservas"
              label="Mesas por franja"
              descripcion="Tope de reservas por franja (1 a 1000)."
              error={errors.maxReservasPorIntervalo?.message}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={1000}
                {...ariaCampo("cfg-max-reservas", errors.maxReservasPorIntervalo?.message, true)}
                {...form.register("maxReservasPorIntervalo")}
              />
            </Campo>
            <Campo
              id="cfg-duracion-reserva"
              label="Duración de cada reserva (minutos)"
              descripcion="Cuánto tiempo queda ocupada la mesa (15 a 480). Solo se controla que el turno empiece dentro del horario: puede terminar después."
              error={errors.duracionReservaMinutos?.message}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={15}
                max={480}
                {...ariaCampo("cfg-duracion-reserva", errors.duracionReservaMinutos?.message, true)}
                {...form.register("duracionReservaMinutos")}
              />
            </Campo>
            <Campo
              id="cfg-anticipacion"
              label="Aviso mínimo para cancelar (minutos)"
              descripcion="Hasta cuántos minutos antes el cliente puede cancelar (0 a 1440)."
              error={errors.minutosAnticipacionCancelacion?.message}
            >
              <Input
                type="number"
                inputMode="numeric"
                min={0}
                max={1440}
                {...ariaCampo("cfg-anticipacion", errors.minutosAnticipacionCancelacion?.message, true)}
                {...form.register("minutosAnticipacionCancelacion")}
              />
            </Campo>
          </fieldset>
        </Seccion>

        <Seccion
          titulo="WhatsApp (Meta)"
          descripcion="El interruptor del bot y las credenciales del número de WhatsApp Business con el que responde."
          acciones={botonVerTokens}
        >
          {!conBot ? (
            <Aviso>
              El bot (WhatsApp, Instagram y Messenger) está disponible desde el plan Estándar. Podés cargar las credenciales igual,
              pero el bot no va a responder hasta activar el plan.
            </Aviso>
          ) : null}
          <Interruptor
            control={form.control}
            name="botActivo"
            id="cfg-bot-activo"
            label="Bot activo"
            descripcion="Apagalo para pausar las respuestas automáticas sin perder la configuración."
          />
          <Campo
            id="cfg-wa-phone"
            label="Phone Number ID"
            descripcion="El ID del número, no el número en sí. Lo da Meta en la app de WhatsApp Business."
            error={errors.waPhoneId?.message}
          >
            <Input
              autoComplete="off"
              {...ariaCampo("cfg-wa-phone", errors.waPhoneId?.message, true)}
              {...form.register("waPhoneId")}
            />
          </Campo>
          <Campo
            id="cfg-wa-token"
            label="Access token"
            descripcion={ayudaToken(config?.waConfigurado)}
            error={errors.waAccessToken?.message}
          >
            <Input
              type={tipoToken}
              autoComplete="off"
              placeholder={placeholderToken(config?.waConfigurado)}
              {...ariaCampo("cfg-wa-token", errors.waAccessToken?.message, true)}
              {...form.register("waAccessToken")}
            />
          </Campo>

          <div className="rounded-lg border border-border bg-muted/50 p-4">
            <p className="text-sm font-semibold text-foreground">Para configurar el webhook en Meta</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Pegá esta URL como <em>Callback URL</em> del webhook de WhatsApp en tu app de Meta, y usá el verify token
              que configuraste en el servidor (<code>META_WEBHOOK_VERIFY_TOKEN</code>).
            </p>
            <div className="mt-3 flex items-center gap-2">
              <Input
                readOnly
                value={webhookUrl}
                aria-label="Callback URL del webhook"
                className="font-mono text-[13px]"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => copiar(webhookUrl)}
                aria-label="Copiar URL del webhook"
              >
                <Copy aria-hidden="true" />
              </Button>
            </div>
          </div>
        </Seccion>

        <Seccion
          titulo="Canales: Instagram y Messenger"
          descripcion="El bot toma pedidos también por mensaje directo de Instagram y por Messenger, igual que por WhatsApp. Con los mismos datos responde los comentarios de tus publicaciones."
          acciones={botonVerTokens}
        >
          {!conBot ? (
            <Aviso>
              Instagram Direct y Messenger usan el mismo plan que el bot de WhatsApp (desde Estándar). Podés dejar todo
              cargado: el bot empieza a responder cuando actives el plan.
            </Aviso>
          ) : null}
          <div className="rounded-lg border border-border bg-muted/50 p-4 text-sm text-muted-foreground">
            <p className="font-semibold text-foreground">Cómo conectarlos</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Pasá tu cuenta de Instagram a profesional y vinculala con la página de Facebook del local.</li>
              <li>
                En tu app de Meta sumá Messenger e Instagram, y generá un token de la página con los permisos{" "}
                <code>pages_messaging</code> e <code>instagram_manage_messages</code>.
              </li>
              <li>
                Pegá cada Callback URL de abajo en su webhook (objeto <em>Page</em> para Messenger e <em>Instagram</em>{" "}
                para Instagram), con el mismo verify token que WhatsApp, y suscribí el campo <code>messages</code>.
              </li>
              <li>Cargá los datos acá y prendé cada canal.</li>
            </ol>
          </div>
          <Interruptor
            control={form.control}
            name="messengerActivo"
            id="cfg-messenger-activo"
            label="Bot en Messenger"
            descripcion="Responde los mensajes privados a la página de Facebook."
          />
          <Interruptor
            control={form.control}
            name="instagramDmActivo"
            id="cfg-instagram-activo"
            label="Bot en Instagram Direct"
            descripcion="Responde los mensajes directos a la cuenta de Instagram."
          />
          <Campo
            id="cfg-fb-page"
            label="ID de la página de Facebook"
            descripcion="Está en la página, en Información › Transparencia de la página, o en el panel de la app de Meta."
            error={errors.fbPageId?.message}
          >
            <Input
              autoComplete="off"
              {...ariaCampo("cfg-fb-page", errors.fbPageId?.message, true)}
              {...form.register("fbPageId")}
            />
          </Campo>
          <Campo
            id="cfg-fb-token"
            label="Token de la página"
            descripcion={ayudaToken(config?.fbConfigurado)}
            error={errors.fbPageAccessToken?.message}
          >
            <Input
              type={tipoToken}
              autoComplete="off"
              placeholder={placeholderToken(config?.fbConfigurado)}
              {...ariaCampo("cfg-fb-token", errors.fbPageAccessToken?.message, true)}
              {...form.register("fbPageAccessToken")}
            />
          </Campo>
          <Campo
            id="cfg-ig-account"
            label="ID de la cuenta de Instagram"
            descripcion="El ID de la cuenta profesional (no el @usuario). Lo ves en la app de Meta, en Instagram › Configuración de la API."
            error={errors.igAccountId?.message}
          >
            <Input
              autoComplete="off"
              {...ariaCampo("cfg-ig-account", errors.igAccountId?.message, true)}
              {...form.register("igAccountId")}
            />
          </Campo>
          <Campo
            id="cfg-ig-token"
            label="Token de Instagram (comentarios)"
            descripcion={ayudaToken(config?.igConfigurado)}
            error={errors.igToken?.message}
          >
            <Input
              type={tipoToken}
              autoComplete="off"
              placeholder={placeholderToken(config?.igConfigurado)}
              {...ariaCampo("cfg-ig-token", errors.igToken?.message, true)}
              {...form.register("igToken")}
            />
          </Campo>

          <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/50 p-4">
            <p className="text-sm font-semibold text-foreground">Callback URLs de Instagram y Messenger</p>
            <UrlCallback
              id="cfg-url-messenger"
              etiqueta="Messenger (objeto Page)"
              valor={webhookUrls.messenger}
              onCopiar={copiar}
            />
            <UrlCallback
              id="cfg-url-instagram"
              etiqueta="Instagram"
              valor={webhookUrls.instagram}
              onCopiar={copiar}
            />
          </div>
        </Seccion>

        <Seccion
          titulo="Mercado Pago"
          descripcion="Cobrá los pedidos del chat con un link de pago. La plata va directo a tu cuenta de Mercado Pago: Platto no la toca."
        >
          {!conBot ? (
            <Aviso>
              El link de pago lo manda el bot, disponible desde el plan Estándar. Podés conectar la cuenta igual: se usa
              cuando actives el plan.
            </Aviso>
          ) : null}
          <MercadoPagoConexion webhookUrl={webhookMercadoPago} onCopiar={copiar} />
        </Seccion>

        <Seccion titulo="Impresión y notificaciones" descripcion="Integración con impresora de comandas y reparto.">
          <Interruptor
            control={form.control}
            name="impresionActiva"
            id="cfg-impresion"
            label="Impresión automática de comandas"
          />
          <Campo id="cfg-wh-impresora" label="Webhook de impresora" error={errors.urlWebhookImpresora?.message}>
            <Input
              type="url"
              placeholder="https://…"
              {...ariaCampo("cfg-wh-impresora", errors.urlWebhookImpresora?.message)}
              {...form.register("urlWebhookImpresora")}
            />
          </Campo>
          <Aviso>
            Los avisos al cliente (pedido listo, en camino…) ya no salen por un webhook: se mandan por el mismo canal en
            el que pidió y se configuran en{" "}
            <Link href="/admin/estados" className="font-medium text-foreground underline underline-offset-4">
              Estados de pedidos
            </Link>
            .
          </Aviso>
          {/* Ojo: la etiqueta no dice "delivery" para no chocar con el interruptor de Modalidades. */}
          <Campo
            id="cfg-wh-repartidores"
            label="Webhook para asignar repartidores"
            error={errors.urlWebhookAsignacionDelivery?.message}
          >
            <Input
              type="url"
              placeholder="https://…"
              {...ariaCampo("cfg-wh-repartidores", errors.urlWebhookAsignacionDelivery?.message)}
              {...form.register("urlWebhookAsignacionDelivery")}
            />
          </Campo>
        </Seccion>

        <Seccion
          titulo="Emails"
          descripcion="Resúmenes de ventas que llegan al email del local y a los administradores, a las 8 de la mañana."
        >
          <Interruptor
            control={form.control}
            name="resumenDiarioActivo"
            id="cfg-resumen-diario"
            label="Resumen diario"
            descripcion="Pedidos, ingresos, lo más vendido y el stock bajo del día anterior. Si ese día no hubo pedidos, no se manda."
          />
          <Interruptor
            control={form.control}
            name="resumenSemanalActivo"
            id="cfg-resumen-semanal"
            label="Resumen semanal"
            descripcion={
              conReportes
                ? "Los lunes, con los números de la semana anterior."
                : "Los lunes, con los números de la semana anterior. Llega solo con el plan Premium."
            }
          />
        </Seccion>

        {/* Barra de guardado, pegada al pie de la hoja mientras se scrollea. */}
        <div className="sticky bottom-0 z-10 -mx-4 flex justify-end gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-8 sm:px-8">
          <Button
            type="button"
            variant="ghost"
            disabled={!isDirty || isSubmitting}
            onClick={() => form.reset()}
          >
            Descartar
          </Button>
          <Button type="submit" disabled={!isDirty || isSubmitting}>
            {isSubmitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
            Guardar cambios
          </Button>
        </div>
      </form>
    </div>
  );
}

function Seccion({
  titulo,
  descripcion,
  acciones,
  children,
}: {
  titulo: string;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-border p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">{titulo}</h2>
          {descripcion ? <p className="mt-1 text-sm text-muted-foreground">{descripcion}</p> : null}
        </div>
        {acciones}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </section>
  );
}

type CampoBooleano =
  | "permiteTakeAway"
  | "permiteDelivery"
  | "permiteReservas"
  | "botActivo"
  | "impresionActiva"
  | "resumenDiarioActivo"
  | "resumenSemanalActivo"
  | "instagramDmActivo"
  | "messengerActivo";

/** Switch con etiqueta asociada (`getByLabel` lo encuentra y el lector anuncia el estado). */
function Interruptor({
  control,
  name,
  id,
  label,
  descripcion,
  disabled,
}: {
  control: Control<FormValues>;
  name: CampoBooleano;
  id: string;
  label: string;
  descripcion?: string;
  disabled?: boolean;
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <Label htmlFor={id} className={disabled ? "text-muted-foreground" : undefined}>
              {label}
            </Label>
            {descripcion ? (
              <p id={`${id}-ayuda`} className="mt-1 text-sm text-muted-foreground">
                {descripcion}
              </p>
            ) : null}
          </div>
          <Switch
            id={id}
            checked={field.value}
            onCheckedChange={field.onChange}
            onBlur={field.onBlur}
            ref={field.ref}
            disabled={disabled}
            aria-describedby={descripcion ? `${id}-ayuda` : undefined}
          />
        </div>
      )}
    />
  );
}

/** Callback URL de solo lectura con botón para copiarla. */
function UrlCallback({
  id,
  etiqueta,
  valor,
  onCopiar,
}: {
  id: string;
  etiqueta: string;
  valor: string;
  onCopiar: (valor: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {etiqueta}
      </Label>
      <div className="flex items-center gap-2">
        <Input id={id} readOnly value={valor} className="font-mono text-[13px]" />
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onCopiar(valor)}
          aria-label={`Copiar la Callback URL de ${etiqueta}`}
        >
          <Copy aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

function Aviso({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/60 px-4 py-3 text-sm text-foreground">
      <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}
