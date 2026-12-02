"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useLocal } from "@/lib/context/LocalContext";
import { EstadoPedido, type Pedido } from "@/types/api";
import { usePedidosEnVivo } from "@/lib/cocina/usePedidosEnVivo";
import { useReloj } from "@/lib/cocina/useReloj";
import type { AccionPedido } from "@/lib/cocina/acciones";
import { AvisoSinConexion, BarraOperativa } from "@/components/operativo/BarraOperativa";
import { TableroOperativo } from "@/components/operativo/TableroOperativo";
import { columnasMostrador } from "@/lib/cocina/columnas";
import { useFlujoEstados } from "@/lib/hooks/useFlujoEstados";
import { ConfirmarCancelacion } from "@/components/operativo/ConfirmarCancelacion";
import { NuevoPedidoDialog } from "@/components/pedidos/nuevo-pedido-dialog";
import { Rol } from "@/types/usuario";
import { Plus } from "lucide-react";
import { TicketComanda } from "./TicketComanda";

/**
 * Vista de Mostrador, tablet-first: columnas En cocina → Listos → En camino,
 * impresión de comanda (~80 mm) y las acciones del rol (MOSTRADOR: Marcar en
 * camino —solo delivery— y Entregar; ADR-007).
 */
export function MostradorBoard() {
  const { telefonoLocal, nombreLocal } = useLocal();
  const { user } = useAuth();
  const ahoraMs = useReloj();
  const [imprimir, setImprimir] = useState<{ pedido: Pedido; reimpresion: boolean } | null>(null);
  const [aCancelar, setACancelar] = useState<{ pedido: Pedido; accion: AccionPedido } | null>(null);
  const yaImpresos = useRef<Set<number>>(new Set());
  const [nuevoPedido, setNuevoPedido] = useState(false);
  // COCINA ve el mostrador en solo lectura: cargar pedidos es de MOSTRADOR y ADMIN.
  const puedeCargar = user?.rol === Rol.MOSTRADOR || user?.rol === Rol.ADMIN || user?.rol === Rol.SUPERADMIN;

  const { pedidos, cargando, error, conectado, procesando, recien, cargar, ejecutar } = usePedidosEnVivo({
    telefonoLocal,
  });

  // Dispara la impresión una vez que la comanda está en el DOM.
  useEffect(() => {
    if (!imprimir) return;
    const t = window.setTimeout(() => {
      window.print();
      yaImpresos.current.add(imprimir.pedido.id);
      setImprimir(null);
    }, 60);
    return () => window.clearTimeout(t);
  }, [imprimir]);

  const flujo = useFlujoEstados(telefonoLocal);
  const columnas = useMemo(() => columnasMostrador(flujo, pedidos), [flujo, pedidos]);

  const listos = pedidos.filter((p) => p.estado === EstadoPedido.LISTO).length;
  const enCamino = pedidos.filter((p) => p.estado === EstadoPedido.EN_CAMINO).length;

  const onAccion = (pedido: Pedido, accion: AccionPedido) => {
    if (accion.confirmar) setACancelar({ pedido, accion });
    else void ejecutar(pedido, accion);
  };

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <BarraOperativa
        titulo={nombreLocal ?? "Mostrador"}
        seccion="Mostrador"
        conectado={conectado}
        metricas={[
          { numero: String(listos), etiqueta: "listos" },
          { numero: String(enCamino), etiqueta: "en camino" },
        ]}
        acciones={
          puedeCargar ? (
            <button
              type="button"
              onClick={() => setNuevoPedido(true)}
              className="mr-2 inline-flex h-14 items-center gap-2 rounded-md bg-primary px-4 font-medium text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/50 [&_svg]:size-5"
            >
              <Plus aria-hidden="true" />
              Nuevo pedido
            </button>
          ) : null
        }
      />
      {!conectado && !cargando && <AvisoSinConexion />}

      <TableroOperativo
        titulo="Pedidos del mostrador"
        columnas={columnas}
        pedidos={pedidos}
        variante="mostrador"
        rol={user?.rol}
        flujo={flujo}
        ahoraMs={ahoraMs}
        cargando={cargando}
        error={error}
        onReintentar={() => void cargar()}
        procesando={procesando}
        recien={recien}
        onAccion={onAccion}
        onImprimir={(pedido) => setImprimir({ pedido, reimpresion: yaImpresos.current.has(pedido.id) })}
      />

      <ConfirmarCancelacion
        pedido={aCancelar?.pedido ?? null}
        onCerrar={() => setACancelar(null)}
        onConfirmar={(p) => {
          if (aCancelar) void ejecutar(p, aCancelar.accion);
          setACancelar(null);
        }}
      />

      {puedeCargar && (
        <NuevoPedidoDialog open={nuevoPedido} onOpenChange={setNuevoPedido} telefonoLocal={telefonoLocal} />
      )}

      {/* Comanda oculta en pantalla (0 de alto). Al imprimir, `.comanda-print` de globals.css la muestra. */}
      {imprimir && (
        <div className="h-0 overflow-hidden" aria-hidden="true">
          <TicketComanda pedido={imprimir.pedido} nombreLocal={nombreLocal} reimpresion={imprimir.reimpresion} />
        </div>
      )}
    </div>
  );
}
