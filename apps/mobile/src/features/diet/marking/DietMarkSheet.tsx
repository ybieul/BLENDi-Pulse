// apps/mobile/src/features/diet/marking/DietMarkSheet.tsx
// CP-N3.3 — Folha de SEGURAR uma refeição da dieta (card "Hoje" e Diário):
//   • Porção: ¼ ½ ¾ Inteira (DIET_PORTION_FRACTIONS) da opção atual (a
//     marcada, se "comi"; senão a do toque);
//   • Trocar opção: A/B/C — no grátis, as que não são a de menor rótulo têm
//     cadeado e abrem o paywall pro_feature (G2; inclusive a referência B
//     gravada por um ex-Pro: o toque marca A e a B aparece trancada — Tarefa 8);
//   • Comi algo diferente (tela "Comi algo diferente" — Tarefa 5);
//   • Pulei;
//   • Desmarcar (linha marcada).
// Toda ação roda DEPOIS de a folha fechar (M11/M3: toast, paywall e
// navegação não podem disputar a tela com o Modal descendo — iOS).
// useTutorialBlockingSurface vem do DietSheet; nunca abre Modal sobre Modal.
// CP-R9 — ícones pelo mapa e cores da paleta (o resto já vinha do kit pelos
// estilos da dieta). Mesmas ações, rótulos e testIDs.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  DIET_PORTION_FRACTIONS,
  DIET_PORTION_FULL,
  isDietPortionFraction,
  sizes,
  spacing,
  type DietPortionFraction,
  type LocalDate,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { AppIcon } from '../../../components/surface/icons';
import { DietSheet, useRunAfterSheetClose } from '../components/DietSheet';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { useDietFormat } from '../hooks/useDietFormat';
import type { DietDayMealView } from './dietDayView';
import { DIET_PORTION_LABELS } from './dietMarkLabels';
import type { DietMealMarker } from './useDietMealMarker';
import { useDietMarkTexts } from './useDietMarkTexts';

export interface DietMarkSheetProps {
  visible: boolean;
  view: DietDayMealView | null;
  localDate: LocalDate;
  marker: DietMealMarker;
  onClose: () => void;
  /** Abre "Comi algo diferente" (roda depois de a folha fechar). */
  onDeviate: (view: DietDayMealView, localDate: LocalDate) => void;
  /** Paywall pro_feature (roda depois de a folha fechar). */
  onLockedOption: () => void;
  testID?: string;
}

