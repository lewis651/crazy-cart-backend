import { createHash } from 'node:crypto'
import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { getCatalogItem } from './catalog.js'
import { pool } from './db.js'
import { requireAllowedOrigin, requireAuthenticatedUser } from './security.js'

const router = express.Router()
const orderLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many order attempts. Try again later.' },
})

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function requiredText(value, label, maxLength) {
  if (typeof value !== 'string') {
    throw new HttpError(400, `Enter ${label}.`)
  }
  const text = value.trim()
  if (!text || text.length > maxLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    throw new HttpError(400, `Enter a valid ${label}.`)
  }
  return text
}

function optionalText(value, label, maxLength) {
  if (value === undefined || value === null || value === '') return null
  return requiredText(value, label, maxLength)
}

function validateCustomization(value, items) {
  if (value === undefined || value === null) return null
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(400, 'Customization details are invalid.')
  }
  const description = requiredText(value.description, 'a customization description', 2000)
  if (!Array.isArray(value.cartSlugs) || value.cartSlugs.length === 0 || value.cartSlugs.length > 20) {
    throw new HttpError(400, 'Choose between 1 and 20 carts to customize.')
  }
  const itemQuantities = new Map(items.map((item) => [item.slug, item.quantity]))
  const cartSlugs = new Set()
  for (const slug of value.cartSlugs) {
    const product = getCatalogItem(slug)
    if (typeof slug !== 'string' || cartSlugs.has(slug) || !product || product.type !== 'cart' || !product.available) {
      throw new HttpError(400, 'One or more selected customization carts are invalid.')
    }
    cartSlugs.add(slug)
    if (!itemQuantities.has(slug)) {
      throw new HttpError(400, 'Add every selected customization cart to your cart before ordering.')
    }
  }
  if (typeof value.designImage !== 'string' || value.designImage.length > 3_000_000) {
    throw new HttpError(400, 'Upload a design image no larger than 2 MB.')
  }
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value.designImage)
  if (!match) throw new HttpError(400, 'Upload a JPEG, PNG, or WebP design image.')
  const image = Buffer.from(match[2], 'base64')
  if (image.length === 0 || image.length > 2 * 1024 * 1024 || image.toString('base64') !== match[2]) {
    throw new HttpError(400, 'Upload a design image no larger than 2 MB.')
  }
  const signatures = {
    'image/jpeg': image[0] === 0xff && image[1] === 0xd8 && image[2] === 0xff,
    'image/png': image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    'image/webp': image.toString('ascii', 0, 4) === 'RIFF' && image.toString('ascii', 8, 12) === 'WEBP',
  }
  if (!signatures[match[1]]) throw new HttpError(400, 'The uploaded design image is invalid.')
  return {
    description,
    cartSlugs: [...cartSlugs],
    imageContentType: match[1],
    image,
  }
}

export function validateOrder(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Order details are required.')
  }
  if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)) {
    throw new HttpError(400, 'A valid order request ID is required.')
  }
  if (!body.customer || typeof body.customer !== 'object' || Array.isArray(body.customer)) {
    throw new HttpError(400, 'Shipping information is required.')
  }

  const customer = {
    name: requiredText(body.customer.name, 'your name', 100),
    phone: requiredText(body.customer.phone, 'a phone number', 25),
    addressLine1: requiredText(body.customer.addressLine1, 'a street address', 200),
    addressLine2: optionalText(body.customer.addressLine2, 'an address line', 100),
    city: requiredText(body.customer.city, 'a city', 100),
    region: requiredText(body.customer.region, 'a state or region', 100),
    postalCode: requiredText(body.customer.postalCode, 'a postal code', 20),
    country: requiredText(body.customer.country, 'a country', 100),
  }

  if (!/^[+()\d\s.-]{7,25}$/.test(customer.phone)) {
    throw new HttpError(400, 'Enter a valid phone number.')
  }
  if (customer.postalCode.length < 3) {
    throw new HttpError(400, 'Enter a valid postal code.')
  }
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) {
    throw new HttpError(400, 'Your cart must contain between 1 and 100 different items.')
  }

  const seenSlugs = new Set()
  const items = body.items.map((item) => {
    if (!item || typeof item.slug !== 'string' || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) {
      throw new HttpError(400, 'One or more cart quantities are invalid.')
    }
    if (seenSlugs.has(item.slug)) {
      throw new HttpError(400, 'The cart contains a duplicate item.')
    }
    seenSlugs.add(item.slug)

    const catalogItem = getCatalogItem(item.slug)
    if (!catalogItem || !catalogItem.available) {
      throw new HttpError(409, 'A cart item is unavailable. Refresh your cart and try again.')
    }
    return {
      slug: catalogItem.slug,
      name: catalogItem.name,
      quantity: item.quantity,
      priceCents: catalogItem.priceCents,
    }
  })

  if (body.paymentPlan !== 'full' && body.paymentPlan !== 'reserve') {
    throw new HttpError(400, 'Choose full payment or a reserve downpayment.')
  }
  if (!['apple_pay', 'bitcoin', 'chime'].includes(body.paymentMethod)) {
    throw new HttpError(400, 'Choose a payment method.')
  }

  const customization = validateCustomization(body.customization, items)
  if (customization) {
    items.push({
      slug: 'customization-service',
      name: 'Cart customization service',
      quantity: customization.cartSlugs.length,
      priceCents: 50000,
    })
  }
  const subtotalCents = items.reduce((sum, item) => sum + item.priceCents * item.quantity, 0)
  const amountDueCents = body.paymentPlan === 'full'
    ? subtotalCents
    : Math.round(subtotalCents / 2)

  return {
    requestId: body.requestId,
    customer,
    items: items.sort((first, second) => first.slug.localeCompare(second.slug)),
    paymentPlan: body.paymentPlan,
    paymentMethod: body.paymentMethod,
    customization,
    subtotalCents,
    amountDueCents,
  }
}

