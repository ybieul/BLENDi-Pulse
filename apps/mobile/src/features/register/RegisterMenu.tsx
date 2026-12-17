// CP-N2.2 — Opções do Painel "+ Registrar": só o que já existe, todas do mesmo
// tamanho e sem destaque, nesta ordem.
//
// CP-N3.3 (Tarefa 6) — ordem: Refeição da dieta, Registro rápido, Meus
// alimentos, Refeições salvas, Água, Blend.
// • "Refeição da dieta" é a PRÓXIMA pendente de hoje (hora · nome · opção ·
//   kcal) e só aparece quando há uma (useRegisterDietMeal explica quando
//   não: sem dieta, só metas, todas marcadas, carregando).
// • Medidas pelos tokens do tema (o teste-guarda da dieta cobre este arquivo).
// • Título e subtítulo em UMA linha (textLines.single, reticências): as opções
//   têm sempre a mesma altura, mesmo com o nome longo de uma refeição; o
//   leitor de tela lê o texto inteiro (accessibilityLabel).
//
// Próximas opções entram NESTA lista, junto com a função pronta (nada de "em
// breve"): bloco 5 — foto do prato e descrever com IA.

import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  QUICK_WATER_GLASS_ML,
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
  textLines,
  type LocalDate,
} from '@blendi/shared';

import { useAppTranslation } from '../../hooks/useAppTranslation';
import { useColors } from '../../hooks/useColors';
import { useUnits } from '../../hooks/useUnits';
import { useAuthStore } from '../../store/auth.store';
import { getBlendShakeText } from '../../utils/blenderOwnership.utils';
import type { DietDayMealView } from '../diet/marking/dietDayView';
import { useRegisterDietMeal } from '../diet/register/useRegisterDietMeal';

export type RegisterOptionId = 'dietMeal' | 'quick' | 'userFood' | 'savedMeal' | 'water' | 'blend';

interface RegisterOption {
  id: RegisterOptionId;
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  subtitle: string;
  /** Rótulo do leitor de tela (padrão: "título. subtítulo"). */
  a11y?: string;
  onPress: () => void;
}

export interface RegisterMenuProps {
  /** Dia da folha (a próxima refeição da dieta é a desse dia). */
  localDate: LocalDate;
  onSelectDietMeal: (view: DietDayMealView) => void;
  onSelectQuick: () => void;
  onSelectUserFood: () => void;
  onSelectSavedMeal: () => void;
  onSelectWater: () => void;
  onSelectBlend: () => void;
}

export function RegisterMenu({
  localDate,
  onSelectDietMeal,
  onSelectQuick,
  onSelectUserFood,
  onSelectSavedMeal,
  onSelectWater,
  onSelectBlend,
}: RegisterMenuProps) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const { displayVolume } = useUnits();
  const user = useAuthStore(state => state.user);
  const dietMeal = useRegisterDietMeal(localDate);

  const shake = getBlendShakeText(user);
  const dietTitle = t('register.dietMeal.title');
  const options: RegisterOption[] = [
    ...(dietMeal
      ? [
          {
            id: 'dietMeal' as const,
            icon: 'restaurant-outline' as const,
            title: dietTitle,
            subtitle: dietMeal.subtitle,
            a11y: t('diet.a11y.twoSentences', { first: dietTitle, second: dietMeal.a11y }),
            onPress: () => onSelectDietMeal(dietMeal.view),
          },
        ]
      : []),
    {
      id: 'quick',
      icon: 'create-outline',
      title: t('register.quick.title'),
      subtitle: t('register.quick.subtitle'),
      onPress: onSelectQuick,
    },
    {
      id: 'userFood',
      icon: 'nutrition-outline',
      title: t('userFoods.title'),
      subtitle: t('register.userFood.subtitle'),
      onPress: onSelectUserFood,
    },
    {
      id: 'savedMeal',
      icon: 'bookmark-outline',
      title: t('savedMeals.title'),
      subtitle: t('register.savedMeal.subtitle'),
      onPress: onSelectSavedMeal,
    },
    {
      id: 'water',
      icon: 'water-outline',
      title: t('register.water.title'),
      subtitle: t('register.water.subtitle', { glass: displayVolume(QUICK_WATER_GLASS_ML) }),
      onPress: onSelectWater,
    },
    {
      id: 'blend',
      icon: 'flash-outline',
      title: t('register.blend.title'),
      subtitle: shake.key === 'register.blend.generic' ? t(shake.key) : t(shake.key, { model: t(shake.modelKey) }),
      onPress: onSelectBlend,
    },
  ];

  const styles = StyleSheet.create({
    list: { gap: spacing.lg },
    row: {
      minHeight: sizes.control + spacing['3xl'],
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xl,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[5],
    },
    texts: { flex: 1, gap: spacing.xs },
    title: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.bold,
    },
    subtitle: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
  });

  return (
    <View style={styles.list}>
      {options.map(option => (
        <Pressable
          key={option.id}
          testID={`register-option-${option.id}`}
          accessibilityRole="button"
          accessibilityLabel={option.a11y ?? `${option.title}. ${option.subtitle}`}
          onPress={option.onPress}
          style={styles.row}
        >
          <Ionicons name={option.icon} size={sizes.iconLg} color={colors.brand.pulse} />
          <View style={styles.texts}>
            <Text style={styles.title} numberOfLines={textLines.single} ellipsizeMode="tail">
              {option.title}
            </Text>
            {/* Uma linha: as 6 opções ficam do mesmo tamanho; o texto inteiro está no rótulo falado. */}
            <Text style={styles.subtitle} numberOfLines={textLines.single} ellipsizeMode="tail" testID={`register-subtitle-${option.id}`}>
              {option.subtitle}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={sizes.iconMd} color={colors.text.secondary} />
        </Pressable>
      ))}
    </View>
  );
}
