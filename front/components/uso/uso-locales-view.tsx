"use client";

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDown, ArrowUp, ArrowUpDown, Store } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { HelpHint } from "@/components/ui/help-hint";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CargandoTabla, ErrorCarga, EstadoVacio, TablaPanel } from "@/components/superadmin/estados";
import { getErrorMessage } from "@/lib/api/axios";
import { esCancelacion } from "@/lib/api/reportes";
import { usoApi } from "@/lib/api/uso";
import { precioAR } from "@/lib/pedidos/formato";
import { etiquetaMes, mesActual } from "@/lib/uso/mes";
import type { UsoFilaLocal, UsoPorLocal, UsoTotales } from "@/types/uso";
import { SelectorMes } from "./selector-mes";
import { AYUDA } from "./uso-view";

type Resultado = { clave: string } & ({ ok: true; datos: UsoPorLocal } | { ok: false; mensaje: string });

type Columna = "conversaciones" | "mensajesCliente" | "pedidosBot" | "ventasBot" | "porcentajePedidosBot" | "derivaciones";

const COLUMNAS: Array<{ id: Columna; label: string; ayuda: string; formato: (t: UsoTotales) => string }> = [
  { id: "conversaciones", label: "Conversaciones", ayuda: AYUDA.conversacion, formato: (t) => t.conversaciones.toLocaleString("es-AR") },
  { id: "mensajesCliente", label: "Mensajes", ayuda: AYUDA.mensajes, formato: (t) => t.mensajesCliente.toLocaleString("es-AR") },
  { id: "pedidosBot", label: "Pedidos bot", ayuda: AYUDA.pedidosBot, formato: (t) => t.pedidosBot.toLocaleString("es-AR") },
  { id: "ventasBot", label: "Ventas bot", ayuda: AYUDA.ventasBot, formato: (t) => precioAR.format(t.ventasBot) },
  {
    id: "porcentajePedidosBot",
    label: "% por bot",
    ayuda: AYUDA.porcentaje,
    formato: (t) => (t.porcentajePedidosBot === null ? "—" : `${t.porcentajePedidosBot.toLocaleString("es-AR")}%`),
  },
  { id: "derivaciones", label: "Derivadas", ayuda: AYUDA.derivaciones, formato: (t) => t.derivaciones.toLocaleString("es-AR") },
];

/** Uso del canal por local (superadmin): una fila por local, ordenable, con selector de mes. */
export function UsoLocalesView() {
  const [mes, setMes] = useState(() => mesActual());
  const [recarga, setRecarga] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [orden, setOrden] = useState<{ columna: Columna; desc: boolean }>({ columna: "conversaciones", desc: true });
  const clave = `${mes}|${recarga}`;

  useEffect(() => {
    const ctrl = new AbortController();
    usoApi
      .getPorLocal(mes, { signal: ctrl.signal })
      .then((datos) => setResultado({ clave, ok: true, datos }))
      .catch((e) => {
        if (!esCancelacion(e)) setResultado({ clave, ok: false, mensaje: getErrorMessage(e) || "No se pudo cargar el uso." });
      });
    return () => ctrl.abort();
  }, [clave, mes]);

  const actual = resultado?.clave === clave ? resultado : null;

  const filas = useMemo(() => {
    if (!actual?.ok) return [];
    const valor = (f: UsoFilaLocal) => f.totales[orden.columna] ?? -1;
    return [...actual.datos.locales].sort((a, b) => {
      const d = valor(a) - valor(b);
      return (orden.desc ? -d : d) || a.nombre.localeCompare(b.nombre, "es");
    });
  }, [actual, orden]);

  const ordenarPor = (columna: Columna) =>
    setOrden((o) => (o.columna === columna ? { columna, desc: !o.desc } : { columna, desc: true }));

  let contenido;
  if (actual === null) {
    contenido = <CargandoTabla cols={7} />;
  } else if (!actual.ok) {
    contenido = <ErrorCarga mensaje={actual.mensaje} onReintentar={() => setRecarga((n) => n + 1)} />;
  } else if (filas.length === 0) {
    contenido = (
      <EstadoVacio icon={Store} titulo="Todavía no hay locales" descripcion="Cuando des de alta un local, vas a ver acá su uso del canal." />
    );
  } else {
    contenido = (
      <TablaPanel label={`Uso por local, ${etiquetaMes(mes)}`}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Local</TableHead>
              {COLUMNAS.map((c) => {
                const activa = orden.columna === c.id;
                const Icono = !activa ? ArrowUpDown : orden.desc ? ArrowDown : ArrowUp;
                return (
                  <TableHead
                    key={c.id}
                    scope="col"
                    className="text-right"
                    aria-sort={activa ? (orden.desc ? "descending" : "ascending") : "none"}
                  >
                    <span className="inline-flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => ordenarPor(c.id)}
                        className="inline-flex items-center gap-1 rounded-sm font-medium hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                      >
                        {c.label}
                        <Icono className="size-3.5" aria-hidden="true" />
                      </button>
                      <HelpHint label={`Qué cuenta «${c.label}»`}>{c.ayuda}</HelpHint>
                    </span>
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filas.map((f) => (
              <TableRow key={f.localId} data-testid={`uso-local-${f.localId}`}>
                <TableCell>
                  <p className="font-medium">{f.nombre}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {f.telefono}
                    {f.plan ? ` · ${f.plan}` : ""}
                  </p>
                </TableCell>
                {COLUMNAS.map((c) => (
                  <TableCell key={c.id} className="text-right tabular-nums">
                    {c.formato(f.totales)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TablaPanel>
    );
  }

  return (
    <>
      <SectionHeader
        eyebrow="Plataforma"
        title="Uso por local"
        icon={Activity}
        description="Conversaciones, mensajes y pedidos del bot de cada local en el mes. Solo medición: todavía no se cobra ni se limita."
        actions={<SelectorMes mes={mes} onChange={setMes} disabled={actual === null} />}
      />
      {contenido}
    </>
  );
}
