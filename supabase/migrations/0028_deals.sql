-- Ofertas: N×M (2x1, 3x2, 4x3…) y combos (varios productos a un precio), con fechas, días y horario.
-- El servidor decide si una oferta está activa y cuánto se descuenta; la caja solo la propone.

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 60),
  kind text not null check (kind in ('nxm','combo')),
  buy_qty int check (buy_qty between 2 and 20),            -- N×M: lleva N…
  pay_qty int check (pay_qty >= 1),                          -- …paga M
  combo_price numeric(12,2) check (combo_price > 0),         -- combo: precio del paquete (IVA según el modo general)
  description text check (description is null or length(description) <= 200),
  starts_on date, ends_on date,                              -- vigencia (opcional)
  days int[],                                                -- 0 = domingo … 6 = sábado; vacío = todos los días
  time_from time, time_to time,                              -- horario (opcional); si termina antes de empezar, cruza la medianoche
  active boolean not null default true,
  show_in_catalog boolean not null default true,
  position int not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  check (kind <> 'nxm' or (buy_qty is not null and pay_qty is not null and pay_qty < buy_qty)),
  check (kind <> 'combo' or combo_price is not null),
  check ((time_from is null) = (time_to is null) and (time_from is null or time_from <> time_to)),
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (days is null or days <@ array[0,1,2,3,4,5,6])
);
create index on public.deals (business_id);
create trigger set_updated_at before update on public.deals for each row execute function public.set_updated_at();

create table public.deal_items (
  deal_id uuid not null references public.deals(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  qty numeric(12,3) not null default 1 check (qty > 0 and qty = trunc(qty)),   -- en combos: cuántas piezas incluye
  primary key (deal_id, product_id)
);
create index on public.deal_items (product_id);

alter table public.deals enable row level security;
alter table public.deal_items enable row level security;
grant select, insert, update, delete on public.deals, public.deal_items to authenticated;
grant all on public.deals, public.deal_items to service_role;
create policy deals_select on public.deals for select to authenticated using (public.is_member(business_id) or public.is_super_admin());
create policy deals_insert on public.deals for insert to authenticated with check (public.can_manage(business_id));
create policy deals_update on public.deals for update to authenticated using (public.can_manage(business_id)) with check (public.can_manage(business_id));
create policy deals_delete on public.deals for delete to authenticated using (public.can_delete(business_id));
create policy deal_items_select on public.deal_items for select to authenticated using (public.is_member(business_id) or public.is_super_admin());
create policy deal_items_insert on public.deal_items for insert to authenticated with check (public.can_manage(business_id));
create policy deal_items_update on public.deal_items for update to authenticated using (public.can_manage(business_id)) with check (public.can_manage(business_id));
create policy deal_items_delete on public.deal_items for delete to authenticated using (public.can_manage(business_id));

-- Partidas que vienen de una oferta (combo o pieza gratis de un N×M)
alter table public.sale_items add column deal_id uuid references public.deals(id) on delete set null;

-- ¿La oferta está activa en este momento? (hora de la Ciudad de México)
create or replace function public.deal_live(d public.deals, p_at timestamptz default now()) returns boolean
language sql stable set search_path = public as $$
  select d.active and (
    select (d.starts_on is null or l::date >= d.starts_on)
       and (d.ends_on is null or l::date <= d.ends_on)
       and (d.days is null or cardinality(d.days) = 0 or extract(dow from l)::int = any(d.days))
       and (d.time_from is null or case when d.time_from < d.time_to then l::time >= d.time_from and l::time < d.time_to
                                        else l::time >= d.time_from or l::time < d.time_to end)
    from (select (p_at at time zone 'America/Mexico_City') as l) t)
$$;

-- Ofertas para la caja y la app (también las inactivas, para avisar cuándo empiezan)
create or replace function public.deals_json(p_business uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'name', d.name, 'kind', d.kind, 'buy', d.buy_qty, 'pay', d.pay_qty, 'price', d.combo_price, 'description', d.description,
    'starts_on', d.starts_on, 'ends_on', d.ends_on, 'days', coalesce(to_jsonb(d.days), '[]'::jsonb), 'from', to_char(d.time_from, 'HH24:MI'), 'to', to_char(d.time_to, 'HH24:MI'),
    'active', d.active, 'catalog', d.show_in_catalog, 'live', public.deal_live(d),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'qty', i.qty, 'name', p.name, 'image', (select pi.path from public.product_images pi where pi.product_id = p.id order by pi.position limit 1),
                'price', coalesce(p.sale_price, p.price), 'available', p.active and p.deleted_at is null) order by p.position, p.name), '[]'::jsonb)
              from public.deal_items i join public.products p on p.id = i.product_id where i.deal_id = d.id)
  ) order by d.position, d.created_at), '[]'::jsonb)
  from public.deals d where d.business_id = p_business and (public.is_member(p_business) or public.is_super_admin())
