"use client";

/**
 * Hook para escuchar el inbox en tiempo real (ADR-013). Mismo patrón que `usePedidosSocket`:
 * el callback se lee por referencia, así que cambiarlo no reinicia la conexión.
 */

import { useEffect, useRef, useState } from "react";
import { crearInboxClient } from "@/lib/ws/inboxSocket";
import { defaults } from "@/lib/config/defaults";
import type { EventoInbox } from "@/types/inbox";

export interface UseInboxSocketOpts {
  /** Teléfono del local. Si es falsy, el hook no conecta. */
  telefonoLocal?: string | null;
  enabled?: boolean;
  onEvento?: (evento: EventoInbox) => void;
}

export function useInboxSocket(opts: UseInboxSocketOpts): { conectado: boolean } {
  const { telefonoLocal, enabled = true } = opts;
  const [conectado, setConectado] = useState(false);

  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  useEffect(() => {
    if (!enabled || !telefonoLocal) return;

    const client = crearInboxClient({
      telefonoLocal,
      getToken: () =>
        typeof window !== "undefined" ? localStorage.getItem(defaults.storage.token) : null,
      onConexionCambio: setConectado,
      onEvento: (evento) => optsRef.current.onEvento?.(evento),
    });

    client.activate();

    return () => {
      void client.deactivate();
      setConectado(false);
    };
  }, [telefonoLocal, enabled]);

  return { conectado };
}
