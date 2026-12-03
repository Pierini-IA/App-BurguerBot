"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo } from "react";
import { aviso } from "@/lib/salon/aviso";
import { ArrowLeft, LayoutDashboard, LogOut, UsersRound } from "lucide-react";
import { useAuth } from "@/lib/hooks/useAuth";
import { useLocal } from "@/lib/context/LocalContext";
import { useSalon } from "@/lib/salon/useSalon";
import { useColaComandas } from "@/lib/salon/useColaComandas";
import { colaPorMesa, horaDeCache } from "@/lib/salon/offline";
import { useReloj } from "@/lib/cocina/useReloj";
import { ThemeToggle } from "@/components/theme-toggle";
import { Rol } from "@/types/usuario";
import { cn } from "@/lib/utils";
import { MesasGrid } from "./MesasGrid";
import { MesaVista } from "./MesaVista";
import { CargarComanda } from "./CargarComanda";
import { ComandasSinEnviar } from "./ComandasSinEnviar";

const botonBarra =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-md text-frame-foreground transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&_svg]:size-5";

/**
 * Pantalla del mozo. Tres vistas según la URL:
 * - `/mozo`                    → las mesas del salón;
 * - `/mozo?mesa=ID`            → la cuenta de la mesa (comandas, pedir cuenta, cobrar, mover);
 * - `/mozo?mesa=ID&cargar=1`   → armar una comanda y mandarla a cocina.
 */
