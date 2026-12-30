// Card da receita do Pulse AI e do Pantry Scanner, os avisos marcados pelo
// backend e a prévia bloqueada (grátis depois do limite).
//
// CP-R2: visual do mockup — o copo do kit no topo (RecipeArt), título, macros
// em pílulas (MacroChips), ingredientes, "Como bater", os avisos em blocos
// internos do kit e "Fazer agora" + favoritar. Continuam TODOS os avisos de
// hoje (alergia em vermelho e lido como alerta, sugestão "Quero com X",
// aveia sem glúten, pedido ajustado ao copo, fora da dieta, item ou valor não
// atendido, sem álcool, água fora da foto), a lista de compras e o
// compartilhar (botões de ícone ao lado do favoritar). O botão "Salvar" em
// texto saiu: fazia o mesmo que o coração, que agora tem o rótulo "Salvar" e
// anuncia o estado. Lógica, favoritos otimistas e compartilhar iguais.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import type { PulseAiRecipe, PulseAiRecipePreview, RecipeTargetSuggestion, RecipeUnmetTarget } from '@blendi/shared';
import { borderRadius, fontWeights, fonts, sizes, spacing, surface } from '@blendi/shared';

import { useAddFavorite, useRemoveFavorite } from '../../hooks/useFavorites';
import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useAuthStore } from '../../store/auth.store';
import { useNetworkStore } from '../../store/network.store';
import { useResolvedTheme } from '../../hooks/useResolvedTheme';
import { generateAndShare } from '../../utils/shareCard.utils';
import { showToast } from '../../utils/toast.utils';
import { RecipeShareCard, type RecipeShareCardHandle, type ShareCardFormat } from '../shareCards/RecipeShareCard';
import { ShareFormatSheet } from '../shareCards/ShareFormatSheet';
import { AddToListSheet } from '../shoppingList/AddToListSheet';
import { MacroChips } from '../ui/MacroChips';
import { AI_CARD_RADIUS, AppIcon, CompactButton, IconButton, InlineNotice, Overline, PrimaryButton, RecipeArt, Tag } from '../surface';
import type { TranslationKey } from '../../locales/i18n';
import { countAllergens, formatAllergenList } from '../../utils/allergies.utils';

const HEART_SCALE_DEFAULT = 1;
const HEART_SCALE_ACTIVE = surface.recipeCard.heartScale;

// CP-B7: sugestão do Pantry (código do backend) → chave de tradução.
const UNMET_TARGET_SUGGESTION_KEYS: Record<RecipeTargetSuggestion, TranslationKey> = {
  whey_or_protein_powder: 'pulseAi.unmetTargetSuggestionItem.wheyOrProteinPowder',
  plant_protein_powder: 'pulseAi.unmetTargetSuggestionItem.plantProteinPowder',
  oats_or_banana: 'pulseAi.unmetTargetSuggestionItem.oatsOrBanana',
  peanut_butter: 'pulseAi.unmetTargetSuggestionItem.peanutButter',
  avocado_or_chia: 'pulseAi.unmetTargetSuggestionItem.avocadoOrChia',
  oats_or_peanut_butter: 'pulseAi.unmetTargetSuggestionItem.oatsOrPeanutButter',
};

/**
 * CP-B7: texto do valor pedido que a receita não atingiu — "Chegamos a 19,8 g
 * de proteína (você pediu 30 g)." e, no Pantry, "Adicionar whey ou proteína
 * em pó ajudaria." Os números vêm do backend; só a frase é do app.
 */
