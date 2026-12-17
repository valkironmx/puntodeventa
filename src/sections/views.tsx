// Diseño de cada sección del panel. Lo usan las páginas web (con datos del servidor) y la app del teléfono
// (con los mismos datos guardados para usarse sin conexión). Cambiar aquí cambia ambas.
import Link from 'next/link'
import { DealManager, PromoTabs } from '@/components/panel/deal-manager'
import { ApptDetail } from '@/components/booking/appt-detail'
import { ApptList } from '@/components/booking/appt-list'
import { BookingSettings } from '@/components/booking/booking-settings'
import { NewAppt } from '@/components/booking/new-appt'
import { Icon } from '@/components/icons'
import { AccountPanel } from '@/components/panel/account-panel'
import { CashCut } from '@/components/panel/cash-cut'
import { CatalogList } from '@/components/panel/catalog-list'
import { CategoryList } from '@/components/panel/category-list'
import { CustomizeForm } from '@/components/panel/customize-form'
import { ModeSettings } from '@/components/panel/mode-settings'
import { NotificationList } from '@/components/panel/notification-list'
import { OrderList } from '@/components/panel/order-list'
import { ProductForm } from '@/components/panel/product-form'
import { PromoManager } from '@/components/panel/promo-manager'
import { QuoteDetail } from '@/components/panel/quote-detail'
import { QuoteEditor } from '@/components/panel/quote-editor'
import { SaleDetail } from '@/components/panel/sale-detail'
import { FieldLabelsForm, TaxForm } from '@/components/panel/small-forms'
import { Staff } from '@/components/panel/staff'
import { PushToggle } from '@/components/push'
import { QrPanel } from '@/components/qr/qr-panel'
import { PrinterSettings } from '@/components/ticket/printer-settings'
import { TicketDesigner } from '@/components/ticket/ticket-designer'
import { AppBar, FilterMenu } from '@/components/ui'
import { GroupHead } from '@/components/groups'
import { folio } from '@/lib/format'
import { money } from '@/lib/money'
import { SaleRow } from '@/components/panel/sale-row'
import type { PubProduct } from '@/components/catalog/catalog-client'
import { QUOTE_ST } from '@/lib/quote-status'
import type * as S from '@/lib/sections'

type P<F extends (...a: never[]) => unknown> = NonNullable<Awaited<ReturnType<F>>>

