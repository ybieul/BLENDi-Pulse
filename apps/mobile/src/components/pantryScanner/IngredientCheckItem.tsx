// CP-R2 — item da lista do Pantry Scanner sobre o CheckRow do kit (quadradinho
// com ✓, etiqueta "Alergia" à direita, aviso da garrafa alcoólica embaixo e a
// quantidade estimada apagada). Mesmas props e o mesmo toque leve de antes;
// resolve a pendência de fonte do R0 (nome de chave) porque as fontes vêm do
// kit. A linha fina entre os itens vem de `divider` (o cartão fica na tela).
import { Platform, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { borderRadius, surface, type PantryIngredient } from '@blendi/shared';

import { useColors } from '../../hooks/useColors';
import { CheckRow } from '../surface';

function triggerLightHaptic() {
  if (Platform.OS === 'web') {
    return;
  }

  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export interface IngredientCheckItemProps {
  ingredient: PantryIngredient;
  checked: boolean;
  onToggle: () => void;
  /** CP-B7: rótulo abaixo do nome (ex.: "Bebida alcoólica"). */
  label?: string;
  /** CP-B7: não pode ser marcado (ex.: bebida alcoólica para menor de 21). */
  disabled?: boolean;
  /**
   * CP-B6: o item bate com uma alergia cadastrada — rótulo "Alergia"
   * (vermelho) e o leitor de tela diz que é alergia. O texto vem pronto.
   */
  allergyLabel?: string;
  allergyA11yLabel?: string;
  /** CP-R2: linha fina acima (todos menos o primeiro do cartão). */
  divider?: boolean;
  testID?: string;
}

export function IngredientCheckItem({
  ingredient,
  checked,
  onToggle,
  label,
  disabled = false,
  allergyLabel,
  allergyA11yLabel,
  divider,
  testID,
}: IngredientCheckItemProps) {
  const palette = useColors().surface;
  const estimatedQuantity = ingredient.estimatedQuantity?.trim();
  const showMediumConfidenceDot = ingredient.confidence === 'medium';

  const handleToggle = () => {
    if (disabled) return;
    triggerLightHaptic();
    onToggle();
  };

  return (
    <CheckRow
      title={ingredient.name}
      checked={checked}
      onToggle={handleToggle}
      disabled={disabled}
      divider={divider}
      tag={allergyLabel}
      tagTestID={testID && allergyLabel ? `${testID}-allergy` : undefined}
      detail={label}
      trailing={estimatedQuantity || undefined}
      titleAccessory={
        showMediumConfidenceDot ? (
          <View
            style={[styles.dot, { backgroundColor: palette.tones.amber.fg }]}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
        ) : undefined
      }
      accessibilityLabel={[allergyA11yLabel ?? ingredient.name, label].filter(Boolean).join(', ')}
      testID={testID}
    />
  );
}

const styles = StyleSheet.create({
  dot: {
    width: surface.check.confidenceDot,
    height: surface.check.confidenceDot,
    borderRadius: borderRadius.full,
  },
});
