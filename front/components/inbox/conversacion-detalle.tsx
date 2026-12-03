"use client";

import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { ArrowLeft, Bot, Clock, Hand, Send } from "lucide-react";
import { Bone } from "@/components/ui/bone";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MAX_TEXTO_RESPUESTA, type ConversacionInbox, type MensajeInbox } from "@/types/inbox";
import { CanalBadge, EstadoBadge } from "./canal-badge";
import { NOMBRE_CANAL, fueraDeVentana, nombreCliente } from "./formato";
import { MensajeBurbuja } from "./mensaje-burbuja";

interface ConversacionDetalleProps {
  conversacion: ConversacionInbox;
  mensajes: MensajeInbox[];
  cargando: boolean;
  error: string | null;
  onReintentar: () => void;
  hayAnteriores: boolean;
  cargandoAnteriores: boolean;
  onCargarAnteriores: () => void;
  onTomar: () => void;
  onDevolver: () => void;
  /** Devuelve `true` si se envió (para limpiar la caja). */
  onResponder: (texto: string) => Promise<boolean>;
  onVolver: () => void;
  ocupado: boolean;
  usuarioActual: string | null;
  tituloRef: RefObject<HTMLHeadingElement | null>;
  composerRef: RefObject<HTMLTextAreaElement | null>;
}

