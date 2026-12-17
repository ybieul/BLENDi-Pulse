// apps/mobile/src/features/diet/components/DietScreenHeader.tsx
// CP-N3.2 — Cabeçalho das telas da dieta (a pilha do Diário não usa o header
// nativo — headerShown: false): voltar, título e uma ação à direita (ex.: ⋯).

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { fontSizes, fonts, fontWeights, sizes, spacing, textLines } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';

export interface DietScreenHeaderProps {
  title: string;
  onBack: () => void;
  right?: ReactNode;
  testID?: string;
}

export function DietScreenHeader({ title, onBack, right, testID = 'diet-screen-header' }: DietScreenHeaderProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const styles = StyleSheet.create({
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: insets.top + spacing.md,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
    },
    back: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
    title: { flex: 1, color: colors.text.primary, fontFamily: fonts.display, fontSize: fontSizes.xl, fontWeight: fontWeights.bold },
    right: { minWidth: sizes.touchTarget, alignItems: 'flex-end' },
  });
  return (
    <View style={styles.header} testID={testID}>
      <Pressable
        testID={`${testID}-back`}
        accessibilityRole="button"
        accessibilityLabel={t('diet.common.back')}
        onPress={onBack}
        style={styles.back}
      >
        <Ionicons name="arrow-back" size={sizes.iconLg} color={colors.text.primary} />
      </Pressable>
      <Text style={styles.title} accessibilityRole="header" numberOfLines={textLines.single}>
        {title}
      </Text>
      <View style={styles.right}>{right}</View>
    </View>
  );
}
