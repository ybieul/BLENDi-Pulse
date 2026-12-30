// apps/mobile/src/screens/DiaryScreen.tsx
// CP-N2.1 — Aba Diário (rota "Track", TrackMain): Dia | Progresso | Listas.
//
// • Sempre abre em Dia. `route.params.segment` (deep link do histórico,
//   "criar lista" da folha de favoritos, tutorial) abre outro segmento uma
//   vez e é limpo em seguida.
// • Progresso: CP-N4.1 (HistoryScreen); tocar num dia volta para o Dia nessa
//   data. No topo, o atalho para o Relatório semanal (Pro; quem é free vê o paywall da própria tela).
// • Listas: CP-N3.2 — índice (features/diet/components/ListsIndex.tsx):
//   Minha dieta, Meus alimentos, Refeições salvas e, logo abaixo, as listas
//   de compras de antes (lista + detalhe). Cada entrada abre uma rota da
//   pilha do Diário; voltar mantém o segmento Listas.
// • Apagar com Desfazer: o apagar pendente é confirmado quando o app vai
//   para o segundo plano ou a pessoa troca de aba.
// • CP-N2.3a: o segmento só volta para Dia ao TROCAR DE ABA. Abrir o
//   detalhe de uma lista, o Gerenciar stack, o Relatório ou o Upgrade (e
//   voltar) mantém o segmento — antes, qualquer perda de foco zerava.
// • CP-R1 — redesign: título grande do kit (ScreenTitle) e o segmentado único
//   do kit. O fundo (aurora) e o botão do Relatório ficam como estavam: são
//   também do Progresso (bloco 4), que esta rodada não mexe; o ícone do botão
//   só passou a vir do mapa único (o mesmo glifo).

import { useCallback, useEffect, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { NavigationProp, ParamListBase } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { borderRadius, fontSizes, fonts, fontWeights, oldestWritableDate, sizes, spacing, surface, type LocalDate } from '@blendi/shared';

import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { DiaryDayView } from '../components/diary/DiaryDayView';
import { DiarySegmentedControl } from '../components/diary/DiarySegmentedControl';
import { AppIcon } from '../components/surface/icons';
import { ScreenTitle } from '../components/surface/ScreenTitle';
import { bindDiaryUndoQueryClient, flushDiaryDeletions } from '../features/diary/diaryUndo';
import { ListsIndex } from '../features/diet/components/ListsIndex';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useToday } from '../hooks/useToday';
import type { DiarySegment, RootStackParamList, TrackStackScreenProps } from '../navigation/types';
import { useLeaveAppTab } from '../navigation/useLeaveAppTab';
import { trackEvent } from '../services/analytics.service';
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

  // CP-N4.1 — o pedido vale UMA vez: sem limpar, escolher outro segmento e
  // voltar ao Dia remontava a tela na data antiga em vez de hoje.
  const handleSegment = useCallback((next: DiarySegment) => {
    setDateRequest(null);
    setSegment(next);
  }, []);
  const handleOpenDay = useCallback(
    (date: LocalDate) => {
      trackEvent('progress_day_opened', { read_only: date < oldestWritableDate(today) });
      setDateRequest({ date });
      setSegment('day');
    },
    [today],
  );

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
    if (stack.routes[stack.index]?.name === 'TrackMain') handleSegment('day');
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
  // CP-N4.2 — convite do Progresso (Minha dieta sem refeições).
  const handleOpenDiet = useCallback(() => navigation.navigate('DietPlan'), [navigation]);
  // CP-N2.3: cadeado de copiar → paywall com a origem 'pro_feature'.
  const handleOpenPaywall = useCallback(
    () => openPaywall(navigation as unknown as NavigationProp<ParamListBase>, 'pro_feature'),
    [navigation],
  );
  const handleUnlockHistory = useCallback(
    () => openPaywall(navigation as unknown as NavigationProp<ParamListBase>, 'history_locked'),
    [navigation],
  );
  const handleWeeklyReport = useCallback(() => {
    navigation.getParent()?.getParent<NavigationProp<RootStackParamList>>()?.navigate('WeeklyReport');
  }, [navigation]);

  const styles = StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background.primary },
    header: {
      paddingTop: insets.top + surface.screen.topGap,
      paddingHorizontal: surface.screen.paddingX,
      gap: surface.screen.gap,
      paddingBottom: surface.screen.gap,
    },
    body: { flex: 1 },
    reportButton: {
      minHeight: sizes.control,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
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
      {/* CP-R9 (decisão 2) — fundo único do redesign atrás de Dia, Progresso e Listas. */}
      <ScreenGlow />
      <View style={styles.header}>
        <ScreenTitle title={t('track.title')} />
        <DiarySegmentedControl value={segment} onChange={handleSegment} />
      </View>

      <View style={styles.body}>
        {segment === 'day' ? (
          <DiaryDayView
            today={today}
            dateRequest={dateRequest}
            onManageStack={handleManageStack}
            onOpenPaywall={handleOpenPaywall}
            onUnlockHistory={handleUnlockHistory}
          />
        ) : null}
        {segment === 'progress' ? (
          <HistoryScreen
            onOpenDay={handleOpenDay}
            onUnlockHistory={handleUnlockHistory}
            onOpenDiet={handleOpenDiet}
            onManageStack={handleManageStack}
            header={
              <Pressable
                testID="diary-weekly-report"
                accessibilityRole="button"
                accessibilityLabel={t('diary.progress.weeklyReport')}
                accessibilityHint={t('diary.progress.weeklyReportHint')}
                onPress={handleWeeklyReport}
                style={styles.reportButton}
              >
                <AppIcon name="report" size={sizes.iconMd} color={colors.brand.pulse} />
                <View style={styles.reportTexts}>
                  <Text style={styles.reportTitle}>{t('diary.progress.weeklyReport')}</Text>
                  <Text style={styles.reportHint}>{t('diary.progress.weeklyReportHint')}</Text>
                </View>
                <AppIcon name="forward" size={sizes.iconMd} color={colors.text.secondary} />
              </Pressable>
            }
          />
        ) : null}
        {segment === 'lists' ? <ListsIndex navigation={navigation} /> : null}
      </View>
    </View>
  );
}
