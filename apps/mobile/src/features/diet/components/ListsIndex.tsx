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
// CP-R9 (decisão 1) — as três entradas num grupo do kit (ListRow com quadrado
// de ícone, status embaixo e seta), como as linhas do Perfil. Mesmos
// testIDs, rótulos falados, dicas, âncora do tour e navegação.

import { StyleSheet, View } from 'react-native';
import { FREE_SAVED_MEALS, FREE_USER_FOODS, spacing, surface, type SurfaceToneKey } from '@blendi/shared';

import { useAppTranslation } from '../../../hooks/useAppTranslation';
import { useFormatNumbers } from '../../../hooks/useFormatNumbers';
import { useIsPro } from '../../../hooks/useIsPro';
import type { TrackStackParamList, TrackStackScreenProps } from '../../../navigation/types';
import { ShoppingListsScreen } from '../../../screens/ShoppingListsScreen';
import { IconSquare, ListGroup, ListRow, type AppIconName } from '../../../components/surface';
import { useDietFormat } from '../hooks/useDietFormat';
import { useDietPlan } from '../hooks/useDietPlan';
import { useSavedMealsCount } from '../hooks/useSavedMeals';
import { useUserFoodsCount } from '../hooks/useUserFoods';
import { TutorialAnchor } from '../../tutorial/TutorialAnchor';

type IndexRoute = Extract<keyof TrackStackParamList, 'DietPlan' | 'UserFoods' | 'SavedMeals'>;

interface Entry {
  route: IndexRoute;
  testID: string;
  icon: AppIconName;
  tone: SurfaceToneKey;
  title: string;
  status: string | null;
}

export function ListsIndex({ navigation }: { navigation: TrackStackScreenProps<'TrackMain'>['navigation'] }) {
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

  // Mesmos desenhos de antes (nutrition, restaurant, bookmark), agora pelo mapa.
  const entries: Entry[] = [
    { route: 'DietPlan', testID: 'lists-entry-diet', icon: 'topicDiet', tone: 'green', title: t('dietLists.myDiet'), status: dietStatus },
    {
      route: 'UserFoods',
      testID: 'lists-entry-user-foods',
      icon: 'dietMeal',
      tone: 'amber',
      title: t('dietLists.userFoods'),
      status: quota(userFoodsCount.data, FREE_USER_FOODS),
    },
    {
      route: 'SavedMeals',
      testID: 'lists-entry-saved-meals',
      icon: 'savedMeal',
      tone: 'blue',
      title: t('dietLists.savedMeals'),
      status: quota(savedMealsCount.data, FREE_SAVED_MEALS),
    },
  ];

  return (
    <View style={styles.root} testID="lists-index">
      <TutorialAnchor id="diet.listsEntries">
        <View style={styles.entries}>
          <ListGroup>
            {entries.map((entry, index) => (
              <ListRow
                key={entry.route}
                testID={entry.testID}
                detailTestID={`${entry.testID}-status`}
                title={entry.title}
                detail={entry.status ?? undefined}
                leading={<IconSquare icon={entry.icon} tone={entry.tone} size="md" />}
                chevron
                divider={index > 0}
                accessibilityLabel={entry.status ? t('dietLists.a11yLabel', { title: entry.title, status: entry.status }) : entry.title}
                accessibilityHint={t('dietLists.openHint', { title: entry.title })}
                onPress={() => navigation.navigate(entry.route)}
              />
            ))}
          </ListGroup>
        </View>
      </TutorialAnchor>
      {/* 4ª entrada: Listas de compras (a tela de antes, com título "Listas de compras" e "+"). */}
      <View style={styles.shopping}>
        <ShoppingListsScreen navigation={navigation} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  entries: { paddingHorizontal: surface.screen.paddingX, paddingTop: spacing.sm },
  shopping: { flex: 1 },
});
