"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, ListChecks, Loader2 } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { estadosApi } from "@/lib/api/estados";
import { getErrorMessage } from "@/lib/api/axios";
import { useLocal } from "@/lib/context/LocalContext";
import { publicarFlujoEstados } from "@/lib/hooks/useFlujoEstados";
import type { CatalogoEstados, FaseEditable, FlujoEstados, PlantillaEstados } from "@/types/estados";
import { FaseEditor } from "./fase-editor";
import { VistaPrevia } from "./vista-previa";
import { aEditables, conBorrador, validar } from "./validacion";
import { nombreRubro } from "./rubros";

/**
 * Editor "Estados de pedidos" (ADR-017): por fase del sistema, nombre visible, color, aviso al
 * cliente y si el paso se saltea, con vista previa de los tableros y del aviso. Las reglas
 * (qué se saltea, qué transiciones existen) las pone el backend.
 */
export function EstadosEditor() {
  const { telefonoLocal, nombreLocal } = useLocal();
  const [flujo, setFlujo] = useState<FlujoEstados | null>(null);
  const [borrador, setBorrador] = useState<FaseEditable[]>([]);
  const [catalogo, setCatalogo] = useState<CatalogoEstados | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [intentoGuardar, setIntentoGuardar] = useState(false);
  const [plantilla, setPlantilla] = useState<PlantillaEstados | "">("");
  const [confirmarPlantilla, setConfirmarPlantilla] = useState(false);
  const [aplicando, setAplicando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setErrorCarga(null);
    try {
      const [f, c] = await Promise.all([
        estadosApi.get(telefonoLocal),
        estadosApi.catalogo().catch(() => null),
      ]);
      setFlujo(f);
      setBorrador(aEditables(f));
      setCatalogo(c);
    } catch (e) {
      setErrorCarga(getErrorMessage(e) || "No se pudieron cargar los estados");
    } finally {
      setCargando(false);
    }
  }, [telefonoLocal]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const original = useMemo(() => (flujo ? JSON.stringify(aEditables(flujo)) : ""), [flujo]);
  const sucio = flujo !== null && JSON.stringify(borrador) !== original;
  const validacion = useMemo(() => validar(borrador, flujo?.fases ?? []), [borrador, flujo]);
  const vista = useMemo(() => (flujo ? conBorrador(flujo, borrador) : null), [flujo, borrador]);

  const cambiar = (fase: FaseEditable["fase"], cambio: Partial<FaseEditable>) => {
    setErrorGuardar(null);
    setBorrador((prev) => prev.map((f) => (f.fase === fase ? { ...f, ...cambio } : f)));
  };

  const aplicarFlujo = (f: FlujoEstados) => {
    setFlujo(f);
    setBorrador(aEditables(f));
    publicarFlujoEstados(telefonoLocal, f);
  };

  const guardar = async () => {
    setIntentoGuardar(true);
    if (!validacion.valido) {
      setErrorGuardar(validacion.general ?? "Revisá los campos marcados.");
      return;
    }
    setGuardando(true);
    setErrorGuardar(null);
    try {
      const limpio = borrador.map((f) => ({
        ...f,
        nombre: f.nombre.replace(/\s+/g, " ").trim(),
        avisoTexto: f.avisoTexto?.trim() ? f.avisoTexto.trim() : null,
      }));
      aplicarFlujo(await estadosApi.guardar(limpio, telefonoLocal));
      setIntentoGuardar(false);
      toast.success("Estados guardados");
    } catch (e) {
      const msg = getErrorMessage(e) || "No se pudieron guardar los estados";
      setErrorGuardar(msg);
      toast.error(msg);
    } finally {
      setGuardando(false);
    }
  };

  const aplicarPlantilla = async () => {
    if (!plantilla) return;
    setAplicando(true);
    try {
      aplicarFlujo(await estadosApi.aplicarPlantilla(plantilla, telefonoLocal));
      const nombre = catalogo?.plantillas.find((p) => p.id === plantilla)?.nombre ?? plantilla;
      toast.success(`Plantilla «${nombre}» aplicada`);
      setConfirmarPlantilla(false);
      setPlantilla("");
    } catch (e) {
      toast.error(getErrorMessage(e) || "No se pudo aplicar la plantilla");
    } finally {
      setAplicando(false);
    }
  };

  const rubro = nombreRubro(flujo?.rubro);
  const encabezado = (
    <SectionHeader
      eyebrow="Local"
      title="Estados de pedidos"
      icon={ListChecks}
      description={
        <>
          Cómo se llama cada paso del pedido en tu local, de qué color se ve, qué aviso le llega al cliente y qué pasos
          salteás. Las fases y quién puede mover cada una las define Platto.
          {rubro ? <> Rubro del local: {rubro}.</> : null}
        </>
      }
    />
  );

  if (errorCarga) {
    return (
      <div>
        {encabezado}
        <div className="flex flex-col items-center gap-4 rounded-xl border-2 border-border px-6 py-12 text-center">
          <AlertCircle className="size-8 text-destructive" aria-hidden="true" />
          <div>
            <p className="font-medium text-foreground">No se pudieron cargar los estados</p>
            <p className="mt-1 text-sm text-muted-foreground">{errorCarga}</p>
          </div>
          <Button onClick={cargar}>Reintentar</Button>
        </div>
      </div>
    );
  }

  if (cargando || !flujo || !vista) {
    return (
      <div>
        {encabezado}
        <div className="flex max-w-3xl flex-col gap-4" role="status" aria-label="Cargando los estados">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-44 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const plantillaElegida = catalogo?.plantillas.find((p) => p.id === plantilla);

  return (
    <div>
      {encabezado}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-5">
          {catalogo ? (
            <section aria-labelledby="plantilla-titulo" className="rounded-xl border-2 border-border p-5">
              <h2 id="plantilla-titulo" className="text-base font-semibold text-foreground">
                Empezar de una plantilla
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Carga nombres, colores, avisos y pasos salteados pensados para un rubro. Reemplaza lo que tengas ahora.
              </p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex flex-1 flex-col gap-1.5">
                  <Label htmlFor="estados-plantilla">Plantilla</Label>
                  <NativeSelect
                    id="estados-plantilla"
                    className="h-10"
                    value={plantilla}
                    aria-describedby="estados-plantilla-ayuda"
                    onChange={(e) => setPlantilla(e.target.value as PlantillaEstados | "")}
                  >
                    <option value="">Elegí una plantilla</option>
                    {catalogo.plantillas.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10"
                  disabled={!plantilla}
                  onClick={() => setConfirmarPlantilla(true)}
                >
                  Aplicar plantilla
                </Button>
              </div>
              <p id="estados-plantilla-ayuda" className="mt-2 text-xs text-muted-foreground">
                {plantillaElegida?.descripcion ?? "Clásico es el flujo de siempre."}
              </p>
            </section>
          ) : null}

          {flujo.fases.map((meta) => {
            const valor = borrador.find((f) => f.fase === meta.fase);
            if (!valor) return null;
            return (
              <FaseEditor
                key={meta.fase}
                meta={meta}
                valor={valor}
                paleta={flujo.paleta}
                errores={intentoGuardar ? validacion.porFase[meta.fase] : undefined}
                onChange={(c) => cambiar(meta.fase, c)}
              />
            );
          })}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-4 lg:self-start" aria-label="Vista previa de los estados">
          <VistaPrevia flujo={vista} nombreLocal={nombreLocal ?? "tu local"} />
          {validacion.general ? (
            <p role="alert" className="mt-3 rounded-lg border-2 border-destructive/50 px-3 py-2 text-sm text-destructive">
              {validacion.general}
            </p>
          ) : null}
        </aside>
      </div>

      <div className="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-8 sm:px-8">
        {errorGuardar ? (
          <p role="alert" className="mr-auto text-sm text-destructive">
            {errorGuardar}
          </p>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          disabled={!sucio || guardando}
          onClick={() => {
            setBorrador(aEditables(flujo));
            setErrorGuardar(null);
            setIntentoGuardar(false);
          }}
        >
          Descartar
        </Button>
        <Button type="button" disabled={!sucio || guardando} onClick={guardar}>
          {guardando ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
          Guardar cambios
        </Button>
      </div>

      <AlertDialog open={confirmarPlantilla} onOpenChange={(v) => !aplicando && setConfirmarPlantilla(v)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Aplicar la plantilla «{plantillaElegida?.nombre ?? plantilla}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Reemplaza los nombres, colores, avisos y pasos salteados de todas las fases. Los cambios sin guardar se
              pierden. Los pedidos no cambian de estado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={aplicando}>Cancelar</AlertDialogCancel>
            <Button onClick={aplicarPlantilla} disabled={aplicando}>
              {aplicando ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              Aplicar
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