$$;
grant execute on function public.deals_json(uuid) to authenticated, service_role;

-- Ofertas visibles en la página pública (solo las que se muestran en el catálogo y siguen vigentes)
create or replace function public.public_deals(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', d.id, 'name', d.name, 'kind', d.kind, 'buy', d.buy_qty, 'pay', d.pay_qty, 'price', d.combo_price, 'description', d.description,
    'starts_on', d.starts_on, 'ends_on', d.ends_on, 'days', coalesce(to_jsonb(d.days), '[]'::jsonb), 'from', to_char(d.time_from, 'HH24:MI'), 'to', to_char(d.time_to, 'HH24:MI'),
    'live', public.deal_live(d),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'qty', i.qty, 'name', p.name, 'image', (select pi.path from public.product_images pi where pi.product_id = p.id order by pi.position limit 1),
                'price', coalesce(p.sale_price, p.price)) order by p.position, p.name), '[]'::jsonb)
              from public.deal_items i join public.products p on p.id = i.product_id where i.deal_id = d.id and p.active and p.deleted_at is null and p.show_in_catalog)
  ) order by d.position, d.created_at), '[]'::jsonb)
  from public.deals d join public.businesses b on b.id = d.business_id
  where b.slug = p_slug and b.status <> 'suspendido' and d.active and d.show_in_catalog
    and (d.ends_on is null or d.ends_on >= (now() at time zone 'America/Mexico_City')::date)
$$;
revoke execute on function public.public_deals(text) from public;
grant execute on function public.public_deals(text) to anon, authenticated, service_role;

