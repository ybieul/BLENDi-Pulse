// apps/mobile/src/features/diet/components/ListsIndex.tsx
// CP-N3.2 (Tarefa 1) — O segmento Listas do Diário vira índice:
//   • Minha dieta      — "Cadastre sua dieta" ou "Ativa desde dd/mm"
//   • Meus alimentos   — "N de FREE_USER_FOODS" no grátis; só "N" no Pro
//   • Refeições salvas — "N de FREE_SAVED_MEALS" no grátis; só "N" no Pro
//   • Listas de compras — o que já existia (ShoppingListsScreen, com título
//     e "+"), logo abaixo das três entradas. Escolha menos disruptiva: as
//     listas continuam a um toque (sem rota nova), o "criar lista" da folha de
//     favoritos (segment: 'lists') e o tutorial seguem iguais.
// As entradas abrem rotas da pilha do Diário: voltar mantém o segmento
// Listas (useLeaveAppTab, CP-N2.3a). Status lidos do cache persistido (abre
// offline); sem dado ainda, a entrada aparece sem o status.
// "Pesos das medidas" (tela global de porções) entra aqui no bloco 5.

import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  FREE_SAVED_MEALS,
  FREE_USER_FOODS,
  borderRadius,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
} from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useColors } from '../../../hooks/useColors';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useIsPro } from '../../../hooks/useIsPro';
import type { TrackStackParamList, TrackStackScreenProps } from '../../../navigation/types';
import { ShoppingListsScreen } from '../../../screens/ShoppingListsScreen';
import { useDietFormat } from '../hooks/useDietFormat';
import { useDietPlan } from '../hooks/useDietPlan';
import { useSavedMealsCount } from '../hooks/useSavedMeals';
import { useUserFoodsCount } from '../hooks/useUserFoods';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';

type IndexRoute = Extract<keyof TrackStackParamList, 'DietPlan' | 'UserFoods' | 'SavedMeals'>;

interface Entry {
  route: IndexRoute;
  testID: string;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  status: string | null;
}

export function ListsIndex({ navigation }: { navigation: TrackStackScreenProps<'TrackMain'>['navigation'] }) {
  const colors = useColors();
  const { t } = useAppTranslation();
  const isPro = useIsPro();
  const { formatCount } = useFormatNumbers();
  const { formatActiveFrom } = useDietFormat();
  const dietPlan = useDietPlan();
  const userFoodsCount = useUserFoodsCount();
  const savedMealsCount = useSavedMealsCount();

  const quota = (count: number | undefined, max: number): string | null => {
    if (count === undefined) return null;
    return isPro
      ? t('dietLists.quotaPro', { used: formatCount(count) })
      : t('dietLists.quotaFree', { used: formatCount(count), max: formatCount(max) });
  };

  const dietStatus =
    dietPlan.data === undefined
      ? null
      : dietPlan.data === null
        ? t('dietLists.myDietEmpty')
        : t('dietLists.myDietActiveSince', { date: formatActiveFrom(dietPlan.data.activeFrom) });

  const entries: Entry[] = [
    { route: 'DietPlan', testID: 'lists-entry-diet', icon: 'nutrition-outline', title: t('dietLists.myDiet'), status: dietStatus },
    {
      route: 'UserFoods',
      testID: 'lists-entry-user-foods',
      icon: 'restaurant-outline',
      title: t('dietLists.userFoods'),
      status: quota(userFoodsCount.data, FREE_USER_FOODS),
    },
    {
      route: 'SavedMeals',
      testID: 'lists-entry-saved-meals',
      icon: 'bookmark-outline',
      title: t('dietLists.savedMeals'),
      status: quota(savedMealsCount.data, FREE_SAVED_MEALS),
    },
  ];

  const styles = StyleSheet.create({
    root: { flex: 1 },
    entries: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, gap: spacing.md },
    entry: {
      minHeight: sizes.control,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingHorizontal: spacing.xl,
      paddingVertical: spacing.lg,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.plum[10],
      backgroundColor: colors.overlay.plum[7],
    },
    texts: { flex: 1, gap: spacing.xs },
    title: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.bold },
    status: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.sm },
    shopping: { flex: 1 },
  });

  return (
    <View style={styles.root} testID="lists-index">
      <TutorialAnchor id="diet.listsEntries">
      <View style={styles.entries}>
        {entries.map(entry => (
          <Pressable
            key={entry.route}
            testID={entry.testID}
            accessibilityRole="button"
            accessibilityLabel={entry.status ? t('dietLists.a11yLabel', { title: entry.title, status: entry.status }) : entry.title}
            accessibilityHint={t('dietLists.openHint', { title: entry.title })}
            onPress={() => navigation.navigate(entry.route)}
            style={styles.entry}
          >
            <Ionicons name={entry.icon} size={sizes.iconLg} color={colors.brand.pulse} />
            <View style={styles.texts}>
              <Text style={styles.title}>{entry.title}</Text>
              {entry.status ? (
                <Text style={styles.status} testID={`${entry.testID}-status`}>
                  {entry.status}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={sizes.iconMd} color={colors.text.secondary} />
          </Pressable>
        ))}
      </View>
      </TutorialAnchor>
      {/* 4ª entrada: Listas de compras (a tela de antes, com título "Listas de compras" e "+"). */}
      <View style={styles.shopping}>
        <ShoppingListsScreen navigation={navigation} />
      </View>
    </View>
  );
}
