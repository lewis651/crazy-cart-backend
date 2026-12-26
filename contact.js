import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { pool } from './db.js'
import { requireAllowedOrigin } from './security.js'

const router = express.Router()
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many contact requests. Please try again later.' },
})

router.use((_request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})

function text(value, label, maxLength, required = true) {
  if (value === undefined || value === null || value === '') {
    if (!required) return null
    throw Object.assign(new Error(`Enter ${label}.`), { status: 400 })
  }
  if (typeof value !== 'string') {
    throw Object.assign(new Error(`Enter a valid ${label}.`), { status: 400 })
  }
  const normalized = value.trim()
  if (!normalized && required || normalized.length > maxLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(normalized)) {
    throw Object.assign(new Error(`Enter a valid ${label}.`), { status: 400 })
  }
  return normalized || null
}

router.post('/', requireAllowedOrigin, contactLimiter, async (request, response) => {
  if (!pool) {
    response.status(503).json({ error: 'Contact submissions are unavailable until the database is configured.' })
    return
  }
  if (request.body?.website) {
    response.status(400).json({ error: 'Could not submit this request.' })
    return
  }

  const name = text(request.body?.name, 'your name', 100)
  const email = text(request.body?.email, 'a valid email address', 254)
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    response.status(400).json({ error: 'Enter a valid email address.' })
    return
  }
  const orderReference = text(request.body?.orderReference, 'an order number', 100, false)
  const message = text(request.body?.message, 'a message', 5000)
  const result = await pool.query(
    `INSERT INTO contact_submissions (name, email, order_reference, message)
     VALUES ($1, $2, $3, $4) RETURNING id`,
    [name, email.toLowerCase(), orderReference, message],
  )
  response.status(201).json({ submitted: true, id: String(result.rows[0].id) })
})

export default router
