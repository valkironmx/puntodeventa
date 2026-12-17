/** Búsqueda en listas (ventas, cotizaciones): folio, importe o cualquier texto del ticket o del cliente, sin importar acentos ni mayúsculas. */
export const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** "V-0012", "COT-12", "12" o "0012" → 12 */
export function folioOf(term: string): number | null {
  const m = /^\s*(v|cot)?-?\s*0*(\d{1,7})\s*$/i.exec(term)
  return m ? Number(m[2]) : null
}
/** "$1,250", "1250" o "1250.5" → "1250.00" */
export function amountOf(term: string): string | null {
  const t = term.replace(/[$,\s]/g, '')
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t).toFixed(2) : null
}

export function matches(term: string, row: { folio?: number | null; total?: string | number | null; texts: unknown[] }): boolean {
  const t = term.trim()
  if (!t) return true
  const f = folioOf(t)
  if (f !== null && row.folio === f) return true
  const a = amountOf(t)
  if (a !== null && row.total != null && Number(row.total).toFixed(2) === a) return true
  const words = norm(t).split(/\s+/).filter(Boolean)
  const hay = norm(row.texts.flat().filter((x) => x != null && x !== '').join(' '))
  return words.every((w) => hay.includes(w))
}
