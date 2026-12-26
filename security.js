import { createHash } from 'node:crypto'
import { pool } from './db.js'

export const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000

const isProduction = process.env.NODE_ENV === 'production'
const sessionCookieName = isProduction ? '__Host-crazycart_session' : 'crazycart_session'
const sessionCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'lax',
  path: '/',
}

export function hashSessionToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function getSessionToken(request) {
  const prefix = `${sessionCookieName}=`
  const cookie = request.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
  return cookie ? cookie.slice(prefix.length) : null
}

export function setSessionCookie(response, token) {
  response.cookie(sessionCookieName, token, {
    ...sessionCookieOptions,
    maxAge: sessionLifetimeMs,
  })
}

export function clearSessionCookie(response) {
  response.clearCookie(sessionCookieName, sessionCookieOptions)
}

export function requireAllowedOrigin(request, response, next) {
  const origin = request.get('origin')
  const allowedOrigin = process.env.APP_ORIGIN || 'http://localhost:5173'
  const localDevelopmentOrigin = process.env.NODE_ENV !== 'production'
    && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin || '')

  if (origin && origin !== allowedOrigin && !localDevelopmentOrigin) {
    response.status(403).json({ error: 'Request origin is not allowed.' })
    return
  }
  next()
}

export async function getSessionUser(request) {
  const token = getSessionToken(request)
  if (!token) return null

  const result = await pool.query(
    `SELECT users.id, users.name, users.email, users.role
     FROM auth_sessions
     JOIN users ON users.id = auth_sessions.user_id
     WHERE auth_sessions.token_hash = $1 AND auth_sessions.expires_at > NOW()`,
    [hashSessionToken(token)],
  )
  return result.rows[0] || null
}

export async function requireAuthenticatedUser(request, response, next) {
  if (!pool) {
    response.status(503).json({
      error: 'Authentication is unavailable until DATABASE_URL is configured in backend/.env.',
    })
    return
  }

  const user = await getSessionUser(request)
  if (!user) {
    clearSessionCookie(response)
    response.status(401).json({ error: 'Sign in to place an order.' })
    return
  }
  request.authUser = user
  next()
}

export function requireAdmin(request, response, next) {
  if (request.authUser?.role !== 'admin') {
    response.status(403).json({ error: 'Administrator access is required.' })
    return
  }
  next()
}
