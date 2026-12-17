'use client'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { cashMovementAction, closeCashAction, openCashAction } from '@/app/actions/sales'
import { Icon } from '@/components/icons'
import { Field, Seg, Sheet, useAction } from '@/components/ui'
import { centsMoney, money, toCents } from '@/lib/money'

/* eslint-disable @typescript-eslint/no-explicit-any */
export function CashCut({ session, summary, moves, log = [], canClose, businessName }: {
  session: { id: string; device: string; by: string; at: string } | null; summary: any; moves: { type: string; amount: string; reason: string | null }[]; log?: LogRow[]; canClose: boolean; businessName: string
}) {
  const router = useRouter()
  const { run, busy } = useAction()
  const [opening, setOpening] = useState('')
  const [counted, setCounted] = useState('')
  const [notes, setNotes] = useState('')
  const [mv, setMv] = useState(false)
  const [mvType, setMvType] = useState<'in' | 'out'>('out')
  const [mvAmt, setMvAmt] = useState('')
  const [mvReason, setMvReason] = useState('')
  const [allLog, setAllLog] = useState(false)
  if (!session) {
    return (
      <div className="box">
        <b style={{ fontSize: 14 }}>La caja está cerrada</b>
        <div className="hint" style={{ marginBottom: 12 }}>Ábrela con el fondo inicial para empezar a cobrar.</div>
        <Field label="Fondo inicial"><div className="money"><input className="inp" inputMode="decimal" value={opening} placeholder="0.00" onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setOpening(e.target.value)} /></div></Field>
        <button className="btn" disabled={busy || !canClose} onClick={async () => { if (await run(openCashAction(opening || '0'), 'Caja abierta')) router.refresh() }}>Abrir caja</button>
      </div>
    )
  }
  const s = summary
  const diff = counted === '' ? null : toCents(counted) - toCents(s.expected)
  return (
    <>
      <section className="hero4 printable-cut">
        <span className="hpl">Turno abierto</span>
        <div className="l">Efectivo esperado en caja</div>
        <div className="big">{money(s.expected)}</div>
        <div className="hs">{session.device} · abrió {session.by} · {session.at}</div>
        <div className="hk">
          <div>Vendido<b>{money(s.sales_total)}</b></div>
          <div>Ventas<b>{s.sales_count}</b></div>
          <div>Devuelto<b>{Number(s.refunds_cash ?? 0) + Number(s.refunds_other ?? 0) > 0 ? `−${money(Number(s.refunds_cash ?? 0) + Number(s.refunds_other ?? 0))}` : money(0)}</b></div>
        </div>
      </section>
      <div className="sec">Ventas del turno ({s.sales_count})</div>
      <div className="box">
        <div className="kv"><span>Efectivo</span><b>{money(s.sales_cash)}</b></div>
        <div className="kv"><span>Tarjeta</span><b>{money(s.sales_card)}</b></div>
        <div className="kv"><span>Transferencia</span><b>{money(s.sales_transfer)}</b></div>
        <div className="kv big"><span>Total vendido</span><b>{money(s.sales_total)}</b></div>
      </div>
      {Number(s.returns_count ?? 0) + Number(s.exchanges_count ?? 0) > 0 ? (
        <>
          <div className="sec">Devoluciones y cambios</div>
          <div className="box">
            <div className="kv"><span>Devoluciones</span><b>{s.returns_count ?? 0}</b></div>
            <div className="kv"><span>Cambios de producto</span><b>{s.exchanges_count ?? 0}</b></div>
            <div className="kv"><span>Regresado en efectivo</span><b className={Number(s.refunds_cash) > 0 ? 'neg' : ''}>{Number(s.refunds_cash) > 0 ? '−' : ''}{money(s.refunds_cash ?? 0)}</b></div>
            {Number(s.refunds_other ?? 0) > 0 ? <div className="kv"><span>Regresado por tarjeta/transferencia</span><b className="neg">−{money(s.refunds_other)}</b></div> : null}
          </div>
        </>
      ) : null}
      <div className="sec">Efectivo en caja</div>
      <div className="box">
        <div className="kv"><span>Fondo inicial</span><b>{money(s.opening)}</b></div>
        <div className="kv"><span>Efectivo de ventas</span><b>{money(s.sales_cash)}</b></div>
        <div className="kv"><span>Abonos en efectivo</span><b>{money(s.abonos_cash)}</b></div>
        <div className="kv"><span>Entradas</span><b>{money(s.cash_in)}</b></div>
        <div className="kv"><span>Retiros</span>{Number(s.cash_out) > 0 ? <b className="neg">−{money(s.cash_out)}</b> : <b>{money(0)}</b>}</div>
        {Number(s.refunds_cash ?? 0) > 0 ? <div className="kv"><span>Devoluciones en efectivo</span><b className="neg">−{money(s.refunds_cash)}</b></div> : null}
        {moves.map((m, i) => <div className="kv" key={i} style={{ fontSize: 12 }}><span>· {m.type === 'in' ? 'Entrada' : 'Retiro'}: {m.reason}</span><span>{money(m.amount)}</span></div>)}
        <div className="kv big"><span>Efectivo esperado</span><b>{money(s.expected)}</b></div>
        <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setMv(true)}><Icon name="swap" size={16} /> Registrar entrada o retiro</button>
      </div>
            {log.length ? (
        <>
          <div className="sec">Movimientos del turno</div>
          <div className="cx-log">
            {(allLog ? log : log.slice(0, 12)).map((m, k) => <LogItem key={k} m={m} />)}
          </div>
          {log.length > 12 && !allLog ? <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setAllLog(true)}>Ver los {log.length} movimientos</button> : null}
        </>
      ) : null}
      {Number(s.abonos_other) > 0 ? <div className="hint">Abonos por tarjeta/transferencia en el turno: {money(s.abonos_other)}</div> : null}
      <div className="sec">Cerrar caja</div>
      <div className="box">
        <Field label="Efectivo contado"><div className="money"><input className="inp" inputMode="decimal" value={counted} onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setCounted(e.target.value)} /></div></Field>
        {diff !== null ? (
          <div className={`diff ${diff === 0 ? 'ok' : 'bad'}`} style={diff > 0 ? { background: '#FFF3D6', color: '#A26700' } : undefined}>
            <span>{diff === 0 ? 'La caja cuadra' : diff > 0 ? 'Sobrante' : 'Faltante'}</span><b>{centsMoney(Math.abs(diff))}</b>
          </div>
        ) : null}
        <div style={{ height: 12 }} />
        <Field label="Notas (opcional)"><input className="inp" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} /></Field>
        <button className="btn dark" disabled={busy || counted === '' || !canClose}
          onClick={async () => { if (!confirm('¿Cerrar la caja con este conteo?')) return; if (await run(closeCashAction(session.id, counted, notes), 'Caja cerrada')) { window.print(); router.refresh() } }}>
          <Icon name="lock" /> Cerrar caja e imprimir corte
        </button>
      </div>
      {/* Ticket de corte (variante del ticket) */}
      <div style={{ position: 'absolute', left: -9999, top: 0 }}>
        <div className="tk printable" style={{ width: 219 }}>
          <div className="tk-name">{businessName}</div>
          <div className="tk-sub">Corte de caja · {session.device}</div>
          <div className="tk-meta"><div><span>Abrió</span><b>{session.by}</b></div><div><span>Apertura</span><b>{session.at}</b></div></div>
          <div className="tk-sum">
            <div><span>Ventas efectivo</span><span>{money(s.sales_cash)}</span></div><div><span>Ventas tarjeta</span><span>{money(s.sales_card)}</span></div>
            <div><span>Ventas transferencia</span><span>{money(s.sales_transfer)}</span></div><div><span>Abonos efectivo</span><span>{money(s.abonos_cash)}</span></div>
            <div><span>Fondo</span><span>{money(s.opening)}</span></div><div><span>Entradas</span><span>{money(s.cash_in)}</span></div><div><span>Retiros</span><span>-{money(s.cash_out)}</span></div>{Number(s.refunds_cash ?? 0) > 0 ? <div><span>Devoluciones</span><span>-{money(s.refunds_cash)}</span></div> : null}
          </div>
          <div className="tk-total"><span>ESPERADO</span><b>{money(s.expected)}</b></div>
          <div className="tk-pay"><div><span>Contado</span><span>{money(counted || 0)}</span></div><div><span>Diferencia</span><span>{centsMoney(diff ?? 0)}</span></div></div>
        </div>
      </div>
      {mv ? (
        <Sheet title="Entrada o retiro" onClose={() => setMv(false)} top={220}>
          <Seg value={mvType} options={[['out', 'Retiro'], ['in', 'Entrada']]} onChange={setMvType} />
          <div style={{ height: 12 }} />
          <Field label="Monto"><div className="money"><input className="inp" inputMode="decimal" value={mvAmt} onChange={(e) => /^\d*\.?\d{0,2}$/.test(e.target.value) && setMvAmt(e.target.value)} /></div></Field>
          <Field label="Motivo"><input className="inp" value={mvReason} onChange={(e) => setMvReason(e.target.value)} placeholder="Ej. Pago a proveedor" maxLength={120} /></Field>
          <button className="btn" disabled={busy} onClick={async () => { if (await run(cashMovementAction(session.id, mvType, mvAmt, mvReason), 'Movimiento registrado')) { setMv(false); setMvAmt(''); setMvReason('') } }}>Guardar</button>
        </Sheet>
      ) : null}
    </>
  )
}

