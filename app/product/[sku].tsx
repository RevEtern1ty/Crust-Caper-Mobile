import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { cartLineLimitNotice } from '../../src/checkout/labels';
import { MAX_CART_LINES } from '../../src/domain/cart';
import type { CartLine, Product } from '../../src/domain/types';
import { lineKey, MAX_QUANTITY, useShop } from '../../src/state/shop';
import { CartHeaderButton } from '../../src/ui/cart-header-button';
import { Button, Card, colors, Icon, Screen, Text } from '../../src/ui/core';
import { copy, money } from '../../src/ui/format';
import { menuPhoto } from '../../src/ui/menu-photos';

function Details({ product, editing }: { product: Product; editing?: CartLine }) {
  const { locale, mode, fixturePhotos, cart, hydrated, addLine, editLine } = useShop();
  const router = useRouter();
  const [selected, setSelected] = useState(editing?.modifierIds ?? []);
  const [quantity, setQuantity] = useState(1);
  const finishing = useRef(false);
  const photo = menuPhoto(product.sku, fixturePhotos, product.photoUrl);
  const validSelected = product.modifiers.filter(option => selected.includes(option.id));
  const availableSelectedIds = validSelected.map(option => option.id);
  const hasUnavailableOptions = selected.some(id => !availableSelectedIds.includes(id));
  const unitPrice = product.price + validSelected.reduce((sum, option) => sum + option.price, 0);
  const line = { sku: product.sku, modifierIds: availableSelectedIds, quantity: editing?.quantity ?? quantity, unitPrice };
  const key = lineKey(line);
  const editingKey = editing ? lineKey(editing) : null;
  const matchingQuantity = cart.find(item => lineKey(item) === key && key !== editingKey)?.quantity ?? 0;
  const remainingQuantity = Math.max(0, MAX_QUANTITY - matchingQuantity);
  const exceedsLimit = line.quantity > remainingQuantity;
  const cartFull = !editing && matchingQuantity === 0 && cart.length >= MAX_CART_LINES;
  const blocked = !product.available || hasUnavailableOptions || exceedsLimit || cartFull || !hydrated;
  const canIncrease = product.available && quantity < remainingQuantity;
  const lineTotal = money(unitPrice * line.quantity);

  function updateCart() {
    if (blocked || finishing.current) return;
    finishing.current = true;
    if (editingKey) editLine(editingKey, line);
    else addLine(line);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }

  return (
    <Screen safeBottom bottom={<View style={styles.purchase}>
      {product.available && !hasUnavailableOptions && exceedsLimit && <Text variant="small" tone="red" accessibilityRole="alert">
        {!editing && remainingQuantity > 0
          ? copy(locale, `You can add up to ${remainingQuantity} more with these options.`,
            `Ushobora kongeramo andi agera kuri ${remainingQuantity} afite ibyo wahisemo.`)
          : copy(locale, `Limit of ${MAX_QUANTITY} for the same item and options.`,
            `Umubare ntarengwa w’ifunguro rifite ibyo wahisemo ni ${MAX_QUANTITY}.`)}
      </Text>}
      <Button
        label={editing ? copy(locale, `Save item · ${lineTotal}`, `Bika · ${lineTotal}`)
          : copy(locale, `Add to cart · ${lineTotal}`, `Shyira mu gitebo · ${lineTotal}`)}
        disabled={blocked}
        onPress={updateCart}
      />
    </View>}>
      <Stack.Screen options={{
        // Keep the item name for the navigation back label while the page renders its own title.
        title: product.name[locale],
        headerTitle: () => <View />,
        headerRight: editing ? undefined : () => <CartHeaderButton />,
      }} />
      <View style={styles.intro}>
        <Text variant="title" accessibilityRole="header">{product.name[locale]}</Text>
        <Text tone="muted">{product.description[locale]}</Text>
        <Text variant="label">{money(product.price)}</Text>
        {!product.available && <Text tone="red">{copy(locale, 'Currently unavailable', 'Ntikiboneka ubu')}</Text>}
      </View>
      {photo && <View style={styles.photoFrame}>
        <Image source={photo} style={styles.photo} accessible={false} />
      </View>}
      {!editing && product.available && <View style={styles.quantityRow}>
        <Text variant="label">{copy(locale, 'Quantity', 'Umubare')}</Text>
        <View style={styles.stepper}>
          <Pressable accessibilityRole="button"
            accessibilityLabel={copy(locale, `Remove one ${product.name[locale]}`, `Kuramo imwe muri ${product.name[locale]}`)}
            accessibilityState={{ disabled: quantity === 1 }}
            disabled={quantity === 1}
            style={[styles.quantityButton, quantity === 1 && styles.quantityDisabled]}
            onPress={() => setQuantity(current => Math.max(1, current - 1))}>
            <Icon name="remove" size={20} />
          </Pressable>
          <Text variant="label" accessibilityLiveRegion="polite">{quantity}</Text>
          <Pressable accessibilityRole="button"
            accessibilityLabel={copy(locale, `Add one ${product.name[locale]}`, `Ongeramo imwe muri ${product.name[locale]}`)}
            accessibilityState={{ disabled: !canIncrease }}
            disabled={!canIncrease}
            style={[styles.quantityButton, !canIncrease && styles.quantityDisabled]}
            onPress={() => setQuantity(current => current < remainingQuantity ? current + 1 : current)}>
            <Icon name="add" size={20} />
          </Pressable>
        </View>
      </View>}
      <Card>
        <Text variant="label">{copy(locale, 'Base recipe ingredients', 'Ibigize ifunguro ry’ibanze')}</Text>
        <Text>{product.ingredients.length ? product.ingredients.map(item => item[locale]).join(', ')
          : copy(locale, 'Ingredient details are unavailable.', 'Ibigize iri funguro ntibiraboneka.')}</Text>
        <Text variant="label">{copy(locale, 'Base recipe allergens', 'Ibitera ubwivumbure mu ifunguro ry’ibanze')}</Text>
        <Text>{product.allergens.length ? product.allergens.map(item => item[locale]).join(', ')
          : mode === 'demo'
            ? copy(locale, 'None listed in the demo recipe.', 'Nta byanditswe mu ifunguro ry’igerageza.')
            : copy(locale, 'Ask the restaurant about allergens.', 'Baza resitora ku bitera ubwivumbure bw’umubiri.')}</Text>
      </Card>
      {hasUnavailableOptions && <Card>
        <Text tone="red" accessibilityRole="alert">{copy(locale,
          'Some selected options are no longer available. Review your selection before saving.',
          'Bimwe mu byo wahisemo ntibikiboneka. Ongera usuzume ibyo wahisemo mbere yo kubika.')}</Text>
        <Button label={copy(locale, 'Remove unavailable options', 'Kuramo ibitakiboneka')}
          variant="secondary" onPress={() => setSelected(availableSelectedIds)} />
      </Card>}
      {product.modifiers.length > 0 && <View style={styles.options}>
        <Text variant="heading" accessibilityRole="header">{copy(locale, 'Make it yours', 'Hitamo ibyo wongeramo')}</Text>
        {product.modifiers.map(option => {
          const checked = selected.includes(option.id);
          return <Pressable key={option.id} accessibilityRole={Platform.OS === 'web' ? 'button' : 'checkbox'}
            aria-pressed={Platform.OS === 'web' ? checked : undefined}
            accessibilityState={Platform.OS === 'web' ? undefined : { checked }} accessibilityLanguage={locale}
            onPress={() => setSelected(current => current.includes(option.id)
              ? current.filter(id => id !== option.id) : [...current, option.id])}
            style={[styles.option, checked && styles.selected]}>
            <Icon name={checked ? 'checkbox' : 'square-outline'} color={colors.green} />
            <Text style={styles.optionLabel}>{option.name[locale]}</Text>
            <Text variant="small" style={styles.optionPrice}>+{money(option.price)}</Text>
          </Pressable>;
        })}
      </View>}
      {cartFull && <Text accessibilityRole="alert" tone="red">{cartLineLimitNotice(locale)}</Text>}
    </Screen>
  );
}

