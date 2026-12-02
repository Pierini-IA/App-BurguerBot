"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { PlattoLogo } from "@/components/brand/platto-logo";
import { ThemeToggle } from "@/components/theme-toggle";

const links = [
  { href: "#como-funciona", label: "Cómo funciona" },
  { href: "#bot", label: "El bot" },
  { href: "#inbox", label: "Inbox" },
  { href: "#funcionalidades", label: "Funcionalidades" },
  { href: "#planes", label: "Planes" },
  { href: "#contacto", label: "Contacto" },
];

/** Barra superior sobre el marco carbón. Un solo CTA principal: pedir una demo. */
export function Navbar() {
  const [open, setOpen] = useState(false);
  return (
    <header className="absolute inset-x-0 top-0 z-30 text-frame-foreground">
      <div className="mx-auto flex h-20 max-w-7xl items-center justify-between gap-6 px-5 md:px-8">
        <Link href="/" aria-label="Platto, inicio" className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary">
          <PlattoLogo tone="light" />
        </Link>
        <nav aria-label="Secciones" className="hidden items-center gap-7 text-sm font-medium text-frame-foreground/80 lg:flex">
          {links.map((link) => (
            <a key={link.href} href={link.href} className="rounded transition hover:text-frame-foreground focus-visible:outline-2 focus-visible:outline-primary">
              {link.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <ThemeToggle className="size-10 justify-center text-frame-foreground/80 hover:bg-white/10 hover:text-frame-foreground" />
          <Link
            href="/login"
            className="hidden h-10 items-center rounded-full px-4 text-sm font-semibold text-frame-foreground transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-primary sm:inline-flex"
          >
            Ingresar
          </Link>
          <a
            href="#contacto"
            className="hidden h-10 items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary md:inline-flex"
          >
            Pedir una demo
          </a>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            aria-expanded={open}
            aria-controls="menu-landing"
            aria-label={open ? "Cerrar menú" : "Abrir menú"}
            className="grid size-10 place-items-center rounded-full hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-primary lg:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {open ? (
        <nav id="menu-landing" aria-label="Secciones" className="mx-5 rounded-2xl border border-white/10 bg-frame p-3 shadow-2xl lg:hidden">
          {links.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setOpen(false)} className="block rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-white/10">
              {link.label}
            </a>
          ))}
          <Link href="/login" className="block rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-white/10 sm:hidden">
            Ingresar
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
