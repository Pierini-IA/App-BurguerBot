"use client";

import { useEffect, useMemo, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useLocal } from "@/lib/context/LocalContext";
import { EstadoPedido, type Pedido } from "@/types/api";
import { tiempoTranscurrido } from "@/lib/cocina/tiempo";
import { sonarPedidoNuevo } from "@/lib/cocina/sonido";
import { usePedidosEnVivo } from "@/lib/cocina/usePedidosEnVivo";
import { useReloj } from "@/lib/cocina/useReloj";
import type { AccionPedido } from "@/lib/cocina/acciones";
import { AvisoSinConexion, BarraOperativa, CLASE_BOTON_ICONO } from "@/components/operativo/BarraOperativa";
import { TableroOperativo, type ColumnaTablero } from "@/components/operativo/TableroOperativo";
import { ConfirmarCancelacion } from "@/components/operativo/ConfirmarCancelacion";

const CLAVE_SONIDO = "cocina_sonido";

const COLUMNAS: ColumnaTablero[] = [
  {
    id: "nuevos",
    titulo: "Nuevos",
    estados: [EstadoPedido.PENDIENTE, EstadoPedido.CONFIRMADO],
    vacio: "No hay pedidos nuevos.",
    acento: "marca",
  },
  {
    id: "preparacion",
    titulo: "En preparación",
    estados: [EstadoPedido.EN_PREPARACION],
    vacio: "Nada en la plancha.",
    acento: "neutro",
  },
  {
    id: "listos",
    titulo: "Listos",
    estados: [EstadoPedido.LISTO],
    vacio: "Ningún pedido esperando retiro.",
    acento: "hecho",
  },
];

const EN_COLA = new Set<EstadoPedido>([EstadoPedido.PENDIENTE, EstadoPedido.CONFIRMADO, EstadoPedido.EN_PREPARACION]);

/**
 * Panel de Cocina, tablet-first: columnas Nuevos → En preparación → Listos,
 * tiempo transcurrido grande por pedido y botones de 56 px con las acciones que
 * el rol puede hacer (COCINA: Empezar y Marcar listo; ADR-007).
 */
export function CocinaBoard() {
  const { telefonoLocal, nombreLocal } = useLocal();
  const { user } = useAuth();
  const ahoraMs = useReloj();
  const [sonido, setSonido] = useState(true);
  const [aCancelar, setACancelar] = useState<{ pedido: Pedido; accion: AccionPedido } | null>(null);

  // Preferencia de sonido (por dispositivo).
  useEffect(() => {
    try {
      const guardado = localStorage.getItem(CLAVE_SONIDO);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- se lee una vez de localStorage al montar
      if (guardado !== null) setSonido(guardado === "1");
    } catch {
      /* sin localStorage: queda en el default */
    }
  }, []);

  const cambiarSonido = () => {
    const nuevo = !sonido;
    setSonido(nuevo);
    try {
      localStorage.setItem(CLAVE_SONIDO, nuevo ? "1" : "0");
    } catch {
      /* ignora */
    }
    if (nuevo) sonarPedidoNuevo(); // confirma y desbloquea el audio del navegador
  };

  const { pedidos, cargando, error, conectado, procesando, recien, cargar, ejecutar } = usePedidosEnVivo({
    telefonoLocal,
    onNuevo: () => {
      if (sonido) sonarPedidoNuevo();
    },
  });

  // La cocina no sigue los pedidos que ya salieron (EN_CAMINO).
  const deCocina = useMemo(() => pedidos.filter((p) => p.estado !== EstadoPedido.EN_CAMINO), [pedidos]);

  const enCola = deCocina.filter((p) => EN_COLA.has(p.estado));
  const masViejo = enCola.length ? tiempoTranscurrido(enCola[0].horaPedido, ahoraMs) : "—";

  const onAccion = (pedido: Pedido, accion: AccionPedido) => {
    if (accion.confirmar) setACancelar({ pedido, accion });
    else void ejecutar(pedido, accion);
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <BarraOperativa
        titulo={nombreLocal ?? "Cocina"}
        seccion="Cocina"
        conectado={conectado}
        metricas={[
          { numero: String(enCola.length), etiqueta: "en cola" },
          { numero: masViejo, etiqueta: "más viejo" },
        ]}
        acciones={
          <button
            type="button"
            onClick={cambiarSonido}
            aria-label={sonido ? "Silenciar avisos de pedidos" : "Activar avisos de pedidos"}
            aria-pressed={sonido}
            className={CLASE_BOTON_ICONO}
          >
            {sonido ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </button>
        }
      />
      {!conectado && !cargando && <AvisoSinConexion />}

      <TableroOperativo
        titulo="Pedidos de cocina"
        columnas={COLUMNAS}
        pedidos={deCocina}
        variante="cocina"
        rol={user?.rol}
        ahoraMs={ahoraMs}
        cargando={cargando}
        error={error}
        onReintentar={() => void cargar()}
        procesando={procesando}
        recien={recien}
        onAccion={onAccion}
      />

      <ConfirmarCancelacion
        pedido={aCancelar?.pedido ?? null}
        onCerrar={() => setACancelar(null)}
        onConfirmar={(p) => {
          if (aCancelar) void ejecutar(p, aCancelar.accion);
          setACancelar(null);
        }}
      />
    </div>
  );
}
