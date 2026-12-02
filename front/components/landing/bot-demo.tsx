"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { FlaskConical, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { WhatsAppIcon } from "./channel-icons";

/**
 * Demo interactiva del editor del bot: elegís una plantilla de voz (radiogroup) y el simulador
 * reescribe la respuesta con ese tono. Las preguntas sugeridas y el texto libre usan respuestas
 * pre-escritas: no hay backend ni se crea ningún pedido. Con "reducir movimiento" las respuestas
 * aparecen enteras, sin "escribiendo".
 */

type PlantillaId = "clasica" | "canchera" | "premium" | "agil";
type PreguntaId = "promo" | "envio" | "horario" | "pedido" | "otra";

const plantillas: { id: PlantillaId; nombre: string; resumen: string; rasgos: [string, string][] }[] = [
  {
    id: "clasica",
    nombre: "Clásica",
    resumen: "Cordial y clara, como el mostrador de siempre.",
    rasgos: [["Tono", "Cordial"], ["Emojis", "Pocos"], ["Trato", "Vos"], ["Largo", "Medio"]],
  },
  {
    id: "canchera",
    nombre: "Canchera",
    resumen: "Descontracturada, con humor y emojis.",
    rasgos: [["Tono", "Descontracturado"], ["Emojis", "Muchos"], ["Trato", "Vos"], ["Largo", "Corto"]],
  },
  {
    id: "premium",
    nombre: "Premium",
    resumen: "Formal y detallista, para un salón elegante.",
    rasgos: [["Tono", "Formal"], ["Emojis", "Ninguno"], ["Trato", "Usted"], ["Largo", "Completo"]],
  },
  {
    id: "agil",
    nombre: "Ágil",
    resumen: "Directa al grano, para las horas pico.",
    rasgos: [["Tono", "Directo"], ["Emojis", "Ninguno"], ["Trato", "Vos"], ["Largo", "Muy corto"]],
  },
];

const preguntas: { id: Exclude<PreguntaId, "otra">; texto: string; claves: string[] }[] = [
  { id: "promo", texto: "¿Qué promo tienen hoy?", claves: ["promo", "oferta", "descuento"] },
  { id: "envio", texto: "¿Hacen envíos a Palermo?", claves: ["envio", "delivery", "mandan", "llegan", "palermo"] },
  { id: "horario", texto: "¿Hasta qué hora abren?", claves: ["hora", "abren", "cierran", "horario", "abierto"] },
  { id: "pedido", texto: "Quiero una grande de muzza", claves: ["quiero", "grande", "muzza", "pizza", "pedir", "pedido"] },
];

const respuestas: Record<PlantillaId, Record<PreguntaId, string>> = {
  clasica: {
    promo: "¡Hola! Hoy la grande de muzza está a $ 9.900. ¿Te la mando o pasás a buscarla? 🍕",
    envio: "¡Sí! Llegamos a Palermo y el envío sale $ 1.500. ¿Qué te preparo?",
    horario: "Hoy tomamos pedidos hasta las 23:30. ¿Querés que te pase el menú?",
    pedido: "¡Buenísimo! Una grande de muzzarella, $ 9.900 con la promo de hoy. ¿Envío o retiro?",
    otra: "Te paso el menú de hoy así elegís tranquilo. ¿Querés que te recomiende algo?",
  },
  canchera: {
    promo: "¡Llegaste justo! 🔥 La grande de muzza hoy sale $ 9.900. ¿Te la mando? 🍕😋",
    envio: "¡Obvio! 🛵 A Palermo vamos volando, $ 1.500 el envío. ¿Qué pedimos? 🙌",
    horario: "Hasta las 23:30 estamos al pie del cañón 💪 ¿Qué se te antoja?",
    pedido: "¡Esa es la posta! 🍕 Grande de muzza a $ 9.900. ¿Te la llevamos o la buscás? 😎",
    otra: "¡Ahí va el menú! 📋 Si querés te tiro una recomendación de la casa 😉",
  },
  premium: {
    promo:
      "Buenas noches. Hoy le ofrecemos la pizza grande de muzzarella a $ 9.900. ¿Desea que se la enviemos o prefiere retirarla en el local?",
    envio: "Así es, realizamos envíos a Palermo con un costo de $ 1.500. ¿Qué desea pedir?",
    horario: "Hoy recibimos pedidos hasta las 23:30. Con gusto le comparto el menú si lo desea.",
    pedido:
      "Excelente elección. Una pizza grande de muzzarella, $ 9.900 con la promoción del día. ¿La enviamos a su domicilio o la retira?",
    otra: "Con gusto le comparto nuestro menú del día. Si lo desea, puedo sugerirle alguna especialidad de la casa.",
  },
  agil: {
    promo: "Grande de muzza: $ 9.900 hoy. ¿Envío o retiro?",
    envio: "Sí. Envío a Palermo: $ 1.500. ¿Qué pedís?",
    horario: "Hasta las 23:30.",
    pedido: "Grande de muzza, $ 9.900. ¿Envío o retiro?",
    otra: "Te paso el menú. ¿Qué pedís?",
  },
};

