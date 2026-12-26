import assert from 'node:assert/strict'
import test from 'node:test'
import { getCatalogItem } from './catalog.js'

test('order catalog provides server-controlled cart prices', () => {
  assert.equal(getCatalogItem('crazy-cart-xl-crazy-cart-xl-1').priceCents, 115999)
  assert.equal(getCatalogItem('modded-crazy-cart-sport').priceCents, 181919)
  assert.equal(
    getCatalogItem('customized-moded-customized-crazy-carts-crazy-cart-sport-merica-1').priceCents,
    290000,
  )
})

test('parts availability follows the storefront catalog', () => {
  assert.equal(getCatalogItem('front-fork-complete-assembly-xl-only').available, true)
  assert.equal(getCatalogItem('battery-charger').available, true)
  assert.equal(getCatalogItem('crazy-cart-helmet').priceCents, 5000)
  assert.equal(getCatalogItem('crazy-cart-helmet').available, true)
  assert.equal(getCatalogItem('steering-wheel').available, false)
  assert.equal(getCatalogItem('not-a-product'), undefined)
})

test('customization accepts only cart catalog entries', () => {
  assert.equal(getCatalogItem('crazy-cart-xl-crazy-cart-xl-1').type, 'cart')
  assert.equal(getCatalogItem('front-fork-complete-assembly-xl-only').type, 'part')
  assert.equal(getCatalogItem('crazy-cart-helmet').type, 'part')
})
