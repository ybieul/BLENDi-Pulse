// apps/mobile/src/screens/HomeScreen.tsx
// Tela principal do BLENDi Pulse — exibida após onboarding.
//
// ── Arquitetura de dados ──────────────────────────────────────────────────────
//   1. userProfile → GET /users/me (staleTime: USER_PROFILE_TTL = 15 min)
//   2. nutritionDay → GET /nutrition/day de HOJE (CP-N2.2: a mesma query do
//      Diário; calorias, macros e água, com a meta do dia)
//   3. dailyMissions → GET /daily-missions
//
// Só o perfil segura a tela inteira (skeletons + fade de 300 ms). Os anéis
// têm o próprio carregando/erro: na virada da meia-noite, ou se o dia
// falhar, o resto da Home continua na tela.
//
// ── Estrutura de layout (ScrollView) — CP-R1, redesign ────────────────────────
// Respiro lateral surface.screen.paddingX e surface.screen.homeGap entre os
// blocos, nesta ordem (a de antes): saudação + nível + avatar/selo; ações
// rápidas (+ fila parada); card do dia (hero); aviso da meta; Hoje na dieta;
// streak com a semana; missões; Quick Start (sangra à direita); receitas do
// dia (carrossel com recuo próprio, sangra dos dois lados); geladeira.

import { usePostOnboardingIntent } from '../features/onboarding/usePostOnboardingIntent';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  calculateLevel,
  getDisplayFirstName,
  spacing,
  surface,
  DAILY_MISSIONS_PER_DAY,
} from '@blendi/shared';
import { api } from '../config/api';
import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import { LevelDetailSheet } from '../components/gamification/LevelDetailSheet';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useFormatNumbers } from '../hooks/useFormatNumbers';
import { useAuthStore } from '../store/auth.store';
import { useGamificationStore } from '../store/gamification.store';
import { usePulseAIStore } from '../store/pulseAi.store';
import { HydrationServiceError } from '../services/hydration.service';
import { logWaterOrQueue } from '../utils/offlineSubmit.utils';
import { PendingQueueNotice } from '../components/queue/PendingQueueNotice';
import type { AppTabScreenProps } from '../navigation/types';
import { pantryScannerRoute, pulseAiChatRoute } from '../navigation/pulseAiRoutes';
import { QUICK_WATER_GLASS_ML, type DietaryPreference, type PulseAiRecipe, type UserAllergies, type UserProfile } from '@blendi/shared';
import type { TranslationKey } from '../locales/i18n';
import { visibleTotals, visibleWaterTotal } from '../features/diary/diaryDay.utils';
import { useHiddenDiaryKeys } from '../features/diary/diaryUndo';
import { useNutritionDay } from '../hooks/useNutritionDay';
import { useToday } from '../hooks/useToday';
import { invalidateAfterDiaryChange } from '../utils/diaryInvalidation.utils';
import { createHydrationSubmissionIds } from '../utils/hydrationSubmission.utils';
import { showToast } from '../utils/toast.utils';
import { readProfileAllergies } from '../utils/allergies.utils';

import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { SectionHeader } from '../components/surface/ScreenTitle';
import { SurfaceCard } from '../components/surface/SurfaceCard';
import { getInitials } from '../utils/initials.utils';
import { ProfileSkeleton, RecipeCardSkeleton, SkeletonLoader } from '../components/ui';
import { GoalRingsSection } from '../components/home/GoalRingsSection';
import { GoalRingsPlaceholder } from '../components/home/GoalRingsPlaceholder';
import { QuickActionTrigger } from '../components/home/QuickActionTrigger';
import { StreakBadge } from '../components/home/StreakBadge';
import { QuickProtocolCards } from '../components/home/QuickProtocolCards';
import type { QuickProtocol } from '../components/home/QuickProtocolCards';
import { DailyRecipeCard } from '../components/home/DailyRecipeCard';
import { PantryFridgeCard } from '../components/home/PantryFridgeCard';
import { usePantryScanStatus } from '../hooks/usePantryScanStatus';
import { getRootNavigation } from '../navigation/navigationAncestors';
import { HomeGreetingHeader, LEVEL_PROGRESS_BAR_WIDTH } from '../components/home/HomeGreetingHeader';
import { MissionCard } from '../components/missions/MissionCard';
import { getDailyMissions } from '../services/dailyMission.service';
import { useTodayDayTypeName } from '../features/diet/today/useTodayDayTypeName';
import { TodayCard } from '../features/diet/today/TodayCard';
import { TargetNoticeBanner } from '../features/targets/components/TargetNoticeBanner';
import { TutorialAnchor } from '../features/tutorial/TutorialAnchor';
import { useTutorialScrollRef } from '../features/tutorial/useTutorialScrollRef';

