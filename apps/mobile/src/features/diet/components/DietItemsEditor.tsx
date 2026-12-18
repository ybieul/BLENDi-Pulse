// apps/mobile/src/features/diet/components/DietItemsEditor.tsx
// CP-N3.2 — Editor dos itens de UMA opção da dieta ou de UMA refeição salva.
// Usado pelo editor de refeição (agente A) e pelo editor de refeição salva (B).
//
// Dois modos (decisão da Tarefa 3):
// • 'foods' — itens alimento + quantidade + unidade (UnitPicker: só o que dá
//   conta). Total de CADA item ao vivo com computeItemNutrients (a mesma
//   conta da API); item que não dá conta mostra o MOTIVO (diet.unresolved.*).
//   Alimento ainda não carregado: usa o que o servidor devolveu
//   (`serverItems`) enquanto o item não for mexido, senão "Carregando…".
//   Rótulo da porção sem o alimento: `servingLabel` da resposta (CP-N3.3, T7).
//   "+ Adicionar alimento" chama onAddFood (a tela abre o FoodPicker); some no
//   limite (`maxItems`: DIET_ITEMS_PER_OPTION_MAX ou SAVED_MEAL_ITEMS_MAX).
// • 'total' — kcal/P/C/G digitados; kcal vazio = calculado pelos macros
//   (caloriesFromMacros, como no registro rápido); kcal digitado que não bate
//   → aviso hasMacroCalorieMismatch (não bloqueia).
// Campos numéricos: decimal-pad + NumericKeyboardAccessory/useNumericFieldChain;
// `onFieldFocus(chave, y)` deixa a tela rolar até o campo (useScrollToFocusedField).
// Itens da refeição salva não têm id no servidor: a tela dá ids locais
// (generateClientRequestId) e tira antes do POST/PATCH.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, Text, TextInput, View, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  caloriesFromMacros,
  computeItemNutrients,
  hasMacroCalorieMismatch,
  sizes,
  textLines,
  type DietItemProblemCode,
  type NutrientTotals,
  type UserFoodResponse,
} from '@blendi/shared';

import { NumericKeyboardAccessory } from '../../../components/ui/NumericKeyboardAccessory';
import { WithInfo } from '../../../components/ui/InfoButton';
import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useNumericFieldChain } from '../../../hooks/useNumericFieldChain';
import type { TranslationKey } from '../../../locales/i18n';
import { parseStrictDecimal } from '../../../utils/numericInput.utils';
import { DIET_MACRO_DECIMALS, DIET_QUANTITY_DECIMALS, useDietFormat } from '../hooks/useDietFormat';
import type { DietDraftFoodItem, DietDraftItem, DietDraftTotals, DietItemPatch, DietOptionMode } from '../model/dietDraft';
import { dietUnresolvedMessageKey } from '../model/dietDraftValidation';
import { translateValidationMessage } from '../model/validationMessages';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';
import { NutrientTotalsRow } from './NutrientTotalsRow';
import { UnitPicker } from './UnitPicker';
import { useDietFormStyles } from './useDietFormStyles';

/** O que o servidor devolveu de um item (resposta da dieta/refeição salva). */
export interface DietItemsEditorServerItem {
  name: string;
  quantity: number;
  unit: DietDraftFoodItem['unit'];
  servingId: string | null;
  /**
   * CP-N3.3 (T7) — rótulo da porção como o servidor devolveu (só com unit
   * 'serving'; null/ausente → texto genérico diet.common.servingGeneric).
   * Sem buscar o alimento só para isso.
   */
  servingLabel?: string | null;
  nutrients: NutrientTotals | null;
  unresolved: DietItemProblemCode | null;
  archived: boolean;
}

