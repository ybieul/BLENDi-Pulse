// apps/mobile/src/screens/MeScreen.tsx
// Perfil — aba Me no AppNavigator.
//
// CP-R2 (R4, decisão 3): a tela só junta dados e monta as seções do mockup
// (features/me/sections). Lógica que era daqui foi para hooks sem mudança:
// foto (useProfilePhotoActions), edição dos ajustes (useSettingEdit) e
// compartilhar a semana (useWeeklyShare).
//
// ── Dados ─────────────────────────────────────────────────────────────────────
// React Query com QUERY_KEYS.userProfile reutiliza o cache da Home; o store
// (authUser) cobre enquanto a consulta volta. XP total vem do store da
// gamificação (atualizado pela consulta). Nenhuma consulta nova nesta rodada.
//
// ── Ordem (mockup Perfil.dc.html) ─────────────────────────────────────────────
// voltar/compartilhar (quando existem) → hero → avisos → Relatório semanal →
// Conquistas → upgrade (grátis) → NUTRIÇÃO → APP + Notificações → CONTA →
// Sair / Excluir conta → versão.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { calculateLevel, hasAllergies, resolveDailyTargets, sizes, spacing, surface } from '@blendi/shared';
import type { BlendiModel, BlendiOwnership, UserGoal } from '@blendi/shared';

import { useColors } from '../hooks/useColors';
import { api } from '../config/api';
import { CACHE_CONFIG, QUERY_KEYS } from '../config/cache.config';
import { PRICING_CONFIG } from '../config/pricing.config';
import { isProductionBuild } from '../config/appEnv';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useDateFormat } from '../hooks/useDateFormat';
import { useFormatNumbers } from '../hooks/useFormatNumbers';
import { useAuthStore } from '../store/auth.store';
import { useGamificationStore } from '../store/gamification.store';
import { useThemeStore } from '../store/theme.store';
import { isThemeMode } from '../theme/themeMode';
import { THEME_MODE_LABEL_KEYS } from '../theme/themeModeLabels';
import { useNotificationPreferences, type NotificationPrefKey } from '../hooks/useNotificationPreferences';
import { usePulseProPurchase } from '../hooks/usePulseProPurchase';
import type { TranslationKey } from '../locales/i18n';
import type { AppTabScreenProps, RootNavigationProp } from '../navigation/types';

import { ScreenGlow } from '../components/dataviz/RadialGlow';
import { IconButton } from '../components/surface';
import { BadgeDetailSheet } from '../components/me/BadgeDetailSheet';
import { EditSettingSheet, type EditSettingType, type EditSettingValue } from '../components/me/EditSettingSheet';
import { DeleteAccountSheet } from '../components/me/DeleteAccountSheet';
import { LevelDetailSheet } from '../components/gamification/LevelDetailSheet';
import { TimeWheelSheet } from '../components/ui/TimeWheelSheet';
import { WeeklyShareCard } from '../components/shareCards/WeeklyShareCard';
import { getBlenderOptionKey, getModelDisplay } from '../utils/blenderOwnership.utils';
import { calculateUserBadges, type UserBadge } from '../utils/badges.utils';
import { formatUsdCurrency } from '../utils/pricing.utils';
import { countAllergens, readProfileAllergies } from '../utils/allergies.utils';
import { sendSourceMapTestError } from '../services/analytics.service';
import { showToast } from '../utils/toast.utils';
import { resolveBlenderTextKey } from '../utils/blenderText.utils';
import { useTutorialScrollRef } from '../features/tutorial/useTutorialScrollRef';
import {
  fetchUserProfile,
  formatDailyPulseTime,
  getGoalKey,
  getLanguageKey,
  type UserProfileResponse,
} from '../features/me/meProfile';
import { useProfilePhotoActions } from '../features/me/useProfilePhotoActions';
import { useSettingEdit } from '../features/me/useSettingEdit';
import { useWeeklyShare } from '../features/me/useWeeklyShare';
import { ProfileHeroSection } from '../features/me/sections/ProfileHeroSection';
import { BadgesSection, WeeklyReportRow } from '../features/me/sections/ProgressSections';
import { ProfileNotices, UpgradeHero } from '../features/me/sections/PlanSections';
import { AccountSection, AppSection, NutritionSection, ProfileFooter } from '../features/me/sections/SettingsSections';

