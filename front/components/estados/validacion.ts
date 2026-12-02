/**
 * Reglas del editor de estados (ADR-017), las mismas que valida el backend
 * (`EstadosLocalService`): el 400 del servidor sigue siendo la autoridad. Módulo puro.
 */

import { EstadoPedido } from "@/types/api";
import type { FaseEditable, FaseLocal, FasePedido, FlujoEstados } from "@/types/estados";

export const MAX_NOMBRE = 30;
export const MAX_AVISO = 300;
export const VARIABLES = ["{nombre}", "{numero}", "{local}", "{total}"] as const;

/** Qué significa cada variable (ayuda del editor). */
export const AYUDA_VARIABLE: Record<(typeof VARIABLES)[number], string> = {
  "{nombre}": "nombre del cliente",
  "{numero}": "número de pedido",
  "{local}": "nombre del local",
  "{total}": "total del pedido",
};

export interface ErroresFase {
  nombre?: string;
  aviso?: string;
}

export interface ResultadoValidacion {
  porFase: Partial<Record<FasePedido, ErroresFase>>;
  general?: string;
  valido: boolean;
}

export function aEditables(flujo: FlujoEstados): FaseEditable[] {
  return flujo.fases.map((f) => ({
    fase: f.fase,
    nombre: f.nombre,
    color: f.color,
    avisoActivo: f.avisoActivo,
    avisoTexto: f.avisoTexto,
    salteado: f.salteado,
  }));
}

/** El flujo con los cambios del borrador aplicados (para la vista previa). */
export function conBorrador(flujo: FlujoEstados, fases: FaseEditable[]): FlujoEstados {
  return {
    ...flujo,
    fases: flujo.fases.map((f): FaseLocal => {
      const b = fases.find((x) => x.fase === f.fase);
      return b ? { ...f, ...b } : f;
    }),
  };
}

export function validar(fases: FaseEditable[], meta: FaseLocal[]): ResultadoValidacion {
  const porFase: ResultadoValidacion["porFase"] = {};
  const info = (fase: FasePedido) => meta.find((m) => m.fase === fase);

  for (const f of fases) {
    const e: ErroresFase = {};
    const nombre = f.nombre.replace(/\s+/g, " ").trim();
    if (!nombre) e.nombre = "Poné un nombre.";
    else if (nombre.length > MAX_NOMBRE) e.nombre = `Hasta ${MAX_NOMBRE} caracteres.`;

    const texto = (f.avisoTexto ?? "").trim();
    if (texto.length > MAX_AVISO) e.aviso = `Hasta ${MAX_AVISO} caracteres.`;
    else if (f.avisoActivo && info(f.fase)?.avisable === false) e.aviso = "Esta fase no lleva aviso.";
    else if (f.avisoActivo && !texto) e.aviso = "Escribí el aviso o apagalo.";
    else {
      const desconocida = (texto.match(/\{[^{}]*\}/g) ?? []).find(
        (v) => !(VARIABLES as readonly string[]).includes(v)
      );
      if (desconocida) e.aviso = `${desconocida} no es una variable. Podés usar ${VARIABLES.join(", ")}.`;
    }
    if (e.nombre || e.aviso) porFase[f.fase] = e;
  }

  const prep = fases.find((f) => f.fase === EstadoPedido.EN_PREPARACION);
  const listo = fases.find((f) => f.fase === EstadoPedido.LISTO);
  const general =
    prep?.salteado && listo?.salteado
      ? `No podés saltear «${prep.nombre}» y «${listo.nombre}» a la vez: el pedido tiene que pasar por uno de los dos.`
      : undefined;

  return { porFase, general, valido: Object.keys(porFase).length === 0 && !general };
}

/** Datos de ejemplo de la vista previa del aviso. */
export const EJEMPLO = { nombre: "Ana", numero: 128, total: "$ 12.500" };

/** Texto del aviso como lo recibe el cliente (mismo reemplazo que el backend). */
export function renderizarAviso(texto: string, local: string): string {
  return texto
    .replaceAll("{nombre}", EJEMPLO.nombre)
    .replaceAll("{numero}", String(EJEMPLO.numero))
    .replaceAll("{local}", local)
    .replaceAll("{total}", EJEMPLO.total)
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