// ─── Constants ────────────────────────────────────────────────────────────────

const { motion } = surface;

// ─── Response types ───────────────────────────────────────────────────────────

/** A resposta traz os códigos como texto (schema tolerante); aqui, com os tipos do app. */
type HomeUserProfile = Omit<UserProfile, 'allergies' | 'dietaryPreferences'> & {
  allergies?: UserAllergies;
  dietaryPreferences?: DietaryPreference[];
};

interface UserProfileResponse {
  success: true;
  data: {
    user: HomeUserProfile;
  };
}

async function fetchUserProfile(): Promise<UserProfileResponse> {
  const response = await api.get<UserProfileResponse>('/users/me');
  return response.data;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Determina a chave de saudação baseada na hora local do dispositivo.
 * Usa new Date().getHours() que retorna horas no timezone do dispositivo —
 * consistente com o timezone lido por useDateFormat via Intl.
 */
type DayPeriod = 'morning' | 'afternoon' | 'evening';

function getDayPeriod(): DayPeriod {
  const hour = new Date().getHours();
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/** Hoje já tem registro elegível para o streak (comida, blend, água ou suplemento). */
function hasActivity(day: { logs: readonly unknown[]; hydration: { totalMl: number }; supplements: { taken: number } } | undefined): boolean {
  if (!day) return false;
  return day.logs.length > 0 || day.hydration.totalMl > 0 || day.supplements.taken > 0;
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export function HomeScreen({ navigation }: AppTabScreenProps<'Home'>) {
  // CP-N3.4 — "Cadastrar minha dieta agora" do fim do onboarding.
  usePostOnboardingIntent(navigation);
  const colors = useColors();

  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const queryClient = useQueryClient();
  const authUser = useAuthStore((state) => state.user);
  const setGamificationTotalXP = useGamificationStore((state) => state.setTotalXP);
  const totalXP = useGamificationStore((state) => state.totalXP);
  const setPendingProtocol = usePulseAIStore((state) => state.setPendingProtocol);
  // CP-C2: o tutorial rola até as âncoras fora da área visível.
  const tutorialScrollRef = useTutorialScrollRef('Home');

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showLevelDetail, setShowLevelDetail] = useState(false);
  const levelInfo = useMemo(() => calculateLevel(totalXP), [totalXP]);
  const initialLevelProgressWidth = useRef(levelInfo.progress * LEVEL_PROGRESS_BAR_WIDTH).current;
  const levelProgressWidth = useRef(new Animated.Value(initialLevelProgressWidth)).current;

  // ── Queries ───────────────────────────────────────────────────────────────

  const { data: missionsData, isLoading: isLoadingMissions, refetch: refetchMissions } = useQuery({
    queryKey: QUERY_KEYS.dailyMissions,
    queryFn: getDailyMissions,
    staleTime: CACHE_CONFIG.DAILY_MISSIONS_TTL,
  });

  const { data: profileResponse, isLoading: isLoadingProfile, refetch: refetchProfile } =
    useQuery<UserProfileResponse, Error, UserProfileResponse, typeof QUERY_KEYS.userProfile>({
      queryKey: QUERY_KEYS.userProfile,
      queryFn: fetchUserProfile,
      staleTime: CACHE_CONFIG.USER_PROFILE_TTL,
    });

  // CP-N2.2: o dia de hoje vira sozinho à meia-noite (useToday muda a chave).
  const today = useToday();
  const { data: day, dataUpdatedAt: dayUpdatedAt, isError: isDayError, refetch: refetchDay } = useNutritionDay(today);
  // CP-R1 — "Seu dia · Treino": o mesmo dia da dieta do card "Hoje" (sem consulta nova).
  const todayDayTypeName = useTodayDayTypeName();
  // Item sendo apagado no Diário (janela do Desfazer) já sai da soma aqui também.
  const hiddenDiaryKeys = useHiddenDiaryKeys();

  const isLoading = isLoadingProfile;

  // ── Fade in quando dados chegam ───────────────────────────────────────────

  useEffect(() => {
    if (!isLoading) {
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: motion.fadeMs,
        useNativeDriver: true,
      }).start();
    }
  }, [isLoading, fadeAnim]);

  useEffect(() => {
    const animation = Animated.timing(levelProgressWidth, {
      toValue: levelInfo.progress * LEVEL_PROGRESS_BAR_WIDTH,
      duration: motion.levelBarMs,
      easing: Easing.out(Easing.quad),
      useNativeDriver: false,
    });

    animation.start();

    return () => {
      animation.stop();
    };
  }, [levelInfo.progress, levelProgressWidth]);

  useEffect(() => {
    const fetchedTotalXP = profileResponse?.data.user.totalXP;

    if (typeof fetchedTotalXP !== 'number') {
      return;
    }

    setGamificationTotalXP(fetchedTotalXP);
  }, [profileResponse?.data.user.totalXP, setGamificationTotalXP]);

  // ── Dados derivados ───────────────────────────────────────────────────────

  const profile = profileResponse?.data.user;

  // Só o primeiro nome (firstName; sem ele, a primeira palavra do name —
  // contas antigas). O nome completo não cabe ao lado do nível e do badge.
  const displayFirstName = getDisplayFirstName(profile ?? authUser ?? {});
  const period = getDayPeriod();
  const greeting = t(`home.greeting_${period}`, { name: displayFirstName });
  const initials = getInitials(profile?.name ?? authUser?.name ?? displayFirstName);

  // Pro se o modelo for ProPlus ou Steel; Free se for Lite ou indefinido
  const isPro = profile?.isPro ?? authUser?.isPro ?? false;
  // CP-D2: scans restantes do Pantry (card da geladeira); null = sem contador.
  const { remaining: pantryScansRemaining } = usePantryScanStatus();

  // Filtro da receita do dia (CP-1.1.9). A tela de metas atualiza o usuário
  // local e invalida a query do perfil ao salvar a dieta: a Home re-renderiza
  // com a dieta nova sem reiniciar o app.
  const dietaryPreferences = profile?.dietaryPreferences ?? authUser?.dietaryPreferences ?? [];
  const blendiModel = profile?.blendiModel ?? authUser?.blendiModel ?? 'Lite';
  // CP-B6: receita com alérgeno cadastrado não aparece (mesmo mecanismo da dieta).
  const allergies = readProfileAllergies(profile ?? authUser);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleLogWater = useCallback(async () => {
    const ids = createHydrationSubmissionIds();
    try {
      // CP-N2.3: sem internet (ou servidor fora) o copo vai para a fila.
      const outcome = await logWaterOrQueue(QUICK_WATER_GLASS_ML, ids);
      if (outcome.status === 'queued') {
        showToast(t('register.queued'));
        return;
      }
    } catch (error) {
      // Antes a falha sumia calada depois da animação de "+1 copo".
      const key = error instanceof HydrationServiceError ? error.translationKey : 'errors.network.server';
      showToast({ message: t(key as TranslationKey), tone: 'error' });
      return;
    }
    await invalidateAfterDiaryChange(queryClient, [ids.localDate], 'water');
  }, [queryClient, t]);

  const handleRefresh = useCallback(async () => {
    if (isRefreshing) {
      return;
    }

    setIsRefreshing(true);

    try {
      await Promise.allSettled([
        refetchProfile(),
        refetchDay(),
        refetchMissions(),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, refetchDay, refetchMissions, refetchProfile]);

  const handleProtocolSelect = useCallback(
    (protocol: QuickProtocol) => {
      setPendingProtocol(protocol.prompt);
      navigation.navigate('PulseAI', pulseAiChatRoute());
    },
    [navigation, setPendingProtocol],
  );

  const handleStartBlend = useCallback((recipe: PulseAiRecipe) => {
    navigation.navigate('Blend', { recipe });
  }, [navigation]);

  // Nenhuma receita fixa compatível com a dieta: leva à Pulse AI com o pedido
  // já preenchido (mesmo caminho dos Quick Protocols).
  const handleAskPulseAiForRecipe = useCallback(
    (prompt: string) => {
      setPendingProtocol(prompt);
      navigation.navigate('PulseAI', pulseAiChatRoute());
    },
    [navigation, setPendingProtocol],
  );

  // CP-D2: a aba do Pantry no Pulse AI, com a origem para o screen_viewed.
  const handleOpenPantryFromCard = useCallback(() => {
    navigation.navigate('PulseAI', pantryScannerRoute('home_card'));
  }, [navigation]);

  const handleOpenPantryFromRecipe = useCallback(() => {
    navigation.navigate('PulseAI', pantryScannerRoute('daily_recipe'));
  }, [navigation]);

  // CP-N2.3: o link só aparece sem scans no ciclo (limite do grátis).
  const handleUpgradeFromPantryCard = useCallback(() => {
    getRootNavigation(navigation)?.navigate('Upgrade', { trigger: 'quota_exhausted' });
  }, [navigation]);

  // ── Render ────────────────────────────────────────────────────────────────

  const missionsRight = missionsData
    ? missionsData.completedCount > 0
      ? t('home.missionsCount', { done: missionsData.completedCount, total: DAILY_MISSIONS_PER_DAY })
      : t('home.xpAvailable', { xp: missionsData.xpAvailable })
    : undefined;

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]}>
      {/* CP-R1: brilho estático no topo (o mesmo do Progresso) no lugar da aurora animada */}
      <ScreenGlow />

      <ScrollView
        ref={tutorialScrollRef}
        removeClippedSubviews={true}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              void handleRefresh();
            }}
            tintColor={colors.brand.pulse}
          />
        }
        contentContainerStyle={[styles.content, { paddingTop: insets.top + surface.screen.topGap }]}
      >
        {isLoading ? (
          // ── Estado de carregamento ──────────────────────────────────────
          <View style={styles.skeletonContainer}>
            <ProfileSkeleton />
            <RecipeCardSkeleton />
            <RecipeCardSkeleton />
          </View>
        ) : (
          // ── Estado de conteúdo com fade in ─────────────────────────────
          <Animated.View style={[styles.stack, { opacity: fadeAnim }]}>

            {/* ── Saudação (primeiro nome) + nível + avatar e selo do plano ─ */}
            <TutorialAnchor id="home.header">
              <HomeGreetingHeader
                greetingLine={t(`home.greetingShort.${period}`)}
                name={displayFirstName}
                greetingA11y={greeting}
                level={levelInfo.level}
                xpLabel={t('home.xpTotal', { xp: formatCount(totalXP) })}
                levelProgressWidth={levelProgressWidth}
                initials={initials}
                isPro={isPro}
                onLevelPress={() => {
                  setShowLevelDetail(true);
                }}
              />
            </TutorialAnchor>

            {/* ── Ações rápidas + fila parada (some quando não há nada) ───── */}
            <View style={styles.group}>
              <QuickActionTrigger onLogWater={handleLogWater} />
              <PendingQueueNotice testID="home-queue-notice" />
            </View>

            {/* ── Card do dia (hero) ─────────────────────────────────────── */}
            <TutorialAnchor id="home.goals">
              {day ? (
                <GoalRingsSection
                  totals={visibleTotals(day, hiddenDiaryKeys)}
                  targets={day.targets}
                  hydrationCurrent={visibleWaterTotal(day, hiddenDiaryKeys)}
                  hydrationTarget={day.hydration.targetMl}
                  dataUpdatedAt={dayUpdatedAt}
                  // CP-N3.4 (B6): meta batida é a do servidor (piso). Com algo
                  // escondido pelo Desfazer, o hit é de outro total: sem festa.
                  calorieGoalHit={visibleTotals(day, hiddenDiaryKeys).calories === day.totals.calories ? day.calorieGoal.hit : false}
                  dayTypeName={todayDayTypeName}
                />
              ) : (
                <GoalRingsPlaceholder isError={isDayError} onRetry={() => void refetchDay()} />
              )}
            </TutorialAnchor>

            {/* ── CP-N3.4: aviso único "dieta desativada → meta calculada" ── */}
            <TargetNoticeBanner notice={profile?.targetNotice} />

            {/* ── CP-N3.3: card "Hoje" (dieta, só metas ou convite); reserva a
                altura enquanto carrega (M16). CP-N3.5: âncora do tutorial ── */}
            <TutorialAnchor id="diet.todayCard">
              <TodayCard />
            </TutorialAnchor>

            {/* ── Streak com a semana ────────────────────────────────────── */}
            <TutorialAnchor id="home.streak">
              <StreakBadge streakDays={profile?.streakDays ?? 0} todayActive={hasActivity(day)} today={today} />
            </TutorialAnchor>

            {/* ── Missões de hoje ────────────────────────────────────────── */}
            <TutorialAnchor id="home.missions">
              <SurfaceCard style={styles.missions}>
                <SectionHeader title={t('home.dailyMissions')} right={missionsRight} />
                {isLoadingMissions ? (
                  <View style={styles.missionsList}>
                    <SkeletonLoader variant="card" style={styles.missionSkeleton} />
                    <SkeletonLoader variant="card" style={styles.missionSkeleton} />
                    <SkeletonLoader variant="card" style={styles.missionSkeleton} />
                  </View>
                ) : missionsData ? (
                  <View style={styles.missionsList}>
                    {missionsData.missions.map((mission) => (
                      <MissionCard key={mission.missionId} mission={mission} />
                    ))}
                  </View>
                ) : null}
              </SurfaceCard>
            </TutorialAnchor>

            {/* ── Quick Start (sangra à direita) ─────────────────────────── */}
            <View style={styles.group}>
              <SectionHeader title={t('home.quickStart')} />
              <TutorialAnchor id="home.protocols" style={styles.bleedRight}>
                <QuickProtocolCards onProtocolSelect={handleProtocolSelect} />
              </TutorialAnchor>
            </View>

            {/* ── Receitas do dia (carrossel com recuo próprio, sangra) ──── */}
            {/* CP-D2: âncora nova (não home.dailyRecipe): o roteiro vem do
                servidor também para o app antigo, que pularia a etapa nova
                em vez de mostrá-la sobre o card antigo de uma receita. */}
            <TutorialAnchor id="home.dailyRecipes" style={styles.bleed}>
              <DailyRecipeCard
                goal={profile?.goal ?? 'Wellness'}
                dietaryPreferences={dietaryPreferences}
                allergies={allergies}
                blendiModel={blendiModel}
                onStartBlend={handleStartBlend}
                onAskPulseAi={handleAskPulseAiForRecipe}
                onOpenPantry={handleOpenPantryFromRecipe}
              />
            </TutorialAnchor>

            {/* ── CP-D2: "O que tem na sua geladeira?" logo depois das receitas ─ */}
            <TutorialAnchor id="home.pantryCard">
              <PantryFridgeCard
                isPro={isPro}
                scansRemaining={pantryScansRemaining}
                onOpenPantry={handleOpenPantryFromCard}
                onUpgrade={handleUpgradeFromPantryCard}
              />
            </TutorialAnchor>

          </Animated.View>
        )}
      </ScrollView>

      <LevelDetailSheet visible={showLevelDetail} onClose={() => setShowLevelDetail(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: {
    paddingHorizontal: surface.screen.paddingX,
    paddingBottom: surface.screen.bottomGap,
  },
  stack: { gap: surface.screen.homeGap },
  group: { gap: spacing.lg },
  skeletonContainer: { gap: spacing['2xl'] },
  missions: { gap: spacing.xl },
  missionsList: { gap: spacing.md },
  missionSkeleton: { minHeight: surface.ring.missionSize + surface.inner.padding * 2 },
  bleedRight: { marginRight: -surface.screen.paddingX },
  bleed: { marginHorizontal: -surface.screen.paddingX },
});
