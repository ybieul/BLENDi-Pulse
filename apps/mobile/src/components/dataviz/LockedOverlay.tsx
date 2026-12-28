// CP-N4.1 — Parte bloqueada do grátis: um desenho de EXEMPLO embaçado com o
// convite por cima. O que fica embaixo nunca é dado da pessoa e fica fora do
// leitor de tela. iOS desfoca de verdade; no Android o BlurView só pinta, então
// um véu com token faz o papel (o mesmo caminho do RecipeCard).
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, dataviz, fontSizes, fonts, fontWeights, sizes, spacing } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { useResolvedTheme } from '../../hooks/useResolvedTheme';

const { lock } = dataviz;

export interface LockedOverlayProps {
  /** Desenho de exemplo (opcional: o véu também cobre o que já está atrás). */
  children?: ReactNode;
  label: string;
  accessibilityHint?: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function LockedOverlay({ children, label, accessibilityHint, onPress, style, testID = 'locked-overlay' }: LockedOverlayProps) {
  const colors = useColors();
  const palette = colors.dataviz;
  const theme = useResolvedTheme();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={[styles.frame, style]}
    >
      {children ? (
        <View
          testID={`${testID}-example`}
          style={styles.example}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {children}
        </View>
      ) : null}
      {Platform.OS === 'ios' ? (
        <BlurView intensity={lock.blurIntensity} tint={theme} style={StyleSheet.absoluteFill} />
      ) : (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.lockedVeil }]} />
      )}
      <View style={styles.message}>
        <View style={[styles.icon, { backgroundColor: palette.pillSelected }]}>
          <Ionicons name="lock-closed" size={sizes.iconMd} color={palette.pillSelectedText} />
        </View>
        <View style={[styles.labelPill, { backgroundColor: palette.card }]}>
          <Text style={[styles.label, { color: colors.text.primary }]}>{label}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderRadius: dataviz.card.tileRadius },
  example: { opacity: lock.previewOpacity },
  message: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.md },
  icon: { width: lock.icon, height: lock.icon, borderRadius: lock.icon / 2, alignItems: 'center', justifyContent: 'center' },
  labelPill: { borderRadius: borderRadius.full, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  label: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold, textAlign: 'center' },
});
