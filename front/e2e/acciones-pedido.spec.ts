import { test, expect } from "@playwright/test";
import { accionesDisponibles, accionParaEstado, puedeImprimir } from "../lib/cocina/reglas";
import { mensajeErrorAccion } from "../lib/cocina/errores";
import { extrasDeItem, subtotalItem } from "../lib/cocina/items";
import { EstadoPedido, Modalidad, type Pedido, type PedidoItem } from "../types/api";
import { Rol } from "../types/usuario";

/**
 * Tests unitarios de la regla de acciones por rol de Cocina/Mostrador.
 * Corren con el runner de Playwright pero sin navegador ni backend.
 *
 * La tabla de abajo se copió a mano de ADR-007 (docs/DECISIONS.md), a propósito
 * independiente de `TRANSICIONES`: si alguien cambia la regla sin cambiar el ADR,
 * esto falla.
 */

const S = "SUPERADMIN";
const A = "ADMIN";
const C = "COCINA";
const M = "MOSTRADOR";

// | Desde → hacia | roles | (solo DELIVERY)
const TABLA_ADR_007: Array<[EstadoPedido, EstadoPedido, string[], boolean?]> = [
  [EstadoPedido.PENDIENTE, EstadoPedido.EN_PREPARACION, [S, A, C]],
  [EstadoPedido.CONFIRMADO, EstadoPedido.EN_PREPARACION, [S, A, C]],
  [EstadoPedido.EN_PREPARACION, EstadoPedido.LISTO, [S, A, C]],
  [EstadoPedido.LISTO, EstadoPedido.EN_CAMINO, [S, A, M], true],
  [EstadoPedido.LISTO, EstadoPedido.ENTREGADO, [S, A, M]],
  [EstadoPedido.EN_CAMINO, EstadoPedido.ENTREGADO, [S, A, M]],
  [EstadoPedido.PENDIENTE, EstadoPedido.CANCELADO, [S, A]],
  [EstadoPedido.CONFIRMADO, EstadoPedido.CANCELADO, [S, A]],
  [EstadoPedido.EN_PREPARACION, EstadoPedido.CANCELADO, [S, A]],
  // ADR-015: gestión cancela un LISTO (sin devolver stock).
  [EstadoPedido.LISTO, EstadoPedido.CANCELADO, [S, A]],
];

const ROLES: Array<[string, Rol]> = [
  [S, Rol.SUPERADMIN],
  [A, Rol.ADMIN],
  [C, Rol.COCINA],
  [M, Rol.MOSTRADOR],
];
const ESTADOS = Object.values(EstadoPedido);
const MODALIDADES = Object.values(Modalidad);

test.describe("accionesDisponibles: todas las combinaciones contra ADR-007", () => {
  for (const [corto, rol] of ROLES) {
    for (const estado of ESTADOS) {
      for (const modalidad of MODALIDADES) {
        const esperado = TABLA_ADR_007.filter(
          ([desde, , roles, soloDelivery]) =>
            desde === estado && roles.includes(corto) && (!soloDelivery || modalidad === Modalidad.DELIVERY)
        ).map(([, hacia]) => hacia);

        test(`${corto} · ${estado} · ${modalidad} → [${esperado.join(", ") || "nada"}]`, () => {
          const acciones = accionesDisponibles(rol, estado, modalidad);
          expect(acciones.map((a) => a.destino).sort()).toEqual([...esperado].sort());
        });
      }
    }
  }
});

