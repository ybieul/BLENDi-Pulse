// CP-N2.2 — Opções do Painel "+ Registrar": só o que já existe.
//
// CP-N3.3 (Tarefa 6) — ordem: Refeição da dieta, Registro rápido, Meus
// alimentos, Refeições salvas, Água, Blend.
// • "Refeição da dieta" é a PRÓXIMA pendente de hoje (hora · nome · opção ·
//   kcal) e só aparece quando há uma (useRegisterDietMeal explica quando
//   não: sem dieta, só metas, todas marcadas, carregando).
// • Título e subtítulo em UMA linha (textLines.single, reticências): o leitor
//   de tela lê o texto inteiro (accessibilityLabel).
//
// CP-R1 — redesign (mockup Registrar): a refeição da dieta num cartão de
// destaque (degradê) em cima; as outras em grade de 2 colunas com o ícone num
// quadrado de cor; por último "Copiar de outro dia" tracejado (o MESMO
// seletor e a MESMA cópia do Diário — quem decide é a folha; cadeado no
// grátis). Meus alimentos / Refeições salvas mostram a cota do grátis
// ("12 de 50", a mesma conta das Listas) quando a contagem já chegou.
// Medidas, cores e textos pelos tokens e pelo i18n.
//
// Próximas opções entram NESTA lista, junto com a função pronta (nada de "em
// breve"): bloco 5 — foto do prato e descrever com IA.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  QUICK_WATER_GLASS_ML,
  fonts,
  fontWeights,
  sizes,
  spacing,
  surface,
  textLines,
  type LocalDate,
  type SurfaceToneKey,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useFormatNumbers } from '../../hooks/useFormatNumbers';
import { useUnits } from '../../hooks/useUnits';
import { useAuthStore } from '../../store/auth.store';
import { getBlendShakeText } from '../../utils/blenderOwnership.utils';
import { AppIcon, type AppIconName } from '../../components/surface/icons';
import { IconSquare } from '../../components/surface/IconSquare';
import {
  useSavedMealsQuotaGate,
  useUserFoodsQuotaGate,
  type DietQuotaGate,
} from '../diet/hooks/useDietQuotaGate';
import type { DietDayMealView } from '../diet/marking/dietDayView';
import { useRegisterDietMeal } from '../diet/register/useRegisterDietMeal';

export type RegisterOptionId = 'dietMeal' | 'quick' | 'userFood' | 'savedMeal' | 'water' | 'blend';

interface RegisterOption {
  id: Exclude<RegisterOptionId, 'dietMeal'>;
  icon: AppIconName;
  tone: SurfaceToneKey;
  title: string;
  subtitle: string;
  onPress: () => void;
}

export interface RegisterMenuProps {
  /** Dia da folha (a próxima refeição da dieta é a desse dia). */
  localDate: LocalDate;
  /** CP-R1 — grátis: "Copiar de outro dia" com cadeado (abre o paywall). */
  copyLocked: boolean;
  onSelectDietMeal: (view: DietDayMealView) => void;
  onSelectQuick: () => void;
  onSelectUserFood: () => void;
  onSelectSavedMeal: () => void;
  onSelectWater: () => void;
  onSelectBlend: () => void;
  onSelectCopy: () => void;
}

const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };
const COLUMNS = 2;

/** Em pares, para a grade de 2 colunas sem largura em porcentagem. */
function inRows<T>(items: T[]): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += COLUMNS)
    rows.push(items.slice(index, index + COLUMNS));
  return rows;
}