export interface DietItemsEditorProps {
  mode: DietOptionMode;
  /** Sem isto, o seletor de modo não aparece (ex.: refeição salva só com alimentos). */
  onModeChange?: (mode: DietOptionMode) => void;
  items: ReadonlyArray<DietDraftItem>;
  /** Alimentos carregados por id (useUserFoodsByIds().foods + FoodPicker). */
  foods: ReadonlyMap<string, UserFoodResponse>;
  loadingFoodIds?: ReadonlySet<string>;
  /** Itens como vieram do servidor, por id do item (nome e total sem carregar o alimento). */
  serverItems?: ReadonlyMap<string, DietItemsEditorServerItem>;
  onUpdateItem: (itemId: string, patch: DietItemPatch) => void;
  onRemoveItem: (itemId: string) => void;
  onAddFood: () => void;
  /**
   * CP-N3.3 — "Restaurar" no aviso de alimento arquivado (useRestoreArchivedFood).
   * Sem isto, o aviso aparece sem o botão.
   */
  onRestoreFood?: (userFoodId: string) => void;
  /** Alimentos com o "Restaurar" no ar. */
  restoringFoodIds?: ReadonlySet<string>;
  /** Limite de itens (constante do shared). */
  maxItems: number;
  /** Modo 'total': os totais digitados. */
  totals: DietDraftTotals | null;
  onTotalsChange: (totals: DietDraftTotals) => void;
  /** Erros por id do item (chave i18n ou JSON de faixa; ex.: validation.byKey). */
  itemErrors?: Readonly<Record<string, string>>;
  /** Erros dos campos do modo 'total'. */
  totalsErrors?: Partial<Record<keyof DietDraftTotals, string>>;
  /** Total da opção para o rodapé (computeDietDraftTotals / computeOptionTotals). */
  sumTotals?: NutrientTotals | null;
  /** nativeID único da barra do teclado (iOS) deste editor. */
  accessoryId: string;
  onFieldFocus?: (fieldKey: string, yWithinEditor: number) => void;
  disabled?: boolean;
  /**
   * CP-N3.5 — prévia do editor no tutorial: marca o seletor de modo e a lista
   * de alimentos como âncoras (dietPreview.mode / dietPreview.foods).
   */
  previewAnchors?: boolean;
  /** CP-N3.5 — algo ao lado do rótulo do modo (o ⓘ "por totais × por alimentos"). */
  modeLabelAccessory?: ReactNode;
  testID?: string;
}

const TOTAL_FIELDS = ['calories', 'protein', 'carbs', 'fat'] as const;
type TotalField = (typeof TOTAL_FIELDS)[number];
const TOTAL_LABEL_KEYS: Record<TotalField, TranslationKey> = {
  calories: 'common.macros.calories',
  protein: 'common.macros.protein',
  carbs: 'common.macros.carbs',
  fat: 'common.macros.fat',
};

/** Texto do campo → número (null = vazio; NaN = inválido). */
function readDecimal(text: string, decimals: number): number | null {
  if (text.trim().length === 0) return null;
  return parseStrictDecimal(text, decimals) ?? Number.NaN;
}

