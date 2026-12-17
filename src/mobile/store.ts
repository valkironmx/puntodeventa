/* eslint-disable @typescript-eslint/no-explicit-any */
// App del teléfono: datos guardados en el dispositivo, cola de lo hecho sin conexión y sincronización.
import { provisionalFolio } from '@/lib/provisional-folio'
import { calcLine, sumLines, type TaxMode } from '@/lib/tax'
import { fromCents, toCents } from '@/lib/money'
import { applyAction } from './local-actions'
import { checkPassword, checkPin, makeVerifier, type Verifier } from './lock'

declare const __SERVER__: string

export type OpKind = 'sale' | 'payment' | 'delivered' | 'preorder_update' | 'quote' | 'convert_quote' | 'action'
export interface Actor { id: string; name: string; role: string }
export interface Op { as?: string; id: string; kind: OpKind; payload: Record<string, any>; at: string; meta?: Record<string, any> }
export type Snapshot = any

interface State {
  ready: boolean
  server: string; token: string | null
  snap: Snapshot | null
  outbox: Op[]; failed: Record<string, string>
  lastSync: string | null; syncing: boolean; online: boolean; authError: boolean
  imgs: Record<string, string>
  locked: boolean; actor: Actor | null; authMsg: string | null
  /** Paso en que va el inicio de sesión (se muestra en el botón) */
  loginStep?: string | null
}

/* ---------- IndexedDB mínimo ---------- */
const DB = 'tuapp-offline', STORE = 'kv'
let dbp: Promise<IDBDatabase> | null = null
function db(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => ok(r.result)
    r.onerror = () => fail(r.error)
  }))
}
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db()
  return new Promise((ok, fail) => { const t = d.transaction(STORE, mode); const r = fn(t.objectStore(STORE)); r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error) })
}
const get = <T>(k: string) => idb<T | undefined>('readonly', (s) => s.get(k) as IDBRequest<T | undefined>)
const put = (k: string, v: unknown) => idb('readwrite', (s) => s.put(v, k))
const del = (k: string) => idb('readwrite', (s) => s.delete(k))
async function allImgs(): Promise<Record<string, string>> {
  const d = await db()
  return new Promise((ok) => {
    const out: Record<string, string> = {}
    const c = d.transaction(STORE, 'readonly').objectStore(STORE).openCursor()
    c.onsuccess = () => { const cur = c.result; if (!cur) return ok(out); const k = String(cur.key); if (k.startsWith('img:')) out[k.slice(4)] = cur.value as string; cur.continue() }
    c.onerror = () => ok(out)
  })
}

/* ---------- Estado y suscripción (para useSyncExternalStore) ---------- */
let state: State = {
  ready: false, server: (typeof __SERVER__ !== 'undefined' ? __SERVER__ : '').replace(/\/$/, ''), token: null, snap: null,
  outbox: [], failed: {}, lastSync: null, syncing: false, online: typeof navigator === 'undefined' ? true : navigator.onLine, authError: false, imgs: {}, locked: false, actor: null, authMsg: null,
}
// Huella de la contraseña de quien inició sesión y errores de PIN seguidos
let verifier: Verifier | null = null
let pinFails = { n: 0, until: 0 }
// Última copia recibida del servidor; lo que se ve = base + movimientos pendientes
let base: Snapshot | null = null
const subs = new Set<() => void>()
export const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export const getState = () => state
function set(p: Partial<State>) { state = { ...state, ...p }; subs.forEach((f) => f()) }

;(globalThis as any).__storageUrl = (p: string) => state.imgs[p] ?? (state.server ? `${state.server}/storage/${p}` : `/storage/${p}`)

// Las llamadas del panel a /api/... (subir fotos) van al servidor con la sesión de la app
const nativeFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : fetch
if (typeof window !== 'undefined') {
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url === '/api/upload' && init?.method === 'POST' && init.body instanceof FormData) return uploadOrKeep(init.body)
    if (typeof url === 'string' && /^\/(api|storage)\//.test(url)) {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      if (state.token && url.startsWith('/api/')) headers.set('authorization', `Bearer ${state.token}`)
      return nativeFetch(`${state.server}${url}`, { ...init, headers })
    }
    return nativeFetch(input as RequestInfo, init)
  }
}

export const lastResults: Record<string, unknown> = {}

