import { BotView } from "@/components/bot/bot-view";

/**
 * Personalización del bot de WhatsApp y simulador (capa L10, ADR-010).
 * El editor funciona con cualquier plan; el simulador requiere la feature BOT_WHATSAPP
 * (si no, el backend responde 402 y se muestra el estado de upsell).
 */
export default function BotPage() {
  return <BotView />;
}
