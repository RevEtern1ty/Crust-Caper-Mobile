import { PurchasedRecipe } from '../src/checkout/purchased-recipe';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, type Text as NativeText, TextInput, View } from 'react-native';

import { reviewCheckoutCart } from '../src/checkout/cart-review';
import { type CheckoutDetails, useCheckout, useRouteActionGuard } from '../src/checkout/context';
import { normalizePhone } from '../src/checkout/contact';
import type { CheckoutContact } from '../src/checkout/controller';
import { fieldErrorProps } from '../src/checkout/field-error';
import { cartLineLimitNotice, checkoutError, changeLabel, itemName, itemOptions, orderItemLabels } from '../src/checkout/labels';
import { MAX_CART_LINES } from '../src/domain/cart';
import { DEMO_PHONE } from '../src/domain/demo-api';
import { ApiError, type CartLine, type OrderLine, type PickupSlot, type Quote } from '../src/domain/types';
import { useShop } from '../src/state/shop';
import { Button, Card, colors, Icon, Screen, Text } from '../src/ui/core';
import { copy, money, slotLabel } from '../src/ui/format';
import { LegalDocumentLink } from '../src/ui/legal-document-link';

const demoPhoneLabel = '+250 700 000 000';
const emptyDetails: CheckoutDetails = { selectedSlot: null, phone: '', email: '' };
const pickupWindowKey = ({ id, startsAt, endsAt }: PickupSlot) => JSON.stringify([id, startsAt, endsAt]);
type Expiry = 'pickup_started' | 'slot_unavailable' | 'quote_expired';
type ContactField = 'phone' | 'email';

