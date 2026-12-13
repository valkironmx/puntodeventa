// Impresora térmica Bluetooth de este teléfono (solo en la app Android).
import { isNativeApp } from './native-save'
import { imageTicketBytes, testBytes, ticketBytes, toBase64, toMono, type EscOpts } from './escpos'
import type { TicketSale, TicketSettings } from '@/components/ticket/ticket'

export interface BtDevice { name: string; address: string; printer?: boolean; ble?: boolean; paired?: boolean }
/** ble: impresora de Bluetooth de baja energía (no se vincula en Ajustes) */
export interface BtPrinter { name: string; address: string; width: 58 | 80; auto: boolean; ascii: boolean; ble?: boolean }
interface Plugin {
  list: (o?: { seconds?: number }) => Promise<{ devices: BtDevice[] }>
  print: (o: { address: string; data: string; ble?: boolean }) => Promise<void>
  disconnect: () => Promise<void>
}
const KEY = 'impresora-bt'

const plugin = (): Plugin | null => {
  if (!isNativeApp()) return null
  return ((window as unknown as { Capacitor?: { Plugins?: { ThermalPrinter?: Plugin } } }).Capacitor?.Plugins?.ThermalPrinter) ?? null
}
/** ¿Este equipo puede imprimir por Bluetooth? (app Android actualizada) */
export const canBluetooth = () => !!plugin()

export function savedPrinter(): BtPrinter | null {
  try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return v?.address ? v : null } catch { return null }
}
export function savePrinter(p: BtPrinter | null) {
  try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY) } catch { /* sin espacio */ }
}

/** Equipos vinculados y los que están cerca (Bluetooth clásico y de baja energía). Tarda `seconds` en buscar. */
export async function listDevices(seconds = 15): Promise<BtDevice[]> {
  const p = plugin()
  if (!p) throw new Error('Disponible en la app Android')
  const r = await p.list({ seconds })
  const named = (d: BtDevice) => d.name !== d.address
  return [...r.devices].sort((a, b) => Number(!!b.printer) - Number(!!a.printer) || Number(named(b)) - Number(named(a)) || Number(!!a.paired) - Number(!!b.paired) || a.name.localeCompare(b.name))
}

async function send(bytes: Uint8Array, pr: BtPrinter) {
  const p = plugin()
  if (!p) throw new Error('Disponible en la app Android')
  await p.print({ address: pr.address, data: toBase64(bytes), ble: !!pr.ble })
}

/** Dirección Bluetooth escrita a mano: 66:22:3A:1B:0C:FF */
export const normMac = (v: string) => {
  const hex = v.toUpperCase().replace(/[^0-9A-F]/g, '')
  return hex.length === 12 ? hex.match(/../g)!.join(':') : null
}

/** Hoja de prueba dibujada como imagen (igual que los tickets, que es lo que la impresora ya imprime bien) */
function testImageBytes(width: 58 | 80): Uint8Array {
  const dots = dotsFor(width)
  const c = document.createElement('canvas')
  c.width = dots; c.height = 260
  const x = c.getContext('2d')!
  x.fillStyle = '#fff'; x.fillRect(0, 0, dots, c.height)
  x.fillStyle = '#000'; x.textAlign = 'center'; x.textBaseline = 'top'
  x.font = 'bold 34px Inter, sans-serif'; x.fillText('Prueba', dots / 2, 10)
  x.font = '22px Inter, sans-serif'; x.fillText('Impresora lista ✓', dots / 2, 56)
  x.fillText('Acentos: á é í ó ú ñ ¿ ¡', dots / 2, 90)
  x.setLineDash([6, 4]); x.beginPath(); x.moveTo(8, 132); x.lineTo(dots - 8, 132); x.stroke(); x.setLineDash([])
  x.fillRect(8, 150, dots - 16, 56)
  x.fillStyle = '#fff'; x.textAlign = 'left'; x.font = 'bold 22px Inter, sans-serif'; x.fillText('TOTAL', 24, 166)
  x.textAlign = 'right'; x.font = 'bold 28px Inter, sans-serif'; x.fillText('$146.00', dots - 24, 162)
  x.fillStyle = '#000'; x.textAlign = 'center'; x.font = '18px Inter, sans-serif'; x.fillText(`Papel de ${width} mm`, dots / 2, 222)
  return imageTicketBytes(toMono(x.getImageData(0, 0, dots, c.height).data, dots, c.height), dots, c.height)
}

export const printTest = async (pr: BtPrinter) => {
  let bytes: Uint8Array
  try { bytes = testImageBytes(pr.width) } catch { bytes = testBytes(pr.width, pr.ascii) }
  await send(bytes, pr)
}

/** Ancho de impresión en puntos: 58 mm = 384, 80 mm = 576 */
const dotsFor = (width: 58 | 80) => (width === 80 ? 576 : 384)

/** Convierte el ticket que se ve en pantalla en la imagen que imprime la impresora */
export async function ticketNodeBytes(node: HTMLElement, width: 58 | 80, drawer = false): Promise<Uint8Array> {
  const { toCanvas } = await import('html-to-image')
  const dots = dotsFor(width)
  const src = await toCanvas(node, { backgroundColor: '#ffffff', pixelRatio: dots / node.offsetWidth, cacheBust: true })
  const h = Math.round(src.height * (dots / src.width))
  const c = document.createElement('canvas')
  c.width = dots; c.height = h
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, dots, h)
  ctx.drawImage(src, 0, 0, dots, h)
  const px = ctx.getImageData(0, 0, dots, h).data
  return imageTicketBytes(toMono(px, dots, h), dots, h, { drawer })
}

/** Reimprime un ticket ya dibujado en pantalla. Devuelve false si no hay impresora Bluetooth en este equipo. */
export async function printNodeBt(node: HTMLElement | null | undefined): Promise<boolean> {
  const pr = savedPrinter()
  if (!pr || !plugin() || !node) return false
  await send(await ticketNodeBytes(node, pr.width), pr)
  return true
}

/**
 * Imprime el ticket en la impresora guardada. Con `node` (el ticket en pantalla) sale idéntico a lo que se ve;
 * si no se puede dibujar, se imprime en texto. Devuelve false si no hay impresora Bluetooth en este equipo.
 */
export async function printTicketBt(s: TicketSettings, sale: TicketSale, o: Omit<EscOpts, 'ascii'>, node?: HTMLElement | null): Promise<boolean> {
  const pr = savedPrinter()
  if (!pr || !plugin()) return false
  let bytes: Uint8Array | null = null
  if (node) { try { bytes = await ticketNodeBytes(node, pr.width, !!o.drawer) } catch { bytes = null } }
  await send(bytes ?? ticketBytes({ ...s, paper_width: pr.width }, sale, { ...o, ascii: pr.ascii }), pr)
  return true
}
