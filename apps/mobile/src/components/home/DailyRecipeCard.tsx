// apps/mobile/src/components/home/DailyRecipeCard.tsx
// Receitas do dia da Home. CP-D2: até DAILY_RECIPE_OPTIONS_PER_DAY receitas
// (selectDailyRecipes: mesmas regras de goal, modelo, dieta, alergias e
// fallback; a primeira é a de sempre) num carrossel horizontal com páginas e
// pontos. Tocar no card abre o detalhe (DailyRecipeDetailSheet) com
// ingredientes na unidade da conta, passos e macros; "Iniciar blend" no card
// continua indo direto para o Blend. Nenhuma receita compatível: o atalho de
// sempre para pedir uma receita à Pulse AI.
import { useCallback, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type {
  DietaryPreference,
  HomeRecipeAllergyFilter,
  HomeRecipeBlendiModel,
  PulseAiRecipe,
  UserGoal,
} from '@blendi/shared';
import en from '../../locales/en.json';
import ptBR from '../../locales/pt-BR.json';

import {
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  spacing,
} from '@blendi/shared';
import { AuthButton } from '../ui/AuthButton';
import { MacroChips } from '../ui/MacroChips';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useUnits } from '../../hooks/useUnits';
import { DAILY_RECIPES, type DailyRecipe } from './dailyRecipes.data';
import { selectDailyRecipes } from './dailyRecipeSelection';
import { buildDailyPulseAiRecipe, localizeRecipeAmount } from './dailyRecipeView';
import { DailyRecipeDetailSheet } from './DailyRecipeDetailSheet';

// Reexportado: os dados moraram aqui até o CP-1.1.9 (ver dailyRecipes.data.ts).
export { DAILY_RECIPES };

export interface DailyRecipeCardProps {
  goal: UserGoal;
  /** Dieta da pessoa (CP-1.1.9): a receita do dia nunca a viola. */
  dietaryPreferences: readonly DietaryPreference[];
  /** CP-B6: alergias cadastradas (a receita com alérgeno não aparece). */
  allergies?: HomeRecipeAllergyFilter;
  /** Modelo do BLENDi (CP-1.1.9): nada com gelo no Lite. */
  blendiModel: HomeRecipeBlendiModel;
  onStartBlend: (recipe: PulseAiRecipe) => void;
  /** Atalho mostrado no lugar do card quando nenhuma receita fixa é compatível. */
  onAskPulseAi: (prompt: string) => void;
  /** CP-D2: "Não tem esses ingredientes? Fotografe sua geladeira" (aba do Pantry). */
  onOpenPantry: () => void;
}

const SECONDS_PER_MINUTE = 60;
const MACRO_OPACITY = 0.7;
const META_OPACITY = 0.6;
/** Espaço entre os cards e quanto do próximo card aparece (convida a deslizar). */
const CARD_GAP = 12;
const NEXT_CARD_PEEK = 20;
const HORIZONTAL_PADDING = 24;
const DOT_SIZE = 6;
const ACTIVE_DOT_WIDTH = 18;

const MS_PER_DAY = 86400000;

// Lê o fuso ATUAL do aparelho via Intl (nunca o fuso persistido no perfil do
// backend) — a rotação da Home precisa funcionar antes de qualquer
// sessão/hidratação e mudar imediatamente se o usuário trocar o fuso do
// aparelho, sem depender de rede nem de estado salvo. Extrair ano/mês/dia
// reais via Intl.DateTimeFormat (em vez de aritmética manual de offset)
// evita erro em fusos com offset não-inteiro (ex: Asia/Kolkata, UTC+5:30) e
// em transições de horário de verão — mesma técnica já usada em
// useDateFormat.ts (getLocalDateKey) e no equivalente de backend
// timezone.utils.ts.
//
// `timezone` é injetável só para teste determinístico: mutar
// `process.env.TZ` em runtime não é confiável neste setup de Jest
// (confirmado empiricamente — `Intl.DateTimeFormat().resolvedOptions()`
// continua devolvendo o fuso real da máquina mesmo depois da troca). Em
// produção, o parâmetro nunca é passado — o default já é o fuso real do
// aparelho, lido de novo em toda chamada.
export function getLocalDayIndex(
  date: Date,
  timezone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const getPart = (type: string) => Number(parts.find((part) => part.type === type)?.value);

  // Date.UTC sobre os componentes LOCAIS já extraídos acima só gera um
  // índice monotônico que avança exatamente 1 por virada de meia-noite
  // LOCAL — a aritmética UTC aqui nunca serve para calcular o fuso em si.
  return Math.floor(
    Date.UTC(getPart('year'), getPart('month') - 1, getPart('day')) / MS_PER_DAY
  );
}

