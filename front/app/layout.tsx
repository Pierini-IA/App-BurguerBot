import type { Metadata } from "next";
import { Poppins, Barlow_Condensed } from "next/font/google";
import { AppRouterCacheProvider } from "@mui/material-nextjs/v16-appRouter";
import "./globals.css";
import { ThemeRegistry } from "@/components/ThemeRegistry";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
  display: "swap",
});

// Tipografía condensada tipo cartelería de cocina — usada en el panel de cocina.
const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Platto · Pedidos, cocina y bot de WhatsApp para tu hamburguesería",
  description:
    "Platto toma los pedidos por WhatsApp, los manda a la cocina y te ordena el menú, el stock y las mesas en un solo panel.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning className={`${poppins.variable} ${barlowCondensed.variable}`}>
      <body className="font-sans">
        <AppRouterCacheProvider options={{ key: "mui", enableCssLayer: true }}>
          <ThemeProvider>
            <ThemeRegistry>
              <TooltipProvider delayDuration={200}>
                {children}
                <Toaster position="bottom-center" richColors closeButton />
              </TooltipProvider>
            </ThemeRegistry>
          </ThemeProvider>
        </AppRouterCacheProvider>
      </body>
    </html>
  );
}
