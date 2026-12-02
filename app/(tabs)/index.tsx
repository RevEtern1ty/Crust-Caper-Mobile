import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { Category, Product } from '../../src/domain/types';
import { useShop } from '../../src/state/shop';
import { useWelcome } from '../../src/state/welcome';
import { Button, Card, colors, Icon, Screen, Text } from '../../src/ui/core';
import { copy, kigaliTime, money, slotLabel } from '../../src/ui/format';
import { menuPhoto } from '../../src/ui/menu-photos';
import { useNextPickupSlot } from '../../src/ui/use-next-pickup-slot';
import WelcomeScreen from '../../src/ui/welcome-screen';

const categories = [
  { id: 'burgers', en: 'Burgers', rw: 'Burgeri' },
  { id: 'combos', en: 'Combos', rw: 'Amafunguro' },
  { id: 'sides', en: 'Sides', rw: 'Ibyunganira' },
  { id: 'drinks', en: 'Drinks', rw: 'Ibinyobwa' },
] as const;

function ProductTile({ product, wide, largeText }: { product: Product; wide: boolean; largeText: boolean }) {
  const { locale, fixturePhotos } = useShop();
  const router = useRouter();
  const photo = menuPhoto(product.sku, fixturePhotos, product.photoUrl);
  const label = product.name[locale];
  const unavailable = copy(locale, 'Currently unavailable', 'Ntikiboneka ubu');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${money(product.price)}${product.available ? '' : `, ${unavailable}`}`}
      accessibilityHint={copy(locale, 'Opens item details.', 'Ifungura ibisobanuro by’ifunguro.')}
      onPress={() => router.push({ pathname: '/product/[sku]', params: { sku: product.sku } })}
      style={({ pressed }) => [styles.tile, wide && styles.half, pressed && styles.pressed]}
    >
      <View style={styles.productSummary}>
        {photo && !largeText && <Image source={photo} style={styles.photo} accessible={false} />}
        <View style={styles.productText}>
          <Text variant="heading">{label}</Text>
          <Text variant="label">{money(product.price)}</Text>
        </View>
        {!largeText && <Icon name="chevron-forward" size={18} color={colors.muted} />}
      </View>
      {!product.available && <Text variant="small" tone="red">{unavailable}</Text>}
      <Text variant="small" tone="muted">{product.description[locale]}</Text>
      {largeText && (
        <View style={styles.detailsRow}>
          {photo && <Image source={photo} style={styles.photo} accessible={false} />}
          <Icon name="chevron-forward" size={18} color={colors.muted} />
        </View>
      )}
    </Pressable>
  );
}

export default function MenuRoute() {
  const { mode } = useWelcome();
  return mode === 'menu' ? <MenuScreen /> : <WelcomeScreen />;
}

function MenuScreen() {
  const { locale, mode, menu, status, refreshing, refreshMenu, pickupNow, count, total } = useShop();
  const { width, fontScale } = useWindowDimensions();
  const [enlargedLabel, setEnlargedLabel] = useState(false);
  const largeText = fontScale >= 1.5 || enlargedLabel;
  const twoRows = width < 380 && locale === 'rw' && !largeText;
  const wide = width >= 620;
  const router = useRouter();
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(null);
  const menuProducts = menu?.products ?? [];
  const visibleCategories = categories.filter(item => menuProducts.some(product => product.category === item.id));
  const availableCategory = visibleCategories.find(item => menuProducts.some(product => product.category === item.id && product.available));
  const category = visibleCategories.find(item => item.id === selectedCategory)?.id
    ?? availableCategory?.id ?? visibleCategories[0]?.id;
  const products = menuProducts.filter(product => product.category === category);
  const featured = products.find(product => product.sku === 'double-smash');
  const orderedProducts = featured ? [featured, ...products.filter(product => product !== featured)] : products;
  const next = useNextPickupSlot(status === 'ready' ? menu : null, pickupNow, refreshMenu);
  let pickupAvailability = copy(locale, 'Pickup availability unconfirmed', 'Igihe cyo gufata komande ntikiramenyekana');
  if (status === 'ready' && menu) {
    if (!menu.store.open) pickupAvailability = copy(locale, 'Closed', 'Hafunze');
    else if (next) pickupAvailability = slotLabel(next, locale);
    else if (!refreshing) pickupAvailability = copy(locale, 'No slots available', 'Nta mwanya uhari');
  }

  const pickupLocation = mode === 'demo' ? copy(locale, 'Pickup in Kigali', 'Kwakirira i Kigali') : menu?.store.name[locale];
  const pickupArea = mode === 'demo' ? copy(locale, 'Demo store', 'Aho kugeragereza') : menu?.store.area[locale];

  return (
    <Screen onRefresh={() => { void refreshMenu(); }} refreshing={refreshing}
      bottom={count > 0 && <Button label={copy(locale, `View cart · ${money(total)}`, `Reba igitebo · ${money(total)}`)} onPress={() => router.push('/cart')} />}>
      <View style={styles.pageHeader}>
        <Text variant="title" accessibilityRole="header">{copy(locale, 'Menu', 'Ifunguro')}</Text>
        {menu && (
          <Pressable accessibilityRole="button" accessibilityLabel={`${pickupLocation}, ${pickupArea}, ${pickupAvailability}`}
            onPress={() => router.navigate('/pickup')}
            style={({ pressed }) => [styles.pickup, largeText && styles.roomyPickupText, pressed && styles.pressed]}>
            {!largeText && <Icon name="location-outline" size={18} color={colors.green} />}
            <View style={styles.pickupText}>
              <Text variant="small" tone="green" style={styles.storeName}>
                {mode === 'demo' ? `Kigali · ${pickupArea}` : pickupLocation}
              </Text>
              <Text variant="small" tone="muted">
                {mode === 'demo' ? pickupAvailability : `${pickupArea} · ${pickupAvailability}`}
              </Text>
            </View>
            <Icon name="chevron-forward" size={16} color={colors.green} />
          </Pressable>
        )}
      </View>
      {status === 'loading' && <ActivityIndicator color={colors.plum} accessibilityLabel={copy(locale, 'Loading menu', 'Ifunguro ririmo gufunguka')} />}
      {status === 'unavailable' && (
        <Card>
          <Text variant="label">{copy(locale, 'The menu could not load.', 'Ifunguro ntiryabonetse.')}</Text>
          <Button label={copy(locale, 'Try again', 'Ongera ugerageze')} onPress={() => { void refreshMenu(); }} />
        </Card>
      )}
      {menu && (
        <>
          {status === 'stale' && (
            <Card>
              <Text variant="small" tone="red" accessibilityLiveRegion="polite">
                {menu.orderingUnavailable
                  ? copy(locale, 'Orders are temporarily unavailable. Refresh the menu to retry.',
                    'Ntibishoboka gutanga komande muri aka kanya. Vugurura amafunguro wongere ugerageze.')
                  : `${copy(locale, 'Saved menu', 'Ifunguro ryabitswe')} · ${kigaliTime(menu.updatedAt, locale)}`}
              </Text>
              <Button label={copy(locale, 'Refresh menu', 'Vugurura amafunguro')} variant="secondary"
                busy={refreshing} onPress={() => { void refreshMenu(); }} />
            </Card>
          )}
          {visibleCategories.length > 1 && <ScrollView horizontal contentContainerStyle={[styles.categories, twoRows && styles.twoRows]}>
            {visibleCategories.map((item, index) => {
              const selected = category === item.id;
              return <Pressable key={item.id} onPress={() => setSelectedCategory(item.id)} accessibilityRole="button"
                aria-pressed={Platform.OS === 'web' ? selected : undefined}
                accessibilityState={Platform.OS === 'web' ? undefined : { selected }} accessibilityLanguage={locale}
                style={[styles.category, twoRows && styles.pairedCategory, selected && styles.selectedCategory]}>
                <Text variant="small" tone={selected ? 'cream' : 'ink'} style={styles.categoryLabel}
                  onLayout={index === 0 ? event => setEnlargedLabel(event.nativeEvent.layout.height >= 30) : undefined}>
                  {item[locale]}
                </Text>
              </Pressable>;
            })}
          </ScrollView>}
          <View style={[styles.grid, wide && styles.wideGrid]}>
            {orderedProducts.map(product => <ProductTile key={product.sku} product={product} wide={wide} largeText={largeText} />)}
          </View>
          {products.length === 0 && <Text tone="muted">{copy(locale, 'There are no items on the menu right now.', 'Nta funguro riri ku rutonde muri aka kanya.')}</Text>}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pageHeader: { gap: 6 },
  pickup: {
    minHeight: 48, paddingHorizontal: 10, paddingVertical: 5, gap: 8,
    borderRadius: 10, alignItems: 'center', flexDirection: 'row', backgroundColor: colors.mint,
  },
  roomyPickupText: { paddingHorizontal: 6 },
  pickupText: { flex: 1, minWidth: 0 },
  storeName: { fontWeight: '700' },
  categories: { flexDirection: 'row', flexGrow: 1, gap: 4 },
  twoRows: { width: '100%', flexWrap: 'wrap' },
  pairedCategory: { flexBasis: '46%' },
  category: {
    minHeight: 48, minWidth: 48, flexGrow: 1, paddingHorizontal: 7, paddingVertical: 4,
    justifyContent: 'center', borderRadius: 9, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border,
  },
  categoryLabel: { textAlign: 'center', fontWeight: '600' },
  selectedCategory: { backgroundColor: colors.plum, borderColor: colors.plum },
  grid: { gap: 10 },
  wideGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: {
    gap: 6, padding: 12, borderRadius: 14, borderWidth: 1,
    borderColor: colors.border, backgroundColor: colors.white,
  },
  half: { width: '48%', flexGrow: 1 },
  pressed: { opacity: 0.76 },
  detailsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  productSummary: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  productText: { flex: 1, minWidth: 0, gap: 2 },
  photo: { width: 64, height: 64, borderRadius: 9, backgroundColor: colors.plum, resizeMode: 'cover' },
});