interface LogRow { kind: string; id?: string; folio?: number; at: string; label: string; amount: number | string; methods: string | null; status?: string }
const KIND: Record<string, [string, string, number]> = {
  sale: ['receipt', 'Venta', 1], exchange_sale: ['swap', 'Venta por cambio', 1], return: ['undo', 'Devolución', -1], exchange: ['swap', 'Cambio', -1],
  cash_in: ['plus', 'Entrada', 1], cash_out: ['minus', 'Retiro', -1],
}
const MLBL: Record<string, string> = { cash: 'Efectivo', card: 'Tarjeta', transfer: 'Transferencia' }
function LogItem({ m }: { m: LogRow }) {
  const [icon, label, sign] = KIND[m.kind] ?? ['receipt', m.kind, 1]
  const amt = Number(m.amount)
  const cancelled = m.status === 'cancelled'
  const methods = (m.methods ?? '').split(',').filter(Boolean).map((x) => MLBL[x] ?? x).join(' + ')
  const title = m.folio ? `${label} V-${String(m.folio).padStart(4, '0')}` : label
  const body = (
    <>
      <span className={`cx-ic ${sign < 0 ? 'out' : ''}`}><Icon name={icon} size={16} /></span>
      <span className="cx-n"><b>{title}</b><small>{[new Date(m.at).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' }), m.label, methods, cancelled ? 'Cancelada' : ''].filter(Boolean).join(' · ')}</small></span>
      <b className={`cx-a ${cancelled ? 'x' : sign < 0 && amt > 0 ? 'out' : ''}`}>{amt > 0 ? `${sign < 0 ? '−' : '+'}${money(amt)}` : '—'}</b>
    </>
  )
  return m.id ? <Link href={`/app/ventas/${m.id}`} className="cx-row">{body}</Link> : <div className="cx-row">{body}</div>
}
