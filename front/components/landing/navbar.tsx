"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { PlattoLogo } from "@/components/brand/platto-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import { ctaPrimario } from "./ui";

const links = [
  { href: "#como-funciona", label: "Cómo funciona" },
  { href: "#bot", label: "El bot" },
  { href: "#inbox", label: "Inbox" },
  { href: "#delivery", label: "Delivery" },
  { href: "#funcionalidades", label: "Funcionalidades" },
  { href: "#planes", label: "Planes" },
  { href: "#contacto", label: "Contacto" },
];

const foco = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-lp-gold-ink";

/** Barra fija y translúcida con una línea de 1 px abajo. Un solo CTA principal: pedir una demo. */
export function Navbar() {
  const [open, setOpen] = useState(false);
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-lp-line bg-lp-bg/80 text-lp-fg backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[76rem] items-center justify-between gap-6 px-5 sm:px-8">
        <Link href="/" aria-label="Platto, inicio" className={`rounded-[2px] ${foco}`}>
          <PlattoLogo />
        </Link>
        <nav aria-label="Secciones" className="hidden items-center gap-6 text-[13px] font-medium text-lp-muted lg:flex">
          {links.map((link) => (
            <a key={link.href} href={link.href} className={`rounded-[2px] transition-colors hover:text-lp-fg ${foco}`}>
              {link.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-1.5">
          <ThemeToggle className="size-9 justify-center rounded-[4px] text-lp-muted hover:bg-lp-raise hover:text-lp-fg" />
          <Link
            href="/login"
            className={`hidden h-9 items-center rounded-[4px] px-3 text-[13px] font-semibold transition-colors hover:bg-lp-raise sm:inline-flex ${foco}`}
          >
            Ingresar
          </Link>
          <a href="#contacto" className={cn(ctaPrimario, "hidden min-h-9 px-4 text-[13px] sm:inline-flex")}>
            Pedir una demo
          </a>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="menu-landing"
            aria-label={open ? "Cerrar menú" : "Abrir menú"}
            className={`grid size-9 place-items-center rounded-[4px] hover:bg-lp-raise lg:hidden ${foco}`}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {open ? (
        <nav id="menu-landing" aria-label="Secciones" className="border-t border-lp-line bg-lp-bg px-5 py-2 sm:px-8 lg:hidden">
          {links.map((link) => (
            <a
              key={link.href}
              href={link.href}
              onClick={() => setOpen(false)}
              className={`block border-b border-lp-line py-3 text-sm font-medium last:border-b-0 ${foco}`}
            >
              {link.label}
            </a>
          ))}
          <Link href="/login" className={`block py-3 text-sm font-medium sm:hidden ${foco}`}>
            Ingresar
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
