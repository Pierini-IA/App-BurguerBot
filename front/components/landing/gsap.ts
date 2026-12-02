"use client";

import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { useGSAP } from "@gsap/react";

/**
 * GSAP de la landing: un solo lugar donde se registran los plugins que se usan
 * (ScrollTrigger y MotionPath). `useGSAP` limpia timelines y ScrollTriggers al desmontar.
 */
if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger, MotionPathPlugin, useGSAP);
}

/** Condiciones de `gsap.matchMedia`: con "reducir movimiento" no se arma ninguna animación. */
export const CON_MOVIMIENTO = "(prefers-reduced-motion: no-preference)";
export const ESCRITORIO = "(min-width: 1024px)";

/** Pausa un timeline mientras su contenedor no está en pantalla. */
export function pausarFueraDePantalla(trigger: Element, tl: gsap.core.Timeline) {
  return ScrollTrigger.create({
    trigger,
    start: "top bottom",
    end: "bottom top",
    onToggle: (self) => (self.isActive ? tl.play() : tl.pause()),
  });
}

export { gsap, ScrollTrigger, useGSAP };
