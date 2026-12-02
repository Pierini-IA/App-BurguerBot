import { Navbar } from "@/components/landing/navbar";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import type { Metadata } from "next";
import { Features } from "@/components/landing/features";
import { BotStudio } from "@/components/landing/bot-studio";
import { InboxAvisos } from "@/components/landing/inbox-avisos";
import { Pricing } from "@/components/landing/pricing";
import { Contact } from "@/components/landing/contact";
import { Footer } from "@/components/landing/footer";
import { MotionProvider } from "@/components/landing/motion";

const titulo = "Platto · Bot de pedidos por WhatsApp, Instagram y Messenger para tu local";
const descripcion =
  "Un bot que conoce tu menú toma los pedidos por WhatsApp, Instagram y Messenger y los manda a la cocina. Inbox para responder vos, stock, mesas y reservas en un solo panel. Para pizzerías, cafés, hamburgueserías, rotiserías, cervecerías y restaurantes.";

export const metadata: Metadata = {
  title: titulo,
  description: descripcion,
  openGraph: {
    type: "website",
    locale: "es_AR",
    siteName: "Platto",
    title: titulo,
    description: descripcion,
  },
  twitter: { card: "summary", title: titulo, description: descripcion },
};

/**
 * Landing de Platto: hero multicanal, cómo funciona el bot (canales y pasos), editor y
 * simulador del bot, inbox y avisos por email, funcionalidades, planes y contacto.
 * Un solo CTA principal (pedir una demo); las maquetas con datos ficticios dicen "Ejemplo ilustrativo".
 */
export default function Home() {
  return (
    <MotionProvider>
      <Navbar />
      <main>
        <Hero />
        <HowItWorks />
        <BotStudio />
        <InboxAvisos />
        <Features />
        <Pricing />
        <Contact />
      </main>
      <Footer />
    </MotionProvider>
  );
}
