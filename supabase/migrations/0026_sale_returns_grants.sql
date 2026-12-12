-- Devoluciones: los miembros del negocio las leen (las políticas filtran por negocio); solo se escriben con register_sale_return.
grant select on public.sale_returns, public.sale_return_items to authenticated;
grant all on public.sale_returns, public.sale_return_items to service_role;
