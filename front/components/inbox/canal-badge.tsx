import { Bot, Hand } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { FacebookIcon, InstagramIcon, MessengerIcon, WhatsAppIcon } from "@/components/landing/channel-icons";
import type { CanalInbox, ConversacionInbox } from "@/types/inbox";
import { ETIQUETA_CANAL } from "./formato";

/** Los mismos íconos con color de marca que la landing: el canal se reconoce de un vistazo. */
const ICONO_CANAL = {
  WHATSAPP: WhatsAppIcon,
  INSTAGRAM_DM: InstagramIcon,
  MESSENGER: MessengerIcon,
  INSTAGRAM_COMMENT: InstagramIcon,
  FACEBOOK_COMMENT: FacebookIcon,
} as const satisfies Record<CanalInbox, unknown>;

/** Canal de Meta por el que escribió el cliente. El texto queda neutro (contraste); el color va en el ícono. */
export function CanalBadge({ canal }: { canal: CanalInbox }) {
  const Icono = ICONO_CANAL[canal];
  return (
    <Badge variant="outline" data-testid="canal-badge" data-canal={canal}>
      <Icono className="-ml-0.5 size-3.5" />
      {ETIQUETA_CANAL[canal]}
    </Badge>
  );
}

/**
 * Quién atiende la conversación. "Atendida por vos" cuando la tomó el usuario actual.
 * HUMANO usa el dorado (acción en curso); BOT queda neutro. HUMANO sin dueño = la derivó el
 * bot (`derivar_a_humano`, ADR-015) y nadie la tomó todavía.
 */
export function EstadoBadge({
  conversacion,
  usuarioActual,
}: {
  conversacion: Pick<ConversacionInbox, "estado" | "tomadaPor">;
  usuarioActual: string | null;
}) {
  if (conversacion.estado === "BOT") {
    return (
      <Badge variant="secondary" data-testid="estado-badge">
        <Bot data-icon="inline-start" aria-hidden="true" />
        Bot
      </Badge>
    );
  }
  const propia = !!usuarioActual && conversacion.tomadaPor === usuarioActual;
  return (
    <Badge variant="default" data-testid="estado-badge">
      <Hand data-icon="inline-start" aria-hidden="true" />
      {propia
        ? "Atendida por vos"
        : conversacion.tomadaPor
          ? `Atendida por ${conversacion.tomadaPor}`
          : "Derivada · sin asignar"}
    </Badge>
  );
}
