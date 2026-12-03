"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { salonApi, type MesaSalon } from "@/lib/api/salon";
import { getErrorMessage } from "@/lib/api/axios";
import { crearSalonClient } from "@/lib/ws/salonSocket";
import { defaults } from "@/lib/config/defaults";
import { mesasConNuevasListas } from "./comanda";
import { almacenDelNavegador, claveCacheMesas, esErrorDeRed, guardarCache, leerCache } from "./offline";

/** Con WebSocket se refresca igual cada tanto (por si se perdió un aviso); sin él, más seguido. */
const REFRESCO_CONECTADO_MS = 45_000;
const REFRESCO_SIN_CONEXION_MS = 15_000;
/** Sin red se reintenta más seguido: apenas vuelve, sale la cola de comandas (ADR-024). */
const REINTENTO_SIN_RED_MS = 8_000;

interface UseSalonOpts {
  telefonoLocal: string | null;
  /** Se llama cuando una mesa pasa a tener una comanda lista que antes no tenía. */
  onComandaLista?: (mesa: MesaSalon) => void;
}

const navegadorEnLinea = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

/**
 * Mesas del salón en vivo: carga inicial, aviso por WebSocket y refresco de respaldo.
 * `version` cambia con cada refresco, así la mesa abierta también vuelve a pedir su detalle.
 *
 * Sin conexión (ADR-024): si la carga falla por la red se muestran las mesas de la última carga
 * buena (`desdeCache` = cuándo se guardaron) y se sigue reintentando. `enLinea` es `false`
 * mientras el navegador diga que está offline o el último pedido haya fallado por la red.
 */
export function useSalon({ telefonoLocal, onComandaLista }: UseSalonOpts) {
  const [mesas, setMesas] = useState<MesaSalon[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conectado, setConectado] = useState(false);
  const [version, setVersion] = useState(0);
  const [online, setOnline] = useState(true);
  const [sinRed, setSinRed] = useState(false);
  /** Epoch ms de los datos que se están mostrando si vienen de la caché o de antes del corte. */
  const [desdeCache, setDesdeCache] = useState<number | null>(null);

  const previas = useRef<MesaSalon[] | null>(null);
  const ultimaCarga = useRef<number | null>(null);
  const telefono = useRef(telefonoLocal);
  const avisar = useRef(onComandaLista);
  useEffect(() => {
    avisar.current = onComandaLista;
    telefono.current = telefonoLocal;
  });

  const cargar = useCallback(async () => {
    try {
      const data = await salonApi.mesas();
      if (previas.current) mesasConNuevasListas(previas.current, data).forEach((m) => avisar.current?.(m));
      previas.current = data;
      ultimaCarga.current = Date.now();
      guardarCache(almacenDelNavegador(), claveCacheMesas(telefono.current), data, ultimaCarga.current);
      setMesas(data);
      setError(null);
      setSinRed(false);
      setDesdeCache(null);
    } catch (e) {
      if (!esErrorDeRed(e)) {
        // El servidor contestó (con error): hay red.
        setSinRed(false);
        setError(getErrorMessage(e));
        return;
      }
      setSinRed(true);
      if (previas.current) {
        // Ya había mesas en pantalla: se quedan, con la hora de la última carga buena.
        setDesdeCache(ultimaCarga.current);
        return;
      }
      const cache = leerCache<MesaSalon[]>(almacenDelNavegador(), claveCacheMesas(telefono.current));
      if (cache) {
        previas.current = cache.datos;
        ultimaCarga.current = cache.guardadoEn;
        setMesas(cache.datos);
        setDesdeCache(cache.guardadoEn);
        setError(null);
      } else {
        setError("Sin conexión y todavía no hay mesas guardadas en este celular.");
      }
    } finally {
      setCargando(false);
    }
  }, []);

  const refrescar = useCallback(() => {
    setVersion((v) => v + 1);
    return cargar();
  }, [cargar]);

  /** Lo llama la cola de comandas cuando un envío falla por la red. */
  const marcarSinRed = useCallback(() => {
    setSinRed(true);
    setDesdeCache((d) => d ?? ultimaCarga.current);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // El navegador avisa cuando se corta o vuelve la red: al volver se recarga enseguida.
  useEffect(() => {
    setOnline(navegadorEnLinea());
    const alVolver = () => {
      setOnline(true);
      void refrescar();
    };
    const alCortarse = () => setOnline(false);
    window.addEventListener("online", alVolver);
    window.addEventListener("offline", alCortarse);
    return () => {
      window.removeEventListener("online", alVolver);
      window.removeEventListener("offline", alCortarse);
    };
  }, [refrescar]);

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

  const enLinea = online && !sinRed;

  useEffect(() => {
    const id = window.setInterval(
      () => void refrescar(),
      !enLinea ? REINTENTO_SIN_RED_MS : conectado ? REFRESCO_CONECTADO_MS : REFRESCO_SIN_CONEXION_MS
    );
    return () => window.clearInterval(id);
  }, [conectado, enLinea, refrescar]);

  return { mesas, cargando, error, conectado, version, refrescar, enLinea, desdeCache, marcarSinRed };
}
