"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import axios from "axios";
import { Delete, LoaderCircle, Store } from "lucide-react";
import { useAuthStore } from "@/lib/stores/authStore";
import { getErrorMessage } from "@/lib/api/axios";
import { homeForRole } from "@/lib/auth/route-access";
import { leerLocalDispositivo, type LocalDispositivo } from "@/lib/auth/dispositivo";
import { PIN_MAX, PIN_MIN, agregarDigito, borrarDigito, debeEnviarse, pinValido } from "@/lib/auth/pin";
import { PlattoLogo } from "@/components/brand/platto-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";

const MENSAJE_BLOQUEO =
  "Demasiados intentos con PIN en este dispositivo. Esperá 10 minutos o entrá con usuario y contraseña.";

const tecla =
  "flex h-16 items-center justify-center rounded-md border border-white/15 bg-white/[0.04] font-condensed text-3xl font-bold tabular-nums text-frame-foreground transition-colors outline-none select-none hover:bg-white/10 active:bg-white/15 focus-visible:ring-4 focus-visible:ring-primary disabled:opacity-40";

type ErrorPin = { tipo: "pin" | "bloqueo" | "otro"; texto: string };

/**
 * Ingreso con PIN (ADR-023): teclado numérico grande para el celular o la tablet del salón.
 * El local sale del dispositivo (se vincula cuando alguien del local entra con usuario y
 * contraseña). Con 6 dígitos se manda solo; con 4 o 5, con "Entrar".
 */
