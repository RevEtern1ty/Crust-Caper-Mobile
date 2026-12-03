import { PlatformPressable } from '@react-navigation/elements';
import { CommonActions, useLinkBuilder } from '@react-navigation/native';
import { Tabs, useRouter } from 'expo-router';
import type { ComponentProps } from 'react';
import { Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShop } from '../../src/state/shop';
import { useWelcome, WelcomeProvider } from '../../src/state/welcome';
import { CartHeaderButton } from '../../src/ui/cart-header-button';
import { colors, Icon, Text } from '../../src/ui/core';
import { copy } from '../../src/ui/format';

function BrandHeader() {
  const { top, left, right } = useSafeAreaInsets();
  const { locale } = useShop();
  const router = useRouter();
  return (
    <View style={[styles.header, { paddingTop: top + 2, paddingLeft: 12 + left, paddingRight: 12 + right }]}>
      <View style={styles.brand} accessible accessibilityLabel="CrustCaper">
        <Image source={require('../../assets/brand-mark.png')} style={styles.mark} accessible={false} />
        <Text variant="heading" tone="cream" style={styles.wordmark}>CrustCaper</Text>
      </View>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={copy(locale, 'Language settings', 'Guhitamo ururimi')}
          onPress={() => router.push('/settings')} style={({ pressed }) => [styles.language, pressed && styles.pressed]}>
          <Text variant="small" tone="cream" style={styles.languageLabel}>{locale.toUpperCase()}</Text>
        </Pressable>
        <CartHeaderButton />
      </View>
    </View>
  );
}

type TabBarProps = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

function CustomerTabBar({ state, descriptors, navigation, insets }: TabBarProps) {
  const { buildHref } = useLinkBuilder();
  const { locale } = useShop();
  return (
    <View role="tablist" style={[styles.tabBar, {
      paddingBottom: insets.bottom + 3, paddingLeft: insets.left, paddingRight: insets.right,
    }]}>
      {state.routes.map((route, index) => {
        const options = descriptors[route.key]?.options;
        const focused = state.index === index;
        const title = options?.title ?? route.name;
        const color = focused ? colors.green : colors.muted;
        const position = index + 1;
        const count = state.routes.length;
        const accessibilityLabel = Platform.OS === 'ios'
          ? copy(locale, `${title}, tab, ${position} of ${count}`, `${title}, tabu ya ${position} muri ${count}`)
          : title;
        return (
          <PlatformPressable key={route.key}
            role={Platform.OS === 'ios' ? 'button' : 'tab'} aria-label={accessibilityLabel} aria-selected={focused}
            accessibilityLanguage={locale}
            accessibilityLargeContentTitle={title} accessibilityShowsLargeContentViewer
            href={buildHref(route.name, route.params)} pressOpacity={1}
            onPress={() => {
              const behavior = options?.tabBarRepeatedPressBehavior;
              const event = navigation.emit({
                type: 'tabPress', target: route.key, canPreventDefault: true,
                data: { behavior: {
                  scrollToTop: focused && behavior?.scrollToTop !== false,
                  popToTop: focused && behavior?.popToTop !== false,
                } },
              });
              if (!focused && !event.defaultPrevented) {
                navigation.dispatch({ ...CommonActions.navigate(route.name, route.params), target: state.key });
              }
            }}
            onLongPress={() => navigation.emit({ type: 'tabLongPress', target: route.key })}
            style={styles.tab}
          >
            <View style={[styles.tabIcon, focused && styles.activeIcon]}>
              {options?.tabBarIcon?.({ focused, color, size: 20 })}
            </View>
            <Text numberOfLines={1} style={[styles.tabLabel, { color }]}>{title}</Text>
          </PlatformPressable>
        );
      })}
    </View>
  );
}

export default function TabLayout() {
  return <WelcomeProvider><TabNavigator /></WelcomeProvider>;
}

function TabNavigator() {
  const { locale } = useShop();
  const { mode } = useWelcome();
  return (
    <Tabs tabBar={props => mode !== 'menu' && props.state.routes[props.state.index]?.name === 'index'
      ? null : <CustomerTabBar {...props} />} screenOptions={{ header: () => <BrandHeader /> }}>
      <Tabs.Screen name="index" options={{
        headerShown: mode === 'menu',
        title: copy(locale, 'Menu', 'Ifunguro'),
        tabBarIcon: ({ focused, color, size }) => <Icon name={focused ? 'restaurant' : 'restaurant-outline'} size={size} color={color} />,
      }} />
      <Tabs.Screen name="orders" options={{
        title: copy(locale, 'Orders', 'Komande'),
        tabBarIcon: ({ focused, color, size }) => <Icon name={focused ? 'receipt' : 'receipt-outline'} size={size} color={color} />,
      }} />
      <Tabs.Screen name="pickup" options={{
        title: copy(locale, 'Pickup', 'Kwakira'),
        tabBarIcon: ({ focused, color, size }) => <Icon name={focused ? 'location' : 'location-outline'} size={size} color={color} />,
      }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: colors.plum, paddingBottom: 2, columnGap: 6,
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', minHeight: 44 },
  wordmark: { flexShrink: 1, fontSize: 18, lineHeight: 23, fontWeight: '800', letterSpacing: -0.4 },
  mark: { width: 23, height: 23, resizeMode: 'contain' },
  actions: { flexDirection: 'row', marginLeft: 'auto', alignItems: 'center' },
  language: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  languageLabel: { fontWeight: '700' },
  pressed: { backgroundColor: '#442C40' },
  tabBar: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'stretch', paddingTop: 3,
    borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.white,
  },
  // Equal at ordinary sizes. Larger text can move an entire destination to the next row.
  tab: {
    minWidth: '33.33%', maxWidth: '100%', flexBasis: 'auto', flexGrow: 1, flexShrink: 0, minHeight: 48,
    alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 3,
  },
  tabIcon: { width: 38, height: 23, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  activeIcon: { backgroundColor: colors.mint },
  tabLabel: { fontSize: 12, lineHeight: 16, fontWeight: '600', textAlign: 'center' },
});
