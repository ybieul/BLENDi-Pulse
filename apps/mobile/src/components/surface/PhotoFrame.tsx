// CP-R2 — Moldura da foto (Pantry Scanner): a foto tirada, cortada com cantos
// arredondados, com a etiqueta escura à esquerda ("Foto da geladeira") e a
// ação clara à direita ("Tirar outra"). Sem foto, mostra o degradê da
// geladeira. Recebe textos prontos.
import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { borderRadius, fontSizes, fontWeights, fonts, opacities, spacing, surface, textLines } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

export interface PhotoFrameProps {
  uri?: string | null;
  label: string;
  action?: { label: string; onPress: () => void; accessibilityLabel?: string; disabled?: boolean; testID?: string };
  /** Descrição falada da foto. */
  accessibilityLabel?: string;
  /** Por cima da foto (ex.: carregando). */
  children?: ReactNode;
  testID?: string;
}

export function PhotoFrame({ uri, label, action, accessibilityLabel, children, testID }: PhotoFrameProps) {
  const palette = useColors().surface;
  return (
    <View testID={testID} style={styles.frame}>
      {uri ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          accessible={Boolean(accessibilityLabel)}
          accessibilityLabel={accessibilityLabel}
        />
      ) : (
        <LinearGradient colors={palette.fridge.colors} start={GRADIENT_START} end={GRADIENT_END} style={StyleSheet.absoluteFill} />
      )}
      {children}
      <View style={[styles.chip, styles.left, { backgroundColor: palette.photoLabel }]}>
        <Text style={[styles.chipText, { color: palette.photoChipText }]} numberOfLines={textLines.single} maxFontSizeMultiplier={surface.type.maxFontScale}>
          {label}
        </Text>
      </View>
      {action ? (
        <Pressable
          testID={action.testID}
          accessibilityRole="button"
          accessibilityLabel={action.accessibilityLabel ?? action.label}
          accessibilityState={{ disabled: action.disabled }}
          disabled={action.disabled}
          hitSlop={HIT_SLOP}
          onPress={action.onPress}
          style={({ pressed }) => [
            styles.chip,
            styles.right,
            { backgroundColor: palette.photoAction },
            (pressed || action.disabled) && { opacity: action.disabled ? opacities.disabled : opacities.pressed },
          ]}
        >
          <Text style={[styles.chipText, { color: palette.photoActionText }]} numberOfLines={textLines.single} maxFontSizeMultiplier={surface.type.maxFontScale}>
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const HIT_SLOP = { top: spacing.md, bottom: spacing.md, left: spacing.md, right: spacing.md };

const styles = StyleSheet.create({
  frame: { height: surface.photoFrame.height, borderRadius: surface.photoFrame.radius, overflow: 'hidden' },
  chip: {
    position: 'absolute',
    bottom: surface.photoFrame.inset,
    paddingHorizontal: surface.pill.chipPaddingX,
    paddingVertical: surface.pill.chipPaddingY,
    borderRadius: borderRadius.full,
    maxWidth: surface.photoFrame.chipMaxWidth,
  },
  left: { left: surface.photoFrame.inset },
  right: { right: surface.photoFrame.inset },
  chipText: { fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
});