/** Columna derecha del inbox: cabecera con acciones, historial y caja de respuesta. */
export function ConversacionDetalle({
  conversacion,
  mensajes,
  cargando,
  error,
  onReintentar,
  hayAnteriores,
  cargandoAnteriores,
  onCargarAnteriores,
  onTomar,
  onDevolver,
  onResponder,
  onVolver,
  ocupado,
  usuarioActual,
  tituloRef,
  composerRef,
}: ConversacionDetalleProps) {
  const nombre = nombreCliente(conversacion);
  const humana = conversacion.estado === "HUMANO";
  const propia = humana && !!usuarioActual && conversacion.tomadaPor === usuarioActual;
  // La derivó el bot (derivar_a_humano, ADR-015) y nadie la tomó: cualquiera la puede tomar.
  const sinDueno = humana && !conversacion.tomadaPor;
  // WhatsApp, Instagram y Messenger no aceptan mensajes libres si el cliente no escribió en las
  // últimas 24 h (ADR-015/016).
  const sinVentana = fueraDeVentana(conversacion);
  const canal = NOMBRE_CANAL[conversacion.canal];

  // Scroll: al abrir o al llegar un mensaje nuevo, abajo; al cargar anteriores, se mantiene la posición.
  const listaRef = useRef<HTMLDivElement>(null);
  const previo = useRef<{ primero?: number; ultimo?: number; alto: number }>({ alto: 0 });
  useLayoutEffect(() => {
    const el = listaRef.current;
    if (!el) return;
    const primero = mensajes[0]?.id;
    const ultimo = mensajes[mensajes.length - 1]?.id;
    const antes = previo.current;
    if (antes.primero !== undefined && primero !== antes.primero && ultimo === antes.ultimo) {
      el.scrollTop += el.scrollHeight - antes.alto;
    } else if (ultimo !== antes.ultimo) {
      el.scrollTop = el.scrollHeight;
    }
    previo.current = { primero, ultimo, alto: el.scrollHeight };
  }, [mensajes]);

  const motivoBloqueo = !humana
    ? "Responde el bot. Tomá la conversación para escribirle vos al cliente."
    : sinDueno
      ? "El bot derivó esta conversación a una persona. Tomala para responderle al cliente."
      : !propia
        ? `La está atendiendo ${conversacion.tomadaPor ?? "otra persona"}. Solo quien la tomó puede responder.`
        : sinVentana
          ? `Pasaron más de 24 h desde el último mensaje del cliente: ${canal} no deja responderle hasta que vuelva a escribir.`
          : null;
  // Versión corta para el campo: el motivo completo va en el texto de ayuda de abajo (H-A4).
  const placeholderBloqueo = !humana || sinDueno
    ? "Tomá la conversación para responder"
    : !propia
      ? "Solo quien la tomó puede responder"
      : sinVentana
        ? "Esperá a que el cliente vuelva a escribir"
        : "Escribí tu respuesta…";

  return (
    <section aria-labelledby="inbox-detalle-titulo" className="flex min-h-0 flex-1 flex-col" data-testid="inbox-detalle">
      {/* Cabecera */}
      <header className="flex flex-col gap-3 border-b border-border/60 px-4 py-3 sm:flex-row sm:items-center">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Volver a conversaciones" onClick={onVolver}>
            <ArrowLeft />
          </Button>
          <div className="min-w-0">
            <h2
              id="inbox-detalle-titulo"
              ref={tituloRef}
              tabIndex={-1}
              className="truncate text-base font-semibold outline-none"
            >
              {nombre}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <CanalBadge canal={conversacion.canal} />
              <EstadoBadge conversacion={conversacion} usuarioActual={usuarioActual} />
              {conversacion.clienteNombre ? (
                <span className="text-xs text-muted-foreground">{conversacion.clienteId}</span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:ml-auto">
          {sinDueno ? (
            <Button onClick={onTomar} disabled={ocupado}>
              <Hand data-icon="inline-start" />
              Tomar conversación
            </Button>
          ) : null}
          {humana ? (
            <Button variant="outline" onClick={onDevolver} disabled={ocupado}>
              <Bot data-icon="inline-start" />
              Devolver al bot
            </Button>
          ) : (
            <Button onClick={onTomar} disabled={ocupado}>
              <Hand data-icon="inline-start" />
              Tomar conversación
            </Button>
          )}
        </div>
      </header>

      {propia && sinVentana ? (
        <p
          role="status"
          data-testid="aviso-ventana-24h"
          className="flex items-start gap-2 border-b border-border/60 bg-destructive/10 px-4 py-2 text-sm text-foreground"
        >
          <Clock className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={1.8} aria-hidden="true" />
          <span>
            Pasaron más de 24 h desde el último mensaje del cliente. {canal} no permite mandarle un mensaje libre
            hasta que vuelva a escribir; cuando lo haga, vas a poder responderle desde acá.
          </span>
        </p>
      ) : propia ? (
        <p className="border-b border-border/60 bg-primary/10 px-4 py-2 text-sm text-foreground">
          El bot está en pausa en esta conversación. Respondé desde acá y, cuando termines, devolvésela al bot.
        </p>
      ) : sinDueno ? (
        <p className="border-b border-border/60 bg-primary/10 px-4 py-2 text-sm text-foreground" data-testid="aviso-derivada">
          El bot derivó esta conversación y no responde más en ella. Tomala para atender al cliente.
        </p>
      ) : null}

      {/* Historial */}
      <div
        ref={listaRef}
        role="region"
        aria-label="Historial de la conversación"
        tabIndex={0}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        {cargando ? (
          <div role="status" aria-busy="true" className="flex flex-col gap-4">
            <span className="sr-only">Cargando mensajes…</span>
            <Bone className="h-10 w-2/3" />
            <Bone className="ml-auto h-14 w-1/2" />
            <Bone className="h-10 w-1/2" />
          </div>
        ) : error ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm text-muted-foreground">{error}</p>
            <Button variant="outline" onClick={onReintentar}>
              Reintentar
            </Button>
          </div>
        ) : (
          <>
            {hayAnteriores ? (
              <div className="mb-4 flex justify-center">
                <Button variant="ghost" size="sm" onClick={onCargarAnteriores} disabled={cargandoAnteriores}>
                  {cargandoAnteriores ? "Cargando…" : "Ver mensajes anteriores"}
                </Button>
              </div>
            ) : null}
            <div role="log" aria-live="polite" aria-relevant="additions" aria-label={`Mensajes con ${nombre}`}>
              <ol className="flex flex-col gap-3">
                {mensajes.map((m) => (
                  <MensajeBurbuja key={m.id} mensaje={m} nombreCliente={nombre} usuarioActual={usuarioActual} />
                ))}
              </ol>
            </div>
          </>
        )}
      </div>

      <Composer
        key={conversacion.id}
        habilitado={propia && !ocupado && !sinVentana}
        motivoBloqueo={motivoBloqueo}
        placeholderBloqueo={placeholderBloqueo}
        onEnviar={onResponder}
        textareaRef={composerRef}
      />
    </section>
  );
}

function Composer({
  habilitado,
  motivoBloqueo,
  placeholderBloqueo,
  onEnviar,
  textareaRef,
}: {
  habilitado: boolean;
  motivoBloqueo: string | null;
  /** Placeholder del campo cuando no se puede responder (el motivo largo va en la ayuda). */
  placeholderBloqueo: string;
  onEnviar: (texto: string) => Promise<boolean>;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const limpio = texto.trim();
  const demasiadoLargo = texto.length > MAX_TEXTO_RESPUESTA;
  const puedeEnviar = habilitado && !enviando && limpio.length > 0 && !demasiadoLargo;

  async function enviar(e?: FormEvent) {
    e?.preventDefault();
    if (!puedeEnviar) return;
    setEnviando(true);
    try {
      if (await onEnviar(limpio)) setTexto("");
    } finally {
      setEnviando(false);
      textareaRef.current?.focus();
    }
  }

  function alTeclear(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter envía; Shift+Enter hace un salto de línea.
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void enviar();
    }
  }

  return (
    <form onSubmit={enviar} className="border-t border-border/60 px-4 py-3" aria-label="Responder al cliente">
      <Label htmlFor="inbox-respuesta" className="sr-only">
        Respuesta
      </Label>
      <div className="flex items-end gap-2">
        <Textarea
          id="inbox-respuesta"
          ref={textareaRef}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={alTeclear}
          disabled={!habilitado}
          rows={2}
          placeholder={habilitado ? "Escribí tu respuesta…" : placeholderBloqueo}
          aria-describedby="inbox-respuesta-ayuda"
          aria-invalid={demasiadoLargo || undefined}
          className="max-h-40 min-h-10 flex-1 resize-none"
        />
        <Button type="submit" size="lg" disabled={!puedeEnviar} aria-label="Enviar respuesta">
          <Send data-icon="inline-start" />
          <span className="hidden sm:inline">{enviando ? "Enviando…" : "Enviar"}</span>
        </Button>
      </div>
      <p
        id="inbox-respuesta-ayuda"
        className={cn("mt-1.5 text-xs", demasiadoLargo ? "text-destructive" : "text-muted-foreground")}
      >
        {motivoBloqueo ??
          (demasiadoLargo
            ? `Te pasaste por ${texto.length - MAX_TEXTO_RESPUESTA} caracteres (máximo ${MAX_TEXTO_RESPUESTA}).`
            : "Enter envía · Shift+Enter agrega un renglón. Se manda por el mismo canal del cliente.")}
      </p>
    </form>
  );
}
