// CP-N2.1 — Refeições do dia na ordem de MEAL_SLOTS. Toda refeição
// (mesmo vazia) tem o "+" do registro rápido, com a refeição e o dia da tela. Cada registro: nome (itens),
// kcal, P/C/G, ícone da origem, "Pulei" se pulado e aviso discreto de
// kcal × macros. Blends da fila: selo "Aguardando envio".
// CP-N3.3 — "Planejado" da dieta por refeição (renderPlanned, montado pela
// feature da dieta) e linhas da dieta (marcação do servidor ou da fila) com
// opção/porção/estado que abrem a folha de marcação (dietRow). Meus
// alimentos e refeição salva: nome do preview na fila e apagáveis.

import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  opacities,
  sizes,
  spacing,
  textLines,
  type FoodLogResponse,
  type MealSlot,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { isDeletableSource, isEditableSource, type DiaryMealGroup, type DiaryRow } from '../../features/diary/diaryDay.utils';
import { foodLogSourceOf } from '../../utils/diaryServerDelete.utils';
import { pendingLogType, type PendingLogType, type PendingMealLog, type PendingMealLogType } from '../../utils/pendingBlends.utils';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';

type IoniconName = keyof typeof Ionicons.glyphMap;

function sourceIcon(source: FoodLogResponse['source']): IoniconName {
  if (source === 'blend') return 'flash-outline';
  if (source === 'manual') return 'create-outline';
  if (source === 'diet_plan') return 'nutrition-outline';
  if (source === 'saved_meal') return 'bookmark-outline';
  if (source === 'user_food') return 'basket-outline';
  return 'restaurant-outline';
}

/** Tipo de um item de refeição da fila (nunca água nem suplemento: não entram nas refeições). */
function mealPendingType(pending: PendingMealLog): PendingMealLogType {
  const type = pendingLogType(pending);
  return type === 'hydration' || type === 'supplement_check' ? 'blend' : type;
}

/** Nome da linha da fila (preview calculado no aparelho para os tipos da dieta). */
function pendingName(pending: PendingMealLog, blendFallback: string): string {
  switch (pending.type) {
    case 'food':
      return pending.body.items.map(item => item.name).join(', ');
    case 'diet_meal':
    case 'user_food_log':
    case 'saved_meal_log':
      return pending.preview.name;
    default:
      return pending.recipeName?.trim() || blendFallback;
  }
}

/** CP-N3.3 — linha da dieta (selos de opção/porção/estado e o toque que abre a folha). */
export interface DiaryDietRowInfo {
  badges: string[];
  a11y: string;
  /** Abre a folha da marcação ("Mais opções"). Ausente = dia só para consulta (CP-N4.1). */
  onPress?: () => void;
  /** Desmarca a refeição no dia (Tarefa 9: ação do leitor de tela). */
  onUnmark?: () => void;
  /** A marcação está sendo enviada agora. */
  busy: boolean;
}

export interface DiaryMealsSectionProps {
  groups: DiaryMealGroup[];
  /** CP-N4.1 — dia só para consulta: sem "+", sem editar e sem apagar o que está no servidor. */
  readOnly?: boolean;
  onAdd: (mealSlot: MealSlot) => void;
  onEdit: (log: FoodLogResponse) => void;
  onDeleteFood: (log: FoodLogResponse) => void;
  onDeletePending: (clientRequestId: string, logType: PendingLogType) => void;
  /** CP-N2.3 — editar item da fila não é permitido: quem chama explica ("Aguarde o envio"). */
  onEditPending?: () => void;
  /** CP-N2.3 — menu de copiar da refeição (só aparece com registro copiável). */
  onMealOptions?: (mealSlot: MealSlot) => void;
  /** CP-N2.3 — grátis: o menu aparece com cadeado (o toque abre o paywall). */
  isPro?: boolean;
  /** CP-N3.3 — "Planejado" da dieta nesta refeição (fora dos anéis e do resumo — M14). */
  renderPlanned?: (mealSlot: MealSlot) => ReactNode;
  /** CP-N3.3 — linha da dieta (servidor ou fila): selos e o toque que abre a folha. */
  dietRow?: (row: DiaryRow) => DiaryDietRowInfo | null;
}

