import { StyleSheet, View } from 'react-native';
import { ApiError, type Locale } from '../domain/types';
import { Button, Card, colors, Text } from '../ui/core';
import { copy, slotLabel } from '../ui/format';
import { useOrderStatus } from './context';
import { displayOrderId, kitchenLabel, paymentLabel } from './labels';
import { PickupCode, readyPickupCode } from './pickup-code';
import { hasInconsistentPayment } from './pickup-hold';
import { useOrderStatusAnnouncement } from './use-order-status-announcement';

export function PickupOrder({ orderId, locale }: { orderId: string; locale: Locale }) {
  const { order, confirmed, failed, error, loading, refresh } = useOrderStatus(orderId, { readOnly: true });
  const current = confirmed && !loading ? order : null;
  useOrderStatusAnnouncement(current, locale, 'orders');

  const t = (en: string, rw: string) => copy(locale, en, rw);
  const inaccessible = error instanceof ApiError && (error.code === 'unauthenticated' || error.code === 'not_found');
  const code = readyPickupCode(current);
  const showWindow = current?.paymentStatus === 'paid'
    && (current.status === 'accepted' || current.status === 'preparing' || current.status === 'ready');
  const inconsistentPayment = current && hasInconsistentPayment(current);

  return (
    <Card style={code ? styles.ready : undefined}>
      <Text variant="label" tone="muted">{t('Order', 'Komande')} {displayOrderId(orderId)}</Text>
      {current ? (
        <>
          <Text variant="heading" accessibilityRole="header" accessibilityLiveRegion="polite" tone={code ? 'green' : 'ink'}>
            {inconsistentPayment ? t('Checking payment status…', 'Turimo kugenzura ubwishyu…') : kitchenLabel(current.status, locale)}
          </Text>
          {showWindow && <Text variant="small" tone="muted">
            {t('Your pickup time', 'Igihe cyawe cyo gufata komande')} · {slotLabel({
              startsAt: current.pickupStartsAt, endsAt: current.pickupEndsAt,
            }, locale)}
          </Text>}
          {!showWindow && !inconsistentPayment && current.status !== 'collected' && (
            <Text variant="small" tone="muted">{paymentLabel(current.paymentStatus, locale)}</Text>
          )}
          {code && <View style={styles.handoff}><PickupCode code={code} locale={locale} /></View>}
        </>
      ) : failed ? (
        <>
          <Text tone="muted" accessibilityLiveRegion="polite">{inaccessible
            ? t('Open Orders to check access to this order.', 'Fungura Komande urebe niba ushobora kuyifungura.')
            : t('Could not check the order. Try again when you’re connected.', 'Ntitwashoboye kureba komande. Ongera ugerageze interineti igarutse.')}</Text>
          {!inaccessible && <Button label={t('Refresh order status', 'Vugurura uko komande ihagaze')}
            onPress={() => { void refresh(); }} variant="secondary" />}
        </>
      ) : <Text tone="muted" accessibilityLiveRegion="polite">{t('Checking your order…', 'Turimo kureba komande yawe…')}</Text>}
    </Card>
  );
}

const styles = StyleSheet.create({
  ready: { backgroundColor: colors.mint, borderColor: colors.green },
  handoff: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
});
