import Link from "next/link";
import { PlattoLogo } from "@/components/brand/platto-logo";

const enlace = "rounded-[2px] hover:text-lp-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink";

export function Footer() {
  return (
    <footer className="border-t border-lp-line">
      <div className="mx-auto flex max-w-[76rem] flex-col gap-6 border-lp-line px-5 py-10 sm:px-8 md:flex-row md:items-center md:justify-between xl:border-x">
        <PlattoLogo subtitle="Pedidos por chat, cocina y panel para tu local" />
        <nav aria-label="Pie de página" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-lp-muted">
          <a href="#como-funciona" className={enlace}>Cómo funciona</a>
          <a href="#planes" className={enlace}>Planes</a>
          <a href="#contacto" className={enlace}>Contacto</a>
          <Link href="/login" className={enlace}>Ingresar</Link>
        </nav>
        <p className="text-xs text-lp-muted">© {new Date().getFullYear()} Platto</p>
      </div>
    </footer>
  );
}