function useUnmetTargetText() {
  const { t } = useAppTranslation();
  const { formatDecimal } = useFormatNumbers();

  return (target: RecipeUnmetTarget): string => {
    const unit = t(target.nutrient === 'calories' ? 'common.units.kilocalories' : 'common.units.grams');
    const withUnit = (value: number) => `${formatDecimal(value)} ${unit}`;
    const asked = target.kind === 'range'
      ? t('pulseAi.unmetTargetAsked.range', {
          min: withUnit(target.requested),
          max: withUnit(target.requestedMax ?? target.requested),
        })
      : t(`pulseAi.unmetTargetAsked.${target.kind}`, { value: withUnit(target.requested) });
    const sentence = t(`pulseAi.unmetTarget.${target.nutrient}`, { delivered: withUnit(target.delivered), asked });
    const suggestionKey = target.suggestion ? UNMET_TARGET_SUGGESTION_KEYS[target.suggestion] : undefined;

    return suggestionKey
      ? `${sentence} ${t('pulseAi.unmetTargetSuggestion', { item: t(suggestionKey) })}`
      : sentence;
  };
}

export interface RecipeCardProps {
  recipe: PulseAiRecipe;
  isFavorited: boolean;
  favoriteId?: string;
  onStartBlend: () => void;
  isFromCache?: boolean;
  /**
   * CP-B6: "Quer com X?" — pede a receita de novo nomeando o alérgeno (cai
   * na confirmação). Ausente: a sugestão aparece sem o botão.
   */
  onAllergySuggestionPress?: (recipe: PulseAiRecipe) => void;
}

/**
 * CP-B2: o pedido da pessoa não coube no copo e a IA entregou a receita mais
 * próxima. Alerta explícito no topo do card, lido de uma vez pelo leitor de
 * tela (título + texto).
 */
export function RecipeCapacityNotice({ notice }: { notice: string }) {
  const { t } = useAppTranslation();
  const title = t('pulseAi.capacityNoticeTitle');
  return (
    <InlineNotice
      tone="warning"
      icon="warning"
      title={title}
      text={notice}
      accessibilityRole="alert"
      accessibilityLabel={`${title}. ${notice}`}
      testID="recipe-capacity-notice"
    />
  );
}

/**
 * CP-B5: aviso curto marcado pelo backend — ingrediente fora da dieta que a
 * pessoa pediu, ou versão sem álcool. Lido de uma vez pelo leitor de tela.
 */
export function RecipeRequestNotice({ text, testID }: { text: string; testID: string }) {
  return <InlineNotice tone="info" icon="info" text={text} accessibilityLabel={text} testID={testID} />;
}

/**
 * CP-B6: avisos de alergia marcados pelo backend. Mais forte que os outros
 * (vermelho, lido como alerta): "⚠️ Contém X, que você cadastrou como
 * alergia"; a sugestão do prato feito sem o alérgeno (com o botão "Quero
 * com X"); e "Use aveia certificada sem glúten".
 */
export function RecipeAllergyNotices({
  recipe,
  onSuggestionPress,
}: {
  recipe: PulseAiRecipe;
  onSuggestionPress?: (recipe: PulseAiRecipe) => void;
}) {
  const { t } = useAppTranslation();
  const overrideCount = countAllergens(recipe.allergyOverride);
  const suggestion = recipe.allergySuggestion;
  const suggestionItems = suggestion ? formatAllergenList({ common: suggestion.allergens, custom: [] }, t) : '';
  const overrideText = overrideCount > 0
    ? t('allergies.card.override', { count: overrideCount, items: formatAllergenList(recipe.allergyOverride, t) })
    : '';

  return (
    <>
      {overrideCount > 0 ? (
        <InlineNotice
          tone="danger"
          icon="warning"
          strong
          text={overrideText}
          accessibilityRole="alert"
          accessibilityLabel={overrideText}
          testID="recipe-allergy-override-notice"
        />
      ) : null}

      {suggestion ? (
        <InlineNotice
          tone="warning"
          icon="shield"
          text={t('allergies.card.suggestion', { dish: suggestion.dish, items: suggestionItems })}
          accessibilityRole="alert"
          testID="recipe-allergy-suggestion"
        >
          {onSuggestionPress ? (
            <View style={noticeStyles.action}>
              <CompactButton
                label={t('allergies.card.suggestionButton', { items: suggestionItems })}
                accessibilityHint={t('allergies.card.suggestionButtonA11yHint', { items: suggestionItems })}
                onPress={() => { onSuggestionPress(recipe); }}
                testID="recipe-allergy-suggestion-button"
              />
            </View>
          ) : null}
        </InlineNotice>
      ) : null}

      {recipe.glutenFreeOatsNotice ? (
        <RecipeRequestNotice testID="recipe-gluten-free-oats-notice" text={t('allergies.card.oats')} />
      ) : null}
    </>
  );
}

