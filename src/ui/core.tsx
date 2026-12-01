import Ionicons from '@expo/vector-icons/Ionicons';
import { useScrollToTop } from '@react-navigation/native';
import { useRef } from 'react';
import type { ComponentProps, ComponentPropsWithRef, PropsWithChildren, ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, RefreshControl,
  ScrollView, StyleSheet, Text as NativeText, View,
} from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const colors = {
  ink: '#241620',
  plum: '#2B1827',
  cream: '#FAF6EF',
  mustard: '#F2BA4B',
  green: '#345C4A',
  muted: '#61555D',
  paper: '#F4EADF',
  white: '#FFFCF7',
  border: '#DDD0C4',
  red: '#9D342F',
  mint: '#E7EEE5',
};

const type = StyleSheet.create({
  body: { fontSize: 15, lineHeight: 22 },
  title: { fontSize: 26, lineHeight: 32, letterSpacing: -0.6, fontWeight: '800' },
  heading: { fontSize: 19, lineHeight: 24, letterSpacing: -0.2, fontWeight: '700' },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '600' },
  small: { fontSize: 14, lineHeight: 20 },
});

export function Text({
  variant = 'body', tone = 'ink', style, ...props
}: ComponentPropsWithRef<typeof NativeText> & { variant?: keyof typeof type; tone?: keyof typeof colors; tabIndex?: 0 | -1 }) {
  return <NativeText {...props} style={[type[variant], { color: colors[tone] }, style]} />;
}

export function Icon({ name, color = colors.ink, size = 22 }: {
  name: ComponentProps<typeof Ionicons>['name']; color?: string; size?: number;
}) {
  return <Ionicons name={name} size={size} color={color} accessible={false} aria-hidden />;
}

export function Button({ label, onPress, variant = 'primary', disabled, busy }: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        pressed && styles.pressed,
        (disabled || busy) && styles.dimmed,
      ]}
    >
      {busy && <ActivityIndicator color={variant === 'ghost' ? colors.green : colors.ink} size="small" />}
      <Text variant="label" tone={variant === 'ghost' ? 'green' : 'ink'} style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Screen({ children, bottom, onRefresh, refreshing, safeBottom = false }: PropsWithChildren<{
  bottom?: ReactNode;
  onRefresh?: () => void;
  refreshing?: boolean;
  safeBottom?: boolean;
}>) {
  const scroll = useRef<ScrollView>(null);
  useScrollToTop(scroll);
  const insets = useSafeAreaInsets();
  const extraBottom = safeBottom ? insets.bottom : 0;
  const sides = { paddingLeft: 16 + insets.left, paddingRight: 16 + insets.right };
  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        ref={scroll}
        style={styles.scroll}
        contentContainerStyle={[styles.content, sides, !bottom && { paddingBottom: 24 + extraBottom }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode={Platform.OS === 'web' ? 'none' : 'on-drag'}
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
      >
        {children}
      </ScrollView>
      {bottom && <View style={[styles.footer, sides, { paddingBottom: 10 + extraBottom }]}>{bottom}</View>}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cream },
  scroll: { flex: 1 },
  content: { paddingVertical: 16, gap: 14 },
  footer: {
    paddingTop: 10, borderTopWidth: 1,
    borderTopColor: colors.border, backgroundColor: colors.cream,
  },
  button: {
    minHeight: 48, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 9,
    alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8,
  },
  primary: { backgroundColor: colors.mustard },
  secondary: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  pressed: { opacity: 0.78 },
  dimmed: { opacity: 0.58 },
  buttonText: { textAlign: 'center', flexShrink: 1, fontWeight: '700' },
  card: { borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, padding: 14, gap: 8 },
});
