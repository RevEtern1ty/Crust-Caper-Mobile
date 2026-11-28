import { PurchasedRecipe } from './purchased-recipe';
import { Link, router } from 'expo-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';

import { useCheckout, useOrderStatus, useRouteActionGuard } from './context';
import { CheckoutError } from './controller';
import { checkoutError, delayedPaymentLabel, displayOrderId, kitchenLabel, orderItemLabels, paymentLabel } from './labels';
import { OrderAccessForm } from './OrderAccessForm';
import { ReorderPanel } from './reorder-panel';
import { reorderOfferForCart } from './reorder-review';
import { useOrderStatusAnnouncement } from './use-order-status-announcement';
import { savedPaymentReturnOrderId } from './payment-return';
import { PickupAlertPanel } from './pickup-alert';
import { hasInconsistentPayment, isAwaitingUnpaidHold, isExpiredUnpaidHold } from './pickup-hold';
import { shareReceipt } from './document-sharing';
import { ApiError, type DemoKitchenStatus, type ReceiptDocument, type ReorderResult } from '../domain/types';
import { useShop } from '../state/shop';
import { Button, Card, colors, Icon, Screen, Text } from '../ui/core';
import { copy, money, slotLabel } from '../ui/format';

type Action = 'resume' | 'reorder' | 'kitchen' | 'receipt' | 'receipt-correction';

