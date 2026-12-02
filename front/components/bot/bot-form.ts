import { z } from "zod";
import {
  EMOJIS,
  ESTILOS_CIERRE,
  LARGOS_RESPUESTA,
  LIMITES_BOT,
  MEDIOS_PAGO_BOT,
  REGISTROS,
  TONOS,
  type MedioPagoBot,
  type PersonalizacionBot,
  type PlantillaBot,
  type PlantillaBotId,
  type VozBot,
} from "@/types/bot";

/**
 * Formulario del editor del bot. Los textos van como string ("" = default del backend) y el
 * costo de envío como string para que el input pueda quedar vacío. Mismos límites que
 * `PersonalizacionBotDTO` (ADR-010).
 */

const L = LIMITES_BOT;

const max = (n: number) => `Máximo ${n} caracteres`;

/** Costo de envío: vacío (no informado) o un número de 0 a 1.000.000 con hasta 2 decimales. */
const costoEnvio = z.string().superRefine((v, ctx) => {
  const t = v.trim().replace(",", ".");
  if (t === "") return;
  const n = Number(t);
  if (!Number.isFinite(n) || !/^\d+(\.\d{1,2})?$/.test(t)) {
    ctx.addIssue({ code: "custom", message: "Ingresá un monto válido (hasta 2 decimales), o dejalo vacío" });
  } else if (n < 0 || n > L.costoEnvioMax) {
    ctx.addIssue({ code: "custom", message: "Tiene que estar entre $0 y $1.000.000" });
  }
});

const lista = (cantidad: number, largo: number, nombre: string) =>
  z
    .array(z.string().refine((s) => s.trim().length > 0, "No puede estar vacío").refine((s) => s.length <= largo, max(largo)))
    .max(cantidad, `Hasta ${cantidad} ${nombre}`);

export const botSchema = z.object({
  voz: z.object({
    nombreBot: z.string().max(L.nombreBot, max(L.nombreBot)),
    tono: z.enum(TONOS),
    registro: z.enum(REGISTROS),
    emojis: z.enum(EMOJIS),
    largoRespuesta: z.enum(LARGOS_RESPUESTA),
    estiloCierre: z.enum(ESTILOS_CIERRE),
  }),
  mensajes: z.object({
    saludo: z.string().max(L.saludo, max(L.saludo)),
    fueraDeHorario: z.string().max(L.fueraDeHorario, max(L.fueraDeHorario)),
  }),
  negocio: z.object({
    zonasEnvio: lista(L.zonasEnvio, L.zona, "zonas"),
    costoEnvio,
    // vacío en el backend = "todos"; en el editor se pide al menos uno para que no confunda
    mediosPago: z.array(z.enum(MEDIOS_PAGO_BOT)).min(1, "Elegí al menos un medio de pago"),
    notas: z.string().max(L.notas, max(L.notas)),
    promosDestacadas: lista(L.promosDestacadas, L.promo, "promos"),
  }),
});

export type BotFormValues = z.infer<typeof botSchema>;

/** Rutas del formulario a las que se pueden asignar errores del backend. */
export const CAMPOS_BOT = [
  "voz.nombreBot",
  "voz.tono",
  "voz.registro",
  "voz.emojis",
  "voz.largoRespuesta",
  "voz.estiloCierre",
  "mensajes.saludo",
  "mensajes.fueraDeHorario",
  "negocio.zonasEnvio",
  "negocio.costoEnvio",
  "negocio.mediosPago",
  "negocio.notas",
  "negocio.promosDestacadas",
] as const;
export type CampoBot = (typeof CAMPOS_BOT)[number];

/** Campos de la voz que pisa una plantilla (el nombre del bot no). */
export const CAMPOS_VOZ_PLANTILLA = ["tono", "registro", "emojis", "largoRespuesta", "estiloCierre"] as const;

/**
 * Traduce una ruta de `validationErrors` del backend a un campo del formulario:
 * `negocio.zonasEnvio[3]` o `negocio.zonasEnvio[3].<list element>` → `negocio.zonasEnvio`.
 * Algunos errores pueden venir con el prefijo del request del simulador (`personalizacion.`).
 *
 * @returns el campo, o `null` si la ruta no corresponde a ningún campo del editor.
 */
