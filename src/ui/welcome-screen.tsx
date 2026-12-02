import { ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useShop } from '../state/shop';
import { useWelcome } from '../state/welcome';
import { Button, colors, Icon, Text } from './core';
import { copy } from './format';
import { menuPhoto } from './menu-photos';

const brandMark = require('../../assets/brand-mark.png');

export default function WelcomeScreen() {
  const { mode, enter } = useWelcome();
  const { locale, setLocale, menu, fixturePhotos } = useShop();
  const { height, width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const compact = height < 720 || fontScale > 1.3;
  const heroHeight = Math.min(compact ? 240 : 336, Math.max(168, width * (compact ? 0.53 : 0.74)));
  const signature = menu?.products.find(product => product.sku === 'double-smash' && product.available);
  const signaturePhoto = signature && menuPhoto(signature.sku, fixturePhotos, signature.photoUrl);

  if (mode === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.mustard} accessibilityLabel={copy(locale, 'Opening CrustCaper', 'CrustCaper irimo gufunguka')} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, {
        paddingTop: insets.top + 16, paddingBottom: insets.bottom + 22,
        paddingLeft: insets.left + 20, paddingRight: insets.right + 20,
      }]}
    >
      <View style={styles.top}>
        <View style={styles.brand}>
          <Image source={brandMark} style={styles.mark} accessible={false} />
          <Text variant="heading" tone="cream" style={styles.wordmark}>CrustCaper</Text>
        </View>
        <View style={styles.languages}>
          {(['en', 'rw'] as const).map(language => (
            <Pressable
              key={language}
              accessibilityRole="button"
              accessibilityLabel={language === 'en' ? 'English' : 'Ikinyarwanda'}
              aria-pressed={Platform.OS === 'web' ? language === locale : undefined}
              accessibilityState={{ selected: Platform.OS === 'web' ? undefined : language === locale }}
              accessibilityLanguage={language}
              onPress={() => setLocale(language)}
              style={({ pressed }) => [styles.language, language === locale && styles.activeLanguage, pressed && styles.pressed]}
            >
              <Text variant="small" tone={language === locale ? 'plum' : 'cream'} style={styles.languageText}>{language.toUpperCase()}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={[styles.hero, { height: heroHeight }]}>
        {signaturePhoto && signature ? (
          <>
            <Image source={signaturePhoto} resizeMode="cover" style={styles.photo} accessible={false} />
            <View style={styles.signature}><Text variant="small" tone="mustard" style={styles.signatureText}>{signature.name[locale]}</Text></View>
          </>
        ) : <Image source={brandMark} style={styles.heroMark} accessible={false} />}
      </View>
      <View style={styles.body}>
        <View style={styles.location}>
          <Icon name="location-outline" color={colors.mustard} size={17} />
          <Text variant="small" tone="mustard" style={styles.eyebrow}>{copy(locale, 'KIGALI · PICKUP', 'KIGALI · KWAKIRA KOMANDE')}</Text>
        </View>
        <Text variant="title" tone="cream" accessibilityRole="header" style={styles.title}>
          {copy(locale, 'Big flavour.\nEasy pickup.', 'Uburyohe bwinshi.')}
        </Text>
        <Text tone="cream" style={styles.description}>
          {copy(locale, 'Choose your favourite burger and pick it up in Kigali.', 'Hitamo burgeri ukunda, uyifate i Kigali.')}
        </Text>
      </View>
      <View style={styles.actions}>
        <Button label={copy(locale, 'Browse menu', 'Reba ifunguro')} onPress={enter} />
        <Text variant="small" tone="cream" style={styles.guest}>{copy(locale, 'No account needed', 'Nta konti ikenewe')}</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.plum },
  loading: { flex: 1, backgroundColor: colors.plum, alignItems: 'center', justifyContent: 'center' },
  content: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center', gap: 18 },
  top: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  brand: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 8 },
  mark: { width: 30, height: 30, resizeMode: 'contain' },
  wordmark: { flexShrink: 1, letterSpacing: -0.5 },
  languages: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 16, borderWidth: 1, borderColor: '#72586D' },
  language: { minHeight: 48, minWidth: 48, padding: 7, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  activeLanguage: { backgroundColor: colors.mustard },
  languageText: { fontWeight: '800' },
  pressed: { opacity: 0.65 },
  hero: { alignItems: 'center', justifyContent: 'center', borderRadius: 24, overflow: 'hidden', backgroundColor: '#462B3E' },
  heroMark: { width: 76, height: 76, resizeMode: 'contain' },
  photo: { width: '100%', height: '100%' },
  signature: { position: 'absolute', bottom: 12, left: 12, backgroundColor: colors.plum, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 6 },
  signatureText: { fontWeight: '800', letterSpacing: 0.4 },
  body: { gap: 8 },
  location: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  eyebrow: { flexShrink: 1, fontWeight: '800', letterSpacing: 1.1 },
  title: { fontSize: 41, lineHeight: 46, letterSpacing: -1.6 },
  description: { opacity: 0.88 },
  actions: { marginTop: 'auto', gap: 8 },
  guest: { textAlign: 'center', opacity: 0.82 },
});
