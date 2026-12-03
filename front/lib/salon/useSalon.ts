"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { salonApi, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import { crearSalonClient } from "@/lib/ws/salonSocket";
import { defaults } from "@/lib/config/defaults";
import { mesasConNuevasListas } from "./comanda";

/** Con WebSocket se refresca igual cada tanto (por si se perdió un aviso); sin él, más seguido. */
const REFRESCO_CONECTADO_MS = 45_000;
const REFRESCO_SIN_CONEXION_MS = 15_000;

interface UseSalonOpts {
  telefonoLocal: string | null;
  /** Se llama cuando una mesa pasa a tener una comanda lista que antes no tenía. */
  onComandaLista?: (mesa: MesaSalon) => void;
}

/**
 * Mesas del salón en vivo: carga inicial, aviso por WebSocket y refresco de respaldo.
 * `version` cambia con cada refresco, así la mesa abierta también vuelve a pedir su detalle.
 */
export function useSalon({ telefonoLocal, onComandaLista }: UseSalonOpts) {
  const [mesas, setMesas] = useState<MesaSalon[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conectado, setConectado] = useState(false);
  const [version, setVersion] = useState(0);

  const previas = useRef<MesaSalon[] | null>(null);
  const avisar = useRef(onComandaLista);
  useEffect(() => {
    avisar.current = onComandaLista;
  });

  const cargar = useCallback(async () => {
    try {
      const data = await salonApi.mesas();
      if (previas.current) mesasConNuevasListas(previas.current, data).forEach((m) => avisar.current?.(m));
      previas.current = data;
      setMesas(data);
      setError(null);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setCargando(false);
    }
  }, []);

  const refrescar = useCallback(() => {
    setVersion((v) => v + 1);
    return cargar();
  }, [cargar]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (!telefonoLocal) return;
    const client = crearSalonClient({
      telefonoLocal,
      getToken: () => (typeof window !== "undefined" ? localStorage.getItem(defaults.storage.token) : null),
      onConexionCambio: setConectado,
      onCambio: () => void refrescar(),
    });
    client.activate();
    return () => {
      void client.deactivate();
      setConectado(false);
    };
  }, [telefonoLocal, refrescar]);

  useEffect(() => {
    const id = window.setInterval(
      () => void refrescar(),
      conectado ? REFRESCO_CONECTADO_MS : REFRESCO_SIN_CONEXION_MS
    );
    return () => window.clearInterval(id);
  }, [conectado, refrescar]);

  return { mesas, cargando, error, conectado, version, refrescar };
}
