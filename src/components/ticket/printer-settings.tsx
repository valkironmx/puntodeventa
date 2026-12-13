'use client'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { saveTicketAction } from '@/app/actions/business'
import { Icon } from '@/components/icons'
import { Seg, SwRow, useAction, useToast } from '@/components/ui'
import { Ticket, type TicketSettings } from './ticket'
import { canBluetooth, listDevices, normMac, printTest, savePrinter, savedPrinter, type BtDevice, type BtPrinter } from '@/lib/printer'
import { SAMPLE } from './ticket-designer'

type T = { settings: TicketSettings & { auto_print: boolean; open_cash_drawer: boolean }; business: { name: string; logo: string | null }; qrUrl: string; qrLabel: string; taxRate: number }

export function PrinterSettings({ t, cashier, device }: { t: T; cashier: string; device: string }) {
  const [s, setS] = useState(t.settings)
  const [web, setWeb] = useState(false)
  const { run } = useAction()
  useEffect(() => { try { setWeb(localStorage.getItem('impresion-web') === '1') } catch { /* */ } }, [])
  const save = (patch: Partial<T['settings']>) => { setS((x) => ({ ...x, ...patch })); run(saveTicketAction(patch as Parameters<typeof saveTicketAction>[0])) }
  return (
    <>
      <div className="box">
        <div className="prn"><span className="qi"><Icon name="printer" /></span><div><b>Impresora de este equipo</b><small>Navegador · impresoras USB instaladas</small></div></div>
        <div className="hint">En la web se imprime con el cuadro de impresión del navegador a {s.paper_width} mm. Elige tu impresora térmica y “sin márgenes”.</div>
      </div>
      <BluetoothBox paper={s.paper_width} />
      <div className="sec">Ancho de papel</div>
      <Seg value={String(s.paper_width)} options={[['58', '58 mm'], ['80', '80 mm']]} onChange={(v) => save({ paper_width: Number(v) })} />
      <div className="box" style={{ marginTop: 14 }}>
        <SwRow title="Imprimir automático al registrar venta" on={s.auto_print} onChange={(v) => save({ auto_print: v })} />
        <SwRow title="Imprimir desde este navegador" hint="Abre el cuadro de impresión en este equipo al cobrar." on={web} onChange={(v) => { setWeb(v); try { localStorage.setItem('impresion-web', v ? '1' : '0') } catch { /* */ } }} />
        <SwRow title="Logo en el ticket" hint="Se imprime en blanco y negro." on={s.show_logo} onChange={(v) => save({ show_logo: v })} />
        <SwRow title="Abrir cajón de dinero" hint="Comando ESC p (app móvil)." on={s.open_cash_drawer} onChange={(v) => save({ open_cash_drawer: v })} />
      </div>
      <button className="btn" onClick={() => window.print()}><Icon name="printer" /> Imprimir prueba</button>
      <div className="sec">Vista previa <Link href="/app/ticket" className="lk">Editar diseño</Link></div>
      <div className="qrbox" style={{ padding: '18px 8px' }}>
        <Ticket s={s} sale={SAMPLE} business={t.business} cashier={cashier} device={device} qrUrl={t.qrUrl} qrLabel={t.qrLabel} taxRate={t.taxRate} printable />
      </div>
    </>
  )
}