function makePayloadHash(user, order) {
  return createHash('sha256').update(JSON.stringify({
    userId: user.id,
    email: user.email,
    customer: order.customer,
    items: order.items,
    paymentPlan: order.paymentPlan,
    paymentMethod: order.paymentMethod,
    customization: order.customization && {
      description: order.customization.description,
      cartSlugs: order.customization.cartSlugs,
      imageHash: createHash('sha256').update(order.customization.image).digest('hex'),
    },
    subtotalCents: order.subtotalCents,
    amountDueCents: order.amountDueCents,
  })).digest('hex')
}

async function saveOrder(user, order, payloadHash) {
  const client = await pool.connect()
  let transactionStarted = false
  try {
    await client.query('BEGIN')
    transactionStarted = true
    const inserted = await client.query(
      `INSERT INTO orders (
        user_id, request_id, payload_hash, contact_name, contact_email, phone,
        address_line1, address_line2, city, region, postal_code, country,
        payment_plan, payment_method, subtotal_cents, amount_due_cents
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
      )
      ON CONFLICT (user_id, request_id) DO NOTHING
      RETURNING id, payload_hash, created_at`,
      [
        user.id,
        order.requestId,
        payloadHash,
        order.customer.name,
        user.email,
        order.customer.phone,
        order.customer.addressLine1,
        order.customer.addressLine2,
        order.customer.city,
        order.customer.region,
        order.customer.postalCode,
        order.customer.country,
        order.paymentPlan,
        order.paymentMethod,
        order.subtotalCents,
        order.amountDueCents,
      ],
    )

    let orderRecord = inserted.rows[0]
    const created = Boolean(orderRecord)
    if (created) {
      for (const item of order.items) {
        await client.query(
          `INSERT INTO order_items (order_id, product_slug, product_name, quantity, unit_price_cents)
           VALUES ($1, $2, $3, $4, $5)`,
          [orderRecord.id, item.slug, item.name, item.quantity, item.priceCents],
        )
      }
      if (order.customization) {
        await client.query(
          `INSERT INTO customization_requests (
            order_id, user_id, selected_cart_slugs, design_description, design_image, image_content_type
          ) VALUES ($1, $2, $3, $4, $5, $6)`,
          [
            orderRecord.id,
            user.id,
            order.customization.cartSlugs,
            order.customization.description,
            order.customization.image,
            order.customization.imageContentType,
          ],
        )
      }
    } else {
      const existing = await client.query(
        `SELECT id, payload_hash, created_at
         FROM orders WHERE user_id = $1 AND request_id = $2`,
        [user.id, order.requestId],
      )
      orderRecord = existing.rows[0]
      if (!orderRecord) throw new Error('Could not retrieve the existing order request.')
      if (orderRecord.payload_hash !== payloadHash) {
        throw new HttpError(409, 'This order request was already used with different details. Refresh the cart to start a new order.')
      }
    }

    const savedItems = await client.query(
      `SELECT product_slug AS slug, product_name AS name, quantity, unit_price_cents AS price_cents
       FROM order_items WHERE order_id = $1 ORDER BY id`,
      [orderRecord.id],
    )
    await client.query('COMMIT')
    transactionStarted = false

    return {
      order: orderRecord,
      created,
      items: savedItems.rows.map((item) => ({
        slug: item.slug,
        name: item.name,
        quantity: item.quantity,
        priceCents: Number(item.price_cents),
      })),
    }
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK')
      } catch (rollbackError) {
        console.error('Order transaction rollback failed.', {
          code: rollbackError.code || rollbackError.name || 'unknown',
        })
      }
    }
    throw error
  } finally {
    client.release()
  }
}

router.use((request, response, next) => {
  response.set('Cache-Control', 'no-store')
  next()
})
router.use(requireAllowedOrigin, orderLimiter, requireAuthenticatedUser)

router.post('/', async (request, response) => {
  const order = validateOrder(request.body)
  const payloadHash = makePayloadHash(request.authUser, order)
  const saved = await saveOrder(request.authUser, order, payloadHash)

  response.status(saved.created ? 201 : 200).json({
    confirmed: true,
    order: {
      id: String(saved.order.id),
      paymentPlan: order.paymentPlan,
      paymentMethod: order.paymentMethod,
      subtotalCents: order.subtotalCents,
      amountDueCents: order.amountDueCents,
    },
    message: 'Order confirmed. An agent will get to you shortly for payment. Thank you.',
  })
})

export default router
