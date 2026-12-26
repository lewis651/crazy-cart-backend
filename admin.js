import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { pool } from './db.js'
import { requireAdmin, requireAllowedOrigin, requireAuthenticatedUser } from './security.js'

const router = express.Router()
const adminMessageLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many admin messages. Please wait before replying again.' },
})

function validateMessage(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 2000
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
    throw Object.assign(new Error('Enter a message of up to 2,000 characters.'), { status: 400 })
  }
  return value.trim()
}

router.use((request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})
router.use(requireAllowedOrigin, requireAuthenticatedUser, requireAdmin)

router.get('/dashboard', async (_request, response) => {
  const [
    statsResult,
    ordersResult,
    customizationsResult,
    contactsResult,
    chatsResult,
  ] = await Promise.all([
    pool.query(`
      SELECT
        (SELECT COUNT(*) FROM users WHERE role = 'customer')::text AS registered_users,
        (SELECT COUNT(*) FROM orders)::text AS total_orders,
        (SELECT COALESCE(SUM(amount_due_cents), 0) FROM orders)::text AS total_amount_due_cents,
        (SELECT COUNT(*) FROM orders WHERE payment_plan = 'reserve')::text AS reserve_orders,
        (SELECT COUNT(*) FROM customization_requests)::text AS customization_requests,
        (SELECT COUNT(*) FROM contact_submissions)::text AS contact_submissions,
        (SELECT COUNT(*) FROM chat_conversations)::text AS chat_conversations
    `),
    pool.query(`
      SELECT o.id, o.contact_name AS name, o.contact_email AS email, o.phone,
        o.address_line1 AS "addressLine1", o.address_line2 AS "addressLine2",
        o.city, o.region, o.postal_code AS "postalCode", o.country,
        o.payment_plan AS "paymentPlan", o.payment_method AS "paymentMethod",
        o.subtotal_cents AS "subtotalCents", o.amount_due_cents AS "amountDueCents",
        o.created_at AS "createdAt",
        COALESCE(json_agg(json_build_object(
          'name', oi.product_name, 'quantity', oi.quantity,
          'unitPriceCents', oi.unit_price_cents
        ) ORDER BY oi.id) FILTER (WHERE oi.id IS NOT NULL), '[]') AS items
      FROM orders o
      LEFT JOIN order_items oi ON oi.order_id = o.id
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT 100
    `),
    pool.query(`
      SELECT cr.id, cr.order_id AS "orderId", cr.selected_cart_slugs AS "cartSlugs",
        cr.design_description AS description, cr.image_content_type AS "imageContentType",
        cardinality(cr.selected_cart_slugs) * 50000 AS "customizationFeeCents",
        cr.created_at AS "createdAt", u.name, u.email,
        '/api/admin/customizations/' || cr.id || '/design' AS "designUrl"
      FROM customization_requests cr
      JOIN users u ON u.id = cr.user_id
      ORDER BY cr.created_at DESC
      LIMIT 100
    `),
    pool.query(`
      SELECT id, name, email, order_reference AS "orderReference", message,
        created_at AS "createdAt"
      FROM contact_submissions ORDER BY created_at DESC LIMIT 100
    `),
    pool.query(`
      SELECT c.id, c.user_id AS "userId", u.name, u.email,
        c.created_at AS "createdAt", c.updated_at AS "updatedAt",
        (SELECT body FROM chat_messages m
         WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS "lastMessage",
        (SELECT sender_role FROM chat_messages m
         WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS "lastSenderRole"
      FROM chat_conversations c
      JOIN users u ON u.id = c.user_id
      ORDER BY c.updated_at DESC
      LIMIT 100
    `),
  ])
  response.json({
    admin: { name: _request.authUser.name, email: _request.authUser.email },
    stats: statsResult.rows[0],
    orders: ordersResult.rows,
    customizations: customizationsResult.rows,
    contacts: contactsResult.rows,
    chats: chatsResult.rows,
  })
})

router.get('/customizations/:id/design', async (request, response) => {
  if (!/^\d{1,18}$/.test(request.params.id)) {
    response.status(404).json({ error: 'Design image not found.' })
    return
  }
  const result = await pool.query(
    'SELECT design_image, image_content_type FROM customization_requests WHERE id = $1',
    [request.params.id],
  )
  if (!result.rowCount) {
    response.status(404).json({ error: 'Design image not found.' })
    return
  }
  response.set('Content-Type', result.rows[0].image_content_type)
  response.set('X-Content-Type-Options', 'nosniff')
  response.set('Content-Disposition', 'inline')
  response.send(result.rows[0].design_image)
})

router.get('/chat/:conversationId', async (request, response) => {
  if (!/^\d{1,18}$/.test(request.params.conversationId)) {
    response.status(404).json({ error: 'Conversation not found.' })
    return
  }
  const result = await pool.query(
    `SELECT id, sender_role AS role, sender_name AS name, body, created_at
     FROM (
       SELECT m.id, m.sender_role, m.sender_name, m.body, m.created_at
       FROM chat_messages m
       JOIN chat_conversations c ON c.id = m.conversation_id
       WHERE c.id = $1
       ORDER BY m.id DESC
       LIMIT 100
     ) recent_messages ORDER BY id`,
    [request.params.conversationId],
  )
  const exists = await pool.query('SELECT 1 FROM chat_conversations WHERE id = $1', [request.params.conversationId])
  if (!exists.rowCount) {
    response.status(404).json({ error: 'Conversation not found.' })
    return
  }
  response.json({ messages: result.rows })
})

router.post('/chat/:conversationId/messages', adminMessageLimiter, async (request, response) => {
  if (!/^\d{1,18}$/.test(request.params.conversationId)) {
    response.status(404).json({ error: 'Conversation not found.' })
    return
  }
  const body = validateMessage(request.body?.message)
  const result = await pool.query(
    `INSERT INTO chat_messages (conversation_id, sender_role, sender_name, body)
     SELECT id, 'admin', $2, $3 FROM chat_conversations WHERE id = $1
     RETURNING id, sender_role AS role, sender_name AS name, body, created_at`,
    [request.params.conversationId, request.authUser.name, body],
  )
  if (!result.rowCount) {
    response.status(404).json({ error: 'Conversation not found.' })
    return
  }
  await pool.query(
    'UPDATE chat_conversations SET updated_at = NOW() WHERE id = $1',
    [request.params.conversationId],
  )
  response.status(201).json({ message: result.rows[0] })
})

export default router
