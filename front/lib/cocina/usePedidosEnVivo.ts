"use client";

/**
 * Estado compartido de los tableros de Cocina y Mostrador: carga inicial, merge
 * de eventos del WebSocket (`usePedidosSocket`, sin cambiar su contrato),
 * resincronización al reconectar, polling de respaldo sin socket y ejecución de
 * acciones con manejo de 403/409 por toast.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cocinaApi } from "@/lib/api/cocina";
import { usePedidosSocket } from "@/lib/hooks/usePedidosSocket";
import type { Pedido } from "@/types/api";
import { ESTADOS_ACTIVOS, ejecutarAccion, type AccionPedido } from "./acciones";
import { mensajeErrorAccion } from "./errores";
import { invalidarFlujoEstados, useFlujoEstados } from "@/lib/hooks/useFlujoEstados";
import { nombreEstado } from "@/lib/pedidos/flujo";


function porHora(a: Pedido, b: Pedido): number {
  return new Date(a.horaPedido).getTime() - new Date(b.horaPedido).getTime();
}

interface Opciones {
  telefonoLocal: string | null;
  /** Se llama cuando entra un pedido nuevo por el socket (ej. para sonar). */
  onNuevo?: (pedido: Pedido) => void;
}

export function usePedidosEnVivo({ telefonoLocal, onNuevo }: Opciones) {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [procesando, setProcesando] = useState<ReadonlySet<number>>(new Set());
  const [recien, setRecien] = useState<ReadonlySet<number>>(new Set());
  const flujo = useFlujoEstados(telefonoLocal);

  const cargar = useCallback(async () => {
    if (!telefonoLocal) return;
    try {
      setError(null);
      const data = await cocinaApi.getPedidosActivos(telefonoLocal);
      setPedidos(data.filter((p) => ESTADOS_ACTIVOS.has(p.estado)).sort(porHora));
    } catch (e) {
      const err = mensajeErrorAccion(e);
      setError(err.status === undefined && err.mensaje.startsWith("No hay conexión") ? err.mensaje : "No se pudieron cargar los pedidos.");
    } finally {
      setCargando(false);
    }
  }, [telefonoLocal]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const aplicar = useCallback((p: Pedido) => {
    setPedidos((prev) => {
      if (!ESTADOS_ACTIVOS.has(p.estado)) return prev.filter((x) => x.id !== p.id);
      const existe = prev.some((x) => x.id === p.id);
      return (existe ? prev.map((x) => (x.id === p.id ? p : x)) : [...prev, p]).sort(porHora);
    });
  }, []);

  const marcarRecien = useCallback((id: number) => {
    setRecien((prev) => new Set(prev).add(id));
    window.setTimeout(() => {
      setRecien((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 4000);
  }, []);

  const onNuevoRef = useRef(onNuevo);
  useEffect(() => {
    onNuevoRef.current = onNuevo;
  });

  const { conectado } = usePedidosSocket({
    telefonoLocal,
    onNuevoPedido: (p) => {
      aplicar(p);
      marcarRecien(p.id);
      onNuevoRef.current?.(p);
    },
    onActualizacion: aplicar,
    onModificado: aplicar,
    onCancelado: (p) => setPedidos((prev) => prev.filter((x) => x.id !== p.id)),
    // El admin cambió los estados del local (ADR-017): nombres, colores y botones nuevos.
    onEstadosActualizados: () => invalidarFlujoEstados(telefonoLocal),
  });

  // Al reconectar, resincronizar por si se perdió algún evento.
  const estabaConectado = useRef(conectado);
  useEffect(() => {
    if (conectado && !estabaConectado.current) void cargar();
    estabaConectado.current = conectado;
  }, [conectado, cargar]);

  // Respaldo: sin socket, refrescar cada 15 s.
  useEffect(() => {
    if (conectado) return;
    const id = window.setInterval(() => void cargar(), 15000);
    return () => window.clearInterval(id);
  }, [conectado, cargar]);

  const ejecutar = useCallback(
    async (pedido: Pedido, accion: AccionPedido) => {
      setProcesando((prev) => new Set(prev).add(pedido.id));
      try {
        const actualizado = await ejecutarAccion(pedido.id, accion.accion);
        aplicar(actualizado);
        toast.success(`Pedido #${pedido.id} ${nombreEstado(flujo, accion.destino).toLocaleLowerCase("es-AR")}`);
      } catch (e) {
        const err = mensajeErrorAccion(e, pedido.id);
        toast.error(err.mensaje);
        if (err.resincronizar) void cargar();
      } finally {
        setProcesando((prev) => {
          const next = new Set(prev);
          next.delete(pedido.id);
          return next;
        });
      }
    },
    [aplicar, cargar, flujo]
  );

  return { pedidos, cargando, error, conectado, procesando, recien, cargar, ejecutar };
}
