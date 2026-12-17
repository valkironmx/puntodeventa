/* eslint-disable @typescript-eslint/no-explicit-any */
'use client'
import { applyTheme, themeVars } from '@/lib/theme'
import { KeyboardDone } from '@/components/keyboard-done'
import { Component, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { PaymentHistory, PaymentSheet } from '@/components/panel/payments'
import { PreorderList, type PreorderRow } from '@/components/panel/preorder-list'
import { SaleGroups, SALE_FILTERS } from '@/components/panel/sale-row'
import { ReturnSheet } from '@/components/panel/return-sheet'
import { Pos } from '@/components/pos/pos'
import { Ticket, type TicketSale } from '@/components/ticket/ticket'
import { AppBar, DrawerProvider, Field, FilterMenu, NotifCtx, Sheet, ToastProvider, useAction, useToast } from '@/components/ui'
import { exportJpg } from '@/lib/export-image'
import { printNodeBt, savedPrinter } from '@/lib/printer'
import { fmtDateTime, folio, initials, qtyLabel, storageUrl } from '@/lib/format'
import { matches } from '@/lib/search'
import { QUOTE_FILTERS } from '@/lib/quote-status'
import * as V from '@/sections/views'
import { money } from '@/lib/money'
import { convertQuoteAction } from './actions-sales'
import { getRoute, getRouteKey, go, subscribeRoute } from './router'
import { discard, getState, lastResults, login, logout, PENDING_OTHER, pinLogin, subscribe, sync } from './store'

// Las páginas traen fotos como "/storage/…": aquí se cambian por la copia guardada en el teléfono (o la del servidor)
function withPhotos<T>(v: T): T {
  if (typeof v === 'string') return (/^\/storage\//.test(v) ? storageUrl(v.slice(9)) ?? v : v) as T
  if (!v || typeof v !== 'object') return v
  return (Array.isArray(v) ? v.map(withPhotos) : Object.fromEntries(Object.entries(v as object).map(([k, x]) => [k, withPhotos(x)]))) as T
}

// Si entró un empleado con PIN, las pantallas se ven con su nombre y sus permisos
function useStore() {
  const s = useSyncExternalStore(subscribe, getState)
  return useMemo(() => (s.actor && s.snap ? { ...s, snap: { ...s.snap, user: { id: s.actor.id, name: s.actor.name, role: s.actor.role }, canQuote: s.actor.role !== 'cashier' } } : s), [s])
}
const useRoute = () => { useSyncExternalStore(subscribeRoute, getRouteKey); return getRoute() }

export function App() {
  return <ToastProvider><ToastBridge /><Root /></ToastProvider>
}
function ToastBridge() {
  const toast = useToast()
  useEffect(() => { const f = (e: Event) => { const d = (e as CustomEvent).detail; toast(d.msg, d.bad) }; window.addEventListener('app-toast', f); return () => window.removeEventListener('app-toast', f) }, [toast])
  return null
}

function Root() {
  const s = useStore()
  if (!s.ready) return <div className="m-splash"><Icon name="bag" size={40} /></div>
  if (!s.token || !s.snap || s.authError || s.locked) return <Login />
  return <Shell key={s.actor?.id ?? 'cuenta'} />
}

/* ---------- Inicio de sesión (la única vez que se necesita internet) ---------- */
const SIGNUP_URL = 'https://ventasvalkirion.vercel.app/registro'
function Login() {
  const s = useStore()
  const [email, setEmail] = useState('')
  const [pass, setPass] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [signup, setSignup] = useState(false)
  const staff: { id: string; name: string; role: string }[] = s.locked && !s.authError ? s.snap?.staffPins ?? [] : []
  const [who, setWho] = useState<{ id: string; name: string } | null>(null)
  const [pin, setPin] = useState('')
  const [pinErr, setPinErr] = useState<string | null>(null)
  const closePin = () => { setWho(null); setPin(''); setPinErr(null) }
  const typePin = async (d: string) => {
    if (!who || pin.length >= 4) return
    const next = pin + d
    setPin(next); setPinErr(null)
    if (next.length < 4) return
    const error = await pinLogin(who.id, next)
    if (error) { setPinErr(error); setPin('') } else go('/app/pos')
  }
  const [pendingOther, setPendingOther] = useState(0)
  const submit = async (discard = false) => {
    setBusy(true); setErr(null)
    const r = await login(s.server, email, pass, { discard })
    if (r?.startsWith(PENDING_OTHER)) { setPendingOther(Number(r.slice(PENDING_OTHER.length)) || 1); setErr(null) } else { setPendingOther(0); setErr(r) }
    setBusy(false)
  }
  return (
    <div className="m-login">
      <div className="m-login-card">
        <div className="m-logo"><Icon name="pos" size={28} /></div>
        <h1>Hola de nuevo</h1>
        <p className="mut">{staff.length ? 'Entra con tu correo o toca tu nombre.' : 'Entra con tu correo.'}</p>
        {staff.length ? (
          <div className="m-staff">
            {staff.map((e) => <button type="button" key={e.id} onClick={() => setWho(e)}><span>{initials(e.name)}</span>{e.name}</button>)}
          </div>
        ) : null}
        {s.authError && !err ? <div className="err">{(s.authMsg ?? 'Tu sesión terminó').replace(/\.?$/, '.')} Entra con una cuenta activa; lo pendiente no se pierde.</div> : null}
        <form onSubmit={(e) => { e.preventDefault(); void submit(false) }}>
          <Field label="Correo"><input className="inp" type="email" autoComplete="username" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Contraseña">
            <div className="m-pass">
              <input className="inp" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={pass} onChange={(e) => setPass(e.target.value)} />
              <button type="button" aria-label={show ? 'Ocultar contraseña' : 'Ver contraseña'} onClick={() => setShow(!show)}><Icon name={show ? 'eyeOff' : 'eye'} size={18} /></button>
            </div>
          </Field>
          {err ? <div className="err">{err}</div> : null}
          {pendingOther ? (
            <div className="err">
              En este teléfono hay {pendingOther} movimiento{pendingOther === 1 ? '' : 's'} de otra cuenta que no se {pendingOther === 1 ? 'ha' : 'han'} podido subir. Puedes entrar con esa cuenta para subirlos, o entrar con esta y descartarlos.
              <button type="button" className="btn ghost sm" style={{ marginTop: 8, width: '100%' }} disabled={busy}
                onClick={() => { if (confirm(`Se descartarán ${pendingOther} movimiento(s) de la otra cuenta que no se subieron. ¿Entrar de todos modos?`)) void submit(true) }}>Entrar y descartar lo pendiente</button>
            </div>
          ) : null}
          <button className="btn" disabled={busy || !email || !pass}>{busy ? (s.loginStep ?? 'Entrando…') : 'Entrar'}</button>
        </form>
        {s.locked ? null : (
          <>
            <div className="m-or"><span>¿Aún no tienes cuenta?</span></div>
            <button type="button" className="btn ghost m-signup" onClick={() => setSignup(true)}>Crear cuenta</button>
          </>
        )}
      </div>
      {who ? (
        <div className="m-sheet-bg" onClick={closePin}>
          <div className="m-sheet" onClick={(e) => e.stopPropagation()}>
            <b>Hola, {who.name}</b>
            <p>Escribe tu PIN.</p>
            <div className="pin-dots">{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
            {pinErr ? <div className="err">{pinErr}</div> : null}
            <div className="numpad">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button type="button" key={d} onClick={() => void typePin(d)}>{d}</button>)}
              <button type="button" onClick={closePin} aria-label="Cerrar"><Icon name="x" size={18} /></button>
              <button type="button" onClick={() => void typePin('0')}>0</button>
              <button type="button" onClick={() => setPin(pin.slice(0, -1))} aria-label="Borrar"><Icon name="back" size={18} /></button>
            </div>
          </div>
        </div>
      ) : null}
      {signup ? (
        <div className="m-sheet-bg" onClick={() => setSignup(false)}>
          <div className="m-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="m-sheet-ic"><Icon name="store" size={26} /></div>
            <b>Crea tu cuenta en la web</b>
            <p>Registra tu negocio en nuestra página y luego entra aquí con tu correo.</p>
            <div className="m-soon">Muy pronto</div>
            <a className="btn" href={SIGNUP_URL} target="_blank" rel="noreferrer" aria-disabled="true" onClick={(e) => e.preventDefault()}>Ir a la página</a>
            <button type="button" className="m-link" onClick={() => setSignup(false)}>Cerrar</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}

/* ---------- Menú y pantallas ---------- */
const ROLE_LABEL: Record<string, string> = { owner: 'Dueño', admin: 'Administrador', cashier: 'Cajero', super: 'Super Admin' }
function Shell() {
  const s = useStore()
  const route = useRoute()
  const snap = s.snap
  const cashier = snap.user.role === 'cashier'
  const pending = s.outbox.length
  const failed = Object.keys(s.failed).length
  const orders = (snap.pages?.['pedidos-web:pending'] as any)?.pending ?? 0
  const appts = (snap.pages?.home as any)?.pending ?? 0
  const unread = snap.unread ?? 0
  const item = (close: () => void, href: string, icon: string, label: string, badge?: ReactNode, also: string[] = []) => (
    <a href={href} title={label} className={`ditem ${route.path === href || (href !== '/app' && route.path.startsWith(`${href}/`)) || also.some((a) => route.path.startsWith(a)) ? 'on' : ''}`} onClick={(e) => { e.preventDefault(); close(); go(href) }}>
      <Icon name={icon} size={19} /> {label} {badge}
    </a>
  )
  const bd = (n: number) => (n ? <span className="bd">{n}</span> : null)
  const logo = storageUrl(snap.business.logo)
  // Pantallas principales: muestran el menú; las demás, "Regresar"
  // Solo las pantallas principales van sin "Regresar"; las secciones del negocio (catálogo, empleados, ticket…) muestran menú y regresar
  const isTab = ['/', '/app', '/app/pos', '/app/pedidos', '/app/ventas', '/app/cotizaciones', '/app/corte', '/app/citas'].includes(route.path)
  const rkey = getRouteKey()
  const accent = snap.business.accent
  useEffect(() => applyTheme(accent), [accent])
  return (
    <div className={`screen panel wide m-app ${isTab ? 'at-tab' : ''}`} style={themeVars(snap.business.accent) as React.CSSProperties}>
      <KeyboardDone />
      <NotifCtx.Provider value={{ count: unread, clear: () => {} }}>
      <DrawerProvider drawer={(close, more) => (
        <>
          <div className="dh">
            <div className="logo sm" style={logo ? { background: `#fff url(${logo}) center/cover` } : undefined}>{logo ? '' : initials(snap.business.name)}</div>
            <div style={{ minWidth: 0 }}><b>{snap.business.name}</b><small>{snap.user.name} · {ROLE_LABEL[snap.user.role] ?? ''}</small></div>
            <button className="ibtn sm" onClick={close} aria-label="Cerrar menú"><Icon name="x" size={16} /></button>
          </div>
          <div className="dscroll">
            {cashier ? (
              <>
                {item(close, '/app/pos', 'pos', 'Vender')}
                {item(close, '/app/pedidos', 'bag', 'Pedidos', bd(orders))}
                {snap.booking ? item(close, '/app/citas', 'calendar', 'Mis citas', bd(appts)) : null}
                {item(close, '/app/notificaciones', 'bell', 'Avisos', bd(unread))}
                {item(close, '/app/cuenta', 'user', 'Mi cuenta')}
              </>
            ) : (
              <>
                {item(close, '/app', 'grid', 'Inicio')}
                {item(close, '/app/pos', 'pos', 'Vender')}
                {item(close, '/app/pedidos', 'bag', 'Pedidos', bd(orders))}
                {item(close, '/app/ventas', 'receipt', 'Ventas')}
                {item(close, '/app/cotizaciones', 'doc', 'Cotizaciones')}
                {item(close, '/app/corte', 'cash', 'Caja')}
                {snap.booking ? item(close, '/app/citas', 'calendar', 'Citas', bd(appts)) : null}
                <button type="button" className="ditem d-more" onClick={more} title="Más opciones"><Icon name="menu" size={19} /> Más</button>
                <div className="dgrp">Catálogo</div>
                {item(close, '/app/catalogo', 'tag', snap.business.catalogWord)}
                {item(close, '/app/categorias', 'list', 'Categorías')}
                {item(close, '/app/promociones', 'tag', 'Promociones')}
                <div className="dgrp">Mi negocio</div>
                {item(close, '/app/personalizar', 'palette', 'Personalizar')}
                {item(close, '/app/qr', 'qr', 'Código QR')}
                {item(close, '/app/ticket', 'receipt', 'Diseño del ticket')}
                {item(close, '/app/impresora', 'printer', 'Impresora')}
                {item(close, '/app/empleados', 'users', 'Empleados')}
                <div className="dgrp">Configuración</div>
                {item(close, '/app/notificaciones', 'bell', 'Avisos', bd(unread))}
                {item(close, '/app/ajustes', 'settings', 'Ajustes')}
                {item(close, '/app/cuenta', 'user', 'Mi cuenta')}
              </>
            )}
          </div>
          <div className="dfoot m-dfoot">
            <a href="/app/sync" className={`ditem ${route.path === '/app/sync' ? 'on' : ''}`} onClick={(e) => { e.preventDefault(); close(); go('/app/sync') }}><Icon name="refresh" size={18} /> Respaldo{!s.online ? <span className="d-off">sin conexión</span> : null} {bd(pending)}</a>
            <button className="ditem" style={{ background: 'none', border: 0 }} onClick={() => { close(); void logout() }}><Icon name="logout" size={18} /> Salir</button>
          </div>
        </>
      )}>
        {/* Solo se avisa si algo no se pudo subir; "sin conexión" se ve en el menú, junto a Respaldo */}
        {failed ? (
          <button type="button" className="m-strip bad" onClick={() => go('/app/sync')}>
            <Icon name="x" size={13} /> {failed} movimiento(s) no se pudieron subir · Revisar
          </button>
        ) : null}
        <div className="m-view">
          <View key={rkey} path={route.path} query={route.query} />
        </div>
      </DrawerProvider>
      </NotifCtx.Provider>
    </div>
  )
}


/** "Más": todo lo que no es vender, en una sola lista. */
function MoreView() {
  const s = useStore()
  const snap = s.snap
  const cashier = snap.user.role === 'cashier'
  const pending = s.outbox.length
  const appts = (snap.pages?.home as any)?.pending ?? 0
  const logo = storageUrl(snap.business.logo)
  const row = (href: string, icon: string, title: string, sub: string, n = 0) => (
    <a href={href} className="lrow" style={{ padding: 12 }} key={href} onClick={(e) => { e.preventDefault(); go(href) }}>
      <span className="av"><Icon name={icon} size={19} /></span>
      <div className="li"><b>{title}</b><div className="meta">{sub}</div></div>
      {n ? <span className="bd">{n}</span> : null}<Icon name="chevR" size={18} />
    </a>
  )
  return (
    <>
      <AppBar>
        <div className="abiz">
          <div className="logo sm" style={logo ? { background: `#fff url(${logo}) center/cover` } : undefined}>{logo ? '' : initials(snap.business.name)}</div>
          <div style={{ minWidth: 0 }}><b>{snap.business.name}</b><small>{snap.user.name} · {ROLE_LABEL[snap.user.role] ?? ''}</small></div>
        </div>
      </AppBar>
      <div className="scroll pad narrow">
        {cashier ? (
          <>
            {snap.booking ? row('/app/citas', 'calendar', 'Mis citas', 'Tu agenda del día', appts) : null}
            {row('/app/cuenta', 'user', 'Mi cuenta', 'Tu correo y contraseña')}
          </>
        ) : (
          <>
            {row('/app/cotizaciones', 'doc', 'Cotizaciones', 'Presupuestos para tus clientes')}
            {row('/app/corte', 'cash', 'Corte de caja', 'Efectivo del turno y cierre')}
            {snap.booking ? row('/app/citas', 'calendar', 'Citas', 'Agenda y solicitudes', appts) : null}
            {row('/app/catalogo', 'tag', snap.business.catalogWord, 'Productos, precios y existencias')}
            {row('/app/negocio', 'store', 'Mi negocio', 'Página, ticket, impresora y empleados')}
            {row('/app/ajustes', 'settings', 'Ajustes', 'Impuestos y funciones')}
          </>
        )}
        <div className="sec">Este dispositivo</div>
        {row('/app/sync', 'refresh', 'Respaldo', pending ? `${pending} movimiento(s) por subir` : 'Todo está respaldado', pending)}
        <button type="button" className="lrow m-out" style={{ padding: 12 }} onClick={() => void logout()}>
          <span className="av"><Icon name="logout" size={19} /></span>
          <div className="li"><b>Salir</b><div className="meta">Cambiar de persona; nada se borra</div></div>
        </button>
      </div>
    </>
  )
}

/** Si una pantalla falla (por ejemplo, datos guardados de una versión anterior), muestra cómo actualizar en lugar de quedar en blanco */
class ViewGuard extends Component<{ title: string; back?: string; children: ReactNode }, { err: boolean }> {
  state = { err: false }
  static getDerivedStateFromError() { return { err: true } }
  componentDidCatch(e: unknown) { console.error(e) }
  render() {
    if (!this.state.err) return this.props.children
    return (
      <>
        <AppBar back={this.props.back} title={this.props.title} />
        <div className="scroll pad narrow">
          <div className="cart-empty" style={{ paddingTop: 50 }}>
            <span><Icon name="refresh" size={26} /></span><b>Hay que actualizar la información del teléfono</b>
            <small>Esta pantalla tiene cambios nuevos. Sincroniza con conexión para verla.</small>
            <button className="btn sm" style={{ marginTop: 14, width: 'auto', padding: '0 18px' }} onClick={async () => { await sync(); this.setState({ err: false }) }}>Sincronizar ahora</button>
          </div>
        </div>
      </>
    )
  }
}

function NoData({ title, back }: { title: string; back?: string }) {
  return (
    <>
      <AppBar back={back} title={title} />
      <div className="scroll pad narrow">
        <div className="cart-empty" style={{ paddingTop: 50 }}>
          <span><Icon name="refresh" size={26} /></span><b>Esta información aún no está en el teléfono</b>
          <small>Se descarga en la próxima sincronización con conexión.</small>
          <button className="btn sm" style={{ marginTop: 14, width: 'auto', padding: '0 18px' }} onClick={() => void sync()}>Sincronizar ahora</button>
        </div>
      </div>
    </>
  )
}

function View({ path, query }: { path: string; query: URLSearchParams }) {
  const snap = useStore().snap
  const pg = (snap.pages ?? {}) as Record<string, any>
  const manager = snap.user.role !== 'cashier'
  const show = (data: any, el: (d: any) => ReactNode, title: string, back = '/app') => (data ? <ViewGuard key={title} title={title} back={back}>{el(withPhotos(data))}</ViewGuard> : <NoData title={title} back={back} />)
  const seg = (base: string) => decodeURIComponent(path.slice(base.length))
  if (path === '/app/pos') return <PosView />
  if (path === '/app/sync') return <SyncView />
  if (path === '/app/pedidos') return query.get('t') === 'web' ? <WebOrdersView f={query.get('f') ?? 'pending'} /> : <PedidosView filter={query.get('f') ?? 'hoy'} />
  if (path === '/app/notificaciones') return show(pg.notificaciones, (d) => <V.NotificationsView {...d} />, 'Notificaciones')
  if (path === '/app/cuenta') return show(pg.cuenta, (d) => <V.AccountView {...d} />, 'Mi cuenta')
  if (path === '/app/citas') {
    const d = query.get('d')
    const key = d && pg[`citas:${d}`] ? `citas:${d}` : Object.keys(pg).find((k) => k.startsWith('citas:') && pg[k].day === pg[k].today)
    return show(key ? pg[key] : null, (x) => <V.AppointmentsView {...x} />, 'Citas')
  }
  if (path === '/app/citas/nueva') return show(pg['cita-nueva'], (x) => <V.NewAppointmentView {...x} day={query.get('d') ?? undefined} />, 'Nueva cita', '/app/citas')
  if (path === '/app/citas/ajustes') return show(pg['citas-ajustes'], (x) => <V.BookingSettingsView {...x} />, 'Configurar agenda', '/app/citas')
  if (path.startsWith('/app/citas/')) return show(pg[`cita:${seg('/app/citas/')}`], (x) => <V.AppointmentView {...x} />, 'Detalle de cita', '/app/citas')
  if (path === '/app') return manager ? show(pg.home, (d) => <V.HomeView {...d} />, 'Inicio') : <MoreView />
  if (path === '/') return <PosView />
  if (!manager) return <NoData title="Sin acceso" back="/app/pos" />
  if (path === '/app/corte') return show(pg.corte, (d) => <V.CashCutView {...d} />, 'Corte de caja')
  if (path === '/app/catalogo') return show(pg.catalogo, (d) => <V.CatalogView {...d} />, snap.business.catalogWord)
  if (path.startsWith('/app/catalogo/')) return show(pg[`producto:${seg('/app/catalogo/')}`], (d) => <V.ProductView {...d} />, snap.business.catalogWord, '/app/catalogo')
  if (path === '/app/categorias') return show(pg.categorias, (d) => <V.CategoriesView {...d} />, 'Categorías', '/app/catalogo')
  if (path === '/app/promociones') {
    // Productos para elegir en 2x1 y combos: se completan con los del punto de venta (fotos y categorías, y por si el servidor no los manda)
    const pos: any[] = snap.pos?.products ?? []
    const fromPos = (p: any) => ({ id: p.id, name: p.name, price: String(p.sale_price ?? p.price), unit: p.sale_unit, emoji: p.emoji ?? null, img: p.images?.[0] ?? null, cat: p.category_id ?? null })
    const merge = (d: any) => {
      const base: any[] = d.dealProducts?.length ? d.dealProducts : pos.map(fromPos)
      const extra = pos.filter((p) => !base.some((b) => b.id === p.id)).map(fromPos)
      return { ...d, dealProducts: [...base.map((b) => { const p = pos.find((x) => x.id === b.id); return p ? { ...fromPos(p), ...b, img: b.img ?? p.images?.[0] ?? null, cat: b.cat ?? p.category_id ?? null } : b }), ...extra],
        dealCats: d.dealCats?.length ? d.dealCats : snap.pos?.cats ?? [] }
    }
    return show(pg.promociones, (d) => <V.PromotionsView {...merge(d)} />, 'Promociones')
  }
  if (path === '/app/personalizar') return show(pg.personalizar, (d) => <V.CustomizeView {...d} />, 'Personalizar')
  if (path === '/app/qr') return show(pg.qr, (d) => <V.QrView {...d} />, 'Mi código QR')
  if (path === '/app/ticket') return show(pg.ticket, (d) => <V.TicketView {...d} />, 'Diseño del ticket')
  if (path === '/app/impresora') return show(pg.ticket, (d) => <V.PrinterView {...d} />, 'Impresora')
  if (path === '/app/empleados') return show(pg.empleados, (d) => <V.StaffView {...d} />, 'Empleados')
  if (path === '/app/negocio') return <V.BusinessHubView />
  if (path === '/app/ajustes') return show(pg.ajustes, (d) => <V.SettingsView {...d} />, 'Ajustes')
  if (path === '/app/ajustes/impuestos') return show(pg.ajustes, (d) => <V.TaxView {...d} />, 'Impuestos', '/app/ajustes')
  if (path === '/app/ajustes/campos') return show(pg.ajustes, (d) => <V.FieldsView {...d} />, 'Campos personalizados', '/app/ajustes')
  if (path === '/app/ventas') return <VentasView filter={query.get('f') ?? 'hoy'} />
  if (path.startsWith('/app/ventas/')) {
    const id = seg('/app/ventas/')
    return pg[`venta:${id}`] ? <V.SaleView {...pg[`venta:${id}`]} products={snap.pos?.products ?? []} /> : <VentaDetail id={id} />
  }
  if (path === '/app/cotizaciones') {
    const f = query.get('f') ?? 'todas'
    const data = pg[`cotizaciones:${f}`]
    const locals = f === 'todas' || f === 'pending' ? (snap.quotes ?? []).filter((q: any) => q.pending).map((q: any) => ({ id: q.id, folio: q.folio ?? 0, client: q.client, status: 'local', total: q.total, expires: '' })) : []
    return show(data, (d) => <V.QuotesView {...d} rows={[...locals, ...d.rows.filter((r: any) => !locals.some((l: any) => l.id === r.id))]} filters={QUOTE_FILTERS} />, 'Cotizaciones')
  }
  if (path === '/app/cotizaciones/nueva') return show(pg['cotizacion-productos'], (d) => <V.NewQuoteView {...d} />, 'Nueva cotización', '/app/cotizaciones')
  if (path.startsWith('/app/cotizaciones/')) {
    const id = seg('/app/cotizaciones/')
    if (id.startsWith('local:')) return <CotizacionDetail id={id} />
    const q = pg[`cotizacion:${id}`]
    if (q && query.get('editar') && q.editable) return <V.QuoteEditView {...q} products={pg['cotizacion-productos']?.products ?? []} />
    return show(q, (d) => <V.QuoteView {...d} />, 'Cotización', '/app/cotizaciones')
  }
  return <NoData title="Sección" />
}

function WebOrdersView({ f }: { f: string }) {
  const snap = useStore().snap
  const d = snap.pages?.['pedidos-web:all'] ?? snap.pages?.[`pedidos-web:${f}`]
  return (
    <>
      <AppBar back={snap.user.role === 'cashier' ? '/app/pos' : '/app'} title="Pedidos" />
      <div className="scroll pad">
        {snap.business.mode !== 'service' ? <PedidosTabs tab="web" pending={(snap.pages?.['pedidos-web:pending'] as any)?.pending ?? 0} /> : null}
        {d ? <V.WebOrdersBody {...d} f={f} /> : <div className="empty">Se descarga al tener conexión.</div>}
      </div>
    </>
  )
}

function PedidosTabs({ tab, pending }: { tab: 'pos' | 'web'; pending: number }) {
  return (
    <div className="pos-mode ped-tabs" role="tablist" aria-label="Tipo de pedido">
      <a role="tab" aria-selected={tab === 'pos'} className={tab === 'pos' ? 'on' : ''} href="/app/pedidos?t=pos" onClick={(e) => { e.preventDefault(); go('/app/pedidos?t=pos', true) }}>Punto de venta</a>
      <a role="tab" aria-selected={tab === 'web'} className={tab === 'web' ? 'on' : ''} href="/app/pedidos?t=web" onClick={(e) => { e.preventDefault(); go('/app/pedidos?t=web', true) }}>En línea{pending ? <i className="ped-n">{pending}</i> : null}</a>
    </div>
  )
}

function PosView() {
  const snap = useStore().snap
  const p = snap.pos
  const ticket = useMemo(() => ({ ...snap.ticket, business: { name: snap.business.name, logo: storageUrl(snap.business.logo) } }), [snap])
  return (
    <Pos products={p.products} cats={p.cats} hasSession rate={p.rate} orderTypes={p.orderTypes} mode={p.mode} cashier={snap.user.name} device={snap.device}
      searchPh={p.searchPh} ticket={ticket} autoPrint={false} appointment={null} whatsapp={null} globalMode={p.globalMode} fieldSuggestions={p.fieldSuggestions} canQuote={snap.canQuote}
      draftKey={`pos-draft:${snap.business.id}:${snap.user.id ?? snap.user.name}`} deals={p.deals ?? []} />
  )
}

function PedidosView({ filter }: { filter: string }) {
  const snap = useStore().snap
  const all: PreorderRow[] = snap.preorders ?? []
  return (
    <>
      <AppBar back={snap.user.role === 'cashier' ? '/app/pos' : '/app'} title="Pedidos"
        right={<button className="ibtn acc" onClick={() => go('/app/pos')} aria-label="Nuevo pedido"><Icon name="plus" /></button>} />
      <div className="scroll pad">
        <PedidosTabs tab="pos" pending={(snap.pages?.['pedidos-web:pending'] as any)?.pending ?? 0} />
        <PreorderList rows={all} filter={filter} canManage={snap.user.role !== 'cashier'} />
      </div>
    </>
  )
}

const ST: Record<string, [string, string]> = { paid: ['pagada', 'Liquidada'], partial: ['parcial', 'Pago parcial'], pending: ['pendiente', 'Pendiente'], cancelled: ['cancelada', 'Cancelada'] }
function VentasView({ filter: raw }: { filter: string }) {
  const snap = useStore().snap
  const [q, setQ] = useState('')
  const all: any[] = snap.sales ?? []
  const F: [string, string][] = [...SALE_FILTERS, ...(all.some((s) => s.pending) ? [['subir', 'Por subir'] as [string, string]] : [])]
  const filter = F.some(([k]) => k === raw) ? raw : 'hoy'
  const today = new Date().toDateString()
  const term = q.trim().toLowerCase()
  // Folio, importe o cualquier dato: cliente, teléfono, notas, productos del ticket o quién cobró
  const rows = term
    ? all.filter((s) => matches(term, { folio: s.folio, total: s.total, texts: [s.customer, s.phone, s.notes, s.table, s.cashier, (s.items ?? []).map((i: any) => [i.title, i.opts, i.notes])] }))
    : all.filter((s) => filter === 'todas' || (filter === 'hoy' && new Date(s.date).toDateString() === today) || (filter === 'saldo' && Number(s.balance) > 0 && s.status !== 'cancelled')
      || (filter === 'devoluciones' && s.returns > 0) || (filter === 'subir' && s.pending))
  const live = rows.filter((s) => s.status !== 'cancelled')
  const sum = live.reduce((a, s) => a + Number(s.total) - Number(s.returned ?? 0), 0)
  const owed = live.reduce((a, s) => a + Number(s.balance), 0)
  return (
    <>
      <AppBar title="Ventas" />
      <div className="scroll">
        <div className="srow pad">
          <FilterMenu label={F.find(([k]) => k === filter)?.[1] ?? 'Hoy'} set={filter !== 'hoy'}
            items={F.map(([k, l]) => ({ key: k, label: l, on: filter === k && !term, onClick: () => go(`/app/ventas?f=${k}`, true) }))} />
          <label className="search">
            <Icon name="search" size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} type="search" placeholder="Folio, cliente, producto…" aria-label="Buscar venta por folio, cliente, producto, teléfono o importe" />
            {q ? <button type="button" className="ibtn sm" style={{ border: 0, boxShadow: 'none', background: 'none' }} aria-label="Limpiar búsqueda" onClick={() => setQ('')}><Icon name="x" size={14} /></button> : null}
          </label>
        </div>
        {term ? <div className="pad rt-found"><span>{rows.length ? `${rows.length} resultado${rows.length === 1 ? '' : 's'}` : 'Sin resultados'}</span></div> : null}
        <div className="pad">
          {!term && rows.length ? (
            <div className="sum-line">
              <span>{filter === 'saldo' ? 'Por cobrar' : filter === 'hoy' ? 'Vendido hoy' : 'Total'} · {live.length} {live.length === 1 ? 'venta' : 'ventas'}</span>
              <b>{money(filter === 'saldo' ? owed : sum)}</b>
            </div>
          ) : null}
          {rows.length ? (
            <SaleGroups hrefOf={(id) => `/app/ventas/${encodeURIComponent(id)}`} rows={rows.map((s) => ({ id: s.id, folio: s.folio, source: s.source, customer: s.customer, status: s.status, total: s.total, balance: s.balance, date: s.date, returned: s.returned ?? '0', returns: s.returns ?? 0, pending: !!s.pending }))} />
          ) : !term ? <div className="empty">{filter === 'hoy' ? 'Aún no hay ventas hoy.' : 'No hay ventas aquí.'}</div> : null}
        </div>
      </div>
    </>
  )
}

function VentaDetail({ id }: { id: string }) {
  const st = useStore()
  const snap = st.snap
  const toast = useToast()
  const [pay, setPay] = useState(false)
  const [ret, setRet] = useState(false)
  const [view, setView] = useState(false)
  const [printing, setPrinting] = useState(false)
  const tk = useRef<HTMLDivElement>(null)
  const s = (snap.sales ?? []).find((x: any) => x.id === id)
  const pre = (snap.preorders ?? []).find((x: any) => x.id === id)
  // Una venta del teléfono que ya se subió cambia de número: se abre la venta ya subida
  const opId = id.startsWith('local:') ? id.slice(6) : null
  const uploaded = opId ? (lastResults[opId] as { sale_id?: string } | undefined)?.sale_id : undefined
  useEffect(() => { if (!s && !pre && uploaded) go(`/app/ventas/${uploaded}`, true) }, [s, pre, uploaded])
  if (!s && !pre) return <><AppBar back="/app/ventas" title="Venta" /><div className="scroll pad"><div className="empty">{uploaded ? 'Abriendo la venta…' : 'Esta venta ya no está en el teléfono.'}</div></div></>
  const upErr = opId ? st.failed[opId] : undefined
  const rec = s ?? { ...pre, date: pre.deliveryAt, subtotal: pre.total, tax: '0', items: pre.items.map((i: any) => ({ ...i, unit_price: '0', line_total: '0' })) }
  const pct = Number(rec.total) > 0 ? Math.min(100, Math.round((Number(rec.paid) / Number(rec.total)) * 100)) : 0
  // Devolución o cambio: dueño o administrador, en ventas ya subidas que aún tengan algo por devolver
  // Ventas aún no subidas: sus partidas se identifican por su lugar en la venta
  const retItems = s ? (s.items as any[]).map((i, idx) => ({ ...i, id: i.id ?? (s.pending ? `${s.id}:${idx}` : null) })).filter((i) => i.id).map((i) => ({ id: i.id, title: i.title, qty: String(i.qty), returned: String(i.returned ?? 0), line_total: String(i.line_total), sale_unit: i.sale_unit, opts: i.opts ?? [] })) : []
  const canReturn = !!s && s.status !== 'cancelled' && snap.user.role !== 'cashier' && retItems.some((i) => Number(i.qty) - Number(i.returned) > 0)
  const ticketSale: TicketSale = {
    folio: rec.folio, date: rec.date, items: rec.items, subtotal: rec.subtotal, tax: rec.tax, total: rec.total, payments: (rec.payments ?? []).map((p: any) => ({ method: p.method, amount: p.amount, date: p.date ?? p.at ?? null })),
    cash_received: rec.cashReceived ?? null, change: rec.change ?? null, balance: rec.balance,
    preorder: pre ? { customer: pre.customer, phone: pre.phone, deliveryAt: pre.deliveryAt, notes: pre.notes, fields: pre.fields } : null,
  }
  return (
    <>
      <AppBar back="/app/ventas" title={`Venta ${folio('V', rec.folio)}`} sub={rec.customer ?? 'Venta de mostrador'} />
      <div className="scroll pad narrow">
        {rec.pending ? (
          upErr ? (
            <div className="up-err">
              <b><Icon name="alert" size={18} /> Esta venta no se pudo subir</b>
              <span>{upErr}</span>
              <div className="rowbtn">
                <button className="btn sm" disabled={st.syncing} onClick={async () => { await sync(); toast(getState().failed[opId!] ? 'Sigue sin poder subirse' : 'Venta subida') }}><Icon name="refresh" size={15} /> {st.syncing ? 'Subiendo…' : 'Reintentar'}</button>
                <button className="btn ghost sm" onClick={() => go('/app/sync')}>Ver respaldo</button>
              </div>
            </div>
          ) : (
            <div className="vbox"><Icon name="refresh" /> {st.online ? 'Subiendo al sistema…' : 'Guardada en el teléfono. Se sube sola cuando haya conexión.'}{rec.folio ? ` El folio ${folio('V', rec.folio)} es provisional: si otro equipo usó ese número, al subirse se le da el siguiente.` : ''}</div>
          )
        ) : null}

        <div className="bal">
          <small>{rec.status === 'cancelled' ? 'Venta cancelada' : Number(rec.balance) > 0 ? 'Falta por liquidar' : 'Venta liquidada'}</small>
          <div className="big">{money(rec.balance)}</div>
          <div className="bar"><i style={{ width: `${pct}%` }} /></div>
          <div className="row2"><div>Total<b>{money(rec.total)}</b></div><div>Pagado<b>{money(rec.paid)}</b></div><div>Avance<b>{pct}%</b></div></div>
        </div>
        {rec.status !== 'cancelled' && Number(rec.balance) > 0 ? <button className="btn" onClick={() => setPay(true)}><Icon name="plus" /> Registrar pago</button> : null}
        <div className="sec">Partidas</div>
        <div className="box">
          {rec.items.map((i: any, k: number) => (
            <div className="qline" key={k}>
              <div className="n"><b>{i.title}</b><small>{[`${qtyLabel(i.qty, i.sale_unit)}${Number(i.unit_price) ? ` × ${money(i.unit_price)}` : ' · gratis por promoción'}`, ...(i.opts ?? []), i.notes].filter(Boolean).join(' · ')}</small>
                {Number(i.returned) > 0 ? <small className="ret-tag"><Icon name="undo" size={12} /> {qtyLabel(i.returned, i.sale_unit)} devuelto{Number(i.returned) === 1 ? '' : 's'}</small> : null}</div>
              {Number(i.line_total) ? <div className="r"><b>{money(i.line_total)}</b></div> : null}
            </div>
          ))}
          <div className="kv big"><span>Total</span><b>{money(rec.total)}</b></div>
        </div>
        <div className="sec">Historial de pagos</div>
        <div className="box"><PaymentHistory total={rec.total} payments={rec.payments ?? []} preorder={!!pre} /></div>
        {canReturn ? <button className="btn ghost rt-btn" onClick={() => setRet(true)}><Icon name="undo" size={18} /> Devolución o cambio</button> : null}
        {s ? (
          <button className="btn ghost" onClick={() => setView(true)}><Icon name="receipt" size={18} /> Ver ticket</button>
        ) : null}
        <div style={{ position: 'absolute', left: -9999, top: 0 }}>
          <div ref={tk} className="tk-export"><Ticket s={snap.ticket.settings} sale={ticketSale} business={{ name: snap.business.name, logo: storageUrl(snap.business.logo) }} qrUrl={snap.ticket.qrUrl} qrLabel={snap.ticket.qrLabel} taxRate={snap.ticket.taxRate} cashier={snap.user.name} device={snap.device} /></div>
        </div>
      </div>
      {pay ? <PaymentSheet saleId={rec.id} balance={rec.balance} onClose={() => setPay(false)} /> : null}
      {view && s ? (
        <Sheet title={`Ticket ${folio('V', rec.folio)}`} onClose={() => setView(false)} footer={
          <div className="rowbtn">
            {savedPrinter() ? (
              <button className="btn" disabled={printing} onClick={async () => {
                setPrinting(true)
                try { await printNodeBt(tk.current?.querySelector<HTMLElement>('.tk')); toast('Ticket enviado a la impresora') } catch (e) { toast(e instanceof Error ? e.message : 'No se pudo imprimir', true) }
                setPrinting(false)
              }}><Icon name="printer" size={17} /> {printing ? 'Imprimiendo…' : 'Reimprimir ticket'}</button>
            ) : (
              <button className="btn" onClick={() => go('/app/impresora')}><Icon name="printer" size={17} /> Elegir impresora</button>
            )}
            <button className="btn ghost" onClick={() => tk.current && exportJpg(tk.current, `ticket-${folio('V', rec.folio)}.jpg`, true).catch(() => toast('No se pudo generar la imagen', true))}><Icon name="download" size={17} /> JPG</button>
          </div>
        }>
          <div className="tk-view">
            <Ticket s={snap.ticket.settings} sale={ticketSale} business={{ name: snap.business.name, logo: storageUrl(snap.business.logo) }} qrUrl={snap.ticket.qrUrl} qrLabel={snap.ticket.qrLabel} taxRate={snap.ticket.taxRate} cashier={snap.user.name} device={snap.device} />
          </div>
        </Sheet>
      ) : null}
      {ret && s ? (
        <ReturnSheet saleId={s.id} refundable={String(Math.max(0, Number(s.paid) - Number(s.returned ?? 0)))} products={snap.pos?.products ?? []} rate={Number(snap.pos?.rate ?? 16)}
          items={retItems} onClose={() => setRet(false)} />
      ) : null}
    </>
  )
}

const QST: Record<string, [string, string]> = { pending: ['espera', 'En espera'], draft: ['espera', 'Borrador'], accepted: ['aceptada', 'Aceptada'], rejected: ['rechazada', 'Rechazada'], cancelled: ['cancelada', 'Cancelada'], expired: ['vencida', 'Vencida'], converted: ['aceptada', 'Convertida'] }
function CotizacionDetail({ id }: { id: string }) {
  const snap = useStore().snap
  const { run, busy } = useAction()
  const q = (snap.quotes ?? []).find((x: any) => x.id === id)
  if (!q) return <><AppBar back="/app/cotizaciones" title="Cotización" /><div className="scroll pad"><div className="empty">Esta cotización ya no está en el teléfono.</div></div></>
  const canConvert = !['converted', 'cancelled', 'rejected', 'expired'].includes(q.status)
  return (
    <>
      <AppBar back="/app/cotizaciones" title={folio('COT', q.folio)} sub={q.client ?? 'Sin nombre'} />
      <div className="scroll pad narrow">
        {q.pending ? <div className="vbox"><Icon name="refresh" /> Guardada en el teléfono. Se sube sola cuando haya conexión.</div> : null}
        <div className="box">
          <div className="kv"><span>Estatus</span><span className={`st ${QST[q.status]?.[0] ?? ''}`}>{QST[q.status]?.[1] ?? q.status}</span></div>
          {q.phone ? <div className="kv"><span>Teléfono</span><b>{q.phone}</b></div> : null}
          <div className="kv"><span>Fecha</span><b>{fmtDateTime(q.date)}</b></div>
        </div>
        <div className="box">
          {q.items.map((i: any, k: number) => (
            <div className="qline" key={k}><div className="n"><b>{i.title}</b><small>{qtyLabel(i.qty, i.sale_unit)} × {money(i.unit_price)}{i.description ? ` · ${i.description}` : ''}</small></div><div className="r"><b>{money(i.line_total)}</b></div></div>
          ))}
          <div className="kv"><span>Subtotal</span><b>{money(q.subtotal)}</b></div>
          <div className="kv"><span>IVA</span><b>{money(q.tax)}</b></div>
          <div className="kv big"><span>Total</span><b>{money(q.total)}</b></div>
        </div>
        {q.notes ? <p className="mut" style={{ whiteSpace: 'pre-wrap' }}>{q.notes}</p> : null}
        {canConvert ? (
          <button className="btn" disabled={busy} onClick={async () => { if (confirm(`¿Convertir en venta por ${money(q.total)}? El cobro se registra después como abono.`) && await run(convertQuoteAction(q.id), 'Convertida en venta')) go('/app/ventas') }}>
            <Icon name="swap" /> Convertir en venta
          </button>
        ) : null}
      </div>
    </>
  )
}

const ACTION_LABEL: Record<string, string> = { registerReturnAction: 'Devolución o cambio', saveDealAction: 'Promoción', saveProductAction: 'Producto' }
const KIND: Record<string, string> = { sale: 'Venta', payment: 'Abono', delivered: 'Entrega', preorder_update: 'Cambio en pedido', quote: 'Cotización', convert_quote: 'Cotización a venta' }
function SyncView() {
  const s = useStore()
  const toast = useToast()
  return (
    <>
      <AppBar title="Respaldo" />
      <div className="scroll pad narrow">
        <div className="box">
          <div className="kv"><span>Estado</span><b style={{ color: s.online ? 'var(--g)' : 'var(--red)' }}>{s.online ? 'Con conexión' : 'Sin conexión'}</b></div>
          <div className="kv"><span>Última sincronización</span><b>{s.lastSync ? fmtDateTime(s.lastSync) : '—'}</b></div>
          <div className="kv"><span>Por subir</span><b>{s.outbox.length}</b></div>
          <div className="kv"><span>Cuenta</span><b>{s.snap.user.name} · {s.snap.business.name}</b></div>
        </div>
        <p className="mut" style={{ fontSize: 13 }}>Todo lo que registras se guarda en este teléfono y se sube solo cuando hay conexión. No borres los datos de la app mientras haya movimientos por subir.</p>
        <button className="btn" disabled={s.syncing} onClick={async () => { await sync(); toast(getState().online ? 'Sincronizado' : 'Sin conexión: se intentará más tarde', !getState().online) }}>
          <Icon name="refresh" /> {s.syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
        </button>
        {s.outbox.length ? <div className="sec">Movimientos por subir</div> : null}
        {s.outbox.map((o) => (
          <div className="box" key={o.id} style={{ padding: 12 }}>
            <div className="kv"><span>{o.kind === 'action' ? (ACTION_LABEL[o.payload.fn] ?? 'Cambio en el panel') : KIND[o.kind] ?? o.kind} · {fmtDateTime(o.at)}</span>{o.meta?.total ? <b>{money(o.meta.total)}</b> : o.payload.amount ? <b>{money(o.payload.amount)}</b> : null}</div>
            {s.failed[o.id] ? (
              <>
                <div className="hint" style={{ color: '#C53030' }}>No se pudo subir: {s.failed[o.id]}</div>
                <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => void discard(o.id)}><Icon name="trash" size={15} /> Descartar</button>
              </>
            ) : <div className="hint">Esperando conexión</div>}
          </div>
        ))}
        <div className="sec">Más opciones</div>
        <div className="box">
          <p className="mut" style={{ marginTop: 0, fontSize: 13 }}>Todas las secciones del panel se guardan en el teléfono. Los cambios hechos sin conexión se aplican en el sistema al sincronizar. Subir fotos sí necesita conexión.</p>
          <div className="hint" style={{ marginTop: 0 }}>Servidor: {s.server}</div>
        </div>
      </div>
    </>
  )
}
