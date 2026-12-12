// Crea (o reutiliza) un plan "Ilimitado" y un negocio de pruebas con ese plan, y deja al dueño con una invitación.
//   node --env-file=.env.supabase scripts/crear-licencia.mjs correo@dominio.com slug "Nombre del negocio"
import postgres from 'postgres'
import { randomBytes } from 'node:crypto'

const [email, slug = 'pruebas', name = 'Negocio de pruebas'] = process.argv.slice(2)
const direct = process.env.DATABASE_URL_DIRECT
if (!email || !direct) { console.error('Uso: crear-licencia.mjs correo [slug] [nombre]  (y DATABASE_URL_DIRECT en .env.supabase)'); process.exit(1) }
const m = /^postgres(?:ql)?:\/\/postgres:(.+)@db\.([a-z0-9]+)\.supabase\.co:5432\/(\w+)$/.exec(direct)
const pass = m ? encodeURIComponent(decodeURIComponent(m[1].trim())) : null
const urls = m ? [`postgresql://postgres.${m[2]}:${pass}@aws-1-us-east-1.pooler.supabase.com:5432/${m[3]}`, direct] : [direct]
let sql
for (const u of urls) { const s = postgres(u, { max: 1, ssl: 'require', prepare: false, connect_timeout: 15 }); try { await s`select 1`; sql = s; break } catch { await s.end({ timeout: 1 }).catch(() => {}) } }
if (!sql) { console.error('No se pudo conectar a Supabase'); process.exit(1) }

try {
  await sql`insert into public.plans (code, name, description, price, duration_days, max_employees, max_products, active, position)
    values ('ilimitado', 'Ilimitado', 'Licencia de pruebas: sin vencimiento ni límites', 0, 3650, 999, null, true, 99)
    on conflict (code) do update set max_employees = 999, max_products = null`
  const e = email.toLowerCase().trim()
  let [biz] = await sql`select id from public.businesses where slug = ${slug}`
  if (!biz) {
    ;[biz] = await sql.begin(async (tx) => {
      await tx`select set_config('request.jwt.claim.role', 'service_role', true)`
      const [sa] = await tx`select user_id from public.platform_admins limit 1`
      if (sa) await tx`select set_config('request.jwt.claim.sub', ${sa.user_id}, true), set_config('request.jwt.claims', ${JSON.stringify({ sub: sa.user_id, role: 'authenticated' })}, true)`
      const [x] = await tx`select public.create_business(${name}, ${slug}, ${e}, null, 'food', 'ilimitado') as id`
      return [x]
    })
  } else await sql`update public.businesses set plan = 'ilimitado', plan_expires_at = null, status = 'activo' where id = ${biz.id}`
  await sql`update public.businesses set plan = 'ilimitado', plan_expires_at = null, status = 'activo', onboarded = true where id = ${biz.id}`
  let [u] = await sql`select id, encrypted_password from auth.users where email = ${e}`
  if (!u) [u] = await sql`select app_auth.create_user(${e}, null) as id, null::text as encrypted_password`
  const [has] = await sql`select 1 from public.memberships where business_id = ${biz.id} and user_id = ${u.id}`
  if (!has) await sql`insert into public.memberships (business_id, user_id, role, display_name) values (${biz.id}, ${u.id}, 'owner', 'Valkirion')`
  let token = null
  if (!u.encrypted_password) {
    ;[{ token }] = await sql`insert into app_auth.invites (user_id, token) values (${u.id}, ${randomBytes(24).toString('hex')}) on conflict (user_id) do update set token = app_auth.invites.token returning token`
  }
  const app = (process.env.APP_URL || '').replace(/\/$/, '')
  console.log(`Listo. Negocio "${slug}" con plan Ilimitado para ${e}.`)
  console.log(token ? `Crea tu contraseña aquí: ${app}/invitacion/${token}` : 'El usuario ya tiene contraseña: entra normal.')
} catch (err) { console.error('Error:', err.message); process.exitCode = 1 } finally { await sql.end() }
