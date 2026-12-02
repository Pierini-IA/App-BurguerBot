import type { SVGProps } from "react";

/**
 * Íconos simplificados de los canales donde atiende el bot. Son decorativos: siempre van
 * acompañados del nombre del canal en texto, así que llevan `aria-hidden`.
 */
type IconProps = SVGProps<SVGSVGElement>;

export function WhatsAppIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M3.5 20.5l1.3-4A8.5 8.5 0 1 1 8 19.6z" />
      <path d="M9 8.6c0 3.3 2.9 6.4 6.4 6.4l1-1.4-1.9-1-1 .9c-1-.4-2.1-1.5-2.5-2.5l.9-1-1-1.9z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function InstagramIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
      <circle cx="12" cy="12" r="3.8" />
      <circle cx="17.2" cy="6.8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function MessengerIcon(props: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="M12 3.5c-4.8 0-8.5 3.5-8.5 8 0 2.5 1.1 4.6 3 6.1v3l2.8-1.5c.9.3 1.8.4 2.7.4 4.8 0 8.5-3.5 8.5-8s-3.7-8-8.5-8z" />
      <path d="M7.5 13.6l3-3.2 2 2 3-2.1-3 3.2-2-2z" fill="currentColor" />
    </svg>
  );
}

export const canales = [
  { id: "whatsapp", nombre: "WhatsApp", Icon: WhatsAppIcon },
  { id: "instagram", nombre: "Instagram", Icon: InstagramIcon },
  { id: "messenger", nombre: "Messenger", Icon: MessengerIcon },
] as const;
