import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { pool } from './db.js'
import {
  clearSessionCookie,
  getSessionToken,
  getSessionUser,
  hashSessionToken,
  requireAllowedOrigin,
  setSessionCookie,
  sessionLifetimeMs,
} from './security.js'

const router = express.Router()
const scrypt = promisify(scryptCallback)
const passwordKeyLength = 64
const passwordSaltLength = 16
const scryptOptions = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function requireDatabase(_request, response, next) {
  if (!pool) {
    response.status(503).json({
      error: 'Authentication is unavailable until DATABASE_URL is configured in backend/.env.',
    })
    return
  }
  next()
}

function rateLimiter(message) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: message },
  })
}

const registrationLimiter = rateLimiter('Too many sign-up attempts. Try again later.')
const loginLimiter = rateLimiter('Too many login attempts. Try again later.')

function validateEmail(value) {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Enter a valid email address.')
  }
  const email = value.trim().toLowerCase()
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Enter a valid email address.')
  }
  return email
}

function validatePassword(value, isRegistration) {
  if (typeof value !== 'string' || value.length > 128) {
    throw new HttpError(400, 'Password must be 128 characters or fewer.')
  }
  if (isRegistration && value.length < 12) {
    throw new HttpError(400, 'Password must be at least 12 characters.')
  }
  if (!isRegistration && value.length === 0) {
    throw new HttpError(400, 'Enter your password.')
  }
  return value
}

function validateName(value) {
  if (typeof value !== 'string') {
    throw new HttpError(400, 'Enter your name.')
  }
  const name = value.trim()
  if (name.length === 0 || name.length > 100 || /[\u0000-\u001f\u007f]/.test(name)) {
    throw new HttpError(400, 'Name must be between 1 and 100 characters.')
  }
  return name
}

async function hashPassword(password) {
  const salt = randomBytes(passwordSaltLength)
  const key = await scrypt(password, salt, passwordKeyLength, scryptOptions)
  return {
    salt: salt.toString('base64url'),
    hash: key.toString('base64url'),
  }
}

async function verifyPassword(password, saltText, hashText) {
  const salt = Buffer.from(saltText, 'base64url')
  const expected = Buffer.from(hashText, 'base64url')
  if (salt.length !== passwordSaltLength || expected.length !== passwordKeyLength) {
    return false
  }
  const actual = await scrypt(password, salt, passwordKeyLength, scryptOptions)
  return timingSafeEqual(actual, expected)
}

async function createSession(userId, response) {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + sessionLifetimeMs)
  await pool.query('DELETE FROM auth_sessions WHERE expires_at <= NOW()')
  await pool.query(
    'INSERT INTO auth_sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, hashSessionToken(token), expiresAt],
  )
  setSessionCookie(response, token)
}

router.use((_request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})
router.use(requireDatabase, requireAllowedOrigin)

router.post('/register', registrationLimiter, async (request, response) => {
  const name = validateName(request.body?.name)
  const email = validateEmail(request.body?.email)
  const password = validatePassword(request.body?.password, true)
  const { salt, hash } = await hashPassword(password)

  let result
  try {
    result = await pool.query(
      `INSERT INTO users (name, email, password_hash, password_salt)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role`,
      [name, email, hash, salt],
    )
  } catch (error) {
    if (error.code === '23505') {
      response.status(409).json({ error: 'An account with this email already exists.' })
      return
    }
    throw error
  }

  const user = result.rows[0]
  await createSession(user.id, response)
  response.status(201).json({ user })
})

router.post('/login', loginLimiter, async (request, response) => {
  const email = validateEmail(request.body?.email)
  const password = validatePassword(request.body?.password, false)
  const result = await pool.query(
    'SELECT id, name, email, password_hash, password_salt, role FROM users WHERE email = $1',
    [email],
  )
  const user = result.rows[0]

  if (!user) {
    await scrypt(password, Buffer.alloc(passwordSaltLength), passwordKeyLength, scryptOptions)
    response.status(401).json({ error: 'Email or password is incorrect.' })
    return
  }

  const passwordMatches = await verifyPassword(password, user.password_salt, user.password_hash)
  if (!passwordMatches) {
    response.status(401).json({ error: 'Email or password is incorrect.' })
    return
  }

  await createSession(user.id, response)
  response.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } })
})

router.get('/me', async (request, response) => {
  const user = await getSessionUser(request)
  if (!user) {
    clearSessionCookie(response)
    response.status(401).json({ error: 'Not signed in.' })
    return
  }
  response.json({ user })
})

router.post('/logout', async (request, response) => {
  const token = getSessionToken(request)
  if (token) {
    await pool.query('DELETE FROM auth_sessions WHERE token_hash = $1', [hashSessionToken(token)])
  }
  clearSessionCookie(response)
  response.status(204).end()
})

export default router
