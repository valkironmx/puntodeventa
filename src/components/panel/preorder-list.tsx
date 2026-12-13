'use client'
import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { setDeliveredAction } from '@/app/actions/sales'
import { Icon } from '@/components/icons'
import { PaymentSheet, type PayRow } from '@/components/panel/payments'
import { useAction } from '@/components/ui'
import { folio } from '@/lib/format'
import { money } from '@/lib/money'

export interface PreorderRow {
  id: string; folio: number; customer: string; phone: string | null; orderType: string; deliveryAt: string; deliveredAt: string | null; status: string
  total: string; paid: string; balance: string; notes: string | null; fields: { label: string; value: string }[]
  items: { title: string; qty: string; sale_unit: string; notes: string | null }[]; payments: PayRow[]
}

type Filter = 'hoy' | 'entregados' | 'todos' | 'fecha'
const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
export const DIA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
export const hora = (d: Date) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'a. m.' : 'p. m.'}`
export const chipDate = (s: string) => { const [y, m, d] = s.split('-').map(Number); const x = new Date(y, m - 1, d); return `${DIA[x.getDay()]} ${d} ${MES[m - 1]}` }

/** Filtro que viene de la dirección (los nombres viejos siguen funcionando) */
function initial(f: string): Filter {
  if (f === 'entregados' || f === 'todos') return f
  return 'hoy'
}

export function PreorderList({ rows, filter, canManage }: { rows: PreorderRow[]; filter: string; canManage: boolean; counts?: unknown }) {
  const { run, busy } = useAction()
  const [pay, setPay] = useState<PreorderRow | null>(null)
  const [f, setF] = useState<Filter>(() => initial(filter))
  const [day, setDay] = useState('')
  const dateRef = useRef<HTMLInputElement>(null)
  const today = ymd(new Date())
  const live = (r: PreorderRow) => r.status !== 'cancelled'
  const pending = (r: PreorderRow) => live(r) && !r.deliveredAt
  const dueToday = (r: PreorderRow) => pending(r) && ymd(new Date(r.deliveryAt)) <= today   // hoy y los atrasados

  const list = useMemo(() => {
    const t = (r: PreorderRow) => new Date(r.deliveryAt).getTime()
    if (f === 'hoy') return rows.filter(dueToday).sort((a, b) => t(a) - t(b))
    if (f === 'entregados') return rows.filter((r) => !!r.deliveredAt).sort((a, b) => t(b) - t(a))
    if (f === 'fecha') return rows.filter((r) => ymd(new Date(r.deliveryAt)) === day).sort((a, b) => t(a) - t(b))
    // Todos: primero lo pendiente (más próximo arriba), luego lo entregado y al final lo cancelado
    const rank = (r: PreorderRow) => (!live(r) ? 2 : r.deliveredAt ? 1 : 0)
    return [...rows].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? t(a) - t(b) : t(b) - t(a)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, f, day, today])
  const nHoy = rows.filter(dueToday).length
  const nNext = rows.filter((r) => pending(r) && ymd(new Date(r.deliveryAt)) > today).length

  const openCal = () => { const el = dateRef.current; if (!el) return; try { el.showPicker() } catch { el.focus(); el.click() } }
  const deliver = (r: PreorderRow) => {
    if (Number(r.balance) > 0 && !confirm(`Aún debe ${money(r.balance)}. ¿Entregar de todos modos?`)) return
    run(setDeliveredAction(r.id, true), 'Pedido entregado')
  }

  return (
    <>
      <div className="pk-filters">
        <div className="pk-seg" role="tablist" aria-label="Filtrar pedidos">
          <button type="button" role="tab" aria-selected={f === 'hoy'} className={f === 'hoy' ? 'on' : ''} onClick={() => setF('hoy')}>Entregar hoy{nHoy ? <i className="pk-n">{nHoy}</i> : null}</button>
          <button type="button" role="tab" aria-selected={f === 'entregados'} className={f === 'entregados' ? 'on' : ''} onClick={() => setF('entregados')}>Entregados</button>
          <button type="button" role="tab" aria-selected={f === 'todos'} className={f === 'todos' ? 'on' : ''} onClick={() => setF('todos')}>Todos</button>
        </div>
        <button type="button" className={`pk-cal ${f === 'fecha' ? 'on' : ''}`} onClick={openCal} aria-label="Ver pedidos de una fecha"><Icon name="calendar" size={20} /></button>
        <input ref={dateRef} type="date" className="pk-date-in" value={day} tabIndex={-1} aria-hidden
          onChange={(e) => { if (e.target.value) { setDay(e.target.value); setF('fecha') } }} />
      </div>
      {f === 'fecha' && day ? (
        <div className="pk-day-bar">
          <button type="button" onClick={openCal}><Icon name="calendar" size={16} /> Entregas del <b>{chipDate(day)}</b></button>
          <button type="button" className="pk-x" onClick={() => { setF('hoy'); setDay('') }} aria-label="Quitar fecha"><Icon name="x" size={16} /></button>
        </div>
      ) : null}

      <div className="pk-list">
        {list.map((r) => {
          const d = new Date(r.deliveryAt)
          const cancelled = !live(r)
          const delivered = !!r.deliveredAt
          const late = !delivered && !cancelled && d.getTime() < Date.now()
          const isToday = ymd(d) === today
          const owe = Number(r.balance) > 0
          const first = (r.customer || 'Cliente').trim().split(/\s+/)[0]
          const top = (
            <>
              <span className={`pk-day ${cancelled || delivered ? 'done' : late ? 'late' : isToday ? 'today' : ''}`}>
                <small>{isToday ? 'Hoy' : DIA[d.getDay()]}</small><b>{d.getDate()}</b><small>{MES[d.getMonth()]}</small>
              </span>
              <span className="pk-main">
                <span className="pk-name"><b>{first}</b><span className="pk-folio">{folio('V', r.folio)}</span></span>
                <span className={`pk-time ${late ? 'late' : ''}`}><Icon name="clock" size={15} /> {late ? `Atrasado · ${hora(d)}` : hora(d)}
                  {cancelled ? <em className="pk-tag off">Cancelado</em> : delivered ? <em className="pk-tag ok">Entregado</em> : null}
                </span>
              </span>
              {cancelled ? null : (
                <span className={`pk-amt ${owe ? 'due' : 'ok'}`}>
                  {owe ? <><small>Debe</small><b>{money(r.balance)}</b></> : <b className="pk-paid"><Icon name="check" size={14} stroke={3} /> Pagado</b>}
                </span>
              )}
            </>
          )
          return (
            <div className={`pk-card ${cancelled ? 'off' : ''}`} key={r.id}>
              {canManage ? <Link className="pk-top" href={`/app/ventas/${r.id}`} aria-label={`Ver pedido de ${r.customer}`}>{top}</Link> : <div className="pk-top">{top}</div>}
              {!cancelled ? (
                <div className="pk-acts">
                  {owe ? <button className="btn sm" disabled={busy} onClick={() => setPay(r)}><Icon name="cash" size={17} /> Cobrar</button> : null}
                  {delivered
                    ? <button className="btn sm ghost" disabled={busy} onClick={() => run(setDeliveredAction(r.id, false), 'Pedido marcado como pendiente')}><Icon name="refresh" size={16} /> Deshacer</button>
                    : <button className={`btn sm ${owe ? 'ghost' : ''}`} disabled={busy} onClick={() => deliver(r)}><Icon name="check" size={17} /> Entregar</button>}
                  {r.phone ? <a className="btn sm ghost pk-tel" href={`tel:${r.phone}`} aria-label={`Llamar a ${r.customer}`}><Icon name="phone" size={18} /></a> : null}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {list.length === 0 ? (
        <div className="cart-empty" style={{ paddingTop: 40 }}>
          <span><Icon name="calendar" size={26} /></span>
          <b>{f === 'hoy' ? 'Nada por entregar hoy' : f === 'fecha' ? `Sin pedidos el ${chipDate(day)}` : f === 'entregados' ? 'Aún no hay entregados' : 'Sin pedidos'}</b>
          {f === 'hoy' && nNext ? <button type="button" className="btn sm ghost" style={{ marginTop: 12, width: 'auto', padding: '0 18px' }} onClick={() => setF('todos')}>Ver {nNext} próximo{nNext === 1 ? '' : 's'}</button>
            : <Link className="btn sm" href="/app/pos" style={{ marginTop: 12, width: 'auto', padding: '0 18px' }}><Icon name="plus" size={16} /> Nuevo pedido</Link>}
        </div>
      ) : null}
      {pay ? <PaymentSheet saleId={pay.id} balance={pay.balance} title={`Pago de ${pay.customer}`} onClose={() => setPay(null)} /> : null}
    </>
  )
}
