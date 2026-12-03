"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { toast } from "sonner";
import { Loader2, Save, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { mesasApi } from "@/lib/api/mesas";
import { getErrorMessage } from "@/lib/api/axios";
import {
  FORMAS,
  MAPA_COLUMNAS,
  MAPA_FILAS,
  SECTOR_MAX,
  cambiosDelMapa,
  celdaConFlecha,
  choques,
  estaUbicada,
  mesaEn,
  moverMesa,
  nombreCelda,
  normalizarSector,
  primeraCeldaLibre,
  sectoresDe,
  type Celda,
} from "@/lib/salon/mapa";
import type { FormaMesa, Mesa } from "@/types/api";
import { cn } from "@/lib/utils";

/** Celda del editor: con 2 px de margen, cada mesa es un blanco de 44 px. */
const CELDA = 48;
const MARGEN = 2;

interface EditorMapaProps {
  mesas: Mesa[];
  /** El servidor guardó el mapa: devuelve todas las mesas del local. */
  onGuardado: (mesas: Mesa[]) => void;
}

/**
 * Editor del mapa del salón (ADR-024), sin librería de arrastrar y soltar: se elige una mesa
 * (clic, toque o Tab + Enter) y después se toca una celda o se mueve con las flechas. El panel
 * de al lado cambia la forma y el sector. "Guardar mapa" manda todo junto.
 */
export function EditorMapa({ mesas, onGuardado }: EditorMapaProps) {
  const [borrador, setBorrador] = useState<Mesa[]>(mesas);
  const [seleccionada, setSeleccionada] = useState<number | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Mesa a la que hay que devolverle el foco después de un cambio (pasa de la bandeja al mapa y al revés). */
  const [foco, setFoco] = useState<number | null>(null);
  const botones = useRef(new Map<number, HTMLButtonElement>());

  // Si el padre recarga las mesas (otra pestaña, alta de una mesa), se arranca de lo guardado.
  useEffect(() => {
    setBorrador(mesas);
  }, [mesas]);

  useEffect(() => {
    if (foco == null) return;
    botones.current.get(foco)?.focus();
    setFoco(null);
  }, [foco, borrador]);

  const ordenadas = useMemo(() => [...borrador].sort((a, b) => a.numero - b.numero), [borrador]);
  const ubicadas = ordenadas.filter(estaUbicada);
  const sinUbicar = ordenadas.filter((m) => !estaUbicada(m));
  const sectores = useMemo(() => sectoresDe(borrador), [borrador]);
  const actual = borrador.find((m) => m.id === seleccionada) ?? null;
  const cambios = cambiosDelMapa(mesas, borrador);
  const hayCambios = cambios.length > 0;

  const anunciar = (texto: string) => setAnuncio(texto);

  const seleccionar = (m: Mesa) => {
    if (seleccionada === m.id) {
      setSeleccionada(null);
      anunciar(`Mesa ${m.numero} sin seleccionar.`);
      return;
    }
    setSeleccionada(m.id);
    anunciar(
      `Mesa ${m.numero} seleccionada${estaUbicada(m) ? `, en ${nombreCelda({ x: m.posX, y: m.posY })}` : ", sin ubicar"}. ` +
        "Tocá una celda o usá las flechas para moverla."
    );
  };

  const mover = (id: number, destino: Celda | null) => {
    const m = borrador.find((x) => x.id === id);
    if (!m) return;
    const ocupante = destino ? mesaEn(borrador, destino.x, destino.y, id) : undefined;
    setBorrador((b) => moverMesa(b, id, destino));
    setError(null);
    setFoco(id);
    if (!destino) anunciar(`Mesa ${m.numero} sin ubicar.`);
    else if (ocupante) anunciar(`Mesa ${m.numero} en ${nombreCelda(destino)}; la mesa ${ocupante.numero} pasó a su lugar.`);
    else anunciar(`Mesa ${m.numero} en ${nombreCelda(destino)}.`);
  };

  const editar = (id: number, cambio: Partial<Pick<Mesa, "forma" | "sector">>) =>
    setBorrador((b) => b.map((m) => (m.id === id ? { ...m, ...cambio } : m)));

  const alTocarLienzo = (e: MouseEvent<HTMLDivElement>) => {
    if (seleccionada == null) {
      anunciar("Primero elegí una mesa.");
      return;
    }
    const caja = e.currentTarget.getBoundingClientRect();
    const x = Math.floor((e.clientX - caja.left) / CELDA);
    const y = Math.floor((e.clientY - caja.top) / CELDA);
    if (x < 0 || y < 0 || x >= MAPA_COLUMNAS || y >= MAPA_FILAS) return;
    mover(seleccionada, { x, y });
  };

  const alTeclear = (e: KeyboardEvent<HTMLButtonElement>, m: Mesa) => {
    if (e.key === "Escape") {
      if (seleccionada != null) {
        e.preventDefault();
        setSeleccionada(null);
        anunciar("Ninguna mesa seleccionada.");
      }
      return;
    }
    if (seleccionada !== m.id) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      mover(m.id, null);
      return;
    }
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    if (!estaUbicada(m)) {
      const libre = primeraCeldaLibre(borrador);
      if (libre) mover(m.id, libre);
      else anunciar("El mapa está lleno.");
      return;
    }
    const destino = celdaConFlecha({ x: m.posX, y: m.posY }, e.key);
    if (destino) mover(m.id, destino);
    else anunciar(`Mesa ${m.numero}: ya está en el borde del mapa.`);
  };

  const guardar = async () => {
    const repetidas = choques(borrador);
    if (repetidas.length > 0) {
      setError(`Las mesas ${repetidas[0][0]} y ${repetidas[0][1]} están en el mismo lugar.`);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      const guardadas = await mesasApi.guardarMapa(
        borrador.map((m) => ({
          id: m.id,
          posX: m.posX ?? null,
          posY: m.posY ?? null,
          forma: m.forma ?? "CUADRADA",
          sector: normalizarSector(m.sector),
        }))
      );
      onGuardado(guardadas);
      toast.success("Mapa del salón guardado");
      anunciar("Mapa guardado.");
    } catch (e) {
      setError(getErrorMessage(e) || "No se pudo guardar el mapa");
    } finally {
      setGuardando(false);
    }
  };

  const descartar = () => {
    setBorrador(mesas);
    setSeleccionada(null);
    setError(null);
    anunciar("Se descartaron los cambios del mapa.");
  };

  const botonMesa = (m: Mesa, enMapa: boolean) => {
    const elegida = seleccionada === m.id;
    const forma = m.forma ?? "CUADRADA";
    return (
      <button
        key={m.id}
        ref={(el) => {
          if (el) botones.current.set(m.id, el);
          else botones.current.delete(m.id);
        }}
        type="button"
        aria-pressed={elegida}
        data-testid={`mapa-mesa-${m.numero}`}
        onClick={(e) => {
          e.stopPropagation();
          seleccionar(m);
        }}
        onKeyDown={(e) => alTeclear(e, m)}
        className={cn(
          "flex items-center justify-center border-2 font-condensed text-lg font-bold tabular-nums transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring/50",
          enMapa ? "absolute" : "relative size-11",
          // En el editor todas ocupan la celda entera (blanco de 44 px); la forma se ve en el borde.
          forma === "REDONDA" ? "rounded-full" : forma === "RECTANGULAR" ? "rounded-none" : "rounded-md",
          elegida
            ? "border-foreground bg-primary text-primary-foreground"
            : m.disponible === false
              ? "border-dashed border-foreground/50 bg-card text-foreground"
              : "border-secondary bg-secondary text-secondary-foreground dark:border-foreground/60 dark:bg-accent"
        )}
        style={
          enMapa && estaUbicada(m)
            ? {
                left: m.posX * CELDA + MARGEN,
                top: m.posY * CELDA + MARGEN,
                width: CELDA - MARGEN * 2,
                height: CELDA - MARGEN * 2,
              }
            : undefined
        }
      >
        <span className="sr-only">Mesa </span>
        {m.numero}
        {enMapa && estaUbicada(m) ? <span className="sr-only">, {nombreCelda({ x: m.posX, y: m.posY })}</span> : null}
        {m.disponible === false ? <span className="sr-only">, fuera de servicio</span> : null}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Elegí una mesa y tocá dónde va, o movela con las flechas del teclado. Escape suelta la mesa y Suprimir la saca
        del mapa. Los mozos ven este mapa en su pantalla.
      </p>

      {/* Anuncios para lectores de pantalla: cada movimiento se lee en voz alta. */}
      <p aria-live="polite" role="status" className="sr-only" data-testid="anuncio-mapa">
        {anuncio}
      </p>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="max-w-full overflow-auto rounded-md border border-border" data-testid="lienzo-mapa">
            {/* Lienzo: el clic en una celda vacía mueve la mesa elegida. Con teclado se usan las flechas. */}
            <div
              className="relative"
              onClick={alTocarLienzo}
              style={{
                width: MAPA_COLUMNAS * CELDA,
                height: MAPA_FILAS * CELDA,
                backgroundImage:
                  "linear-gradient(to right, var(--border) 1px, transparent 1px), linear-gradient(to bottom, var(--border) 1px, transparent 1px)",
                backgroundSize: `${CELDA}px ${CELDA}px`,
              }}
            >
              {ubicadas.map((m) => botonMesa(m, true))}
            </div>
          </div>

          <section aria-labelledby="mapa-sin-ubicar" className="rounded-md border border-dashed border-border p-3">
            <h2 id="mapa-sin-ubicar" className="mb-2 text-sm font-semibold">
              Sin ubicar
            </h2>
            {sinUbicar.length === 0 ? (
              <p className="text-xs text-muted-foreground">Todas las mesas están en el mapa.</p>
            ) : (
              <div className="flex flex-wrap gap-2" data-testid="bandeja-sin-ubicar">
                {sinUbicar.map((m) => botonMesa(m, false))}
              </div>
            )}
          </section>
        </div>

        <aside aria-label="Mesa elegida" className="flex flex-col gap-3 rounded-md border border-border p-4 lg:w-72">
          {actual ? (
            <>
              <h2 className="text-base font-semibold">Mesa {actual.numero}</h2>
              <p className="text-xs text-muted-foreground">
                {estaUbicada(actual) ? `En ${nombreCelda({ x: actual.posX, y: actual.posY })}` : "Sin ubicar"} · para{" "}
                {actual.capacidad}
              </p>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mapa-forma">Forma</Label>
                <NativeSelect
                  id="mapa-forma"
                  className="h-10"
                  value={actual.forma ?? "CUADRADA"}
                  onChange={(e) => editar(actual.id, { forma: e.target.value as FormaMesa })}
                >
                  {FORMAS.map((f) => (
                    <option key={f.valor} value={f.valor}>
                      {f.nombre}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="mapa-sector">Sector</Label>
                <Input
                  id="mapa-sector"
                  className="h-10"
                  list="mapa-sectores"
                  maxLength={SECTOR_MAX}
                  placeholder="Salón, Vereda, Patio…"
                  autoComplete="off"
                  value={actual.sector ?? ""}
                  onChange={(e) => editar(actual.id, { sector: e.target.value })}
                />
                <datalist id="mapa-sectores">
                  {sectores.map((s) => (
                    <option key={s} value={s} />
                  ))}
                </datalist>
              </div>
              {estaUbicada(actual) ? (
                <Button type="button" variant="outline" onClick={() => mover(actual.id, null)}>
                  <X aria-hidden="true" />
                  Sacar del mapa
                </Button>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Elegí una mesa para ubicarla o cambiarle la forma y el sector.</p>
          )}
        </aside>
      </div>

      {error ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => void guardar()} disabled={guardando || !hayCambios}>
          {guardando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
          Guardar mapa
        </Button>
        <Button type="button" variant="outline" onClick={descartar} disabled={guardando || !hayCambios}>
          <Undo2 aria-hidden="true" />
          Descartar cambios
        </Button>
        <span className="text-xs text-muted-foreground" data-testid="cambios-mapa">
          {hayCambios ? `${cambios.length} ${cambios.length === 1 ? "mesa cambiada" : "mesas cambiadas"} sin guardar` : "Sin cambios"}
        </span>
      </div>
    </div>
  );
}
