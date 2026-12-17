import { z } from 'zod'
import { cors, ctxFromToken, handle, mobileLogin, MobileError, snapshot } from '@/lib/mobile'
import { rateOk, TOO_MANY } from '@/lib/rate'

export const dynamic = 'force-dynamic'
export const maxDuration = 60
export const OPTIONS = (req: Request) => new Response(null, { status: 204, headers: cors(req) })

export const POST = (req: Request) => handle(req, async () => {
  const d = z.object({ email: z.string().trim().email('Escribe un correo válido'), password: z.string().min(1, 'Escribe tu contraseña').max(200), bare: z.boolean().optional() }).parse(await req.json())
  if (!(await rateOk('login', 30, 900, req.headers))) throw new MobileError(TOO_MANY, 429)
  const token = await mobileLogin(d.email, d.password)
  // La app nueva pide primero solo la sesión (respuesta inmediata) y después descarga sus datos
  if (d.bare) return { token }
  // Entrar rápido: solo lo esencial; el resto llega en la sincronización que la app hace enseguida
  return { token, snapshot: await snapshot(await ctxFromToken(token), { light: true }) }
})
