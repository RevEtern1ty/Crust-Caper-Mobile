import { useIsFocused } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { Linking, StyleSheet, View } from 'react-native';
import { useState } from 'react';
import { useCheckout } from '../../src/checkout/context';
import { OrderSelection } from '../../src/checkout/order-selection';
import { PickupOrder } from '../../src/checkout/pickup-order';
import { useShop } from '../../src/state/shop';
import { Button, Card, colors, Icon, Screen, Text } from '../../src/ui/core';
import { copy, slotLabel } from '../../src/ui/format';
import { useNextPickupSlot } from '../../src/ui/use-next-pickup-slot';

type LinkAction = 'directions' | 'support';

export default function PickupScreen() {
  const { locale, mode, menu, status, refreshing, refreshMenu, pickupNow } = useShop();
  const { journal, guestSessionRevision, guestSessionEndPending, setRequestedOrderId } = useCheckout();
  const router = useRouter();
  const focused = useIsFocused();
  const [linkErrors, setLinkErrors] = useState({ directions: false, support: false });
  const [selection, setSelection] = useState<{ latest: string; id: string; revision: number } | null>(null);
  const store = menu?.store;
  const next = useNextPickupSlot(status === 'ready' ? menu : null, pickupNow, refreshMenu);
  const directionsUrl = store?.directionsUrl;
  const supportUrl = store?.supportUrl;
  const availabilityUnconfirmed = status === 'stale' || status === 'unavailable';
  const orderIds = !guestSessionEndPending ? journal?.orderIds : undefined;
  const latest = orderIds?.[0];
  const orderId = selection?.revision === guestSessionRevision && selection.latest === latest && orderIds?.includes(selection.id)
    ? selection.id : latest;

  function openOrders() {
    if (orderId) setRequestedOrderId(orderId);
    router.navigate('/(tabs)/orders');
  }

  async function open(action: LinkAction, url: string) {
    setLinkErrors(current => ({ ...current, [action]: false }));
    try {
      if (!['https:', 'mailto:', 'tel:'].includes(new URL(url).protocol)) throw new Error('Unsupported link');
      await Linking.openURL(url);
    } catch {
      setLinkErrors(current => ({ ...current, [action]: true }));
    }
  }

  return (
    <Screen onRefresh={() => { void refreshMenu(); }} refreshing={refreshing}>
      <Text variant="title" accessibilityRole="header">{copy(locale, 'Pickup', 'Kwakira')}</Text>
      {focused && orderId && <PickupOrder key={`${guestSessionRevision}:${orderId}`} orderId={orderId} locale={locale} />}
      {latest && orderIds && orderIds.length > 1 && (
        <OrderSelection title={copy(locale, 'Choose an order', 'Hitamo komande')} orderIds={orderIds} selectedId={orderId ?? null}
          onSelect={id => setSelection({ latest, id, revision: guestSessionRevision })} />
      )}
      <Card style={styles.location}>
        <View style={styles.storeHeader}>
          <View style={styles.pin}><Icon name="location-outline" size={22} color={colors.green} /></View>
          <View style={styles.storeDetails}>
            <Text variant="heading" accessibilityRole="header">{store?.name[locale] ?? 'CrustCaper Kigali'}</Text>
            <Text>{store?.area[locale] ?? copy(locale, 'Kigali, Rwanda', 'Kigali, u Rwanda')}</Text>
            {store && <Text variant="small" tone="muted">{store.hours[locale]}</Text>}
          </View>
        </View>
        {next && <Text variant="label" tone="green">{mode === 'demo'
          ? copy(locale, 'Next demo slot', 'Igihe gikurikira cy’igerageza')
          : orderId
            ? copy(locale, 'Next time for new orders', 'Igihe gikurikira cya komande nshya')
            : copy(locale, 'Next pickup time', 'Igihe gikurikira cyo kwakira')} · {slotLabel(next, locale)}</Text>}
        {status === 'ready' && !next && <Text variant="label" tone="muted">{!store?.open
          ? copy(locale, 'Closed', 'Hafunze')
          : refreshing
            ? copy(locale, 'Pickup availability unconfirmed.', 'Igihe cyo gufata komande ntikiramenyekana.')
            : copy(locale, 'No slots available', 'Nta mwanya uhari')}</Text>}
        {availabilityUnconfirmed && (
          <>
            <Text tone="muted" accessibilityLiveRegion="polite">{copy(locale, 'Pickup availability unconfirmed.', 'Igihe cyo gufata komande ntikiramenyekana.')}</Text>
            <Button label={copy(locale, 'Refresh availability', 'Reba niba komande zakirwa')}
              busy={refreshing} onPress={() => { void refreshMenu(); }} />
          </>
        )}
        {directionsUrl && <Button label={copy(locale, 'Get directions', 'Reba inzira')} onPress={() => { void open('directions', directionsUrl); }}
          variant={availabilityUnconfirmed ? 'secondary' : 'primary'} />}
        {!directionsUrl && (mode === 'connected' || !store) && (
          <Text variant="small" tone="muted">{copy(locale, 'Pickup address will be published before the pilot.', 'Aderesi yo kwakiriraho izatangazwa mbere y’igerageza.')}</Text>
        )}
        {linkErrors.directions && <Text tone="red" accessibilityRole="alert">{copy(locale, 'Could not open the directions.', 'Inzira ntiyafungutse.')}</Text>}
      </Card>
      <Card>
        <Text variant="heading" accessibilityRole="header">{copy(locale, 'At the counter', 'Aho bakirira abakiriya')}</Text>
        <Text>{copy(locale, 'Open Orders. When your order is ready, show the pickup code at the counter.', 'Fungura Komande. Komande yawe nimara gutegurwa, erekana kode yayo aho bakirira abakiriya.')}</Text>
        <Button label={copy(locale, 'Open orders', 'Fungura komande')} onPress={openOrders}
          variant={availabilityUnconfirmed || directionsUrl ? 'secondary' : 'primary'} />
      </Card>
      <Card>
        <Text variant="heading" accessibilityRole="header">{copy(locale, 'Order help', 'Ubufasha kuri komande')}</Text>
        {supportUrl ? <Button label={copy(locale, 'Contact support', 'Saba ubufasha')} onPress={() => { void open('support', supportUrl); }} variant="secondary" />
          : <Text>{copy(locale, 'Contact details will be available when the pickup point launches.', 'Uburyo bwo gusaba ubufasha buzaboneka aho kwakirira hamaze gufungura.')}</Text>}
        {linkErrors.support && <Text tone="red" accessibilityRole="alert">{copy(locale, 'Could not open the support link.', 'Ihuriro ry’ubufasha ntiryafungutse.')}</Text>}
      </Card>
      <Button label={copy(locale, 'Settings', 'Amagenamiterere')} onPress={() => router.push('/settings')} variant="ghost" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  location: { backgroundColor: colors.mint, borderColor: colors.border },
  storeHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  pin: { backgroundColor: colors.white, width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  storeDetails: { flex: 1, minWidth: 0, gap: 2 },
});
