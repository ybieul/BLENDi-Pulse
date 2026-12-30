// apps/mobile/src/components/pantryScanner/PantryHowToUseSheet.tsx
// CP-B6 — "Como usar" do Pantry Scanner (CP-R2: folha do kit, como a do
// Pulse AI): foto, marcar/desmarcar, "Outros itens na foto",
// adicionados à mão (obrigatórios), "Algum pedido?" com exemplos que
// PREENCHEM o campo (não geram), líquido, bebida alcoólica, alergias e que
// gerar conta 1 scan. Os exemplos não citam alérgeno nem álcool.

import { Text } from 'react-native';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import type { TranslationKey } from '../../locales/i18n';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { InlineNotice, ListRow, SheetFrame, SurfaceCard, type AppIconName } from '../surface';
import { howToUseStyles } from '../pulseAi/HowToUseSheet';

export const PANTRY_HOW_TO_USE_EXAMPLE_KEYS = [
  'pantryScanner.howToUse.exampleProtein',
  'pantryScanner.howToUse.exampleFlavor',
  'pantryScanner.howToUse.exampleLight',
] as const satisfies readonly TranslationKey[];

const BEFORE_EXAMPLES: readonly TranslationKey[] = [
  'pantryScanner.howToUse.photo',
  'pantryScanner.howToUse.mark',
  'pantryScanner.howToUse.otherItems',
  'pantryScanner.howToUse.added',
];

const AFTER_EXAMPLES: ReadonlyArray<{ key: TranslationKey; icon: AppIconName }> = [
  { key: 'pantryScanner.howToUse.liquid', icon: 'water' },
  { key: 'pantryScanner.howToUse.alcohol', icon: 'alcohol' },
  { key: 'pantryScanner.howToUse.allergies', icon: 'warning' },
  { key: 'pantryScanner.howToUse.scan', icon: 'scan' },
];

export interface PantryHowToUseSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Recebe o texto do exemplo; a tela preenche o "Algum pedido?" sem gerar. */
  onExamplePress: (text: string) => void;
}

export function PantryHowToUseSheet({ visible, onClose, onExamplePress }: PantryHowToUseSheetProps) {
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const { t } = useAppTranslation();

  return (
    <SheetFrame
      visible={visible}
      onClose={onClose}
      title={t('pantryScanner.howToUse.title')}
      closeLabel={t('pantryScanner.howToUse.close')}
      testIDPrefix="pantry-how-to-use"
    >
      {BEFORE_EXAMPLES.map((key) => (
        <Text key={key} style={[howToUseStyles.paragraph, { color: colors.text.secondary }]}>{t(key)}</Text>
      ))}

      <Text style={[howToUseStyles.sectionTitle, { color: colors.text.primary }]} accessibilityRole="header">
        {t('pantryScanner.howToUse.request')}
      </Text>
      <SurfaceCard size="sm" style={howToUseStyles.list}>
        {PANTRY_HOW_TO_USE_EXAMPLE_KEYS.map((key, index) => {
          const text = t(key);
          return (
            <ListRow
              key={key}
              title={text}
              chevron
              divider={index > 0}
              accessibilityLabel={text}
              accessibilityHint={t('pantryScanner.howToUse.exampleA11yHint')}
              onPress={() => onExamplePress(text)}
              testID={`pantry-how-to-use-example-${key.split('.').pop() ?? key}`}
            />
          );
        })}
      </SurfaceCard>

      {AFTER_EXAMPLES.map(({ key, icon }) => (
        <InlineNotice key={key} tone="info" icon={icon} text={t(key)} />
      ))}
    </SheetFrame>
  );
}