const UPGRADE_BENEFIT_KEYS = ['me.upgrade.benefit1', 'me.upgrade.benefit2', 'me.upgrade.benefit3'] as const;
const TERMS_URL = 'https://blendiblender.com/terms';
const PRIVACY_URL = 'https://blendiblender.com/privacy';

export function MeScreen({ navigation }: AppTabScreenProps<'Me'>) {
  // CP-C2: rolagem para o tutorial e "Ver tutorial de novo".
  const tutorialScrollRef = useTutorialScrollRef('Me');
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t, locale } = useAppTranslation();
  const { formatCount } = useFormatNumbers();
  const { formatMonthYear } = useDateFormat();
  const queryClient = useQueryClient();
  const openRoot = navigation.getParent<RootNavigationProp<'Upgrade'>>();

  const authUser = useAuthStore(state => state.user);
  const logout = useAuthStore(state => state.logout);
  const deleteAccount = useAuthStore(state => state.deleteAccount);
  const updateUserProfile = useAuthStore(state => state.updateUserProfile);
  const { availablePlans, isBusy: isPurchaseBusy, loadPurchasePlans, restoreProAccess } = usePulseProPurchase();
  const setGamificationTotalXP = useGamificationStore(state => state.setTotalXP);
  const totalXP = useGamificationStore(state => state.totalXP);
  const levelInfo = useMemo(() => calculateLevel(totalXP), [totalXP]);
  const nextLevelInfo = useMemo(() => calculateLevel(levelInfo.xpForNextLevel), [levelInfo.xpForNextLevel]);
  const themeMode = useThemeStore(state => state.mode);

  const [allergyInviteHidden, setAllergyInviteHidden] = useState(false);
  const [isDeleteAccountSheetVisible, setIsDeleteAccountSheetVisible] = useState(false);
  const [selectedBadge, setSelectedBadge] = useState<UserBadge | null>(null);
  const [editingTime, setEditingTime] = useState(false);
  const [showLevelDetail, setShowLevelDetail] = useState(false);
  const { editingType, setEditingType, confirmEdit } = useSettingEdit();
  const { preferences, dailyPulseTime, togglePreference, updateDailyPulseTime } = useNotificationPreferences();

  // ── Perfil ──────────────────────────────────────────────────────────────
  const { data: profileResponse } = useQuery<UserProfileResponse>({
    queryKey: QUERY_KEYS.userProfile,
    queryFn: fetchUserProfile,
    staleTime: CACHE_CONFIG.USER_PROFILE_TTL,
  });
  const profile = profileResponse?.data.user;

  useEffect(() => {
    const fetchedTotalXP = profile?.totalXP;
    if (typeof fetchedTotalXP === 'number') setGamificationTotalXP(fetchedTotalXP);
  }, [profile?.totalXP, setGamificationTotalXP]);

  useEffect(() => {
    void loadPurchasePlans();
  }, [loadPurchasePlans]);

  const displayUserId = authUser?.id ?? profile?.id ?? null;
  const displayName = profile?.name ?? authUser?.name ?? '';
  const nameNeedsConfirmation = profile?.nameNeedsConfirmation ?? authUser?.nameNeedsConfirmation ?? false;
  const displayEmail = profile?.email ?? authUser?.email ?? '';
  const displayModel: BlendiModel = profile?.blendiModel ?? authUser?.blendiModel ?? 'Lite';
  const displayOwnership: BlendiOwnership = profile?.blendiOwnership ?? authUser?.blendiOwnership ?? 'blendi';
  const displayOtherBlenderModel = profile?.otherBlenderModel ?? authUser?.otherBlenderModel ?? null;
  const displayGoal: UserGoal = profile?.goal ?? authUser?.goal ?? 'Muscle';
  const displayUnitSystem = profile?.unitSystem ?? authUser?.unitSystem ?? 'metric';
  const displayLanguage = profile?.preferredLanguage ?? authUser?.locale ?? 'en';
  const historyTimezone = profile?.timezone ?? authUser?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const isPro: boolean = profile?.isPro ?? authUser?.isPro ?? false;
  // CP-B.1 — flag sticky de perfil completo, só via getMe.
  const hasRealBodyProfile = profile?.hasRealBodyProfile ?? false;
  const createdAt = profile?.createdAt ?? authUser?.createdAt ?? '';
  const displayHasProfilePhoto = authUser?.hasProfilePhoto ?? profile?.hasProfilePhoto ?? false;
  const displayProfilePhotoUpdatedAt = authUser?.profilePhotoUpdatedAt ?? profile?.profilePhotoUpdatedAt ?? null;
  const memberSinceStr = useMemo(() => (createdAt ? formatMonthYear(createdAt) : ''), [createdAt, formatMonthYear]);

  const photo = useProfilePhotoActions(displayUserId, displayHasProfilePhoto);
  const weeklyShare = useWeeklyShare(createdAt, historyTimezone, profile?.currentStreak ?? 0);

  const upgradePriceSummary = useMemo(() => {
    const realMonthlyPlan = availablePlans.find(plan => plan.id === 'monthly');
    const realAnnualPlan = availablePlans.find(plan => plan.id === 'annual');
    if (realMonthlyPlan && realAnnualPlan) {
      return t('me.upgrade.price', { monthlyPrice: realMonthlyPlan.priceString, annualPrice: realAnnualPlan.priceString });
    }
    // Preços da loja ainda não carregaram, ou RevenueCat indisponível (dev).
    return t('me.upgrade.price', {
      monthlyPrice: formatUsdCurrency(locale, PRICING_CONFIG.PRO_MONTHLY_PRICE_USD),
      annualPrice: formatUsdCurrency(locale, PRICING_CONFIG.PRO_ANNUAL_PRICE_USD),
    });
  }, [availablePlans, locale, t]);

  const userBadges = useMemo(
    () =>
      calculateUserBadges({
        blendCount: profile?.blendCount ?? 0,
        longestStreak: profile?.longestStreak ?? 0,
        blendiModel: displayModel,
        blendiOwnership: displayOwnership,
      }),
    [profile?.blendCount, profile?.longestStreak, displayModel, displayOwnership],
  );
  const earnedBadges = userBadges.filter(badge => badge.currentStage !== 'locked').length;

  // Resumo de "Minhas metas": proteína e calorias atuais (as metas são editadas na NutritionGoalsScreen).
  const nutritionGoalsSummary =
    formatCount(profile?.dailyProteinTarget ?? authUser?.dailyProteinTarget ?? 0) +
    t('common.units.grams') +
    ' · ' +
    formatCount(profile?.dailyCalorieTarget ?? authUser?.dailyCalorieTarget ?? 0) +
    ' ' +
    t('common.units.kilocalories');

  // CP-B6: linha "Alergias" e o convite único para quem marcou nut_free sem
  // alergia. Fechado: gravado no usuário; se o PATCH falhar, fica escondido
  // nesta sessão (o convite é só atalho).
  const profileAllergies = readProfileAllergies(profile ?? authUser);
  const allergyCount = countAllergens(profileAllergies);
  const allergiesSummary = allergyCount > 0 ? t('allergies.profile.rowCount', { count: allergyCount }) : t('allergies.profile.rowNone');
  const showAllergyInvite =
    !allergyInviteHidden &&
    !(profile?.allergyInviteDismissed ?? authUser?.allergyInviteDismissed ?? false) &&
    !hasAllergies(profileAllergies) &&
    (profile?.dietaryPreferences ?? authUser?.dietaryPreferences ?? []).includes('nut_free');

  const openAllergies = () => navigation.getParent<RootNavigationProp<'Allergies'>>()?.navigate('Allergies');
  const dismissAllergyInvite = () => {
    setAllergyInviteHidden(true);
    updateUserProfile({ allergyInviteDismissed: true });
    api
      .patch('/users/me', { allergyInviteDismissed: true })
      .then(() => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile }))
      .catch(() => {
        // Fica escondido nesta sessão; volta a aparecer só se o PATCH nunca gravar.
      });
  };

  const modelDisplay = getModelDisplay(displayModel, displayOwnership, displayOtherBlenderModel);
  const modelDisplayName = t(modelDisplay.key, modelDisplay.options);

  function getCurrentEditValue(type: EditSettingType): EditSettingValue {
    switch (type) {
      case 'model':
        return getBlenderOptionKey(displayModel, displayOwnership);
      case 'goal':
        return displayGoal;
      case 'fat':
        // CP-N2.1: sem meta salva, a mesma meta derivada do resto do app.
        return resolveDailyTargets({
          dailyCalorieTarget: profile?.dailyCalorieTarget ?? authUser?.dailyCalorieTarget ?? 0,
          dailyProteinTarget: profile?.dailyProteinTarget ?? authUser?.dailyProteinTarget ?? 0,
          dailyFatTarget: profile?.dailyFatTarget ?? authUser?.dailyFatTarget ?? null,
        }).fat;
      case 'unitSystem':
        return displayUnitSystem;
      case 'language':
        return displayLanguage;
      case 'theme':
        return themeMode;
    }
  }

  const handleSignOut = useCallback(() => {
    Alert.alert(t('me.signOut.title'), t('me.signOut.message'), [
      { text: t('common.actions.cancel'), style: 'cancel' },
      {
        text: t('me.signOut.confirm'),
        style: 'destructive',
        // CP-N0.3a: logout() limpa cache, marca de onboarding e dados da conta no aparelho.
        onPress: () => void logout(),
      },
    ]);
  }, [t, logout]);

  const handleDeleteAccount = useCallback(async () => {
    // Erro propaga para a DeleteAccountSheet (a folha fica aberta com a
    // mensagem): exclusão parcial nunca acontece nem no estado local.
    await deleteAccount();
    showToast(t('me.deleteAccount.successMessage'));
  }, [deleteAccount, t]);

  // CP-N1.6 — gatilho escondido do erro de teste dos source maps: segurar a
  // versão. Só fora da produção; em produção o texto não tem onLongPress.
  const handleSourceMapTestLongPress = () => {
    Alert.alert(t('me.sourceMapTest.title'), t('me.sourceMapTest.message'), [
      { text: t('me.sourceMapTest.cancel'), style: 'cancel' },
      {
        text: t('me.sourceMapTest.confirm'),
        onPress: () => showToast(sendSourceMapTestError() ? t('me.sourceMapTest.sent') : t('me.sourceMapTest.notConfigured')),
      },
    ]);
  };

  // ── Valores das seções ──────────────────────────────────────────────────
  const levelName = t('gamification.levelDetail', { level: levelInfo.level });
  const toNext = t('gamification.xpToNextLevel', {
    xp: formatCount(levelInfo.xpToNextLevel),
    levelName: t(nextLevelInfo.levelNameKey as TranslationKey, { level: nextLevelInfo.level }),
  });
  const privacyStatus = authUser?.healthDataConsent?.status;
  const notificationRows = (
    [
      ['dailyPulse', 'me.notifications.dailyPulse', 'me.notifications.dailyPulseDesc'],
      ['streakReminder', 'me.notifications.streakReminder', 'me.notifications.streakReminderDesc'],
      ['supplementReminder', 'me.notifications.supplementReminder', 'me.notifications.supplementReminderDesc'],
      ['hydrationReminder', 'me.notifications.hydrationReminder', 'me.notifications.hydrationReminderDesc'],
    ] as const satisfies readonly (readonly [NotificationPrefKey, TranslationKey, TranslationKey])[]
  ).map(([key, label, description]) => ({
    key,
    label: t(label),
    description: t(description),
    value: preferences[key],
    onValueChange: (value: boolean) => togglePreference(key, value),
  }));

  const hasTopActions = navigation.canGoBack() || weeklyShare.canShare;

  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]}>
      <ScreenGlow />
      <ScrollView
        ref={tutorialScrollRef}
        removeClippedSubviews
        scrollEventThrottle={SCROLL_THROTTLE}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.content, { paddingTop: insets.top + surface.screen.topGap }]}
      >
        {hasTopActions ? (
          <View style={styles.topActions}>
            {navigation.canGoBack() ? (
              <IconButton icon="back" variant="ghost" accessibilityLabel={t('common.actions.back')} onPress={() => navigation.goBack()} />
            ) : (
              <View />
            )}
            {weeklyShare.canShare ? (
              <IconButton
                icon="share"
                accessibilityLabel={t('share.shareWeek')}
                loading={weeklyShare.isLoading}
                onPress={() => void weeklyShare.share()}
                testID="me-share-week"
              />
            ) : null}
          </View>
        ) : null}

        <ProfileHeroSection
          user={{ id: displayUserId, name: displayName, hasProfilePhoto: displayHasProfilePhoto, profilePhotoUpdatedAt: displayProfilePhotoUpdatedAt }}
          photo={{ title: photo.title, previewUri: photo.previewUri, isLoading: photo.isLoading, onPress: photo.openProfilePhotoOptions }}
          plan={{ isPro, label: t(isPro ? 'home.proPlan' : 'home.freePlan') }}
          modelName={modelDisplayName}
          level={{
            line: t('me.hero.levelLine', { level: levelName, toNext }),
            hint: t('me.hero.levelHint'),
            fraction: levelInfo.progress,
            onPress: () => setShowLevelDetail(true),
          }}
          stats={[
            {
              value: formatCount(profile?.currentStreak ?? 0),
              label: t('me.hero.streak'),
              caption: t('me.hero.best', { value: formatCount(profile?.longestStreak ?? 0) }),
              testID: 'me-stat-streak',
            },
            { value: formatCount(profile?.blendCount ?? 0), label: t('me.hero.blends'), testID: 'me-stat-blends' },
            { value: formatCount(totalXP), label: t('me.hero.xp'), testID: 'me-stat-xp' },
          ]}
        />

        <ProfileNotices
          completeProfile={
            hasRealBodyProfile
              ? undefined
              : {
                  title: t('me.completeProfile.title'),
                  description: t('me.completeProfile.description'),
                  onPress: () => navigation.getParent<RootNavigationProp<'CompleteProfile'>>()?.navigate('CompleteProfile'),
                }
          }
          allergyInvite={
            showAllergyInvite
              ? {
                  title: t('allergies.invite.title'),
                  body: t('allergies.invite.body'),
                  ctaLabel: t('allergies.invite.cta'),
                  dismissLabel: t('allergies.invite.dismiss'),
                  onCta: openAllergies,
                  onDismiss: dismissAllergyInvite,
                }
              : undefined
          }
        />

        <WeeklyReportRow
          title={t('weeklyReport.title')}
          subtitle={t('me.weeklyReportRow.subtitle')}
          onPress={() => navigation.getParent<RootNavigationProp<'WeeklyReport'>>()?.navigate('WeeklyReport')}
        />

        <BadgesSection
          title={t('me.badges.title')}
          count={t('me.badges.count', { earned: formatCount(earnedBadges), total: formatCount(userBadges.length) })}
          badges={userBadges}
          labelOf={badge => t(badge.titleKey)}
          accessibilityLabelOf={badge => t('me.badges.medalA11y', { title: t(badge.titleKey), stage: t(BADGE_STAGE_KEYS[badge.currentStage]) })}
          onBadgePress={setSelectedBadge}
        />

        {isPro ? null : (
          <UpgradeHero
            overline={t('me.plan.pro')}
            title={t('me.upgrade.title')}
            benefits={UPGRADE_BENEFIT_KEYS.map(key => t(key))}
            price={upgradePriceSummary}
            ctaLabel={t('me.upgrade.button')}
            onUpgrade={() => openRoot?.navigate('Upgrade', { trigger: 'settings' })}
            restoreLabel={t('common.actions.restore')}
            onRestore={() => void restoreProAccess()}
            restoreDisabled={isPurchaseBusy}
          />
        )}

        <NutritionSection
          title={t('me.sections.nutrition')}
          goals={{
            label: t('nutritionGoals.rowLabel'),
            value: nutritionGoalsSummary,
            onPress: () => navigation.getParent<RootNavigationProp<'NutritionGoals'>>()?.navigate('NutritionGoals'),
          }}
          allergies={{ label: t('allergies.profile.rowLabel'), value: allergiesSummary, onPress: openAllergies }}
          model={{
            label: t(resolveBlenderTextKey('profile.fields.model', displayOwnership)),
            value: modelDisplayName,
            onPress: () => setEditingType('model'),
          }}
          goal={{ label: t('profile.fields.goal'), value: t(getGoalKey(displayGoal)), onPress: () => setEditingType('goal') }}
        />
        {/*
          Meta de gordura continua escondida até o consumo de gordura ser
          rastreado (docs/fixes/cp-a.8-dailyfattarget-criacao-de-conta-e-campo-mobile.md).
          O backend e o tipo 'fat' da EditSettingSheet seguem intactos; quando
          voltar, entra na NUTRIÇÃO depois de Objetivo: label
          profile.fields.fat_target, valor em gramas, setEditingType('fat').
        */}

        <AppSection
          title={t('me.sections.app')}
          theme={{
            label: t('me.theme.label'),
            value: t(THEME_MODE_LABEL_KEYS[isThemeMode(themeMode) ? themeMode : 'system']),
            onPress: () => setEditingType('theme'),
          }}
          language={{ label: t('profile.language.label'), value: t(getLanguageKey(displayLanguage)), onPress: () => setEditingType('language') }}
          units={{
            label: t('profile.unitSystem'),
            value: t(displayUnitSystem === 'metric' ? 'me.metric' : 'me.imperial'),
            onPress: () => setEditingType('unitSystem'),
          }}
          notificationsTitle={t('me.notifications.title')}
          notifications={notificationRows}
          dailyPulseTime={{
            label: t('me.notifications.dailyPulseTime'),
            value: formatDailyPulseTime(dailyPulseTime.hour, dailyPulseTime.minute, displayUnitSystem),
            onPress: () => setEditingTime(true),
          }}
        />

        <AccountSection
          title={t('me.sections.account')}
          // Nome e sobrenome (teste no build EAS 25-26/11). Conta "a confirmar"
          // (nome do e-mail): a linha avisa e abre a edição.
          name={{
            label: t('me.name.rowLabel'),
            value: nameNeedsConfirmation ? t('me.name.confirmShort') : displayName,
            detail: displayEmail || undefined,
            onPress: () => navigation.getParent<RootNavigationProp<'ProfileName'>>()?.navigate('ProfileName'),
          }}
          // CP-N3.5: abre a página Tutoriais (tour completo e um por tema).
          tutorials={{ label: t('tutorial.replayRow'), value: '', onPress: () => navigation.getParent<RootNavigationProp<'Tutorials'>>()?.navigate('Tutorials') }}
          // CP-N3.4 — Privacidade: consentimento de dados de saúde.
          privacy={{
            label: t('consent.privacy.rowLabel'),
            value: t(
              privacyStatus === 'granted'
                ? 'consent.privacy.statusGranted'
                : privacyStatus === 'declined'
                  ? 'consent.privacy.statusDeclined'
                  : 'consent.privacy.statusPending',
            ),
            onPress: () => navigation.getParent<RootNavigationProp<'HealthDataPrivacy'>>()?.navigate('HealthDataPrivacy'),
          }}
          plan={isPro ? { label: t('me.plan.rowLabel'), value: t('me.plan.pro'), detail: t('me.isProDescription') } : undefined}
        />

        <ProfileFooter
          signOutLabel={t('me.signOut.title')}
          onSignOut={handleSignOut}
          deleteLabel={t('me.deleteAccount.button')}
          onDelete={() => setIsDeleteAccountSheetVisible(true)}
          version={t('me.version', { version: Constants.expoConfig?.version ?? DEFAULT_VERSION })}
          onVersionLongPress={isProductionBuild() ? undefined : handleSourceMapTestLongPress}
          memberSince={memberSinceStr ? t('me.memberSince', { date: memberSinceStr }) : undefined}
          legal={[
            { label: t('auth.termsOfService'), onPress: () => void Linking.openURL(TERMS_URL) },
            { label: t('auth.privacyPolicy'), onPress: () => void Linking.openURL(PRIVACY_URL) },
          ]}
        />
      </ScrollView>

      {/* ── Folhas (fora do ScrollView para cobrir a tela) ── */}
      <BadgeDetailSheet badge={selectedBadge} onClose={() => setSelectedBadge(null)} />
      <LevelDetailSheet visible={showLevelDetail} onClose={() => setShowLevelDetail(false)} />
      <TimeWheelSheet
        visible={editingTime}
        initialHour={dailyPulseTime.hour}
        initialMinute={dailyPulseTime.minute}
        onConfirm={updateDailyPulseTime}
        onClose={() => setEditingTime(false)}
      />
      {editingType !== null ? (
        <EditSettingSheet
          type={editingType}
          currentValue={getCurrentEditValue(editingType)}
          currentOtherBlenderModel={editingType === 'model' ? displayOtherBlenderModel : null}
          blendiOwnership={displayOwnership}
          onConfirm={(val, details) => void confirmEdit(val, details)}
          onClose={() => setEditingType(null)}
        />
      ) : null}
      {isDeleteAccountSheetVisible ? (
        <DeleteAccountSheet onConfirm={handleDeleteAccount} onClose={() => setIsDeleteAccountSheetVisible(false)} />
      ) : null}
      {weeklyShare.pending ? (
        <WeeklyShareCard
          ref={weeklyShare.cardRef}
          weekStart={weeklyShare.pending.weekStart}
          weekEnd={weeklyShare.pending.weekEnd}
          totalBlends={weeklyShare.pending.totalBlends}
          averageDailyProtein={weeklyShare.pending.averageDailyProtein}
          currentStreak={weeklyShare.pending.currentStreak}
          supplementAdherenceRate={weeklyShare.pending.supplementAdherenceRate}
          user={{
            userId: displayUserId ?? undefined,
            name: displayName,
            hasProfilePhoto: displayHasProfilePhoto,
            profilePhotoUpdatedAt: displayProfilePhotoUpdatedAt,
          }}
        />
      ) : null}
    </View>
  );
}

const SCROLL_THROTTLE = 16;
const DEFAULT_VERSION = '1.0.0';

const BADGE_STAGE_KEYS: Record<UserBadge['currentStage'], TranslationKey> = {
  bronze: 'me.badges.bronze',
  silver: 'me.badges.silver',
  gold: 'me.badges.gold',
  locked: 'me.badges.locked',
};

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: surface.screen.paddingX, paddingBottom: surface.screen.bottomGap, gap: surface.screen.gap },
  topActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: sizes.touchTarget, marginBottom: -spacing.md },
});
