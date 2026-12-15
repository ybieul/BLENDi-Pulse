// apps/mobile/src/screens/DiaryScreen.tsx
// CP-N2.1 — Aba Diário (rota "Track", TrackMain): Dia | Progresso | Listas.
//
// • Sempre abre em Dia. `route.params.segment` (deep link do histórico,
//   "criar lista" da folha de favoritos, tutorial) abre outro segmento uma
//   vez e é limpo em seguida.
// • Progresso: o Histórico de antes (sem redesenho, N4.1) + atalho para o
//   Relatório semanal (Pro; quem é free vê o paywall da própria tela).
// • Listas: as listas de compras de antes (lista + detalhe). "Meus
//   alimentos", refeições salvas e dieta entram aqui no bloco 3.
// • Apagar com Desfazer: o apagar pendente é confirmado quando o app vai
//   para o segundo plano ou a tela do Diário sai de foco.

import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, type NavigationProp, type ParamListBase } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, spacing } from '@blendi/shared';

import { AuroraBackground } from '../components/ui/AuroraBackground';
import { DiaryDayView } from '../components/diary/DiaryDayView';
import { DiarySegmentedControl } from '../components/diary/DiarySegmentedControl';
import { bindDiaryUndoQueryClient, flushDiaryDeletions } from '../features/diary/diaryUndo';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useToday } from '../hooks/useToday';
import type { DiarySegment, RootStackParamList, TrackStackScreenProps } from '../navigation/types';
import { openPaywall } from '../utils/paywall.utils';
import { HistoryScreen } from './HistoryScreen';
import { ShoppingListsScreen } from './ShoppingListsScreen';

export function DiaryScreen({ navigation, route }: TrackStackScreenProps<'TrackMain'>) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const queryClient = useQueryClient();
  const today = useToday();
  const [segment, setSegment] = useState<DiarySegment>('day');

  useEffect(() => {
    bindDiaryUndoQueryClient(queryClient);
  }, [queryClient]);

  // Segmento pedido de fora: aplica uma vez e limpa o parâmetro.
  const requestedSegment = route.params?.segment;
  useEffect(() => {
    if (!requestedSegment) return;
    setSegment(requestedSegment);
    navigation.setParams({ segment: undefined });
  }, [navigation, requestedSegment]);

  // Saindo da aba: confirma o apagar pendente e volta ao segmento Dia.
  // CP-N2.2: a releitura forçada ao focar saiu — quem muda o dia (Home, Blend,
  // registro rápido, fila offline, metas) agora invalida a query do dia.
  useFocusEffect(
    useCallback(() => {
      return () => {
        void flushDiaryDeletions();
        setSegment('day');
      };
    }, []),
  );

  useEffect(() => {
    // CP-N2.3 (achado #9): só 'background'. No iOS, 'inactive' é também
    // puxar a Central de Controle, a de Notificações ou um alerta do sistema
    // por cima — confirmava o apagar e encurtava o Desfazer sem o app sair.
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'background') void flushDiaryDeletions();
    });
    return () => {
      subscription.remove();
      void flushDiaryDeletions();
    };
  }, []);

  const handleManageStack = useCallback(() => navigation.navigate('ManageStack'), [navigation]);
  // CP-N2.3: cadeado de copiar → paywall com a origem 'pro_feature'.
  const handleOpenPaywall = useCallback(
    () => openPaywall(navigation as unknown as NavigationProp<ParamListBase>, 'pro_feature'),
    [navigation],
  );
  const handleWeeklyReport = useCallback(() => {
    navigation.getParent()?.getParent<NavigationProp<RootStackParamList>>()?.navigate('WeeklyReport');
  }, [navigation]);

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    header: { paddingTop: insets.top + spacing.xl, paddingHorizontal: spacing.xl, gap: spacing.lg, paddingBottom: spacing.lg },
    title: { color: colors.text.primary, fontFamily: fonts.display, fontSize: 24, fontWeight: fontWeights.bold },
    body: { flex: 1 },
    reportButton: {
      marginHorizontal: spacing.xl,
      minHeight: 52,
      borderRadius: borderRadius.lg,
      borderWidth: 1,
      borderColor: colors.overlay.plum[12],
      backgroundColor: colors.overlay.plum[5],
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
      paddingHorizontal: spacing.xl,
    },
    reportTexts: { flex: 1 },
    reportTitle: { color: colors.text.primary, fontFamily: fonts.body, fontSize: fontSizes.md, fontWeight: fontWeights.medium },
    reportHint: { color: colors.text.secondary, fontFamily: fonts.body, fontSize: fontSizes.xs },
  });

  return (
    <View style={styles.root}>
      <AuroraBackground intensity="reduced" />
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {t('track.title')}
        </Text>
        <DiarySegmentedControl value={segment} onChange={setSegment} />
      </View>

      <View style={styles.body}>
        {segment === 'day' ? <DiaryDayView today={today} onManageStack={handleManageStack} onOpenPaywall={handleOpenPaywall} /> : null}
        {segment === 'progress' ? (
          <HistoryScreen
            header={
              <Pressable
                testID="diary-weekly-report"
                accessibilityRole="button"
                accessibilityLabel={t('diary.progress.weeklyReport')}
                accessibilityHint={t('diary.progress.weeklyReportHint')}
                onPress={handleWeeklyReport}
                style={styles.reportButton}
              >
                <Ionicons name="document-text-outline" size={20} color={colors.brand.pulse} />
                <View style={styles.reportTexts}>
                  <Text style={styles.reportTitle}>{t('diary.progress.weeklyReport')}</Text>
                  <Text style={styles.reportHint}>{t('diary.progress.weeklyReportHint')}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.text.secondary} />
              </Pressable>
            }
          />
        ) : null}
        {segment === 'lists' ? <ShoppingListsScreen navigation={navigation} /> : null}
      </View>
    </View>
  );
}
