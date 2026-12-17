// Validaciones compartidas entre el panel web y la sincronización de la app del teléfono.
import { z } from 'zod'

export const amount = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, 'Monto inválido')
export const uuid = z.string().uuid()

export const saleSchema = z.object({
  items: z.array(z.object({
    product_id: uuid.nullable(), option_ids: z.array(uuid).max(10).default([]),
    title: z.string().max(120).optional(), unit_price: amount.optional(),
    qty: z.string().regex(/^\d{1,6}(\.\d{1,3})?$/, 'Cantidad inválida'), notes: z.string().max(200).optional(),
    unit_override: amount.optional(),
    /** Combo: la oferta y las opciones elegidas de cada producto que incluye */
    deal_id: uuid.optional(), components: z.record(z.string(), z.array(uuid).max(10)).optional(),
    /** El precio especial viene del descuento general (sigue participando en 2x1) */
    disc: z.boolean().optional(),
    /** Piezas gratis que calculó la caja (2x1); el servidor lo vuelve a calcular */
    free: z.number().int().min(0).max(999999).optional(),
  })).min(1, 'Agrega productos a la venta').max(200),
  /** Ofertas 2x1/3x2 que la caja aplicó y hora en que se cobró (ventas sin internet) */
  deals: z.array(uuid).max(30).optional(),
  at: z.string().datetime({ offset: true }).optional(),
  payments: z.array(z.object({ method: z.enum(['cash', 'card', 'transfer']), amount })).max(3),
  cash_received: amount.nullable(),
  customer_name: z.string().max(80).nullable(),
  order_type: z.enum(['mostrador', 'comer_aqui', 'para_llevar', 'domicilio', 'envio', 'en_local']),
  table_label: z.string().max(40).nullable(),
  appointment_id: uuid.nullable(),
  extra: z.object({
    preorder: z.literal(true),
    delivery_at: z.string().datetime({ offset: true, message: 'Indica la fecha y hora de entrega' }),
    phone: z.string().trim().regex(/^(\d{10})?$/, 'El teléfono debe tener 10 dígitos'),
    notes: z.string().trim().max(600),
    custom_fields: z.array(z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().max(160) })).max(12),
    /** Precios + IVA: el IVA se suma a los precios (por defecto vienen con IVA incluido) */
    plus_tax: z.boolean().optional(),
  }).nullable().optional(),
})
export type SaleInput = z.input<typeof saleSchema>
export interface SaleResult { sale_id: string; folio: number; subtotal: string; tax: string; total: string; change: string }

export const preorderEdit = z.object({
  customer_name: z.string().trim().min(2, 'Escribe el nombre del cliente').max(80),
  phone: z.string().trim().regex(/^(\d{10})?$/, 'El teléfono debe tener 10 dígitos'),
  delivery_at: z.string().datetime({ message: 'Indica la fecha de entrega' }),
  order_type: z.enum(['mostrador', 'comer_aqui', 'para_llevar', 'domicilio', 'envio', 'en_local']).nullable(),
  notes: z.string().max(600),
  custom_fields: z.array(z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().max(200) })).max(20),
})

export const quoteSchema = z.object({
  id: uuid.optional(),
  client_name: z.string().trim().max(120), client_phone: z.string().trim().regex(/^(\d{10})?$/, 'El teléfono debe tener 10 dígitos'), client_email: z.string().trim().max(120),
  status: z.enum(['draft', 'pending', 'accepted', 'rejected', 'cancelled']),
  valid_days: z.number().int().min(1).max(365), prices_plus_tax: z.boolean(),
  custom_fields: z.array(z.object({ label: z.string().trim().min(1).max(40), value: z.string().trim().max(160) })).max(12),
  notes: z.string().max(1000),
  items: z.array(z.object({
    product_id: uuid.nullable(), title: z.string().trim().min(1, 'Cada partida necesita un título').max(160), description: z.string().max(400).optional(),
    unit_price: amount, qty: z.string().regex(/^\d{1,6}(\.\d{1,3})?$/, 'Cantidad inválida'), sale_unit: z.string().max(10).optional(),
  })).min(1, 'Agrega al menos una partida').max(100),
})
export type QuoteInput = z.input<typeof quoteSchema>

/** Devolución sobre un ticket: qué productos, por qué y cuánto dinero se regresa */
export const RETURN_REASONS = { damaged: 'Producto dañado', wrong: 'Error al despachar / cambio', other: 'Otro motivo' } as const
export const returnSchema = z.object({
  id: uuid.optional(),
  sale_id: uuid,
  items: z.array(z.object({ sale_item_id: uuid, qty: z.string().regex(/^\d{1,6}(\.\d{1,3})?$/, 'Cantidad inválida') })).min(1, 'Elige qué productos se devuelven').max(200),
  reason: z.enum(['damaged', 'wrong', 'other'], { message: 'Elige el motivo' }),
  reason_text: z.string().trim().max(200).default(''),
  restock: z.boolean(),
  refund: amount.nullable(),        // null = el valor de los productos
  method: z.enum(['cash', 'card', 'transfer']).nullable(),
  // Cambio por otro producto: lo que se lleva el cliente (mismo formato que una venta) y su total calculado en pantalla
  exchange: z.object({ items: saleSchema.shape.items, total: amount, cash_received: amount.nullable() }).nullable().optional(),
}).refine((d) => d.reason !== 'other' || d.reason_text.length >= 3, { message: 'Escribe el motivo', path: ['reason_text'] })
export type ReturnInput = z.input<typeof returnSchema>
