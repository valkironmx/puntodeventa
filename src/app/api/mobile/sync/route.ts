import { applyOps, bearer, cors, ctxFromToken, handle, opsSchema, snapshot } from '@/lib/mobile'

export const dynamic = 'force-dynamic'
export const maxDuration = 120
export const OPTIONS = (req: Request) => new Response(null, { status: 204, headers: cors(req) })

// Recibe lo que se hizo sin conexión (en orden) y regresa el resultado de cada operación y los datos al día
export const POST = (req: Request) => handle(req, async () => {
  const ctx = await ctxFromToken(bearer(req))
  const body = (await req.json()) as { ops?: unknown }
  const ops = opsSchema.parse(body.ops ?? [])
  const results = await applyOps(ctx, ops)
  // Los datos se arman de nuevo con el negocio ya actualizado (p. ej. si se cambió el modo o el nombre)
  return { results, snapshot: await snapshot(ops.length ? await ctxFromToken(bearer(req)) : ctx) }
})
