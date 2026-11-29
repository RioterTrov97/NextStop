// Capacitor serves the bundled app from these origins (iOS, Android), plus plain localhost for development. The web
// PWA calls the Worker on its own origin and needs none of this. Exact matches only, never '*'.
export const ALLOWED_ORIGINS = new Set(['capacitor://localhost', 'https://localhost', 'http://localhost'])

export function allowedOrigin(request: Request): string | undefined {
  const origin = request.headers.get('Origin')
  return origin && ALLOWED_ORIGINS.has(origin) ? origin : undefined
}

/** A copy of the response with CORS headers for the request's origin; cache hits have immutable headers, hence the copy. */
export function withCors(request: Request, res: Response): Response {
  const out = new Response(res.body, res)
  out.headers.append('Vary', 'Origin')
  const origin = allowedOrigin(request)
  if (origin) out.headers.set('Access-Control-Allow-Origin', origin)
  return out
}

/** The answer to an OPTIONS preflight from an allowed origin; undefined for any other origin. */
export function preflight(request: Request): Response | undefined {
  const origin = allowedOrigin(request)
  if (!origin) return undefined
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    },
  })
}
