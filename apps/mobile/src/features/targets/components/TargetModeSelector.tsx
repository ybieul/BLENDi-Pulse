// apps/mobile/src/features/targets/components/TargetModeSelector.tsx
// CP-N3.4 — Os 3 modos da meta, cada um com uma descrição curta:
// "O BLENDi calcula", "Seguir a minha dieta", "Definir manualmente".
// Grupo de rádio (leitor de tela: "O BLENDi calcula. Pelo seu corpo…,
// selecionado"). `disabled` (sem internet, carregando) trava a troca — o
// modo escolhido continua visível.
// CP-R1 — Cartões de opção com rádio do kit (OptionCard); mesmos testIDs,
// rótulos e estado do leitor de tela.

import { StyleSheet, View } from 'react-native';
import { spacing, type TargetMode } from '@blendi/shared';

import { OptionCard } from '../../../components/surface';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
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
  const { t } = useAppTranslation();

  return (
    <View accessibilityRole="radiogroup" style={styles.group} testID="targets-mode-selector">
      {modes.map(mode => {
        const title = t(MODE_TEXTS[mode].title);
        const description = t(MODE_TEXTS[mode].description);
        return (
          <OptionCard
            key={mode}
            title={title}
            description={description}
            selected={mode === selected}
            disabled={disabled}
            onPress={() => onSelect(mode)}
            accessibilityLabel={t('targets.modeA11y', { title, description })}
            testID={`targets-mode-${mode}`}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: spacing.md },
});
