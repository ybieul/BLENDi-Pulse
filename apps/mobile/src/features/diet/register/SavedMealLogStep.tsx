// apps/mobile/src/features/diet/register/SavedMealLogStep.tsx
// CP-N3.3 (Tarefa 6, T5) — "Refeições salvas" DENTRO da folha do "+":
//
//   1. Lista (useSavedMealsInfinite; "Mostrar mais" no fim). Cada linha: nome
//      e kcal. Sem nenhuma: texto + atalho "Criar em Refeições salvas" (fecha
//      a folha e abre a tela do N3.2 — criar continua lá, com a cota).
//   2. Porção (DIET_PORTION_FRACTIONS — ¼ ½ ¾ Inteira; padrão inteira) e
//      refeição (a sugerida da refeição salva; sem ela, pela hora local), com
//      o total AO VIVO (previewSavedMealTotals — a conta da API, inclusive o
//      item único "só total", que leva o nome da refeição salva). Refeição
//      com item que não dá conta: o motivo, e Registrar fica desligado.
//   3. Registrar → logSavedMealOrQueue (fila sem internet). Cotas do grátis
//      NÃO se aplicam: registrar não cria refeição salva.
// "Voltar" do cabeçalho volta do passo 2 para a lista (onBackHandler).

import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import {
  DIET_PORTION_FRACTIONS,
  DIET_PORTION_FULL,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
  textLines,
  type DietPortionFraction,
  type LocalDate,
  type MealSlot,
  type SavedMealResponse,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { ListStatus } from '../components/UserFoodListParts';
import { useDietFormat } from '../hooks/useDietFormat';
import { useSavedMealsInfinite } from '../hooks/useSavedMeals';
import { logSavedMealOrQueue, previewSavedMealTotals } from '../marking/dietLogActions';
import { DIET_PORTION_LABELS } from '../marking/dietMarkLabels';
import { RegisterMealSlotPicker } from './RegisterMealSlotPicker';
import { useRegisterLogSubmit, type RegisterLogCallbacks } from './useRegisterLogSubmit';

const TEST_ID = 'register-saved-meal';

export interface SavedMealLogStepProps {
  localDate: LocalDate;
  /** Refeição pela hora local (quando a refeição salva não sugere uma). */
  initialMealSlot: MealSlot;
  /** Registrado (ou na fila), erro tardio e "ocupada": quem decide é a folha (RegisterSheet). */
  callbacks: RegisterLogCallbacks;
  /** Sem refeições salvas: fecha a folha e abre Refeições salvas. */
  onOpenSavedMeals: () => void;
  onBackHandler: (handler: (() => boolean) | null) => void;
}

export function SavedMealLogStep({ localDate, initialMealSlot, callbacks, onOpenSavedMeals, onBackHandler }: SavedMealLogStepProps) {
  const [savedMeal, setSavedMeal] = useState<SavedMealResponse | null>(null);

  useEffect(() => {
    onBackHandler(
      savedMeal
        ? () => {
            setSavedMeal(null);
            return true;
          }
        : null,
    );
  }, [onBackHandler, savedMeal]);
  useEffect(() => () => onBackHandler(null), [onBackHandler]);

  return savedMeal ? (
    <PortionStep
      key={savedMeal.id}
      savedMeal={savedMeal}
      localDate={localDate}
      initialMealSlot={savedMeal.mealSlot ?? initialMealSlot}
      onChange={() => setSavedMeal(null)}
      callbacks={callbacks}
    />
  ) : (
    <ListStep onSelect={setSavedMeal} onOpenSavedMeals={onOpenSavedMeals} />
  );
}

// ─── Passo 1: lista ───────────────────────────────────────────────────────────

function ListStep({ onSelect, onOpenSavedMeals }: { onSelect: (meal: SavedMealResponse) => void; onOpenSavedMeals: () => void }) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const { formatKcal, sentencesText } = useDietFormat();
  const query = useSavedMealsInfinite();
  const { items } = query;

  const styles = StyleSheet.create({
    body: { gap: spacing.md },
    row: {
      gap: spacing.xs,
      minHeight: sizes.control,
      paddingVertical: spacing.md,
      justifyContent: 'center',
      borderBottomWidth: sizes.hairline,
      borderBottomColor: colors.overlay.plum[10],
    },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
    meta: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
  });

  const emptyAll = query.isSuccess && items.length === 0;

  return (
    <View style={styles.body} testID={`${TEST_ID}-list-step`}>
      {items.map(meal => {
        const kcal = t('dietMark.kcal', { value: formatKcal(meal.totals.calories) });
        const meta = meal.unresolvedCount > 0 ? t('savedMeals.unresolved', { count: meal.unresolvedCount }) : kcal;
        return (
          <Pressable
            key={meal.id}
            testID={`${TEST_ID}-item-${meal.id}`}
            accessibilityRole="button"
            accessibilityLabel={sentencesText([t('register.savedMeal.chooseA11y', { name: meal.name }), meta])}
            onPress={() => onSelect(meal)}
            style={styles.row}
          >
            <Text style={styles.name} numberOfLines={textLines.double}>
              {meal.name}
            </Text>
            <Text style={styles.meta} numberOfLines={textLines.single}>
              {meta}
            </Text>
          </Pressable>
        );
      })}
      {items.length === 0 ? (
        <ListStatus
          testID={`${TEST_ID}-list`}
          loading={query.isPending}
          errorText={query.isError ? t(query.error.translationKey) : null}
          onRetry={() => void query.refetch()}
          emptyText={t('register.savedMeal.empty')}
          action={
            emptyAll ? (
              <Pressable testID={`${TEST_ID}-open-list`} accessibilityRole="button" onPress={onOpenSavedMeals} style={form.button}>
                <Text style={form.linkText}>{t('register.savedMeal.openList')}</Text>
              </Pressable>
            ) : null
          }
        />
      ) : null}
      {query.hasNextPage ? (
        <Pressable
          testID={`${TEST_ID}-more`}
          accessibilityRole="button"
          accessibilityState={{ busy: query.isFetchingNextPage }}
          onPress={() => {
            if (!query.isFetchingNextPage) void query.fetchNextPage();
          }}
          style={form.button}
        >
          <Text style={form.linkText}>{t('register.diet.more')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ─── Passo 2: porção + refeição ───────────────────────────────────────────────

function PortionStep({
  savedMeal,
  localDate,
  initialMealSlot,
  onChange,
  callbacks,
}: {
  savedMeal: SavedMealResponse;
  localDate: LocalDate;
  initialMealSlot: MealSlot;
  onChange: () => void;
  callbacks: RegisterLogCallbacks;
}) {
  const { t } = useAppTranslation();
  const form = useDietFormStyles();
  const queryClient = useQueryClient();
  const [fraction, setFraction] = useState<DietPortionFraction>(DIET_PORTION_FULL);
  const [mealSlot, setMealSlot] = useState<MealSlot>(initialMealSlot);
  const { isSaving, message, submit } = useRegisterLogSubmit(callbacks);
  const preview = useMemo(() => previewSavedMealTotals(savedMeal, fraction), [fraction, savedMeal]);
  const notComputable = t('register.savedMeal.notComputable');
  const canSave = preview !== null && !isSaving;

  const save = () => {
    if (!preview) return;
    submit(
      () =>
        logSavedMealOrQueue(
          {
            savedMeal,
            // Inteira = sem o campo (o padrão da API).
            ...(fraction !== DIET_PORTION_FULL && { portionFraction: fraction }),
            mealSlot,
            localDate,
          },
          { queryClient },
        ),
      notComputable,
    );
  };

  const styles = StyleSheet.create({ body: { gap: spacing.xl } });

  return (
    <View style={styles.body} testID={`${TEST_ID}-portion-step`}>
      <View style={form.card}>
        <Text style={form.sectionTitle} testID={`${TEST_ID}-name`}>
          {savedMeal.name}
        </Text>
        <Pressable
          testID={`${TEST_ID}-change`}
          accessibilityRole="button"
          // Enviando: trocar desmontaria o passo e soltaria a trava (revisão M-1).
          accessibilityState={{ disabled: isSaving }}
          disabled={isSaving}
          onPress={onChange}
        >
          <Text style={form.linkText}>{t('register.savedMeal.change')}</Text>
        </Pressable>
      </View>

      <View>
        <Text style={form.label}>{t('dietMark.sheet.portion')}</Text>
        <View style={form.chips} accessibilityRole="radiogroup" accessibilityLabel={t('dietMark.sheet.portion')}>
          {DIET_PORTION_FRACTIONS.map(value => {
            const selected = value === fraction;
            return (
              <Pressable
                key={value}
                testID={`${TEST_ID}-portion-${value}`}
                accessibilityRole="radio"
                accessibilityLabel={t(DIET_PORTION_LABELS[value].a11y)}
                accessibilityState={{ selected, checked: selected }}
                onPress={() => setFraction(value)}
                style={[form.chip, selected && form.chipSelected]}
              >
                <Text style={[form.chipText, selected && form.chipTextSelected]}>{t(DIET_PORTION_LABELS[value].label)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {preview ? (
        <NutrientTotalsRow totals={preview} label={t('foodPicker.previewA11y', { name: savedMeal.name })} testID={`${TEST_ID}-preview`} />
      ) : (
        <Text style={form.warning} testID={`${TEST_ID}-reason`}>
          {notComputable}
        </Text>
      )}

      <RegisterMealSlotPicker testID={`${TEST_ID}-meal`} value={mealSlot} onChange={setMealSlot} />

      {message ? (
        <Text style={form.error} testID={`${TEST_ID}-message`} accessibilityRole="alert" accessibilityLiveRegion="assertive">
          {message}
        </Text>
      ) : null}

      <Pressable
        testID={`${TEST_ID}-save`}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave, busy: isSaving }}
        disabled={!canSave}
        onPress={save}
        style={[form.button, form.primary, !canSave && form.disabled]}
      >
        <Text style={[form.buttonText, form.primaryText]}>{t('register.diet.save')}</Text>
      </Pressable>
    </View>
  );
}