const noticeStyles = StyleSheet.create({
  action: { alignItems: 'flex-start', marginTop: spacing.md },
});

/** "Proteína whey isolada" → "proteína whey isolada" no meio da frase; siglas ficam. */
function toMidSentence(name: string): string {
  const trimmed = name.trim();
  const [first, second] = [trimmed.charAt(0), trimmed.charAt(1)];
  return second && second === second.toLowerCase() ? `${first.toLowerCase()}${trimmed.slice(1)}` : trimmed;
}

export function RecipeCard({
  recipe,
  isFavorited,
  favoriteId,
  onStartBlend,
  isFromCache = false,
  onAllergySuggestionPress,
}: RecipeCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const authUser = useAuthStore((state) => state.user);
  const isConnected = useNetworkStore((state) => state.isConnected);
  const favoriteScale = useRef(new Animated.Value(HEART_SCALE_DEFAULT)).current;
  const shareCardRef = useRef<RecipeShareCardHandle | null>(null);
  const addFavoriteMutation = useAddFavorite();
  const removeFavoriteMutation = useRemoveFavorite();
  const [optimisticIsFavorited, setOptimisticIsFavorited] = useState(isFavorited);
  const [optimisticFavoriteId, setOptimisticFavoriteId] = useState(favoriteId);
  const [isAddToListVisible, setIsAddToListVisible] = useState(false);
  const [isShareFormatVisible, setIsShareFormatVisible] = useState(false);
  const [pendingShareFormat, setPendingShareFormat] = useState<ShareCardFormat | null>(null);

  useEffect(() => {
    setOptimisticIsFavorited(isFavorited);
  }, [isFavorited]);

  useEffect(() => {
    setOptimisticFavoriteId(favoriteId);
  }, [favoriteId]);

  useEffect(() => {
    if (!pendingShareFormat) {
      return;
    }

    const timeoutId = setTimeout(() => {
      void (async () => {
        await generateAndShare(shareCardRef);
        setPendingShareFormat(null);
      })();
    }, surface.motion.recipeShareDelayMs);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [pendingShareFormat]);


  const substitutesText = recipe.tip?.trim();
  const capacityNotice = recipe.capacityNotice?.trim();
  const dietOverrideItems = (recipe.dietOverrideIngredients ?? [])
    .map(toMidSentence)
    .filter(Boolean);
  // CP-B7a: item pedido que a receita não conseguiu incluir (só o backend preenche).
  const missingRequestedItems = (recipe.missingRequestedIngredients ?? [])
    .map((item) => item.trim())
    .filter(Boolean);
  // CP-B7: valor pedido não atingido (só o backend preenche).
  const unmetTargetText = useUnmetTargetText();
  const unmetTargets = recipe.unmetTargets ?? [];
  const isFavoriteMutationPending = addFavoriteMutation.isPending || removeFavoriteMutation.isPending;
  const shoppingListIngredients = useMemo(
    () => recipe.ingredients.map((ingredient) => ({
      name: ingredient.name,
      quantity: ingredient.amount,
    })),
    [recipe.ingredients],
  );

  const handleFavoritePress = () => {
    if (isFavoriteMutationPending) {
      return;
    }

    if (!isConnected) {
      showToast(t('common.actionRequiresConnection'));
      return;
    }

    Animated.sequence([
      Animated.spring(favoriteScale, { toValue: HEART_SCALE_ACTIVE, ...surface.motion.heartSpringUp, useNativeDriver: true }),
      Animated.spring(favoriteScale, { toValue: HEART_SCALE_DEFAULT, ...surface.motion.heartSpringDown, useNativeDriver: true }),
    ]).start();

    if (!optimisticIsFavorited) {
      setOptimisticIsFavorited(true);

      addFavoriteMutation.mutate(recipe, {
        onSuccess: ({ favorite }) => {
          setOptimisticIsFavorited(true);
          setOptimisticFavoriteId(favorite.id);
        },
        onError: (error) => {
          setOptimisticIsFavorited(false);
          setOptimisticFavoriteId(undefined);
          showToast({ message: t(error.translationKey), tone: 'error' });
        },
      });

      return;
    }

    const nextFavoriteId = optimisticFavoriteId ?? favoriteId;

    if (!nextFavoriteId) {
      showToast({ message: t('recipes.favorites.toggle_error'), tone: 'error' });
      return;
    }

    setOptimisticIsFavorited(false);

    removeFavoriteMutation.mutate(nextFavoriteId, {
      onSuccess: () => {
        setOptimisticFavoriteId(undefined);
      },
      onError: (error) => {
        setOptimisticIsFavorited(true);
        setOptimisticFavoriteId(nextFavoriteId);
        showToast({ message: t(error.translationKey), tone: 'error' });
      },
    });
  };

  return (
    <View>
      <View style={[styles.card, AI_CARD_RADIUS, { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder }]} testID="pulse-ai-recipe-card">
        <RecipeArt size="md" />

        <View style={styles.body}>
          <RecipeAllergyNotices recipe={recipe} onSuggestionPress={onAllergySuggestionPress} />

          {capacityNotice ? <RecipeCapacityNotice notice={capacityNotice} /> : null}

          {dietOverrideItems.length > 0 ? (
            <RecipeRequestNotice
              testID="recipe-diet-override-notice"
              text={t('pulseAi.dietOverrideNotice', { items: dietOverrideItems.join(', ') })}
            />
          ) : null}

          {missingRequestedItems.length > 0 ? (
            <RecipeRequestNotice
              testID="recipe-missing-request-notice"
              text={t('pulseAi.missingRequestedNotice', { items: missingRequestedItems.join(', ') })}
            />
          ) : null}

          {unmetTargets.map((target) => (
            <RecipeRequestNotice
              key={`unmet-${target.nutrient}`}
              testID={`recipe-unmet-target-notice-${target.nutrient}`}
              text={unmetTargetText(target)}
            />
          ))}

          {recipe.alcoholFreeVersion ? (
            <RecipeRequestNotice testID="recipe-alcohol-free-notice" text={t('pulseAi.alcoholFreeNotice')} />
          ) : null}

          <View style={styles.badgeRow}>
            <Tag tone="accent">{t('navigation.pulseAI')}</Tag>
            {isFromCache ? (
              <View style={styles.cacheBadge}>
                <AppIcon name="flash" size={sizes.iconXs} color={palette.accentText} />
                <Text style={[styles.cacheLabel, { color: colors.text.secondary }]}>{t('pulseAi.fromCache')}</Text>
              </View>
            ) : null}
          </View>

          <Text style={[styles.title, { color: colors.text.primary }]}>{recipe.title}</Text>

          {/* Número + nome visível (Proteína, Carbo, Gordura, kcal; álcool > 0). */}
          <MacroChips
            protein={recipe.macros.protein}
            carbs={recipe.macros.carbs}
            fat={recipe.macros.fat}
            calories={recipe.macros.calories}
            alcoholGrams={recipe.alcoholGrams}
          />

          <View style={styles.section}>
            <Overline color={palette.textMuted}>{t('pulseAi.ingredients')}</Overline>
            {recipe.ingredients.map((ingredient) => (
              <View key={`${ingredient.name}-${ingredient.amount}`} style={styles.ingredientRow}>
                <View style={[styles.ingredientDot, { backgroundColor: palette.accentText }]} />
                <Text style={[styles.body14, styles.flex, { color: colors.text.primary }]}>{`${ingredient.amount} ${ingredient.name}`}</Text>
              </View>
            ))}

            {/* CP-B2 (Pantry): a receita usa água que não estava na foto. */}
            {recipe.usesWaterNotInPhoto ? (
              <View style={styles.waterNoteRow} testID="recipe-water-not-in-photo">
                <AppIcon name="water" size={sizes.iconXs} color={colors.text.secondary} />
                <Text style={[styles.caption, styles.flex, { color: colors.text.secondary }]}>{t('pulseAi.waterNotInPhoto')}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.section}>
            <Overline color={palette.textMuted}>{t('pulseAi.howToBlend')}</Overline>
            <Text style={[styles.body14, styles.italic, { color: colors.text.secondary }]}>{recipe.blendInstruction}</Text>
          </View>

          {recipe.hasSubstitutes && substitutesText ? (
            <InlineNotice tone="warning" icon="refresh" title={t('pulseAi.smartSubstitutes')} text={substitutesText} />
          ) : null}

          {!recipe.hasSubstitutes && substitutesText ? <InlineNotice tone="info" icon="info" text={substitutesText} /> : null}

          <View style={styles.footerRow}>
            <PrimaryButton label={t('home.startBlend')} onPress={onStartBlend} style={styles.flex} testID="recipe-start-blend" />
            <Animated.View style={{ transform: [{ scale: favoriteScale }] }}>
              <IconButton
                icon={optimisticIsFavorited ? 'heart' : 'heartOutline'}
                variant="outline"
                selected={optimisticIsFavorited}
                iconColor={optimisticIsFavorited ? palette.tones.red.fg : undefined}
                accessibilityLabel={t('common.actions.save')}
                onPress={handleFavoritePress}
                testID="recipe-favorite"
              />
            </Animated.View>
          </View>
          <View style={styles.secondaryRow}>
            <IconButton
              icon="cart"
              variant="ghost"
              accessibilityLabel={t('shoppingList.addToShoppingList')}
              onPress={() => setIsAddToListVisible(true)}
              testID="recipe-add-to-list"
            />
            <IconButton
              icon="share"
              variant="ghost"
              accessibilityLabel={t('share.shareRecipe')}
              onPress={() => setIsShareFormatVisible(true)}
              testID="recipe-share"
            />
          </View>
        </View>
      </View>

      <AddToListSheet
        ingredients={shoppingListIngredients}
        onClose={() => setIsAddToListVisible(false)}
        visible={isAddToListVisible}
      />

      <ShareFormatSheet
        onClose={() => setIsShareFormatVisible(false)}
        onSelect={setPendingShareFormat}
        visible={isShareFormatVisible}
      />

      {pendingShareFormat ? (
        <RecipeShareCard
          ref={shareCardRef}
          format={pendingShareFormat}
          recipe={recipe}
          user={{
            userId: authUser?.id,
            name: authUser?.name ?? '',
            hasProfilePhoto: authUser?.hasProfilePhoto ?? false,
            profilePhotoUpdatedAt: authUser?.profilePhotoUpdatedAt ?? null,
          }}
        />
      ) : null}
    </View>
  );
}

// Ponto do ingrediente centrado na primeira linha do texto.
const DOT_TOP = (surface.type.bodyLineHeight - spacing.sm) / 2;

const styles = StyleSheet.create({
  card: { borderWidth: sizes.hairline, overflow: 'hidden' },
  body: { padding: surface.card.padding, gap: surface.card.gap },
  flex: { flex: 1 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cacheBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  cacheLabel: { fontFamily: fonts.body, fontSize: surface.type.caption, fontWeight: fontWeights.regular },
  title: {
    fontFamily: fonts.display,
    fontSize: surface.type.sheetTitle,
    lineHeight: surface.type.sheetTitleLineHeight,
    letterSpacing: surface.type.sheetTitleLetterSpacing,
    fontWeight: fontWeights.bold,
  },
  section: { gap: spacing.md },
  ingredientRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  ingredientDot: { width: spacing.sm, height: spacing.sm, borderRadius: borderRadius.full, marginTop: DOT_TOP },
  body14: { fontFamily: fonts.body, fontSize: surface.type.body, lineHeight: surface.type.bodyLineHeight, fontWeight: fontWeights.regular },
  italic: { fontFamily: fonts.body, fontStyle: 'italic' },
  caption: { fontFamily: fonts.body, fontSize: surface.type.caption, lineHeight: surface.type.captionLineHeight },
  waterNoteRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  secondaryRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: -spacing.md },
});

// ─── Variante bloqueada (CP-1.1.4a — "Wow Moment Paywall") ───────────────────
// Prévia do usuário grátis depois do limite: 3 mensagens do dia no Pulse AI,
// 3 scans do ciclo no Pantry Scanner (CP-1.1.4b). O app só recebe os
// macros — nem o nome: a IA pode ser induzida a pôr a receita no título, então
// o card mostra um título genérico. No lugar de ingredientes e modo de preparo
// vão linhas falsas (sem texto nenhum) sob o desfoque. O card inteiro é um
// botão que abre os planos.

// Larguras das linhas falsas: placeholder genérico, nunca derivado da receita.
const LOCKED_PLACEHOLDER_SECTIONS = [
  ['92%', '78%', '85%', '64%'],
  ['96%', '88%', '52%'],
] as const;
const LOCKED_PLACEHOLDER_LINE_HEIGHT = surface.recipeCard.placeholderLine;
const LOCKED_BLUR_INTENSITY = surface.recipeCard.blurIntensity;

/** Recurso de origem da prévia; decide só os textos do card. */
export type LockedRecipeSource = 'pulse_ai' | 'pantry_scanner';

interface LockedRecipeTextKeys {
  badge: TranslationKey;
  genericTitle: TranslationKey;
  unlockCta: TranslationKey;
  a11yLabel: TranslationKey;
  expired: TranslationKey;
  expiredA11yLabel: TranslationKey;
}

const LOCKED_RECIPE_TEXT_KEYS = {
  pulse_ai: {
    badge: 'navigation.pulseAI',
    genericTitle: 'pulseAi.lockedPreview.genericTitle',
    unlockCta: 'pulseAi.lockedPreview.unlockCta',
    a11yLabel: 'pulseAi.lockedPreview.a11yLabel',
    expired: 'pulseAi.lockedPreview.expired',
    expiredA11yLabel: 'pulseAi.lockedPreview.expiredA11yLabel',
  },
  pantry_scanner: {
    badge: 'pantryScanner.lockedPreview.badge',
    genericTitle: 'pantryScanner.lockedPreview.genericTitle',
    unlockCta: 'pantryScanner.lockedPreview.unlockCta',
    a11yLabel: 'pantryScanner.lockedPreview.a11yLabel',
    expired: 'pantryScanner.lockedPreview.expired',
    expiredA11yLabel: 'pantryScanner.lockedPreview.expiredA11yLabel',
  },
} as const satisfies Record<LockedRecipeSource, LockedRecipeTextKeys>;

export interface LockedRecipeCardProps {
  preview: PulseAiRecipePreview;
  /** Prévia expirou antes do desbloqueio: card informativo, sem ação. */
  expired?: boolean;
  onPress: () => void;
  /** Padrão 'pulse_ai' (CP-1.1.4a). O Pantry Scanner passa 'pantry_scanner'. */
  source?: LockedRecipeSource;
}

export function LockedRecipeCard({
  preview,
  expired = false,
  onPress,
  source = 'pulse_ai',
}: LockedRecipeCardProps) {
  const colors = useColors();
  const palette = colors.surface;
  const resolvedTheme = useResolvedTheme();
  const { t } = useAppTranslation();
  const textKeys = LOCKED_RECIPE_TEXT_KEYS[source];

  const accessibilityLabel = expired
    ? t(textKeys.expiredA11yLabel)
    : t(textKeys.a11yLabel);

  return (
    <Pressable
      testID="locked-recipe-card"
      accessible
      accessibilityRole={expired ? 'text' : 'button'}
      accessibilityLabel={accessibilityLabel}
      disabled={expired}
      onPress={onPress}
      style={[lockedStyles.card, AI_CARD_RADIUS, { backgroundColor: colors.dataviz.card, borderColor: colors.dataviz.cardBorder }]}
    >
      <View style={lockedStyles.headerRow}>
        <Tag tone="accent">{t(textKeys.badge)}</Tag>
        <AppIcon name="lock" size={sizes.iconSm} color={palette.accentText} />
      </View>

      <Text style={[styles.title, { color: colors.text.primary }]}>{t(textKeys.genericTitle)}</Text>

      <MacroChips
        protein={preview.macros.protein}
        carbs={preview.macros.carbs}
        fat={preview.macros.fat}
        calories={preview.macros.calories}
      />

      <View style={lockedStyles.lockedArea}>
        {/* Linhas falsas: só Views, sem texto, escondidas do leitor de tela. */}
        <View
          testID="locked-recipe-placeholder"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {LOCKED_PLACEHOLDER_SECTIONS.map((lines, sectionIndex) => (
            <View
              key={sectionIndex}
              style={[lockedStyles.placeholderSection, sectionIndex > 0 ? lockedStyles.placeholderSectionGap : null]}
            >
              {lines.map((width, lineIndex) => (
                <View key={lineIndex} style={[lockedStyles.placeholderLine, { width, backgroundColor: palette.track }]} />
              ))}
            </View>
          ))}
        </View>

        {/* iOS: desfoque real. Android: o BlurView do expo-blur sem o método
            experimental só aplica uma tinta (não desfoca), e o método
            experimental pesa dentro de FlatList — então um véu com token do
            tema cumpre o mesmo papel. */}
        {Platform.OS === 'ios' ? (
          <BlurView intensity={LOCKED_BLUR_INTENSITY} tint={resolvedTheme} style={StyleSheet.absoluteFill} />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.sheet, opacity: surface.chat.inputDisabledOpacity }]} />
        )}

        <View style={[StyleSheet.absoluteFill, lockedStyles.lockOverlay]}>
          <View style={[lockedStyles.lockIconCircle, { backgroundColor: palette.accentBg }]}>
            <AppIcon name={expired ? 'time' : 'lock'} size={sizes.iconSm} color={palette.accentText} />
          </View>
          <Text style={[lockedStyles.ctaText, { color: colors.text.primary }]}>
            {expired ? t(textKeys.expired) : t(textKeys.unlockCta)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

const lockedStyles = StyleSheet.create({
  card: { borderWidth: sizes.hairline, overflow: 'hidden', padding: surface.card.padding, gap: surface.card.gap },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  lockedArea: { position: 'relative', borderRadius: surface.inner.radius, overflow: 'hidden' },
  placeholderSection: { gap: spacing.sm, paddingVertical: spacing.sm },
  placeholderSectionGap: { marginTop: spacing.lg },
  placeholderLine: { height: LOCKED_PLACEHOLDER_LINE_HEIGHT, borderRadius: LOCKED_PLACEHOLDER_LINE_HEIGHT / 2 },
  lockOverlay: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  lockIconCircle: {
    width: surface.recipeCard.lockCircle,
    height: surface.recipeCard.lockCircle,
    borderRadius: surface.recipeCard.lockCircle / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaText: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold, textAlign: 'center' },
});
