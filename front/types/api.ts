import { UnidadMedida } from "./producto";

// ================================
// 🎯 API Types - Platto
// ================================

/**
 * Tipos completos para la API del panel de administración.
 * Basados en la documentación del backend (ADMIN-API-DOCUMENTATION.md)
 */

// ========== ENUMS ==========

export enum Rol {
  SUPERADMIN = "ROLE_SUPERADMIN",
  ADMIN = "ROLE_ADMIN",
  COCINA = "ROLE_COCINA",
  MOSTRADOR = "ROLE_MOSTRADOR",
  MOZO = "ROLE_MOZO",
}

export enum EstadoPedido {
  PENDIENTE = "PENDIENTE",
  CONFIRMADO = "CONFIRMADO",
  EN_PREPARACION = "EN_PREPARACION",
  LISTO = "LISTO",
  EN_CAMINO = "EN_CAMINO",
  ENTREGADO = "ENTREGADO",
  CANCELADO = "CANCELADO",
}

export enum Modalidad {
  DELIVERY = "DELIVERY",
  RETIRAR = "RETIRAR",
  /** Pedido tomado en una mesa del salón (ADR-019): no lo ofrece el bot ni el alta de mostrador. */
  SALON = "SALON",
}

export enum MedioPago {
  EFECTIVO = "EFECTIVO",
  TRANSFERENCIA = "TRANSFERENCIA",
  TARJETA_DEBITO = "TARJETA_DEBITO",
  TARJETA_CREDITO = "TARJETA_CREDITO",
  QR = "QR",
  /** Link de pago de Mercado Pago que manda el bot (ADR-021). */
  MERCADO_PAGO = "MERCADO_PAGO",
}

export enum EstadoPago {
  PENDIENTE = "PENDIENTE",
  PAGADO = "PAGADO",
  RECHAZADO = "RECHAZADO",
}

export enum EstadoReserva {
  CONFIRMADA = "CONFIRMADA",
  OCUPADA = "OCUPADA",
  CANCELADA = "CANCELADA",
  FINALIZADA = "FINALIZADA",
}

export enum PlanSuscripcion {
  FREE = "FREE",
  BASIC = "BASIC",
  PREMIUM = "PREMIUM",
  ENTERPRISE = "ENTERPRISE",
}

// Única fuente de la unidad de medida (igual al enum del backend, con g/kg/ml/l: ADR-017).
export { UnidadMedida };

export enum Categoria {
  HAMBURGUESAS = "HAMBURGUESAS",
  PAPAS = "PAPAS",
  BEBIDAS = "BEBIDAS",
  POSTRES = "POSTRES",
  EXTRAS = "EXTRAS",
}

// ========== INGREDIENTES ==========

export interface Ingrediente {
  id: number;
  nombre: string;
  stockActual: number;
  stockMinimo: number;
  unidadMedida: UnidadMedida;
  disponible: boolean;
  localId: number;
}

export interface CreateIngredienteDTO {
  nombre: string;
  stockActual: number;
  stockMinimo: number;
  unidadMedida: UnidadMedida;
  disponible: boolean;
}

// ========== PRODUCTOS ==========

export interface Producto {
  id: number;
  nombre: string;
  descripcion: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  destacado: boolean;
  imagenUrl?: string;
  tiempoPreparacion?: number; // minutos
  ingredientes: Ingrediente[];
  localId: number;
}

export interface CreateProductoDTO {
  nombre: string;
  descripcion: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  destacado: boolean;
  imagenUrl?: string;
  tiempoPreparacion?: number;
  ingredientesIds: number[];
}

export type UpdateProductoDTO = Partial<CreateProductoDTO>;

// ========== MESAS ==========

export interface Mesa {
  id: number;
  numero: number;
  capacidad: number;
  /** Lo que devuelve el backend: si la mesa acepta reservas nuevas. */
  disponible?: boolean;
  /** @deprecated el backend no lo envía; usar `disponible`. */
  ocupada?: boolean;
  localId?: number;
  reservaActual?: Reserva;
  /** Mapa del salón (ADR-024): columna y fila; `null` = sin ubicar. Solo los cambia `PUT /admin/mesas/mapa`. */
  posX?: number | null;
  posY?: number | null;
  forma?: FormaMesa;
  /** "Salón", "Vereda"…; `null` = sin sector. */
  sector?: string | null;
}

/** Cómo se dibuja la mesa en el mapa del salón. */
export type FormaMesa = "CUADRADA" | "REDONDA" | "RECTANGULAR";

/** Un elemento de `PUT /api/admin/mesas/mapa`. */
export interface PosicionMesaDTO {
  id: number;
  posX: number | null;
  posY: number | null;
  forma: FormaMesa;
  sector: string | null;
}

export interface CreateMesaDTO {
  numero: number;
  capacidad: number;
  /** En el PUT el backend lo pisa: mandarlo siempre. */
  disponible?: boolean;
}

