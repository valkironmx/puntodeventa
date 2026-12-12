// Impresora térmica Bluetooth de este teléfono (solo en la app Android).
import { isNativeApp } from './native-save'
import { testBytes, ticketBytes, toBase64, type EscOpts } from './escpos'
import type { TicketSale, TicketSettings } from '@/components/ticket/ticket'

export interface BtDevice { name: string; address: string; printer?: boolean }
export interface BtPrinter { name: string; address: string; width: 58 | 80; auto: boolean; ascii: boolean }
interface Plugin {
  list: () => Promise<{ devices: BtDevice[] }>
  print: (o: { address: string; data: string }) => Promise<void>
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

export async function listDevices(): Promise<BtDevice[]> {
  const p = plugin()
  if (!p) throw new Error('Disponible en la app Android')
  const r = await p.list()
  return [...r.devices].sort((a, b) => Number(!!b.printer) - Number(!!a.printer) || a.name.localeCompare(b.name))
}

async function send(bytes: Uint8Array, pr: BtPrinter) {
  const p = plugin()
  if (!p) throw new Error('Disponible en la app Android')
  await p.print({ address: pr.address, data: toBase64(bytes) })
}

export const printTest = (pr: BtPrinter) => send(testBytes(pr.width, pr.ascii), pr)

/** Imprime el ticket en la impresora guardada. Devuelve false si no hay impresora Bluetooth en este equipo. */
export async function printTicketBt(s: TicketSettings, sale: TicketSale, o: Omit<EscOpts, 'ascii'>): Promise<boolean> {
  const pr = savedPrinter()
  if (!pr || !plugin()) return false
  await send(ticketBytes({ ...s, paper_width: pr.width }, sale, { ...o, ascii: pr.ascii }), pr)
  return true
}
