import { Header, HeaderBackButton } from '@react-navigation/elements';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { type ComponentProps, useEffect, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckoutProvider } from '../src/checkout/context';
import { PickupAlertResponses } from '../src/checkout/pickup-alert';
import { purgeExpiredSharedDocuments } from '../src/checkout/document-sharing';
import { ShopProvider, useShop } from '../src/state/shop';
import { Button, colors, Text } from '../src/ui/core';
import { copy } from '../src/ui/format';

export const unstable_settings = { anchor: '(tabs)' };

function rwWebBack({ canGoBack, ...props }: ComponentProps<typeof HeaderBackButton> & { canGoBack?: boolean }) {
  if (!canGoBack) return null;
  return <HeaderBackButton {...props} accessibilityLabel={props.label ? 'Subira · ' + props.label : 'Subira'} />;
}

function Routes() {
  const { hydrated, locale, mode, setLocale, webCheckout } = useShop();
  const headerLeft = Platform.OS === 'web' && locale === 'rw' ? rwWebBack : undefined;
  const privacyTitle = copy(locale, 'Order privacy', 'Amakuru bwite ya komande');
  useEffect(() => {
    if (!webCheckout || !hydrated || typeof window === 'undefined') return;

    const url = new URL(window.location.href);
    if (url.pathname !== '/cart' && url.pathname !== '/orders' && url.pathname !== '/privacy'
      && url.pathname !== '/order-privacy' && !url.pathname.startsWith('/product/') && !url.pathname.startsWith('/order/')) return;
    const handoff = url.searchParams.getAll('storefrontLocale');
    if (handoff.length !== 1) return;
    const next = handoff[0];
    if (next !== 'en' && next !== 'rw') return;

    // Catalog links open a new document. Consume the language hint once and keep other route parameters.
    url.searchParams.delete('storefrontLocale');
    window.history.replaceState(window.history.state, '', url);
    if (next !== locale) setLocale(next);
  }, [hydrated, locale, setLocale, webCheckout]);
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  return (
    <Stack screenOptions={{
      contentStyle: { backgroundColor: colors.cream },
      headerStyle: { backgroundColor: colors.plum },
      headerTintColor: colors.cream,
      headerShadowVisible: false,
      headerTitleStyle: { fontSize: 18, fontWeight: '700' },
      headerBackButtonDisplayMode: 'minimal',
      headerLeft,
    }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: copy(locale, 'Menu', 'Ifunguro') }} />
      <Stack.Screen name="product/[sku]" options={{ title: copy(locale, 'Menu item', 'Ifunguro') }} />
      <Stack.Screen name="cart" options={{ title: copy(locale, 'Your cart', 'Igitebo cyawe') }} />
      <Stack.Screen name="checkout" options={{ title: copy(locale, 'Checkout', 'Kwemeza komande') }} />
      <Stack.Screen name="payment" options={{ title: mode === 'demo'
        ? copy(locale, 'Test payment', 'Kwishyura by’igerageza') : copy(locale, 'Payment', 'Kwishyura') }} />
      <Stack.Screen name="payment-return" options={{ headerShown: false }} />
      <Stack.Screen name="web-payment-return" options={{ headerShown: false }} />
      <Stack.Screen name="order/[publicId]" options={{ title: copy(locale, 'Pickup order', 'Komande yo gufata') }} />
      <Stack.Screen name="order-recovery" options={{ title: copy(locale, 'Find an order', 'Shaka komande') }} />
      {(['privacy', 'order-privacy'] as const).map(name => <Stack.Screen key={name} name={name} options={{
        title: privacyTitle,
        // Let the browser shrink the title row even before the navigator observes the new width.
        header: Platform.OS === 'web' ? ({ back, options }) => (
          <Header back={back} title={privacyTitle} headerLeft={headerLeft}
            headerBackButtonDisplayMode={options.headerBackButtonDisplayMode}
            headerShadowVisible={options.headerShadowVisible}
            headerStyle={options.headerStyle}
            headerTintColor={options.headerTintColor}
            headerTitleStyle={options.headerTitleStyle}
            headerTitleContainerStyle={styles.privacyHeaderTitle}
          />
        ) : undefined,
      }} />)}
      <Stack.Screen name="settings" options={{ title: copy(locale, 'Settings', 'Amagenamiterere') }} />
    </Stack>
  );
}

function DraftStorageNotice() {
  const { draftStorageError, locale, retryDraftStorage } = useShop();
  const insets = useSafeAreaInsets();
  const [retrying, setRetrying] = useState(false);
  if (!draftStorageError) return null;

  const message = draftStorageError === 'read'
    ? copy(locale, 'Your saved cart could not be opened.', 'Agatebo kawe kabitswe ntikashoboye gufunguka.')
    : copy(locale, 'Your cart changes are unsaved. Keep this screen open and retry.', 'Ibyahindutse mu gatebo ntibyabitswe. Guma hano wongere ugerageze.');

  async function retry() {
    setRetrying(true);
    try {
      await retryDraftStorage();
    } finally {
      setRetrying(false);
    }
  }

  return (
    <View style={[styles.storageNotice, { paddingBottom: 10 + insets.bottom }]}>
      <Text variant="small" tone="red" accessibilityRole="alert" style={styles.storageMessage}>{message}</Text>
      <Button label={copy(locale, 'Retry cart storage', 'Ongera ugerageze kubika agatebo')} variant="secondary"
        busy={retrying} onPress={() => { void retry(); }} />
    </View>
  );
}

export default function RootLayout() {
  useEffect(() => {
    purgeExpiredSharedDocuments();
    const handle = AppState.addEventListener('change', (state) => {
      if (state === 'active') purgeExpiredSharedDocuments();
    });
    return () => handle.remove();
  }, []);
  return (
    <View style={styles.backdrop}>
      <View style={styles.frame}>
        <SafeAreaProvider>
          <ShopProvider>
            <CheckoutProvider>
              <StatusBar style="light" />
              <Routes />
              <PickupAlertResponses />
              <DraftStorageNotice />
            </CheckoutProvider>
          </ShopProvider>
        </SafeAreaProvider>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', backgroundColor: colors.paper },
  frame: {
    flex: 1, width: '100%', backgroundColor: colors.cream,
    ...(Platform.OS === 'web' ? { maxWidth: 760, borderLeftWidth: 1, borderRightWidth: 1, borderColor: colors.border } : {}),
  },
  privacyHeaderTitle: { flexShrink: 1, minWidth: 0 },
  storageNotice: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12, rowGap: 6,
    paddingHorizontal: 18, paddingTop: 10, backgroundColor: colors.cream,
    borderTopWidth: 1, borderTopColor: colors.border,
  },
  storageMessage: { flexGrow: 1, flexShrink: 1, flexBasis: 120 },
});