-- ───────── Cobro en caja con ofertas ─────────
-- p_items: partidas normales y combos ({deal_id, qty, components: {product_id: [option_ids]}}).
-- p_extra.deals: ofertas N×M que la caja aplicó; p_extra.at: hora en que se hizo la venta (ventas sin internet).
drop function public.register_pos_sale(uuid, jsonb, jsonb, numeric, text, text, text, uuid, jsonb);
create or replace function public.register_pos_sale(
  p_business uuid, p_items jsonb, p_payments jsonb, p_cash_received numeric default null,
  p_customer_name text default null, p_order_type text default 'mostrador', p_table_label text default null,
  p_appointment uuid default null, p_extra jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_list numeric(12,2); v_pre boolean := coalesce((p_extra->>'preorder')::boolean, false);
  b public.businesses; pr public.products; op record; it jsonb; pay jsonb; d public.deals; di record; si record; dj text;
  v_session uuid; v_sale uuid; v_folio int; v_qty numeric(12,3); v_unit numeric(12,2); v_title text; v_mode text;
  v_opts jsonb; v_stock_opt uuid; v_first_opt uuid; l record; v_at timestamptz := now(); v_cunit numeric(12,2); v_copts text;
  v_units int; v_free int; v_f int; v_used uuid[] := '{}'; v_mine uuid[]; v_manual uuid[] := '{}'; v_item uuid;
  v_sub numeric(12,2) := 0; v_tax numeric(12,2) := 0; v_total numeric(12,2) := 0;
  v_paid numeric(12,2) := 0; v_cash numeric(12,2) := 0; v_change numeric(12,2) := 0;
begin
  if public.member_role(p_business) is null then raise exception 'Sin permiso para cobrar en este negocio'; end if;
  select * into b from public.businesses where id = p_business;
  select id into v_session from public.cash_sessions where business_id = p_business and closed_at is null;
  if v_session is null then raise exception 'Abre la caja antes de cobrar'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'La venta no tiene productos'; end if;
  -- Ventas hechas sin internet: las ofertas se revisan con la hora en que se cobró (máximo 3 días atrás)
  if coalesce(p_extra->>'at', '') <> '' then
    v_at := (p_extra->>'at')::timestamptz;
    if v_at > now() + interval '5 minutes' or v_at < now() - interval '3 days' then v_at := now(); end if;
  end if;

  v_folio := public.next_folio(p_business, 'sale');
  if v_pre then
    if length(trim(coalesce(p_customer_name, ''))) < 2 then raise exception 'Escribe el nombre del cliente'; end if;
    if coalesce(p_extra->>'delivery_at', '') = '' then raise exception 'Indica la fecha de entrega'; end if;
  end if;
  insert into public.sales (business_id, folio, source, customer_name, order_type, table_label, status, cash_session_id, created_by,
                            delivery_at, customer_phone, notes, custom_fields)
  values (p_business, v_folio, case when v_pre then 'encargo' else 'pos' end, nullif(trim(p_customer_name), ''), coalesce(p_order_type, 'mostrador'), nullif(p_table_label, ''), 'pending', v_session, auth.uid(),
          case when v_pre then (p_extra->>'delivery_at')::timestamptz end, nullif(left(p_extra->>'phone', 20), ''), nullif(left(p_extra->>'notes', 600), ''),
          coalesce(p_extra->'custom_fields', '[]'::jsonb))
  returning id into v_sale;

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Cantidad inválida'; end if;
    v_opts := '[]'::jsonb; v_stock_opt := null; v_first_opt := null;
    if coalesce(it->>'deal_id', '') <> '' then
      -- Combo: una partida con el precio del paquete; el inventario sale de cada producto incluido
      select * into d from public.deals where id = (it->>'deal_id')::uuid and business_id = p_business and kind = 'combo';
      if not found then raise exception 'El combo ya no existe'; end if;
      if not public.deal_live(d, v_at) then raise exception 'La promoción "%" ya no está activa. Quítala de la venta.', d.name; end if;
      if v_qty <> trunc(v_qty) then raise exception 'Cantidad inválida'; end if;
      v_list := 0;
      for di in select i.qty as cqty, p.* from public.deal_items i join public.products p on p.id = i.product_id where i.deal_id = d.id order by p.position, p.name loop
        if not di.active or di.deleted_at is not null then raise exception 'El combo "%" incluye % que ya no está disponible', d.name, di.name; end if;
        v_cunit := coalesce(di.sale_price, di.price); v_stock_opt := null; v_copts := null;
        for op in
          select o.* from public.product_options o join public.product_option_groups g on g.id = o.group_id
          where g.product_id = di.id and o.id in (select x::uuid from jsonb_array_elements_text(coalesce(it->'components'->(di.id::text), '[]'::jsonb)) x)
          order by g.position, o.position
        loop
          v_cunit := v_cunit + op.price_delta;
          v_copts := coalesce(v_copts || ', ', '') || op.label;
          if op.track_stock and di.track_stock then
            if op.stock < di.cqty * v_qty then raise exception 'Sin existencias suficientes de % (%)', di.name, op.label; end if;
            v_stock_opt := op.id;
          end if;
        end loop;
        if di.track_stock and v_stock_opt is null then
          if exists (select 1 from public.product_options o join public.product_option_groups g on g.id = o.group_id where g.product_id = di.id and o.track_stock) then
            raise exception 'Elige una variante de % en el combo', di.name;
          end if;
          if di.stock < di.cqty * v_qty then raise exception 'Sin existencias suficientes de %', di.name; end if;
        end if;
        v_list := v_list + v_cunit * di.cqty;
        v_opts := v_opts || jsonb_build_object('group', 'Incluye', 'label', trim(to_char(di.cqty, 'FM999990')) || ' × ' || di.name || coalesce(' (' || v_copts || ')', ''),
                                               'price_delta', 0, 'product_id', di.id, 'option_id', v_stock_opt, 'qty', di.cqty);
        if di.track_stock then
          insert into public.inventory_movements (business_id, product_id, option_id, qty, reason, ref_table, ref_id, created_by)
          values (p_business, di.id, v_stock_opt, -(di.cqty * v_qty), 'sale', 'sales', v_sale, auth.uid());
        end if;
      end loop;
      if jsonb_array_length(v_opts) = 0 then raise exception 'El combo "%" no tiene productos', d.name; end if;
      v_unit := d.combo_price;
      if coalesce(it->>'unit_override', '') <> '' then
        if (it->>'unit_override')::numeric < 0 then raise exception 'Precio inválido'; end if;
        v_unit := round((it->>'unit_override')::numeric, 2);
      end if;
      v_mode := b.tax_mode_global;
      select * into l from public.calc_line(v_unit, v_qty, v_mode, b.tax_rate);
      insert into public.sale_items (business_id, sale_id, title, unit_price, list_price, qty, sale_unit, options, notes, tax_mode, line_subtotal, line_tax, line_total, deal_id)
      values (p_business, v_sale, d.name, v_unit, case when v_list > v_unit then v_list end, v_qty, 'pieza', v_opts, nullif(it->>'notes', ''), v_mode, l.base, l.iva, l.total, d.id);
    elsif coalesce(it->>'product_id', '') <> '' then
      select * into pr from public.products where id = (it->>'product_id')::uuid and business_id = p_business and active and deleted_at is null;
      if not found then raise exception 'Producto no disponible'; end if;
      v_unit := coalesce(pr.sale_price, pr.price); v_title := pr.name;
      for op in
        select o.*, g.name as gname from public.product_options o join public.product_option_groups g on g.id = o.group_id
        where g.product_id = pr.id and o.id in (select x::uuid from jsonb_array_elements_text(coalesce(it->'option_ids', '[]'::jsonb)) x)
        order by g.position, o.position
      loop
        v_unit := v_unit + op.price_delta;
        v_opts := v_opts || jsonb_build_object('group', op.gname, 'label', op.label, 'price_delta', op.price_delta);
        if v_first_opt is null then v_first_opt := op.id; end if;
        if op.track_stock and pr.track_stock then
          if op.stock < v_qty then raise exception 'Sin existencias suficientes de % (%)', pr.name, op.label; end if;
          v_stock_opt := op.id;
        end if;
      end loop;
      if pr.track_stock and v_stock_opt is null then
        if exists (select 1 from public.product_options o join public.product_option_groups g on g.id = o.group_id where g.product_id = pr.id and o.track_stock) then
          raise exception 'Elige una variante de %', pr.name;
        end if;
        if pr.stock < v_qty then raise exception 'Sin existencias suficientes de %', pr.name; end if;
      end if;
      -- Precio especial capturado en caja: se guarda el precio de lista para mostrarlo en el ticket
      v_list := null;
      if coalesce(it->>'unit_override', '') <> '' then
        if (it->>'unit_override')::numeric < 0 then raise exception 'Precio inválido'; end if;
        if (it->>'unit_override')::numeric <> v_unit then v_list := v_unit; v_unit := round((it->>'unit_override')::numeric, 2); end if;
      end if;
      v_mode := case when pr.tax_mode = 'global' then b.tax_mode_global else pr.tax_mode end;
      select * into l from public.calc_line(v_unit, v_qty, v_mode, b.tax_rate);
      insert into public.sale_items (business_id, sale_id, product_id, option_id, title, unit_price, list_price, qty, sale_unit, options, notes, tax_mode, line_subtotal, line_tax, line_total)
      values (p_business, v_sale, pr.id, v_first_opt, v_title, v_unit, v_list, v_qty, pr.sale_unit, v_opts, nullif(it->>'notes', ''), v_mode, l.base, l.iva, l.total)
      returning id into v_item;
      -- Precio especial capturado a mano: ya no entra en 2x1 (el descuento general sí)
      if v_list is not null and not coalesce((it->>'disc')::boolean, false) then v_manual := v_manual || v_item; end if;
      if pr.track_stock then
        insert into public.inventory_movements (business_id, product_id, option_id, qty, reason, ref_table, ref_id, created_by)
        values (p_business, pr.id, v_stock_opt, -v_qty, 'sale', 'sales', v_sale, auth.uid());
      end if;
    else
      v_unit := (it->>'unit_price')::numeric; v_title := coalesce(nullif(it->>'title', ''), 'Monto libre');
      if v_unit is null or v_unit <= 0 then raise exception 'Monto inválido'; end if;
      v_mode := b.tax_mode_global;
      select * into l from public.calc_line(v_unit, v_qty, v_mode, b.tax_rate);
      insert into public.sale_items (business_id, sale_id, title, unit_price, qty, sale_unit, tax_mode, line_subtotal, line_tax, line_total)
      values (p_business, v_sale, v_title, v_unit, v_qty, 'pieza', v_mode, l.base, l.iva, l.total);
    end if;
  end loop;

  -- Ofertas N×M (en el orden en que están acomodadas): de cada N piezas que participan, las (N−M) más baratas van gratis.
  -- Las partidas que ya entraron en una oferta no cuentan para la siguiente.
  for d in select x.* from public.deals x
           where x.business_id = p_business and x.kind = 'nxm'
             and x.id in (select v::uuid from jsonb_array_elements_text(coalesce(p_extra->'deals', '[]'::jsonb)) v)
           order by x.position, x.created_at loop
    if not public.deal_live(d, v_at) then raise exception 'La promoción "%" ya no está activa. Actualiza la venta.', d.name; end if;
    v_mine := array(select s.id from public.sale_items s
      where s.sale_id = v_sale and s.deal_id is null and s.product_id is not null and s.sale_unit = 'pieza' and s.qty = trunc(s.qty)
        and not (s.id = any(v_used)) and not (s.id = any(v_manual)) and s.product_id in (select product_id from public.deal_items where deal_id = d.id));
    select coalesce(sum(s.qty), 0)::int into v_units from public.sale_items s where s.id = any(v_mine);
    v_free := (v_units / d.buy_qty) * (d.buy_qty - d.pay_qty);
    if v_free = 0 then continue; end if;
    v_used := v_used || v_mine;
    for si in select s.* from public.sale_items s where s.id = any(v_mine)
              order by s.unit_price asc, s.created_at desc, s.id loop
      exit when v_free = 0;
      v_f := least(v_free, si.qty::int); v_free := v_free - v_f;
      dj := d.name;
      if v_f = si.qty then
        update public.sale_items set unit_price = 0, list_price = coalesce(si.list_price, si.unit_price), line_subtotal = 0, line_tax = 0, line_total = 0, deal_id = d.id, notes = coalesce(si.notes || ' · ', '') || dj
        where id = si.id;
      else
        select * into l from public.calc_line(si.unit_price, si.qty - v_f, si.tax_mode, b.tax_rate);
        update public.sale_items set qty = si.qty - v_f, line_subtotal = l.base, line_tax = l.iva, line_total = l.total where id = si.id;
        insert into public.sale_items (business_id, sale_id, product_id, option_id, title, unit_price, list_price, qty, sale_unit, options, notes, tax_mode, line_subtotal, line_tax, line_total, deal_id)
        values (p_business, v_sale, si.product_id, si.option_id, si.title, 0, coalesce(si.list_price, si.unit_price), v_f, si.sale_unit, si.options, coalesce(si.notes || ' · ', '') || dj, si.tax_mode, 0, 0, 0, d.id);
      end if;
    end loop;
  end loop;

  select coalesce(sum(line_subtotal), 0), coalesce(sum(line_tax), 0), coalesce(sum(line_total), 0) into v_sub, v_tax, v_total from public.sale_items where sale_id = v_sale;
  update public.sales set subtotal = v_sub, tax = v_tax, total = v_total where id = v_sale;

  for pay in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if (pay->>'amount')::numeric > 0 then
      insert into public.payments (business_id, sale_id, amount, method, cash_session_id, received_by, is_initial)
      values (p_business, v_sale, (pay->>'amount')::numeric, pay->>'method', v_session, auth.uid(), true);
      v_paid := v_paid + (pay->>'amount')::numeric;
      if pay->>'method' = 'cash' then v_cash := v_cash + (pay->>'amount')::numeric; end if;
    end if;
  end loop;
  if v_pre then
    if v_paid > v_total then raise exception 'El anticipo no puede ser mayor al total'; end if;
  elsif v_paid <> v_total then raise exception 'Los pagos (%) no cuadran con el total (%)', v_paid, v_total;
  end if;
  if v_cash > 0 then
    if coalesce(p_cash_received, v_cash) < v_cash then raise exception 'El efectivo recibido no alcanza'; end if;
    v_change := coalesce(p_cash_received, v_cash) - v_cash;
    update public.sales set cash_received = coalesce(p_cash_received, v_cash), change_given = v_change where id = v_sale;
  end if;

  if p_appointment is not null then
    update public.appointments set sale_id = v_sale, status = 'completed' where id = p_appointment and business_id = p_business and status in ('confirmed','completed');
    insert into public.appointment_events (business_id, appointment_id, type, created_by) values (p_business, p_appointment, 'cobrada', auth.uid());
  end if;

  return jsonb_build_object('sale_id', v_sale, 'folio', v_folio, 'subtotal', v_sub, 'tax', v_tax, 'total', v_total, 'change', v_change);
end $$;

revoke execute on function public.register_pos_sale(uuid, jsonb, jsonb, numeric, text, text, text, uuid, jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function public.register_pos_sale(uuid, jsonb, jsonb, numeric, text, text, text, uuid, jsonb) from anon'; end if;
end $$;
grant execute on function public.register_pos_sale(uuid, jsonb, jsonb, numeric, text, text, text, uuid, jsonb) to authenticated, service_role;

-- Devoluciones: un combo regresa al inventario cada producto que incluía; una pieza gratis (2x1) se puede devolver sin dinero
create or replace function public.register_sale_return(
  p_sale uuid, p_items jsonb, p_reason text, p_reason_text text, p_restock boolean, p_refund numeric, p_method text, p_id uuid default null, p_exchange jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.sales; si public.sale_items; it jsonb; v_ret uuid := coalesce(p_id, gen_random_uuid()); v_folio int;
  v_qty numeric(12,3); v_done numeric(12,3); v_amount numeric(12,2); v_items numeric(12,2) := 0; v_refund numeric(12,2);
  v_session uuid; v_stock_opt uuid; pr public.products; v_count int := 0; cx jsonb;
  v_credit numeric(12,2) := 0; v_exp numeric(12,2); v_used numeric(12,2) := 0; v_diff numeric(12,2); v_pays jsonb; v_new jsonb; v_xsale uuid; v_xtotal numeric(12,2) := 0;
begin
  -- Misma devolución enviada dos veces (por ejemplo, al volver la señal): no se repite
  if exists (select 1 from public.sale_returns where id = v_ret) then
    return (select jsonb_build_object('return_id', id, 'folio', folio, 'refund', refund_amount) from public.sale_returns where id = v_ret);
  end if;
  select * into s from public.sales where id = p_sale for update;
  if not found or not public.can_manage(s.business_id) then raise exception 'Solo el dueño o un administrador pueden hacer devoluciones'; end if;
  if s.status = 'cancelled' then raise exception 'Esta venta está cancelada'; end if;
  if p_reason not in ('damaged','wrong','other') then raise exception 'Elige el motivo'; end if;
  if p_reason = 'other' and length(trim(coalesce(p_reason_text, ''))) < 3 then raise exception 'Escribe el motivo'; end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then raise exception 'Elige qué productos se devuelven'; end if;

  v_folio := public.next_folio(s.business_id, 'return');
  insert into public.sale_returns (id, business_id, sale_id, folio, reason, reason_text, restock, created_by)
  values (v_ret, s.business_id, s.id, v_folio, p_reason, nullif(left(trim(coalesce(p_reason_text, '')), 200), ''), coalesce(p_restock, false), auth.uid());

  for it in select * from jsonb_array_elements(p_items) loop
    v_qty := (it->>'qty')::numeric;
    if v_qty is null or v_qty <= 0 then continue; end if;
    select * into si from public.sale_items where id = (it->>'sale_item_id')::uuid and sale_id = s.id;
    if not found then raise exception 'Ese producto no es de este ticket'; end if;
    select coalesce(sum(r.qty), 0) into v_done from public.sale_return_items r where r.sale_item_id = si.id;
    if v_qty > si.qty - v_done then raise exception 'De % solo quedan % por devolver', si.title, trim(to_char(si.qty - v_done, 'FM999999990.###')); end if;
    v_amount := round(si.line_total * v_qty / si.qty, 2);
    v_items := v_items + v_amount;
    insert into public.sale_return_items (business_id, return_id, sale_item_id, title, qty, amount) values (s.business_id, v_ret, si.id, si.title, v_qty, v_amount);
    v_count := v_count + 1;
    -- Combo: regresa cada producto que incluía
    if coalesce(p_restock, false) and si.product_id is null and si.deal_id is not null then
      for cx in select * from jsonb_array_elements(si.options) loop
        if coalesce(cx->>'product_id', '') = '' then continue; end if;
        select * into pr from public.products where id = (cx->>'product_id')::uuid;
        if found and pr.track_stock then
          insert into public.inventory_movements (business_id, product_id, option_id, qty, reason, ref_table, ref_id, created_by)
          values (s.business_id, pr.id, nullif(cx->>'option_id', '')::uuid, v_qty * coalesce((cx->>'qty')::numeric, 1), 'return', 'sale_returns', v_ret, auth.uid());
        end if;
      end loop;
    end if;
    -- Regresa al inventario solo si se puede volver a vender
    if coalesce(p_restock, false) and si.product_id is not null then
      select * into pr from public.products where id = si.product_id;
      if found and pr.track_stock then
        select m.option_id into v_stock_opt from public.inventory_movements m
          where m.ref_table = 'sales' and m.ref_id = s.id and m.product_id = si.product_id and m.reason in ('sale','quote_sale') limit 1;
        insert into public.inventory_movements (business_id, product_id, option_id, qty, reason, ref_table, ref_id, created_by)
        values (s.business_id, si.product_id, v_stock_opt, v_qty, 'return', 'sale_returns', v_ret, auth.uid());
      end if;
    end if;
  end loop;
  if v_count = 0 then raise exception 'Elige qué productos se devuelven'; end if;

  select id into v_session from public.cash_sessions where business_id = s.business_id and closed_at is null;
  if jsonb_array_length(coalesce(p_exchange->'items', '[]'::jsonb)) > 0 then
    -- Cambio por otro producto: lo devuelto queda como saldo a favor y paga la venta nueva; solo se cobra o regresa la diferencia
    if v_session is null then raise exception 'Abre la caja para hacer un cambio'; end if;
    v_credit := least(v_items, s.paid_total - s.returned_total);
    v_exp := (p_exchange->>'total')::numeric;
    if v_exp is null or v_exp <= 0 then raise exception 'Elige el producto nuevo'; end if;
    v_used := least(v_credit, v_exp);
    v_diff := v_exp - v_used;
    v_pays := jsonb_build_array(jsonb_build_object('method', 'exchange', 'amount', v_used));
    if v_diff > 0 then
      if p_method not in ('cash','card','transfer') then raise exception 'Indica cómo paga la diferencia'; end if;
      v_pays := v_pays || jsonb_build_array(jsonb_build_object('method', p_method, 'amount', v_diff));
    end if;
    v_new := public.register_pos_sale(s.business_id, p_exchange->'items', v_pays, case when p_method = 'cash' and v_diff > 0 then nullif(p_exchange->>'cash_received', '')::numeric end,
      s.customer_name, s.order_type, null, null, null);
    v_xsale := (v_new->>'sale_id')::uuid; v_xtotal := (v_new->>'total')::numeric;
    update public.sales set notes = 'Cambio del ticket V-' || lpad(s.folio::text, 4, '0') where id = v_xsale;
    v_refund := v_credit - v_used;                 -- lo que sobra del saldo a favor se le regresa
  else
    v_refund := coalesce(p_refund, v_items);
  end if;
  if v_refund < 0 then raise exception 'Cantidad inválida'; end if;
  if v_refund + v_used > s.paid_total - s.returned_total then
    raise exception 'Solo puedes devolver hasta % (lo que pagó el cliente)', to_char(s.paid_total - s.returned_total, 'FM$999,999,990.00');
  end if;
  if v_refund > 0 then
    if p_method not in ('cash','card','transfer') then raise exception 'Indica cómo se devuelve el dinero'; end if;
    if p_method = 'cash' and v_session is null then raise exception 'Abre la caja para devolver efectivo'; end if;
  end if;
  update public.sale_returns set items_total = v_items, refund_amount = v_refund,
    refund_method = case when v_refund > 0 then p_method end, cash_session_id = v_session,
    exchange_sale_id = v_xsale, exchange_total = v_xtotal, exchange_credit = v_used
  where id = v_ret;
  update public.sales set returned_total = returned_total + v_refund + v_used, returns_count = returns_count + 1 where id = s.id;
  return jsonb_build_object('return_id', v_ret, 'folio', v_folio, 'refund', v_refund, 'items_total', v_items,
    'exchange_sale_id', v_xsale, 'exchange_total', v_xtotal, 'credit', v_used, 'charged', v_xtotal - v_used);
end $$;
revoke execute on function public.register_sale_return(uuid, jsonb, text, text, boolean, numeric, text, uuid, jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function public.register_sale_return(uuid, jsonb, text, text, boolean, numeric, text, uuid, jsonb) from anon'; end if;
end $$;
grant execute on function public.register_sale_return(uuid, jsonb, text, text, boolean, numeric, text, uuid, jsonb) to authenticated, service_role;
