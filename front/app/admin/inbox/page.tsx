"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Inbox, MessageCircle, RefreshCw, Search } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { ConversacionLista } from "@/components/inbox/conversacion-lista";
import { ConversacionDetalle } from "@/components/inbox/conversacion-detalle";
import { nombreCliente, ordenarConversaciones } from "@/components/inbox/formato";
import { inboxApi } from "@/lib/api/inbox";
import { getErrorMessage, isConflictError } from "@/lib/api/axios";
import { useLocal } from "@/lib/context/LocalContext";
import { useAuth } from "@/lib/hooks/useAuth";
import { useInboxSocket } from "@/lib/hooks/useInboxSocket";
import { cn } from "@/lib/utils";
import type {
  CanalInbox,
  ConversacionInbox,
  EstadoConversacion,
  EventoInbox,
  MensajeInbox,
} from "@/types/inbox";

const TAMANIO_PAGINA = 30;
const LIMITE_MENSAJES = 50;

type FiltroEstado = EstadoConversacion | "TODAS";
type FiltroCanal = CanalInbox | "TODOS";

const OPCIONES_ESTADO: { valor: FiltroEstado; etiqueta: string }[] = [
  { valor: "TODAS", etiqueta: "Todas" },
  { valor: "BOT", etiqueta: "Bot" },
  { valor: "HUMANO", etiqueta: "Atendidas" },
];

function esErrorDePlan(e: unknown): boolean {
  return axios.isAxiosError(e) && e.response?.status === 402;
}

function esEscritorio(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
}

