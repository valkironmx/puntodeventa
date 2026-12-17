'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState } from 'react'
import { decideOrderAction } from '@/app/actions/orders'
import { Icon } from '@/components/icons'
import { chipDate, DIA, hora, MES, ymd } from '@/components/panel/preorder-list'
import { FilterMenu, useAction } from '@/components/ui'
import { qtyLabel } from '@/lib/format'
import { ORDER_TYPE_LABELS } from '@/lib/mode-defaults'
import { money } from '@/lib/money'

interface Row {
  id: string; folio: number; name: string; type: string; address: string | null
  items: { title: string; qty: number; sale_unit: string; options: string[]; notes: string | null; line_total: string }[]
  total: string; status: string; reason: string | null; at: string; iso?: string
}
type Filter = 'pending' | 'confirmed' | 'all' | 'fecha'
const TAG: Record<string, [string, string] | undefined> = { confirmed: ['ok', 'Confirmado'], completed: ['done', 'Entregado'], rejected: ['off', 'No aceptado'], cancelled: ['off', 'Cancelado'] }

export function OrderList({ rows, filter, service }: { rows: Row[]; filter: string; pending?: number; service: boolean }) {
  const router = useRouter()
  const { run, busy } = useAction()
  const [f, setF] = useState<Filter>(filter === 'confirmed' || filter === 'all' || filter === 'done' ? (filter === 'done' ? 'all' : filter) : 'pending')
  const [day, setDay] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const dateRef = useRef<HTMLInputElement>(null)
  // Llegan solicitudes nuevas sin recargar
  useEffect(() => { const t = setInterval(() => router.refresh(), 15000); return () => clearInterval(t) }, [router])
  const today = ymd(new Date())
  const when = (r: Row) => (r.iso ? new Date(r.iso) : null)
  const nPend = rows.filter((r) => r.status === 'pending').length
  const nConf = rows.filter((r) => r.status === 'confirmed').length

  const list = useMemo(() => {
    const t = (r: Row) => (r.iso ? new Date(r.iso).getTime() : 0)
    if (f === 'pending') return rows.filter((r) => r.status === 'pending').sort((a, b) => t(a) - t(b))
    if (f === 'confirmed') return rows.filter((r) => r.status === 'confirmed').sort((a, b) => t(a) - t(b))
    if (f === 'fecha') return rows.filter((r) => r.iso && ymd(new Date(r.iso)) === day).sort((a, b) => t(b) - t(a))
    const rank = (r: Row) => (r.status === 'pending' ? 0 : r.status === 'confirmed' ? 1 : 2)
    return [...rows].sort((a, b) => rank(a) - rank(b) || t(b) - t(a))
  }, [rows, f, day])

  const openCal = () => { const el = dateRef.current; if (!el) return; try { el.showPicker() } catch { el.focus(); el.click() } }
  const reject = (r: Row) => { const why = prompt('Motivo (opcional, lo verá el cliente)', ''); if (why !== null) run(decideOrderAction(r.id, 'rejected', why), 'Solicitud no aceptada') }
  
  return (
    <>
      <div className="srow">
        <FilterMenu set={f !== 'pending'} title="Ver pedidos en línea"
          label={f === 'pending' ? `Nuevos${nPend ? ` · ${nPend}` : ''}` : f === 'confirmed' ? 'Confirmados' : f === 'fecha' && day ? chipDate(day) : 'Todos'}
          items={[
            { key: 'pending', label: 'Nuevos', n: nPend, on: f === 'pending', onClick: () => setF('pending') },
            { key: 'confirmed', label: 'Confirmados', n: nConf, on: f === 'confirmed', onClick: () => setF('confirmed') },
            { key: 'all', label: 'Todos', on: f === 'all', onClick: () => setF('all') },
            { key: 'fecha', label: f === 'fecha' && day ? `Recibidos el ${chipDate(day)}` : 'Elegir una fecha…', on: f === 'fecha', onClick: openCal },
          ]} />
        <input ref={dateRef} type="date" data-noguard className="pk-date-in" value={day} tabIndex={-1} aria-hidden
          onChange={(e) => { if (e.target.value) { setDay(e.target.value); setF('fecha') } }} />
        {f === 'fecha' && day ? <button type="button" className="fbtn" onClick={() => { setF('pending'); setDay('') }} aria-label="Quitar fecha"><Icon name="x" size={16} /> Quitar fecha</button> : null}
      </div>

      <div className="pk-list">
        {list.map((r) => {
          const d = when(r)
          const isToday = d ? ymd(d) === today : false
          const tag = TAG[r.status]
          const done = ['completed', 'rejected', 'cancelled'].includes(r.status)
          const first = (r.name || 'Cliente').trim().split(/\s+/)[0]
          const type = r.type && r.type !== 'mostrador' ? ORDER_TYPE_LABELS[r.type] ?? r.type : null
          const n = r.items.reduce((a, i) => a + (i.sale_unit === 'pieza' ? Number(i.qty) : 1), 0)
          return (
            <div className={`pk-card ${done ? 'off' : ''} ${r.status === 'pending' ? 'new' : ''}`} key={r.id}>
              <button type="button" className="pk-top" onClick={() => setOpen((o) => ({ ...o, [r.id]: !(o[r.id] ?? r.status === 'pending') }))} aria-expanded={open[r.id] ?? r.status === 'pending'} aria-label={`Ver productos del pedido de ${r.name}`}>
                <span className={`pk-day ${done ? 'done' : isToday ? 'today' : ''}`}>
                  {d ? <><small>{isToday ? 'Hoy' : DIA[d.getDay()]}</small><b>{d.getDate()}</b><small>{MES[d.getMonth()]}</small></> : <Icon name="bag" size={20} />}
                </span>
                <span className="pk-main">
                  <span className="pk-name"><b>{first}</b><span className="pk-folio">P-{String(r.folio).padStart(4, '0')}</span></span>
                  <span className="pk-time"><Icon name="clock" size={15} /> {d ? hora(d) : r.at}
                    {tag ? <em className={`pk-tag ${tag[0]}`}>{tag[1]}</em> : type ? <span className="pk-type">· {type}</span> : null}
                  </span>
                </span>
                <span className="pk-amt">
                  <small>{n} {n === 1 ? 'art.' : 'arts.'}</small><b>{money(r.total)}</b>
                </span>
              </button>
              {open[r.id] ?? r.status === 'pending' ? (
                <div className="pk-more">
                  {r.items.map((i, k) => <div key={k}><span>{qtyLabel(i.qty, i.sale_unit)} × {i.title}{i.options?.length ? ` (${i.options.join(', ')})` : ''}{i.notes ? ` · ${i.notes}` : ''}</span><b>{money(i.line_total)}</b></div>)}
                  {type || r.address ? <p><Icon name="pin" size={14} /> {[type, r.address].filter(Boolean).join(' · ')}</p> : null}
                  {r.reason ? <p>Motivo: {r.reason}</p> : null}
                </div>
              ) : null}
              {r.status === 'pending' ? (
                <div className="pk-acts">
                  <button className="btn sm ghost pk-no" disabled={busy} onClick={() => reject(r)}><Icon name="x" size={16} /> Rechazar</button>
                  <button className="btn sm" disabled={busy} onClick={() => run(decideOrderAction(r.id, 'confirmed'), 'Solicitud confirmada')}><Icon name="check" size={17} /> Confirmar</button>
                </div>
              ) : r.status === 'confirmed' ? (
                <div className="pk-acts">
                  <button className="btn sm" disabled={busy} onClick={() => run(decideOrderAction(r.id, 'completed'), service ? 'Marcado como atendido' : 'Marcado como entregado')}><Icon name="check" size={17} /> {service ? 'Atendido' : 'Entregar'}</button>
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {list.length === 0 ? (
        <div className="cart-empty" style={{ paddingTop: 40 }}>
          <span><Icon name="bag" size={26} /></span>
          <b>{f === 'pending' ? 'No hay pedidos nuevos' : f === 'confirmed' ? 'No hay pedidos confirmados' : f === 'fecha' ? `Sin pedidos el ${chipDate(day)}` : 'Sin pedidos en línea'}</b>
          <small>Aquí llegan los pedidos que hacen tus clientes desde tu página.</small>
        </div>
      ) : null}
    </>
  )
}
