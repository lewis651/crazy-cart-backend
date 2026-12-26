import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { pool } from './db.js'
import { requireAllowedOrigin, requireAuthenticatedUser } from './security.js'

const router = express.Router()
const messageLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'You are sending messages too quickly. Please wait a few minutes.' },
})

router.use((_request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})

function validateMessage(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw Object.assign(new Error('Enter a message of up to 2,000 characters.'), { status: 400 })
  }
  return value.trim()
}

router.use(requireAllowedOrigin, requireAuthenticatedUser)

router.get('/', async (request, response) => {
  response.set('Cache-Control', 'no-store')
  const conversationResult = await pool.query(
    'SELECT id FROM chat_conversations WHERE user_id = $1',
    [request.authUser.id],
  )
  if (!conversationResult.rowCount) {
    response.json({ conversationId: null, messages: [] })
    return
  }
  const conversationId = conversationResult.rows[0].id
  const messages = await pool.query(
    `SELECT id, sender_role AS role, sender_name AS name, body, created_at
     FROM (
       SELECT id, sender_role, sender_name, body, created_at
       FROM chat_messages
       WHERE conversation_id = $1
       ORDER BY id DESC
       LIMIT 100
     ) recent_messages
     ORDER BY id`,
    [conversationId],
  )
  response.json({ conversationId: String(conversationId), messages: messages.rows })
})

router.post('/messages', messageLimiter, async (request, response) => {
  const body = validateMessage(request.body?.message)
  const conversation = await pool.query(
    `INSERT INTO chat_conversations (user_id) VALUES ($1)
     ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [request.authUser.id],
  )
  const conversationId = conversation.rows[0].id
  const result = await pool.query(
    `INSERT INTO chat_messages (conversation_id, sender_role, sender_name, body)
     VALUES ($1, 'customer', $2, $3)
     RETURNING id, sender_role AS role, sender_name AS name, body, created_at`,
    [conversationId, request.authUser.name, body],
  )
  response.status(201).json({
    conversationId: String(conversationId),
    message: result.rows[0],
  })
})

export default router
