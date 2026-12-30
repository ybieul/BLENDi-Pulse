// apps/mobile/src/components/pulseAi/HowToUseSheet.tsx
// CP-B5 — "Como usar" do Pulse AI: a regra em uma frase (o que for pedido de
// forma explícita, a receita traz), exemplos tocáveis que PREENCHEM o campo
// de mensagem (não enviam) e o limite do copo em uma frase. Sem exemplo de
// bebida alcoólica (o app não sugere álcool) e sem marca de terceiros.
//
// CP-B6: seção "Alergias" (como cadastrar, como a proteção funciona, como
// pedir para outra pessoa — nomear + confirmar — e o texto de honestidade),
// sem exemplo tocável com alérgeno. Exemplo que cita uma alergia cadastrada
// da pessoa (ex.: pasta de amendoim) não aparece.
//
// CP-R2: folha do kit (SheetFrame), exemplos em linhas tocáveis do kit e os
// avisos em blocos internos. A moldura antiga (HowToUseSheetFrame) ficou só
// para a folha da receita do dia na Home (rodada 1, sem mudança).

import { StyleSheet, Text, View } from 'react-native';
import { fontWeights, fonts, spacing, surface } from '@blendi/shared';
import { namesMentionAllergyItem, type AllergyCode, type UserAllergies } from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useTutorialBlockingSurface } from '../../features/tutorial/useTutorialBlockingSurface';
import { InlineNotice, ListRow, SheetFrame, SurfaceCard } from '../surface';

export const HOW_TO_USE_EXAMPLE_KEYS = [
  'pulseAi.howToUse.exampleIngredient',
  'pulseAi.howToUse.exampleAmount',
  'pulseAi.howToUse.exampleMacro',
  'pulseAi.howToUse.exampleFlavor',
  'pulseAi.howToUse.exampleCalories',
  'pulseAi.howToUse.exampleOffDiet',
] as const;

type HowToUseExampleKey = (typeof HOW_TO_USE_EXAMPLE_KEYS)[number];

/** CP-B6: alergias que cada exemplo cita (pasta de amendoim; whey). */
const EXAMPLE_ALLERGENS: Partial<Record<HowToUseExampleKey, readonly AllergyCode[]>> = {
  'pulseAi.howToUse.exampleIngredient': ['peanut'],
  'pulseAi.howToUse.exampleAmount': ['peanut'],
  'pulseAi.howToUse.exampleOffDiet': ['milk', 'lactose'],
};

export interface HowToUseSheetProps {
  visible: boolean;
  onClose: () => void;
  /** Recebe o texto do exemplo; a tela preenche o campo sem enviar. */
  onExamplePress: (text: string) => void;
  /** CP-B6: alergias da pessoa (exemplos com o alérgeno saem). */
  allergies?: UserAllergies;
}

export function HowToUseSheet({ visible, onClose, onExamplePress, allergies }: HowToUseSheetProps) {
  // CP-C2: com esta folha aberta, o tutorial guiado espera.
  useTutorialBlockingSurface(visible);
  const colors = useColors();
  const { t } = useAppTranslation();

  const examples = HOW_TO_USE_EXAMPLE_KEYS.filter((key) => {
    const codes = EXAMPLE_ALLERGENS[key] ?? [];
    if (codes.some((code) => allergies?.common.includes(code))) return false;
    const text = t(key);
    return !(allergies?.custom ?? []).some((item) => namesMentionAllergyItem([text], item));
  });

  return (
    <SheetFrame
      visible={visible}
      onClose={onClose}
      title={t('pulseAi.howToUse.title')}
      closeLabel={t('pulseAi.howToUse.close')}
      testIDPrefix="how-to-use"
    >
      <Text style={[howToUseStyles.paragraph, { color: colors.text.primary }]}>{t('pulseAi.howToUse.rule')}</Text>
      <Text style={[howToUseStyles.sectionTitle, { color: colors.text.primary }]} accessibilityRole="header">
        {t('pulseAi.howToUse.examplesTitle')}
      </Text>

      <SurfaceCard size="sm" style={howToUseStyles.list}>
        {examples.map((key, index) => {
          const text = t(key);
          return (
            <ListRow
              key={key}
              title={text}
              chevron
              divider={index > 0}
              accessibilityLabel={text}
              accessibilityHint={t('pulseAi.howToUse.exampleA11yHint')}
              onPress={() => onExamplePress(text)}
            />
          );
        })}
      </SurfaceCard>

      <InlineNotice tone="info" icon="info" text={t('pulseAi.howToUse.limit')} />

      <View testID="how-to-use-allergies" style={howToUseStyles.section}>
        <Text style={[howToUseStyles.sectionTitle, { color: colors.text.primary }]} accessibilityRole="header">
          {t('pulseAi.howToUse.allergiesTitle')}
        </Text>
        <Text style={[howToUseStyles.paragraph, { color: colors.text.secondary }]}>{t('pulseAi.howToUse.allergiesRegister')}</Text>
        <Text style={[howToUseStyles.paragraph, { color: colors.text.secondary }]}>{t('pulseAi.howToUse.allergiesOtherPerson')}</Text>
        <Text style={[howToUseStyles.paragraph, { color: colors.text.secondary }]}>{t('pulseAi.howToUse.allergiesDish')}</Text>
        <InlineNotice tone="warning" icon="alert" text={t('allergies.picker.honesty')} />
      </View>
    </SheetFrame>
  );
}

/** Textos das folhas "Como usar" (Pulse AI e Pantry). */
export const howToUseStyles = StyleSheet.create({
  section: { gap: spacing.md },
  sectionTitle: {
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    lineHeight: surface.type.sectionTitleLineHeight,
    fontWeight: fontWeights.bold,
  },
  paragraph: { fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.bodyLineHeight },
  list: { paddingVertical: 0 },
});
