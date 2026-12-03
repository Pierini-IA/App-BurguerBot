import { toast, type ExternalToast } from "sonner";

/**
 * Avisos de la pantalla de mozo. Salen arriba: abajo están las acciones de la mesa y un aviso
 * las taparía justo cuando el mozo las necesita.
 */
const ARRIBA: ExternalToast = { position: "top-center" };

export const aviso = {
  ok: (texto: string, opciones?: ExternalToast) => toast.success(texto, { ...ARRIBA, ...opciones }),
  info: (texto: string, opciones?: ExternalToast) => toast.info(texto, { ...ARRIBA, ...opciones }),
  error: (texto: string, opciones?: ExternalToast) => toast.error(texto, { ...ARRIBA, ...opciones }),
};