/* ---------- Fotos sin conexión: se guardan en el teléfono y se suben al sincronizar ---------- */
const toDataUrl = (b: Blob) => new Promise<string>((ok, fail) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => fail(f.error); f.readAsDataURL(b) })
async function uploadOrKeep(fd: FormData): Promise<Response> {
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } })
  try {
    const r = await nativeFetch(`${state.server}/api/upload`, { method: 'POST', body: fd, headers: state.token ? { authorization: `Bearer ${state.token}` } : {} })
    set({ online: true })
    return r
  } catch {
    set({ online: false })
    const file = fd.get('file')
    if (!(file instanceof Blob)) return json({ error: 'Archivo no válido' }, 400)
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : 'webp'
    const path = `pendiente/${crypto.randomUUID()}.${ext}`
    const dataUrl = await toDataUrl(file)
    await put(`upload:${path}`, { dataUrl, type: file.type, kind: String(fd.get('kind') ?? 'product'), business_id: String(fd.get('business_id') ?? '') })
    await put(`img:${path}`, dataUrl)
    set({ imgs: { ...state.imgs, [path]: dataUrl } })
    return json({ path })
  }
}
async function flushUploads() {
  const d = await db()
  const keys = await new Promise<string[]>((ok) => { const q = d.transaction(STORE, 'readonly').objectStore(STORE).getAllKeys(); q.onsuccess = () => ok((q.result as IDBValidKey[]).map(String).filter((k) => k.startsWith('upload:'))); q.onerror = () => ok([]) })
  for (const key of keys) {
    const temp = key.slice(7)
    const u = await get<{ dataUrl: string; type: string; kind: string; business_id: string }>(key)
    if (!u) continue
    // Foto de otro negocio (quedó de una cuenta anterior): aquí no se puede subir, se descarta
    if (state.snap?.business?.id && u.business_id !== state.snap.business.id) { await del(key); continue }
    const blob = await (await nativeFetch(u.dataUrl, { signal: AbortSignal.timeout(20_000) })).blob()
    const fd = new FormData()
    fd.set('file', new File([blob], 'img', { type: u.type })); fd.set('kind', u.kind); fd.set('business_id', u.business_id)
    const r = await nativeFetch(`${state.server}/api/upload`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${state.token}` }, signal: AbortSignal.timeout(60_000) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) {
      const e = new Error(j.error ?? 'No se pudo subir una foto'); (e as any).status = r.status
      // Solo la sesión vencida detiene todo. «Sin permiso» para una foto no saca a la persona de su cuenta
      if (r.status === 401) throw e
      // Una foto que el servidor no acepta no detiene lo demás: se descarta y se sigue
      await del(key); continue
    }
    // La foto ya tiene su ruta real: se reemplaza en todo lo pendiente
    const outbox = JSON.parse(JSON.stringify(state.outbox).split(temp).join(j.path))
    set({ outbox, imgs: { ...state.imgs, [j.path]: u.dataUrl } })
    await Promise.all([put(`img:${j.path}`, u.dataUrl), del(key), put('outbox', outbox)])
  }
}

export async function callNow(payload: { mod: string; fn: string; args: unknown[] }) {
  try {
    const d = await api('/api/mobile/call', { method: 'POST', body: JSON.stringify(payload) }, 20_000)
    set({ online: true })
    return d.data
  } catch (e) {
    if (isNetErr(e)) { set({ online: false }); throw new Error('Necesitas conexión para esto') }
    throw e
  }
}

/**
 * Cambia un movimiento que aún no se sube (p. ej. editar una promoción creada sin internet).
 * Espera a que termine una subida en curso. Devuelve 'pending' si se cambió en la cola,
 * o el resultado del servidor si ya se había subido (para seguir con el dato real).
 */
export async function editPending(opId: string, change: (op: Op) => Op | null): Promise<{ pending: true } | { pending: false; data: unknown }> {
  if (syncP) await syncP.catch(() => undefined)
  const op = state.outbox.find((o) => o.id === opId)
  if (!op) return { pending: false, data: lastResults[opId] }
  const next = change(structuredClone(op))
  const failed = { ...state.failed }; delete failed[opId]
  set({ outbox: next ? state.outbox.map((o) => (o.id === opId ? next : o)) : state.outbox.filter((o) => o.id !== opId), failed })
  reapply()
  await saveData()
  soon()
  return { pending: true }
}

export async function removeOp(id: string) {
  const failed = { ...state.failed }; delete failed[id]
  set({ outbox: state.outbox.filter((o) => o.id !== id), failed })
  reapply()
  await saveData()
}

export async function boot() {
  const cfg = (await get<{ server: string; token: string | null; lastSync: string | null; locked?: boolean; actor?: Actor | null; authMsg?: string | null }>('cfg')) ?? null
  verifier = (await get<Verifier>('verifier')) ?? null
  pinFails = (await get<typeof pinFails>('pinfail')) ?? pinFails
  const [snap, outbox, failed, imgs] = await Promise.all([get('snap'), get<Op[]>('outbox'), get<Record<string, string>>('failed'), allImgs()])
  base = snap ?? null
  // El servidor es siempre el de esta versión de la app: una sesión iniciada con una dirección vieja (que ya no existe) se muda sola.
  // Si la sesión no sirve en el servidor nuevo, la app pide entrar otra vez (lo pendiente se conserva para la misma cuenta).
  const moved = !!(cfg?.server && state.server && cfg.server.replace(/\/$/, '') !== state.server)
  set({ ready: true, server: state.server || cfg?.server || '', token: cfg?.token ?? null, lastSync: cfg?.lastSync ?? null, snap: snap ?? null, outbox: outbox ?? [], failed: failed ?? {}, imgs, locked: !!cfg?.locked, actor: cfg?.actor ?? null, authMsg: cfg?.authMsg ?? null, authError: !!cfg?.authMsg })
  reapply()
  window.addEventListener('online', () => { set({ online: true }); void sync() })
  window.addEventListener('offline', () => set({ online: false }))
  setInterval(() => { if (state.token && (state.outbox.length || Date.now() - new Date(state.lastSync ?? 0).getTime() > 5 * 60_000)) void sync() }, 45_000)
  if (moved) await saveCfg()
  if (state.token) void sync()
}
const saveCfg = () => put('cfg', { server: state.server, token: state.token, lastSync: state.lastSync, locked: state.locked, actor: state.actor, authMsg: state.authMsg })
const saveData = () => Promise.all([put('snap', base), put('outbox', state.outbox), put('failed', state.failed)])

/* ---------- Red ---------- */
/**
 * Abre la conexión con el servidor antes de una llamada importante. En redes que pierden paquetes, abrir una conexión
 * puede tardar de 1 a 30 s; aquí se intenta varias veces con espera corta (un intento nuevo casi siempre entra al momento)
 * y la conexión queda abierta para la llamada real.
 */
let warmAt = 0
async function warm(server: string) {
  if (Date.now() - warmAt < 15_000) return
  for (let i = 0; i < 6; i++) {
    try {
      await nativeFetch(`${server}/sw.js?w=${Date.now()}`, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(i < 3 ? 3500 : 7000) })
      warmAt = Date.now()
      return
    } catch { /* se intenta de nuevo */ }
  }
}
async function api(path: string, init: RequestInit = {}, timeout = 25_000) {
  await warm(state.server)
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout)
  try {
    const r = await nativeFetch(`${state.server}${path}`, { ...init, signal: ctl.signal, headers: { 'content-type': 'application/json', ...(state.token ? { authorization: `Bearer ${state.token}` } : {}), ...(init.headers ?? {}) } })
    warmAt = Date.now()
    const data = await r.json().catch(() => ({}))
    if (!r.ok) { const e = new Error(data.error ?? 'No se pudo completar'); (e as any).status = r.status; throw e }
    return data
  } finally { clearTimeout(t) }
}
const isNetErr = (e: unknown) => !(e as any)?.status

/** Aviso especial: hay movimientos de otra cuenta sin subir; la pantalla ofrece entrar de todos modos. */
export const PENDING_OTHER = 'PENDIENTES:'
const within = <T,>(p: Promise<T>, ms: number): Promise<T | 'timeout'> => Promise.race([p, new Promise<'timeout'>((ok) => setTimeout(() => ok('timeout'), ms))])

/** Inicia sesión. Nunca se queda esperando sin límite: cada paso tiene tiempo máximo y el botón dice en qué paso va. */
export async function login(server: string, email: string, password: string, opts: { discard?: boolean } = {}): Promise<string | null> {
  try {
    const r = await within(doLogin(server, email, password, opts), 200_000)
    return r === 'timeout' ? 'Esto tardó demasiado. Cierra la app, ábrela de nuevo e inténtalo otra vez.' : r
  } finally { set({ loginStep: null }) }
}
async function doLogin(server: string, email: string, password: string, opts: { discard?: boolean }): Promise<string | null> {
  const s = server.trim().replace(/\/$/, '')
  // Teléfono bloqueado: la misma cuenta entra al momento, con o sin internet
  if (state.token && state.snap && !state.authError && verifier && await checkPassword(verifier, email, password)) {
    await unlock(null)
    return null
  }
  if (!/^https?:\/\/\S+$/.test(s)) return 'No se pudo conectar. Revisa tu internet.'
  const other = !!verifier && verifier.email !== email.trim().toLowerCase()
  // Cambiar de cuenta no puede tirar lo que falta por subir
  if (other && state.outbox.length && !opts.discard) {
    // Se intenta subirlos, pero sin dejar la entrada esperando: si no se puede pronto, la persona decide
    if (!state.authError) { set({ loginStep: 'Subiendo lo pendiente…' }); await within(sync(), 25_000) }
    if (state.outbox.length) return `${PENDING_OTHER}${state.outbox.length}`
  }
  set({ server: s, loginStep: 'Iniciando sesión…' })
  let stage: 'sesion' | 'datos' | 'guardar' = 'sesion'
  try {
    // 1) La sesión (rápido, como en la página web)  2) los datos esenciales del negocio
    const send = (pw: string) => api('/api/mobile/login', { method: 'POST', body: JSON.stringify({ email: email.trim().toLowerCase(), password: pw, bare: true }) }, 45_000)
    let d: any
    try { d = await send(password).catch((e) => { if ((e as any)?.status) throw e; warmAt = 0; return send(password) }) } catch (e) {
      // El teclado a veces agrega un espacio al final de la contraseña: se intenta sin él
      if ((e as any)?.status === 401 && password !== password.trim() && password.trim()) { d = await send(password.trim()); password = password.trim() } else throw e
    }
    if (!d.snapshot) {
      const get = () => warm(s).then(() => nativeFetch(`${s}/api/mobile/snapshot?light=1`, { headers: { authorization: `Bearer ${d.token}` }, signal: AbortSignal.timeout(90_000) }))
        .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) { const e = new Error(j.error ?? 'No se pudieron descargar los datos'); (e as any).status = r.status; throw e } return j })
      stage = 'datos'
      set({ loginStep: 'Descargando tu negocio…' })
      // Un segundo intento si la primera descarga se corta
      d.snapshot = await get().catch((e) => { if ((e as any)?.status) throw e; return get() })
    }
    // Si el servidor no pudo mandar alguna parte, se avisa cuál (la app entra igual y lo reintenta después)
    if (d.snapshot.slow?.length) setTimeout(() => alert(`Entraste, pero el servidor no pudo mandar todo:\n\n• ${d.snapshot.slow.join('\n• ')}\n\nEsas partes se intentarán de nuevo en unos segundos.`), 800)
    stage = 'guardar'
    set({ loginStep: 'Guardando en el teléfono…' })
    // Si había una sesión de otro negocio, se descarta lo que no se subió de esa sesión
    const same = !opts.discard && state.snap?.business?.id === d.snapshot.business.id
    epoch++; syncP = null // una sincronización vieja que siga en curso ya no puede pisar los datos de esta cuenta
    base = d.snapshot
    verifier = await makeVerifier(email, password)
    set({ token: d.token, snap: d.snapshot, lastSync: new Date().toISOString(), online: true, authError: false, authMsg: null, locked: false, actor: null, outbox: same ? state.outbox : [], failed: same ? state.failed : {} })
    reapply()
    await Promise.all([saveCfg(), saveData(), put('verifier', verifier)])
    void cacheImages()
    // Al entrar llega solo lo esencial: el resto (detalle de ventas, productos, cotizaciones) se descarga enseguida
    void sync()
    return null
  } catch (e) {
    if (!isNetErr(e)) return (e as Error).message
    const slow = (e as Error)?.name === 'AbortError' || (e as Error)?.name === 'TimeoutError'
    // El aviso dice en qué paso falló, para no confundir contraseña, internet y espacio del teléfono
    if (stage === 'guardar') return `Tu cuenta es correcta, pero no se pudieron guardar los datos en el teléfono (${(e as Error)?.message ?? 'sin espacio'}). Libera espacio e inténtalo de nuevo.`
    if (stage === 'datos') return slow ? 'Tu cuenta es correcta, pero el servidor tardó demasiado en mandar los datos del negocio. Inténtalo de nuevo en un momento.' : 'Tu cuenta es correcta, pero se cortó la descarga de los datos. Revisa tu internet e inténtalo de nuevo.'
    return slow ? 'El servidor tardó demasiado en responder. Inténtalo de nuevo.' : 'No se pudo conectar con el servidor. Revisa tu internet e inténtalo de nuevo.'
  }
}

async function unlock(actor: Actor | null) {
  set({ locked: false, actor })
  await saveCfg()
  void sync()
}

/** Entrada de un empleado con su PIN (sin internet). Devuelve el error o null. */
export async function pinLogin(id: string, pin: string): Promise<string | null> {
  const e = (state.snap?.staffPins ?? []).find((x: any) => x.id === id)
  if (!e) return 'Empleado no disponible'
  if (pinFails.until > Date.now()) return 'Demasiados intentos. Espera 5 minutos.'
  if (!await checkPin(pin, e.pinHash)) {
    const n = pinFails.n + 1
    pinFails = n >= 5 ? { n: 0, until: Date.now() + 5 * 60_000 } : { n, until: 0 }
    await put('pinfail', pinFails)
    return n >= 5 ? 'Demasiados intentos. Espera 5 minutos.' : 'PIN incorrecto'
  }
  pinFails = { n: 0, until: 0 }
  await put('pinfail', pinFails)
  await unlock({ id: e.id, name: e.name, role: e.role })
  return null
}

/** "Salir" bloquea el teléfono: no borra nada y se puede volver a entrar sin internet. */
export async function logout() {
  if (!verifier) {
    // Sesión iniciada antes de esta versión: no hay con qué comprobar la contraseña sin internet
    // Sesión de una versión anterior: para volver a entrar se necesitará internet (después ya funcionará sin conexión)
    try { await api('/api/mobile/logout', { method: 'POST', body: '{}' }, 8000) } catch {
      if (!confirm('No se pudo avisar al servidor. Puedes salir de todos modos: para volver a entrar necesitarás internet. Lo que no se ha subido se conserva si entras con la misma cuenta. ¿Salir?')) return
    }
    set({ token: null, actor: null })
    await saveCfg()
    return
  }
  set({ locked: true, actor: null })
  await saveCfg()
}

/** Tras cambiar la contraseña, la entrada sin internet usa la nueva. */
export async function newPassword(password: string) {
  if (!verifier) return
  verifier = await makeVerifier(verifier.email, password)
  await put('verifier', verifier)
}

/** Borra todo del teléfono (cuenta eliminada). */
export async function wipe() {
  base = null; verifier = null
  set({ token: null, snap: null, outbox: [], failed: {}, lastSync: null, locked: false, actor: null })
  await Promise.all([saveCfg(), del('snap'), del('outbox'), del('failed'), del('verifier')])
}

/**
 * Sube la cola. Si el servidor rechaza el paquete completo (un dato que ya no acepta), se manda uno por uno:
 * lo que sí se puede se guarda y lo rechazado queda marcado con su motivo, en lugar de detener todo para siempre.
 */
async function sendOps(sending: unknown[]): Promise<{ results: { id: string; ok: boolean; data?: unknown; error?: string }[]; snapshot: any }> {
  const post = (ops: unknown[]) => api('/api/mobile/sync', { method: 'POST', body: JSON.stringify({ ops }) }, 120_000)
  const fatal = (e: unknown) => isNetErr(e) || (e as any)?.status === 401 || (e as any)?.status === 403
  try { return await post(sending) } catch (e) {
    if (fatal(e)) throw e
    const results: { id: string; ok: boolean; data?: unknown; error?: string }[] = []
    let snapshot: any = null
    for (const op of sending as { id: string }[]) {
      try { const d = await post([op]); results.push(...d.results); snapshot = d.snapshot } catch (e2) {
        if (fatal(e2)) throw e2
        results.push({ id: op.id, ok: false, error: (e2 as Error).message || 'El servidor no lo aceptó' })
      }
    }
    return { results, snapshot: snapshot ?? await api('/api/mobile/snapshot') }
  }
}

let syncP: Promise<void> | null = null
let epoch = 0
export function sync(): Promise<void> {
  if (!state.token) return Promise.resolve()
  return (syncP ??= (async () => {
    set({ syncing: true })
    const mine = epoch
    try {
      await flushUploads()
      const sending = state.outbox.map(({ id, kind, payload, at, as }) => ({ id, kind, payload, at, as }))
      const d = sending.length ? await sendOps(sending) : { results: [], snapshot: await api('/api/mobile/snapshot', {}, 120_000) }
      if (mine !== epoch) return // cambió la sesión mientras tanto
      const okIds = new Set<string>(d.results.filter((r: any) => r.ok).map((r: any) => r.id))
      for (const r of d.results) if (r.ok) lastResults[r.id] = r.data
      const failed: Record<string, string> = {}
      for (const r of d.results) if (!r.ok) failed[r.id] = r.error ?? "No se pudo completar"
      // Lo que se hizo mientras se sincronizaba se queda en la cola
      const outbox = state.outbox.filter((o) => !okIds.has(o.id))
      base = d.snapshot
      const gone = !!state.actor && !(d.snapshot.staffPins ?? []).some((x: any) => x.id === state.actor!.id)
      set({ snap: d.snapshot, outbox, failed, lastSync: new Date().toISOString(), online: true, authError: false, authMsg: null, ...(gone ? { locked: true, actor: null } : {}) })
      reapply()
      await Promise.all([saveCfg(), saveData()])
      void cacheImages()
    } catch (e) {
      // 401: sesión cerrada desde el servidor · 403: le quitaron el acceso al negocio (empleado dado de baja o negocio suspendido)
      if (mine !== epoch) return
      const st = (e as any)?.status
      if (st === 401 || st === 403) { set({ authError: true, authMsg: (e as Error).message, actor: null }); await saveCfg() }
      else if (isNetErr(e)) set({ online: false })
    } finally { if (mine === epoch) { set({ syncing: false }); syncP = null } }
  })())
}
let debounce: ReturnType<typeof setTimeout> | null = null
const soon = () => { if (debounce) clearTimeout(debounce); debounce = setTimeout(() => void sync(), 1200) }

/* ---------- Imágenes para usarse sin conexión ---------- */
let caching = false
async function cacheImages() {
  if (caching || !state.snap) return
  caching = true
  try {
    const paths = new Set<string>()
    for (const p of state.snap.pos.products) for (const i of p.images ?? []) paths.add(i)
    if (state.snap.business.logo) paths.add(state.snap.business.logo)
    // Fotos de todas las secciones (logo, portada, promociones, catálogo)
    const scan = (v: unknown) => {
      if (typeof v === 'string') { if (/^(product-images|business-assets)\/[\w/-]+\.(webp|jpe?g|png)$/i.test(v)) paths.add(v); else { const m = /^\/storage\/(.+)$/.exec(v); if (m) paths.add(m[1]) } }
      else if (Array.isArray(v)) v.forEach(scan)
      else if (v && typeof v === 'object') Object.values(v).forEach(scan)
    }
    scan(state.snap.pages)
    const imgs = { ...state.imgs }
    for (const p of paths) {
      if (imgs[p]) continue
      try {
        const r = await nativeFetch(`${state.server}/storage/${p}`)
        if (!r.ok) continue
        const blob = await r.blob()
        const url = await new Promise<string>((ok, fail) => { const f = new FileReader(); f.onload = () => ok(String(f.result)); f.onerror = () => fail(f.error); f.readAsDataURL(blob) })
        imgs[p] = url
        await put(`img:${p}`, url)
      } catch { break } // sin conexión: se intenta en la próxima sincronización
    }
    set({ imgs })
  } finally { caching = false }
}

/* ---------- Cambios locales (se aplican al guardar y se vuelven a aplicar tras sincronizar) ---------- */
const uid = () => crypto.randomUUID()
const money = (c: number) => fromCents(c)
const nowIso = () => new Date().toISOString()

function findRecords(snap: Snapshot, ref: { sale_id?: string; sale_client_id?: string }) {
  const id = ref.sale_id ?? `local:${ref.sale_client_id}`
  return [snap.preorders?.find((r: any) => r.id === id), snap.sales?.find((r: any) => r.id === id)].filter(Boolean)
}
// Detalle de venta (mismo diseño del panel): también refleja abonos y entregas hechos sin conexión
function salePage(snap: Snapshot, ref: { sale_id?: string }) {
  return ref.sale_id ? snap.pages?.[`venta:${ref.sale_id}`] : null
}

function applyLocal(snap: Snapshot, op: Op) {
  const m = op.meta ?? {}
  switch (op.kind) {
    case 'sale': {
      const p = op.payload
      const paid = p.payments.reduce((a: number, x: any) => a + toCents(x.amount), 0)
      const total = toCents(m.total)
      const pays = p.payments.map((x: any, i: number) => ({ id: `${op.id}-${i}`, amount: x.amount, method: x.method, note: null, date: op.at, initial: true, by: m.user }))
      const status = paid >= total ? 'paid' : paid > 0 ? 'partial' : 'pending'
      const id = `local:${op.id}`
      if (p.extra?.preorder) {
        snap.preorders = [{ id, folio: m.folio ?? 0, provisional: !!m.folio, customer: p.customer_name ?? 'Cliente', phone: p.extra.phone || null, orderType: p.order_type, deliveryAt: p.extra.delivery_at, deliveredAt: null, status,
          total: m.total, paid: money(paid), balance: money(Math.max(0, total - paid)), notes: p.extra.notes || null, fields: p.extra.custom_fields ?? [],
          items: m.items.map((i: any) => ({ title: i.title, qty: i.qty, sale_unit: i.sale_unit, notes: i.notes })), payments: pays, pending: true }, ...(snap.preorders ?? [])]
      }
      snap.sales = [{ id, folio: m.folio ?? 0, provisional: !!m.folio, source: p.extra?.preorder ? 'encargo' : 'pos', customer: p.customer_name, status, subtotal: m.subtotal, tax: m.tax, total: m.total, paid: money(Math.min(paid, total)),
        balance: money(Math.max(0, total - paid)), date: op.at, deliveryAt: p.extra?.delivery_at ?? null, cashReceived: p.cash_received, change: m.change, items: m.items, payments: pays, pending: true }, ...(snap.sales ?? [])]
      break
    }
    case 'payment': {
      for (const r of findRecords(snap, op.payload)) {
        const bal = Math.max(0, toCents(r.balance) - toCents(op.payload.amount))
        r.paid = money(toCents(r.paid) + toCents(op.payload.amount)); r.balance = money(bal); r.status = bal === 0 ? 'paid' : 'partial'
        r.payments = [...(r.payments ?? []), { id: op.id, amount: op.payload.amount, method: op.payload.method, note: op.payload.note || null, date: op.at, initial: false, by: m.user }]
        r.pending = true
      }
      const sp = salePage(snap, op.payload)
      if (sp) {
        const bal = Math.max(0, toCents(sp.sale.balance) - toCents(op.payload.amount))
        sp.sale = { ...sp.sale, paid: money(toCents(sp.sale.paid) + toCents(op.payload.amount)), balance: money(bal), status: bal === 0 ? 'paid' : 'partial' }
        sp.payments = [...sp.payments, { id: op.id, amount: op.payload.amount, method: op.payload.method, note: op.payload.note || null, by: m.user ?? '', date: op.at, initial: false }]
      }
      break
    }
    case 'delivered':
      for (const r of findRecords(snap, op.payload)) { r.deliveredAt = op.payload.delivered ? op.at : null; r.pending = true }
      { const sp = salePage(snap, op.payload); if (sp) sp.sale = { ...sp.sale, delivered_at: op.payload.delivered ? op.at : null } }
      break
    case 'preorder_update':
      for (const r of findRecords(snap, op.payload)) {
        const d = op.payload.data
        Object.assign(r, { customer: d.customer_name, phone: d.phone || null, deliveryAt: d.delivery_at, orderType: d.order_type ?? r.orderType, notes: d.notes || null, fields: d.custom_fields, pending: true })
      }
      break
    case 'quote': {
      const q = op.payload
      snap.quotes = [{ id: `local:${op.id}`, folio: m.folio ?? 0, provisional: !!m.folio, client: q.client_name || null, phone: q.client_phone || null, status: 'pending', subtotal: m.subtotal, tax: m.tax, total: m.total,
        validDays: q.valid_days, expires: null, date: op.at, notes: q.notes || null, items: m.items, pending: true }, ...(snap.quotes ?? [])]
      break
    }
    case 'action':
      applyAction(snap, op.payload.fn, op.payload.args ?? [], { id: op.id, at: op.at, user: m.user })
      break
    case 'convert_quote': {
      const id = op.payload.quote_id ?? `local:${op.payload.quote_client_id}`
      const q = snap.quotes?.find((x: any) => x.id === id)
      if (!q) break
      q.status = 'converted'; q.pending = true
      snap.sales = [{ id: `local:${op.id}`, folio: m.folio ?? 0, provisional: !!m.folio, source: 'quote', customer: q.client, status: 'pending', subtotal: q.subtotal, tax: q.tax, total: q.total, paid: '0.00', balance: q.total,
        date: op.at, deliveryAt: null, cashReceived: null, change: null, items: q.items.map((i: any) => ({ ...i, opts: [], list_price: null })), payments: [], pending: true }, ...(snap.sales ?? [])]
      break
    }
  }
}
function reapply() {
  if (!base) return
  const snap = structuredClone(base)
  for (const op of state.outbox) { try { applyLocal(snap, op) } catch { /* dato viejo */ } }
  set({ snap })
}

/**
 * Folio provisional para lo que se guarda en el teléfono y aún no se sube: el siguiente al último conocido
 * (incluye los provisionales ya dados). Al subirse, el servidor confirma el folio definitivo.
 */
export function nextLocalFolio(kind: 'sale' | 'quote'): number { return provisionalFolio(state.snap, kind) }

export async function enqueue(kind: OpKind, payload: Record<string, any>, meta?: Record<string, any>): Promise<Op> {
  const op: Op = { id: uid(), kind, payload, at: nowIso(), as: state.actor?.id, meta: { user: state.actor?.name ?? state.snap?.user?.name, ...meta } }
  const snap = structuredClone(state.snap)
  applyLocal(snap, op)
  set({ snap, outbox: [...state.outbox, op] })
  await saveData()
  soon()
  return op
}

export async function discard(id: string) {
  if (!confirm('¿Descartar este movimiento? No se subirá al sistema.')) return
  const failed = { ...state.failed }; delete failed[id]
  set({ outbox: state.outbox.filter((o) => o.id !== id), failed })
  await saveData()
  void sync()
}

/* ---------- Cálculos locales (los mismos del servidor) ---------- */
export function saleTotals(items: { product_id: string | null; unit_price?: string; unit_override?: string; qty: string; title?: string; notes?: string; option_ids?: string[]; deal_id?: string; free?: number }[], plusTax = false) {
  const snap = state.snap
  const rate = Number(snap.pos.rate)
  const lines = items.flatMap((it) => {
    const p = snap.pos.products.find((x: any) => x.id === it.product_id)
    const m0: TaxMode = p?.tax_mode ?? snap.pos.globalMode
    const mode: TaxMode = plusTax && m0 === 'included' ? 'plus' : m0
    const unit = toCents(it.unit_override ?? it.unit_price ?? '0')
    const opts = p ? p.groups.flatMap((g: any) => g.options.filter((o: any) => it.option_ids?.includes(o.id)).map((o: any) => o.label)) : []
    const listCents = it.unit_override !== undefined && p ? toCents(p.sale_price ?? p.price) + p.groups.flatMap((g: any) => g.options.filter((o: any) => it.option_ids?.includes(o.id))).reduce((a: number, o: any) => a + toCents(o.price_delta), 0) : null
    // 2x1 / 3x2: las piezas gratis van en su propia partida con precio 0
    const free = Math.min(it.free ?? 0, Number(it.qty))
    const parts: [number, number][] = free ? [[Number(it.qty) - free, unit], [free, 0]] : [[Number(it.qty), unit]]
    return parts.filter(([q]) => q > 0).map(([q, u]) => {
      const c = calcLine(u, q, mode, rate)
      const list = u === 0 ? (listCents ?? unit) : listCents
      return { c, item: { deal: !!it.deal_id || u === 0 && free > 0, title: it.title ?? p?.name ?? 'Producto', qty: String(q), unit_price: money(u), list_price: list != null && list !== u ? money(list) : null, line_total: money(c.total), sale_unit: p?.sale_unit ?? 'pieza', tax_mode: mode, opts, notes: it.notes || null } }
    })
  })
  const doc = sumLines(lines.map((l) => l.c))
  return { subtotal: money(doc.subtotal), tax: money(doc.iva), total: money(doc.total), items: lines.map((l) => l.item) }
}
