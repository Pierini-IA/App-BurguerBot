import { ReactNode } from "react";
import { SectionHeader } from "@/components/ui/section-layout";

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  /** Acción principal a la derecha (ej. botón "Nuevo producto"). */
  action?: ReactNode;
  /** Texto chico sobre el título. Por defecto, "Panel". */
  eyebrow?: string;
}

/**
 * Encabezado estándar de las páginas del panel. Delega en `SectionHeader` (Tailwind),
 * así las pantallas que siguen en MUI ya muestran el encabezado nuevo.
 */
export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, action, eyebrow = "Panel" }) => (
  <SectionHeader eyebrow={eyebrow} title={title} description={subtitle} actions={action} />
);
