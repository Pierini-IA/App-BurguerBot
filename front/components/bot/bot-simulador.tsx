"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Bot, Lock, MessageCircleMore, RotateCcw, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { getErrorMessage } from "@/lib/api/axios";
import { botApi, erroresDeValidacion, esCancelacion, esPlanSinBot } from "@/lib/api/bot";
import {
  LIMITES_BOT,
  type AccionSimulada,
  type PersonalizacionBot,
  type RolMensajeSimulacion,
} from "@/types/bot";
import { AccionCard } from "./accion-card";
import { EDITOR_CARD } from "./bot-editor";

interface Turno {
  id: number;
  rol: RolMensajeSimulacion;
  texto: string;
  acciones?: AccionSimulada[];
}

const SUGERENCIAS = ["Hola, ¿qué tienen?", "Quiero dos hamburguesas para delivery", "¿Hasta qué hora abren?"];

/**
 * Simulador tipo chat (ADR-010): manda el borrador del editor **sin guardar** y el historial
 * completo en cada turno. Nada se persiste ni se envía a WhatsApp; las acciones de escritura
 * vuelven marcadas como simuladas. El backend acepta hasta 15 mensajes por request.
 */
export function BotSimulador({
  obtenerBorrador,
  onErroresBorrador,
  sinFeature,
  planActual,
}: {
  /** Valida el editor y devuelve el borrador, o `null` si tiene errores. */
  obtenerBorrador: () => Promise<PersonalizacionBot | null>;
  /** Errores de validación del borrador que devolvió el backend (rutas `personalizacion.*`). */
  onErroresBorrador: (errores: Record<string, string>) => void;
  /** El plan no incluye BOT_WHATSAPP (se muestra el upsell sin llamar al backend). */
  sinFeature: boolean;
  planActual?: string | null;
}) {
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sinPlan, setSinPlan] = useState(false);
  const [limite, setLimite] = useState<number>(LIMITES_BOT.mensajesSimulacion);
  const [anuncio, setAnuncio] = useState("");

  const ctrlRef = useRef<AbortController | null>(null);
  const sesionRef = useRef(0);
  const idRef = useRef(0);
  const listaRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // cancelar el request en vuelo al desmontar
  useEffect(() => () => ctrlRef.current?.abort(), []);

  // seguir el final de la conversación
  useEffect(() => {
    const el = listaRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turnos, enviando]);

  const usados = Math.min(turnos.length, limite);
  const agotado = turnos.length + 1 > limite;
  const largo = texto.length;
  const pasado = largo > LIMITES_BOT.textoMensaje;

  const enviar = async (contenido: string) => {
    const limpio = contenido.trim();
    if (!limpio || enviando) return;
    if (limpio.length > LIMITES_BOT.textoMensaje) {
      setError(`El mensaje puede tener hasta ${LIMITES_BOT.textoMensaje} caracteres.`);
      return;
    }
    if (agotado) return;

    setError(null);
    const borrador = await obtenerBorrador();
    if (!borrador) {
      setError("El editor tiene errores. Corregilos para poder simular con el borrador.");
      return;
    }

    const previos = turnos;
    const cliente: Turno = { id: ++idRef.current, rol: "CLIENTE", texto: limpio };
    const historial = [...previos, cliente];
    const sesion = sesionRef.current;
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;

    setTurnos(historial);
    setTexto("");
    setEnviando(true);
    setAnuncio("El bot está escribiendo…");

    try {
      const res = await botApi.simular(
        { personalizacion: borrador, mensajes: historial.map(({ rol, texto: t }) => ({ rol, texto: t })) },
        { signal: ctrl.signal }
      );
      if (sesion !== sesionRef.current) return;
      setTurnos((h) => [...h, { id: ++idRef.current, rol: "BOT", texto: res.respuesta, acciones: res.acciones }]);
      if (res.limiteMensajes > 0) setLimite(res.limiteMensajes);
      const nAcciones = res.acciones.filter((a) => a.simulada).length;
      setAnuncio(
        `El bot respondió: ${res.respuesta}${nAcciones > 0 ? `. ${nAcciones === 1 ? "Hizo una acción simulada" : `Hizo ${nAcciones} acciones simuladas`}.` : ""}`
      );
    } catch (e) {
      if (esCancelacion(e) || sesion !== sesionRef.current) return;
      // el mensaje no llegó a procesarse: vuelve al input para reintentar
      setTurnos(previos);
      setTexto(limpio);
      if (esPlanSinBot(e)) {
        setSinPlan(true);
        setAnuncio("");
        return;
      }
      const errores = erroresDeValidacion(e);
      if (errores) {
        onErroresBorrador(errores);
        const delHistorial = Object.entries(errores).find(([ruta]) => ruta.startsWith("mensajes"));
        setError(
          delHistorial
            ? `No se pudo simular: ${delHistorial[1]}`
            : "El borrador tiene datos que el servidor no acepta. Revisá los campos marcados en el editor."
        );
      } else {
        setError(getErrorMessage(e) || "No se pudo simular la respuesta. Probá de nuevo.");
      }
      setAnuncio("");
    } finally {
      if (sesion === sesionRef.current) {
        setEnviando(false);
        ctrlRef.current = null;
      }
    }
  };

  const reiniciar = () => {
    sesionRef.current += 1;
    ctrlRef.current?.abort();
    ctrlRef.current = null;
    setTurnos([]);
    setTexto("");
    setError(null);
    setEnviando(false);
    setAnuncio("Conversación reiniciada.");
    inputRef.current?.focus();
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void enviar(texto);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void enviar(texto);
    }
  };

  const encabezado = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-muted text-foreground">
          <MessageCircleMore className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </span>
        <div>
          <h2 id="simulador-titulo" className="text-base font-semibold tracking-tight">
            Simulador
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Probá el borrador como si fueras un cliente. No se guarda nada ni se envía a WhatsApp.
          </p>
        </div>
      </div>
    </div>
  );

  if (sinFeature || sinPlan) {
    return (
      <section aria-labelledby="simulador-titulo" className={EDITOR_CARD}>
        {encabezado}
        <PlanSinBot planActual={planActual} />
      </section>
    );
  }

  return (
    <section aria-labelledby="simulador-titulo" className={cn(EDITOR_CARD, "flex flex-col")}>
      {encabezado}

      <div className="mt-4 flex items-center justify-between gap-3 border-y border-border/60 py-2">
        <p className="text-xs text-muted-foreground" data-testid="contador-mensajes">
          <span className={cn("font-semibold tabular-nums", agotado ? "text-destructive" : "text-foreground")}>{usados}</span> de{" "}
          <span className="tabular-nums">{limite}</span> mensajes
        </p>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={reiniciar}
          disabled={turnos.length === 0 && !texto && !error}
        >
          <RotateCcw aria-hidden="true" />
          Reiniciar
        </Button>
      </div>

      {/* Anuncios para lectores de pantalla: «escribiendo» y cada respuesta nueva */}
      <p className="sr-only" aria-live="polite" aria-atomic="true" data-testid="anuncio-simulador">
        {anuncio}
      </p>

      <div
        ref={listaRef}
        className="mt-3 h-[26rem] overflow-y-auto overscroll-contain rounded-xl bg-muted/40 p-3 sm:h-[30rem]"
        tabIndex={0}
        role="region"
        aria-label="Conversación simulada"
      >
        {turnos.length === 0 && !enviando ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-background text-muted-foreground">
              <Bot className="size-5" strokeWidth={1.6} aria-hidden="true" />
            </span>
            <p className="text-sm font-medium">Escribí como si fueras un cliente</p>
            <p className="max-w-xs text-xs text-muted-foreground">
              El bot responde con el borrador del editor, aunque no lo hayas guardado.
            </p>
            <div className="mt-1 flex flex-wrap justify-center gap-1.5">
              {SUGERENCIAS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void enviar(s)}
                  className="rounded-full border border-border bg-background px-3 py-1 text-xs text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ol className="flex flex-col gap-3">
            {turnos.map((t) => (
              <li key={t.id} className={cn("flex flex-col gap-1.5", t.rol === "CLIENTE" ? "items-end" : "items-start")}>
                <span className="sr-only">{t.rol === "CLIENTE" ? "Cliente:" : "Bot:"}</span>
                <div
                  className={cn(
                    "max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-6",
                    t.rol === "CLIENTE"
                      ? "rounded-br-md bg-primary text-primary-foreground"
                      : "rounded-bl-md border border-border bg-card text-card-foreground"
                  )}
                  data-testid={t.rol === "CLIENTE" ? "mensaje-cliente" : "mensaje-bot"}
                >
                  {t.texto}
                </div>
                {t.acciones && t.acciones.length > 0 ? (
                  <ul aria-label="Acciones del bot" className="flex w-full max-w-[85%] flex-col gap-1.5">
                    {t.acciones.map((a, i) => (
                      <AccionCard key={i} accion={a} />
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
            {enviando ? (
              <li className="flex items-start" data-testid="escribiendo">
                <div className="inline-flex items-center gap-1 rounded-2xl rounded-bl-md border border-border bg-card px-3.5 py-3">
                  <span className="sr-only">El bot está escribiendo…</span>
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      aria-hidden="true"
                      className="size-1.5 animate-bounce rounded-full bg-muted-foreground motion-reduce:animate-none"
                      style={{ animationDelay: `${i * 150}ms` }}
                    />
                  ))}
                </div>
              </li>
            ) : null}
          </ol>
        )}
      </div>

      {error ? (
        <p id="simulador-error" role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {agotado ? (
        <div className="mt-3 flex flex-col items-start gap-2 rounded-xl border border-border bg-muted/50 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p>Llegaste al límite de {limite} mensajes de esta prueba.</p>
          <Button type="button" variant="outline" size="sm" onClick={reiniciar}>
            <RotateCcw aria-hidden="true" />
            Empezar otra
          </Button>
        </div>
      ) : (
        <form onSubmit={onSubmit} className="mt-3 flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="simulador-texto" className="sr-only">
              Mensaje del cliente
            </label>
            <Textarea
              ref={inputRef}
              id="simulador-texto"
              rows={1}
              value={texto}
              onChange={(e) => {
                setTexto(e.target.value);
                if (error) setError(null);
              }}
              onKeyDown={onKeyDown}
              placeholder="Escribí un mensaje… (Enter para enviar)"
              className="max-h-32 min-h-10"
              aria-invalid={pasado ? true : undefined}
              aria-describedby={["simulador-largo", error ? "simulador-error" : null].filter(Boolean).join(" ")}
            />
            <p id="simulador-largo" className={cn("mt-1 text-right text-[11px] tabular-nums", pasado ? "font-medium text-destructive" : "text-muted-foreground")}>
              {largo}/{LIMITES_BOT.textoMensaje}
              <span className="sr-only"> caracteres</span>
            </p>
          </div>
          <Button
            type="submit"
            size="icon-lg"
            className="mb-5"
            aria-label="Enviar mensaje"
            disabled={enviando || !texto.trim() || pasado}
          >
            <Send aria-hidden="true" />
          </Button>
        </form>
      )}
    </section>
  );
}

/** Estado 402 del simulador: no es un error, explica qué incluye el bot y cómo habilitarlo. */
function PlanSinBot({ planActual }: { planActual?: string | null }) {
  return (
    <div
      data-testid="simulador-upsell"
      className="relative mt-4 overflow-hidden rounded-2xl bg-frame px-5 py-8 text-center text-frame-foreground"
    >
      <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-16 size-48 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative mx-auto flex max-w-sm flex-col items-center">
        <span className="grid size-11 place-items-center rounded-2xl bg-primary text-primary-foreground">
          <Lock className="size-5" strokeWidth={1.8} aria-hidden="true" />
        </span>
        <h3 className="mt-4 text-lg font-semibold tracking-tight">El simulador viene con el bot de WhatsApp</h3>
        <p className="mt-2 text-sm leading-6 text-frame-muted">
          {planActual ? (
            <>
              Tu local está en el plan <strong className="font-semibold text-frame-foreground">{planActual}</strong>, que no
              incluye el bot (o el plan está vencido).{" "}
            </>
          ) : (
            <>Tu plan no incluye el bot de WhatsApp (o está vencido). </>
          )}
          Igual podés dejar la personalización lista: se usa apenas lo habilites. Pedile el cambio de plan al
          administrador de Platto.
        </p>
        <ul className="mt-5 grid w-full gap-2 text-left text-sm">
          {["Toma pedidos y reservas por WhatsApp", "Responde con la voz de tu local", "Probalo acá antes de activarlo"].map((t) => (
            <li key={t} className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
              <Sparkles className="size-4 shrink-0 text-primary" strokeWidth={1.8} aria-hidden="true" />
              {t}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
