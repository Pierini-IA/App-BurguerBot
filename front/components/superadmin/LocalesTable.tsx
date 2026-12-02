"use client";

import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Local } from "@/types/local";
import { nombreRubro } from "@/components/estados/rubros";
import { EstadoPlanBadge, PlanBadge } from "./badges";
import { estadoPlan, formatearFecha } from "./plan";

/**
 * Tabla de locales con su plan, el estado del plan (activo / vence pronto / vencido / suspendido)
 * y el vencimiento. El estado vacío y la carga los resuelve la página.
 */
export function LocalesTable({
  locales,
  onEdit,
  onDelete,
}: {
  locales: Local[];
  onEdit: (local: Local) => void;
  onDelete: (local: Local) => void;
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow className="bg-muted/50 hover:bg-muted/50">
          <TableHead className="pl-4">Local</TableHead>
          <TableHead>Teléfono</TableHead>
          <TableHead>Plan</TableHead>
          <TableHead>Estado</TableHead>
          <TableHead>Vencimiento</TableHead>
          <TableHead className="pr-4 text-right">
            <span className="sr-only">Acciones</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {locales.map((local) => {
          const estado = estadoPlan(local);
          return (
            <TableRow key={local.id}>
              <TableCell className="max-w-[320px] pl-4">
                <p className="truncate font-medium text-foreground">{local.nombre}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {nombreRubro(local.rubro) ? `${nombreRubro(local.rubro)} · ` : ""}
                  {local.direccion}
                </p>
              </TableCell>
              <TableCell className="tabular-nums text-muted-foreground">{local.telefono}</TableCell>
              <TableCell>
                <PlanBadge plan={local.planSuscripcion} />
              </TableCell>
              <TableCell>
                <EstadoPlanBadge estado={estado} />
              </TableCell>
              <TableCell
                className={
                  estado === "vencido" ? "font-medium tabular-nums text-destructive" : "tabular-nums text-muted-foreground"
                }
              >
                {formatearFecha(local.fechaFinPlan)}
              </TableCell>
              <TableCell className="pr-4">
                <div className="flex justify-end gap-1">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button variant="ghost" size="icon" aria-label={`Editar ${local.nombre}`} onClick={() => onEdit(local)}>
                        <Pencil aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Editar</TooltipContent>
                  </Tooltip>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        aria-label={`Eliminar ${local.nombre}`}
                        onClick={() => onDelete(local)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Eliminar</TooltipContent>
                  </Tooltip>
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