export function DiaryMealsSection({
  groups,
  readOnly = false,
  onAdd,
  onEdit,
  onDeleteFood,
  onDeletePending,
  onEditPending,
  onMealOptions,
  isPro = true,
  renderPlanned,
  dietRow,
}: DiaryMealsSectionProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { formatDecimal, formatCount } = useFormatNumbers();

  const styles = StyleSheet.create({
    meal: { gap: spacing.md },
    mealHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    addButton: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center', marginVertical: -spacing.md },
    mealTitle: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.bold,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.lg,
      borderRadius: borderRadius.md,
      backgroundColor: colors.overlay.plum[6],
    },
    body: { flex: 1, gap: spacing.xs },
    superseded: { opacity: opacities.disabled },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md },
    nameSkipped: { textDecorationLine: 'line-through', color: colors.text.secondary },
    macros: { color: colors.text.secondary, fontFamily: fonts.mono, fontSize: fontSizes.xs },
    kcal: { color: colors.text.primary, fontFamily: fonts.mono, fontSize: fontSizes.sm, fontWeight: fontWeights.medium },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    badge: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: borderRadius.full,
      backgroundColor: colors.overlay.plum[8],
    },
    badgeText: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.xs },
    warning: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    warningText: { color: colors.feedback.warning, fontFamily: fonts.body, fontSize: fontSizes.xs },
  });

  const grams = (value: number) => formatDecimal(value, 1);

  const renderRow = (row: DiaryRow) => {
    const isPending = row.kind === 'pending';
    const totals = isPending ? row.totals : row.log.totals;
    const name = isPending ? pendingName(row.pending, t('diary.entry.sourceBlend')) : row.log.items.map(item => item.name).join(', ');
    const source = isPending ? foodLogSourceOf(mealPendingType(row.pending)) : row.log.source;
    const superseded = !isPending && row.superseded === true;
    // A substituída não abre a folha (a marcação que vale é a da fila).
    const diet = superseded ? null : (dietRow?.(row) ?? null);
    const skipped = !isPending && row.log.status === 'skipped';
    const mismatch = !isPending && row.log.macroMismatch;
    const kcalText = formatCount(Math.round(totals.calories));
    const label = [
      t('diary.entry.a11y', {
        name,
        kcal: kcalText,
        protein: grams(totals.protein),
        carbs: grams(totals.carbs),
        fat: grams(totals.fat),
      }),
      skipped ? t('diary.entry.skipped') : null,
      isPending ? t('diary.entry.pendingSync') : null,
      mismatch ? t('diary.entry.macroMismatch') : null,
      diet?.a11y ?? null,
      superseded ? t('dietMark.status.superseded') : null,
    ]
      .filter(Boolean)
      .join('. ');

    const editable = !readOnly && !isPending && isEditableSource(row.log.source);
    const deletable = !readOnly && !isPending && isDeletableSource(row.log.source);
    // Marcação da dieta (Tarefa 9, como no card "Hoje"), sem ação repetida:
    // tocar = "Mais opções"; "Desmarcar" — na fila, o próprio "Apagar" desmarca
    // (onDeletePending), então ele ganha esse rótulo em vez de uma 2ª ação.
    const dietActions = diet
      ? [
          ...(diet.onPress ? [{ name: 'activate', label: t('dietMark.actions.more'), onAction: diet.onPress }] : []),
          ...(isPending || !diet.onUnmark ? [] : [{ name: 'unmark', label: t('dietMark.actions.unmark'), onAction: diet.onUnmark }]),
        ]
      : undefined;
    return (
      <SwipeToDeleteRow
        key={row.key}
        testID={`diary-row-${row.key}`}
        accessibilityLabel={label}
        extraActions={dietActions}
        deleteLabel={diet && isPending ? t('dietMark.actions.unmark') : undefined}
        accessibilityState={diet ? { busy: diet.busy, checked: true } : undefined}
        onEdit={isPending ? onEditPending : editable ? () => onEdit(row.log) : undefined}
        onDelete={
          isPending
            ? () => onDeletePending(row.pending.clientRequestId, mealPendingType(row.pending))
            : deletable
              ? () => onDeleteFood(row.log)
              : undefined
        }
      >
        <Pressable
          style={[styles.row, superseded && styles.superseded]}
          disabled={!diet?.onPress}
          onPress={diet?.onPress}
          accessibilityRole={diet?.onPress ? 'button' : undefined}
          testID={diet ? `diary-diet-row-${row.key}` : undefined}
        >
          <Ionicons name={sourceIcon(source)} size={sizes.iconMd} color={colors.brand.pulse} />
          <View style={styles.body}>
            <Text style={[styles.name, skipped && styles.nameSkipped]} numberOfLines={textLines.double}>
              {name}
            </Text>
            <Text style={styles.macros}>
              {t('diary.entry.macros', {
                protein: grams(totals.protein),
                carbs: grams(totals.carbs),
                fat: grams(totals.fat),
              })}
            </Text>
            {skipped || isPending || superseded || (diet && diet.badges.length > 0) ? (
              <View style={styles.badges}>
                {superseded ? (
                  <View style={styles.badge} testID="diary-superseded-badge">
                    <Text style={styles.badgeText}>{t('dietMark.status.superseded')}</Text>
                  </View>
                ) : null}
                {diet?.badges.map(badge => (
                  <View key={badge} style={styles.badge}>
                    <Text style={styles.badgeText}>{badge}</Text>
                  </View>
                ))}
                {skipped && !diet ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{t('diary.entry.skipped')}</Text>
                  </View>
                ) : null}
                {isPending ? (
                  <View style={styles.badge} testID="diary-pending-badge">
                    <Text style={styles.badgeText}>{t('diary.entry.pendingSync')}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
            {mismatch ? (
              <View style={styles.warning}>
                <Ionicons name="alert-circle-outline" size={sizes.iconXs} color={colors.feedback.warning} />
                <Text style={styles.warningText}>{t('diary.entry.macroMismatch')}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.kcal}>{t('diary.entry.kcal', { value: kcalText })}</Text>
        </Pressable>
      </SwipeToDeleteRow>
    );
  };

  // CP-N3.5 — âncoras do tutorial: o "+" da primeira refeição e o primeiro
  // "Planejado" da dieta (o que existir).
  const planned = renderPlanned ? groups.map(group => renderPlanned(group.mealSlot)) : [];
  const firstPlannedIndex = planned.findIndex(node => node !== null && node !== undefined && node !== false);

  return (
    <View style={{ gap: spacing['2xl'] }}>
      {groups.map((group, groupIndex) => {
        const header = (
          <View style={styles.mealHeader}>
            <Text style={styles.mealTitle} accessibilityRole="header">
              {t(`diary.meals.${group.mealSlot}`)}
            </Text>
            {!readOnly && onMealOptions && group.rows.some(row => row.kind === 'food' && row.log.status !== 'skipped') ? (
              <Pressable
                testID={`diary-meal-options-${group.mealSlot}`}
                accessibilityRole="button"
                accessibilityLabel={[
                  t('copy.mealMenuA11y', { meal: t(`diary.meals.${group.mealSlot}`) }),
                  isPro ? null : t('copy.proLocked'),
                ]
                  .filter(Boolean)
                  .join('. ')}
                onPress={() => onMealOptions(group.mealSlot)}
                style={styles.addButton}
              >
                <Ionicons
                  name={isPro ? 'ellipsis-horizontal' : 'lock-closed-outline'}
                  size={sizes.iconMd}
                  color={colors.text.secondary}
                />
              </Pressable>
            ) : null}
            {readOnly ? null : (
              <Pressable
                testID={`diary-add-${group.mealSlot}`}
                accessibilityRole="button"
                accessibilityLabel={t(`diary.addToMeal.${group.mealSlot}`)}
                onPress={() => onAdd(group.mealSlot)}
                style={styles.addButton}
              >
                <Ionicons name="add" size={sizes.iconMd} color={colors.text.secondary} />
              </Pressable>
            )}
          </View>
        );
        const plannedNode = planned[groupIndex] ?? null;
        return (
          <View key={group.mealSlot} style={styles.meal} testID={`diary-meal-${group.mealSlot}`}>
            {groupIndex === 0 ? <TutorialAnchor id="diary.mealAdd">{header}</TutorialAnchor> : header}
            {groupIndex === firstPlannedIndex ? <TutorialAnchor id="diary.planned">{plannedNode}</TutorialAnchor> : plannedNode}
            {group.rows.map(renderRow)}
          </View>
        );
      })}
    </View>
  );
}
