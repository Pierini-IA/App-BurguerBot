"use client";

/**
 * Flujo de estados del local (ADR-017), compartido por todas las pantallas: se pide una vez por
 * local a `GET /api/local/estados` y queda en memoria. Mientras carga, o si falla, se usa la
 * plantilla Clásico (`FLUJO_CLASICO`), así nada queda sin nombres ni botones.
 *
 * Se refresca cuando el admin guarda la configuración (`publicarFlujoEstados`) o cuando llega el
 * evento `/topic/pedidos/{tel}/estados` por WebSocket (`invalidarFlujoEstados`).
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { estadosApi } from "@/lib/api/estados";
import { FLUJO_CLASICO } from "@/lib/pedidos/flujo";
import { useLocalOpcional } from "@/lib/context/LocalContext";
import type { FlujoEstados } from "@/types/estados";

const PROPIO = "__propio__";
const cache = new Map<string, FlujoEstados>();
const enCurso = new Set<string>();
const oyentes = new Set<() => void>();

function clave(telefonoLocal: string | null | undefined): string {
  return telefonoLocal || PROPIO;
}

function avisar() {
  oyentes.forEach((o) => o());
}

function cargar(telefonoLocal: string | null | undefined) {
  const key = clave(telefonoLocal);
  if (enCurso.has(key)) return;
  enCurso.add(key);
  estadosApi
    .get(telefonoLocal)
    .then((flujo) => {
      // Una respuesta sin fases (backend viejo, mock genérico) no pisa el respaldo Clásico.
      if (!flujo || !Array.isArray(flujo.fases) || !Array.isArray(flujo.transiciones)) return;
      cache.set(key, flujo);
      avisar();
    })
    .catch(() => {
      /* sin flujo: queda el Clásico de respaldo */
    })
    .finally(() => enCurso.delete(key));
}

/** El admin guardó: todas las pantallas abiertas ven lo nuevo sin volver a pedirlo. */
export function publicarFlujoEstados(telefonoLocal: string | null | undefined, flujo: FlujoEstados) {
  cache.set(clave(telefonoLocal), flujo);
  if (telefonoLocal) cache.set(PROPIO, flujo);
  avisar();
}

/** Otro dispositivo cambió la configuración: se vuelve a pedir. */
export function invalidarFlujoEstados(telefonoLocal: string | null | undefined) {
  cargar(telefonoLocal);
  if (telefonoLocal) cargar(null);
}

/**
 * Flujo del local (el del usuario, o el de `telefonoLocal` si se indica). Nunca es null: si
 * todavía no llegó, devuelve la plantilla Clásico.
 */
export function useFlujoEstados(telefonoLocal?: string | null): FlujoEstados {
  const local = useLocalOpcional();
  const telefono = telefonoLocal ?? local?.telefonoLocal ?? null;
  const key = clave(telefono);

  useEffect(() => {
    if (!cache.has(key)) cargar(telefono);
  }, [key, telefono]);

  // useSyncExternalStore y no "leer la caché + forzar un render": con React Compiler activado
  // (next.config.ts) el `cache.get(key)` del render se memoizaba por `key` y la pantalla se
  // quedaba con Clásico aunque el flujo del local ya hubiera llegado.
  const suscribir = useCallback((avisarCambio: () => void) => {
    oyentes.add(avisarCambio);
    return () => {
      oyentes.delete(avisarCambio);
    };
  }, []);
  const leer = useCallback(() => cache.get(key) ?? FLUJO_CLASICO, [key]);
  return useSyncExternalStore(suscribir, leer, () => FLUJO_CLASICO);
}