export default function OrdersScreen({ directOrderId }: { directOrderId?: string } = {}) {
  const { api, mode, demoApi, checkoutAllowed, webCheckout, locale, menu, cart, hydrated, replaceCart } = useShop();
  const {
    journal, requestedOrderId, setRequestedOrderId, restoreFailed, retryRestore, resumeCheckout,
    requestPendingOrderRecovery, finishExpiredHold, busy,
  } = useCheckout();
  const guardNavigation = useRouteActionGuard();
  const latestId = journal?.orderIds[0] ?? null;
  const [choice, setChoice] = useState<{ latest: string | null; id: string } | null>(null);
  const [action, setAction] = useState<Action | null>(null);
  const [preview, setPreview] = useState<{ orderId: string; result: ReorderResult } | null>(null);
  const [problem, setProblem] = useState<{ error: unknown } | null>(null);
  const [directPhoneVerification, setDirectPhoneVerification] = useState(false);
  const running = useRef(false);
  const receiptRevision = useRef(0);
  const selectionRevision = useRef(0);
  const linkedOrderId = savedPaymentReturnOrderId(requestedOrderId ?? undefined, journal?.orderIds ?? []);
  const historyOrderId = choice?.latest === latestId ? choice.id : latestId;
  const orderId = directOrderId ?? linkedOrderId ?? historyOrderId;
  const { order, loading, failed, error: statusError, refresh, delayedPayment } = useOrderStatus(orderId, {
    readOnly: !!directOrderId, watchPendingReceipt: true,
  });
  useOrderStatusAnnouncement(order, locale, 'orders');
  const t = (en: string, rw: string) => copy(locale, en, rw);
  const showDelayedPayment = !!order && delayedPayment && !failed;
  const savedOrderId = savedPaymentReturnOrderId(orderId ?? undefined, journal?.orderIds ?? []);
  const needsPhoneVerification = mode === 'connected' && (!!directOrderId || savedOrderId !== null)
    && statusError instanceof ApiError && (statusError.code === 'unauthenticated' || statusError.code === 'not_found');
  const visibleReceiptOrderId = order?.receiptUrl && order.receiptStatus !== 'pending' ? order.id : null;
  const correctedReceipt = order?.receiptStatus === 'corrected';
  const download = Platform.OS === 'web';
  const originalReceiptLabel = correctedReceipt
    ? (download ? t('Download original receipt', 'Kuramo inyemezabwishyu y’umwimerere')
      : t('Share original receipt', 'Sangiza inyemezabwishyu y’umwimerere'))
    : (download ? t('Download receipt', 'Kuramo inyemezabwishyu') : t('Share receipt', 'Sangiza inyemezabwishyu'));

  useEffect(() => {
    if (!directOrderId) return;
    if (order) setDirectPhoneVerification(false);
    else if (needsPhoneVerification) setDirectPhoneVerification(true);
  }, [directOrderId, needsPhoneVerification, order]);

  useLayoutEffect(() => {
    const invalidateReceipt = () => { receiptRevision.current++; };
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') invalidateReceipt();
    });
    return () => {
      invalidateReceipt();
      subscription.remove();
    };
  }, [visibleReceiptOrderId, correctedReceipt]);

  useEffect(() => {
    if (directOrderId || !journal || requestedOrderId === null) return;
    if (linkedOrderId) {
      if (linkedOrderId !== historyOrderId) selectionRevision.current++;
      setChoice({ latest: latestId, id: linkedOrderId });
      setPreview(null);
      setProblem(null);
      if (Platform.OS !== 'web') void refresh();
    }
    setRequestedOrderId(null);
  }, [directOrderId, historyOrderId, journal, latestId, linkedOrderId, refresh, requestedOrderId, setRequestedOrderId]);

  const active = directOrderId ? null : journal?.active;
  const ongoingCreate = active?.phase === 'creating';
  const activeOrder = active && active.phase !== 'creating' && active.orderId === orderId;
  const showRefundHelp = order?.paymentStatus === 'refund_pending' || order?.paymentStatus === 'refunded';
  const inconsistentPayment = !!order && hasInconsistentPayment(order);
  const canResume = checkoutAllowed && activeOrder && !!order && !order.recoveryReadOnly && isAwaitingUnpaidHold(order);
  const expiredHold = !!order && isExpiredUnpaidHold(order);
  const nextKitchen: DemoKitchenStatus | null = order?.status === 'accepted' ? 'preparing'
    : order?.status === 'preparing' ? 'ready' : order?.status === 'ready' ? 'collected' : null;
  const repeat = !inconsistentPayment && preview?.orderId === orderId ? preview.result : null;

  async function run(label: Action, operation: () => Promise<void>) {
    if (running.current) return;

    running.current = true;
    setAction(label);
    setProblem(null);
    try {
      await operation();
    } catch (error) {
      setProblem({ error });
      await refresh();
    } finally {
      setAction(null);
      running.current = false;
    }
  }

  function resume(retryDeclined = false) {
    if (!checkoutAllowed) return;
    const shouldNavigate = guardNavigation();
    // Resuming can publish a new latest order. Only a later selection invalidates this action's UI.
    const selected = selectionRevision.current;
    void run('resume', async () => {
      try {
        const resumed = await resumeCheckout(retryDeclined);
        if (selectionRevision.current !== selected) return;
        if (!resumed.recoveryReadOnly && resumed.paymentStatus === 'processing'
          && (mode === 'demo' || resumed.status === 'awaiting_payment') && shouldNavigate()) {
          router.push({ pathname: '/payment', params: { from: 'orders' } });
        } else await refresh();
      } catch (error) {
        if (selectionRevision.current !== selected) return;
        if (error instanceof CheckoutError && error.code === 'contact_required') {
          if (shouldNavigate()) router.push({ pathname: '/checkout', params: { resume: 'contact' } });
          return;
        }
        throw error;
      }
    });
  }

  function openReceipt(id: string, document: ReceiptDocument) {
    const started = receiptRevision.current;
    const stillFocused = guardNavigation();
    const shouldOpen = () => stillFocused() && receiptRevision.current === started && AppState.currentState === 'active';
    const correction = document === 'correction';
    const prefix = correction ? 'receipt-correction' : 'receipt';
    const title = correction ? t('Corrected receipt', 'Inyemezabwishyu yakosowe')
      : correctedReceipt ? t('Original receipt', 'Inyemezabwishyu y’umwimerere') : t('Receipt', 'Inyemezabwishyu');
    void run(prefix, async () => {
      if (!api.getReceiptPdf) return;
      try {
        const pdf = await api.getReceiptPdf(id, document);
        if (shouldOpen()) await shareReceipt(pdf, `${prefix}-${id.slice(-8)}.pdf`, title, shouldOpen);
      } catch (error) {
        if (shouldOpen()) throw error;
      }
    });
  }

  function openPickupHelp() {
    router.navigate('/(tabs)/pickup');
  }

  if (directOrderId && !order && (needsPhoneVerification || directPhoneVerification)) {
    return <OrderAccessForm linkedOrder={{ id: directOrderId, onVerified: () => { void refresh(); } }} />;
  }

  return (
    <Screen onRefresh={orderId ? () => { void refresh(); } : undefined} refreshing={loading}>
      <View style={styles.intro}>
        <Text variant="title" accessibilityRole="header" style={styles.pageTitle}>{directOrderId
          ? t('Track order', 'Kurikirana komande') : t('Orders', 'Komande')}</Text>
        <Pressable
          accessibilityRole="button" accessibilityLabel={t('Settings', 'Igenamiterere')}
          onPress={() => router.push('/settings')} style={({ pressed }) => [styles.settings, pressed && styles.dimmed]}
        >
          <Icon name="settings-outline" />
        </Pressable>
      </View>

      {!directOrderId && restoreFailed && (
        <Card>
          <Text tone="red" accessibilityRole="alert">{t('Saved orders could not be opened.', 'Komande zabitswe ntizashoboye gufungurwa.')}</Text>
          <Button label={t('Try opening saved orders again', 'Ongera ugerageze gufungura komande zabitswe')}
            busy={busy} onPress={() => { void retryRestore(); }} />
        </Card>
      )}
      {!directOrderId && !journal && !restoreFailed && <Text tone="muted">{t('Opening saved orders…', 'Turimo gufungura komande zabitswe…')}</Text>}
      {!!directOrderId && !order && !failed && <Text tone="muted">{t('Checking order access…', 'Turimo kugenzura uburenganzira bwo kureba komande…')}</Text>}
      {checkoutAllowed && activeOrder && !order && failed && !needsPhoneVerification && (
        <Button
          label={t('Restore saved checkout', 'Ongera ufungure ubwishyu bwabitswe')}
          onPress={() => resume()} busy={busy || action === 'resume'} disabled={!hydrated}
        />
      )}
      {ongoingCreate && (
        <Card>
          <Text variant="heading" accessibilityRole="header">{t('Finish your last checkout', 'Rangiza kwishyura komande ya nyuma')}</Text>
          <Text>{t('Continue with the same order request.', 'Komeza icyifuzo cya komande kimwe.')}</Text>
          {checkoutAllowed && <Button label={t('Resume checkout', 'Komeza kwishyura')} onPress={() => resume()} busy={busy || action === 'resume'} disabled={!hydrated} />}
          {requestPendingOrderRecovery && <Button label={t('Recover checkout by phone', 'Ongera ufungure ubwishyu ukoresheje telefoni')}
            variant="secondary" disabled={!hydrated || busy} onPress={() => router.push({
              pathname: '/order-recovery', params: { from: 'orders', pending: '1' },
            })} />}
        </Card>
      )}

      {journal && !orderId && !ongoingCreate && (
        <Card style={styles.empty}>
          <View style={styles.emptyHeading}>
            <Icon name="receipt-outline" size={22} color={colors.plum} />
            <Text variant="heading" accessibilityRole="header" style={styles.shrink}>{t('No orders yet', 'Nta komande uragira')}</Text>
          </View>
          <Text tone="muted">{t('Your pickup order and its status will appear here.', 'Komande yawe n’uko ihagaze bizagaragara hano.')}</Text>
          <Button label={t('Browse the menu', 'Reba ibiribwa')} onPress={() => router.navigate('/(tabs)')} />
        </Card>
      )}

      {order && (
        <>
          <View style={styles.statusCard}>
            <Text variant="heading" tone="cream" accessibilityLiveRegion="polite">{inconsistentPayment
              ? t('Checking payment status…', 'Turimo kugenzura ubwishyu…')
              : kitchenLabel(order.status, locale)}</Text>
            {!inconsistentPayment && <Text tone="cream">{paymentLabel(order.paymentStatus, locale)}</Text>}
            <View style={styles.orderMeta}>
              <Text variant="label" tone="mustard">{displayOrderId(order.id)}</Text>
              <Text variant="label" tone="cream">{money(order.total)}</Text>
            </View>
            <View style={styles.statusDivider} />
            <View style={styles.pickupTime}>
              <Icon name="time-outline" color={colors.mustard} size={20} />
              <Text tone="cream" style={styles.shrink}>{slotLabel({ startsAt: order.pickupStartsAt, endsAt: order.pickupEndsAt }, locale)}</Text>
            </View>
          </View>

          {order.status === 'ready' && order.paymentStatus === 'paid' && order.pickupCode && (
            <Card style={styles.pickupCode}>
              <Text variant="label">{t('Pickup code', 'Kode yo gufata komande')}</Text>
              <Text style={styles.code}>{order.pickupCode}</Text>
              <Text variant="small" tone="muted">{t('Show this code at the pickup counter.', 'Erekana iyi kode aho bafatira komande.')}</Text>
            </Card>
          )}

          {!directOrderId && !order.recoveryReadOnly && <PickupAlertPanel key={order.id} order={order} />}

          {showDelayedPayment && (
            <Card>
              <Text accessibilityLiveRegion="polite">{delayedPaymentLabel(locale)}</Text>
              <Button label={t('Refresh order status', 'Vugurura uko komande ihagaze')} onPress={() => { void refresh(); }}
                busy={loading} variant="secondary" />
            </Card>
          )}

          {activeOrder && order.paymentStatus === 'processing' && (
            <Card>
              <Text>{mode === 'connected' && order.status === 'cancelled'
                ? t('The pickup hold ended. We’re checking this payment.', 'Igihe cyabikiwe komande cyarangiye. Turacyagenzura ubu bwishyu.')
                : t('This payment is being checked. You can leave and come back here.', 'Ubu bwishyu buracyagenzurwa. Ushobora kugenda ukagaruka hano.')}</Text>
              {checkoutAllowed && !order.recoveryReadOnly && (mode === 'demo' || order.status === 'awaiting_payment') && <Button
                label={mode === 'demo' ? t('Open existing demo payment', 'Fungura ubwishyu bw’igerageza busanzwe') : t('Open payment', 'Fungura aho kwishyurira')}
                onPress={() => resume()} busy={busy || action === 'resume'} disabled={!hydrated}
              />}
            </Card>
          )}

          {order.recoveryReadOnly && order.status === 'awaiting_payment' && !inconsistentPayment && (
            <Card><Text>{t('You can view this order here. Contact the pickup team for help with payment.',
              'Ushobora kureba iyi komande hano. Saba ubufasha mu kwishyura aho ufatira komande.')}</Text></Card>
          )}

          {canResume && (
            <Button
              label={order.paymentStatus === 'declined'
                ? t(mode === 'demo' ? 'Retry demo payment' : 'Retry payment', 'Ongera ugerageze ubwishyu')
                : mode === 'demo' ? t('Continue to demo payment', 'Komeza ku bwishyu bw’igerageza')
                  : t('Continue to payment', 'Komeza wishyure')}
              onPress={() => resume(order.paymentStatus === 'declined')} busy={busy || action === 'resume'} disabled={!hydrated}
            />
          )}

          {checkoutAllowed && !order.recoveryReadOnly && activeOrder && active?.phase === 'paying' && !canResume && !expiredHold
            && !inconsistentPayment
            && (order.paymentStatus !== 'processing' || (mode === 'connected' && order.status === 'cancelled')) && (
            <Button
              label={t('Restore saved checkout', 'Ongera ufungure ubwishyu bwabitswe')}
              onPress={() => resume()} busy={busy || action === 'resume'} disabled={!hydrated}
            />
          )}

          {expiredHold && <Card><Text accessibilityLiveRegion="polite">{directOrderId || order.recoveryReadOnly
            ? t('Your pickup hold ended.', 'Igihe cyabikiwe komande cyarangiye.')
            : t('Your pickup hold ended. Review a new order to choose another time.',
              'Igihe cyabikiwe komande cyarangiye. Reba komande nshya uhitemo ikindi gihe.')}</Text></Card>}

          {showRefundHelp && (
            <Card>
              <Text>{order.paymentStatus === 'refunded'
                ? t('Your refund has been confirmed.', 'Gusubizwa amafaranga byemejwe.')
                : t('Your refund is being checked. Refresh this order later for an update.', 'Gusubizwa amafaranga biracyagenzurwa. Vugurura iyi komande nyuma urebe uko bihagaze.')}</Text>
              <Button label={t('Get help with this refund', 'Saba ubufasha ku gusubizwa amafaranga')}
                onPress={openPickupHelp} variant="secondary" />
            </Card>
          )}

          <Card>
            <Text variant="heading" accessibilityRole="header">{t('Order details', 'Ibisobanuro bya komande')}</Text>
            {order.lines.map((line) => {
              const { name, options } = orderItemLabels(line, locale, menu);
              return (
                <View key={`${line.sku}:${line.modifierIds.join(',')}`} style={styles.row}>
                  <View style={styles.shrink}>
                    <Text>{line.quantity} × {name}</Text>
                    {!!options && <Text variant="small" tone="muted">{options}</Text>}
                    <PurchasedRecipe locale={locale} soldItem={line.soldItem} />
                  </View>
                  <Text style={styles.amount}>{money(line.quantity * line.unitPrice)}</Text>
                </View>
              );
            })}
            {mode === 'demo' && order.paymentStatus === 'paid' && (
              <Text variant="small" tone="muted">{t('Fiscal receipt unavailable in the demo.', 'Inyemezabwishyu yemewe ntiboneka mu igerageza.')}</Text>
            )}
            {mode === 'connected' && api.getReceiptPdf && visibleReceiptOrderId && (
              <>
                <Button label={originalReceiptLabel}
                variant="secondary" busy={action === 'receipt'} disabled={!!action} onPress={() => openReceipt(order.id, 'original')} />
                {correctedReceipt && <Button label={download
                  ? t('Download corrected receipt', 'Kuramo inyemezabwishyu yakosowe') : t('Share corrected receipt', 'Sangiza inyemezabwishyu yakosowe')}
                variant="secondary" busy={action === 'receipt-correction'} disabled={!!action} onPress={() => openReceipt(order.id, 'correction')} />}
              </>
            )}
            {mode === 'connected' && order.paymentStatus === 'paid' && order.receiptStatus === 'pending' && (
              <Text variant="small" tone="muted">{t('The receipt is pending.', 'Inyemezabwishyu iracyategerejwe.')}</Text>
            )}
            {!directOrderId && !order.recoveryReadOnly && !inconsistentPayment && (order.paymentStatus === 'paid' || order.status === 'cancelled') ? (
              <Button label={t('Review reorder', 'Reba komande nshya isa n’iyi')}
                variant={!ongoingCreate && !repeat && (expiredHold || order.status === 'collected') ? 'primary' : 'secondary'} busy={action === 'reorder'}
                disabled={!!action || (expiredHold && busy)} onPress={() => {
                  void run('reorder', async () => {
                    if (expiredHold) await finishExpiredHold(order);
                    const offer = await api.reorder(order.id);
                    setPreview({ orderId: order.id, result: reorderOfferForCart(offer) });
                  });
                }} />
            ) : null}
          </Card>

          {!directOrderId && webCheckout && (
            <Link href={{ pathname: '/order/[publicId]', params: { publicId: order.id } }} asChild>
              <Pressable accessibilityRole="link" style={({ pressed }) => [styles.orderLink, pressed && styles.dimmed]}>
                <Text variant="label">{t('Order tracking link', 'Ihuza ryo gukurikirana komande')}</Text>
              </Pressable>
            </Link>
          )}

          {repeat && (
            <ReorderPanel
              original={order.lines} offer={repeat} menu={menu} locale={locale}
              replacesCart={cart.length > 0} disabled={!hydrated}
              onConfirm={() => {
                replaceCart(repeat.lines);
                setPreview(null);
                router.push('/cart');
              }}
              onCancel={() => setPreview(null)}
            />
          )}

          {demoApi && nextKitchen && (
            <Card style={styles.demoTools}>
              <Text variant="label">{t('Demo kitchen', 'Igikoni cy’igerageza')}</Text>
              <Button
                label={nextKitchen === 'preparing' ? t('Simulate preparation', 'Gerageza gutegura')
                  : nextKitchen === 'ready' ? t('Simulate ready for pickup', 'Gerageza ko yiteguye gufatwa')
                    : t('Simulate pickup', 'Gerageza gufata komande')}
                onPress={() => {
                  void run('kitchen', async () => {
                    await demoApi.setDemoOrderStatus(order.id, nextKitchen);
                    await refresh();
                  });
                }}
                busy={action === 'kitchen'} variant="secondary" disabled={!!action}
              />
            </Card>
          )}
        </>
      )}

      {(problem || failed) && <Text selectable accessibilityRole="alert" tone="red">{problem ? checkoutError(problem.error, locale) : needsPhoneVerification
        ? t('Verify your phone number to open this saved order.', 'Emeza nimero ya telefoni kugira ngo ufungure iyi komande yabitswe.')
        : checkoutError(statusError, locale)}</Text>}

      {!directOrderId && mode === 'connected' && checkoutAllowed && api.requestOrderAccess && api.verifyOrderAccess && (
        <Button label={needsPhoneVerification
          ? t('Verify this order by phone', 'Emeza iyi komande ukoresheje telefoni')
          : t('Find an order from another device', 'Shaka komande yakozwe ku kindi gikoresho')}
          variant={needsPhoneVerification && !ongoingCreate ? 'primary' : 'secondary'}
          onPress={() => router.push({
            pathname: '/order-recovery',
            params: { from: 'orders', ...(needsPhoneVerification && savedOrderId ? { orderCode: displayOrderId(savedOrderId).slice(1) } : {}) },
          })} />
      )}

      {orderId && !showDelayedPayment && <Button label={t('Refresh order status', 'Vugurura uko komande ihagaze')} onPress={() => { void refresh(); }} busy={loading} variant="secondary" />}

      {!directOrderId && journal && journal.orderIds.length > 1 && (
        <Card>
          <Text variant="heading" accessibilityRole="header">{mode === 'demo' ? t('Recent demo orders', 'Komande z’igerageza ziheruka') : t('Recent orders', 'Komande ziheruka')}</Text>
          <View style={styles.history}>
            {journal.orderIds.map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                aria-pressed={Platform.OS === 'web' ? id === orderId : undefined}
                accessibilityState={Platform.OS === 'web' ? undefined : { selected: id === orderId }}
                onPress={() => {
                  if (id !== orderId) {
                    receiptRevision.current++;
                    selectionRevision.current++;
                  }
                  setChoice({ latest: latestId, id });
                  setPreview(null);
                  setProblem(null);
                }}
                style={[styles.historyItem, id === orderId && styles.selected]}
              >
                <Text variant="label">{displayOrderId(id)}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      )}

      {!showRefundHelp &&
        <Button label={t('Pickup & help', 'Gufata komande n’ubufasha')} onPress={openPickupHelp} variant="ghost" />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  intro: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', columnGap: 8, rowGap: 4 },
  pageTitle: { maxWidth: '100%' },
  settings: {
    width: 48, height: 48, marginLeft: 'auto', borderRadius: 12,
    backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center',
  },
  dimmed: { opacity: 0.6 },
  empty: { gap: 12 },
  emptyHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  statusCard: { backgroundColor: colors.plum, borderRadius: 16, padding: 16, gap: 6 },
  orderMeta: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 },
  statusDivider: { backgroundColor: colors.muted, height: 1, marginTop: 4 },
  pickupTime: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 4 },
  shrink: { flexShrink: 1, minWidth: 0 },
  pickupCode: { alignItems: 'center', backgroundColor: colors.mint, borderColor: colors.green },
  code: { maxWidth: '100%', fontSize: 32, lineHeight: 40, letterSpacing: 2, fontWeight: '900', textAlign: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 },
  amount: { flexShrink: 1, maxWidth: '100%', fontWeight: '700' },
  orderLink: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  demoTools: { backgroundColor: colors.paper },
  history: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  historyItem: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  selected: { backgroundColor: colors.mint, borderColor: colors.green },
});
