import { deepEqual, equal, ok, rejects } from 'node:assert/strict'
import { test } from 'node:test'
import { createDemoApi, DEMO_PHONE } from './demo-api'
import { createDemoMenu } from './demo-menu'
import type { Menu, Product } from './types'

test('demo checkout locks the reviewed recipe and keeps it in history after menu changes', async () => {
  const now = Date.parse('2026-11-25T10:02:00Z')
  const menu: Menu = createDemoMenu(now)
  const base = menu.products.find(p => p.sku === 'double-smash')!
  let product: Product = base
  let saved: string | null = null
  const open = () => createDemoApi({
    now: () => now,
    menu: () => ({ ...menu, products: [product] }),
    storage: { async getItem() { return saved }, async setItem(_key, value) { saved = value } },
  })
  const api = open()
  const cart = { sku: base.sku, quantity: 1, unitPrice: 9700, modifierIds: ['no-pickles', 'extra-cheese'] }
  const quote = () => api.createQuote({ storeId: menu.store.id, slotId: menu.slots[0]!.id, lines: [cart] })
  const reviewed = await quote()
  const facts = reviewed.lines[0]!.soldItem
  ok(facts)
  deepEqual(facts.ingredients, base.ingredients)
  deepEqual(facts.allergens, base.allergens)
  deepEqual(facts.modifiers, base.modifiers)
  equal(reviewed.total, 9700)
  const placed = await api.createOrder({ quoteId: reviewed.id, phone: DEMO_PHONE }, 'recipe-original')
  const pending = await quote()
  product = { ...base, ingredients: base.ingredients.slice(0, 2) }
  await rejects(api.createOrder({ quoteId: pending.id, phone: DEMO_PHONE }, 'recipe-pending'), { code: 'quote_changed' })
  const current = await quote()
  deepEqual(current.lines[0]!.soldItem?.ingredients, product.ingredients)
  const restored = await open().getOrder(placed.id)
  deepEqual(restored.lines[0]!.soldItem, facts)
  const offer = await open().reorder(placed.id)
  deepEqual(offer.lines, [{ ...cart, modifierIds: base.modifiers.map(m => m.id) }])
  // Quotes and recorded orders from older releases can coexist with new snapshots.
  const legacy = JSON.parse(saved!)
  for (const entry of legacy.orders) for (const line of entry.order.lines) delete line.soldItem
  for (const entry of legacy.quotes) for (const line of entry.lines) delete line.soldItem
  saved = JSON.stringify(legacy)
  equal((await open().getOrder(placed.id)).lines[0]!.soldItem, undefined)
  await rejects(open().createOrder({ quoteId: pending.id, phone: DEMO_PHONE }, 'legacy-pending'), { code: 'quote_changed' })
})
