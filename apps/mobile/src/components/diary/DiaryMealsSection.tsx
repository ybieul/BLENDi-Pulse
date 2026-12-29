// CP-N2.1 — Refeições do dia na ordem de MEAL_SLOTS. Toda refeição
// (mesmo vazia) tem o "+" do registro rápido, com a refeição e o dia da tela. Cada registro: nome (itens),
// kcal, P/C/G, ícone da origem, "Pulei" se pulado e aviso discreto de
// kcal × macros. Blends da fila: selo "Aguardando envio".
// CP-N3.3 — "Planejado" da dieta por refeição (renderPlanned, montado pela
// feature da dieta) e linhas da dieta (marcação do servidor ou da fila) com
// opção/porção/estado que abrem a folha de marcação (dietRow). Meus
// alimentos e refeição salva: nome do preview na fila e apagáveis.
// CP-R1 — redesign (mockup Diário): cada refeição num card do kit com o
// título, o total de kcal das linhas que contam (sem as puladas e as
// substituídas) e o "+" quadrado; linhas separadas por divisória com a origem
// num quadrado de cor. Mesmas ações, rótulos falados e âncoras.

import { TutorialAnchor } from '../../features/tutorial/TutorialAnchor';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  fonts,
  fontWeights,
  opacities,
  sizes,
  spacing,
  surface,
  textLines,
  type FoodLogResponse,
  type MealSlot,
  type SurfaceToneKey,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { isDeletableSource, isEditableSource, type DiaryMealGroup, type DiaryRow } from '../../features/diary/diaryDay.utils';
import { foodLogSourceOf } from '../../utils/diaryServerDelete.utils';
import { pendingLogType, type PendingLogType, type PendingMealLog, type PendingMealLogType } from '../../utils/pendingBlends.utils';
import { AppIcon, type AppIconName } from '../surface/icons';
import { IconSquare } from '../surface/IconSquare';
import { SurfaceCard } from '../surface/SurfaceCard';
import { SwipeToDeleteRow } from './SwipeToDeleteRow';

/** Ícone e tom da origem (as mesmas cores do painel do "+"). */
function sourceIcon(source: FoodLogResponse['source']): { icon: AppIconName; tone: SurfaceToneKey } {
  if (source === 'blend') return { icon: 'blend', tone: 'pink' };
  if (source === 'manual') return { icon: 'quickLog', tone: 'blue' };
  if (source === 'diet_plan') return { icon: 'dietMeal', tone: 'plum' };
  if (source === 'saved_meal') return { icon: 'savedMeal', tone: 'green' };
  if (source === 'user_food') return { icon: 'userFood', tone: 'amber' };
  return { icon: 'dietMeal', tone: 'plum' };
}

/** Kcal das linhas que contam no dia (sem puladas nem substituídas). */
function groupCalories(rows: DiaryRow[]): number {
  return rows.reduce((sum, row) => {
    if (row.kind === 'pending') return sum + row.totals.calories;
    if (row.superseded === true || row.log.status === 'skipped') return sum;
    return sum + row.log.totals.calories;
  }, 0);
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

  const palette = colors.surface;
  const styles = StyleSheet.create({
    list: { gap: surface.card.gap },
    meal: { gap: spacing.xs },
    mealHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    iconButton: {
      width: sizes.touchTarget,
      height: sizes.touchTarget,
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: -spacing.md,
    },
    addSquare: {
      width: surface.square.sm.size,
      height: surface.square.sm.size,
      borderRadius: surface.square.sm.radius,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: palette.tones.plum.bg,
    },
    mealTitle: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: surface.type.sectionTitle,
      lineHeight: surface.type.sectionTitleLineHeight,
      fontWeight: fontWeights.bold,
    },
    mealKcal: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.body },
    mealKcalStrong: { color: colors.text.primary, fontFamily: fonts.body, fontWeight: fontWeights.bold },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingVertical: surface.list.rowPaddingY,
      borderTopWidth: sizes.hairline,
      borderTopColor: palette.divider,
      backgroundColor: colors.dataviz.card,
    },
    body: { flex: 1, minWidth: 0, gap: spacing.xs },
    superseded: { opacity: opacities.disabled },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    nameSkipped: { textDecorationLine: 'line-through', color: palette.textMuted },
    macros: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.caption },
    kcal: { color: colors.text.primary, fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    badge: {
      paddingHorizontal: surface.pill.tagPaddingX,
      minHeight: surface.pill.tagHeight,
      justifyContent: 'center',
      borderRadius: surface.pill.tagRadius,
      backgroundColor: palette.track,
    },
    badgeText: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.caption },
    warning: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    warningText: { color: palette.tones.amber.fg, fontFamily: fonts.body, fontSize: surface.type.caption },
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
          <IconSquare {...sourceIcon(source)} size="md" />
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
                <AppIcon name="warning" size={sizes.iconXs} color={palette.warningIcon} />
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
    <View style={styles.list}>
      {groups.map((group, groupIndex) => {
        const header = (
          <View style={styles.mealHeader}>
            <Text style={styles.mealTitle} accessibilityRole="header" numberOfLines={textLines.single}>
              {t(`diary.meals.${group.mealSlot}`)}
            </Text>
            <Text style={styles.mealKcal} numberOfLines={textLines.single} testID={`diary-meal-kcal-${group.mealSlot}`}>
              <Text style={styles.mealKcalStrong}>{formatCount(Math.round(groupCalories(group.rows)))}</Text>
              {` ${t('common.units.kilocalories')}`}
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
                style={styles.iconButton}
              >
                <AppIcon name={isPro ? 'more' : 'lock'} size={sizes.iconMd} color={palette.textMuted} />
              </Pressable>
            ) : null}
            {readOnly ? null : (
              <Pressable
                testID={`diary-add-${group.mealSlot}`}
                accessibilityRole="button"
                accessibilityLabel={t(`diary.addToMeal.${group.mealSlot}`)}
                onPress={() => onAdd(group.mealSlot)}
                style={styles.iconButton}
              >
                <View style={styles.addSquare}>
                  <AppIcon name="add" size={surface.square.sm.icon} color={palette.tones.plum.fg} />
                </View>
              </Pressable>
            )}
          </View>
        );
        const plannedNode = planned[groupIndex] ?? null;
        return (
          <SurfaceCard key={group.mealSlot} testID={`diary-meal-${group.mealSlot}`} style={styles.meal}>
            {groupIndex === 0 ? <TutorialAnchor id="diary.mealAdd">{header}</TutorialAnchor> : header}
            {groupIndex === firstPlannedIndex ? <TutorialAnchor id="diary.planned">{plannedNode}</TutorialAnchor> : plannedNode}
            {group.rows.map(renderRow)}
          </SurfaceCard>
        );
      })}
    </View>
  );
}
