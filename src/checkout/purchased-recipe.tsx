import type { Locale, OrderLine } from '../domain/types';
import { Text } from '../ui/core';
import { copy } from '../ui/format';

export function PurchasedRecipe({ soldItem, locale }: { soldItem: OrderLine['soldItem']; locale: Locale }) {
  return <>
    <Text variant="small" tone="muted">{soldItem?.ingredients.length
      ? copy(locale, 'Base recipe ingredients', 'Ibigize ifunguro ry’ibanze') + ' · ' + soldItem.ingredients.map(item => item[locale]).join(', ')
      : copy(locale, 'Ingredient details are unavailable.', 'Ibigize iri funguro ntibiraboneka.')}</Text>
    {!!soldItem?.allergens.length && <Text variant="small" tone="muted">
      {copy(locale, 'Base recipe allergens', 'Ibitera ubwivumbure mu ifunguro ry’ibanze')} · {soldItem.allergens.map(item => item[locale]).join(', ')}
    </Text>}
  </>;
}
