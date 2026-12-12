// Entrar sin internet: en el teléfono no se guarda la contraseña, solo una huella cifrada (PBKDF2) para compararla.
import { compare } from 'bcryptjs'

export interface Verifier { email: string; salt: string; hash: string }

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)))
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

async function derive(password: string, salt: Uint8Array<ArrayBuffer>) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310_000 }, key, 256))
}

export async function makeVerifier(email: string, password: string): Promise<Verifier> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { email: email.trim().toLowerCase(), salt: b64(salt), hash: await derive(password, salt) }
}

export async function checkPassword(v: Verifier, email: string, password: string) {
  return v.email === email.trim().toLowerCase() && (await derive(password, unb64(v.salt))) === v.hash
}

/** El PIN llega del servidor ya cifrado (bcrypt de Postgres). */
export const checkPin = (pin: string, pinHash: string) => compare(pin, pinHash)
