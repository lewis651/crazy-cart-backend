import assert from 'node:assert/strict'
import test from 'node:test'
import { validateOrder } from './orders.js'

const customer = {
  name: 'Test Customer',
  phone: '216-555-0100',
  addressLine1: '2051 W 3rd St',
  addressLine2: '',
  city: 'Cleveland',
  region: 'OH',
  postalCode: '44113',
  country: 'United States',
}

test('order validation adds the fixed customization fee and computes the reserve from the total', () => {
  const order = validateOrder({
    requestId: 'a879e6bc-8cb7-4ab1-b217-9219075d5db2',
    customer,
    items: [
      { slug: 'crazy-cart-xl-crazy-cart-xl-1', quantity: 1, price: 1 },
      { slug: 'crazy-cart-xl-crazy-cart-xl-2', quantity: 1, price: 1 },
    ],
    customization: {
      cartSlugs: ['crazy-cart-xl-crazy-cart-xl-1', 'crazy-cart-xl-crazy-cart-xl-2'],
      description: 'Red and black stripes',
      designImage: 'data:image/png;base64,iVBORw0KGgo=',
    },
    paymentPlan: 'reserve',
    paymentMethod: 'bitcoin',
  })

  assert.equal(order.subtotalCents, 331998)
  assert.equal(order.amountDueCents, 165999)
  assert.equal(order.items.find((item) => item.slug === 'customization-service').quantity, 2)
  assert.equal(order.items.find((item) => item.slug === 'crazy-cart-xl-crazy-cart-xl-1').priceCents, 115999)
  assert.equal(order.customization.imageContentType, 'image/png')
})

test('customization rejects parts and images with a mismatched file signature', () => {
  const baseOrder = {
    requestId: 'a879e6bc-8cb7-4ab1-b217-9219075d5db2',
    customer,
    items: [{ slug: 'battery-charger', quantity: 1 }],
    customization: {
      cartSlugs: ['battery-charger'],
      description: 'Please customize this',
      designImage: 'data:image/png;base64,iVBORw0KGgo=',
    },
    paymentPlan: 'full',
    paymentMethod: 'apple_pay',
  }
  assert.throws(() => validateOrder(baseOrder), /selected customization carts are invalid/)

  assert.throws(() => validateOrder({
    ...baseOrder,
    items: [{ slug: 'crazy-cart-xl-crazy-cart-xl-1', quantity: 1 }],
    customization: {
      ...baseOrder.customization,
      cartSlugs: ['crazy-cart-xl-crazy-cart-xl-1'],
      designImage: 'data:image/png;base64,SGVsbG8=',
    },
  }), /design image is invalid/)
})