export function MozoApp() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, logout } = useAuth();
  const { telefonoLocal, nombreLocal } = useLocal();
  const ahoraMs = useReloj(30_000);

  const mesaId = Number(params.get("mesa")) || null;
  const cargar = params.get("cargar") === "1";

  const salon = useSalon({
    telefonoLocal,
    onComandaLista: (m) => {
      aviso.info(`Mesa ${m.numero}: hay una comanda lista para llevar`, { duration: 10_000 });
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.([120, 80, 120]);
    },
  });

  // Comandas que no salieron por falta de red (ADR-024): salen solas cuando vuelve la conexión.
  const cola = useColaComandas({
    telefonoLocal,
    enLinea: salon.enLinea,
    onEnviada: (c) => {
      aviso.ok(`Comanda guardada de la mesa ${c.mesaNumero} enviada a cocina`);
      void salon.refrescar();
    },
    onRechazada: (c, mensaje) => aviso.error(`Mesa ${c.mesaNumero}: el local no aceptó la comanda guardada. ${mensaje}`),
    onSinRed: salon.marcarSinRed,
  });
  const colaMesas = useMemo(() => colaPorMesa(cola.cola), [cola.cola]);
  const pendientes = cola.cola.length;

  const mesa = mesaId ? (salon.mesas.find((m) => m.id === mesaId) ?? null) : null;
  const esAdmin = user?.rol === Rol.ADMIN;

  const cerrarSesion = () => {
    logout();
    router.push("/login");
  };

  // Dispositivo compartido (ADR-023): sale este mozo y entra el siguiente con su PIN.
  // La sesión se cierra recién en /login/pin: si se cerrara acá, el guard de la ruta ganaría la
  // carrera y mandaría a /login.
  const cambiarDeMozo = () => {
    router.push("/login/pin?cambiar=1");
  };

  const titulo = mesa ? `Mesa ${mesa.numero}` : (nombreLocal ?? "Salón");
  const volverA = mesa ? (cargar && mesa.estado !== "LIBRE" ? `/mozo?mesa=${mesa.id}` : "/mozo") : null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <header className="flex flex-none items-center gap-1 bg-frame px-2 py-1.5 text-frame-foreground sm:px-4">
        {volverA ? (
          <Link href={volverA} aria-label={volverA === "/mozo" ? "Volver a las mesas" : "Volver a la mesa"} className={botonBarra}>
            <ArrowLeft aria-hidden="true" />
          </Link>
        ) : null}
        <div className={cn("min-w-0 flex-1", !volverA && "pl-2")}>
          <h1 className="truncate font-condensed text-2xl leading-tight font-bold tracking-wide">{titulo}</h1>
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-frame-muted" role="status">
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-full", salon.conectado ? "bg-primary motion-safe:animate-pulse" : "bg-frame-muted")}
            />
            {mesa ? (cargar ? "Nueva comanda" : "Cuenta de la mesa") : "Salón"} · {salon.conectado ? "en vivo" : "sin conexión"}
            {pendientes > 0 ? (
              <span
                data-testid="indicador-cola"
                className="rounded-sm bg-amber-300 px-1.5 font-semibold text-amber-950"
              >
                {pendientes} {pendientes === 1 ? "comanda" : "comandas"} sin enviar
              </span>
            ) : null}
          </p>
        </div>
        {esAdmin ? (
          <Link href="/admin/mesas" aria-label="Volver al panel" className={botonBarra}>
            <LayoutDashboard aria-hidden="true" />
          </Link>
        ) : null}
        <ThemeToggle className={botonBarra} />
        {!esAdmin ? (
          <button type="button" onClick={cambiarDeMozo} aria-label="Cambiar de mozo" className={botonBarra}>
            <UsersRound aria-hidden="true" />
          </button>
        ) : null}
        <button type="button" onClick={cerrarSesion} aria-label="Cerrar sesión" className={botonBarra}>
          <LogOut aria-hidden="true" />
        </button>
      </header>

      {!salon.enLinea && !salon.cargando ? (
        <p
          role="alert"
          data-testid="aviso-sin-conexion"
          className="flex-none border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          Sin conexión{salon.desdeCache ? ` · datos de las ${horaDeCache(salon.desdeCache)}` : ""}. Las comandas se
          guardan y salen solas cuando vuelva la señal. Necesitás conexión para cobrar, pedir la cuenta, mover o
          entregar.
        </p>
      ) : !salon.conectado && !salon.cargando ? (
        <p
          role="alert"
          className="flex-none border-b border-amber-300 bg-amber-50 px-4 py-1.5 text-xs font-medium text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
        >
          Sin conexión en vivo. Las mesas se actualizan cada 15 segundos.
        </p>
      ) : null}

      {mesa && colaMesas.get(mesa.id) ? (
        <ComandasSinEnviar
          numeroMesa={mesa.numero}
          comandas={colaMesas.get(mesa.id)?.comandas ?? []}
          onReintentar={cola.reintentar}
          onDescartar={cola.descartar}
        />
      ) : null}

      {mesaId && !mesa && !salon.cargando ? (
        <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-muted-foreground">Esa mesa no existe o ya no está disponible.</p>
          <Link href="/mozo" className="text-sm font-medium underline underline-offset-4">
            Volver a las mesas
          </Link>
        </main>
      ) : mesa && (cargar || mesa.estado === "LIBRE") ? (
        <CargarComanda
          key={mesa.id}
          mesa={mesa}
          telefonoLocal={telefonoLocal}
          comensalesEnCola={colaMesas.get(mesa.id)?.comensales ?? null}
          onEncolada={(c) => {
            cola.encolar(c);
            router.replace(mesa.estado === "LIBRE" ? "/mozo" : `/mozo?mesa=${mesa.id}`);
          }}
          onEnviada={async () => {
            // Primero el refresco: si no, la mesa todavía figura libre y se vería la carga otra vez.
            await salon.refrescar();
            router.replace(`/mozo?mesa=${mesa.id}`);
          }}
        />
      ) : mesa ? (
        <MesaVista
          key={mesa.id}
          mesa={mesa}
          mesas={salon.mesas}
          version={salon.version}
          ahoraMs={ahoraMs}
          enLinea={salon.enLinea}
          onCambio={() => void salon.refrescar()}
          onCobrada={() => {
            void salon.refrescar();
            router.replace("/mozo");
          }}
          onMovida={(destinoId) => {
            void salon.refrescar();
            router.replace(`/mozo?mesa=${destinoId}`);
          }}
        />
      ) : (
        <MesasGrid
          mesas={salon.mesas}
          cargando={salon.cargando}
          error={salon.error}
          ahoraMs={ahoraMs}
          esAdmin={esAdmin}
          cola={colaMesas}
          onReintentar={() => void salon.refrescar()}
        />
      )}
    </div>
  );
}