/** Impresora térmica Bluetooth de este teléfono (app Android) */
function BluetoothBox({ paper }: { paper: number }) {
  const toast = useToast()
  const [ok, setOk] = useState(false)
  const [pr, setPr] = useState<BtPrinter | null>(null)
  const [devs, setDevs] = useState<BtDevice[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [left, setLeft] = useState(0)
  const [mac, setMac] = useState('')
  useEffect(() => { setOk(canBluetooth()); setPr(savedPrinter()) }, [])
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft(left - 1), 1000); return () => clearTimeout(t) }, [left])
  const pick = async (d: BtDevice) => {
    const p: BtPrinter = { name: d.name === d.address ? `Impresora ${d.address.slice(-5)}` : d.name, address: d.address, width: paper === 80 ? 80 : 58, auto: true, ascii: false, ble: !!d.ble && !d.paired }
    upd(p); setDevs(null); await test(p)
  }
  const upd = (p: BtPrinter | null) => { setPr(p); savePrinter(p) }
  const search = async () => {
    setBusy(true); setLeft(15)
    try { setDevs(await listDevices(15)) } catch (e) { toast(e instanceof Error ? e.message : 'No se pudo buscar', true) }
    setBusy(false); setLeft(0)
  }
  const test = async (p: BtPrinter) => {
    setBusy(true)
    try { await printTest(p); toast('Listo, revisa el ticket de prueba') } catch (e) { toast(e instanceof Error ? e.message : 'No se pudo imprimir', true) }
    setBusy(false)
  }
  if (!ok) {
    return (
      <div className="box">
        <div className="prn"><span className="qi"><Icon name="bt" /></span><div><b>Impresora Bluetooth</b><small style={{ color: 'var(--mut)' }}>Se usa desde la app Android</small></div></div>
        <div className="hint">Instala la app en el teléfono o tableta, vincula la impresora en Ajustes › Bluetooth y elígela aquí mismo dentro de la app.</div>
      </div>
    )
  }
  return (
    <div className="box">
      <div className="prn"><span className="qi"><Icon name="bt" /></span><div><b>Impresora Bluetooth</b>
        <small style={{ color: pr ? '#1B7F3B' : 'var(--mut)' }}>{pr ? `Conectada a ${pr.name}` : 'Sin impresora elegida'}</small></div></div>
      {pr ? (
        <>
          <SwRow title="Imprimir al cobrar" hint="El ticket sale en cuanto registras la venta." on={pr.auto} onChange={(v) => upd({ ...pr, auto: v })} />
          <div className="sec" style={{ marginTop: 6 }}>Papel de la impresora</div>
          <Seg value={String(pr.width)} options={[['58', '58 mm'], ['80', '80 mm']]} onChange={(v) => upd({ ...pr, width: Number(v) as 58 | 80 })} />
          <SwRow title="Imprimir sin acentos" hint="Actívalo si salen signos raros en lugar de á, é, ñ." on={pr.ascii} onChange={(v) => upd({ ...pr, ascii: v })} />
          <div className="rowbtn" style={{ marginTop: 10 }}>
            <button className="btn sm" disabled={busy} onClick={() => test(pr)}><Icon name="printer" size={16} /> Imprimir prueba</button>
            <button className="btn ghost sm" disabled={busy} onClick={search}><Icon name="refresh" size={16} /> Cambiar</button>
            <button className="btn ghost sm" onClick={() => { upd(null); setDevs(null) }}>Quitar</button>
          </div>
        </>
      ) : (
        <>
          <div className="hint">1. Enciende la impresora y déjala cerca del teléfono. 2. Activa el Bluetooth. 3. Toca “Buscar impresoras” (tarda unos segundos). No hace falta vincularla en Ajustes.</div>
          <button className="btn sm" style={{ marginTop: 10 }} disabled={busy} onClick={search}><Icon name="bt" size={16} /> {busy && left > 0 ? `Buscando cerca… ${left} s` : busy ? 'Buscando…' : 'Buscar impresoras'}</button>
        </>
      )}
      {devs ? (
        <div className="bt-list">
          {devs.length === 0 ? <div className="hint">No se encontró nada cerca. Revisa que la impresora esté encendida y que no esté conectada a otro teléfono o a su propia app.</div> : null}
          {devs.length > 0 && !devs.some((d) => d.printer) ? <div className="hint">¿No ves tu impresora? Apágala y préndela, ciérrale cualquier otra app de impresión y vuelve a buscar. Si tienes Android 11 o anterior, activa la Ubicación.</div> : null}
          {devs.map((d, k) => {
            const noName = d.name === d.address
            const first = noName && (k === 0 || devs[k - 1].name !== devs[k - 1].address)
            return (
              <div key={d.address}>
                {first ? <div className="sec" style={{ margin: '10px 0 4px' }}>Sin nombre · tu impresora puede ser uno de estos</div> : null}
                <button type="button" className={`bt-dev ${pr?.address === d.address ? 'on' : ''}`} disabled={busy} onClick={() => pick(d)}>
                  <Icon name="printer" size={18} /><span><b>{noName ? 'Equipo sin nombre' : d.name}</b>
                    <small>{[d.address, d.printer ? 'impresora' : null, d.paired ? 'vinculado' : 'cerca', d.ble && !d.paired ? 'BLE' : null].filter(Boolean).join(' · ')}</small></span>
                  {pr?.address === d.address ? <Icon name="check" size={18} /> : null}
                </button>
              </div>
            )
          })}
          <div className="hint" style={{ marginTop: 10 }}>
            <b>Para saber cuál es tu impresora:</b> apágala, deja presionado el botón de papel (FEED) y préndela. Imprime una hoja de prueba con su nombre y su dirección Bluetooth (algo como 66:22:3A:1B:0C:FF). Busca esa dirección en la lista o escríbela aquí:
          </div>
          <div className="rowbtn" style={{ marginTop: 8 }}>
            <input className="inp" value={mac} onChange={(e) => setMac(e.target.value)} placeholder="66:22:3A:1B:0C:FF" autoCapitalize="characters" style={{ flex: 1, minWidth: 0 }} />
            <button className="btn sm" disabled={busy || !normMac(mac)} onClick={() => { const a = normMac(mac)!; const hit = devs.find((d) => d.address === a); pick(hit ?? { name: `Impresora ${a.slice(-5)}`, address: a }) }}>Usar</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
