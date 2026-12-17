'use client'
import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { setDeliveredAction } from '@/app/actions/sales'
import { Icon } from '@/components/icons'
import { PaymentSheet, type PayRow } from '@/components/panel/payments'
import { FilterMenu, useAction } from '@/components/ui'
import { GroupHead, dayLabel } from '@/components/groups'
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
  const owe0 = (r: PreorderRow) => Number(r.balance) > 0
  const nHoy = rows.filter(dueToday).length
  const nNext = rows.filter((r) => pending(r) && ymd(new Date(r.deliveryAt)) > today).length

  const openCal = () => { const el = dateRef.current; if (!el) return; try { el.showPicker() } catch { el.focus(); el.click() } }
  const deliver = (r: PreorderRow) => {
    if (Number(r.balance) > 0 && !confirm(`Aún debe ${money(r.balance)}. ¿Entregar de todos modos?`)) return
    run(setDeliveredAction(r.id, true), 'Pedido entregado')
  }

  // Grupos: atrasados, luego por día de entrega (solo apariencia)
  const groups: { key: string; label: string; total: number; rows: PreorderRow[] }[] = []
  for (const r of list) {
    const d = new Date(r.deliveryAt)
    const late = live(r) && !r.deliveredAt && d.getTime() < Date.now() && ymd(d) < today
    const key = late ? 'late' : ymd(d)
    let g = groups.find((x) => x.key === key)
    if (!g) { g = { key, label: late ? 'Atrasados' : dayLabel(r.deliveryAt), total: 0, rows: [] }; groups.push(g) }
    g.rows.push(r)
    if (live(r)) g.total += Number(owe0(r) ? r.balance : r.total)
  }
  const fLabel = f === 'hoy' ? 'Por entregar' : f === 'entregados' ? 'Entregados' : f === 'fecha' && day ? chipDate(day) : 'Todos'

  return (
    <>
      <div className="srow">
        <FilterMenu label={fLabel} set={f !== 'hoy'} title="Ver pedidos" items={[
          { key: 'hoy', label: 'Por entregar', on: f === 'hoy', n: nHoy, onClick: () => setF('hoy') },
          { key: 'entregados', label: 'Entregados', on: f === 'entregados', onClick: () => setF('entregados') },
          { key: 'todos', label: 'Todos', on: f === 'todos', onClick: () => setF('todos') },
          { key: 'fecha', label: f === 'fecha' && day ? `Fecha: ${chipDate(day)}` : 'Elegir una fecha…', on: f === 'fecha', onClick: openCal },
        ]} />
        <input ref={dateRef} type="date" data-noguard className="pk-date-in" value={day} tabIndex={-1} aria-hidden
          onChange={(e) => { if (e.target.value) { setDay(e.target.value); setF('fecha') } }} />
        {f === 'fecha' && day ? <button type="button" className="fbtn" onClick={() => { setF('hoy'); setDay('') }} aria-label="Quitar fecha"><Icon name="x" size={16} /> Quitar fecha</button> : null}
      </div>

      <div className="pk-list">
        {groups.map((g) => (
          <div key={g.key} className="vgrp">
            <GroupHead label={g.label} total={money(g.total)} />
            {g.rows.map((r) => {
              const d = new Date(r.deliveryAt)
              const cancelled = !live(r)
              const delivered = !!r.deliveredAt
              const late = !delivered && !cancelled && d.getTime() < Date.now()
              const owe = Number(r.balance) > 0
              const st: [string, string] = cancelled ? ['c-m', 'Cancelado'] : owe ? [late ? 'c-b' : 'c-w', `Debe ${money(r.balance)}`] : delivered ? ['c-ok', 'Entregado'] : ['c-ok', 'Liquidado']
              const when = g.key === 'late' || f !== 'hoy' ? `${d.getDate()} ${MES[d.getMonth()]} ${hora(d)}` : hora(d)
              const l1 = <><i>{folio('V', r.folio)}</i><b>{money(r.total)}</b><em className={st[0]}>{st[1]}</em></>
              return (
                <div className={`vr2 ${cancelled ? 'is-x' : ''}`} key={r.id}>
                  {canManage ? <Link className="l1" href={`/app/ventas/${r.id}`} aria-label={`Ver pedido de ${r.customer}`}>{l1}</Link> : <span className="l1">{l1}</span>}
                  <span className="l2">
                    <span>{r.customer || 'Cliente'} · {late ? <><span className="late">Atrasado</span> · </> : null}{when}</span>
                    {!cancelled ? (
                      <>
                        {r.phone ? <a className="cb gh2" href={`tel:${r.phone}`} aria-label={`Llamar a ${r.customer}`}><Icon name="phone" size={14} /></a> : null}
                        {delivered ? <button type="button" className="cb gh2" disabled={busy} onClick={() => run(setDeliveredAction(r.id, false), 'Pedido marcado como pendiente')}>Deshacer</button>
                          : owe ? <button type="button" className="cb" disabled={busy} onClick={() => setPay(r)}>Cobrar</button> : null}
                        {!delivered ? <button type="button" className={`cb ${owe ? 'gh2' : ''}`} disabled={busy} onClick={() => deliver(r)}>Entregar</button> : null}
                      </>
                    ) : null}
                  </span>
                </div>
              )
            })}
          </div>
        ))}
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