test.describe("accionesDisponibles: forma de las acciones", () => {
  test("sin rol o con un rol desconocido no hay acciones", () => {
    for (const estado of ESTADOS) {
      expect(accionesDisponibles(undefined, estado, Modalidad.DELIVERY)).toEqual([]);
      expect(accionesDisponibles(null, estado, Modalidad.DELIVERY)).toEqual([]);
      expect(accionesDisponibles("ROLE_USER", estado, Modalidad.DELIVERY)).toEqual([]);
      expect(accionesDisponibles("ROLE_BOT", estado, Modalidad.DELIVERY)).toEqual([]);
    }
  });

  test("ENTREGADO y CANCELADO no tienen acciones para nadie", () => {
    for (const [, rol] of ROLES) {
      for (const m of MODALIDADES) {
        expect(accionesDisponibles(rol, EstadoPedido.ENTREGADO, m)).toEqual([]);
        expect(accionesDisponibles(rol, EstadoPedido.CANCELADO, m)).toEqual([]);
      }
    }
  });

  test("solo cancelar pide confirmación, va al final y es la única de tono peligro", () => {
    for (const [, rol] of ROLES) {
      for (const estado of ESTADOS) {
        for (const m of MODALIDADES) {
          const acciones = accionesDisponibles(rol, estado, m);
          for (const a of acciones) {
            const esCancelar = a.destino === EstadoPedido.CANCELADO;
            expect(a.confirmar).toBe(esCancelar);
            expect(a.tono === "peligro").toBe(esCancelar);
            expect(a.accion === "cancelar").toBe(esCancelar);
          }
          const idx = acciones.findIndex((a) => a.accion === "cancelar");
          if (idx >= 0) expect(idx).toBe(acciones.length - 1);
          // como mucho una primaria, y si existe es la primera
          const primarias = acciones.filter((a) => a.tono === "primaria");
          expect(primarias.length).toBeLessThanOrEqual(1);
          if (primarias.length) expect(acciones[0].tono).toBe("primaria");
        }
      }
    }
  });

  test("COCINA nunca ve entregar, en camino ni cancelar", () => {
    for (const estado of ESTADOS) {
      for (const m of MODALIDADES) {
        const acciones = accionesDisponibles(Rol.COCINA, estado, m).map((a) => a.accion);
        expect(acciones).not.toContain("entregar");
        expect(acciones).not.toContain("en-camino");
        expect(acciones).not.toContain("cancelar");
      }
    }
  });

  test("MOSTRADOR con un delivery LISTO: en camino es la principal y entregar la alternativa", () => {
    const acciones = accionesDisponibles(Rol.MOSTRADOR, EstadoPedido.LISTO, Modalidad.DELIVERY);
    expect(acciones.map((a) => [a.accion, a.tono])).toEqual([
      ["en-camino", "primaria"],
      ["entregar", "secundaria"],
    ]);
  });

  test("MOSTRADOR con un pedido para retirar LISTO: solo entregar", () => {
    const acciones = accionesDisponibles(Rol.MOSTRADOR, EstadoPedido.LISTO, Modalidad.RETIRAR);
    expect(acciones.map((a) => a.accion)).toEqual(["entregar"]);
    expect(acciones[0].label).toBe("Entregar");
  });

  test("ADMIN con un pedido PENDIENTE: empezar y cancelar", () => {
    const acciones = accionesDisponibles(Rol.ADMIN, EstadoPedido.PENDIENTE, Modalidad.RETIRAR);
    expect(acciones.map((a) => a.label)).toEqual(["Empezar", "Cancelar pedido"]);
  });
});

test.describe("puedeImprimir", () => {
  test("MOSTRADOR, ADMIN y SUPERADMIN imprimen; COCINA y sin sesión no", () => {
    expect(puedeImprimir(Rol.MOSTRADOR)).toBe(true);
    expect(puedeImprimir(Rol.ADMIN)).toBe(true);
    expect(puedeImprimir(Rol.SUPERADMIN)).toBe(true);
    expect(puedeImprimir(Rol.COCINA)).toBe(false);
    expect(puedeImprimir(undefined)).toBe(false);
  });
});

test.describe("accionParaEstado (compatibilidad con el detalle de pedido del admin)", () => {
  const pedido = (estado: EstadoPedido, modalidad: Modalidad) =>
    ({ id: 1, estado, modalidad, items: [], horaPedido: "2026-12-01T12:00:00" }) as Pedido;

  test("por defecto responde como ADMIN, con la acción principal", () => {
    expect(accionParaEstado(pedido(EstadoPedido.PENDIENTE, Modalidad.RETIRAR))?.accion).toBe("iniciar");
    expect(accionParaEstado(pedido(EstadoPedido.EN_PREPARACION, Modalidad.RETIRAR))?.accion).toBe("listo");
    expect(accionParaEstado(pedido(EstadoPedido.LISTO, Modalidad.DELIVERY))?.accion).toBe("en-camino");
    expect(accionParaEstado(pedido(EstadoPedido.LISTO, Modalidad.RETIRAR))?.accion).toBe("entregar");
    expect(accionParaEstado(pedido(EstadoPedido.EN_CAMINO, Modalidad.DELIVERY))?.accion).toBe("entregar");
    expect(accionParaEstado(pedido(EstadoPedido.ENTREGADO, Modalidad.RETIRAR))).toBeNull();
  });

  test("con rol, respeta la regla", () => {
    expect(accionParaEstado(pedido(EstadoPedido.LISTO, Modalidad.RETIRAR), Rol.COCINA)).toBeNull();
    expect(accionParaEstado(pedido(EstadoPedido.PENDIENTE, Modalidad.RETIRAR), Rol.MOSTRADOR)).toBeNull();
  });
});