export function HomeView(p: P<typeof S.loadHome>) {
  // Datos guardados en el teléfono con una versión anterior: se completan hasta la próxima sincronización
  p = { ...p, today: p.today ?? { total: '0', count: 0, yesterday: '0', returns: 0 }, due: p.due ?? 0, cashOpen: p.cashOpen ?? null, recent: p.recent ?? [] }
  const now = new Date()
  const TZ = 'America/Mexico_City'
  const hour = Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: TZ }).format(now))
  const hello = hour < 12 ? 'Buenos días' : hour < 19 ? 'Buenas tardes' : 'Buenas noches'
  const d0 = now.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', timeZone: TZ })
  const dateLabel = d0.charAt(0).toUpperCase() + d0.slice(1)
  const tot = Number(p.today.total), y = Number(p.today.yesterday)
  const trend = y > 0 ? Math.round(((tot - y) / y) * 100) : null
  const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })
  const sameDay = (iso: string) => dayKey(new Date(iso)) === dayKey(now)
  const time = (iso: string) => new Date(iso).toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: TZ })
  const go = (href: string, icon: string, label: string, n = 0) => (
    <Link href={href} className="hx-act" key={label}>
      <span className="hx-ic"><Icon name={icon} size={22} />{n ? <i>{n > 9 ? '9+' : n}</i> : null}</span>
      <b>{label}</b>
    </Link>
  )
  const stat = (href: string, n: number, label: string, tone = '') => (
    <Link href={href} className={`hx-stat ${tone} ${n ? 'has' : ''}`} key={label}><b>{n}</b><span>{label}</span></Link>
  )
  const avg = p.today.count ? tot / p.today.count : 0
  const qa = (href: string, icon: string, label: string) => (
    <Link href={href} className="qa2" key={label}><i><Icon name={icon} size={22} /></i><b>{label}</b></Link>
  )
  return (
    <>
      <AppBar title={`Hola, ${p.userName.split(' ')[0]}`} sub={`${hello} · ${dateLabel}`}
        right={<Link href={`/${p.slug}`} target="_blank" className="ibtn" aria-label="Ver mi página pública"><Icon name="eye" /></Link>} />
      <div className="scroll pad hx">
        <div className="hx-main">
          <section className="hx-hero hero4">
            <span className={`hpl ${p.cashOpen ? 'on' : ''}`}>{p.cashOpen ? `Caja abierta · ${sameDay(p.cashOpen) ? time(p.cashOpen) : `desde ${new Date(p.cashOpen).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', timeZone: TZ })}`}` : 'Caja cerrada'}</span>
            <div className="l">Ventas de hoy</div>
            <div className="big">{money(p.today.total)}</div>
            <div className="hs">
              {p.today.count} {p.today.count === 1 ? 'venta' : 'ventas'}{p.today.count ? ` · ticket promedio ${money(avg)}` : !p.cashOpen ? ' · abre caja para empezar a cobrar' : ''}
              {trend != null ? <span className={`hx-trend ${trend >= 0 ? 'up' : 'down'}`}> · {trend >= 0 ? '+' : ''}{trend}% vs. ayer</span> : null}
            </div>
          </section>

          {!p.isSuper ? (
            <div className="qa4">
              {qa('/app/pos', 'pos', 'Nueva venta')}
              {p.booking ? qa('/app/citas/nueva', 'calendar', 'Nueva cita') : qa('/app/pos', 'bag', 'Nuevo pedido')}
              {qa('/app/cotizaciones/nueva', 'doc', 'Nueva cotización')}
              {p.booking ? qa(p.cashOpen ? '/app/corte' : '/app/pos', 'cash', p.cashOpen ? 'Corte de caja' : 'Abrir caja') : qa('/app/catalogo/nuevo', 'plus', 'Agregar producto')}
            </div>
          ) : null}

          <div className="sts">
            {stat('/app/pedidos', p.due, 'Por entregar', 'a')}
            {stat('/app/pedidos?t=web', p.orders, 'En línea', 'b')}
            {p.booking ? stat('/app/citas', p.pending, 'Por aprobar', 'c') : stat('/app/ventas?f=devoluciones', p.today.returns, 'Devoluciones', 'c')}
          </div>
        </div>

        <div className="hx-side">
          <div className="sec"><span>Últimas ventas</span><Link href="/app/ventas" className="lk">Ver todas</Link></div>
          <div className="sl">
            {p.recent.map((r) => (
              <SaleRow key={r.id} href={`/app/ventas/${r.id}`} s={{ folio: r.folio, source: r.source, customer: r.customer, status: r.status, total: r.total, balance: r.balance ?? '0', date: r.date, returned: r.returnedTotal ?? '0', returns: r.returned ? 1 : 0 }} />
            ))}
            {p.recent.length === 0 ? <div className="emp0">Aún no hay ventas. Toca <b>Nueva venta</b> para empezar.</div> : null}
          </div>
          <div className="sec"><span>Accesos</span></div>
          <div className="hx-grid">
            {go('/app/pedidos', 'bag', 'Pedidos', p.orders)}
            {go('/app/ventas', 'receipt', 'Ventas')}
            {go('/app/ventas?f=hoy', 'undo', 'Devolución')}
            {go('/app/cotizaciones', 'doc', 'Cotizaciones')}
            {go('/app/corte', 'cash', 'Corte')}
            {go('/app/catalogo', 'tag', p.catalogWord)}
            {p.booking ? go('/app/citas', 'calendar', 'Agenda', p.pending) : go('/app/empleados', 'users', 'Equipo')}
            {go('/app/negocio', 'store', 'Mi negocio')}
          </div>
          <Link href={`/${p.slug}`} target="_blank" className="hx-store">
            <span className="hx-ric"><Icon name="store" size={18} /></span>
            <span className="hx-rn"><b>Tu tienda en línea</b><small>{p.domain}/{p.slug}</small></span>
            <Icon name="chevR" size={18} />
          </Link>
        </div>
      </div>
    </>
  )
}

export function NotificationsView(p: P<typeof S.loadNotifications>) {
  return (
    <>
      <AppBar back={p.back} title="Notificaciones" />
      <div className="scroll pad narrow"><PushToggle /><NotificationList items={p.items} /></div>
    </>
  )
}

export function CashCutView(p: P<typeof S.loadCashCut>) {
  return (
    <>
      <AppBar back="/app" title="Corte de caja" />
      <div className="scroll pad narrow">
        <CashCut session={p.session} summary={p.summary} moves={p.moves} log={p.log} canClose={p.canClose} businessName={p.businessName} />
        <div className="sec">Historial de cortes</div>
        {p.history.map((h) => (
          <div className="vr2" key={h.id}>
            <span className="l1"><i style={{ fontSize: 15.5 }}>{h.closed}</i><b>{money(h.counted)}</b><em className={h.diff === 0 ? 'c-ok' : h.diff > 0 ? 'c-w' : 'c-b'}>{h.diff === 0 ? 'Cuadra' : h.diff > 0 ? `Sobran ${money(h.diff)}` : `Faltan ${money(-h.diff)}`}</em></span>
            <span className="l2"><span>Cerró {h.by} · esperado {money(h.expected)}</span></span>
          </div>
        ))}
        {p.history.length === 0 ? <div className="mut">Aún no hay cortes cerrados.</div> : null}
      </div>
    </>
  )
}

export function CatalogView(p: P<typeof S.loadCatalog>) {
  const vis = p.products.filter((x) => x.pub && x.active).length
  return (
    <>
      <AppBar back="/app" title={p.terms.editCatalog} sub={`${p.products.length} ${p.terms.items} · ${vis} ${vis === 1 ? 'visible' : 'visibles'}`}
        right={<>
          <Link href="/app/categorias" className="ibtn" aria-label="Categorías"><Icon name="list" /></Link>
          <Link href="/app/catalogo/nuevo" className="ibtn acc" aria-label={p.terms.newItem}><Icon name="plus" /></Link>
        </>} />
      <div className="scroll pad">
        <CatalogList cats={p.cats} terms={p.terms} products={p.products} />
      </div>
    </>
  )
}

export function ProductView(p: P<typeof S.loadProduct>) {
  return (
    <>
      <AppBar back="/app/catalogo" title={p.product ? `Editar ${p.terms.item}` : p.terms.newItem} />
      <ProductForm product={p.product} cats={p.cats} terms={p.terms} features={p.features} mode={p.mode} businessId={p.businessId} units={p.units} suggested={p.suggested} tax={p.tax} canDelete={p.canDelete} />
    </>
  )
}

export function CategoriesView(p: P<typeof S.loadCategories>) {
  return (
    <>
      <AppBar back="/app/catalogo" title="Categorías" />
      <div className="scroll pad narrow"><CategoryList cats={p.cats} canDelete={p.canDelete} items={p.items} /></div>
    </>
  )
}

export function PromotionsView(p: P<typeof S.loadPromotions>) {
  return (
    <>
      <AppBar back="/app/negocio" title="Promociones" />
      <div className="scroll pad narrow">
        <PromoTabs deals={<DealManager deals={p.deals ?? []} products={p.dealProducts ?? []} canDelete={p.canDelete} />}
          banners={<PromoManager businessId={p.businessId} canDelete={p.canDelete} item={p.item} promos={p.promos} products={p.products} />} />
      </div>
    </>
  )
}

export function CustomizeView(p: P<typeof S.loadCustomize>) {
  return (
    <>
      <AppBar back="/app/negocio" title="Personalizar" />
      <CustomizeForm availableTypes={p.availableTypes} booking={p.booking} catalogWord={p.catalogWord} b={p.b} />
    </>
  )
}

export function QrView(p: P<typeof S.loadQr>) {
  return (
    <>
      <AppBar back="/app/negocio" title="Mi código QR" />
      <div className="scroll pad narrow">
        {p.qr ? <QrPanel qr={p.qr} base={p.base} domain={p.domain} slug={p.slug} hasWhatsapp={p.hasWhatsapp} catalogWord={p.catalogWord} />
          : <div className="empty">Tu código QR no está activo. Contacta a soporte para generar uno nuevo.</div>}
      </div>
    </>
  )
}

export function TicketView(p: P<typeof S.loadTicket>) {
  return (
    <>
      <AppBar back="/app/negocio" title="Diseño del ticket" />
      <TicketDesigner t={p.t} cashier={p.cashier || 'Ana'} device={p.device} />
    </>
  )
}

export function PrinterView(p: P<typeof S.loadTicket>) {
  return (
    <>
      <AppBar back="/app/negocio" title="Impresora" />
      <div className="scroll pad narrow"><PrinterSettings t={p.t} cashier={p.cashier} device={p.device} /></div>
    </>
  )
}

export function StaffView(p: P<typeof S.loadStaff>) {
  return (
    <>
      <AppBar back="/app/negocio" title="Empleados" sub={p.sub} />
      <div className="scroll pad narrow"><Staff canEdit={p.canEdit} cashDevice={p.cashDevice} staff={p.staff} /></div>
    </>
  )
}

export function SettingsView(p: P<typeof S.loadSettings>) {
  const row = (href: string, icon: string, title: string, sub: string) => (
    <Link href={href} className="lrow" style={{ padding: 12 }}>
      <span className="av"><Icon name={icon} size={19} /></span>
      <div className="li"><b>{title}</b><div className="meta">{sub}</div></div><Icon name="chevR" size={18} />
    </Link>
  )
  return (
    <>
      <AppBar back="/app" title="Ajustes" />
      <div className="scroll pad narrow">
        {row('/app/ajustes/impuestos', 'percent', 'Impuestos', p.taxSub)}
        {row('/app/ajustes/campos', 'list', 'Campos personalizados', 'Etiquetas sugeridas al editar el catálogo')}
        {p.booking ? row('/app/citas/ajustes', 'calendar', 'Agenda de citas', 'Reglas, horarios y bloqueos') : null}
        <ModeSettings mode={p.mode} features={p.features} />
      </div>
    </>
  )
}

export function TaxView(p: P<typeof S.loadSettings>) {
  return (
    <>
      <AppBar back="/app/ajustes" title="Impuestos" />
      <div className="scroll pad narrow"><TaxForm mode={p.tax.mode} rate={p.tax.rate} /></div>
    </>
  )
}

export function FieldsView(p: P<typeof S.loadSettings>) {
  return (
    <>
      <AppBar back="/app/ajustes" title="Campos personalizados" />
      <div className="scroll pad narrow"><FieldLabelsForm labels={p.labels} item={p.item} /></div>
    </>
  )
}

export function AccountView(p: P<typeof S.loadAccount>) {
  return (
    <>
      <AppBar back={p.back} title="Mi cuenta" />
      <div className="scroll pad narrow">
        <AccountPanel email={p.email} name={p.name} role={p.role} preview={p.preview} cashMode={p.cashMode} />
      </div>
    </>
  )
}

export function QuotesView(p: P<typeof S.loadQuotes> & { filters: [string, string][] }) {
  const cur = p.filters.find(([k]) => k === p.f)?.[1] ?? 'Todas'
  return (
    <>
      <AppBar back="/app" title="Cotizaciones" />
      <div className="scroll pad">
        <div className="srow">
          <FilterMenu label={cur} set={p.f !== 'todas'} title="Ver cotizaciones" items={p.filters.map(([k, l]) => ({ key: k, label: l, on: p.f === k, href: `/app/cotizaciones?f=${k}` }))} />
        </div>
        {p.f === 'papelera' ? <div className="vbox"><Icon name="trash" size={18} /> Las cotizaciones en la papelera se borran definitivamente a los 30 días.</div> : null}
        {p.rows.length ? <GroupHead label={`${p.rows.length} ${p.rows.length === 1 ? 'cotización' : 'cotizaciones'}`} total={money(p.rows.reduce((a, q) => a + Number(q.total), 0))} /> : null}
        {p.rows.map((q) => {
          const st = QUOTE_ST[q.status]?.[0] ?? 'espera'
          const tone = st === 'aceptada' ? 'c-ok' : st === 'espera' ? 'c-w' : st === 'cancelada' || st === 'rechazada' ? 'c-b' : st === 'borrador' ? 'c-a' : 'c-m'
          return (
            <Link href={`/app/cotizaciones/${q.id}`} className="vr2" key={q.id}>
              <span className="l1"><i>{folio('COT', q.folio)}</i><b>{money(q.total)}</b><em className={tone}>{QUOTE_ST[q.status]?.[1] ?? 'Por subir'}</em></span>
              <span className="l2"><span>{q.client || 'Sin cliente'}{q.expires ? ` · Vence ${q.expires}` : ''}</span></span>
            </Link>
          )
        })}
        {p.rows.length === 0 ? <div className="empty">No hay cotizaciones aquí.</div> : null}
      </div>
      <div className="sticky"><Link href="/app/cotizaciones/nueva" className="btn"><Icon name="plus" size={18} /> Nueva cotización</Link></div>
    </>
  )
}

export function QuoteView(p: P<typeof S.loadQuote>) {
  return (
    <>
      <AppBar back="/app/cotizaciones" title={folio('COT', p.folio)} sub={p.client ?? 'Sin cliente'} />
      <QuoteDetail canDelete={p.canDelete} rate={p.rate} business={p.business} q={p.q} items={p.items} />
    </>
  )
}

export function QuoteEditView(p: P<typeof S.loadQuote> & { products: P<typeof S.loadQuoteProducts>['products'] }) {
  return (
    <>
      <AppBar back={`/app/cotizaciones/${p.q.id}`} title={`Editar ${folio('COT', p.folio)}`} />
      <QuoteEditor products={p.products} rate={p.rate} quote={p.edit} />
    </>
  )
}

export function NewQuoteView(p: P<typeof S.loadQuoteProducts>) {
  return (
    <>
      <AppBar back="/app/cotizaciones" title="Nueva cotización" />
      <QuoteEditor quote={null} products={p.products} rate={p.rate} />
    </>
  )
}

export function SaleView(p: P<typeof S.loadSale> & { products?: PubProduct[] }) {
  return (
    <>
      <AppBar back="/app/ventas" title={`Venta ${folio('V', p.folio)}`} sub={p.sub} />
      <SaleDetail sale={p.sale} items={p.items} payments={p.payments} ticket={p.ticket} canCancel={p.canCancel} device={p.device} orderTypes={p.orderTypes} fieldSuggestions={p.fieldSuggestions} returns={p.returns} canReturn={p.canReturn} products={p.products} />
    </>
  )
}

export function WebOrdersBody(p: P<typeof S.loadWebOrders>) {
  return <OrderList filter={p.f} pending={p.pending} service={p.service} rows={p.rows} />
}

export function AppointmentsView(p: P<typeof S.loadAppointments>) {
  const qs = (d: string, person: string | null) => `/app/citas?d=${d}${person ? `&p=${person}` : ''}`
  const dl = p.days.find((x) => x.d === p.day)
  return (
    <>
      <AppBar title="Citas" sub={p.day === p.today ? `Hoy, ${dl?.long ?? ''}` : dl?.long ?? p.day}
        right={p.manage ? <Link href="/app/citas/ajustes" className="ibtn" aria-label="Configurar agenda"><Icon name="sliders" /></Link> : null} />
      <div className="scroll pad">
        <div className="days">
          {p.days.map((x) => (
            <Link key={x.d} href={qs(x.d, p.person)} className={`day ${x.d === p.day ? 'on' : ''} ${x.d < p.today ? 'past' : ''}`}>
              <small>{x.d === p.today ? 'Hoy' : x.wd}</small><b>{x.num}</b><i>{'•'.repeat(Math.min(3, x.n))}</i>
            </Link>
          ))}
        </div>
        {p.manage && p.staff.length > 1 ? (
          <div className="srow" style={{ margin: '12px 0 4px' }}>
            <FilterMenu label={p.staff.find((s) => s.id === p.person)?.name ?? 'Todos'} set={!!p.person} title="Ver la agenda de"
              items={[{ key: 'all', label: 'Todos', on: !p.person, href: qs(p.day, null) }, ...p.staff.map((s) => ({ key: s.id, label: s.name, on: p.person === s.id, href: qs(p.day, s.id) }))]} />
          </div>
        ) : <div style={{ height: 14 }} />}
        <ApptList pending={p.pending} agenda={p.agenda} isToday={p.day === p.today} businessName={p.businessName} />
      </div>
      {p.manage ? <div className="sticky"><Link href={`/app/citas/nueva?d=${p.day}`} className="btn" aria-label="Nueva cita"><Icon name="plus" size={18} /> Nueva cita</Link></div> : null}
    </>
  )
}

export function AppointmentView(p: P<typeof S.loadAppointment>) {
  return (
    <>
      <AppBar back={`/app/citas?d=${p.day}`} title="Detalle de cita" />
      <ApptDetail manage={p.manage} canDecide={p.canDecide} canPos={p.canPos} a={p.a} events={p.events} staff={p.staff} messages={p.messages} />
    </>
  )
}

export function NewAppointmentView(p: P<typeof S.loadNewAppointment> & { day?: string }) {
  return (
    <>
      <AppBar back="/app/citas" title="Nueva cita" />
      <NewAppt day={p.day} services={p.services} staff={p.staff} />
    </>
  )
}

export function BookingSettingsView(p: P<typeof S.loadBookingSettings>) {
  return (
    <>
      <AppBar back="/app/citas" title="Configurar agenda" />
      <BookingSettings canDelete={p.canDelete} s={p.s} members={p.members} blocks={p.blocks} />
    </>
  )
}

/** Mi negocio: agrupa la configuración para que el menú lateral sea corto */
export function BusinessHubView() {
  const row = (href: string, icon: string, title: string, sub: string) => (
    <Link href={href} className="lrow" style={{ padding: 12 }} key={href}>
      <span className="av"><Icon name={icon} size={19} /></span>
      <div className="li"><b>{title}</b><div className="meta">{sub}</div></div><Icon name="chevR" size={18} />
    </Link>
  )
  return (
    <>
      <AppBar back="/app" title="Mi negocio" />
      <div className="scroll pad narrow">
        <div className="sec" style={{ marginTop: 0 }}>Tu página</div>
        {row('/app/personalizar', 'palette', 'Personalizar', 'Logo, colores, portada, horario y contacto')}
        {row('/app/promociones', 'tag', 'Promociones', '2x1, combos y banners')}
        {row('/app/categorias', 'list', 'Categorías', 'Ordena y agrupa lo que vendes')}
        {row('/app/qr', 'qr', 'Código QR', 'Imprímelo para tus clientes')}
        <div className="sec">Caja y equipo</div>
        {row('/app/ticket', 'receipt', 'Diseño del ticket', 'Lo que se imprime en cada venta')}
        {row('/app/impresora', 'printer', 'Impresora', 'Conecta tu impresora de tickets')}
        {row('/app/empleados', 'users', 'Empleados', 'Cajeros, permisos y PIN')}
        {row('/app/cuenta', 'user', 'Mi cuenta', 'Tu correo, contraseña y sesión')}
      </div>
    </>
  )
}
