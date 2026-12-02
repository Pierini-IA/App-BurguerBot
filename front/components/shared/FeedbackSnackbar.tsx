"use client";

import { useEffect } from "react";
import { toast } from "sonner";
import { SnackbarSeverity } from "@/lib/hooks/useSnackbar";
import { defaults } from "@/lib/config/defaults";

interface FeedbackSnackbarProps {
  open: boolean;
  message: string;
  severity: SnackbarSeverity;
  onClose: () => void;
}

/**
 * Puente entre el hook `useSnackbar` y los toasts de Sonner: cuando `open` pasa a true,
 * muestra el toast y cierra el estado. No renderiza nada propio.
 *
 * @example
 * const snackbar = useSnackbar();
 * snackbar.showSnackbar("Guardado", "success");
 * <FeedbackSnackbar {...snackbar} onClose={snackbar.hideSnackbar} />
 */
export const FeedbackSnackbar: React.FC<FeedbackSnackbarProps> = ({ open, message, severity, onClose }) => {
  useEffect(() => {
    if (!open) return;
    toast[severity](message, { duration: defaults.snackbarAutoHideDuration });
    onClose();
  }, [open, message, severity, onClose]);
  return null;
};