export function IngresoPin() {
  const router = useRouter();
  const loginConPin = useAuthStore((s) => s.loginConPin);

  // undefined = todavía no se leyó el dispositivo (localStorage solo existe en el navegador).
  const [dispositivo, setDispositivo] = useState<LocalDispositivo | null | undefined>(undefined);
  const [pin, setPin] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<ErrorPin | null>(null);
  const enviandoRef = useRef(false);

  useEffect(() => {
    setDispositivo(leerLocalDispositivo());
    // "Cambiar de mozo" llega con ?cambiar=1: acá sale el mozo anterior y queda el teclado limpio.
    if (new URLSearchParams(window.location.search).get("cambiar") === "1") {
      useAuthStore.getState().logout();
      router.replace("/login/pin");
    }
  }, [router]);

  const enviar = useCallback(
    async (valor: string) => {
      if (!dispositivo || enviandoRef.current || !pinValido(valor)) return;
      enviandoRef.current = true;
      setEnviando(true);
      setError(null);
      try {
        await loginConPin(dispositivo.telefonoLocal, valor, dispositivo.token);
        const usuario = useAuthStore.getState().user;
        router.replace(homeForRole(usuario?.rol));
      } catch (e) {
        const status = axios.isAxiosError(e) ? e.response?.status : undefined;
        if (status === 429) {
          setError({ tipo: "bloqueo", texto: getErrorMessage(e) || MENSAJE_BLOQUEO });
        } else if (status === 401) {
          setError({ tipo: "pin", texto: "PIN incorrecto. Probá de nuevo." });
        } else {
          setError({ tipo: "otro", texto: getErrorMessage(e) || "No pudimos entrar. Probá de nuevo." });
        }
        setPin("");
      } finally {
        enviandoRef.current = false;
        setEnviando(false);
      }
    },
    [dispositivo, loginConPin, router]
  );

  const tocar = useCallback(
    (digito: string) => {
      if (enviandoRef.current) return;
      const nuevo = agregarDigito(pin, digito);
      if (nuevo === pin) return;
      // El aviso de bloqueo queda a la vista; el de PIN incorrecto se va al volver a escribir.
      setError((e) => (e?.tipo === "bloqueo" ? e : null));
      setPin(nuevo);
      if (debeEnviarse(nuevo)) void enviar(nuevo);
    },
    [pin, enviar]
  );

  const borrar = useCallback(() => {
    if (!enviandoRef.current) setPin(borrarDigito(pin));
  }, [pin]);

  // Teclado físico (tablet con teclado o compu del mostrador).
  useEffect(() => {
    if (!dispositivo) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        tocar(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        borrar();
      } else if (e.key === "Enter") {
        const destino = e.target as HTMLElement | null;
        // En un botón, Enter ya lo activa: no se manda dos veces.
        if (destino?.tagName === "BUTTON" || destino?.tagName === "A") return;
        e.preventDefault();
        void enviar(pin);
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [dispositivo, pin, tocar, borrar, enviar]);

  const listo = pinValido(pin);

  return (
    <main className="flex min-h-dvh flex-col bg-frame text-frame-foreground">
      <header className="flex items-center justify-between px-4 pt-4">
        <PlattoLogo tone="light" />
        <ThemeToggle className="size-11 justify-center text-frame-foreground hover:bg-white/10" />
      </header>

      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4 py-8">
        {dispositivo === undefined ? (
          <p role="status" className="text-center text-sm text-frame-muted">
            Cargando…
          </p>
        ) : dispositivo === null ? (
          <section aria-labelledby="pin-sin-local" className="flex flex-col gap-4 text-center">
            <Store className="mx-auto size-10 text-primary" aria-hidden="true" />
            <h1 id="pin-sin-local" className="font-condensed text-3xl font-bold tracking-wide">
              Este dispositivo no está vinculado
            </h1>
            <p className="text-sm leading-6 text-frame-muted">
              Para usar el PIN, alguien del local tiene que entrar una vez con su usuario y contraseña en este celular
              o tablet. Después cada mozo entra con su PIN.
            </p>
            <Link
              href="/login"
              className="mx-auto inline-flex h-12 items-center justify-center rounded-md bg-primary px-6 text-sm font-semibold text-primary-foreground outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
            >
              Entrar con usuario y contraseña
            </Link>
          </section>
        ) : (
          <>
            <div className="flex flex-col gap-2 text-center">
              <p className="text-sm text-frame-muted" data-testid="pin-local">
                Local: <span className="font-semibold text-frame-foreground">{dispositivo.nombreLocal ?? dispositivo.telefonoLocal}</span>
              </p>
              <h1 className="font-condensed text-3xl font-bold tracking-wide">Ingresá tu PIN</h1>
            </div>

            <div
              className="flex items-center justify-center gap-3"
              role="status"
              aria-live="polite"
              aria-label={`${pin.length} de ${PIN_MAX} números ingresados`}
              data-testid="pin-puntos"
              data-largo={pin.length}
            >
              {Array.from({ length: PIN_MAX }, (_, i) => (
                <span
                  key={i}
                  aria-hidden="true"
                  className={cn(
                    "size-4 rounded-full border-2",
                    i < pin.length
                      ? "border-primary bg-primary"
                      : i < PIN_MIN
                        ? "border-frame-muted"
                        : "border-dashed border-frame-muted/60"
                  )}
                />
              ))}
            </div>

            <div aria-live="assertive" className="min-h-12">
              {error ? (
                <p
                  role="alert"
                  data-tipo={error.tipo}
                  className="rounded-md bg-destructive px-3 py-2 text-center text-sm font-medium text-destructive-foreground"
                >
                  {error.texto}
                </p>
              ) : enviando ? (
                <p className="flex items-center justify-center gap-2 text-sm text-frame-muted">
                  <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                  Entrando…
                </p>
              ) : null}
            </div>

            <div role="group" aria-label="Teclado del PIN" className="grid grid-cols-3 gap-3">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
                <button key={d} type="button" className={tecla} disabled={enviando} onClick={() => tocar(d)}>
                  {d}
                </button>
              ))}
              <button
                type="button"
                className={cn(tecla, "text-base [&_svg]:size-6")}
                disabled={enviando || pin.length === 0}
                onClick={borrar}
                aria-label="Borrar el último número"
              >
                <Delete aria-hidden="true" />
              </button>
              <button type="button" className={tecla} disabled={enviando} onClick={() => tocar("0")}>
                0
              </button>
              <button
                type="button"
                disabled={enviando || !listo}
                onClick={() => void enviar(pin)}
                className="flex h-16 items-center justify-center rounded-md bg-primary text-base font-semibold text-primary-foreground outline-none transition hover:brightness-95 focus-visible:ring-4 focus-visible:ring-primary/50 disabled:opacity-40"
              >
                Entrar
              </button>
            </div>

            <p className="text-center text-xs text-frame-muted">
              El PIN tiene de {PIN_MIN} a {PIN_MAX} números. Si no tenés, pedíselo al encargado.
            </p>

            <Link
              href="/login"
              className="mx-auto inline-flex h-11 items-center rounded-md px-3 text-sm font-medium text-frame-foreground underline underline-offset-4 outline-none focus-visible:ring-4 focus-visible:ring-primary/50"
            >
              Cambiar de local o entrar con usuario y contraseña
            </Link>
          </>
        )}
      </div>
    </main>
  );
}
