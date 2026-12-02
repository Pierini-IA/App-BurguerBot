"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

/**
 * `/admin` no tiene contenido propio: el dashboard real vive en `/admin/dashboard`
 * (así coincide con el ítem del sidebar). Esto solo evita un 404 si alguien
 * entra a la raíz del panel.
 */
export default function AdminIndexPage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/dashboard");
  }, [router]);

  return (
    <div className="flex justify-center py-16" role="status">
      <Loader2 className="size-8 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden="true" />
      <span className="sr-only">Cargando el panel…</span>
    </div>
  );
}
