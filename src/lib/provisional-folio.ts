/* eslint-disable @typescript-eslint/no-explicit-any */
/** Siguiente folio para lo guardado en el teléfono: uno más que el mayor conocido (servidor o provisionales ya dados). */
export function provisionalFolio(snap: any, kind: 'sale' | 'quote'): number {
  const s = snap ?? {}
  const list: any[] = kind === 'sale' ? [...(s.sales ?? []), ...(s.preorders ?? [])] : (s.quotes ?? [])
  return Math.max(0, Number(s.counters?.[kind] ?? 0), ...list.map((r) => Number(r.folio) || 0)) + 1
}
