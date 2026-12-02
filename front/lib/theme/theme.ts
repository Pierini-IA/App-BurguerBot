"use client";

import { createTheme } from "@mui/material/styles";

/**
 * Tema de Material UI para Platto, mientras dura la migración a Tailwind + shadcn.
 *
 * Los colores son la traducción a hex de los tokens OKLCH de `app/globals.css`, para que las
 * pantallas que siguen en MUI combinen con el shell nuevo. Usa variables CSS con el selector de
 * clase `.dark`, la misma clase que pone `next-themes`, así el modo oscuro cambia en los dos mundos.
 */
const carbon = "#120f0b";

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: "class" },
  colorSchemes: {
    light: {
      palette: {
        primary: { main: "#eab532", light: "#f3cc6a", dark: "#8c5f00", contrastText: carbon },
        secondary: { main: carbon, light: "#3a3224", dark: "#000000", contrastText: "#f7f5f1" },
        success: { main: "#2e7d32", contrastText: "#ffffff" },
        warning: { main: "#b25e00", contrastText: "#ffffff" },
        error: { main: "#cc2827", contrastText: "#ffffff" },
        info: { main: "#0b6bcb", contrastText: "#ffffff" },
        background: { default: "#fefdfb", paper: "#ffffff" },
        text: { primary: carbon, secondary: "#615d56", disabled: "#8f8a80" },
        divider: "#e4e1da",
      },
    },
    dark: {
      palette: {
        primary: { main: "#f7c243", light: "#f9d47a", dark: "#d9a21f", contrastText: carbon },
        secondary: { main: "#f4f1ec", contrastText: carbon },
        success: { main: "#66bb6a", contrastText: carbon },
        warning: { main: "#ffb74d", contrastText: carbon },
        error: { main: "#fa6863", contrastText: carbon },
        info: { main: "#64b5f6", contrastText: carbon },
        background: { default: "#1c160d", paper: "#261e11" },
        text: { primary: "#f4f1ec", secondary: "#b2aa9d", disabled: "#7d766a" },
        divider: "#3a3224",
      },
    },
  },

  typography: {
    fontFamily: 'var(--font-poppins), "Helvetica", "Arial", sans-serif',
    h1: { fontSize: "2.5rem", fontWeight: 700, lineHeight: 1.2 },
    h2: { fontSize: "2rem", fontWeight: 600, lineHeight: 1.3 },
    h3: { fontSize: "1.75rem", fontWeight: 600, lineHeight: 1.4 },
    h4: { fontSize: "1.5rem", fontWeight: 600, lineHeight: 1.4 },
    h5: { fontSize: "1.25rem", fontWeight: 500, lineHeight: 1.5 },
    h6: { fontSize: "1rem", fontWeight: 600, lineHeight: 1.5 },
    body1: { fontSize: "1rem", lineHeight: 1.5 },
    body2: { fontSize: "0.875rem", lineHeight: 1.43 },
    button: { textTransform: "none", fontWeight: 600 },
  },

  shape: { borderRadius: 8 },

  components: {
    // El dorado de superficie (`primary.main`) no da contraste como color de texto sobre claro:
    // donde MUI lo usa como texto, se usa el dorado de texto (`primary.dark`).
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 8, fontWeight: 600 },
        textPrimary: ({ theme }) => ({ color: theme.vars?.palette.primary.dark }),
        outlinedPrimary: ({ theme }) => ({ color: theme.vars?.palette.primary.dark }),
      },
    },
    MuiLink: {
      styleOverrides: {
        root: ({ theme }) => ({ color: theme.vars?.palette.primary.dark }),
      },
    },
    MuiCard: {
      styleOverrides: {
        root: ({ theme }) => ({
          borderRadius: 12,
          border: `1px solid ${theme.vars?.palette.divider ?? theme.palette.divider}`,
          boxShadow: "none",
        }),
      },
    },
    MuiPaper: {
      styleOverrides: { root: { backgroundImage: "none" } },
    },
    MuiChip: {
      styleOverrides: { root: { borderRadius: 8, fontWeight: 500 } },
    },
    MuiTab: {
      styleOverrides: {
        root: ({ theme }) => ({
          textTransform: "none",
          fontWeight: 600,
          "&.Mui-selected": { color: theme.vars?.palette.text.primary },
        }),
      },
    },
    MuiTableHead: {
      styleOverrides: {
        root: {
          "& .MuiTableCell-head": { fontWeight: 700 },
        },
      },
    },
  },
});
