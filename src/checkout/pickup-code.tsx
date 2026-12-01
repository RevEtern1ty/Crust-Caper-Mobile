import { StyleSheet, View } from 'react-native';
import type { Locale, Order } from '../domain/types';
import { Text } from '../ui/core';
import { copy } from '../ui/format';

export function readyPickupCode(order: Order | null) {
  return order?.status === 'ready' && order.paymentStatus === 'paid' ? order.pickupCode : null;
}

export function PickupCode({ code, locale }: { code: string; locale: Locale }) {
  return (
    <View style={styles.content}>
      <Text variant="label">{copy(locale, 'Pickup code', 'Kode yo gufata komande')}</Text>
      <Text testID="pickup-order-code" style={styles.code}>{code}</Text>
      <Text variant="small" tone="muted" style={styles.hint}>{copy(locale,
        'Show this code at the pickup counter.', 'Erekana iyi kode aho bafatira komande.')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { alignItems: 'center', gap: 6 },
  code: { maxWidth: '100%', fontSize: 32, lineHeight: 40, letterSpacing: 2, fontWeight: '900', textAlign: 'center' },
  hint: { textAlign: 'center' },
});
