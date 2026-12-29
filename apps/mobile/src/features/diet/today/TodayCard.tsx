// apps/mobile/src/features/diet/today/TodayCard.tsx
// CP-N3.3 (Tarefa 3) — Card "Hoje" da Home, entre o card do dia (home.goals) e a
// sequência (home.streak). Três estados:
//
// • Com dieta (formatos com refeições): até HOME_TODAY_CARD_MAX_MEALS
//   refeições do tipo de dia de hoje, pendentes primeiro por horário
//   (selectTodayCardMeals — M12). Linha: hora, nome, selo da opção que o
//   toque marca, kcal e ✓/estado. Toque na pendente marca (otimista, toast
//   "Registrado · Desfazer"); segurar — ou tocar numa marcada — abre a folha
//   (porção, trocar opção, comi diferente, pulei, desmarcar). "Ver todas"
//   leva ao Diário de hoje.
// • Só metas: o que falta para as metas do dia (kcal, P, C, G) e atalho para
//   o registro rápido.
// • Sem dieta: convite discreto "Cadastre sua dieta" com "Agora não"
//   (today/todayInvite.ts — persistente por conta, sem prazo).
// Carregando: reserva a altura das linhas (M16: o tutorial mede as âncoras
// da Home; o card aparecer depois não pode empurrar home.streak).
// Offline sem a dieta guardada utilizável: estado próprio (não "sem dieta").

import { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityActionEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import {
  DIET_PORTION_FULL,
  HOME_TODAY_CARD_MAX_MEALS,
  fontSizes,
  fonts,
  fontWeights,
  isDietPortionFraction,
  localHour,
  mealSlotForLocalHour,
  selectTodayCardMeals,
  sizes,
  spacing,
  surface,
  textLines,
  type LocalDate,
  type NutrientTotals,
} from '@blendi/shared';

import { visibleTotals } from '../../diary/diaryDay.utils';
import { useHiddenDiaryKeys } from '../../diary/diaryUndo';
import { useRegister } from '../../register/registerContext';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useNutritionDay } from '../../../hooks/useNutritionDay';
import { useToday } from '../../../hooks/useToday';
import type { AppTabParamList } from '../../../navigation/types';
import { getDeviceTimezone } from '../../../services/timezone.service';
import { useAuthStore } from '../../../store/auth.store';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { useDietFormat } from '../hooks/useDietFormat';
import { useDietPaywall } from '../hooks/useDietPaywall';
import { DietMarkSheet } from '../marking/DietMarkSheet';
import { findDayOption, type DietDayMealView } from '../marking/dietDayView';
import { useDietDayView } from '../marking/useDietDay';
import { useDietMarkTexts } from '../marking/useDietMarkTexts';
import { useDietMealMarker } from '../marking/useDietMealMarker';
import { DIET_PORTION_LABELS } from '../marking/dietMarkLabels';
import { CompactButton } from '../../../components/surface/Buttons';
import { IconSquare } from '../../../components/surface/IconSquare';
import { ListRowTime } from '../../../components/surface/ListRow';
import { SurfaceCard } from '../../../components/surface/SurfaceCard';
import { notifyTutorialAnchorLayout } from '../../tutorial/tutorialRegistry';
import { clearTodayInviteDismissal, dismissTodayInvite, useTodayInviteDismissed } from './todayInvite';

/** Âncoras da Home abaixo do card: mudou a altura do card, o tutorial mede de novo. */
const ANCHORS_BELOW = ['home.streak', 'home.missions', 'home.protocols'] as const;
const remeasureAnchorsBelow = () => ANCHORS_BELOW.forEach(id => notifyTutorialAnchorLayout(id));

const TEST_ID = 'home-today-card';

function remainingOf(totals: NutrientTotals, targets: NutrientTotals): NutrientTotals {
  return {
    calories: Math.max(0, targets.calories - totals.calories),
    protein: Math.max(0, targets.protein - totals.protein),
    carbs: Math.max(0, targets.carbs - totals.carbs),
    fat: Math.max(0, targets.fat - totals.fat),
  };
}

function currentMealSlot() {
  try {
    return mealSlotForLocalHour(localHour(new Date(), getDeviceTimezone()));
  } catch {
    return 'other' as const;
  }
}

export interface TodayCardProps {
  /** Margens de quem põe o card (a Home): sem card (convite dispensado), sem espaço. */
  style?: StyleProp<ViewStyle>;
}

