-- Cambio de producto en una devolución: el cliente regresa el producto 1 y se lleva el producto 2.
-- Lo devuelto se vuelve saldo a favor ("exchange") que paga la venta nueva; se cobra o regresa solo la diferencia.
-- El inventario se mueve con la devolución (entra lo devuelto) y con la venta nueva (sale lo que se lleva).

alter table public.payments drop constraint if exists payments_method_check;
alter table public.payments add constraint payments_method_check check (method in ('cash','card','transfer','exchange'));

alter table public.sale_returns add column if not exists exchange_sale_id uuid references public.sales(id) on delete set null;
alter table public.sale_returns add column if not exists exchange_total numeric(12,2) not null default 0;   -- total de la venta nueva
alter table public.sale_returns add column if not exists exchange_credit numeric(12,2) not null default 0;  -- saldo a favor usado

drop function if exists public.register_sale_return(uuid, jsonb, text, text, boolean, numeric, text, uuid);
create or replace function public.register_sale_return(
  p_sale uuid, p_items jsonb, p_reason text, p_reason_text text, p_restock boolean, p_refund numeric, p_method text, p_id uuid default null, p_exchange jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.sales; si public.sale_items; it jsonb; v_ret uuid := coalesce(p_id, gen_random_uuid()); v_folio int;
  v_qty numeric(12,3); v_done numeric(12,3); v_amount numeric(12,2); v_items numeric(12,2) := 0; v_refund numeric(12,2);
  v_session uuid; v_stock_opt uuid; pr public.products;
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
  if v_items = 0 then raise exception 'Elige qué productos se devuelven'; end if;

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

-- Corte de caja: el saldo a favor de un cambio no es dinero nuevo; se informa aparte
create or replace function public.cash_session_summary(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.cash_sessions; r jsonb;
begin
  select * into s from public.cash_sessions where id = p_session;
  if not found or not (public.is_member(s.business_id) or public.is_super_admin()) then raise exception 'Sin permiso'; end if;
  select jsonb_build_object(
    'opening', s.opening_float,
    'sales_cash', coalesce(sum(amount) filter (where method = 'cash' and is_initial), 0),
    'sales_card', coalesce(sum(amount) filter (where method = 'card' and is_initial), 0),
    'sales_transfer', coalesce(sum(amount) filter (where method = 'transfer' and is_initial), 0),
    'sales_total', coalesce(sum(amount) filter (where is_initial and method <> 'exchange'), 0),
    'sales_count', count(distinct sale_id) filter (where is_initial),
    'abonos_cash', coalesce(sum(amount) filter (where method = 'cash' and not is_initial), 0),
    'abonos_other', coalesce(sum(amount) filter (where method in ('card','transfer') and not is_initial), 0),
    'cash_payments', coalesce(sum(amount) filter (where method = 'cash'), 0)
  ) into r from public.payments where cash_session_id = s.id;
  r := r || (select jsonb_build_object(
    'cash_in', coalesce(sum(amount) filter (where type = 'in'), 0),
    'cash_out', coalesce(sum(amount) filter (where type = 'out'), 0)) from public.cash_movements where cash_session_id = s.id);
  r := r || (select jsonb_build_object(
    'refunds_cash', coalesce(sum(refund_amount) filter (where refund_method = 'cash'), 0),
    'refunds_other', coalesce(sum(refund_amount) filter (where refund_method in ('card','transfer')), 0),
    'returns_count', count(*) filter (where exchange_sale_id is null),
    'exchanges_count', count(*) filter (where exchange_sale_id is not null),
    'exchange_credit', coalesce(sum(exchange_credit), 0)) from public.sale_returns where cash_session_id = s.id);
  r := r || jsonb_build_object('expected',
    s.opening_float + (r->>'cash_payments')::numeric + (r->>'cash_in')::numeric - (r->>'cash_out')::numeric - (r->>'refunds_cash')::numeric);
  return r;
end $$;

-- Movimientos del turno, en orden: ventas, devoluciones, cambios, entradas y retiros
create or replace function public.cash_session_moves(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s public.cash_sessions;
begin
  select * into s from public.cash_sessions where id = p_session;
  if not found or not (public.is_member(s.business_id) or public.is_super_admin()) then raise exception 'Sin permiso'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('kind', case when exists (select 1 from public.sale_returns r where r.exchange_sale_id = v.id) then 'exchange_sale' else 'sale' end,
      'id', v.id, 'folio', v.folio, 'at', v.created_at, 'label', coalesce(v.customer_name, ''), 'status', v.status,
      'amount', coalesce((select sum(p.amount) from public.payments p where p.sale_id = v.id and p.is_initial and p.method <> 'exchange'), 0),
      'methods', (select string_agg(distinct p.method, ',') from public.payments p where p.sale_id = v.id and p.is_initial and p.method <> 'exchange')) as x
      from public.sales v where v.cash_session_id = s.id
    union all
    select jsonb_build_object('kind', case when r.exchange_sale_id is null then 'return' else 'exchange' end, 'id', r.sale_id, 'folio', v.folio, 'at', r.created_at,
      'label', case r.reason when 'damaged' then 'Producto dañado' when 'wrong' then 'Error al despachar / cambio' else coalesce(r.reason_text, 'Otro motivo') end,
      'amount', r.refund_amount, 'methods', r.refund_method)
      from public.sale_returns r join public.sales v on v.id = r.sale_id where r.cash_session_id = s.id
    union all
    select jsonb_build_object('kind', case when m.type = 'in' then 'cash_in' else 'cash_out' end, 'at', m.created_at, 'label', coalesce(m.reason, ''), 'amount', m.amount, 'methods', 'cash')
      from public.cash_movements m where m.cash_session_id = s.id
  ) t(x)), '[]'::jsonb);
end $$;
grant execute on function public.cash_session_moves(uuid) to authenticated, service_role;
