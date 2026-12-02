"use client";

import React, { useEffect } from "react";
import { ThemeProvider, useColorScheme } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import { useTheme as useNextTheme } from "next-themes";
import { theme } from "@/lib/theme/theme";

/**
 * MUI sigue el modo que decide `next-themes` (única fuente de verdad del claro/oscuro).
 * Sin storage propio, para que MUI no guarde ni pise la clase del `<html>` por su cuenta.
 */
function SyncMuiColorScheme() {
  const { resolvedTheme } = useNextTheme();
  const { setMode } = useColorScheme();
  useEffect(() => {
    if (resolvedTheme === "dark" || resolvedTheme === "light") setMode(resolvedTheme);
  }, [resolvedTheme, setMode]);
  return null;
}

/** Tema de MUI para las pantallas que todavía no migraron a Tailwind + shadcn. */
export function ThemeRegistry({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider theme={theme} storageManager={null} disableTransitionOnChange>
      <SyncMuiColorScheme />
      <CssBaseline />
      {children}
    </ThemeProvider>
  );
}
