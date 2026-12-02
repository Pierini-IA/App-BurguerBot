/**
 * Context de Multi-Tenancy.
 *
 * Expone el local del usuario autenticado (ADMIN / COCINA), su plan y las
 * funcionalidades habilitadas. Los datos se piden una sola vez a
 * `GET /api/local/mi-local` al montar el provider.
 *
 * Para SUPERADMIN no hay "local propio": el context queda sin `miLocal` y
 * `hasFeature` devuelve `true` (ve todo).
 */

"use client";

import React, { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { miLocalApi } from "@/lib/api/miLocal";
import { getErrorMessage } from "@/lib/api/axios";
import { MiLocal, PlanSuscripcion } from "@/types/local";
import { useAuth } from "@/lib/hooks/useAuth";
import { Rol } from "@/types/usuario";

interface LocalContextValue {
  /** Datos del local del usuario. `null` para SUPERADMIN o mientras carga. */
  miLocal: MiLocal | null;
  /** `true` mientras se resuelve `mi-local`. */
  loading: boolean;
  /** Mensaje de error si falló la carga. */
  error: string | null;
  /** Vuelve a pedir `mi-local`. */
  refetch: () => void;

  // Atajos derivados (compatibilidad con el uso anterior del context)
  telefonoLocal: string | null;
  nombreLocal: string | null;
  localId: number | null;
  planSuscripcion: PlanSuscripcion | null;
  planActivo: boolean;

  /**
   * Indica si el local tiene habilitada una `Feature` del backend.
   * @param feature nombre del enum `Feature` (ej. "SISTEMA_RESERVAS", "REPORTES_AVANZADOS")
   */
  hasFeature: (feature: string) => boolean;
}

const LocalContext = createContext<LocalContextValue | null>(null);

interface LocalProviderProps {
  children: ReactNode;
  /**
   * Si es `true` (default) muestra un loader a pantalla completa mientras
   * carga. Si es `false`, renderiza los children de una y estos deben
   * tolerar `miLocal === null`.
   */
  bloquearHastaCargar?: boolean;
}

export const LocalProvider: React.FC<LocalProviderProps> = ({ children, bloquearHastaCargar = true }) => {
  const { user } = useAuth();
  const esSuperadmin = user?.rol === Rol.SUPERADMIN;
  const debeCargar = !!user && !esSuperadmin;

  const [miLocal, setMiLocal] = useState<MiLocal | null>(null);
  const [loading, setLoading] = useState(debeCargar);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    if (!debeCargar) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await miLocalApi.get();
      setMiLocal(data);
    } catch (e) {
      setError(getErrorMessage(e) || "No se pudo cargar la información del local");
    } finally {
      setLoading(false);
    }
  }, [debeCargar]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const hasFeature = useCallback(
    (feature: string): boolean => {
      if (esSuperadmin) return true;
      if (!miLocal || !miLocal.planActivo) return false;
      return miLocal.features.includes(feature);
    },
    [esSuperadmin, miLocal]
  );

  const value: LocalContextValue = {
    miLocal,
    loading,
    error,
    refetch: cargar,
    telefonoLocal: miLocal?.telefono ?? user?.telefonoLocal ?? null,
    nombreLocal: miLocal?.nombre ?? null,
    localId: miLocal?.localId ?? null,
    planSuscripcion: miLocal?.planSuscripcion ?? null,
    planActivo: miLocal?.planActivo ?? false,
    hasFeature,
  };

  if (bloquearHastaCargar && loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center" role="status">
        <Loader2 className="size-10 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">Cargando los datos del local…</span>
      </div>
    );
  }

  if (bloquearHastaCargar && error) {
    return (
      <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-4 px-4 text-center">
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
        <Button variant="outline" onClick={cargar}>
          Reintentar
        </Button>
      </div>
    );
  }

  return <LocalContext.Provider value={value}>{children}</LocalContext.Provider>;
};

/**
 * Hook para acceder al context de Local.
 * @throws si se usa fuera de `LocalProvider`
 */
export const useLocal = (): LocalContextValue => {
  const context = useContext(LocalContext);
  if (!context) {
    throw new Error("useLocal debe usarse dentro de <LocalProvider>");
  }
  return context;
};

/** Igual que `useLocal`, pero devuelve `null` fuera de `LocalProvider` (componentes compartidos). */
export const useLocalOpcional = (): LocalContextValue | null => useContext(LocalContext);

/**
 * HOC para proteger un componente detrás de una feature del plan.
 */
export const withFeature = <P extends object>(
  Component: React.ComponentType<P>,
  requiredFeature: string,
  fallback?: React.ReactNode
) => {
  const Wrapped = (props: P) => {
    const { hasFeature, planSuscripcion } = useLocal();

    if (!hasFeature(requiredFeature)) {
      if (fallback) return <>{fallback}</>;
      return (
        <div className="p-8 text-center">
          <p className="inline-block rounded-lg border border-border bg-muted px-4 py-3 text-sm text-foreground">
            Esta funcionalidad requiere un plan superior. Plan actual: <strong>{planSuscripcion ?? "—"}</strong>
          </p>
        </div>
      );
    }

    return <Component {...props} />;
  };
  Wrapped.displayName = `withFeature(${Component.displayName || Component.name || "Component"})`;
  return Wrapped;
};
