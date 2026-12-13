'use client'
import { useRef, useState } from 'react'
import { DEFAULT_ACCENT, isHex } from '@/lib/theme'

// Paleta propia: solo maneja códigos hex (el selector del teléfono mostraba RGB primero).
type HSV = { h: number; s: number; v: number }
function hexToHsv(hex: string): HSV {
  const n = parseInt(hex.slice(1), 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max }
}
function hsvToHex({ h, s, v }: HSV): string {
  const f = (k: number) => { const x = (k + h / 60) % 6; return v - v * s * Math.max(0, Math.min(x, 4 - x, 1)) }
  return '#' + [f(5), f(3), f(1)].map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('').toUpperCase()
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const safe = isHex(value) ? value.toUpperCase() : DEFAULT_ACCENT
  const [hsv, setHsv] = useState<HSV>(() => hexToHsv(safe))
  const [draft, setDraft] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const last = useRef(safe)
  // Si el color cambió desde fuera (un círculo de color, restablecer), la paleta lo sigue
  if (last.current !== safe) { last.current = safe; if (hsvToHex(hsv) !== safe) setHsv(hexToHsv(safe)) }
  const push = (n: HSV) => { setHsv(n); const hex = hsvToHex(n); last.current = hex; onChange(hex) }
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') e.currentTarget.setPointerCapture(e.pointerId)
    else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.getBoundingClientRect()
    const cl = (x: number) => Math.max(0, Math.min(1, x))
    push({ h: hsv.h, s: cl((e.clientX - r.left) / r.width), v: 1 - cl((e.clientY - r.top) / r.height) })
  }
  const type = (raw: string) => {
    let v = raw.trim().toUpperCase().replace(/\s/g, '')
    if (v && !v.startsWith('#')) v = '#' + v
    if (!/^#?[0-9A-F]{0,6}$/.test(v)) return
    setDraft(v)
    if (isHex(v)) { last.current = v; setHsv(hexToHsv(v)); onChange(v) }
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(safe) } catch {
      const t = document.createElement('textarea'); t.value = safe; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove()
    }
    setCopied(true); setTimeout(() => setCopied(false), 1500)
  }
  return (
    <div className="cpk">
      <div className="cpk-sv" style={{ background: `hsl(${hsv.h} 100% 50%)` }} onPointerDown={drag} onPointerMove={drag} role="slider" aria-label="Tono e intensidad del color" aria-valuetext={safe} tabIndex={-1}>
        <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: safe }} />
      </div>
      <input type="range" className="cpk-hue" min={0} max={359} value={Math.round(hsv.h)} onChange={(e) => push({ ...hsv, h: Number(e.target.value), s: hsv.s || 0.7, v: hsv.v || 0.9 })} aria-label="Color" />
      <div className="cf" style={{ alignItems: 'center', marginTop: 12 }}>
        <span className="cpk-dot" style={{ background: safe }} aria-hidden />
        <input className="inp" style={{ flex: 1, minWidth: 0 }} value={draft ?? safe} onChange={(e) => type(e.target.value)} onBlur={() => setDraft(null)}
          onPaste={(e) => { const m = /#?([0-9a-fA-F]{6})\b/.exec(e.clipboardData.getData('text')); if (m) { e.preventDefault(); type('#' + m[1]) } }}
          maxLength={7} placeholder={DEFAULT_ACCENT} aria-label="Código de color (hex)" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
        <button type="button" className="btn sm ghost" style={{ flex: 'none' }} onClick={copy}>{copied ? 'Copiado' : 'Copiar'}</button>
      </div>
    </div>
  )
}
