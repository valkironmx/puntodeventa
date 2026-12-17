'use client'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { Icon } from '@/components/icons'

/** Campo de búsqueda que filtra mientras escribes (actualiza ?q= en la dirección sin recargar la página). */
export function LiveSearch({ q, placeholder, label }: { q: string; placeholder: string; label: string }) {
  const router = useRouter()
  const path = usePathname()
  const sp = useSearchParams()
  const [v, setV] = useState(q)
  const first = useRef(true)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    const t = setTimeout(() => {
      const next = new URLSearchParams(sp.toString())
      if (v.trim()) next.set('q', v.trim()); else next.delete('q')
      const s = next.toString()
      router.replace(`${path}${s ? `?${s}` : ''}`, { scroll: false })
    }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [v])
  return (
    <form className="search" role="search" onSubmit={(e) => e.preventDefault()}>
      <Icon name="search" size={18} />
      <input type="search" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={label} enterKeyHint="search" />
      {v ? <button type="button" className="ibtn sm srch-x" aria-label="Limpiar búsqueda" onClick={() => setV('')}><Icon name="x" size={14} /></button> : null}
    </form>
  )
}