export default function InboxPage() {
  const { telefonoLocal } = useLocal();
  const tel = telefonoLocal ?? undefined;
  const { user } = useAuth();
  const yo = user?.username ?? null;

  // ---------- filtros ----------
  const [estado, setEstado] = useState<FiltroEstado>("TODAS");
  const [canal, setCanal] = useState<FiltroCanal>("TODOS");
  const [busqueda, setBusqueda] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(busqueda.trim()), 300);
    return () => clearTimeout(t);
  }, [busqueda]);
  const hayFiltros = estado !== "TODAS" || canal !== "TODOS" || q !== "";

  // ---------- listado ----------
  const [conversaciones, setConversaciones] = useState<ConversacionInbox[]>([]);
  const [pagina, setPagina] = useState(0);
  const [hayMas, setHayMas] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState<{ mensaje: string; plan: boolean } | null>(null);

  // ---------- detalle ----------
  const [detalle, setDetalle] = useState<ConversacionInbox | null>(null);
  const [mensajes, setMensajes] = useState<MensajeInbox[]>([]);
  const [hayAnteriores, setHayAnteriores] = useState(false);
  const [cargandoMensajes, setCargandoMensajes] = useState(false);
  const [cargandoAnteriores, setCargandoAnteriores] = useState(false);
  const [errorMensajes, setErrorMensajes] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  // Anuncio para lectores de pantalla (mensajes de otras conversaciones, cambios de estado).
  const [anuncio, setAnuncio] = useState("");
  // Reloj para las horas relativas.
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const detalleRef = useRef<ConversacionInbox | null>(null);
  useEffect(() => {
    detalleRef.current = detalle;
  }, [detalle]);
  const tituloRef = useRef<HTMLHeadingElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  const filtros = useMemo(
    () => ({
      estado: estado === "TODAS" ? undefined : estado,
      canal: canal === "TODOS" ? undefined : canal,
      q: q || undefined,
      size: TAMANIO_PAGINA,
    }),
    [estado, canal, q]
  );

  /** ¿La conversación entra en los filtros actuales? (para los eventos en vivo). */
  const coincide = useCallback(
    (c: ConversacionInbox) => {
      if (filtros.estado && c.estado !== filtros.estado) return false;
      if (filtros.canal && c.canal !== filtros.canal) return false;
      if (filtros.q) {
        const texto = filtros.q.toLowerCase();
        const campos = [c.clienteNombre, c.clienteId, c.ultimoMensaje];
        if (!campos.some((campo) => campo?.toLowerCase().includes(texto))) return false;
      }
      return true;
    },
    [filtros]
  );

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const respuesta = await inboxApi.listar({ ...filtros, page: 0 }, tel);
      setConversaciones(respuesta.contenido);
      setPagina(0);
      setHayMas(respuesta.pagina + 1 < respuesta.totalPaginas);
    } catch (e) {
      setError({ mensaje: getErrorMessage(e) || "No se pudieron cargar las conversaciones", plan: esErrorDePlan(e) });
    } finally {
      setCargando(false);
    }
  }, [filtros, tel]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function cargarMas() {
    setCargandoMas(true);
    try {
      const siguiente = pagina + 1;
      const respuesta = await inboxApi.listar({ ...filtros, page: siguiente }, tel);
      setConversaciones((prev) => {
        const ids = new Set(prev.map((c) => c.id));
        return [...prev, ...respuesta.contenido.filter((c) => !ids.has(c.id))];
      });
      setPagina(siguiente);
      setHayMas(respuesta.pagina + 1 < respuesta.totalPaginas);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudieron cargar más conversaciones");
    } finally {
      setCargandoMas(false);
    }
  }

  /** Inserta o actualiza una conversación en el listado y en el detalle abierto. */
  const actualizarConversacion = useCallback(
    (c: ConversacionInbox) => {
      const abierta = detalleRef.current?.id === c.id;
      // La conversación abierta se está leyendo: no mostrar el contador mientras tanto.
      const visible = abierta ? { ...c, noLeidos: 0 } : c;
      setConversaciones((prev) => {
        const resto = prev.filter((x) => x.id !== visible.id);
        if (!coincide(visible) && !abierta) return resto;
        return ordenarConversaciones([visible, ...resto]);
      });
      if (abierta) setDetalle(visible);
    },
    [coincide]
  );

  const agregarMensaje = useCallback((m: MensajeInbox) => {
    setMensajes((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
  }, []);

  // ---------- tiempo real ----------
  const alEvento = useCallback(
    (evento: EventoInbox) => {
      const abierta = detalleRef.current;
      const c = evento.conversacion;
      const esLaAbierta = abierta?.id === c.id;

      // Cambio de estado hecho por otra persona sobre la conversación abierta (los propios ya avisan con un toast).
      const m = evento.mensaje;
      // Derivada por el bot (ADR-015): HUMANO sin dueño, con un aviso de sistema.
      const derivada = c.estado === "HUMANO" && !c.tomadaPor && m?.autor === "SISTEMA";
      if (esLaAbierta && abierta && abierta.estado !== c.estado) {
        if (derivada) {
          setAnuncio(`El bot derivó la conversación con ${nombreCliente(c)} a una persona`);
        } else if (c.estado === "HUMANO" && c.tomadaPor !== yo) {
          setAnuncio(`${c.tomadaPor ?? "Otra persona"} tomó la conversación con ${nombreCliente(c)}`);
        } else if (c.estado === "BOT" && (abierta.tomadaPor !== yo || m?.autor === "SISTEMA")) {
          setAnuncio(`La conversación con ${nombreCliente(c)} volvió al bot`);
        }
      }
      actualizarConversacion(c);

      if (!m) return;
      if (derivada) {
        toast.info(`El bot derivó la conversación con ${nombreCliente(c)}`, {
          description: "Está esperando que alguien del local la tome.",
        });
      }
      if (esLaAbierta) {
        agregarMensaje(m);
        if (m.autor === "CLIENTE" && c.noLeidos > 0) {
          void inboxApi.marcarLeida(c.id, tel).catch(() => undefined);
        }
      } else if (m.autor === "CLIENTE") {
        setAnuncio(`Nuevo mensaje de ${nombreCliente(c)}`);
      } else if (derivada) {
        setAnuncio(`El bot derivó la conversación con ${nombreCliente(c)} a una persona`);
      }
    },
    [actualizarConversacion, agregarMensaje, tel, yo]
  );

  const { conectado } = useInboxSocket({
    telefonoLocal,
    enabled: !error?.plan,
    onEvento: alEvento,
  });

  // ---------- abrir una conversación ----------
  const cargarMensajes = useCallback(
    async (c: ConversacionInbox) => {
      setCargandoMensajes(true);
      setErrorMensajes(null);
      try {
        const respuesta = await inboxApi.mensajes(c.id, { limite: LIMITE_MENSAJES }, tel);
        if (detalleRef.current?.id !== c.id) return; // el usuario ya abrió otra
        setMensajes(respuesta.mensajes);
        setHayAnteriores(respuesta.hayAnteriores);
      } catch (e) {
        if (detalleRef.current?.id === c.id) {
          setErrorMensajes(getErrorMessage(e) || "No se pudieron cargar los mensajes");
        }
      } finally {
        if (detalleRef.current?.id === c.id) setCargandoMensajes(false);
      }
    },
    [tel]
  );

  function abrir(c: ConversacionInbox) {
    const leida = { ...c, noLeidos: 0 };
    detalleRef.current = leida;
    setDetalle(leida);
    setMensajes([]);
    setHayAnteriores(false);
    setConversaciones((prev) => prev.map((x) => (x.id === c.id ? leida : x)));
    void cargarMensajes(c);
    if (c.noLeidos > 0) {
      void inboxApi.marcarLeida(c.id, tel).catch(() => undefined);
    }
    // En móvil la vista cambia de pantalla: el foco va al título de la conversación.
    if (!esEscritorio()) {
      requestAnimationFrame(() => tituloRef.current?.focus());
    }
  }

  function volver() {
    const id = detalleRef.current?.id;
    detalleRef.current = null;
    setDetalle(null);
    setMensajes([]);
    requestAnimationFrame(() => {
      const fila = id != null ? document.querySelector<HTMLElement>(`[data-conversacion-id="${id}"]`) : null;
      fila?.focus();
    });
  }

  async function cargarAnteriores() {
    const c = detalleRef.current;
    const primero = mensajes[0];
    if (!c || !primero) return;
    setCargandoAnteriores(true);
    try {
      const respuesta = await inboxApi.mensajes(c.id, { antesDe: primero.id, limite: LIMITE_MENSAJES }, tel);
      if (detalleRef.current?.id !== c.id) return;
      setMensajes((prev) => {
        const ids = new Set(prev.map((m) => m.id));
        return [...respuesta.mensajes.filter((m) => !ids.has(m.id)), ...prev];
      });
      setHayAnteriores(respuesta.hayAnteriores);
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudieron cargar los mensajes anteriores");
    } finally {
      setCargandoAnteriores(false);
    }
  }

  // ---------- acciones ----------
  async function refrescarDetalle(id: number) {
    try {
      actualizarConversacion(await inboxApi.obtener(id, tel));
    } catch {
      /* si tampoco se puede leer, queda lo que había */
    }
  }

  async function tomar() {
    const c = detalleRef.current;
    if (!c) return;
    setOcupado(true);
    try {
      actualizarConversacion(await inboxApi.tomar(c.id, tel));
      toast.success("Tomaste la conversación. El bot no va a responder hasta que la devuelvas.");
      requestAnimationFrame(() => composerRef.current?.focus());
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo tomar la conversación");
      if (isConflictError(e)) void refrescarDetalle(c.id);
    } finally {
      setOcupado(false);
    }
  }

  async function devolver() {
    const c = detalleRef.current;
    if (!c) return;
    setOcupado(true);
    try {
      actualizarConversacion(await inboxApi.devolver(c.id, tel));
      toast.success("La conversación volvió al bot.");
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo devolver la conversación");
    } finally {
      setOcupado(false);
    }
  }

  async function responder(texto: string): Promise<boolean> {
    const c = detalleRef.current;
    if (!c) return false;
    try {
      const m = await inboxApi.responder(c.id, texto, tel);
      agregarMensaje(m);
      actualizarConversacion({
        ...c,
        ultimoMensaje: m.texto,
        ultimoMensajeAutor: "HUMANO",
        ultimoMensajeEn: m.creadoEn,
        noLeidos: 0,
      });
      if (m.estadoEnvio === "FALLIDO") {
        // ADR-015: el mensaje queda en el historial marcado como no enviado.
        toast.error("Meta no aceptó el mensaje", {
          description: "Quedó marcado como no enviado en la conversación. Revisá la conexión del canal o esperá a que el cliente vuelva a escribir.",
        });
      }
      return true;
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo enviar la respuesta");
      // 409: la tomó otra persona o se cerró la ventana de 24 h de Meta; se relee el estado.
      if (isConflictError(e)) void refrescarDetalle(c.id);
      return false;
    }
  }

  // ---------- render ----------
  if (error?.plan) {
    return (
      <>
        <SectionHeader eyebrow="Operación" title="Inbox" icon={Inbox} />
        <Empty className="border border-border" data-testid="inbox-sin-plan">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <MessageCircle />
            </EmptyMedia>
            <EmptyTitle>Tu plan no incluye el bot</EmptyTitle>
            <EmptyDescription>
              El inbox muestra las conversaciones del bot por WhatsApp, Instagram, Messenger y los comentarios de tus
              publicaciones. Pasate a un plan con bot para usarlo.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </>
    );
  }

  return (
    <>
      <SectionHeader
        eyebrow="Operación"
        title="Inbox"
        icon={Inbox}
        description="Las conversaciones del bot con tus clientes. Tomá una para responder vos: el bot deja de contestar en esa conversación hasta que se la devuelvas."
        actions={
          <span
            className="inline-flex items-center gap-2 text-xs text-muted-foreground"
            data-testid="inbox-conexion"
          >
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-full", conectado ? "bg-emerald-500" : "bg-muted-foreground/50")}
            />
            {conectado ? "En vivo" : "Sin conexión en vivo"}
          </span>
        }
      />

      <p className="sr-only" aria-live="polite" role="status" data-testid="inbox-anuncio">
        {anuncio}
      </p>

      <div className="flex min-h-[32rem] overflow-hidden rounded-xl border border-border bg-card lg:h-[calc(100dvh-17rem)]">
        {/* Lista */}
        <div
          className={cn(
            "min-h-0 w-full flex-col border-border/60 lg:flex lg:w-[22rem] lg:shrink-0 lg:border-r",
            detalle ? "hidden" : "flex"
          )}
        >
          <div className="flex flex-col gap-2 border-b border-border/60 p-3">
            <div className="relative">
              <Label htmlFor="inbox-buscar" className="sr-only">
                Buscar conversaciones
              </Label>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id="inbox-buscar"
                type="search"
                placeholder="Buscar por nombre, teléfono o mensaje"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                className="pl-8"
              />
            </div>
            <div className="flex items-center gap-2">
              <div role="group" aria-label="Filtrar por estado" className="flex flex-1 gap-1">
                {OPCIONES_ESTADO.map((o) => (
                  <Button
                    key={o.valor}
                    type="button"
                    size="sm"
                    variant={estado === o.valor ? "secondary" : "ghost"}
                    aria-pressed={estado === o.valor}
                    onClick={() => setEstado(o.valor)}
                  >
                    {o.etiqueta}
                  </Button>
                ))}
              </div>
              <Button variant="ghost" size="icon-sm" aria-label="Actualizar conversaciones" onClick={() => void cargar()}>
                <RefreshCw className={cargando ? "animate-spin" : undefined} />
              </Button>
            </div>
            <div>
              <Label htmlFor="inbox-canal" className="sr-only">
                Canal
              </Label>
              <NativeSelect id="inbox-canal" value={canal} onChange={(e) => setCanal(e.target.value as FiltroCanal)}>
                <option value="TODOS">Todos los canales</option>
                <option value="WHATSAPP">WhatsApp</option>
                <option value="INSTAGRAM_DM">Instagram Direct</option>
                <option value="MESSENGER">Messenger</option>
                <option value="INSTAGRAM_COMMENT">Comentarios de Instagram</option>
                <option value="FACEBOOK_COMMENT">Comentarios de Facebook</option>
              </NativeSelect>
            </div>
          </div>

          <div
            className="min-h-0 flex-1 overflow-y-auto"
            role="region"
            aria-label="Listado de conversaciones"
            tabIndex={-1}
          >
            {error ? (
              <Empty className="m-4 border border-border">
                <EmptyHeader>
                  <EmptyTitle>No se pudieron cargar las conversaciones</EmptyTitle>
                  <EmptyDescription>{error.mensaje}</EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button variant="outline" onClick={() => void cargar()}>
                    Reintentar
                  </Button>
                </EmptyContent>
              </Empty>
            ) : (
              <ConversacionLista
                conversaciones={conversaciones}
                seleccionadaId={detalle?.id ?? null}
                onSeleccionar={abrir}
                cargando={cargando}
                hayMas={hayMas}
                cargandoMas={cargandoMas}
                onCargarMas={() => void cargarMas()}
                usuarioActual={yo}
                ahora={ahora}
                hayFiltros={hayFiltros}
              />
            )}
          </div>
        </div>

        {/* Detalle */}
        <div className={cn("min-h-0 min-w-0 flex-1 flex-col lg:flex", detalle ? "flex" : "hidden")}>
          {detalle ? (
            <ConversacionDetalle
              conversacion={detalle}
              mensajes={mensajes}
              cargando={cargandoMensajes}
              error={errorMensajes}
              onReintentar={() => void cargarMensajes(detalle)}
              hayAnteriores={hayAnteriores}
              cargandoAnteriores={cargandoAnteriores}
              onCargarAnteriores={() => void cargarAnteriores()}
              onTomar={() => void tomar()}
              onDevolver={() => void devolver()}
              onResponder={responder}
              onVolver={volver}
              ocupado={ocupado}
              usuarioActual={yo}
              tituloRef={tituloRef}
              composerRef={composerRef}
            />
          ) : (
            <Empty className="m-auto border-0">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <MessageCircle />
                </EmptyMedia>
                <EmptyTitle>Elegí una conversación</EmptyTitle>
                <EmptyDescription>Vas a ver el historial completo y podés tomarla para responder vos.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}
