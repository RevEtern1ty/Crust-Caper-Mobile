import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Card, colors, Text } from '../ui/core';
import { displayOrderId } from './labels';

export function OrderSelection({ title, orderIds, selectedId, onSelect }: {
  title: string;
  orderIds: string[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <Card>
      <Text variant="heading" accessibilityRole="header">{title}</Text>
      <View style={styles.choices}>
        {orderIds.map(id => (
          <Pressable key={id} accessibilityRole="button"
            aria-pressed={Platform.OS === 'web' ? id === selectedId : undefined}
            accessibilityState={Platform.OS === 'web' ? undefined : { selected: id === selectedId }}
            style={[styles.choice, id === selectedId && styles.selected]}
            onPress={() => onSelect(id)}>
            <Text variant="label">{displayOrderId(id)}</Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  selected: { backgroundColor: colors.mint, borderColor: colors.green },
});