// CP-B6: o item livre de alergia é conferido nos nomes en e pt-BR (a pessoa
// pode ter digitado em qualquer um dos dois), lidos direto dos dois JSON.
function lookup(resources: unknown, key: string): string | undefined {
  const value = key.split('.').reduce<unknown>(
    (node, part) => (node !== null && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
    resources,
  );
  return typeof value === 'string' ? value : undefined;
}

function ingredientNamesInBothLanguages(recipe: DailyRecipe): string[] {
  return recipe.ingredients.flatMap((ingredient) =>
    [lookup(en, ingredient.nameKey), lookup(ptBR, ingredient.nameKey)].filter((name): name is string => Boolean(name)),
  );
}

export function DailyRecipeCard({
  goal,
  dietaryPreferences,
  allergies,
  blendiModel,
  onStartBlend,
  onAskPulseAi,
  onOpenPantry,
}: DailyRecipeCardProps) {
  const colors = useColors();
  const CARD_BACKGROUND = colors.overlay.plum[7];
  const CARD_BORDER = colors.overlay.plum[10];

  const { t } = useAppTranslation();
  const { unitSystem, displayVolume } = useUnits();
  // new Date(Date.now()), não new Date() sem argumentos: no runtime do RN
  // (e em testes com jest.spyOn(Date, 'now')), o construtor sem argumentos
  // lê o relógio por um caminho interno do motor que ignora um `Date.now`
  // sobrescrito — confirmado empiricamente ao escrever os testes deste
  // arquivo. Passar por `Date.now()` explicitamente garante que mockar
  // `Date.now` em teste continue controlando este cálculo.
  const daysSinceEpoch = getLocalDayIndex(new Date(Date.now()));
  // CP-1.1.9/CP-D2: filtro por dieta/modelo/alergia, fallback para os outros
  // goals e rotação sobre a lista filtrada — dailyRecipeSelection.ts. Lista
  // vazia = nenhuma receita fixa compatível.
  const dailyRecipes = selectDailyRecipes(
    { goal, dietaryPreferences, blendiModel, allergies, ingredientNamesOf: ingredientNamesInBothLanguages },
    daysSinceEpoch
  );

  // O mesmo objeto vai para o detalhe e para o Blend (quantidades na
  // unidade da conta nos dois).
  const recipes = dailyRecipes.map((recipe) =>
    buildDailyPulseAiRecipe(recipe, {
      translate: (key) => t(key),
      formatAmount: (amount) => localizeRecipeAmount(amount, unitSystem, displayVolume),
    })
  );

  const [containerWidth, setContainerWidth] = useState(0);
  const [activeIndex, setActiveIndex] = useState(0);
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const total = recipes.length;
  const hasSeveral = total > 1;
  const cardWidth = Math.max(
    0,
    containerWidth - HORIZONTAL_PADDING * 2 - (hasSeveral ? NEXT_CARD_PEEK : 0)
  );
  const snapInterval = cardWidth + CARD_GAP;

  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    setContainerWidth(event.nativeEvent.layout.width);
  }, []);

  const handleScrollEnd = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (snapInterval <= 0) return;
      const index = Math.round(event.nativeEvent.contentOffset.x / snapInterval);
      setActiveIndex(Math.min(Math.max(index, 0), total - 1));
    },
    [snapInterval, total]
  );

  const openRecipe = openIndex === null ? null : recipes[openIndex] ?? null;

  const handleCloseDetail = useCallback(() => setOpenIndex(null), []);

  const handleDetailStartBlend = useCallback(
    (recipe: PulseAiRecipe) => {
      setOpenIndex(null);
      onStartBlend(recipe);
    },
    [onStartBlend]
  );

  const handleDetailOpenPantry = useCallback(() => {
    setOpenIndex(null);
    onOpenPantry();
  }, [onOpenPantry]);

  const handleAskPulseAiPress = useCallback(() => {
    onAskPulseAi(t('home.dailyRecipeAskPulseAiPrompt'));
  }, [onAskPulseAi, t]);

  const styles = StyleSheet.create({
    section: {
      gap: spacing.md,
    },
    sectionTitle: {
      paddingHorizontal: HORIZONTAL_PADDING,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: 16,
      fontWeight: fontWeights.bold,
    },
    scrollContent: {
      paddingHorizontal: HORIZONTAL_PADDING,
      gap: CARD_GAP,
    },
    card: {
      borderRadius: 16,
      borderWidth: 1,
      borderColor: CARD_BORDER,
      backgroundColor: CARD_BACKGROUND,
      padding: spacing.xl,
      overflow: 'hidden',
    },
    fallbackCard: {
      marginHorizontal: HORIZONTAL_PADDING,
    },
    badge: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.medium,
      marginBottom: spacing.md,
    },
    recipeName: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: 18,
      fontWeight: fontWeights.bold,
      lineHeight: 24,
      marginBottom: spacing.md,
    },
    macrosRow: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 12,
      fontWeight: fontWeights.regular,
      opacity: MACRO_OPACITY,
      lineHeight: 18,
      marginBottom: spacing.sm,
    },
    macroChips: {
      marginBottom: spacing.sm,
    },
    timeEstimate: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 12,
      fontWeight: fontWeights.regular,
      opacity: META_OPACITY,
      lineHeight: 18,
    },
    seeRecipeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      marginTop: spacing.md,
    },
    seeRecipeLabel: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: 13,
      fontWeight: fontWeights.medium,
    },
    footer: {
      marginTop: spacing.lg,
      alignItems: 'flex-end',
    },
    ctaButton: {
      height: 36,
      paddingHorizontal: spacing.lg,
      minWidth: 132,
    },
    ctaLabel: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 13,
      fontWeight: fontWeights.medium,
    },
    dots: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    dot: {
      width: DOT_SIZE,
      height: DOT_SIZE,
      borderRadius: borderRadius.full,
      backgroundColor: colors.overlay.plum[20],
    },
    dotActive: {
      width: ACTIVE_DOT_WIDTH,
      backgroundColor: colors.brand.pulse,
    },
  });

  // Nenhuma receita fixa compatível com a dieta/modelo: no lugar do card da
  // receita, um atalho curto para pedir uma receita à Pulse AI.
  if (total === 0) {
    return (
      <View style={[styles.card, styles.fallbackCard]}>
        <Text style={styles.badge}>{t('home.todaysBlend')}</Text>
        <Text style={styles.macrosRow}>{t('home.dailyRecipeUnavailable')}</Text>
        <View style={styles.footer}>
          <AuthButton
            fullWidth={false}
            onPress={handleAskPulseAiPress}
            style={styles.ctaButton}
          >
            <Text style={styles.ctaLabel}>{t('home.dailyRecipeAskPulseAi')}</Text>
          </AuthButton>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.section} onLayout={handleLayout} testID="daily-recipes">
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {t('home.dailyRecipes.title')}
      </Text>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={hasSeveral && snapInterval > 0 ? snapInterval : undefined}
        snapToAlignment="start"
        disableIntervalMomentum
        scrollEnabled={hasSeveral}
        onMomentumScrollEnd={handleScrollEnd}
        contentContainerStyle={styles.scrollContent}
        testID="daily-recipes-carousel"
      >
        {recipes.map((recipe, index) => {
          const position = { current: index + 1, total };
          const isOpen = openIndex === index;

          return (
            <View
              key={`${recipe.title}-${index}`}
              style={[styles.card, cardWidth > 0 ? { width: cardWidth } : null]}
              testID="daily-recipe-card"
            >
              {/* Tocar no card abre o detalhe; "Iniciar blend" fica fora
                  desta área (botão dentro de botão confunde o leitor de tela). */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('home.dailyRecipes.openA11y', { ...position, name: recipe.title })}
                accessibilityHint={t('home.dailyRecipes.openA11yHint')}
                accessibilityState={{ expanded: isOpen }}
                onPress={() => setOpenIndex(index)}
                testID="daily-recipe-open"
              >
                {hasSeveral ? (
                  <Text style={styles.badge} accessibilityLabel={t('home.dailyRecipes.positionA11y', position)}>
                    {`${index + 1}/${total}`}
                  </Text>
                ) : null}

                <Text style={styles.recipeName} numberOfLines={2}>{recipe.title}</Text>

                <View style={styles.macroChips}>
                  <MacroChips
                    protein={recipe.macros.protein}
                    carbs={recipe.macros.carbs}
                    calories={recipe.macros.calories}
                  />
                </View>

                <Text style={styles.timeEstimate}>
                  {t('home.blendTime', { minutes: Math.round(recipe.prepTimeSeconds / SECONDS_PER_MINUTE) })}
                </Text>

                <View style={styles.seeRecipeRow}>
                  <Text style={styles.seeRecipeLabel}>{t('home.dailyRecipes.seeRecipe')}</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.brand.pulse} />
                </View>
              </Pressable>

              <View style={styles.footer}>
                <AuthButton
                  fullWidth={false}
                  onPress={() => onStartBlend(recipe)}
                  style={styles.ctaButton}
                  hitSlop={{ top: 4, bottom: 4 }}
                  testID="daily-recipe-start-blend"
                >
                  <Text style={styles.ctaLabel}>{t('home.startBlend')}</Text>
                </AuthButton>
              </View>
            </View>
          );
        })}
      </ScrollView>

      {hasSeveral ? (
        <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {recipes.map((recipe, index) => (
            <View
              key={`dot-${recipe.title}-${index}`}
              style={[styles.dot, index === activeIndex && styles.dotActive]}
              testID={index === activeIndex ? 'daily-recipes-dot-active' : 'daily-recipes-dot'}
            />
          ))}
        </View>
      ) : null}

      <DailyRecipeDetailSheet
        recipe={openRecipe}
        onClose={handleCloseDetail}
        onStartBlend={handleDetailStartBlend}
        onOpenPantry={handleDetailOpenPantry}
      />
    </View>
  );
}
