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
// ── Estrutura de layout (ScrollView) ─────────────────────────────────────────
//   safe area top + 16  →  HomeGreetingHeader (px 24): saudação | nível + badge
//   20                  →  QuickActionTrigger (px 24)
//   24                  →  GoalRingsSection (px 24)
//   24                  →  StreakBadge (px 24)
//   20                  →  título "Quick Start" (px 24)
//   12                  →  QuickProtocolCards (pl 24, sangra à direita)
//   24                  →  DailyRecipeCard (carrossel, CP-D2; padding próprio)
//   20                  →  PantryFridgeCard (px 24, CP-D2)
//   8

import { usePostOnboardingIntent } from '../features/onboarding/usePostOnboardingIntent';
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import {
  calculateLevel,
  getDisplayFirstName,
  fonts,
  fontWeights,
  spacing,
  DAILY_MISSIONS_PER_DAY,
} from '@blendi/shared';
import { api } from '../config/api';
import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import { LevelDetailSheet } from '../components/gamification/LevelDetailSheet';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useDateFormat } from '../hooks/useDateFormat';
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

import { AuroraBackground } from '../components/ui/AuroraBackground';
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
import { TodayCard } from '../features/diet/today/TodayCard';
import { TargetNoticeBanner } from '../features/targets/components/TargetNoticeBanner';
import { TutorialAnchor } from '../features/tutorial/TutorialAnchor';
import { useTutorialScrollRef } from '../features/tutorial/useTutorialScrollRef';

// ─── Constants ────────────────────────────────────────────────────────────────

const FADE_DURATION = 300;

type IoniconName = ComponentProps<typeof Ionicons>['name'];

