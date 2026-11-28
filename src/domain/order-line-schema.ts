import { z } from 'zod';
import { MAX_SHARED_QUANTITY } from './cart';

export const identifier = z.string().min(1).max(128);
export const amount = z.int().min(0);
export const localized = z.object({ en: z.string(), rw: z.string() });
export const modifier = z.object({ id: identifier, name: localized, price: amount });

export const cartLine = z.object({
  sku: identifier,
  modifierIds: z.array(identifier),
  quantity: z.int().min(1).max(MAX_SHARED_QUANTITY),
  unitPrice: amount,
});
export const orderLine = cartLine.extend({
  soldItem: z.object({
    catalogVersion: identifier,
    name: localized,
    ingredients: z.array(localized),
    allergens: z.array(localized),
    modifiers: z.array(modifier),
  }).optional(),
}).refine(({ soldItem, modifierIds }) => {
  if (!soldItem) return true;
  const selected = soldItem.modifiers;
  return selected.length === modifierIds.length
    && new Set(selected.map(({ id }) => id)).size === selected.length
    && selected.every(({ id }) => modifierIds.includes(id));
}, { path: ['soldItem', 'modifiers'] });
