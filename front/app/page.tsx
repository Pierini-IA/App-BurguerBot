import { Navbar } from "@/components/landing/navbar";
import { Hero } from "@/components/landing/hero";
import { HowItWorks } from "@/components/landing/how-it-works";
import { Features } from "@/components/landing/features";
import { Pricing } from "@/components/landing/pricing";
import { Contact } from "@/components/landing/contact";
import { Footer } from "@/components/landing/footer";
import { MotionProvider } from "@/components/landing/motion";

/**
 * Landing de Platto: hero, cómo funciona el bot, funcionalidades, planes y contacto.
 * Un solo CTA principal (pedir una demo); las maquetas con datos ficticios dicen "Ejemplo ilustrativo".
 */
export default function Home() {
  return (
    <MotionProvider>
      <Navbar />
      <main>
        <Hero />
        <HowItWorks />
        <Features />
        <Pricing />
        <Contact />
      </main>
      <Footer />
    </MotionProvider>
  );
}
