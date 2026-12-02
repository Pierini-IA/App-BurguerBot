import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import { Navbar } from "@/components/landing/navbar";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { Features, Rubros } from "@/components/landing/features";
import { BotStudio } from "@/components/landing/bot-studio";
import { Delivery } from "@/components/landing/delivery";
import { InboxAvisos } from "@/components/landing/inbox-avisos";
import { Pricing } from "@/components/landing/pricing";
import { Contact } from "@/components/landing/contact";
import { Footer } from "@/components/landing/footer";

// Grotesca apretada solo para la landing; el panel sigue con su tipografía.
const schibsted = Schibsted_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-schibsted",
  display: "swap",
});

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
 * Landing de Platto. Estilo oscuro técnico (claro también disponible): estructura de líneas de
 * 1 px, esquinas casi rectas y el dorado solo como acento. El producto se muestra en movimiento
 * con GSAP: pedido de punta a punta (hero), pasos con scroll fijado, delivery sobre un mapa y
 * carruseles de rubros, canales y funcionalidades. Un solo CTA principal (pedir una demo); las
 * maquetas con datos ficticios dicen "Ejemplo ilustrativo".
 */
export default function Home() {
  return (
    <div className={`${schibsted.variable} min-h-svh bg-lp-bg font-display text-lp-fg`}>
      <Navbar />
      <main>
        <Hero />
        <Rubros />
        <HowItWorks />
        <BotStudio />
        <Delivery />
        <InboxAvisos />
        <Features />
        <Pricing />
        <Contact />
      </main>
      <Footer />
    </div>
  );
}
