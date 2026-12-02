import { ReportesView } from "@/components/reportes/reportes-view";

/**
 * Reportes avanzados del local (plan PREMIUM, feature REPORTES_AVANZADOS).
 * Si el plan no los incluye, el backend responde 402 y la vista muestra el estado de Premium.
 */
export default function ReportesPage() {
  return <ReportesView />;
}
