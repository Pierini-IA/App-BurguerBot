"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { salonApi } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import {
  almacenDelNavegador,
  claveCola,
  colaReducer,
  esErrorDeRed,
  guardarCola,
  leerCola,
  siguienteParaEnviar,
  type AccionCola,
  type ComandaEnCola,
} from "./offline";

interface UseColaOpts {
  telefonoLocal: string | null;
  /** Hay red: con `false` la cola espera (salvo "Reintentar ahora"). */
  enLinea: boolean;
  /** La comanda llegó al servidor. */
  onEnviada?: (comanda: ComandaEnCola) => void;
  /** El servidor la rechazó: queda en la cola con el mensaje. */
  onRechazada?: (comanda: ComandaEnCola, mensaje: string) => void;
  /** Falló por la red: la pantalla pasa a "sin conexión". */
  onSinRed?: () => void;
}

/**
 * Cola de comandas sin enviar (ADR-024), guardada en el celular. Con red manda la primera
 * pendiente, espera la respuesta y sigue con la próxima: de a una y en el orden en que se
 * cargaron. Cada una viaja con su `requestId`, así un reintento nunca la duplica.
 */
export function useColaComandas({ telefonoLocal, enLinea, onEnviada, onRechazada, onSinRed }: UseColaOpts) {
  const clave = claveCola(telefonoLocal);
  const [cola, setCola] = useState<ComandaEnCola[]>([]);
  const colaRef = useRef<ComandaEnCola[]>([]);
  const claveRef = useRef(clave);
  const enVuelo = useRef(false);
  const avisos = useRef({ onEnviada, onRechazada, onSinRed });
  useEffect(() => {
    avisos.current = { onEnviada, onRechazada, onSinRed };
  });

  /** Aplica el cambio y lo guarda en el momento (no en un efecto: un cierre de la app no lo pierde). */
  const aplicar = useCallback((accion: AccionCola) => {
    const nueva = colaReducer(colaRef.current, accion);
    colaRef.current = nueva;
    guardarCola(almacenDelNavegador(), claveRef.current, nueva);
    setCola(nueva);
  }, []);

  // La cola es por local: se lee al montar y si cambia el local.
  useEffect(() => {
    claveRef.current = clave;
    const leida = leerCola(almacenDelNavegador(), clave);
    colaRef.current = leida;
    setCola(leida);
  }, [clave]);

  const enviar = useCallback(
    async (id: string) => {
      const comanda = colaRef.current.find((c) => c.id === id);
      if (!comanda || enVuelo.current) return;
      enVuelo.current = true;
      aplicar({ tipo: "enviando", id });
      try {
        await salonApi.enviarComanda(comanda.mesaId, comanda.cuerpo);
        aplicar({ tipo: "enviada", id });
        avisos.current.onEnviada?.(comanda);
      } catch (e) {
        if (esErrorDeRed(e)) {
          aplicar({ tipo: "fallaRed", id });
          avisos.current.onSinRed?.();
        } else {
          const mensaje = getErrorMessage(e);
          aplicar({ tipo: "rechazada", id, error: mensaje });
          avisos.current.onRechazada?.(comanda, mensaje);
        }
      } finally {
        enVuelo.current = false;
      }
    },
    [aplicar]
  );

  // Con red, sale la próxima pendiente. Se vuelve a evaluar cada vez que cambia la cola.
  useEffect(() => {
    if (!enLinea) return;
    const siguiente = siguienteParaEnviar(cola);
    if (siguiente) void enviar(siguiente.id);
  }, [cola, enLinea, enviar]);

  const encolar = useCallback((comanda: ComandaEnCola) => aplicar({ tipo: "encolar", comanda }), [aplicar]);

  /** "Reintentar ahora": vuelve a pendiente y prueba enseguida, aunque la pantalla crea que no hay red. */
  const reintentar = useCallback(
    (id: string) => {
      aplicar({ tipo: "reintentar", id });
      if (!colaRef.current.some((c) => c.estado === "ENVIANDO")) void enviar(id);
    },
    [aplicar, enviar]
  );

  const descartar = useCallback((id: string) => aplicar({ tipo: "descartar", id }), [aplicar]);

  return { cola, encolar, reintentar, descartar };
}