export function campoDeRuta(ruta: string): CampoBot | null {
  const limpia = ruta
    .replace(/^personalizacion\./, "")
    .replace(/\[\d+\].*$/, "")
    .replace(/\.<[^>]+>$/, "");
  return (CAMPOS_BOT as readonly string[]).includes(limpia) ? (limpia as CampoBot) : null;
}

export function aFormulario(p: PersonalizacionBot): BotFormValues {
  return {
    voz: {
      nombreBot: p.voz.nombreBot ?? "",
      tono: p.voz.tono,
      registro: p.voz.registro,
      emojis: p.voz.emojis,
      largoRespuesta: p.voz.largoRespuesta,
      estiloCierre: p.voz.estiloCierre,
    },
    mensajes: {
      saludo: p.mensajes.saludo ?? "",
      fueraDeHorario: p.mensajes.fueraDeHorario ?? "",
    },
    negocio: {
      zonasEnvio: [...p.negocio.zonasEnvio],
      costoEnvio: p.negocio.costoEnvio === null ? "" : String(p.negocio.costoEnvio),
      // el GET ya trae los 5 si el local no eligió; se ordenan como el enum
      mediosPago: MEDIOS_PAGO_BOT.filter((m) => p.negocio.mediosPago.includes(m)),
      notas: p.negocio.notas ?? "",
      promosDestacadas: [...p.negocio.promosDestacadas],
    },
  };
}

const textoONull = (s: string) => {
  const t = s.trim();
  return t === "" ? null : t;
};

/** Plantilla cuya voz coincide con la del formulario (o `null` si es una voz a medida). */
export function plantillaQueCoincide(voz: Pick<VozBot, (typeof CAMPOS_VOZ_PLANTILLA)[number]>, plantillas: PlantillaBot[]): PlantillaBotId | null {
  const p = plantillas.find((pl) => CAMPOS_VOZ_PLANTILLA.every((c) => pl.voz[c] === voz[c]));
  return p?.id ?? null;
}

/** Cuerpo del PUT (y borrador del simulador) a partir del formulario. */
export function aDTO(v: BotFormValues, plantillas: PlantillaBot[]): PersonalizacionBot {
  const costo = v.negocio.costoEnvio.trim().replace(",", ".");
  return {
    plantilla: plantillaQueCoincide(v.voz, plantillas),
    voz: { ...v.voz, nombreBot: textoONull(v.voz.nombreBot) },
    mensajes: {
      saludo: textoONull(v.mensajes.saludo),
      fueraDeHorario: textoONull(v.mensajes.fueraDeHorario),
    },
    negocio: {
      zonasEnvio: v.negocio.zonasEnvio.map((z) => z.trim()).filter(Boolean),
      costoEnvio: costo === "" ? null : Number(costo),
      mediosPago: [...v.negocio.mediosPago] as MedioPagoBot[],
      notas: textoONull(v.negocio.notas),
      promosDestacadas: v.negocio.promosDestacadas.map((p) => p.trim()).filter(Boolean),
    },
  };
}

// ==================== Etiquetas para la UI ====================

export const ETIQUETAS = {
  tono: { AMABLE: "Amable", CANCHERO: "Canchero", ELEGANTE: "Elegante", DIRECTO: "Directo" },
  registro: { VOS: "De vos", USTED: "De usted" },
  emojis: { NINGUNO: "Ninguno", POCOS: "Pocos", MUCHOS: "Muchos" },
  largoRespuesta: { MUY_CORTO: "Muy corto", CORTO: "Corto", DETALLADO: "Detallado" },
  estiloCierre: {
    NINGUNO: "Sin cierre especial",
    PREGUNTA: "Con una pregunta",
    INVITACION: "Con una invitación",
    AGRADECIMIENTO: "Agradeciendo",
  },
  mediosPago: {
    EFECTIVO: "Efectivo",
    TRANSFERENCIA: "Transferencia",
    TARJETA_DEBITO: "Tarjeta de débito",
    TARJETA_CREDITO: "Tarjeta de crédito",
    QR: "QR",
  },
} as const;