interface Mensaje {
  id: number;
  de: "cliente" | "bot";
  texto: string;
  pregunta?: PreguntaId;
}

const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

function clasificar(texto: string): PreguntaId {
  const t = normalizar(texto);
  return preguntas.find((p) => p.claves.some((c) => t.includes(c)))?.id ?? "otra";
}

const QUERY_REDUCIDO = "(prefers-reduced-motion: reduce)";
function useMovimientoReducido() {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(QUERY_REDUCIDO);
      mq.addEventListener("change", cb);
      return () => mq.removeEventListener("change", cb);
    },
    () => window.matchMedia(QUERY_REDUCIDO).matches,
    () => false
  );
}

const INICIAL: Mensaje[] = [
  { id: 1, de: "cliente", texto: preguntas[0].texto, pregunta: "promo" },
  { id: 2, de: "bot", texto: respuestas.canchera.promo, pregunta: "promo" },
];

export function BotDemo() {
  const uid = useId();
  const reducido = useMovimientoReducido();
  const [plantilla, setPlantilla] = useState<PlantillaId>("canchera");
  const [nombre, setNombre] = useState("Tano");
  const [mensajes, setMensajes] = useState<Mensaje[]>(INICIAL);
  const [escribiendo, setEscribiendo] = useState(false);
  /** Mensaje del bot que se está "tipeando" y cuántos caracteres van. */
  const [tipeo, setTipeo] = useState<{ id: number; n: number } | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [borrador, setBorrador] = useState("");
  const timers = useRef<number[]>([]);
  const siguienteId = useRef(3);
  /** Respuesta en curso: si llega otra pregunta antes de que aparezca, se completa igual. */
  const pendiente = useRef<Mensaje | null>(null);
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  // El chat baja solo cuando llega texto nuevo.
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [mensajes, tipeo, escribiendo]);

  const limpiarTimers = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  /** Responde a `pregunta` con el tono de `p`: "escribiendo", y después el texto aparece de a poco. */
  const responder = (p: PlantillaId, pregunta: PreguntaId, base: Mensaje[]) => {
    limpiarTimers();
    const texto = respuestas[p][pregunta];
    const id = siguienteId.current++;
    const respuesta: Mensaje = { id, de: "bot", texto, pregunta };
    const final = [...base, respuesta];
    pendiente.current = null;
    if (reducido) {
      setEscribiendo(false);
      setTipeo(null);
      setMensajes(final);
      setAnuncio(texto);
      return;
    }
    pendiente.current = respuesta;
    setMensajes(base);
    setEscribiendo(true);
    setTipeo(null);
    timers.current.push(
      window.setTimeout(() => {
        pendiente.current = null;
        setEscribiendo(false);
        setMensajes(final);
        setTipeo({ id, n: 0 });
        const paso = Math.max(1, Math.round(texto.length / 45));
        let n = 0;
        const avanzar = () => {
          n = Math.min(texto.length, n + paso);
          setTipeo({ id, n });
          if (n < texto.length) timers.current.push(window.setTimeout(avanzar, 22));
          else {
            setTipeo(null);
            setAnuncio(texto);
          }
        };
        timers.current.push(window.setTimeout(avanzar, 22));
      }, 850)
    );
  };

  const elegirPlantilla = (p: PlantillaId) => {
    if (p === plantilla) return;
    setPlantilla(p);
    // Reescribe la última respuesta con el tono nuevo.
    const ultimaPregunta = [...mensajes].reverse().find((m) => m.de === "cliente");
    if (!ultimaPregunta) return;
    const idx = mensajes.lastIndexOf(ultimaPregunta);
    responder(p, ultimaPregunta.pregunta ?? "otra", mensajes.slice(0, idx + 1));
  };

  const preguntar = (texto: string, pregunta: PreguntaId) => {
    const t = texto.trim();
    if (!t) return;
    const cliente: Mensaje = { id: siguienteId.current++, de: "cliente", texto: t, pregunta };
    // Mostramos solo las últimas dos idas y vueltas.
    const p = pendiente.current;
    const previos = p && !mensajes.some((m) => m.id === p.id) ? [...mensajes, p] : mensajes;
    const base = [...previos, cliente].slice(-3);
    responder(plantilla, pregunta, base);
  };

  const onKeyRadio = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const delta = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!delta) return;
    e.preventDefault();
    const j = (i + delta + plantillas.length) % plantillas.length;
    radios.current[j]?.focus();
    elegirPlantilla(plantillas[j].id);
  };

  const actual = plantillas.find((p) => p.id === plantilla)!;
  const nombreBot = nombre.trim() || "Tu bot";

  return (
    <div className="grid overflow-hidden rounded-[6px] border border-lp-line-strong bg-lp-panel text-[13px] shadow-[0_40px_120px_-70px_rgba(0,0,0,0.6)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Editor */}
      <div className="border-b border-lp-line lg:border-b-0 lg:border-r">
        <div className="flex h-11 items-center border-b border-lp-line px-5">
          <span className="font-semibold">Editor del bot</span>
          <span className="ml-auto text-lp-muted">Pizzería de muestra</span>
        </div>
        <div className="space-y-6 p-5">
          <div>
            <p id={`${uid}-plantilla`} className="text-xs font-semibold text-lp-muted">
              Plantilla de voz
            </p>
            <div role="radiogroup" aria-labelledby={`${uid}-plantilla`} className="mt-2 grid grid-cols-2 gap-2">
              {plantillas.map((p, i) => {
                const elegida = p.id === plantilla;
                return (
                  <button
                    key={p.id}
                    ref={(el) => {
                      radios.current[i] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={elegida}
                    tabIndex={elegida ? 0 : -1}
                    onClick={() => elegirPlantilla(p.id)}
                    onKeyDown={(e) => onKeyRadio(e, i)}
                    className={cn(
                      "relative rounded-[4px] border px-3 py-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink",
                      elegida ? "border-lp-gold bg-lp-gold/10" : "border-lp-line-strong hover:bg-lp-raise"
                    )}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{p.nombre}</span>
                      <span
                        aria-hidden="true"
                        className={cn("size-3 rounded-full border", elegida ? "border-lp-gold bg-lp-gold" : "border-lp-line-strong")}
                      />
                    </span>
                    <span className="mt-0.5 block text-xs leading-4 text-lp-muted">{p.resumen}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-lp-muted">Cómo habla con esta plantilla</p>
            <dl className="mt-2 grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-lp-line bg-lp-line">
              {actual.rasgos.map(([k, v]) => (
                <div key={k} className="bg-lp-panel px-3 py-2">
                  <dt className="text-xs text-lp-muted">{k}</dt>
                  <dd key={`${plantilla}-${k}`} className="lp-swap font-semibold">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-semibold text-lp-muted">
              Nombre del bot
              <input
                value={nombre}
                maxLength={20}
                onChange={(e) => setNombre(e.target.value)}
                className="h-9 rounded-[3px] border border-lp-line-strong bg-lp-bg px-3 text-sm font-semibold text-lp-fg outline-none focus:border-lp-gold-ink focus:ring-2 focus:ring-lp-gold/30"
              />
            </label>
            <dl className="grid content-end gap-1 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="text-lp-muted">Envío a Palermo</dt>
                <dd className="font-semibold">$&nbsp;1.500</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-lp-muted">Promo primero</dt>
                <dd className="font-semibold">Grande de muzza</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>

      {/* Simulador */}
      <div className="flex min-h-[27rem] flex-col">
        <div className="flex h-11 items-center gap-2 border-b border-lp-line px-5">
          <WhatsAppIcon className="size-5" />
          <span className="font-semibold">{nombreBot}</span>
          <span className="text-lp-muted">bot de la pizzería</span>
          <span className="ml-auto inline-flex items-center gap-1.5 text-xs font-semibold text-lp-gold-ink">
            <FlaskConical className="size-3.5" aria-hidden="true" /> Simulador
          </span>
        </div>
        <div
          ref={log}
          role="log"
          aria-label="Conversación del simulador"
          aria-live="off"
          className="flex max-h-[19rem] flex-1 flex-col gap-2 overflow-y-auto p-5 leading-[1.4]"
          tabIndex={0}
        >
          {mensajes.map((m) => {
            const parcial = tipeo?.id === m.id;
            return m.de === "cliente" ? (
              <p key={m.id} className="max-w-[85%] rounded-[3px] border border-lp-line bg-lp-raise px-3 py-2">
                {m.texto}
              </p>
            ) : (
              <p key={m.id} className="ml-auto max-w-[88%] rounded-[3px] border border-lp-gold/60 bg-lp-gold/10 px-3 py-2">
                {parcial ? (
                  <>
                    <span aria-hidden="true">{m.texto.slice(0, tipeo.n)}</span>
                    <span className="sr-only">{m.texto}</span>
                  </>
                ) : (
                  m.texto
                )}
              </p>
            );
          })}
          {escribiendo ? (
            <span className="lp-typing ml-auto inline-flex h-7 items-center gap-1 rounded-[3px] border border-lp-line px-2.5" aria-label={`${nombreBot} está escribiendo`} role="status">
              <span className="size-1.5 rounded-full bg-lp-muted" />
              <span className="size-1.5 rounded-full bg-lp-muted" />
              <span className="size-1.5 rounded-full bg-lp-muted" />
            </span>
          ) : null}
        </div>
        <p aria-live="polite" className="sr-only">
          {anuncio ? `${nombreBot} responde: ${anuncio}` : ""}
        </p>

        <div className="border-t border-lp-line p-4">
          <p id={`${uid}-sugeridas`} className="text-xs text-lp-muted">
            Probá una pregunta
          </p>
          <ul aria-labelledby={`${uid}-sugeridas`} className="mt-2 flex flex-wrap gap-1.5">
            {preguntas.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => preguntar(p.texto, p.id)}
                  className="rounded-[3px] border border-lp-line-strong px-2.5 py-1 text-xs transition-colors hover:bg-lp-raise focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink"
                >
                  {p.texto}
                </button>
              </li>
            ))}
          </ul>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              preguntar(borrador, clasificar(borrador));
              setBorrador("");
            }}
          >
            <label htmlFor={`${uid}-texto`} className="sr-only">
              Escribile al bot como si fueras un cliente
            </label>
            <input
              id={`${uid}-texto`}
              value={borrador}
              maxLength={120}
              onChange={(e) => setBorrador(e.target.value)}
              placeholder="Escribile como si fueras un cliente"
              className="h-9 min-w-0 flex-1 rounded-[3px] border border-lp-line-strong bg-lp-bg px-3 text-sm text-lp-fg outline-none placeholder:text-lp-muted focus:border-lp-gold-ink focus:ring-2 focus:ring-lp-gold/30"
            />
            <button
              type="submit"
              aria-label="Enviar al simulador"
              className="grid size-9 shrink-0 place-items-center rounded-[4px] bg-lp-gold text-lp-on-gold transition-[filter] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink"
            >
              <Send className="size-4" aria-hidden="true" />
            </button>
          </form>
          <p className="mt-2 text-xs text-lp-muted">Respuestas de ejemplo. El simulador no crea pedidos reales.</p>
        </div>
      </div>
    </div>
  );
}