/** Texto local de um campo numérico, sincronizado com o valor de fora. */
function useNumericText(value: number | null, decimals: number, format: (value: number, decimals: number) => string) {
  const [text, setText] = useState(() => (value === null || Number.isNaN(value) ? '' : format(value, decimals)));
  const lastValue = useRef(value);
  useEffect(() => {
    const same = Object.is(lastValue.current, value);
    lastValue.current = value;
    if (same) return;
    const typed = readDecimal(text, decimals);
    if (Object.is(typed, value)) return;
    setText(value === null || Number.isNaN(value) ? '' : format(value, decimals));
    // Só reage ao valor de FORA (o texto digitado já gerou esse valor).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return [text, setText] as const;
}

export function DietItemsEditor(props: DietItemsEditorProps) {
  const {
    mode,
    onModeChange,
    items,
    onAddFood,
    maxItems,
    sumTotals,
    accessoryId,
    disabled = false,
    previewAnchors = false,
    modeLabelAccessory,
    testID = 'diet-items-editor',
  } = props;
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const canAdd = items.length < maxItems;

  return (
    <View style={styles.section} testID={testID}>
      {onModeChange ? (
        <AnchorIf when={previewAnchors} kind="mode">
        <View style={styles.section}>
          {modeLabelAccessory ? (
            <WithInfo info={modeLabelAccessory}>
              <Text style={styles.label}>{t('diet.items.modeLabel')}</Text>
            </WithInfo>
          ) : (
            <Text style={styles.label}>{t('diet.items.modeLabel')}</Text>
          )}
          <View style={styles.chips} accessibilityRole="radiogroup">
            {(['foods', 'total'] as const).map(option => {
              const selected = mode === option;
              return (
                <Pressable
                  key={option}
                  testID={`${testID}-mode-${option}`}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => onModeChange(option)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {t(option === 'foods' ? 'diet.items.modeFoods' : 'diet.items.modeTotal')}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        </AnchorIf>
      ) : null}

      {mode === 'total' ? (
        <TotalsFields {...props} />
      ) : (
        <View style={styles.section}>
          {/* CP-N3.5: a âncora da prévia é só a 1ª linha (a lista inteira passa
              da altura da tela e o balão ficaria por cima do destaque). */}
          {items.map((item, index) => (
            <AnchorIf key={item.id} when={previewAnchors && index === 0} kind="foods">
              <ItemRow item={item} editor={props} />
            </AnchorIf>
          ))}
          {canAdd ? (
            <Pressable
              testID={`${testID}-add-food`}
              accessibilityRole="button"
              disabled={disabled}
              onPress={onAddFood}
              style={[styles.button, disabled && styles.disabled]}
            >
              <Text style={styles.linkText}>{t('diet.items.addFood')}</Text>
            </Pressable>
          ) : (
            <Text style={styles.note} testID={`${testID}-limit`}>
              {t('diet.items.limitReached', { max: maxItems })}
            </Text>
          )}
        </View>
      )}

      {sumTotals !== undefined ? <NutrientTotalsRow totals={sumTotals} testID={`${testID}-sum`} /> : null}
      {/* Quantidades: cada campo é independente — a barra só fecha o teclado. */}
      <NumericKeyboardAccessory nativeID={accessoryId} isLastField onNext={() => undefined} />
    </View>
  );
}

/** CP-N3.5 — âncora do tutorial só na prévia (ids por extenso: o teste do catálogo os procura assim). */
function AnchorIf({ when, kind, children }: { when: boolean; kind: 'mode' | 'foods'; children: ReactNode }) {
  if (!when) return <>{children}</>;
  return kind === 'mode' ? (
    <TutorialAnchor id="dietPreview.mode">{children}</TutorialAnchor>
  ) : (
    <TutorialAnchor id="dietPreview.foods">{children}</TutorialAnchor>
  );
}

// ─── Item ─────────────────────────────────────────────────────────────────────

function ItemRow({ item, editor }: { item: DietDraftItem; editor: DietItemsEditorProps }) {
  const { t } = useAppTranslation();
  const colors = useColors();
  const styles = useDietFormStyles();
  const { formatDecimal } = useFormatNumbers();
  const { formatInputNumber, unitLabel } = useDietFormat();
  const {
    foods,
    loadingFoodIds,
    serverItems,
    onUpdateItem,
    onRemoveItem,
    onRestoreFood,
    restoringFoodIds,
    itemErrors,
    accessoryId,
    onFieldFocus,
    disabled,
  } = editor;
  const testID = `${editor.testID ?? 'diet-items-editor'}-item-${item.id}`;
  const rowY = useRef(0);
  const quantityValue = item.kind === 'food' ? item.quantity : null;
  const [quantityText, setQuantityText] = useNumericText(quantityValue, DIET_QUANTITY_DECIMALS, formatInputNumber);

  const food = item.kind === 'food' ? foods.get(item.userFoodId) : undefined;
  const server = serverItems?.get(item.id);
  const untouched =
    item.kind === 'food' &&
    server !== undefined &&
    server.quantity === item.quantity &&
    server.unit === item.unit &&
    server.servingId === (item.servingId ?? null);

  const live = useMemo(() => {
    if (item.kind !== 'food' || !food) return null;
    return computeItemNutrients(food, item.quantity, item.unit, item.servingId);
  }, [food, item]);

  const name =
    item.kind === 'total'
      ? item.name
      : (food?.name ??
        server?.name ??
        (loadingFoodIds?.has(item.userFoodId) ? t('diet.items.loadingFood') : t('diet.items.unknownFood')));
  const archived = item.kind === 'food' && Boolean(food ? food.archivedAt : server?.archived);
  // T7: sem o alimento carregado, o rótulo da porção vem da resposta (se a
  // porção ainda é a mesma do servidor); senão, o texto genérico.
  const serverServingLabel =
    item.kind === 'food' && server !== undefined && server.servingId === (item.servingId ?? null)
      ? (server.servingLabel ?? null)
      : null;
  const servingText = serverServingLabel ?? t('diet.common.servingGeneric');

  let itemTotals: NutrientTotals | null = null;
  let reason: string | null = null;
  if (item.kind === 'total') {
    itemTotals = { calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat };
  } else if (live) {
    if (live.ok) itemTotals = live;
    else reason = t(dietUnresolvedMessageKey(live.error) as TranslationKey);
  } else if (untouched && server) {
    if (server.nutrients) itemTotals = server.nutrients;
    else if (server.unresolved) reason = t(dietUnresolvedMessageKey(server.unresolved) as TranslationKey);
  } else if (item.kind === 'food' && loadingFoodIds?.has(item.userFoodId)) {
    reason = t('diet.items.loadingFood');
  }
  const error = itemErrors?.[item.id];
  const errorText = error ? translateValidationMessage(error, t, value => formatDecimal(value, DIET_QUANTITY_DECIMALS)) : null;

  const handleLayout = (event: LayoutChangeEvent) => {
    rowY.current = event.nativeEvent.layout.y;
  };

  return (
    <View style={styles.card} testID={testID} onLayout={handleLayout}>
      <View style={styles.rowHeader}>
        <Text style={[styles.buttonText, styles.grow]} numberOfLines={textLines.double}>
          {name}
        </Text>
        <Pressable
          testID={`${testID}-remove`}
          accessibilityRole="button"
          accessibilityLabel={t('diet.items.removeA11y', { name })}
          disabled={disabled}
          onPress={() => onRemoveItem(item.id)}
          style={styles.iconButton}
        >
          <Ionicons name="trash-outline" size={sizes.iconMd} color={colors.text.secondary} />
        </Pressable>
      </View>

      {archived ? (
        <View style={styles.rowHeader}>
          <Text style={[styles.warning, styles.grow]} testID={`${testID}-archived`}>
            {t('diet.common.archivedFood')}
          </Text>
          {onRestoreFood && item.kind === 'food' ? (
            <RestoreFoodButton
              testID={`${testID}-restore`}
              name={name}
              busy={restoringFoodIds?.has(item.userFoodId) ?? false}
              disabled={disabled}
              onPress={() => onRestoreFood(item.userFoodId)}
            />
          ) : null}
        </View>
      ) : null}

      {item.kind === 'food' ? (
        <>
          <View>
            <Text style={styles.label}>{t('diet.items.quantity')}</Text>
            <ItemQuantityInput
              testID={`${testID}-quantity`}
              value={quantityText}
              unitText={
                item.unit === 'serving' && !food
                  ? servingText
                  : unitLabel(item.unit, Number.isFinite(item.quantity) ? item.quantity : 1)
              }
              accessoryId={accessoryId}
              disabled={disabled}
              invalid={errorText !== null}
              onFocus={() => onFieldFocus?.(`item:${item.id}`, rowY.current)}
              onChangeText={text => {
                setQuantityText(text);
                const parsed = readDecimal(text, DIET_QUANTITY_DECIMALS);
                onUpdateItem(item.id, { quantity: parsed ?? Number.NaN });
              }}
            />
          </View>
          {food ? (
            <UnitPicker
              testID={`${testID}-unit`}
              food={food}
              value={{ unit: item.unit, ...(item.servingId !== undefined && { servingId: item.servingId }) }}
              quantity={Number.isFinite(item.quantity) ? item.quantity : 1}
              disabled={disabled}
              onChange={choice => onUpdateItem(item.id, { unit: choice.unit, servingId: choice.servingId })}
            />
          ) : (
            <Text style={styles.note}>
              {item.unit === 'serving'
                ? servingText
                : unitLabel(item.unit, Number.isFinite(item.quantity) ? item.quantity : 1)}
            </Text>
          )}
        </>
      ) : null}

      {itemTotals ? (
        <NutrientTotalsRow
          totals={itemTotals}
          variant="compact"
          label={t('diet.items.itemTotalA11y', { name })}
          testID={`${testID}-total`}
        />
      ) : null}
      {reason ? (
        <Text style={styles.warning} testID={`${testID}-reason`}>
          {reason}
        </Text>
      ) : null}
      {errorText ? (
        <Text style={styles.fieldError} testID={`${testID}-error`}>
          {errorText}
        </Text>
      ) : null}
    </View>
  );
}

function RestoreFoodButton(props: {
  testID: string;
  name: string;
  busy: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const blocked = props.busy || props.disabled === true;
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={t('diet.items.restoreFoodA11y', { name: props.name })}
      accessibilityState={{ disabled: blocked, busy: props.busy }}
      disabled={blocked}
      onPress={props.onPress}
      style={[styles.iconButton, blocked && styles.disabled]}
    >
      <Text style={styles.linkText}>{t('diet.items.restoreFood')}</Text>
    </Pressable>
  );
}

function ItemQuantityInput(props: {
  testID: string;
  value: string;
  unitText: string;
  accessoryId: string;
  disabled?: boolean;
  invalid: boolean;
  onFocus: () => void;
  onChangeText: (text: string) => void;
}) {
  const { t } = useAppTranslation();
  const styles = useDietFormStyles();
  const colors = useColors();
  return (
    <TextInput
      testID={props.testID}
      value={props.value}
      onChangeText={props.onChangeText}
      onFocus={props.onFocus}
      editable={!props.disabled}
      keyboardType="decimal-pad"
      inputAccessoryViewID={props.accessoryId}
      placeholder={t('diet.items.quantityPlaceholder')}
      placeholderTextColor={colors.text.tertiary}
      accessibilityLabel={t('diet.a11y.labelWithUnit', { label: t('diet.items.quantity'), unit: props.unitText })}
      style={[styles.input, props.invalid && styles.inputError]}
    />
  );
}

// ─── Modo "Total da refeição" ────────────────────────────────────────────────

function TotalsFields(props: DietItemsEditorProps) {
  const { totals, onTotalsChange, totalsErrors, accessoryId, onFieldFocus, disabled, testID = 'diet-items-editor' } = props;
  const { t } = useAppTranslation();
  const colors = useColors();
  const styles = useDietFormStyles();
  const { formatDecimal } = useFormatNumbers();
  const { formatInputNumber, formatKcal } = useDietFormat();
  const { fieldProps, accessoryProps } = useNumericFieldChain(TOTAL_FIELDS, `${accessoryId}-totals`);
  const blockY = useRef(0);
  const current: DietDraftTotals = totals ?? { calories: null, protein: null, carbs: null, fat: null };

  const [caloriesText, setCaloriesText] = useNumericText(current.calories, DIET_MACRO_DECIMALS, formatInputNumber);
  const [proteinText, setProteinText] = useNumericText(current.protein, DIET_MACRO_DECIMALS, formatInputNumber);
  const [carbsText, setCarbsText] = useNumericText(current.carbs, DIET_MACRO_DECIMALS, formatInputNumber);
  const [fatText, setFatText] = useNumericText(current.fat, DIET_MACRO_DECIMALS, formatInputNumber);
  const texts: Record<TotalField, [string, (text: string) => void]> = {
    calories: [caloriesText, setCaloriesText],
    protein: [proteinText, setProteinText],
    carbs: [carbsText, setCarbsText],
    fat: [fatText, setFatText],
  };

  const macros = [current.protein, current.carbs, current.fat];
  const macrosFinite = macros.every(value => value === null || Number.isFinite(value));
  const anyMacro = macros.some(value => value !== null && Number.isFinite(value) && value > 0);
  const calculated =
    current.calories === null && anyMacro && macrosFinite
      ? caloriesFromMacros(current.protein ?? 0, current.carbs ?? 0, current.fat ?? 0)
      : null;
  const mismatch =
    current.calories !== null &&
    Number.isFinite(current.calories) &&
    macrosFinite &&
    hasMacroCalorieMismatch({
      calories: current.calories,
      protein: current.protein ?? 0,
      carbs: current.carbs ?? 0,
      fat: current.fat ?? 0,
    });

  return (
    <View
      style={styles.section}
      onLayout={event => {
        blockY.current = event.nativeEvent.layout.y;
      }}
    >
      <Text style={styles.note}>{t('diet.items.totalHint')}</Text>
      <View style={styles.numbers}>
        {TOTAL_FIELDS.map(field => {
          const [text, setText] = texts[field];
          const chain = fieldProps(field);
          const error = totalsErrors?.[field];
          return (
            <View key={field} style={styles.numberField}>
              <Text style={styles.label}>{t(TOTAL_LABEL_KEYS[field])}</Text>
              <TextInput
                {...chain}
                testID={`${testID}-total-${field}`}
                value={text}
                editable={!disabled}
                keyboardType="decimal-pad"
                placeholderTextColor={colors.text.tertiary}
                accessibilityLabel={t(TOTAL_LABEL_KEYS[field])}
                style={[styles.input, error ? styles.inputError : null]}
                onFocus={() => {
                  chain.onFocus();
                  onFieldFocus?.(`totals:${field}`, blockY.current);
                }}
                onChangeText={next => {
                  setText(next);
                  onTotalsChange({ ...current, [field]: readDecimal(next, DIET_MACRO_DECIMALS) });
                }}
              />
              {error ? (
                <Text style={styles.fieldError}>
                  {translateValidationMessage(error, t, value => formatDecimal(value, DIET_MACRO_DECIMALS))}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>
      {calculated !== null ? (
        <Text style={styles.note} testID={`${testID}-kcal-calculated`} accessibilityLiveRegion="polite">
          {t('diet.items.kcalCalculated', { kcal: formatKcal(calculated) })}
        </Text>
      ) : null}
      {mismatch ? (
        <Text style={styles.warning} testID={`${testID}-kcal-mismatch`}>
          {t('diet.items.macroMismatch')}
        </Text>
      ) : null}
      <NumericKeyboardAccessory nativeID={`${accessoryId}-totals`} {...accessoryProps} />
    </View>
  );
}
