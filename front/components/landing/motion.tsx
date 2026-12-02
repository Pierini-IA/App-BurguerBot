"use client";

import {
  animate,
  motion,
  MotionConfig,
  useInView,
  useMotionValue,
  useTransform,
  type Variants,
} from "framer-motion";
import { useEffect, useRef, type ReactNode } from "react";

/**
 * Piezas de animación de la landing (adaptadas de pierini-website). Todas respetan
 * "reducir movimiento" del sistema: con esa preferencia, las entradas son solo de opacidad
 * y los números aparecen ya contados.
 */

export const spring = { type: "spring", stiffness: 260, damping: 22 } as const;

export function MotionProvider({ children }: { children: ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}

const revealVariants: Variants = {
  hidden: { opacity: 0, y: 28 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } },
};

/** Entra una vez, cuando el bloque asoma en pantalla. */
export function Reveal({ children, className, delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.1 }}
      variants={revealVariants}
      transition={{ delay }}
    >
      {children}
    </motion.div>
  );
}

/** Contenedor que hace entrar a sus `StaggerItem` uno detrás de otro. */
export function Stagger({
  children,
  className,
  gap = 0.08,
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  gap?: number;
  as?: "div" | "ul" | "ol";
}) {
  const Tag = motion[as];
  return (
    <Tag
      className={className}
      initial="hidden"
      whileInView="visible"
      viewport={{ once: true, amount: 0.1 }}
      variants={{ visible: { transition: { staggerChildren: gap } } }}
    >
      {children}
    </Tag>
  );
}

export function StaggerItem({ children, className, as = "div" }: { children: ReactNode; className?: string; as?: "div" | "li" }) {
  const Tag = motion[as];
  return (
    <Tag className={className} variants={revealVariants}>
      {children}
    </Tag>
  );
}

/**
 * Elemento secundario del hero que "se asienta" al cargar: solo se mueve, nunca arranca
 * invisible, así que se lee igual antes de hidratar o con JavaScript apagado.
 */
export function Settle({ children, className, delay = 0.35 }: { children: ReactNode; className?: string; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ y: 18, rotate: -3 }}
      animate={{ y: 0, rotate: -2 }}
      transition={{ ...spring, delay }}
    >
      {children}
    </motion.div>
  );
}

/** "$ 1.250" cuenta desde 0 cuando entra en pantalla, con el separador de miles argentino. */
export function CountUp({ value, className }: { value: string; className?: string }) {
  const match = value.match(/^(\D*)([\d.]+)(\D*)$/);
  const target = match ? Number(match[2].replace(/\./g, "")) : 0;
  const prefix = match?.[1] ?? "";
  const suffix = match?.[3] ?? "";
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const count = useMotionValue(0);
  const text = useTransform(count, (latest) => `${prefix}${Math.round(latest).toLocaleString("es-AR")}${suffix}`);

  useEffect(() => {
    if (!inView || !match) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      count.set(target);
      return;
    }
    const controls = animate(count, target, { duration: 1.6, ease: [0.16, 1, 0.3, 1] });
    return () => controls.stop();
  }, [inView, count, target, match]);

  if (!match) return <span className={className}>{value}</span>;
  return (
    <span ref={ref} className={className}>
      <span className="sr-only">{value}</span>
      <motion.span aria-hidden>{text}</motion.span>
    </span>
  );
}

/** Brillo dorado que se desplaza lento detrás del hero. Con "reducir movimiento" queda quieto. */
export function HeroGlow() {
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute -z-10 h-[34rem] w-[34rem] rounded-full bg-primary/20 blur-[120px]"
      initial={{ x: "55vw", y: "-10%" }}
      animate={{ x: ["55vw", "35vw", "60vw"], y: ["-10%", "25%", "-10%"] }}
      transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }}
    />
  );
}
