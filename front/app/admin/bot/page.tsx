import { BotView } from "@/components/bot/bot-view";

/**
 * Personalización del bot de WhatsApp y simulador (capa L10, ADR-010).
 * Sin la feature BOT_WHATSAPP la página muestra solo el upsell (ADR-015); el backend igual
 * deja leer y guardar la personalización con cualquier plan. Si el simulador recibe 402 (plan
 * vencido a mitad de sesión) muestra su propio upsell, y 429 si se terminó el cupo diario.
 */
export default function BotPage() {
  return <BotView />;
}
