"use client";

import { useEffect, useRef, useState } from "react";
import type { MesaSalon } from "@/lib/api/salon";
import type { ColaDeMesa } from "@/lib/salon/offline";
import { CELDA_MIN, estaUbicada, limitesMapa, tamCelda } from "@/lib/salon/mapa";
import { TarjetaMesa } from "./TarjetaMesa";

interface MapaSalonProps {
  /** Mesas a dibujar; las que no tienen posición se ignoran (van en "Sin ubicar"). */
  mesas: MesaSalon[];
  ahoraMs: number;
  cola: Map<number, ColaDeMesa>;
}

/** Margen interno de cada celda: separa las mesas y deja el blanco táctil en CELDA_MIN - 8 ≥ 44 px. */
const HUECO = 4;

/**
 * Vista de mapa del mozo (ADR-024): las mesas en su lugar del salón, con la misma tarjeta que la
 * lista. Solo se dibuja el rectángulo que ocupan las mesas y la celda se ajusta al ancho de la
 * pantalla; si no entra con la celda mínima, scrollea en horizontal dentro del mapa (la página no).
 */
export function MapaSalon({ mesas, ahoraMs, cola }: MapaSalonProps) {
  const contenedor = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);

  useEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    const medir = () => setAncho(el.clientWidth);
    medir();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", medir);
      return () => window.removeEventListener("resize", medir);
    }
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ubicadas = mesas.filter(estaUbicada);
  const limites = limitesMapa(ubicadas);
  const celda = limites && ancho > 0 ? tamCelda(ancho, limites.columnas) : CELDA_MIN;

  return (
    <div ref={contenedor} className="w-full overflow-x-auto" data-testid="mapa-salon">
      {limites ? (
        <ul
          aria-label="Mapa del salón"
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${limites.columnas}, ${celda}px)`,
            gridAutoRows: `${celda}px`,
            width: limites.columnas * celda,
          }}
        >
          {ubicadas.map((m) => (
            <li
              key={m.id}
              className="flex items-center justify-center"
              style={{
                gridColumnStart: m.posX - limites.x0 + 1,
                gridRowStart: m.posY - limites.y0 + 1,
                padding: HUECO,
              }}
            >
              <TarjetaMesa mesa={m} ahoraMs={ahoraMs} cola={cola.get(m.id)} enMapa />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