export function DietMarkSheet({
  visible,
  view,
  localDate,
  marker,
  onClose,
  onDeviate,
  onLockedOption,
  testID = 'diet-mark-sheet',
}: DietMarkSheetProps) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const { formatKcal } = useDietFormat();
  const texts = useDietMarkTexts();
  const afterClose = useRunAfterSheetClose();

  const styles = StyleSheet.create({
    body: { gap: spacing.xl },
    state: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    actions: { gap: spacing.md },
  });

  const mark = view?.mark ?? null;
  // Revisão: marcação órfã (refeição fora da versão do dia — sem opções): só "Desmarcar".
  const orphan = view !== null && view.meal.options.length === 0;
  const currentOptionId = (mark?.status === 'eaten' ? mark.optionId : null) ?? view?.tapOption?.id ?? null;
  const currentFraction: DietPortionFraction =
    mark?.status === 'eaten' && isDietPortionFraction(mark.portionFraction) ? mark.portionFraction : DIET_PORTION_FULL;

  const act = (action: () => void) => {
    onClose();
    afterClose.run(action);
  };

  return (
    <DietSheet
      visible={visible && view !== null}
      onClose={onClose}
      onDismiss={afterClose.onDismiss}
      title={view?.meal.name ?? ''}
      testID={testID}
    >
      {view ? (
        <View style={styles.body}>
          {mark ? (
            <View style={styles.state} testID={`${testID}-state`}>
              <AppIcon name={mark.status === 'skipped' ? 'skipped' : 'checkCircle'} size={sizes.iconSm} color={colors.surface.accentText} />
              <Text style={form.note}>{texts.markStateText(view, mark)}</Text>
            </View>
          ) : null}

          {currentOptionId && !orphan ? (
            <View style={form.section}>
              <Text style={form.sectionTitle} accessibilityRole="header">
                {t('dietMark.sheet.portion')}
              </Text>
              <View style={form.chips}>
                {DIET_PORTION_FRACTIONS.map(fraction => {
                  const selected = mark?.status === 'eaten' && mark.optionId === currentOptionId && currentFraction === fraction;
                  return (
                    <Pressable
                      key={fraction}
                      testID={`${testID}-portion-${fraction}`}
                      accessibilityRole="button"
                      accessibilityLabel={t(DIET_PORTION_LABELS[fraction].a11y)}
                      accessibilityState={{ selected }}
                      onPress={() => act(() => marker.markEaten(view, localDate, currentOptionId, fraction))}
                      style={[form.chip, selected && form.chipSelected]}
                    >
                      <Text style={[form.chipText, selected && form.chipTextSelected]}>{t(DIET_PORTION_LABELS[fraction].label)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {view.meal.options.length > 1 ? (
            <View style={form.section}>
              <Text style={form.sectionTitle} accessibilityRole="header">
                {t('dietMark.sheet.switchOption')}
              </Text>
              <View style={form.chips}>
                {view.meal.options.map(option => {
                  const selected = option.id === currentOptionId;
                  const letter = texts.optionLetter(option.label);
                  const kcal = option.totals ? t('dietMark.kcal', { value: formatKcal(option.totals.calories) }) : null;
                  return (
                    <Pressable
                      key={option.id}
                      testID={`${testID}-option-${option.label}`}
                      accessibilityRole="button"
                      accessibilityLabel={[
                        // Uma só menção à opção: a trancada já diz "Opção B, Pro".
                        option.markable
                          ? t('dietMark.optionName', { letter })
                          : t('dietMark.optionLocked', { letter }),
                        kcal,
                      ]
                        .filter(Boolean)
                        .join(t('diet.a11y.listSeparator'))}
                      accessibilityState={{ selected }}
                      onPress={() =>
                        option.markable
                          ? act(() => marker.markEaten(view, localDate, option.id, selected ? currentFraction : DIET_PORTION_FULL))
                          : act(onLockedOption)
                      }
                      style={[form.chip, selected && form.chipSelected]}
                    >
                      {option.markable ? null : (
                        <AppIcon
                          name="lock"
                          size={sizes.iconXs}
                          color={selected ? colors.surface.pillOnText : colors.surface.accentText}
                          testID={`${testID}-option-${option.label}-lock`}
                        />
                      )}
                      <Text style={[form.chipText, selected && form.chipTextSelected]}>
                        {t('dietMark.optionName', { letter })}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {mark && mark.status !== 'skipped' ? <NutrientTotalsRow totals={mark.totals} variant="compact" /> : null}

          <View style={styles.actions}>
            {orphan ? null : (
              <>
                <Pressable
                  testID={`${testID}-deviate`}
                  accessibilityRole="button"
                  onPress={() => act(() => onDeviate(view, localDate))}
                  style={form.button}
                >
                  <Text style={form.buttonText}>{t('dietMark.sheet.deviated')}</Text>
                </Pressable>
                <Pressable
                  testID={`${testID}-skip`}
                  accessibilityRole="button"
                  onPress={() => act(() => marker.markSkipped(view, localDate))}
                  style={form.button}
                >
                  <Text style={form.buttonText}>{t('dietMark.sheet.skipped')}</Text>
                </Pressable>
              </>
            )}
            {mark ? (
              <Pressable
                testID={`${testID}-unmark`}
                accessibilityRole="button"
                accessibilityLabel={t('dietMark.actions.unmark')}
                onPress={() => act(() => marker.unmark(view, localDate))}
                style={form.button}
              >
                <Text style={form.buttonText}>{t('dietMark.actions.unmark')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
    </DietSheet>
  );
}
