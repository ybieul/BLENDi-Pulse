// apps/mobile/src/features/targets/components/TargetModeSelector.tsx
// CP-N3.4 — Os 3 modos da meta, cada um com uma descrição curta:
// "O BLENDi calcula", "Seguir a minha dieta", "Definir manualmente".
// Grupo de rádio (leitor de tela: "O BLENDi calcula. Pelo seu corpo…,
// selecionado"). `disabled` (sem internet, carregando) trava a troca — o
// modo escolhido continua visível.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, opacities, sizes, spacing, type TargetMode } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import type { TranslationKey } from '../../../locales/i18n';

const MODE_TEXTS: Record<TargetMode, { title: TranslationKey; description: TranslationKey }> = {
  app: { title: 'targets.modes.app.title', description: 'targets.modes.app.description' },
  diet: { title: 'targets.modes.diet.title', description: 'targets.modes.diet.description' },
  manual: { title: 'targets.modes.manual.title', description: 'targets.modes.manual.description' },
};

export interface TargetModeSelectorProps {
  modes: readonly TargetMode[];
  selected: TargetMode;
  disabled: boolean;
  onSelect: (mode: TargetMode) => void;
}

export function TargetModeSelector({ modes, selected, disabled, onSelect }: TargetModeSelectorProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const styles = StyleSheet.create({
    group: { gap: spacing.md },
    card: {
      minHeight: sizes.touchTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      padding: spacing.lg,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[4],
    },
    cardSelected: { borderColor: colors.brand.pulse, backgroundColor: colors.overlay.pulse[12] },
    disabled: { opacity: opacities.disabled },
    texts: { flex: 1, gap: spacing.xs },
    title: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    description: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
  });

  return (
    <View accessibilityRole="radiogroup" style={styles.group} testID="targets-mode-selector">
      {modes.map(mode => {
        const isSelected = mode === selected;
        const title = t(MODE_TEXTS[mode].title);
        const description = t(MODE_TEXTS[mode].description);
        return (
          <Pressable
            key={mode}
            accessibilityRole="radio"
            accessibilityLabel={t('targets.modeA11y', { title, description })}
            accessibilityState={{ checked: isSelected, disabled }}
            disabled={disabled}
            onPress={() => onSelect(mode)}
            style={[styles.card, isSelected ? styles.cardSelected : null, disabled && !isSelected ? styles.disabled : null]}
            testID={`targets-mode-${mode}`}
          >
            <Ionicons
              color={isSelected ? colors.brand.pulse : colors.text.tertiary}
              name={isSelected ? 'radio-button-on' : 'radio-button-off'}
              size={sizes.iconMd}
            />
            <View style={styles.texts}>
              <Text style={styles.title}>{title}</Text>
              <Text style={styles.description}>{description}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
