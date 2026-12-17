// apps/mobile/src/screens/DiaryScreen.tsx
// CP-N2.1 — Aba Diário (rota "Track", TrackMain): Dia | Progresso | Listas.
//
// • Sempre abre em Dia. `route.params.segment` (deep link do histórico,
//   "criar lista" da folha de favoritos, tutorial) abre outro segmento uma
//   vez e é limpo em seguida.
// • Progresso: o Histórico de antes (sem redesenho, N4.1) + atalho para o
//   Relatório semanal (Pro; quem é free vê o paywall da própria tela).
// • Listas: CP-N3.2 — índice (features/diet/components/ListsIndex.tsx):
//   Minha dieta, Meus alimentos, Refeições salvas e, logo abaixo, as listas
//   de compras de antes (lista + detalhe). Cada entrada abre uma rota da
//   pilha do Diário; voltar mantém o segmento Listas.
// • Apagar com Desfazer: o apagar pendente é confirmado quando o app vai
//   para o segundo plano ou a pessoa troca de aba.
// • CP-N2.3a: o segmento só volta para Dia ao TROCAR DE ABA. Abrir o
//   detalhe de uma lista, o Gerenciar stack, o Relatório ou o Upgrade (e
//   voltar) mantém o segmento — antes, qualquer perda de foco zerava.

import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, fontSizes, fonts, fontWeights, spacing, type LocalDate } from '@blendi/shared';

import { AuroraBackground } from '../components/ui/AuroraBackground';
import { DiaryDayView } from '../components/diary/DiaryDayView';
import { DiarySegmentedControl } from '../components/diary/DiarySegmentedControl';
import { bindDiaryUndoQueryClient, flushDiaryDeletions } from '../features/diary/diaryUndo';
import { ListsIndex } from '../features/diet/components/ListsIndex';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useToday } from '../hooks/useToday';
import type { DiarySegment, RootStackParamList, TrackStackScreenProps } from '../navigation/types';
import { useLeaveAppTab } from '../navigation/useLeaveAppTab';
import { openPaywall } from '../utils/paywall.utils';
import { HistoryScreen } from './HistoryScreen';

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

  // CP-N3.3 — dia pedido de fora ("Ver todas" do card "Hoje"): abre o Dia
  // nessa data uma vez e limpa o parâmetro.
  const requestedDate = route.params?.date;
  const [dateRequest, setDateRequest] = useState<{ date: LocalDate } | null>(null);
  useEffect(() => {
    if (!requestedDate) return;
    setSegment('day');
    setDateRequest({ date: requestedDate });
    navigation.setParams({ date: undefined });
  }, [navigation, requestedDate]);

  // Saindo da ABA (para Home, Pulse AI, Blend, Eu): confirma o apagar
  // pendente e volta ao segmento Dia. CP-N2.3a: só a troca de aba conta (ver
  // useLeaveAppTab) — telas da pilha do Diário e telas por cima, não.
  // Abrir uma delas mantém a janela do Desfazer: o toast é global e o relógio
  // de 5 s continua (diaryUndo.ts); confirmar ali só encurtaria o Desfazer.
  // Se a pessoa sai da aba com o detalhe de uma lista aberto, o segmento
  // fica: na volta ela vê o detalhe (a pilha da aba é mantida) e, ao fechar,
  // a lista de onde veio.
  useLeaveAppTab(navigation, 'Track', () => {
    void flushDiaryDeletions();
    const stack = navigation.getState();
    if (stack.routes[stack.index]?.name === 'TrackMain') setSegment('day');
  });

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
        {segment === 'day' ? <DiaryDayView today={today} dateRequest={dateRequest} onManageStack={handleManageStack} onOpenPaywall={handleOpenPaywall} /> : null}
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
        {segment === 'lists' ? <ListsIndex navigation={navigation} /> : null}
      </View>
    </View>
  );
}