export function TodayCard({ style }: TodayCardProps) {
  const colors = useColors();
  const form = useDietFormStyles();
  const { t } = useAppTranslation();
  const { formatKcal, formatMacro, formatMealTime } = useDietFormat();
  const texts = useDietMarkTexts();
  const today = useToday();
  const navigation = useNavigation<NavigationProp<AppTabParamList>>();
  const { openQuickLog } = useRegister();
  const paywall = useDietPaywall();
  const marker = useDietMealMarker();
  const userId = useAuthStore(state => state.user?.id ?? null);
  const hidden = useHiddenDiaryKeys();
  const nutritionDay = useNutritionDay(today).data;
  const { status, view, plan, refetch } = useDietDayView(today);
  const [sheetMealId, setSheetMealId] = useState<string | null>(null);
  const inviteDismissed = useTodayInviteDismissed(userId);

  const palette = colors.surface;
  const styles = StyleSheet.create({
    card: { gap: spacing.sm },
    header: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    title: {
      flexShrink: 1,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: surface.type.sectionTitle,
      lineHeight: surface.type.sectionTitleLineHeight,
      fontWeight: fontWeights.bold,
    },
    headerRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
    count: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    seeAll: { minHeight: sizes.touchTarget, justifyContent: 'center' },
    seeAllText: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
    hint: { color: palette.textMuted, fontFamily: fonts.body, fontSize: surface.type.caption, marginTop: -spacing.md },
    reserved: { minHeight: sizes.control * HOME_TODAY_CARD_MAX_MEALS },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      minHeight: sizes.control,
      paddingVertical: surface.list.rowPaddingY,
      borderTopWidth: sizes.hairline,
      borderTopColor: palette.divider,
    },
    texts: { flex: 1, minWidth: 0, gap: spacing.xs },
    name: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    detail: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: surface.type.caption },
    partial: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: palette.partialFill },
    partialText: { color: palette.partialText, fontFamily: fonts.body, fontSize: fontSizes.sm, fontWeight: fontWeights.bold },
    macros: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    macro: { gap: spacing.xs },
    state: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.xs },
    macroValue: {
      color: colors.text.primary,
      fontFamily: fonts.mono,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
    actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  });

  const meals = useMemo(
    () =>
      view
        ? selectTodayCardMeals(
            view.meals
              .filter(meal => meal.meal.inDayType)
              .map(meal => ({ ...meal, time: meal.meal.time }))
          )
        : [],
    [view]
  );
  const sheetView = sheetMealId
    ? (view?.meals.find(meal => meal.meal.id === sheetMealId) ?? null)
    : null;

  const openDiaryToday = useCallback(
    () =>
      navigation.navigate('Track', {
        screen: 'TrackMain',
        params: { segment: 'day', date: today },
      }),
    [navigation, today]
  );
  const openDietPlan = useCallback(() => {
    clearTodayInviteDismissal(userId);
    navigation.navigate('Track', { screen: 'DietPlan', initial: false });
  }, [navigation, userId]);
  const openDeviation = useCallback(
    (meal: DietDayMealView, localDate: LocalDate) =>
      navigation.navigate('Track', {
        screen: 'DietDeviation',
        params: {
          localDate,
          mealId: meal.meal.id,
          optionId: meal.mark?.optionId ?? meal.tapOption?.id ?? null,
          returnTo: 'Home',
        },
        initial: false,
      }),
    [navigation]
  );

  const pressRow = useCallback(
    (meal: DietDayMealView) => {
      if (meal.mark) setSheetMealId(meal.meal.id);
      else marker.tap(meal, today);
    },
    [marker, today]
  );

  const onRowAction = useCallback(
    (meal: DietDayMealView, event: AccessibilityActionEvent) => {
      switch (event.nativeEvent.actionName) {
        case 'unmark':
          marker.unmark(meal, today);
          return;
        case 'activate':
          pressRow(meal);
          return;
        default:
          setSheetMealId(meal.meal.id);
      }
    },
    [marker, pressRow, today]
  );

  // CP-R1 — a primeira pendente (as pendentes vêm primeiro, por horário) é a
  // "Próxima": ganha o botão Marcar, que faz o mesmo que tocar na linha.
  const nextMealId = meals.find(meal => meal.mark === null)?.meal.id ?? null;
  const dayMeals = view ? view.meals.filter(meal => meal.meal.inDayType) : [];
  const doneCount = dayMeals.filter(meal => meal.mark !== null).length;

  /** Fração comida (¼ ½ ¾) de uma marcação "em parte"; null = inteira ou sem porção. */
  const partialFraction = (meal: DietDayMealView): number | null => {
    const fraction = meal.mark?.portionFraction ?? null;
    return isDietPortionFraction(fraction) && fraction !== DIET_PORTION_FULL ? fraction : null;
  };

  const renderTrailing = (meal: DietDayMealView) => {
    const idBase = `${TEST_ID}-meal-${meal.meal.id}`;
    if (meal.mark) {
      if (meal.mark.phase !== 'server' || meal.mark.status === 'skipped') return null;
      const fraction = partialFraction(meal);
      if (fraction !== null && isDietPortionFraction(fraction)) {
        return (
          <View testID={`${idBase}-done`}>
            <IconSquare size="md" colors={{ bg: palette.track, fg: palette.partialText }}>
              <View style={[styles.partial, { height: surface.square.md.size * fraction }]} />
              <Text style={styles.partialText} maxFontSizeMultiplier={surface.type.maxFontScale}>
                {t(DIET_PORTION_LABELS[fraction].label)}
              </Text>
            </IconSquare>
          </View>
        );
      }
      return (
        <View testID={`${idBase}-done`}>
          <IconSquare size="md" colors={{ bg: palette.markedBg, fg: palette.markedText }} icon="check" />
        </View>
      );
    }
    if (meal.meal.id === nextMealId) {
      return (
        <CompactButton
          label={t('dietMark.actions.mark')}
          onPress={() => marker.tap(meal, today)}
          testID={`${idBase}-mark`}
        />
      );
    }
    return <IconSquare size="md" dashed testID={`${idBase}-pending`} />;
  };

  const renderRow = (meal: DietDayMealView) => {
    const option = meal.mark ? findDayOption(meal.meal, meal.mark.optionId) : meal.tapOption;
    const totals = meal.mark ? meal.mark.totals : (meal.tapOption?.totals ?? null);
    const time = formatMealTime(meal.meal.time);
    const done = meal.mark !== null;
    // Sem ação repetida (auditoria): não marcada → tocar marca, "Mais opções"
    // abre a folha; marcada → tocar abre a folha ("Mais opções"), "Desmarcar".
    const actions = done
      ? [
          { name: 'activate', label: t('dietMark.actions.more') },
          { name: 'unmark', label: t('dietMark.actions.unmark') },
        ]
      : [
          { name: 'activate', label: t('dietMark.actions.mark') },
          { name: 'more', label: t('dietMark.actions.more') },
        ];
    const busy = meal.mark?.phase === 'sending';
    const kcal = totals && meal.mark?.status !== 'skipped' ? t('dietMark.kcal', { value: formatKcal(totals.calories) }) : null;
    // Linha de baixo: marcada → o estado ("Opção A · ½", "Pulei", "Aguardando
    // envio"…); pendente → "Próxima" (só a primeira), a opção e as kcal.
    const detailParts = meal.mark
      ? [
          meal.mark.phase === 'queued'
            ? t('dietMark.status.pendingSync')
            : meal.mark.phase === 'sending'
              ? t('dietMark.status.sending')
              : texts.markStateText(meal, meal.mark),
          meal.mark.phase === 'server' ? kcal : null,
        ]
      : [
          meal.meal.id === nextMealId ? t('dietToday.next') : null,
          option ? t('dietMark.optionName', { letter: texts.optionLetter(option.label) }) : null,
          kcal,
        ];
    const detail = detailParts.filter((part): part is string => Boolean(part)).join(t('dietMark.separator'));
    const showsStateText = meal.mark !== null && !(meal.mark.phase === 'server' && meal.mark.status !== 'skipped');
    return (
      <Pressable
        key={meal.meal.id}
        testID={`${TEST_ID}-meal-${meal.meal.id}`}
        style={styles.row}
        onPress={() => pressRow(meal)}
        onLongPress={() => setSheetMealId(meal.meal.id)}
        accessibilityRole="button"
        accessibilityLabel={texts.rowA11y(meal)}
        accessibilityState={{ busy, checked: done }}
        accessibilityActions={actions}
        onAccessibilityAction={event => onRowAction(meal, event)}
      >
        <ListRowTime value={time ?? ''} />
        <View style={styles.texts}>
          <Text style={styles.name} numberOfLines={textLines.single}>
            {meal.meal.name}
          </Text>
          {detail ? (
            <Text
              style={styles.detail}
              numberOfLines={textLines.single}
              testID={showsStateText ? `${TEST_ID}-meal-${meal.meal.id}-state` : undefined}
            >
              {detail}
            </Text>
          ) : null}
        </View>
        {renderTrailing(meal)}
      </Pressable>
    );
  };

  const header = (withProgress: boolean) => (
    <View style={styles.header}>
      <Text style={styles.title} accessibilityRole="header">
        {t('dietToday.title')}
      </Text>
      {withProgress ? (
        <View style={styles.headerRight}>
          <Text style={styles.count} testID={`${TEST_ID}-progress`}>
            {t('dietToday.progress', { done: doneCount, total: dayMeals.length })}
            {t('dietMark.separator')}
          </Text>
          <Pressable
            testID={`${TEST_ID}-see-all`}
            accessibilityRole="button"
            onPress={openDiaryToday}
            hitSlop={SEE_ALL_HIT_SLOP}
            style={styles.seeAll}
          >
            <Text style={styles.seeAllText}>{t('dietToday.seeAll')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  // ── Sem dieta: convite (ou nada, se dispensado) ──────────────────────────
  if (status === 'noDiet') {
    if (inviteDismissed) return null;
    return (
      <View style={style} onLayout={remeasureAnchorsBelow} testID={`${TEST_ID}-invite`}>
        <SurfaceCard style={styles.card}>
        {header(false)}
        <Text style={form.note}>{t('dietToday.invite.body')}</Text>
        <View style={styles.actionsRow}>
          <Pressable
            testID={`${TEST_ID}-invite-open`}
            accessibilityRole="button"
            onPress={openDietPlan}
            style={[form.button, form.primary]}
          >
            <Text style={[form.buttonText, form.primaryText]}>{t('dietToday.invite.cta')}</Text>
          </Pressable>
          <Pressable
            testID={`${TEST_ID}-invite-dismiss`}
            accessibilityRole="button"
            onPress={() => {
              dismissTodayInvite(userId);
            }}
            style={form.button}
          >
            <Text style={form.buttonText}>{t('dietToday.invite.notNow')}</Text>
          </Pressable>
        </View>
        </SurfaceCard>
      </View>
    );
  }

  // ── Só metas: o que falta hoje ───────────────────────────────────────────
  if (plan?.format === 'goals_only' && nutritionDay) {
    const left = remainingOf(visibleTotals(nutritionDay, hidden), nutritionDay.targets);
    const macro = (key: 'protein' | 'carbs' | 'fat') => (
      <View style={styles.macro} key={key}>
        <Text style={styles.state}>{t(`dietToday.goals.${key}`)}</Text>
        <Text style={styles.macroValue}>
          {t('dietToday.goals.grams', { value: formatMacro(left[key]) })}
        </Text>
      </View>
    );
    return (
      <View style={style} onLayout={remeasureAnchorsBelow} testID={`${TEST_ID}-goals`}>
        <SurfaceCard style={styles.card}>
        {header(false)}
        <Text style={form.note}>
          {t('dietToday.goals.left', { value: formatKcal(left.calories) })}
        </Text>
        <View style={styles.macros}>{(['protein', 'carbs', 'fat'] as const).map(macro)}</View>
        <Pressable
          testID={`${TEST_ID}-quick-log`}
          accessibilityRole="button"
          onPress={() => openQuickLog({ mealSlot: currentMealSlot(), localDate: today })}
          style={form.button}
        >
          <Text style={form.buttonText}>{t('dietToday.goals.quickLog')}</Text>
        </Pressable>
        </SurfaceCard>
      </View>
    );
  }

  // ── Carregando / indisponível: altura reservada ──────────────────────────
  if (status !== 'ready' || !view) {
    // Sem dieta guardada e convite dispensado: o card não vai aparecer —
    // não reserva altura (decidido antes de reservar).
    if (inviteDismissed && !plan) return null;
    return (
      <View
        style={style}
        onLayout={remeasureAnchorsBelow}
        testID={`${TEST_ID}-${status === 'unavailable' ? 'unavailable' : 'loading'}`}
      >
        <SurfaceCard style={[styles.card, styles.reserved]}>
        {header(false)}
        {status === 'unavailable' ? (
          <>
            <Text style={form.note}>{t('dietToday.unavailable')}</Text>
            <Pressable accessibilityRole="button" onPress={refetch} style={form.iconButton}>
              <Text style={form.linkText}>{t('dietToday.retry')}</Text>
            </Pressable>
          </>
        ) : null}
        </SurfaceCard>
      </View>
    );
  }

  // ── Com dieta ─────────────────────────────────────────────────────────────
  return (
    <View style={style} onLayout={remeasureAnchorsBelow} testID={TEST_ID}>
      <SurfaceCard style={styles.card}>
        {header(true)}
        {meals.length === 0 ? (
          <Text style={form.note}>{t('dietToday.empty')}</Text>
        ) : (
          <>
            <Text style={styles.hint}>{t('dietToday.hint')}</Text>
            <View>{meals.map(renderRow)}</View>
          </>
        )}
      </SurfaceCard>
      <DietMarkSheet
        visible={sheetView !== null}
        view={sheetView}
        localDate={today}
        marker={marker}
        onClose={() => setSheetMealId(null)}
        onDeviate={openDeviation}
        onLockedOption={paywall.openProFeaturePaywall}
        testID={`${TEST_ID}-sheet`}
      />
    </View>
  );
}

const SEE_ALL_HIT_SLOP = { top: spacing.sm, bottom: spacing.sm, left: spacing.sm, right: spacing.sm };
