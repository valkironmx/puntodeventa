-- Color del sistema: el amarillo original es el valor por defecto. Un solo color pinta panel y página pública.
alter table public.businesses alter column accent_color set default '#FFC83D';
alter table public.businesses alter column accent_auto set default false;
-- Negocios que nunca eligieron color (traían el verde de fábrica en automático) quedan con el amarillo original
update public.businesses set accent_color = '#FFC83D', accent_auto = false where accent_auto and upper(accent_color) = '#1F8A6B';
update public.businesses set accent_auto = false where accent_auto;
