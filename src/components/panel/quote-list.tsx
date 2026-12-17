'use client'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { folio } from '@/lib/format'
import { money } from '@/lib/money'
import { QUOTE_ST } from '@/lib/quote-status'
import { matches } from '@/lib/search'

export interface QuoteRow { id: string; folio: number; client: string | null; status: string; total: string; expires: string; search?: string }

/** Lista de cotizaciones con buscador: folio, cliente, teléfono, correo, productos, notas o importe */
export function QuoteList({ rows, filter, trash }: { rows: QuoteRow[]; filter: ReactNode; trash?: boolean }) {
  const [q, setQ] = useState('')
  const term = q.trim()
  const list = term ? rows.filter((r) => matches(term, { folio: r.folio, total: r.total, texts: [r.client, QUOTE_ST[r.status]?.[1], r.search] })) : rows
  return (
    <>
      <div className="srow">
        {filter}
        <label className="search">
          <Icon name="search" size={18} />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Folio, cliente, producto…" aria-label="Buscar cotización por folio, cliente, producto o importe" enterKeyHint="search" />
          {q ? <button type="button" className="ibtn sm srch-x" aria-label="Limpiar búsqueda" onClick={() => setQ('')}><Icon name="x" size={14} /></button> : null}
        </label>
      </div>
      {term ? <div className="rt-found"><span>{list.length ? `${list.length} resultado${list.length === 1 ? '' : 's'}` : 'Sin resultados'} para “{term}”</span></div> : null}
      {trash && !term ? <div className="vbox"><Icon name="trash" size={18} /> Las cotizaciones en la papelera se borran definitivamente a los 30 días.</div> : null}
      {list.length ? (
        <div className="gh"><span>{list.length} {list.length === 1 ? 'cotización' : 'cotizaciones'}</span><b>{money(list.reduce((a, r) => a + Number(r.total), 0))}</b></div>
      ) : null}
      {list.map((r) => {
        const st = QUOTE_ST[r.status]?.[0] ?? 'espera'
        const tone = st === 'aceptada' ? 'c-ok' : st === 'espera' ? 'c-w' : st === 'cancelada' || st === 'rechazada' ? 'c-b' : st === 'borrador' ? 'c-a' : 'c-m'
        return (
          <Link href={`/app/cotizaciones/${r.id}`} className="vr2" key={r.id}>
            <span className="l1"><i>{folio('COT', r.folio)}</i><b>{money(r.total)}</b><em className={tone}>{QUOTE_ST[r.status]?.[1] ?? 'Por subir'}</em></span>
            <span className="l2"><span>{r.client || 'Sin cliente'}{r.expires ? ` · Vence ${r.expires}` : ''}</span></span>
          </Link>
        )
      })}
      {list.length === 0 && !term ? <div className="empty">No hay cotizaciones aquí.</div> : null}
    </>
  )
}
