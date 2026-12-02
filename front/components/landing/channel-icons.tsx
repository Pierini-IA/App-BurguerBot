import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * Íconos de los canales donde atiende el bot, con el color de cada uno para que se reconozcan
 * al toque. Son glifos simples propios (no los logos oficiales) y solo identifican el canal:
 * siempre van con el nombre en texto, así que son decorativos (`aria-hidden`).
 *
 * El color va como fondo CSS (sin `<linearGradient>` con id), así se pueden repetir en la
 * página sin ids duplicados.
 */
type IconProps = { className?: string; style?: CSSProperties };

export const COLOR_CANAL = {
  whatsapp: "#25D366",
  instagram: "linear-gradient(45deg, #FEDA75 0%, #FA7E1E 25%, #D62976 55%, #962FBF 80%, #4F5BD5 100%)",
  messenger: "linear-gradient(45deg, #0099FF 0%, #A033FF 60%, #FF5280 90%, #FF7061 100%)",
} as const;

function Insignia({ fondo, redondo, className, style, children }: IconProps & { fondo: string; redondo?: boolean; children: React.ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-grid size-5 shrink-0 place-items-center text-white", redondo ? "rounded-full" : "rounded-[5px]", className)}
      style={{ background: fondo, ...style }}
    >
      <svg viewBox="0 0 24 24" className="size-[68%]" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
    </span>
  );
}

export function WhatsAppIcon(props: IconProps) {
  return (
    <Insignia fondo={COLOR_CANAL.whatsapp} redondo {...props}>
      <path d="M4 20l1.2-3.6A8 8 0 1 1 8.3 19z" />
      <path d="M9.2 8.4c0 3.3 2.9 6.2 6.2 6.2l.9-1.4-1.8-.9-.9.8c-1-.4-2-1.4-2.4-2.4l.8-.9-.9-1.8z" fill="currentColor" stroke="none" />
    </Insignia>
  );
}

export function InstagramIcon(props: IconProps) {
  return (
    <Insignia fondo={COLOR_CANAL.instagram} {...props}>
      <rect x="4" y="4" width="16" height="16" rx="4.5" />
      <circle cx="12" cy="12" r="3.6" />
      <circle cx="17" cy="7" r="1" fill="currentColor" stroke="none" />
    </Insignia>
  );
}

export function MessengerIcon(props: IconProps) {
  return (
    <Insignia fondo={COLOR_CANAL.messenger} redondo {...props}>
      <path d="M6.5 14.2l3.6-3.8 2.4 2.2 4.9-3.2-3.6 3.8-2.4-2.2z" fill="currentColor" strokeWidth={1.4} />
    </Insignia>
  );
}

export function FacebookIcon(props: IconProps) {
  return (
    <Insignia fondo="#1877F2" redondo {...props}>
      <path d="M13.5 20v-7h2.4l.4-2.8h-2.8V8.6c0-.8.3-1.4 1.4-1.4h1.5V4.7c-.3 0-1.2-.1-2.2-.1-2.2 0-3.6 1.3-3.6 3.7v1.9H8.2V13h2.4v7" fill="currentColor" stroke="none" />
    </Insignia>
  );
}

/** Comentarios de publicaciones: Instagram y Facebook, superpuestos. */
export function ComentariosIcon({ className }: IconProps) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center">
      <InstagramIcon className={className} />
      <FacebookIcon className={cn("-ml-1.5 ring-2 ring-lp-bg", className)} />
    </span>
  );
}

export const canales = [
  { id: "whatsapp", nombre: "WhatsApp", Icon: WhatsAppIcon },
  { id: "instagram", nombre: "Instagram", Icon: InstagramIcon },
  { id: "messenger", nombre: "Messenger", Icon: MessengerIcon },
] as const;
