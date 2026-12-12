-- Devoluciones, cambios y mermas sobre un ticket.
-- Motivos: producto dañado (merma: no regresa al inventario), error al despachar / cambio (regresa al inventario) u otro escrito a mano.
-- El dinero devuelto puede ser lo de los productos, otra cantidad o nada (solo cambio). El efectivo devuelto sale de la caja abierta.

alter table public.inventory_movements drop constraint if exists inventory_movements_reason_check;
alter table public.inventory_movements add constraint inventory_movements_reason_check check (reason in ('sale','adjust','cancel','quote_sale','return'));

alter table public.sales add column if not exists returned_total numeric(12,2) not null default 0;   -- dinero devuelto al cliente
alter table public.sales add column if not exists returns_count int not null default 0;

create table public.sale_returns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  folio int not null,
  reason text not null check (reason in ('damaged','wrong','other')),
  reason_text text,
  restock boolean not null default false,
  items_total numeric(12,2) not null default 0,        -- valor de los productos devueltos
  refund_amount numeric(12,2) not null default 0 check (refund_amount >= 0),
  refund_method text check (refund_method in ('cash','card','transfer')),
  cash_session_id uuid references public.cash_sessions(id) on delete set null,
  created_by uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.sale_returns (business_id, created_at desc);
create index on public.sale_returns (sale_id);
create index on public.sale_returns (cash_session_id);

create table public.sale_return_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  return_id uuid not null references public.sale_returns(id) on delete cascade,
  sale_item_id uuid not null references public.sale_items(id) on delete cascade,
  title text not null, qty numeric(12,3) not null check (qty > 0), amount numeric(12,2) not null default 0,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index on public.sale_return_items (sale_item_id);

alter table public.sale_returns enable row level security;
alter table public.sale_return_items enable row level security;
create policy sale_returns_select on public.sale_returns for select to authenticated using (public.is_member(business_id) or public.is_super_admin());
create policy sale_return_items_select on public.sale_return_items for select to authenticated using (public.is_member(business_id) or public.is_super_admin());

/* p_items: [{ "sale_item_id": uuid, "qty": número }]
   p_refund: null = devolver el valor de los productos; 0 = no se devuelve dinero; otro número = esa cantidad */
create or replace function public.register_sale_return(
  p_sale uuid, p_items jsonb, p_reason text, p_reason_text text, p_restock boolean, p_refund numeric, p_method text, p_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.sales; si public.sale_items; it jsonb; v_ret uuid := coalesce(p_id, gen_random_uuid()); v_folio int;
  v_qty numeric(12,3); v_done numeric(12,3); v_amount numeric(12,2); v_items numeric(12,2) := 0; v_refund numeric(12,2);
  v_session uuid; v_stock_opt uuid; pr public.products;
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

  v_refund := coalesce(p_refund, v_items);
  if v_refund < 0 then raise exception 'Cantidad inválida'; end if;
  if v_refund > s.paid_total - s.returned_total then
    raise exception 'Solo puedes devolver hasta % (lo que pagó el cliente)', to_char(s.paid_total - s.returned_total, 'FM$999,999,990.00');
  end if;
  select id into v_session from public.cash_sessions where business_id = s.business_id and closed_at is null;
  if v_refund > 0 then
    if p_method not in ('cash','card','transfer') then raise exception 'Indica cómo se devuelve el dinero'; end if;
    if p_method = 'cash' and v_session is null then raise exception 'Abre la caja para devolver efectivo'; end if;
  end if;
  update public.sale_returns set items_total = v_items, refund_amount = v_refund,
    refund_method = case when v_refund > 0 then p_method end, cash_session_id = v_session
  where id = v_ret;
  update public.sales set returned_total = returned_total + v_refund, returns_count = returns_count + 1 where id = s.id;
  return jsonb_build_object('return_id', v_ret, 'folio', v_folio, 'refund', v_refund, 'items_total', v_items);
end $$;
revoke execute on function public.register_sale_return(uuid, jsonb, text, text, boolean, numeric, text, uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function public.register_sale_return(uuid, jsonb, text, text, boolean, numeric, text, uuid) from anon'; end if;
end $$;
grant execute on function public.register_sale_return(uuid, jsonb, text, text, boolean, numeric, text, uuid) to authenticated, service_role;

-- Corte de caja: el efectivo devuelto se descuenta de lo esperado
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
    'sales_total', coalesce(sum(amount) filter (where is_initial), 0),
    'sales_count', count(distinct sale_id) filter (where is_initial),
    'abonos_cash', coalesce(sum(amount) filter (where method = 'cash' and not is_initial), 0),
    'abonos_other', coalesce(sum(amount) filter (where method <> 'cash' and not is_initial), 0),
    'cash_payments', coalesce(sum(amount) filter (where method = 'cash'), 0)
  ) into r from public.payments where cash_session_id = s.id;
  r := r || (select jsonb_build_object(
    'cash_in', coalesce(sum(amount) filter (where type = 'in'), 0),
    'cash_out', coalesce(sum(amount) filter (where type = 'out'), 0)) from public.cash_movements where cash_session_id = s.id);
  r := r || (select jsonb_build_object(
    'refunds_cash', coalesce(sum(refund_amount) filter (where refund_method = 'cash'), 0),
    'refunds_other', coalesce(sum(refund_amount) filter (where refund_method <> 'cash'), 0),
    'returns_count', count(*)) from public.sale_returns where cash_session_id = s.id);
  r := r || jsonb_build_object('expected',
    s.opening_float + (r->>'cash_payments')::numeric + (r->>'cash_in')::numeric - (r->>'cash_out')::numeric - (r->>'refunds_cash')::numeric);
  return r;
end $$;

-- Una venta con devoluciones ya no se cancela (el inventario se movería dos veces)
create or replace function public.cancel_sale(p_sale uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s public.sales;
begin
  select * into s from public.sales where id = p_sale for update;
  if not found or not public.can_delete(s.business_id) then raise exception 'Solo el dueño puede cancelar una venta'; end if;
  if s.status = 'cancelled' then return; end if;
  if s.returns_count > 0 then raise exception 'Esta venta ya tiene devoluciones. Usa Devolución para regresar lo que falte.'; end if;
  insert into public.inventory_movements (business_id, product_id, option_id, qty, reason, ref_table, ref_id, created_by)
  select m.business_id, m.product_id, m.option_id, -m.qty, 'cancel', 'sales', s.id, auth.uid()
  from public.inventory_movements m where m.ref_table = 'sales' and m.ref_id = s.id and m.reason in ('sale','quote_sale');
  update public.sales set status = 'cancelled' where id = s.id;
end $$;
