-- Pedidos con "Precios + IVA": p_extra.plus_tax suma el IVA a los precios (por defecto vienen con IVA incluido).
-- ───────── Cobro en caja con ofertas ─────────
-- p_items: partidas normales y combos ({deal_id, qty, components: {product_id: [option_ids]}}).
-- p_extra.deals: ofertas N×M que la caja aplicó; p_extra.at: hora en que se hizo la venta (ventas sin internet).
create or replace function public.register_pos_sale(
  p_business uuid, p_items jsonb, p_payments jsonb, p_cash_received numeric default null,
  p_customer_name text default null, p_order_type text default 'mostrador', p_table_label text default null,
  p_appointment uuid default null, p_extra jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_list numeric(12,2); v_pre boolean := coalesce((p_extra->>'preorder')::boolean, false);
  -- Pedido con "Precios + IVA": el IVA se suma al precio en vez de venir incluido
  v_plus boolean := coalesce((p_extra->>'preorder')::boolean, false) and coalesce((p_extra->>'plus_tax')::boolean, false);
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
      if v_plus and v_mode = 'included' then v_mode := 'plus'; end if;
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
      if v_plus and v_mode = 'included' then v_mode := 'plus'; end if;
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
      if v_plus and v_mode = 'included' then v_mode := 'plus'; end if;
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