export type UpdateMesaDTO = Partial<CreateMesaDTO>;

// ========== CATEGORÍAS ==========

export interface CategoriaDTO {
  id: number;
  nombre: string;
  descripcion?: string;
  orden: number;
  activo: boolean;
  localId: number;
  localNombre: string;
  cantidadProductos: number;
  cantidadExtras: number;
}

export interface CreateCategoriaDTO {
  nombre: string;
  descripcion?: string;
  orden: number;
  activo: boolean;
}

export type UpdateCategoriaDTO = Partial<CreateCategoriaDTO>;

// ========== EXTRAS ==========

export interface ExtraDTO {
  id: number;
  nombre: string;
  descripcion?: string;
  precioAdicional: number;
  activo: boolean;
  localId: number;
  localNombre: string;
  categoriaId?: number;
  categoriaNombre?: string;
  esObligatorio: boolean;
}

export interface CreateExtraDTO {
  nombre: string;
  descripcion?: string;
  precioAdicional: number;
  activo: boolean;
  categoriaId?: number;
  esObligatorio: boolean;
}

export type UpdateExtraDTO = Partial<CreateExtraDTO>;

// ========== LOCALES ==========

export interface LocalDTO {
  id: number;
  nombre: string;
  direccion: string;
  telefono: string;
  planSuscripcion: PlanSuscripcion;
  planActivo: boolean;
  fechaInicioPlan?: string; // ISO date
  fechaFinPlan?: string; // ISO date
}

export interface CreateLocalDTO {
  nombre: string;
  direccion: string;
  telefono: string;
  planSuscripcion: PlanSuscripcion;
  planActivo: boolean;
  fechaInicioPlan?: string;
  fechaFinPlan?: string;
}

export type UpdateLocalDTO = Partial<CreateLocalDTO>;

// ========== USUARIOS ==========

export interface Usuario {
  id: number;
  username: string;
  rol: Rol;
  telefonoLocal?: string;
  enabled: boolean;
  createdAt: string;
}

export interface UsuarioCreateDTO {
  username: string;
  password: string;
  rol: Rol;
  telefonoLocal?: string;
}

// ========== CLIENTES ==========

export interface Cliente {
  id: number;
  nombre: string;
  telefono: string;
  direccion?: string;
}

export interface ClienteDTO {
  nombre: string;
  telefono: string;
  direccion?: string;
}

// ========== PEDIDOS ==========

/** Extra elegido para un item del pedido (tal como lo serializa el backend). */
export interface PedidoItemExtra {
  extra?: { id: number; nombre: string; precioAdicional?: number };
}

export interface PedidoItem {
  id: number;
  producto?: Producto;
  cantidad: number;
  /** Notas de cocina del item, ej. "sin cebolla", "punto jugoso". */
  observaciones?: string;
  extrasSeleccionados?: PedidoItemExtra[];
  // Campos de precio: solo presentes en algunas respuestas.
  precioUnitario?: number;
  subtotal?: number;
  extras?: ExtraDTO[];
}

export enum OrigenPedido {
  BOT = "BOT",
  LOCAL = "LOCAL",
}

/** Canal de chat por el que entró un pedido del bot (ADR-016/017). */
export type CanalPedido = "WHATSAPP" | "INSTAGRAM_DM" | "MESSENGER";

export interface Pedido {
  id: number;
  cliente?: Cliente;
  modalidad: Modalidad;
  /** Número de mesa cuando es una comanda del salón; `null`/ausente en el resto. */
  mesaNumero?: number | null;
  estado: EstadoPedido;
  items: PedidoItem[];
  /** Total cobrado: ítems (con promo y extras) + `costoEnvio`. */
  total?: number;
  /** Costo de envío sumado al total (solo DELIVERY; 0 = sin costo). ADR-015. */
  costoEnvio?: number;
  direccionEnvio?: string;
  medioPago?: MedioPago;
  estadoPago?: EstadoPago;
  /** Link de Mercado Pago que el bot le mandó al cliente (ADR-021). */
  linkPago?: string | null;
  /** Id del pago aprobado en Mercado Pago; null = todavía no se pagó por ahí. */
  mpPaymentId?: string | null;
  /** Cuándo Mercado Pago aprobó el pago (ISO, sin zona). */
  pagadoEn?: string | null;
  origenPedido?: OrigenPedido;
  /**
   * Canal por el que pidió el cliente (ADR-017): los avisos de estado salen por ahí.
   * `null`/ausente = cargado en el panel o el mostrador.
   */
  canal?: CanalPedido | null;
  horaPedido: string; // ISO datetime
  /** Para cuándo lo pidió el cliente (solo hoy, ADR-017); null/ausente = lo antes posible. */
  horaProgramada?: string | null;
  horaEstimadaEntrega?: string;
  requestId?: string;
  localId?: number;
  repartidorNombre?: string;
}

export interface PedidoItemDTO {
  productoId: number;
  cantidad: number;
  extrasIds?: number[];
}