const MISSION_ICON_MAP: Record<string, IoniconName> = {
  makeBlend: 'nutrition-outline',
  makeBlendFromFavorite: 'heart-outline',
  favoriteRecipe: 'heart-outline',
  hitProteinGoal: 'barbell-outline',
  hitCalorieGoal: 'flame-outline',
  hitHydrationGoal: 'water-outline',
  completeSuppStack: 'checkmark-circle-outline',
};
const DEFAULT_MISSION_ICON: IoniconName = 'trophy-outline';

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
function getGreetingKey(): 'home.greeting_morning' | 'home.greeting_afternoon' | 'home.greeting_evening' {
  const hour = new Date().getHours();
  if (hour < 12) return 'home.greeting_morning';
  if (hour < 18) return 'home.greeting_afternoon';
  return 'home.greeting_evening';
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export function HomeScreen({ navigation }: AppTabScreenProps<'Home'>) {
  // CP-N3.4 — "Cadastrar minha dieta agora" do fim do onboarding.
  usePostOnboardingIntent(navigation);
  const colors = useColors();

  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation();
  const { formatDate } = useDateFormat();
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
  // Item sendo apagado no Diário (janela do Desfazer) já sai da soma aqui também.
  const hiddenDiaryKeys = useHiddenDiaryKeys();

  const isLoading = isLoadingProfile;

  // ── Fade in quando dados chegam ───────────────────────────────────────────

  useEffect(() => {
    if (!isLoading) {
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: FADE_DURATION,
        useNativeDriver: true,
      }).start();
    }
  }, [isLoading, fadeAnim]);

  useEffect(() => {
    const animation = Animated.timing(levelProgressWidth, {
      toValue: levelInfo.progress * LEVEL_PROGRESS_BAR_WIDTH,
      duration: 400,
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
  const greeting = t(getGreetingKey(), { name: displayFirstName });
  const formattedDate = formatDate(new Date());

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
      showToast(t(key as TranslationKey));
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

  const styles = StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background.primary,
    },
    content: {
      paddingBottom: 24,
    },

    // ── Skeleton ────────────────────────────────────────────────────────────────
    skeletonContainer: {
      paddingHorizontal: 24,
    },
    skeletonHeader: {
      marginBottom: 20,
    },
    skeletonSpacer: {
      height: 20,
    },

    // ── Section title ────────────────────────────────────────────────────────────
    sectionTitle: {
      paddingHorizontal: 24,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: 16,
      fontWeight: fontWeights.bold,
    },

    // ── Layout helpers ──────────────────────────────────────────────────────────
    rowPad: {
      paddingHorizontal: 24,
    },
    // Mesmo recuo do rowPad, como margem: para cards com fundo/borda que vêm
    // de fora. Padding no próprio card vira espaço interno e o card encosta
    // na tela; margem num invólucro alinha com os outros cards (geladeira) e,
    // se o card não aparece (null), o invólucro fica com altura zero.
    rowInset: {
      marginHorizontal: 24,
    },
    protocolsWrapper: {
      paddingLeft: 24,
    },

    // ── Spacers ──────────────────────────────────────────────────────────────────
    spacer8: { height: 8 },
    spacer12: { height: 12 },
    spacer20: { height: 20 },
    spacer24: { height: 24 },

    // ── Missions ─────────────────────────────────────────────────────────────────
    missionsHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: 12,
    },
    missionsHeaderTitle: {
      flex: 1,
      marginLeft: 8,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: 14,
      fontWeight: fontWeights.medium,
    },
    missionsHeaderBadge: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: 11,
      fontWeight: fontWeights.bold,
    },
    missionsRow: {
      flexDirection: 'row',
      gap: 8,
    },
    queueNotice: { marginTop: 12 },
    // CP-N3.3 — card "Hoje": o mesmo respiro de antes entre os anéis e a sequência.
    todayCard: { marginTop: spacing['3xl'] },
    missionCardSkeleton: {
      flex: 1,
      height: 80,
    },
  });

  return (
    <View style={styles.root}>
      {/* Aurora cobre toda a tela via absoluteFillObject interno */}
      <AuroraBackground intensity="reduced" />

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
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 16 },
        ]}
      >
        {isLoading ? (
          // ── Estado de carregamento ──────────────────────────────────────
          <View style={styles.skeletonContainer}>
            <View style={styles.skeletonHeader}>
              <ProfileSkeleton />
            </View>
            <RecipeCardSkeleton />
            <View style={styles.skeletonSpacer} />
            <RecipeCardSkeleton />
          </View>
        ) : (
          // ── Estado de conteúdo com fade in 300 ms ──────────────────────
          <Animated.View style={{ opacity: fadeAnim }}>

            {/* ── Saudação (primeiro nome) + nível + badge de plano ────────── */}
            <TutorialAnchor id="home.header">
              <HomeGreetingHeader
                greeting={greeting}
                formattedDate={formattedDate}
                level={levelInfo.level}
                levelProgressWidth={levelProgressWidth}
                isPro={isPro}
                onLevelPress={() => {
                  setShowLevelDetail(true);
                }}
              />
            </TutorialAnchor>

            <View style={styles.spacer20} />

            {/* ── Quick Actions ──────────────────────────────────────────── */}
            <View style={styles.rowPad}>
              <QuickActionTrigger onLogWater={handleLogWater} />
            </View>

            {/* ── CP-N2.3: fila parada (some quando não há nada a enviar) ── */}
            <View style={[styles.rowPad, styles.queueNotice]}>
              <PendingQueueNotice testID="home-queue-notice" />
            </View>

            <View style={styles.spacer24} />

            {/* ── Goal Rings ─────────────────────────────────────────────── */}
            <TutorialAnchor id="home.rings" style={styles.rowPad}>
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
                />
              ) : (
                <GoalRingsPlaceholder isError={isDayError} onRetry={() => void refetchDay()} />
              )}
            </TutorialAnchor>

            {/* ── CP-N3.4: aviso único "dieta desativada → meta calculada" ── */}
            <View style={styles.rowInset}>
              <TargetNoticeBanner notice={profile?.targetNotice} style={styles.todayCard} />
            </View>

            {/* ── CP-N3.3: card "Hoje" (dieta, só metas ou convite); reserva a
                altura enquanto carrega (M16). CP-N3.5: âncora do tutorial
                (etapa só com dieta: tocar marca, segurar abre a folha) ──── */}
            <TutorialAnchor id="diet.todayCard" style={styles.rowInset}>
              <TodayCard style={styles.todayCard} />
            </TutorialAnchor>

            <View style={styles.spacer24} />

            {/* ── Streak Badge ───────────────────────────────────────────── */}
            <TutorialAnchor id="home.streak" style={styles.rowPad}>
              <StreakBadge streakDays={profile?.streakDays ?? 0} />
            </TutorialAnchor>

            <View style={styles.spacer20} />

            {/* ── Daily Missions ──────────────────────────────────────────── */}
            <TutorialAnchor id="home.missions" style={styles.rowPad}>
              <View style={styles.missionsHeader}>
                <Ionicons name="trophy-outline" size={18} color={colors.brand.pulse} />
                <Text style={styles.missionsHeaderTitle}>{t('home.dailyMissions')}</Text>
                {missionsData ? (
                  <Text style={styles.missionsHeaderBadge}>
                    {missionsData.completedCount > 0
                      ? `${missionsData.completedCount}/${DAILY_MISSIONS_PER_DAY}`
                      : t('home.xpAvailable', { xp: missionsData.xpAvailable })}
                  </Text>
                ) : null}
              </View>

              {isLoadingMissions ? (
                <View style={styles.missionsRow}>
                  <SkeletonLoader variant="card" style={styles.missionCardSkeleton} />
                  <SkeletonLoader variant="card" style={styles.missionCardSkeleton} />
                  <SkeletonLoader variant="card" style={styles.missionCardSkeleton} />
                </View>
              ) : missionsData ? (
                <View style={styles.missionsRow}>
                  {missionsData.missions.map((mission) => (
                    <MissionCard
                      key={mission.missionId}
                      mission={mission}
                      icon={MISSION_ICON_MAP[mission.type] ?? DEFAULT_MISSION_ICON}
                    />
                  ))}
                </View>
              ) : null}
            </TutorialAnchor>

            <View style={styles.spacer20} />

            {/* ── Título "Quick Start" ────────────────────────────────────── */}
            <Text style={styles.sectionTitle}>{t('home.quickStart')}</Text>

            <View style={styles.spacer12} />

            {/* ── Protocol Cards (padding esquerdo, sangra à direita) ──────── */}
            <TutorialAnchor id="home.protocols" style={styles.protocolsWrapper}>
              <QuickProtocolCards onProtocolSelect={handleProtocolSelect} />
            </TutorialAnchor>

            <View style={styles.spacer24} />

            {/* ── Receitas do dia (CP-D2: carrossel; padding próprio para o
                próximo card aparecer na borda) ─────────────────────────── */}
            {/* CP-D2: âncora nova (não home.dailyRecipe): o roteiro vem do
                servidor também para o app antigo, que pularia a etapa nova
                em vez de mostrá-la sobre o card antigo de uma receita. */}
            <TutorialAnchor id="home.dailyRecipes">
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

            <View style={styles.spacer20} />

            {/* ── CP-D2: "O que tem na sua geladeira?" logo depois das
                receitas: quem não tem os ingredientes do dia tem o próximo
                passo ali mesmo ─────────────────────────────────────────── */}
            <TutorialAnchor id="home.pantryCard" style={styles.rowPad}>
              <PantryFridgeCard
                isPro={isPro}
                scansRemaining={pantryScansRemaining}
                onOpenPantry={handleOpenPantryFromCard}
                onUpgrade={handleUpgradeFromPantryCard}
              />
            </TutorialAnchor>

            <View style={styles.spacer8} />

          </Animated.View>
        )}
      </ScrollView>

      <LevelDetailSheet visible={showLevelDetail} onClose={() => setShowLevelDetail(false)} />
    </View>
  );
}