export function RegisterMenu({
  localDate,
  copyLocked,
  onSelectDietMeal,
  onSelectQuick,
  onSelectUserFood,
  onSelectSavedMeal,
  onSelectWater,
  onSelectBlend,
  onSelectCopy,
}: RegisterMenuProps) {
  const colors = useColors();
  const palette = colors.surface;
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const { displayVolume } = useUnits();
  const user = useAuthStore(state => state.user);
  const dietMeal = useRegisterDietMeal(localDate);
  const userFoodsGate = useUserFoodsQuotaGate();
  const savedMealsGate = useSavedMealsQuotaGate();

  // Cota do grátis (mesmo texto das Listas); sem contagem ou no Pro, o texto de sempre.
  const quotaOr = (gate: DietQuotaGate, fallback: string) =>
    gate.isPro || gate.used === undefined
      ? fallback
      : t('dietLists.quotaFree', { used: formatCount(gate.used), max: formatCount(gate.max) });

  const shake = getBlendShakeText(user);
  const dietTitle = t('register.dietMeal.title');
  const options: RegisterOption[] = [
    {
      id: 'quick',
      icon: 'quickLog',
      tone: 'blue',
      title: t('register.quick.title'),
      subtitle: t('register.quick.subtitle'),
      onPress: onSelectQuick,
    },
    {
      id: 'userFood',
      icon: 'userFood',
      tone: 'amber',
      title: t('userFoods.title'),
      subtitle: quotaOr(userFoodsGate, t('register.userFood.subtitle')),
      onPress: onSelectUserFood,
    },
    {
      id: 'savedMeal',
      icon: 'savedMeal',
      tone: 'green',
      title: t('savedMeals.title'),
      subtitle: quotaOr(savedMealsGate, t('register.savedMeal.subtitle')),
      onPress: onSelectSavedMeal,
    },
    {
      id: 'water',
      icon: 'water',
      tone: 'water',
      title: t('register.water.title'),
      subtitle: t('register.water.subtitle', { glass: displayVolume(QUICK_WATER_GLASS_ML) }),
      onPress: onSelectWater,
    },
    {
      id: 'blend',
      icon: 'blend',
      tone: 'pink',
      title: t('register.blend.title'),
      subtitle:
        shake.key === 'register.blend.generic'
          ? t(shake.key)
          : t(shake.key, { model: t(shake.modelKey) }),
      onPress: onSelectBlend,
    },
  ];

  const copyTitle = t('register.copy.title');
  const copyA11y = [t('register.copy.a11y'), copyLocked ? t('copy.proLocked') : null]
    .filter(Boolean)
    .join('. ');

  const renderTile = (option: RegisterOption) => (
    <Pressable
      key={option.id}
      testID={`register-option-${option.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${option.title}. ${option.subtitle}`}
      onPress={option.onPress}
      style={({ pressed }) => [
        styles.tile,
        { backgroundColor: palette.sheetTile, borderColor: palette.sheetTileBorder },
        pressed && styles.pressed,
      ]}
    >
      <IconSquare icon={option.icon} tone={option.tone} size="lg" />
      <View style={styles.tileTexts}>
        <Text
          style={[styles.title, { color: colors.text.primary }]}
          numberOfLines={textLines.single}
          ellipsizeMode="tail"
        >
          {option.title}
        </Text>
        {/* Até 2 linhas (mockup); na mesma fileira as opções ficam da mesma altura. O texto inteiro está no rótulo falado. */}
        <Text
          style={[styles.subtitle, { color: palette.textMuted }]}
          numberOfLines={textLines.double}
          ellipsizeMode="tail"
          testID={`register-subtitle-${option.id}`}
        >
          {option.subtitle}
        </Text>
      </View>
    </Pressable>
  );

  const copyTile = (
    <Pressable
      key="copy"
      testID="register-copy-day"
      accessibilityRole="button"
      accessibilityLabel={copyA11y}
      onPress={onSelectCopy}
      style={({ pressed }) => [
        styles.tile,
        styles.copyTile,
        { borderColor: palette.dashed },
        pressed && styles.pressed,
      ]}
    >
      <AppIcon
        name={copyLocked ? 'lock' : 'copy'}
        size={sizes.iconMd}
        color={palette.textMuted}
        testID="register-copy-icon"
      />
      <Text
        style={[styles.copyText, { color: palette.textMuted }]}
        numberOfLines={textLines.double}
      >
        {copyTitle}
      </Text>
    </Pressable>
  );

  const tiles = [...options.map(renderTile), copyTile];

  return (
    <View style={styles.list}>
      {dietMeal ? (
        <Pressable
          testID="register-option-dietMeal"
          accessibilityRole="button"
          accessibilityLabel={t('diet.a11y.twoSentences', {
            first: dietTitle,
            second: dietMeal.a11y,
          })}
          onPress={() => onSelectDietMeal(dietMeal.view)}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <LinearGradient
            colors={palette.dietHighlight.colors}
            locations={palette.dietHighlight.locations}
            start={GRADIENT_START}
            end={GRADIENT_END}
            style={styles.highlight}
          >
            <IconSquare
              icon="check"
              colors={{ bg: palette.onPrimarySquare, fg: palette.primaryText }}
              size="hero"
            />
            <View style={styles.texts}>
              <Text
                style={[styles.highlightTitle, { color: palette.primaryText }]}
                numberOfLines={textLines.single}
                ellipsizeMode="tail"
              >
                {dietTitle}
              </Text>
              <Text
                style={[styles.subtitle, { color: palette.onPrimaryTextSecondary }]}
                numberOfLines={textLines.double}
                ellipsizeMode="tail"
                testID="register-subtitle-dietMeal"
              >
                {dietMeal.subtitle}
              </Text>
            </View>
            <AppIcon name="forward" size={sizes.iconMd} color={palette.primaryText} />
          </LinearGradient>
        </Pressable>
      ) : null}

      {inRows(tiles).map((row, index) => (
        <View key={index} style={styles.row}>
          {row}
          {row.length < COLUMNS ? <View style={styles.spacer} /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: surface.card.gap },
  row: { flexDirection: 'row', gap: surface.card.gap },
  tile: {
    flex: 1,
    minHeight: surface.register.optionMinHeight,
    justifyContent: 'space-between',
    gap: spacing.lg,
    padding: surface.register.optionPadding,
    borderRadius: surface.register.optionRadius,
    borderWidth: surface.stroke.hairline,
  },
  spacer: { flex: 1 },
  copyTile: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderWidth: surface.stroke.dashed,
    borderStyle: 'dashed',
  },
  copyText: {
    textAlign: 'center',
    fontFamily: fonts.body,
    fontSize: surface.type.body,
    fontWeight: fontWeights.bold,
  },
  pressed: { transform: [{ scale: surface.motion.pressScale }] },
  texts: { flex: 1, minWidth: 0, gap: spacing.xs },
  tileTexts: { minWidth: 0, gap: spacing.xs },
  title: { fontFamily: fonts.body, fontSize: surface.type.body, fontWeight: fontWeights.bold },
  subtitle: { fontFamily: fonts.body, fontSize: surface.type.caption },
  highlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xl,
    padding: surface.card.padding,
    borderRadius: surface.card.radius,
  },
  highlightTitle: {
    fontFamily: fonts.display,
    fontSize: surface.type.sectionTitle,
    fontWeight: fontWeights.bold,
  },
});
