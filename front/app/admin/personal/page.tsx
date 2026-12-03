"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { KeyRound, UsersRound } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { personalApi, type PersonaLocal } from "@/lib/api/personal";
import { getErrorMessage } from "@/lib/api/axios";
import { PIN_MAX, PIN_MIN, pinValido } from "@/lib/auth/pin";
import { cn } from "@/lib/utils";

const ETIQUETA_ROL: Record<string, string> = {
  ROLE_MOZO: "Mozo",
  ROLE_MOSTRADOR: "Mostrador",
  ROLE_COCINA: "Cocina",
};

/**
 * Personal del local (ADR-023): mozos, mostrador y cocina. El admin define o quita el PIN con
 * el que mozo y mostrador entran rápido en el celular o la tablet del salón (`/login/pin`).
 */
export default function PersonalPage() {
  const [personal, setPersonal] = useState<PersonaLocal[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<PersonaLocal | null>(null);
  const [aQuitar, setAQuitar] = useState<PersonaLocal | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      setPersonal(await personalApi.listar());
    } catch (e) {
      setError(getErrorMessage(e) || "No se pudo cargar el personal");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const reemplazar = (p: PersonaLocal) => setPersonal((lista) => lista.map((x) => (x.id === p.id ? p : x)));

  const quitar = async (p: PersonaLocal) => {
    setAQuitar(null);
    try {
      reemplazar(await personalApi.quitarPin(p.id));
      toast.success(`${p.username} ya no tiene PIN`);
    } catch (e) {
      toast.error(getErrorMessage(e));
    }
  };

  return (
    <>
      <SectionHeader
        eyebrow="Salón"
        title="Personal"
        icon={UsersRound}
        description={`Mozos y mostrador pueden entrar con un PIN de ${PIN_MIN} a ${PIN_MAX} números en el celular o la tablet del local. Cada PIN es de una sola persona.`}
      />

      {cargando ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          <p className="sr-only" role="status">
            Cargando el personal…
          </p>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-16 rounded-md bg-muted motion-safe:animate-pulse" aria-hidden="true" />
          ))}
        </div>
      ) : error ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-md border border-destructive/30 bg-destructive/10 p-4 text-sm">
          <p className="text-destructive">{error}</p>
          <Button variant="outline" className="h-11" onClick={() => void cargar()}>
            Reintentar
          </Button>
        </div>
      ) : personal.length === 0 ? (
        <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          Tu local todavía no tiene usuarios de mozo, mostrador o cocina. Pedíselos a soporte de Platto.
        </p>
      ) : (
        <ul aria-label="Personal del local" className="flex flex-col divide-y divide-border rounded-md border border-border bg-card">
          {personal.map((p) => (
            <li key={p.id} data-testid={`persona-${p.username}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{p.username}</p>
                <p className="text-sm text-muted-foreground">{ETIQUETA_ROL[p.rol] ?? p.rol}</p>
              </div>
              <span
                className={cn(
                  "inline-flex items-center gap-1 rounded-sm px-2 py-0.5 text-xs font-semibold",
                  p.tienePin ? "bg-primary text-primary-foreground" : "border border-border text-muted-foreground"
                )}
              >
                {p.tienePin ? <KeyRound className="size-3.5" aria-hidden="true" /> : null}
                {p.tienePin ? "Con PIN" : p.puedePin ? "Sin PIN" : "Sin PIN (cocina no usa)"}
              </span>
              {p.puedePin ? (
                <div className="flex gap-2">
                  <Button variant="outline" className="h-11" onClick={() => setEditando(p)}>
                    {p.tienePin ? "Cambiar PIN" : "Definir PIN"}
                    <span className="sr-only"> de {p.username}</span>
                  </Button>
                  {p.tienePin ? (
                    <Button variant="ghost" className="h-11" onClick={() => setAQuitar(p)}>
                      Quitar PIN
                      <span className="sr-only"> de {p.username}</span>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <PinDialog
        persona={editando}
        onCerrar={() => setEditando(null)}
        onGuardado={(p) => {
          reemplazar(p);
          setEditando(null);
          toast.success(`PIN de ${p.username} guardado`);
        }}
      />

      <AlertDialog open={aQuitar !== null} onOpenChange={(o) => !o && setAQuitar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar el PIN de {aQuitar?.username}?</AlertDialogTitle>
            <AlertDialogDescription>Va a tener que entrar con su usuario y contraseña hasta que le definas otro.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11">Volver</AlertDialogCancel>
            <Button type="button" variant="destructive" className="h-11" onClick={() => aQuitar && void quitar(aQuitar)}>
              Quitar PIN
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function PinDialog({
  persona,
  onCerrar,
  onGuardado,
}: {
  persona: PersonaLocal | null;
  onCerrar: () => void;
  onGuardado: (p: PersonaLocal) => void;
}) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setPin("");
    setError(null);
  }, [persona?.id]);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!persona) return;
    if (!pinValido(pin)) {
      setError(`El PIN tiene que tener de ${PIN_MIN} a ${PIN_MAX} números.`);
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      onGuardado(await personalApi.definirPin(persona.id, pin));
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Dialog open={persona !== null} onOpenChange={(o) => !o && !guardando && onCerrar()}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={guardar} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>PIN de {persona?.username}</DialogTitle>
            <DialogDescription>
              De {PIN_MIN} a {PIN_MAX} números. No puede ser igual al de otra persona del local. Dáselo en persona: no lo
              vas a poder volver a ver.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pin-nuevo" className="text-sm font-medium">
              PIN nuevo
            </label>
            <Input
              id="pin-nuevo"
              type="password"
              inputMode="numeric"
              autoComplete="new-password"
              maxLength={PIN_MAX}
              value={pin}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "pin-nuevo-error" : undefined}
              onChange={(e) => {
                setPin(e.target.value.replace(/\D/g, "").slice(0, PIN_MAX));
                setError(null);
              }}
              className="h-11 text-base tracking-[0.4em]"
            />
            {error ? (
              <p id="pin-nuevo-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" className="h-11" onClick={onCerrar} disabled={guardando}>
              Cancelar
            </Button>
            <Button type="submit" className="h-11" disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar PIN"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