export default function CheckoutScreen() {
  const { resume } = useLocalSearchParams<{ resume?: string }>();
  const { api, mode, checkoutAllowed, locale, menu, status, cart, total, hydrated, draftSaving, draftStorageError, refreshing, refreshMenu, pickupNow } = useShop();
  const { beginCheckout, resumeCheckout, journal, busy, restoreFailed, readCheckoutDetails, rememberCheckoutDetails } = useCheckout();
  const guardNavigation = useRouteActionGuard();
  const [details, setDetails] = useState(() => (resume === 'contact' ? null : readCheckoutDetails()) ?? emptyDetails);
  const latestDetails = useRef(details);
  const { selectedSlot, phone, email } = details;
  const [clockTick, setClockTick] = useState(0);
  const [invalidContact, setInvalidContact] = useState<{ field: ContactField } | null>(null);
  const contactFormId = useId();
  const phoneErrorId = contactFormId + '-checkout-phone-error';
  const emailErrorId = contactFormId + '-checkout-email-error';
  const [review, setReview] = useState<{ quote: Quote; cartKey: string; slotKey: string } | null>(null);
  const [requestingQuote, setRequestingQuote] = useState(false);
  const [problem, setProblem] = useState<{ message: string; canEditCart: boolean } | null>(null);
  const checking = useRef(false);
  const phoneInput = useRef<TextInput>(null);
  const emailInput = useRef<TextInput>(null);
  const stepHeading = useRef<NativeText>(null);
  const pickupHeading = useRef<NativeText>(null);
  const restorePickerFocus = useRef(false);
  const previousStepWasReview = useRef(false);
  const slotButtons = useRef(new Map<string, View>());
  const t = (en: string, rw: string) => copy(locale, en, rw);
  const phoneInvalid = invalidContact?.field === 'phone';
  const emailInvalid = invalidContact?.field === 'email';

  const closed = status === 'ready' && menu?.store.open === false;
  const now = pickupNow();
  const futureSlots = closed ? [] : menu?.slots.filter((option) => Date.parse(option.startsAt) > now) ?? [];
  const availableSlots = futureSlots.filter((option) => option.available);
  const slotKey = selectedSlot ? pickupWindowKey(selectedSlot) : '';
  const slot = availableSlots.find((option) => pickupWindowKey(option) === slotKey);
  const cartKey = JSON.stringify(cart);
  const matchingReview = slot && review && review.cartKey === cartKey && review.slotKey === slotKey ? review.quote : null;
  const quoteExpiresAt = matchingReview ? Date.parse(matchingReview.expiresAt) : Infinity;
  const quote = quoteExpiresAt > now ? matchingReview : null;
  const quotedCart = quote ? reviewCheckoutCart(cart, quote) : null;
  const tooManyLines = cart.length > MAX_CART_LINES;
  const requiresCartEdit = tooManyLines || (quotedCart?.requiresCartEdit ?? false);
  const reviewedLines: { current: OrderLine; previous: CartLine | undefined }[] =
    quotedCart?.available ?? cart.map((current) => ({ current, previous: current }));
  const unfinished = journal?.active && journal.active.phase !== 'tracking';
  const demo = mode === 'demo';
  const restoringContact = !demo && journal?.active?.phase === 'creating' && resume === 'contact';
  const savedOrder = !!journal?.orderIds.length;
  const noAvailableSlots = availableSlots.length === 0;
  const controlsLocked = requestingQuote || busy;
  const reviewing = quote !== null;
  const watchingWindows = checkoutAllowed && !restoringContact && !unfinished && !busy && !restoreFailed && cart.length > 0;
  const nextWindowStartsAt = Math.min(...futureSlots.map((option) => Date.parse(option.startsAt)));
  const nextDeadline = Math.min(nextWindowStartsAt, quoteExpiresAt > now ? quoteExpiresAt : Infinity);
  const selectionExpired = selectedSlot && Date.parse(selectedSlot.startsAt) <= now;
  const expiredSelection = selectionExpired ? 'pickup_started'
    : selectedSlot && !slot && status === 'ready' && !closed ? 'slot_unavailable' : null;
  const reviewedSlot = quote?.pickupStartsAt && quote.pickupEndsAt
    ? { startsAt: quote.pickupStartsAt, endsAt: quote.pickupEndsAt } : slot;

  useFocusEffect(useCallback(() => {
    void refreshMenu();
  }, [refreshMenu]));

  const updateDetails = useCallback((changes: Partial<CheckoutDetails>) => {
    const updated = { ...latestDetails.current, ...changes };
    latestDetails.current = updated;
    setDetails(updated);
    if (resume !== 'contact') rememberCheckoutDetails(updated);
  }, [rememberCheckoutDetails, resume]);

  const invalidate = useCallback((reason: Expiry) => {
    setReview(null);
    if (reason !== 'quote_expired') updateDetails({ selectedSlot: null });
    setProblem({
      message: reason === 'pickup_started'
        ? copy(locale, 'Your selected pickup time has passed. Choose another time.',
          'Igihe wahisemo cyo gufata komande cyarangiye. Hitamo ikindi.')
        : checkoutError(new ApiError(reason), locale),
      canEditCart: false,
    });
  }, [locale, updateDetails]);

  useFocusEffect(useCallback(() => {
    if (!watchingWindows) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    function checkClock() {
      clearTimeout(timer);
      const currentTime = pickupNow();
      if (currentTime >= nextWindowStartsAt) {
        if (Platform.OS === 'web') {
          restorePickerFocus.current = menu?.slots.some(option =>
            Date.parse(option.startsAt) <= currentTime && Object.is(slotButtons.current.get(option.id), document.activeElement),
          ) ?? false;
        }
        void refreshMenu();
      }
      setClockTick(currentTime);
      if (Number.isFinite(nextDeadline) && nextDeadline > currentTime) {
        timer = setTimeout(checkClock, Math.min(2_147_483_647, Math.ceil(nextDeadline - currentTime)));
      }
    }

    if (AppState.currentState !== 'background' && AppState.currentState !== 'inactive') checkClock();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkClock();
      else clearTimeout(timer);
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, [menu, nextDeadline, nextWindowStartsAt, pickupNow, refreshMenu, watchingWindows]));

  useEffect(() => {
    if (!watchingWindows) return;
    if (expiredSelection) invalidate(expiredSelection);
    else if (quoteExpiresAt <= now) invalidate('quote_expired');
  }, [expiredSelection, invalidate, now, quoteExpiresAt, watchingWindows]);

  useEffect(() => {
    if (Platform.OS === 'web' && restorePickerFocus.current && document.activeElement === document.body) {
      pickupHeading.current?.focus();
    }
    restorePickerFocus.current = false;
  }, [clockTick]);

  useEffect(() => {
    if (Platform.OS === 'web' && previousStepWasReview.current !== reviewing) {
      stepHeading.current?.focus();
    }
    previousStepWasReview.current = reviewing;
  }, [reviewing]);

  useEffect(() => {
    if (invalidContact?.field === 'phone') phoneInput.current?.focus();
    else if (invalidContact?.field === 'email') emailInput.current?.focus();
  }, [invalidContact]);

  function updatePhone(value: string) {
    updateDetails({ phone: value });
    if (phoneInvalid) setInvalidContact(null);
  }

  function readContact(): CheckoutContact | null {
    const e164 = normalizePhone(phone);
    if (!e164 || (demo && e164 !== DEMO_PHONE)) {
      setInvalidContact({ field: 'phone' });
      return null;
    }
    if (demo) return { phone: e164 };

    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setInvalidContact({ field: 'email' });
      return null;
    }
    return { phone: e164, email: address };
  }

  function chooseSlot(id: string) {
    const option = availableSlots.find(item => item.id === id);
    if (!option || Date.parse(option.startsAt) <= pickupNow()) return;
    updateDetails({ selectedSlot: option });
    setReview(null);
    setProblem(null);
  }

  function handleSlotKey(event: { key: string; preventDefault: () => void }, id: string) {
    const current = availableSlots.findIndex((option) => option.id === id);
    const last = availableSlots.length - 1;
    if (controlsLocked || current < 0) return;

    let next = current;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown': next = current === last ? 0 : current + 1; break;
      case 'ArrowLeft':
      case 'ArrowUp': next = current === 0 ? last : current - 1; break;
      case 'Home': next = 0; break;
      case 'End': next = last; break;
      case ' ': break;
      default: return;
    }
    event.preventDefault();
    const nextId = availableSlots[next]?.id;
    if (!nextId) return;
    chooseSlot(nextId);
    slotButtons.current.get(nextId)?.focus();
  }

  async function submit() {
    if (!checkoutAllowed || checking.current || busy || !journal || draftSaving || draftStorageError) return;
    if (!restoringContact && (!menu || !slot || !cart.length || requiresCartEdit)) return;
    if (!restoringContact && slot && Date.parse(slot.startsAt) <= pickupNow()) {
      invalidate('pickup_started');
      void refreshMenu();
      return;
    }
    if (!restoringContact && quote && Date.parse(quote.expiresAt) <= pickupNow()) {
      invalidate('quote_expired');
      return;
    }
    const contact = readContact();
    if (!contact) return;

    checking.current = true;
    const shouldNavigate = guardNavigation();
    setProblem(null);
    if (!quote && !restoringContact) setRequestingQuote(true);
    try {
      if (restoringContact) {
        const order = await resumeCheckout(false, contact);
        if (shouldNavigate()) router.replace(order.paymentStatus === 'processing' ? '/payment' : '/(tabs)/orders');
      } else if (quote) {
        const order = await beginCheckout(quote, cart, contact);
        if (shouldNavigate()) router.replace(order.paymentStatus === 'processing' ? '/payment' : '/(tabs)/orders');
      } else if (menu && slot) {
        const result = await api.createQuote({ storeId: menu.store.id, slotId: slot.id, lines: cart });
        if (!shouldNavigate()) return;
        const receivedAt = pickupNow();
        if (Date.parse(slot.startsAt) <= receivedAt) {
          invalidate('pickup_started');
        } else if (Date.parse(result.expiresAt) <= receivedAt) {
          invalidate('quote_expired');
        } else {
          setReview({ quote: result, cartKey, slotKey });
        }
      }
    } catch (error) {
      if (!shouldNavigate()) return;
      const canEditCart = error instanceof ApiError && ['quote_changed', 'slot_unavailable'].includes(error.code);
      setProblem({ message: checkoutError(error, locale), canEditCart });
      if (error instanceof ApiError && ['quote_expired', 'quote_changed', 'slot_unavailable', 'reservation_expired'].includes(error.code)) {
        setReview(null);
        if (error.code === 'slot_unavailable' || error.code === 'reservation_expired') updateDetails({ selectedSlot: null });
        await refreshMenu().catch(() => {});
      }
    } finally {
      checking.current = false;
      setRequestingQuote(false);
    }
  }

  function editCart() {
    router.dismissTo('/cart');
  }

  const contactCard = (
    <Card>
      <Text variant="heading" accessibilityRole="header">{t('Guest contact', 'Amakuru y’umushyitsi')}</Text>
      <Text variant="small" tone="muted">{demo
        ? t('Use the demo number below. No calls or messages are sent.', 'Koresha nimero y’igerageza iri hasi. Nta guhamagara cyangwa ubutumwa bwoherezwa.')
        : restoringContact
          ? t('Enter the same phone number and email you used for this order.', 'Andika nimero ya telefoni na imeyili wakoresheje kuri iyi komande.')
          : t('Enter a phone number with its country code and an email for payment.', 'Andika nimero ya telefoni irimo indangagihugu na imeyili yo kwishyura.')}</Text>
      <TextInput
        ref={phoneInput}
        accessibilityLabel={demo ? t('Demo phone number', 'Nimero y’igerageza') : t('Phone number', 'Nimero ya telefoni')}
        {...fieldErrorProps(phoneInvalid, phoneErrorId)}
        autoComplete={demo ? 'off' : 'tel'}
        keyboardType="phone-pad"
        editable={!controlsLocked}
        maxLength={24}
        value={phone}
        onChangeText={updatePhone}
        placeholder={demo ? demoPhoneLabel : '+250 …'}
        placeholderTextColor={colors.muted}
        style={[styles.input, phoneInvalid && styles.invalidInput]}
      />
      {phoneInvalid && <Text nativeID={phoneErrorId} accessibilityRole="alert" tone="red">{demo
        ? t('Enter the demo phone number shown here.', 'Andika nimero y’igerageza yerekanwe hano.')
        : t('Use a phone number with a country code, starting with +.', 'Andika nimero ifite indangagihugu, itangizwa na +.')}</Text>}
      {demo ? (
        <Button label={t('Use demo number', 'Koresha nimero y’igerageza')} variant="secondary" disabled={controlsLocked} onPress={() => updatePhone(demoPhoneLabel)} />
      ) : (
        <>
          <TextInput
            ref={emailInput}
            accessibilityLabel={t('Email address', 'Aderesi ya imeyili')}
            {...fieldErrorProps(emailInvalid, emailErrorId)}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            editable={!controlsLocked}
            maxLength={254}
            value={email}
            onChangeText={(value) => { updateDetails({ email: value }); if (emailInvalid) setInvalidContact(null); }}
            placeholder={t('Email address', 'Aderesi ya imeyili')}
            placeholderTextColor={colors.muted}
            style={[styles.input, emailInvalid && styles.invalidInput]}
          />
          {emailInvalid && <Text nativeID={emailErrorId} accessibilityRole="alert" tone="red">
            {t('Enter a valid email address.', 'Andika aderesi ya imeyili yemewe.')}
          </Text>}
        </>
      )}
    </Card>
  );

  if (!checkoutAllowed) {
    return (
      <Screen safeBottom>
        <Text variant="title" accessibilityRole="header">{t('Checkout', 'Kwishyura')}</Text>
        <Text>{t('Open the Android or iOS app to place an order.', 'Fungura porogaramu ya Android cyangwa iOS kugira ngo utange komande.')}</Text>
        <Button label={t('Browse menu', 'Reba ibiribwa')} onPress={() => router.replace('/(tabs)')} />
      </Screen>
    );
  }

  if (!hydrated || (!journal && !restoreFailed)) {
    return <Screen safeBottom>{!draftStorageError && <Text>
      {t('Opening checkout…', 'Turimo gufungura aho kwishyurira…')}
    </Text>}</Screen>;
  }

  if (restoringContact && !restoreFailed) {
    return (
      <Screen safeBottom bottom={(
        <View style={styles.stack}>
          {problem && <Text selectable tone="red" accessibilityRole="alert">{problem.message}</Text>}
          <Button label={t('Resume checkout', 'Komeza kwishyura')} onPress={() => { void submit(); }}
            busy={busy} disabled={draftSaving || !!draftStorageError} />
        </View>
      )}>
        <Text variant="title" accessibilityRole="header">{t('Resume checkout', 'Komeza kwishyura')}</Text>
        {contactCard}
        <LegalDocumentLink kind="terms" />
      </Screen>
    );
  }

  if (restoreFailed || unfinished || cart.length === 0) {
    const viewOrders = restoreFailed || unfinished || savedOrder;
    return (
      <Screen safeBottom>
        <Text variant="title" accessibilityRole="header">{t('Checkout', 'Kwishyura')}</Text>
        <Card>
          <Text>{restoreFailed
            ? t('The saved order could not be opened.', 'Komande yabitswe ntishobora gufungurwa.')
            : unfinished
              ? t('An order is waiting to be restored.', 'Hari komande itegereje kongera gufungurwa.')
              : savedOrder ? t('Your latest order is in Orders.', 'Komande yawe ya nyuma iri muri Komande.')
                : t('Your cart is empty.', 'Agatebo kawe karimo ubusa.')}</Text>
          {problem && <Text selectable tone="red" accessibilityRole="alert">{problem.message}</Text>}
          <Button
            label={viewOrders ? t('Go to Orders', 'Jya muri Komande') : t('Browse menu', 'Reba ibiribwa')}
            onPress={() => router.replace(viewOrders ? '/(tabs)/orders' : '/(tabs)')}
          />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen key={quote ? 'review' : 'details'} safeBottom bottom={(
      <View style={styles.stack}>
        {problem && !(closed && problem.canEditCart) && <Text selectable tone="red" accessibilityRole="alert">{problem.message}</Text>}
        {tooManyLines && <Text tone="red" accessibilityRole="alert">{cartLineLimitNotice(locale)}</Text>}
        {requiresCartEdit || closed ? (
          <Button label={t('Edit cart', 'Hindura agatebo')} onPress={editCart} disabled={controlsLocked} />
        ) : (
          <>
            <Button label={quote ? t(`Confirm ${money(quote.total)} & continue`, `Emeza ${money(quote.total)} ukomeze`)
              : t('Review order', 'Reba komande')} onPress={() => { void submit(); }} busy={controlsLocked}
              disabled={!journal || !slot || draftSaving || !!draftStorageError} />
            {problem?.canEditCart && <Button label={t('Edit cart', 'Hindura agatebo')} variant="secondary"
              onPress={editCart} disabled={controlsLocked} />}
          </>
        )}
      </View>
    )}>
      <View style={styles.stack}>
        <Text ref={stepHeading} tabIndex={Platform.OS === 'web' ? -1 : undefined} variant="title" accessibilityRole="header">{quote
          ? t('Review your order', 'Reba komande yawe')
          : t('Pickup order', 'Komande yo gufata')}</Text>
        <Text tone="muted">{menu?.store.name[locale] ?? 'CrustCaper Kigali'}</Text>
      </View>

      {!quote && <>
      <Card>
        <Text ref={pickupHeading} tabIndex={Platform.OS === 'web' ? -1 : undefined}
          variant="heading" accessibilityRole="header">{t('Pickup time', 'Igihe cyo gufata')}</Text>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('Pickup time', 'Igihe cyo gufata')} style={styles.slotGroup}>
          {futureSlots.map((option) => {
            const checked = option.id === slot?.id;
            const disabled = !option.available || controlsLocked;
            const timeLabel = slotLabel(option, locale);
            const label = option.available ? timeLabel : `${timeLabel} · ${t('Unavailable', 'Ntikiboneka')}`;
            const webKeyboard = Platform.OS === 'web' ? {
              tabIndex: !disabled && option.id === (slot?.id ?? availableSlots[0]?.id) ? 0 as const : -1 as const,
              onKeyDown: (event: { key: string; preventDefault: () => void }) => handleSlotKey(event, option.id),
            } : {};
            return (
              <Pressable
                key={option.id}
                ref={(element) => {
                  if (element) slotButtons.current.set(option.id, element);
                  else slotButtons.current.delete(option.id);
                }}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked, disabled }}
                aria-checked={checked}
                aria-disabled={disabled}
                disabled={disabled}
                onPress={() => chooseSlot(option.id)}
                {...webKeyboard}
                style={({ pressed }) => [styles.slot, checked && styles.selected, (pressed || !option.available) && styles.dimmed]}
              >
                <Icon name={checked ? 'radio-button-on' : 'radio-button-off'} size={20} />
                <Text style={styles.shrink}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        {noAvailableSlots && (
          <>
            <Text tone={closed ? 'red' : 'muted'} accessibilityRole={closed ? 'alert' : undefined}>{closed
              ? t('Pickup orders are closed right now. You can still edit your cart.', 'Kwakira komande zo gufata byafunzwe ubu. Uracyashobora guhindura agatebo kawe.')
              : refreshing
              ? t('Checking pickup times…', 'Turimo kugenzura ibihe byo gufata…')
              : status === 'ready'
                ? t('No pickup times are available right now.', 'Nta gihe cyo gufata komande kiboneka ubu.')
                : t('Pickup availability unconfirmed.', 'Igihe cyo gufata komande ntikiramenyekana.')}</Text>
            <Button label={t('Refresh pickup times', 'Vugurura ibihe byo gufata')} variant="secondary" busy={refreshing} onPress={() => { void refreshMenu(); }} />
          </>
        )}
      </Card>

      {!closed && contactCard}
      </>}

      {quote && <Card>
        {reviewedSlot && <View style={styles.detailRow}>
          <Text variant="label">{t('Pickup time', 'Igihe cyo gufata')}</Text>
          <Text style={styles.shrink}>{slotLabel(reviewedSlot, locale)}</Text>
        </View>}
        {quote.changes.filter(({ kind }) => kind === 'slot').map((change, index) => <Text key={index} tone="red">{changeLabel(change, locale, menu)}</Text>)}
        <View style={styles.detailRow}>
          <Text variant="label">{t('Phone number', 'Nimero ya telefoni')}</Text>
          <Text style={styles.shrink}>{phone.trim()}</Text>
        </View>
        {!demo && <View style={styles.detailRow}>
          <Text variant="label">{t('Email address', 'Aderesi ya imeyili')}</Text>
          <Text style={styles.shrink}>{email.trim()}</Text>
        </View>}
        {!requiresCartEdit && <Button label={t('Edit pickup or contact', 'Hindura igihe cyangwa amakuru yawe')} variant="secondary"
          disabled={controlsLocked} onPress={() => { setReview(null); setProblem(null); }} />}
      </Card>}
      <Card>
        <Text variant="heading" accessibilityRole="header">{t('Order summary', 'Incamake ya komande')}</Text>
        {quotedCart?.requiresCartEdit && <Text tone="red" accessibilityRole="alert">
          {t('Your cart cannot be filled as selected. Edit it to continue.', 'Ibyo wahisemo mu gatebo ntibiboneka uko biri. Hindura agatebo kugira ngo ukomeze.')}
        </Text>}
        {quotedCart?.removed.map((line) => (
          <View key={`${line.sku}:${line.modifierIds.join(',')}`} style={styles.stack}>
            <Text tone="red">{line.quantity} × {itemName(line.sku, locale, menu)} · {t('Unavailable', 'Ntiboneka')}</Text>
            {line.modifierIds.length > 0 && <Text variant="small" tone="muted">{itemOptions(line, locale, menu)}</Text>}
          </View>
        ))}
        {reviewedLines.map(({ current: line, previous }) => {
          const { name, options } = orderItemLabels(line, locale, menu);
          const { soldItem } = line;
          return (
            <View key={`${line.sku}:${line.modifierIds.join(',')}`} style={styles.row}>
              <View style={styles.shrink}>
                <Text>{line.quantity} × {name}</Text>
                {!!options && <Text variant="small" tone="muted">{options}</Text>}
                {quote && <PurchasedRecipe locale={locale} soldItem={soldItem} />}
                {previous && previous.unitPrice !== line.unitPrice && <Text variant="small" tone="red">
                  {t('Price per item', 'Igiciro kuri kimwe')} · {money(previous.unitPrice)} → {money(line.unitPrice)}
                </Text>}
                {previous && previous.quantity !== line.quantity && <Text variant="small" tone="red">
                  {t('Quantity', 'Umubare')} · {previous.quantity} → {line.quantity}
                </Text>}
              </View>
              <Text style={styles.amount}>{money(line.quantity * line.unitPrice)}</Text>
            </View>
          );
        })}
        {quote && (
          <>
            <View style={styles.row}>
              <Text style={styles.shrink} tone="muted">{t('Included tax', 'Umusoro urimo')}</Text>
              <Text tone="muted" style={styles.amount}>{money(quote.tax)}</Text>
            </View>
          </>
        )}
        <View style={[styles.row, styles.total]}>
          <Text variant="label" style={styles.shrink}>{quote ? t('Total', 'Igiteranyo') : t('Estimated total', 'Igiteranyo cy’agateganyo')}</Text>
          <Text variant="label" style={styles.amount}>{money(quote?.total ?? total)}</Text>
        </View>
        {quote && !requiresCartEdit && <Button label={t('Edit cart', 'Hindura agatebo')} variant="ghost"
          disabled={controlsLocked} onPress={editCart} />}
        {!requiresCartEdit && !closed && <Text variant="small" tone="muted">{quote
          ? demo
            ? t('Confirm the shown items, total and time to open demo payment.', 'Emeza ibyo ubonye, igiteranyo n’igihe kugira ngo wishyure mu igerageza.')
            : t('Confirm the items, total and pickup time to continue to payment.', 'Emeza ibiribwa, igiteranyo n’igihe cyo gufata komande kugira ngo wishyure.')
          : t('We’ll confirm the items, price and time before payment.', 'Tuzemeza ibiribwa, igiciro n’igihe mbere yo kwishyura.')}</Text>}
        <LegalDocumentLink kind="terms" />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 6 },
  slotGroup: { gap: 9 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 12 },
  detailRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 10, rowGap: 2 },
  amount: { maxWidth: '100%', flexShrink: 1, marginLeft: 'auto', textAlign: 'right' },
  shrink: { flexShrink: 1 },
  total: { borderTopColor: colors.border, borderTopWidth: 1, paddingTop: 10 },
  slot: {
    minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 12,
    paddingHorizontal: 10, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 9,
  },
  selected: { borderColor: colors.green, backgroundColor: colors.mint },
  dimmed: { opacity: 0.62 },
  input: {
    minHeight: 48, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 16, color: colors.ink, borderWidth: 1, borderColor: colors.border, borderRadius: 12,
  },
  invalidInput: { borderColor: colors.red },
});