export default function ProductScreen() {
  const { locale, menu, status, cart, hydrated } = useShop();
  const { sku, line } = useLocalSearchParams<{ sku: string; line?: string }>();
  const router = useRouter();
  const product = menu?.products.find(item => item.sku === sku);
  const editing = line ? cart.find(item => lineKey(item) === line && item.sku === sku) : undefined;
  const missingCartItem = !!line && !editing;
  if (product && (!line || editing)) return <Details key={`${sku}:${line ?? ''}`} product={product} editing={editing} />;
  return <Screen safeBottom>
    {!hydrated || status === 'loading' ? <ActivityIndicator color={colors.plum} accessibilityLabel={copy(locale, 'Loading item', 'Ifunguro ririmo gufunguka')} />
      : <Card>
        <Text accessibilityRole="alert">{missingCartItem ? copy(locale, 'This item is no longer in your cart.', 'Iri funguro ntirikiri mu gitebo cyawe.')
          : copy(locale, 'This item could not load.', 'Iri funguro ntiryabonetse.')}</Text>
        {missingCartItem ? <Button label={copy(locale, 'Back to cart', 'Subira ku gitebo')} onPress={() => router.replace('/cart')} />
          : <Button label={copy(locale, 'Back to menu', 'Subira ku ifunguro')} onPress={() => router.replace('/')} />}
      </Card>}
  </Screen>;
}

const styles = StyleSheet.create({
  photoFrame: { alignSelf: 'stretch', aspectRatio: 1.58, maxHeight: 360, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.plum },
  photo: { width: '100%', height: '100%' },
  intro: { gap: 6 },
  purchase: { gap: 4 },
  quantityRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  quantityButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.paper, borderRadius: 10 },
  quantityDisabled: { opacity: 0.58 },
  options: { gap: 8 },
  option: {
    minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: colors.border,
    padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.white,
  },
  selected: { borderColor: colors.green, backgroundColor: colors.mint },
  optionLabel: { flex: 1, minWidth: 0 },
  optionPrice: { flexShrink: 1, textAlign: 'right' },
});
