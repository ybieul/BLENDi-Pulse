// apps/mobile/src/features/diet/screens/DietDeviationScreen.tsx
// CP-N3.3 (Tarefa 5, T6, G4) — "Comi algo diferente".
//
// Tela de PILHA (não folha sobre folha) na TrackStack, onde o FoodPicker já
// vive: trocar/adicionar alimento usa o FoodPicker com o alvo
// {kind:'deviation'}. Aberta pela folha de marcação do Diário (navigate
// direto) e do card "Hoje" (navigate('Track', { screen: 'DietDeviation',
// initial: false }) com returnTo 'Home': ao sair, volta para a Home).
//
// Estado local num reducer (model/deviationDraft.ts), começando pelos itens
// da opção de base. DietItemsEditor (controlado) para os alimentos +
// "Adicionar total" (nome e kcal/P/C/G) — os dois tipos podem se misturar
// (G4). "Trocar alimento" = tirar o item e adicionar outro pelo FoodPicker.
// Total ao vivo; salvar → marcação 'deviated' pelo marcador (fila offline
// quando todos os itens deram conta no aparelho — M7).
// Salvar como nova opção C fica para depois (fora do N3.3).

import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import {
  DIET_DEVIATION_ITEMS_MAX,
  caloriesFromMacros,
  markDietMealSchema,
  spacing,
  type DietPlanResponse,
  type UserFoodResponse,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import type { TrackStackScreenProps } from '../../../navigation/types';
import { generateClientRequestId } from '../../../utils/clientRequestId.utils';
import { parseStrictDecimal } from '../../../utils/numericInput.utils';
import { getDietPlan } from '../api/dietPlan.service';
import type { DietServiceError } from '../api/dietServiceError';
import { DietItemsEditor } from '../components/DietItemsEditor';
import { DietScreenHeader } from '../components/DietScreenHeader';
import { NutrientTotalsRow } from '../components/NutrientTotalsRow';
import { useDietFormStyles } from '../components/useDietFormStyles';
import { dietQueryKeys } from '../hooks/dietQueryKeys';
import { useDiscardChangesGuard } from '../hooks/useDiscardChangesGuard';
import { useIsOnline } from '../hooks/useRequireOnline';
import { DIET_MACRO_DECIMALS } from '../hooks/useDietFormat';
import { useDietPlan } from '../hooks/useDietPlan';
import { useUserFoodsByIds } from '../hooks/useUserFoods';
import { activePlanCoversDate, type DietDayMealView } from '../marking/dietDayView';
import { ZERO_TOTALS } from '../marking/dietMarkPreview';
import { useDietDayView } from '../marking/useDietDay';
import { useDietMealMarker } from '../marking/useDietMealMarker';
import {
  computeDeviationTotals,
  deviationDraftFromOption,
  deviationItemsToInput,
  deviationReducer,
  type DeviationInit,
} from '../model/deviationDraft';
import { createFoodPickerRequestId, useFoodPickerResult } from '../model/foodPickerResult';

type DietOption = DietPlanResponse['meals'][number]['options'][number];

const ITEMS_ACCESSORY_ID = 'diet-deviation-items';
const TOTAL_FIELDS = ['calories', 'protein', 'carbs', 'fat'] as const;
type TotalField = (typeof TOTAL_FIELDS)[number];

/** A dieta que vale no dia (a ativa guardada, se cobre o dia; senão a do dia). */
function usePlanForDay(localDate: TrackStackScreenProps<'DietDeviation'>['route']['params']['localDate']) {
  const active = useDietPlan().data;
  const covers = activePlanCoversDate(active, localDate);
  const byDate = useQuery<DietPlanResponse | null, DietServiceError>({
    queryKey: dietQueryKeys.dietPlanByDate(localDate),
    queryFn: () => getDietPlan(localDate),
    enabled: !covers,
  });
  return { plan: covers ? active : byDate.data, failed: !covers && byDate.isError };
}

type DeviationUnavailable = 'loading' | 'mealGone' | 'needsInternet';

const UNAVAILABLE_TEXT = {
  loading: 'deviation.loading',
  mealGone: 'deviation.mealGone',
  needsInternet: 'deviation.needsInternet',
} as const;

export function DietDeviationScreen({ navigation, route }: TrackStackScreenProps<'DietDeviation'>) {
  const { localDate, mealId, optionId, returnTo } = route.params;
  const { plan, failed } = usePlanForDay(localDate);
  const day = useDietDayView(localDate, { fetchWithoutActivePlan: true });
  const isOnline = useIsOnline();
  const mealView = day.view?.meals.find(meal => meal.meal.id === mealId) ?? null;
  const planMeal = plan?.meals.find(meal => meal.id === mealId) ?? null;
  const option = planMeal?.options.find(candidate => candidate.id === optionId) ?? planMeal?.options[0] ?? null;

  // Aberta pelo card "Hoje": ao sair da tela (salvar, voltar do cabeçalho,
  // voltar do Android — qualquer remoção da pilha), volta para a Home.
  const parentRef = useRef(navigation.getParent());
  useEffect(() => {
    const parent = parentRef.current;
    return () => {
      if (returnTo === 'Home') parent?.navigate('Home');
    };
  }, [returnTo]);

  if (!mealView || !planMeal) {
    let state: DeviationUnavailable = 'loading';
    // Refeição órfã: a dieta do dia (ou o dia) chegou e não tem a refeição.
    if (plan === null || (plan && !planMeal) || day.status === 'noDiet' || (day.view && !mealView)) state = 'mealGone';
    // Sem como buscar a dieta daquele dia (outra versão, offline ou falha).
    else if (failed || day.status === 'unavailable' || !isOnline) state = 'needsInternet';
    return <DeviationUnavailableView state={state} onBack={() => navigation.goBack()} />;
  }
  return (
    <DeviationBody
      key={`${mealId}|${option?.id ?? 'none'}`}
      navigation={navigation}
      route={route}
      option={option}
      mealName={planMeal.name}
      mealView={mealView}
    />
  );
}

function DeviationUnavailableView({ state, onBack }: { state: DeviationUnavailable; onBack: () => void }) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { padding: spacing.xl },
  });
  return (
    <View style={styles.root} testID={`diet-deviation-${state}`}>
      <DietScreenHeader title={t('deviation.title')} onBack={onBack} testID="diet-deviation-header" />
      <View style={styles.content}>
        <Text style={state === 'loading' ? form.note : form.error}>{t(UNAVAILABLE_TEXT[state])}</Text>
      </View>
    </View>
  );
}

