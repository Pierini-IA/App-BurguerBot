/**
 * Estados editables v1 (ADR-017): contrato de `/api/local/estados`.
 *
 * Las fases son fijas del sistema (= `pedidos.estado`); cada local edita nombre, color, aviso
 * al cliente y qué pasos opcionales saltea. Las transiciones las calcula el backend.
 */

import type { EstadoPedido } from "@/types/api";

/** Fases del sistema (CONFIRMADO no es fase: los pedidos viejos se muestran como PENDIENTE). */
export type FasePedido =
  | EstadoPedido.PENDIENTE
  | EstadoPedido.EN_PREPARACION
  | EstadoPedido.LISTO
  | EstadoPedido.EN_CAMINO
  | EstadoPedido.ENTREGADO
  | EstadoPedido.CANCELADO;

/** Tokens de la paleta accesible (los define el backend). */
export type ColorEstado =
  | "gris"
  | "dorado"
  | "naranja"
  | "rojo"
  | "rosa"
  | "violeta"
  | "azul"
  | "cian"
  | "verde"
  | "apagado";

export type Rubro =
  | "HAMBURGUESERIA"
  | "PIZZERIA"
  | "HELADERIA"
  | "CAFE"
  | "RESTAURANTE"
  | "ROTISERIA"
  | "CERVECERIA"
  | "PANADERIA"
  | "OTRO";

export type PlantillaEstados =
  | "CLASICO"
  | "HAMBURGUESERIA"
  | "PIZZERIA"
  | "HELADERIA"
  | "CAFE"
  | "RESTAURANTE"
  | "ROTISERIA"
  | "CERVECERIA"
  | "PANADERIA";

export interface FaseLocal {
  fase: FasePedido;
  /** Nombre visible en el local ("Armando tu pote"). */
  nombre: string;
  color: ColorEstado | string;
  avisoActivo: boolean;
  avisoTexto: string | null;
  salteado: boolean;
  /** El sistema permite saltear este paso (preparación, listo y despacho). */
  salteable: boolean;
  /** El sistema permite avisarle al cliente en esta fase (todas menos la nueva). */
  avisable: boolean;
  /** Nombre de la fase en el sistema ("En preparación"). */
  nombreSistema: string;
  /** Qué significa la fase y cuándo sale el aviso. */
  ayuda: string;
}

export interface TransicionLocal {
  desde: EstadoPedido;
  hacia: EstadoPedido;
  /** Roles del panel que pueden hacerla (`ROLE_ADMIN`, ...). */
  roles: string[];
  /** Solo pedidos DELIVERY (el despacho). */
  soloDelivery: boolean;
}

export interface FlujoEstados {
  rubro: Rubro | null;
  /** Las seis fases, en orden. */
  fases: FaseLocal[];
  /** Transiciones efectivas: dentro de un estado, la primera que no es cancelar es la principal. */
  transiciones: TransicionLocal[];
  paleta: string[];
  variables: string[];
}

export interface FaseEditable {
  fase: FasePedido;
  nombre: string;
  color: string;
  avisoActivo: boolean;
  avisoTexto: string | null;
  salteado: boolean;
}

export interface OpcionCatalogo {
  id: string;
  nombre: string;
  descripcion: string;
}

export interface CatalogoEstados {
  plantillas: OpcionCatalogo[];
  rubros: OpcionCatalogo[];
}
