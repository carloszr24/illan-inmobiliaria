import { NextRequest, NextResponse } from 'next/server'
import {
  adminAccessDeniedResponse,
  applyAdminSecurityHeaders,
  isAdminIpAllowed,
} from '@/lib/admin-security'
import { AGENT, CONTACT } from '@/lib/contact'

/**
 * WEB EN PAUSA. Mientras la fecha actual sea anterior a esta, el sitio público responde con una página
 * de aviso (503 + Retry-After + noindex, la forma correcta de decirle a Google "vuelvo en unas semanas").
 * El panel /admin y sus APIs siguen funcionando para poder cargar inmuebles durante la pausa.
 *
 * Reabrir antes de tiempo: variable SITE_PAUSED_UNTIL=off en Vercel (y redeploy).
 * Cambiar la fecha: SITE_PAUSED_UNTIL=2027-02-15 (o editar DEFAULT_REOPEN_DATE).
 */
const DEFAULT_REOPEN_DATE = '2027-02-01'

function reopenDate(): Date | null {
  const raw = process.env.SITE_PAUSED_UNTIL?.trim() || DEFAULT_REOPEN_DATE
  if (['off', 'false', 'no', '0'].includes(raw.toLowerCase())) return null
  const d = new Date(`${raw}T00:00:00+01:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

const ADMIN_PATH = /^\/(admin|api\/(admin|propiedades|uploads|leads))(\/|$)/

function pausedResponse(until: Date): NextResponse {
  const when = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' }).format(until)
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${AGENT.name} · Volvemos pronto</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b4a1f;color:#fff;font-family:system-ui,sans-serif;text-align:center;padding:24px}
main{max-width:520px}h1{font-size:2rem;margin:0 0 12px}p{line-height:1.6;color:#e6f0e8}a{color:#e8de2c}.b{border-top:3px solid #e8de2c;margin-top:28px;padding-top:20px}</style></head>
<body><main><h1>${AGENT.name}</h1><p>Nuestra web está en pausa y volverá en ${when}.</p>
<div class="b"><p>Seguimos atendiendo por teléfono y correo:<br><a href="tel:${CONTACT.phone.e164}">${CONTACT.phone.display}</a><br><a href="mailto:${CONTACT.email}">${CONTACT.email}</a></p></div></main></body></html>`
  return new NextResponse(html, {
    status: 503,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Retry-After': String(Math.max(3600, Math.round((until.getTime() - Date.now()) / 1000))),
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}

/**
 * Proxy (antes "middleware"): pausa del sitio, filtro de IP opcional y cabeceras de seguridad para el admin.
 * La comprobación real de sesión se hace en cada API route (isAdminRequest) y en
 * AdminAuthGuard para las páginas /admin/*.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const isAdminArea = ADMIN_PATH.test(pathname)

  const until = reopenDate()
  if (until && Date.now() < until.getTime()) {
    // Las APIs solo pasan con la cookie de sesión de admin (la validez real la comprueba cada ruta):
    // así el formulario público de contacto y el catálogo público quedan cerrados.
    const hasAdminCookie = request.cookies.has('illan_admin')
    const allowed = pathname.startsWith('/admin') || (isAdminArea && hasAdminCookie) || pathname === '/api/admin/login'
    if (!allowed) return pausedResponse(until)
  }

  if (!isAdminArea) return NextResponse.next()
  if (!isAdminIpAllowed(request)) return adminAccessDeniedResponse(403)
  return applyAdminSecurityHeaders(NextResponse.next())
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|_next/data|favicon.ico|icon.svg).*)'],
}
