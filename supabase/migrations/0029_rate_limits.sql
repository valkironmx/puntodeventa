-- Límite de peticiones por dirección IP (anti-bots): inicio de sesión, pedidos y citas de la página pública.
create table if not exists app_auth.rate_hits (
  id bigint generated always as identity primary key,
  key text not null,
  at timestamptz not null default now()
);
create index if not exists rate_hits_key_idx on app_auth.rate_hits (key, at desc);
alter table app_auth.rate_hits enable row level security;
revoke all on app_auth.rate_hits from anon, authenticated;

-- Registra un intento y avisa si ya se pasó del límite dentro de la ventana. También limpia lo viejo.
create or replace function app_auth.rate_hit(p_key text, p_max int, p_seconds int) returns boolean
language plpgsql security definer set search_path = app_auth, pg_temp as $$
declare n int;
begin
  if random() < 0.02 then delete from app_auth.rate_hits where at < now() - interval '1 day'; end if;
  select count(*) into n from app_auth.rate_hits where key = p_key and at > now() - make_interval(secs => p_seconds);
  if n >= p_max then return false; end if;
  insert into app_auth.rate_hits (key) values (p_key);
  return true;
end $$;
revoke all on function app_auth.rate_hit(text, int, int) from public, anon, authenticated;