export interface PedidoDTO {
  requestId: string;
  cliente: ClienteDTO;
  modalidad: Modalidad;
  direccionEnvio?: string;
  medioPago: MedioPago;
  items: PedidoItemDTO[];
  horaPedido?: string; // "HH:mm"
}

// ========== RESERVAS ==========

/** Mesa dentro de una reserva (`MesaDTO` del backend). */
export interface MesaDTO {
  id: number;
  numero: number;
  capacidad: number;
  /** Mesa habilitada para reservar (la ocupación se calcula por franja horaria). */
  disponible: boolean;
}

export interface Reserva {
  id: number;
  cliente: Cliente;
  horaReserva: string; // ISO datetime
  numeroPersonas: number;
  mesas: Mesa[];
  estado: EstadoReserva;
  gastoTotal?: number;
  observaciones?: string;
  requestId: string;
}

export interface ReservaDTO {
  cliente: ClienteDTO;
  horaReserva: string; // ISO datetime
  numeroPersonas: number;
  observaciones?: string;
  requestId: string;
}

export interface ReservaResponseDTO {
  id: number;
  cliente: ClienteDTO;
  horaReserva: string;
  /** Fin de la franja que ocupa la reserva (hora + duración configurada). */
  horaFin?: string;
  numeroPersonas: number;
  mesas: MesaDTO[];
  estado: EstadoReserva;
  gastoTotal?: number;
  observaciones?: string;
  fechaCreacion?: string;
}

// ========== REPORTES ==========

export interface ReporteVentasDTO {
  fecha: string; // "2025-01-15"
  periodo: string; // "Miércoles 15/01"
  cantidadPedidos: number;
  totalVentas: number;
  promedioTicket: number;
}

export interface TopProducto {
  productoId: number;
  nombre: string;
  cantidadVendida: number;
  totalVentas: number;
  porcentajeVentas: number;
}

export interface PedidosPorEstado {
  PENDIENTE: number;
  CONFIRMADO: number;
  EN_PREPARACION: number;
  LISTO: number;
  ENTREGADO: number;
  CANCELADO: number;
}

export interface VentasPorModalidad {
  DELIVERY: number;
  RETIRAR: number;
}

export interface VentasPorMedioPago {
  EFECTIVO: number;
  TRANSFERENCIA: number;
  TARJETA_DEBITO: number;
  TARJETA_CREDITO: number;
  QR: number;
}

export interface DashboardKPIs {
  totalVentas: number;
  cantidadPedidos: number;
  promedioTicket: number;
  pedidosPorEstado: PedidosPorEstado;
  ventasPorModalidad: VentasPorModalidad;
  ventasPorMedioPago: VentasPorMedioPago;
  productosVendidos: number;
  reservasActivas: number;
  mesasOcupadas: number;
}

export interface EstadisticasDelDia {
  totalPedidos: number;
  totalReservas: number;
  ingresosPedidos: number;
  ingresosReservas: number;
  ingresosTotal: number;
}

export interface PeriodoComparacion {
  fechaInicio: string;
  fechaFin: string;
  totalVentas: number;
  cantidadPedidos: number;
  promedioTicket: number;
}

export interface VariacionesPeriodos {
  ventasAbsoluta: number;
  ventasPorcentual: number;
  pedidosAbsoluta: number;
  pedidosPorcentual: number;
  ticketAbsoluta: number;
  ticketPorcentual: number;
}

export interface ComparacionPeriodos {
  periodo1: PeriodoComparacion;
  periodo2: PeriodoComparacion;
  variaciones: VariacionesPeriodos;
}

// ========== API RESPONSES ==========

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export interface ApiError {
  error: string;
  message: string;
  status?: number;
  validationErrors?: Record<string, string[]>;
  feature?: string;
  planActual?: PlanSuscripcion;
  planesRequeridos?: PlanSuscripcion[];
}

export interface PaginatedResponse<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  size: number;
  number: number;
}

// ========== QUERY PARAMS ==========

export interface PedidoQueryParams {
  telefonoLocal: string;
  fechaInicio?: string; // yyyy-MM-dd
  fechaFin?: string; // yyyy-MM-dd
}

export interface ReservaQueryParams {
  telefonoLocal: string;
  fechaInicio?: string; // yyyy-MM-dd
  fechaFin?: string; // yyyy-MM-dd
}

export interface CategoriaQueryParams {
  telefonoLocal: string;
  soloActivas?: boolean;
}

export interface ExtraQueryParams {
  telefonoLocal: string;
  soloActivos?: boolean;
  categoriaId?: number;
}

export interface ReportesQueryParams {
  telefonoLocal: string;
  fechaInicio: string; // yyyy-MM-dd
  fechaFin: string; // yyyy-MM-dd
  limit?: number;
}

export interface ComparacionQueryParams {
  telefonoLocal: string;
  periodo1Inicio: string;
  periodo1Fin: string;
  periodo2Inicio: string;
  periodo2Fin: string;
}
