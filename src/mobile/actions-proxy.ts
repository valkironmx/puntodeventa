/* eslint-disable @typescript-eslint/no-explicit-any */
// Dentro de la app del teléfono, cada acción del panel (guardar producto, personalizar, empleados, corte…)
// pasa por aquí: con conexión se ejecuta al momento en el servidor; sin conexión se guarda y se aplica al volver la señal.
import { enqueue, editPending, getState, lastResults, removeOp, sync, callNow, newPassword, wipe } from './store'
import { prepareArgs } from './local-actions'

// Necesitan respuesta inmediata del servidor (no se pueden dejar pendientes)
const LIVE = new Set(['panelSlotsAction', 'unreadNotificationsAction', 'changePasswordAction', 'deleteAccountAction', 'checkSlugAction'])

function serialize(v: unknown): unknown {
  if (typeof FormData !== 'undefined' && v instanceof FormData) {
    const entries: [string, string][] = []
    v.forEach((val, k) => { if (typeof val === 'string') entries.push([k, val]); else throw new Error('Para subir archivos necesitas conexión') })
    return { __formData: entries }
  }
  if (typeof File !== 'undefined' && v instanceof File) throw new Error('Para subir archivos necesitas conexión')
  if (Array.isArray(v)) return v.map(serialize)
  if (v instanceof Date) return v.toISOString()
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, serialize(x)]))
  return v
}

export function makeAction(mod: string, fn: string) {
  return async (...raw: unknown[]): Promise<any> => {
    let args: unknown[]
    try { args = serialize(raw) as unknown[] } catch (e) { return { ok: false, error: (e as Error).message } }
    // Quien entró con PIN no puede tocar la cuenta con la que se activó el teléfono
    if (getState().actor && (fn === 'changePasswordAction' || fn === 'deleteAccountAction')) return { ok: false, error: 'Entra con tu correo para cambiar tu cuenta' }
    if (LIVE.has(fn)) {
      try {
        const r = (await callNow({ mod, fn, args })) ?? { ok: true }
        if (fn === 'changePasswordAction') await newPassword(String(args[1]))
        if (fn === 'deleteAccountAction') await wipe()
        return r
      } catch (e) { return { ok: false, error: (e as Error).message } }
    }
    // Promoción creada en el teléfono que aún no se sube: se cambia el movimiento pendiente (funciona sin internet)
    const localDeal = (v: unknown) => (typeof v === 'string' && v.startsWith('local-deal:') ? v.slice(11) : null)
    const dealOp = fn === 'saveDealAction' ? localDeal((args[0] as any)?.id) : fn === 'toggleDealAction' || fn === 'deleteDealAction' ? localDeal(args[0]) : null
    if (dealOp) {
      const r = await editPending(dealOp, (op) => {
        const a = op.payload.args as any[]
        if (fn === 'deleteDealAction') return null
        if (fn === 'toggleDealAction') { a[0] = { ...a[0], active: args[1] }; return op }
        a[0] = { ...(args[0] as any), id: undefined }
        return op
      })
      if (r.pending) return { ok: true, data: args[0] }
      // Ya se había subido: se sigue con el número que le dio el servidor
      const real = (r.data && typeof r.data === 'object' && 'data' in (r.data as object) ? (r.data as any).data : r.data) as string | undefined
      if (!real) return { ok: false, error: 'No se encontró la promoción. Vuelve a abrirla.' }
      if (fn === 'saveDealAction') (args[0] as any).id = real; else args[0] = real
    }
    const ready = prepareArgs(fn, args)
    const op = await enqueue('action', { mod, fn, args: ready }, { label: fn })
    // Sin conexión: el cambio ya se ve en el teléfono; se sube después
    if (!getState().online) { void sync(); return { ok: true, data: ready[0]?.id } }
    await Promise.race([sync(), new Promise((r) => setTimeout(r, 10_000))])
    const s = getState()
    if (s.failed[op.id]) {
      // El servidor la rechazó (dato inválido): se avisa y no se deja pendiente
      const error = s.failed[op.id]
      await removeOp(op.id)
      return { ok: false, error }
    }
    if (s.outbox.some((o) => o.id === op.id)) return { ok: true, data: ready[0]?.id }
    const r = lastResults[op.id]
    return r && typeof r === 'object' && 'ok' in (r as object) ? r : { ok: true, data: r }
  }
}
