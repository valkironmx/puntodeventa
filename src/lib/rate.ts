import 'server-only'
import { createHash } from 'node:crypto'
import { headers } from 'next/headers'
import { sql } from './db'

/** IP de quien hace la petición (Vercel la manda en x-forwarded-for). */
export function ipOf(h: Headers): string {
  return (h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0] ?? '').trim() || 'desconocida'
}

/**
 * Límite de peticiones por IP. Regresa false si ya se pasó.
 * Si la tabla aún no existe o la base falla, deja pasar (no se tumba la app por el límite).
 */
export async function rateOk(name: string, max: number, seconds: number, h?: Headers): Promise<boolean> {
  try {
    const ip = ipOf(h ?? (await headers()))
    const key = `${name}:${createHash('sha256').update(ip).digest('hex').slice(0, 32)}`
    const [r] = await sql`select app_auth.rate_hit(${key}, ${max}, ${seconds}) as ok`
    return r.ok !== false
  } catch (e) {
    console.error('[límite de peticiones]', (e as Error).message)
    return true
  }
}
export const TOO_MANY = 'Demasiados intentos desde este dispositivo. Espera unos minutos e inténtalo de nuevo.'