test.describe("mensajeErrorAccion", () => {
  const axiosError = (status: number, message?: string) => ({
    isAxiosError: true,
    request: {},
    response: { status, data: message ? { message } : {} },
  });

  test("403: dice que el usuario no puede y suma el detalle del backend", () => {
    const r = mensajeErrorAccion(axiosError(403, "Solo ADMIN, MOSTRADOR pueden"), 7);
    expect(r.status).toBe(403);
    expect(r.resincronizar).toBe(false);
    expect(r.mensaje).toContain("no puede");
    expect(r.mensaje).toContain("#7");
    expect(r.mensaje).toContain("Solo ADMIN, MOSTRADOR pueden");
  });

  test("409: avisa que cambió de estado y pide resincronizar", () => {
    const r = mensajeErrorAccion(axiosError(409, "Transición inválida"), 7);
    expect(r.status).toBe(409);
    expect(r.resincronizar).toBe(true);
    expect(r.mensaje).toMatch(/^El pedido #7 ya cambió de estado/);
  });

  test("404: resincroniza", () => {
    expect(mensajeErrorAccion(axiosError(404), 7).resincronizar).toBe(true);
  });

  test("sin respuesta: problema de conexión", () => {
    const r = mensajeErrorAccion({ isAxiosError: true, request: {} });
    expect(r.status).toBeUndefined();
    expect(r.mensaje).toMatch(/conexión/);
  });

  test("otros errores: usa el mensaje del backend o uno genérico", () => {
    expect(mensajeErrorAccion(axiosError(500, "Se rompió")).mensaje).toBe("Se rompió");
    expect(mensajeErrorAccion(axiosError(500)).mensaje).toBe("No se pudo actualizar el pedido.");
    expect(mensajeErrorAccion(new Error("x")).mensaje).toBe("No se pudo actualizar el pedido.");
    expect(mensajeErrorAccion(undefined).mensaje).toBe("No se pudo actualizar el pedido.");
  });
});

test.describe("items: extras y subtotal", () => {
  const item = (over: Partial<PedidoItem>): PedidoItem => ({
    id: 1,
    cantidad: 2,
    producto: { id: 1, nombre: "Doble", precio: 1000 } as PedidoItem["producto"],
    ...over,
  });

  test("lee extrasSeleccionados (L5) y extras sin repetir", () => {
    const it = item({
      extrasSeleccionados: [
        { extra: { id: 1, nombre: "Bacon", precioAdicional: 300 } },
        { extra: { id: 2, nombre: "Cheddar", precioAdicional: 200 } },
        {},
      ],
      extras: [{ id: 1, nombre: "Bacon", precioAdicional: 300 } as NonNullable<PedidoItem["extras"]>[number]],
    });
    expect(extrasDeItem(it)).toEqual([
      { nombre: "Bacon", precio: 300 },
      { nombre: "Cheddar", precio: 200 },
    ]);
  });

  test("sin extras devuelve lista vacía", () => {
    expect(extrasDeItem(item({}))).toEqual([]);
  });

  test("subtotal: (precio + extras) × cantidad, o el que manda el backend", () => {
    const conExtras = item({ extrasSeleccionados: [{ extra: { id: 1, nombre: "Bacon", precioAdicional: 300 } }] });
    expect(subtotalItem(conExtras)).toBe(2600);
    expect(subtotalItem(item({ precioUnitario: 1500 }))).toBe(3000);
    expect(subtotalItem(item({ subtotal: 999 }))).toBe(999);
    expect(subtotalItem(item({ producto: undefined }))).toBeNull();
  });
});
