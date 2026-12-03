import type { Metadata } from "next";
import { IngresoPin } from "@/components/auth/ingreso-pin";

export const metadata: Metadata = {
  title: "Entrar con PIN · Platto",
};

/**
 * Ingreso rápido con PIN para mozo y mostrador (ADR-023). Es pública: el proxy no la protege
 * (no figura en `ROUTE_ROLES`) y el backend valida el PIN contra el local del dispositivo.
 */
export default function LoginPinPage() {
  return <IngresoPin />;
}
