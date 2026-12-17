// Un solo color pinta todo el sistema: botones, menú, tarjeta de inicio y detalles.
// De ese color salen el tono claro (fondos), el oscuro (iconos) y el color del texto que va encima.
const INK = '#1C1F26'
export const DEFAULT_ACCENT = '#FFC83D'
export const isHex = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v)

/** ¿El color es claro? (para decidir si el texto encima va oscuro o blanco) */
export function isLight(hex: string): boolean {
  const n = parseInt(hex.slice(1), 16)
  const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return L > 0.4
}

export function themeVars(accent: string | null | undefined): Record<string, string> {
  const c = accent && isHex(accent) ? accent : DEFAULT_ACCENT
  const light = isLight(c)
  return {
    '--y': c,
    '--y2': `color-mix(in srgb, ${c} 14%, #fff)`,
    '--yd': `color-mix(in srgb, ${c} 55%, #000)`,
    '--oy': light ? INK : '#fff',
    '--oyi': light ? '#fff' : INK,
    // Color de marca para texto sobre blanco (en colores claros se oscurece para que se lea)
    '--at': light ? `color-mix(in srgb, ${c} 42%, #000)` : c,
    '--g': c,
  }
}

/** Lo aplica también al documento, porque las ventanas emergentes se dibujan fuera del panel */
export function applyTheme(accent: string | null | undefined) {
  if (typeof document === 'undefined') return
  for (const [k, v] of Object.entries(themeVars(accent))) if (k !== '--g') document.documentElement.style.setProperty(k, v)
}
