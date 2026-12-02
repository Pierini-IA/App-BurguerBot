import Link from "next/link";
import { PlattoLogo } from "@/components/brand/platto-logo";

export function Footer() {
  return (
    <footer className="border-t border-white/10 bg-frame text-frame-foreground">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-10 md:flex-row md:items-center md:justify-between md:px-8">
        <PlattoLogo tone="light" subtitle="Pedidos por chat, cocina y panel para tu local" />
        <nav aria-label="Pie de página" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-frame-muted">
          <a href="#como-funciona" className="hover:text-frame-foreground">Cómo funciona</a>
          <a href="#planes" className="hover:text-frame-foreground">Planes</a>
          <a href="#contacto" className="hover:text-frame-foreground">Contacto</a>
          <Link href="/login" className="hover:text-frame-foreground">Ingresar</Link>
        </nav>
        <p className="text-xs text-frame-muted">© {new Date().getFullYear()} Platto</p>
      </div>
    </footer>
  );
}
