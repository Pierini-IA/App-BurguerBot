"use client";

import { useEffect, useState } from "react";

/** Un solo tick por segundo para todos los tiempos de un tablero. */
export function useReloj(intervaloMs = 1000): number {
  const [ahoraMs, setAhoraMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAhoraMs(Date.now()), intervaloMs);
    return () => window.clearInterval(id);
  }, [intervaloMs]);
  return ahoraMs;
}
