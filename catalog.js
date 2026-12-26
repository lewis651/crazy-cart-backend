function slugify(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

const catalog = new Map()

function addProduct(slug, name, price, available = true, type = 'cart') {
  catalog.set(slug, {
    slug,
    name,
    priceCents: Math.round(price * 100),
    available,
    type,
  })
}

function addVariants(category, name, prices, cartNumbers) {
  for (const cartNumber of cartNumbers) {
    addProduct(
      slugify(`${category}-${name}-${cartNumber}`),
      name,
      prices[cartNumber - 1],
    )
  }
}

addVariants('crazy-cart-xl', 'Crazy Cart XL', [1159.99, 1159.99, 1159.99, 1159.99], [1, 2, 3, 4])
addVariants('crazy-cart-shift', 'Crazy Cart Shift', [1100, 1300, 1200], [1, 2, 3])
addVariants('crazy-cart-sport', 'Crazy Cart Sport', [1719.19, 2200, 2000, 3000, 1900], [1, 2, 3, 5])

addProduct('modded-crazy-cart-xl', 'Modded Crazy Cart XL', 1259.99)
addProduct('modded-crazy-cart-shift', 'Modded Crazy Cart Shift', 1200)
addProduct('modded-crazy-cart-sport', 'Modded Crazy Cart Sport', 1819.19)

const customizedProducts = [
  ['Crazy Cart Sport: Merica', 2800],
  ['Crazy Cart Sport: Flamingo', 2500],
  ['Crazy Cart Sport: Starfish', 2800],
  ['Crazy Cart Sport: Checker', 3000],
  ['Crazy Cart Sport: Supra', 2900],
  ['Crazy Cart Sport: Grinch', 3500],
  ['Crazy Cart Shift: Lakers', 3800],
  ['Crazy Cart Shift: Golden State Warriors', 3800],
  ['Crazy Cart Sport: Doomsday', 4000],
  ['Crazy Cart XL: BMW M-Sport', 3900],
  ['Crazy Cart XL: GTA VI', 4000],
]

customizedProducts.forEach(([name, price], index) => {
  const slug = slugify(`customized-crazy-carts-${name}-${index + 1}`)
  addProduct(slug, name, price)
  if (index < 6) {
    addProduct(`customized-moded-${slug}`, `Modded ${name}`, price + 100)
  }
})

addProduct('customized-crazy-cart-sport-transfer', 'Crazy Cart Sport', 3000)

const availableParts = new Set([
  'front-fork-complete-assembly-xl-only',
  'rear-bumper-bar-xl-only',
  'hand-lever-xl-only',
  'travel-lever-xl-only',
  'electronic-controller-unit',
  'battery-charger',
  'tire',
  'brake-assembly',
  'accelerator-pedal-assembly',
  'crazy-cart-helmet',
])

const parts = [
  ['Handle Grip', 10, 'handle-grip'],
  ['Charging Wire Assembly', 15, 'charging-wire-assembly'],
  ['ON/OFF Swtch', 15, 'on-off-swtch'],
  ['Inner Tube', 20, 'inner-tube'],
  ['Accelerator Pedal Cover', 20, 'accelerator-pedal-cover'],
  ['Rear Bumper Bearing Cover', 20, 'rear-bumper-bearing-cover'],
  ['Rear Wheel Fork', 25, 'rear-wheel-fork'],
  ['Rear Wheel (single unit)', 25, 'rear-wheel-single-unit'],
  ['Chain (XL Only)', 25, 'chain-xl-only'],
  ['Sprocket', 25, 'sprocket'],
  ['Chain Tension Wheel', 25, 'chain-tension-wheel'],
  ['Disc Brake Rotor', 25, 'disc-brake-rotor'],
  ['Brake Lever', 25, 'brake-lever'],
  ['Brake Line', 25, 'brake-line'],
  ['Rear Bumper Bearing', 25, 'rear-bumper-bearing'],
  ['Front Wheel (single unit)', 25, 'front-wheel-single-unit'],
  ['Rear Bumper Bar (XL Only)', 119, 'rear-bumper-bar-xl-only'],
  ['Hand Lever (XL Only)', 60, 'hand-lever-xl-only'],
  ['Travel Lever (XL Only)', 60, 'travel-lever-xl-only'],
  ['Brake Assembly', 30, 'brake-assembly'],
  ['Steering Wheel', 50, 'steering-wheel'],
  ['Power Display', 30, 'power-display'],
  ['Battery Charger', 40, 'battery-charger'],
  ['Electronic Controller Unit', 60, 'electronic-controller-unit'],
  ['Rear Wheel Set', 50, 'rear-wheel-set'],
  ['Tire', 30, 'tire'],
  ['Wheel Hub', 50, 'wheel-hub'],
  ['Seat (XL Only)', 45, 'seat-xl-only'],
  ['Accelerator Pedal Assembly', 30, 'accelerator-pedal-assembly'],
  ['Front Fork Complete Assembly (XL Only)', 649, 'front-fork-complete-assembly-xl-only'],
  ['Crazy Cart Helmet', 50, 'crazy-cart-helmet'],
]

for (const [name, price, slug] of parts) {
  addProduct(slug, name, price, availableParts.has(slug), 'part')
}

export function getCatalogItem(slug) {
  return catalog.get(slug)
}