interface DeviationBodyProps extends TrackStackScreenProps<'DietDeviation'> {
  option: DietOption | null;
  mealName: string;
  mealView: DietDayMealView;
}

function DeviationBody({ navigation, route, option, mealName, mealView }: DeviationBodyProps) {
  // Uma vez por abertura (o corpo tem `key` por refeição/opção): ids locais e
  // os itens do servidor ficam estáveis entre renders — senão, offline, o
  // item perde a escala linear e o total some.
  const [init] = useState<DeviationInit>(() => deviationDraftFromOption(option, mealName));
  const baseOptionId = option?.id ?? null;
  const { t } = useAppTranslation();
  const colors = useColors();
  const form = useDietFormStyles();
  const insets = useSafeAreaInsets();
  const marker = useDietMealMarker();
  const [draft, dispatch] = useReducer(deviationReducer, init.draft);
  const [pickedFoods, setPickedFoods] = useState<ReadonlyMap<string, UserFoodResponse>>(new Map());
  const [totalForm, setTotalForm] = useState<Record<TotalField, string> & { name: string; open: boolean }>({
    open: false,
    name: '',
    calories: '',
    protein: '',
    carbs: '',
    fat: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const { allowLeave } = useDiscardChangesGuard(navigation, () => draft.dirty);

  const userFoodIds = useMemo(() => draft.items.flatMap(item => (item.kind === 'food' ? [item.userFoodId] : [])), [draft.items]);
  const loaded = useUserFoodsByIds(userFoodIds);
  const foods = useMemo(() => {
    const merged = new Map(loaded.foods);
    for (const [id, food] of pickedFoods) if (!merged.has(id)) merged.set(id, food);
    return merged;
  }, [loaded.foods, pickedFoods]);
  const live = useMemo(() => computeDeviationTotals(draft.items, foods, init.serverItems), [draft.items, foods, init.serverItems]);

  const [requestId] = useState(createFoodPickerRequestId);
  useFoodPickerResult(requestId, result => {
    setPickedFoods(previous => new Map(previous).set(result.food.id, result.food));
    dispatch({
      type: 'add',
      item: {
        kind: 'food',
        id: generateClientRequestId(),
        userFoodId: result.food.id,
        quantity: result.quantity,
        unit: result.unit,
        ...(result.servingId ? { servingId: result.servingId } : {}),
      },
    });
  });

  // A volta para a Home (returnTo) é feita ao sair da pilha (efeito da tela).
  const leave = () => {
    allowLeave();
    navigation.goBack();
  };

  const readTotal = (field: TotalField): number | null => {
    const text = totalForm[field].trim();
    if (text.length === 0) return null;
    return parseStrictDecimal(text, DIET_MACRO_DECIMALS) ?? Number.NaN;
  };

  const addTotal = () => {
    const protein = readTotal('protein');
    const carbs = readTotal('carbs');
    const fat = readTotal('fat');
    const typedCalories = readTotal('calories');
    const values = [protein, carbs, fat, typedCalories];
    const name = totalForm.name.trim();
    if (name.length === 0 || values.some(value => value !== null && (Number.isNaN(value) || value < 0))) {
      setFormError(t('deviation.errors.totalInvalid'));
      return;
    }
    const macros = { protein: protein ?? 0, carbs: carbs ?? 0, fat: fat ?? 0 };
    const calories = typedCalories ?? caloriesFromMacros(macros.protein, macros.carbs, macros.fat);
    setFormError(null);
    dispatch({ type: 'add', item: { kind: 'total', id: generateClientRequestId(), name, calories, ...macros } });
    setTotalForm({ open: false, name: '', calories: '', protein: '', carbs: '', fat: '' });
  };

  // Trava síncrona: dois toques rápidos em Salvar chegam antes do goBack
  // desmontar a tela; sem ela, markDeviated rodaria duas vezes. Só é ligada
  // depois de toda validação (os ramos de erro retornam com a trava solta).
  const savedRef = useRef(false);

  const save = () => {
    if (savedRef.current) return;
    if (draft.items.length === 0) {
      setFormError(t('deviation.errors.empty'));
      return;
    }
    if (live.blockingItemIds.size > 0) {
      setFormError(t('deviation.errors.unresolved'));
      return;
    }
    const items = deviationItemsToInput(draft.items);
    const check = markDietMealSchema.safeParse({
      localDate: route.params.localDate,
      status: 'deviated',
      items,
      clientRequestId: generateClientRequestId(),
    });
    if (!check.success) {
      setFormError(t('deviation.errors.invalid'));
      return;
    }
    savedRef.current = true;
    marker.markDeviated(mealView, route.params.localDate, {
      optionId: baseOptionId,
      items,
      totals: live.totals ?? ZERO_TOTALS,
      computed: live.computed,
    });
    leave();
  };

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    content: { padding: spacing.xl, gap: spacing['2xl'], paddingBottom: spacing['4xl'] },
    footer: { paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: insets.bottom + spacing.lg, gap: spacing.sm },
  });

  const atLimit = draft.items.length >= DIET_DEVIATION_ITEMS_MAX;

  return (
    <View style={styles.root} testID="diet-deviation-screen">
      <DietScreenHeader title={t('deviation.title')} onBack={() => navigation.goBack()} testID="diet-deviation-header" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={form.note}>{t('deviation.intro', { meal: mealName })}</Text>
        <DietItemsEditor
          testID="diet-deviation-items"
          mode="foods"
          items={draft.items}
          foods={foods}
          loadingFoodIds={loaded.loadingIds}
          serverItems={init.serverItems}
          onUpdateItem={(itemId, patch) => dispatch({ type: 'update', itemId, patch })}
          onRemoveItem={itemId => dispatch({ type: 'remove', itemId })}
          onAddFood={() => navigation.navigate('FoodPicker', { target: { kind: 'deviation', requestId } })}
          maxItems={DIET_DEVIATION_ITEMS_MAX}
          totals={null}
          onTotalsChange={() => undefined}
          sumTotals={live.totals}
          accessoryId={ITEMS_ACCESSORY_ID}
        />

        {totalForm.open ? (
          <View style={form.card} testID="diet-deviation-total-form">
            <Text style={form.label}>{t('deviation.total.name')}</Text>
            <TextInput
              testID="diet-deviation-total-name"
              value={totalForm.name}
              onChangeText={name => setTotalForm(previous => ({ ...previous, name }))}
              placeholderTextColor={colors.text.tertiary}
              accessibilityLabel={t('deviation.total.name')}
              style={form.input}
            />
            <View style={form.numbers}>
              {TOTAL_FIELDS.map(field => (
                <View key={field} style={form.numberField}>
                  <Text style={form.label}>{t(`common.macros.${field}`)}</Text>
                  <TextInput
                    testID={`diet-deviation-total-${field}`}
                    value={totalForm[field]}
                    onChangeText={text => setTotalForm(previous => ({ ...previous, [field]: text }))}
                    keyboardType="decimal-pad"
                    accessibilityLabel={t(`common.macros.${field}`)}
                    style={form.input}
                  />
                </View>
              ))}
            </View>
            <Text style={form.note}>{t('deviation.total.caloriesHint')}</Text>
            <Pressable testID="diet-deviation-total-add" accessibilityRole="button" onPress={addTotal} style={form.button}>
              <Text style={form.buttonText}>{t('deviation.total.add')}</Text>
            </Pressable>
          </View>
        ) : atLimit ? null : (
          <Pressable
            testID="diet-deviation-add-total"
            accessibilityRole="button"
            onPress={() => setTotalForm(previous => ({ ...previous, open: true }))}
            style={form.button}
          >
            <Text style={form.buttonText}>{t('deviation.addTotal')}</Text>
          </Pressable>
        )}

        {live.totals ? (
          <View style={form.section}>
            <Text style={form.sectionTitle}>{t('deviation.liveTotal')}</Text>
            <NutrientTotalsRow totals={live.totals} />
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {!live.computed && live.blockingItemIds.size === 0 ? (
          <Text style={form.note} testID="diet-deviation-needs-internet">
            {t('deviation.needsInternetNote')}
          </Text>
        ) : null}
        {formError ? (
          <Text style={form.error} testID="diet-deviation-error" accessibilityLiveRegion="polite">
            {formError}
          </Text>
        ) : null}
        <Pressable testID="diet-deviation-save" accessibilityRole="button" onPress={save} style={[form.button, form.primary]}>
          <Text style={[form.buttonText, form.primaryText]}>{t('deviation.save')}</Text>
        </Pressable>
      </View>
    </View>
  );
}
