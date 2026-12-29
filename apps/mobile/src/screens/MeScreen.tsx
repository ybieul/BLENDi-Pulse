// apps/mobile/src/screens/MeScreen.tsx
// Tela de perfil do usuário — aba Me no AppNavigator.
//
// ── Arquitetura de dados ──────────────────────────────────────────────────────
// React Query com QUERY_KEYS.userProfile reutiliza o cache preenchido pela HomeScreen.
// O store Zustand fornece os dados imediatamente enquanto a query atualiza em background.
// calculateUserBadges deriva as conquistas do usuário de forma síncrona.
//
// ── Estrutura de layout (ScrollView) ─────────────────────────────────────────
//   safeArea.top + 20  →  header (paddingHorizontal 24): foto/iniciais + badge de plano
//   24                 →  stats (paddingHorizontal 16): 3 × StatCard
//   24                 →  badges (paddingHorizontal 16): header + FlatList 4 colunas
//   24                 →  settings (paddingHorizontal 16): card glassmorphism + 6 SettingRow
//   24                 →  upgrade/pro (paddingHorizontal 16): upgrade card ou pro card
//   32                 →  footer (paddingHorizontal 24): sign out + versão + links

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  FlatList,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableHighlight,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as FileSystem from "expo-file-system/legacy";
import {
  SaveFormat,
  manipulateAsync,
} from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import {
  borderRadius,
  calculateLevel,
  colors,
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  spacing,
} from "@blendi/shared";
import type { BlendiModel as SharedBlendiModel, BlendiOwnership, DietaryPreference, UserAllergies, UserGoal } from "@blendi/shared";
import { hasAllergies, resolveDailyTargets } from "@blendi/shared";
import { ME_LAYOUT } from "./meScreen.layout";

import { useColors } from "../hooks/useColors";
import { invalidateAfterGoalChange } from "../utils/diaryInvalidation.utils";
import { api } from "../config/api";
import { CACHE_CONFIG, QUERY_KEYS } from "../config/cache.config";
import { PRICING_CONFIG } from "../config/pricing.config";
import { isProductionBuild } from "../config/appEnv";
import { useAppTranslation } from "../hooks/useAppTranslation";
import { useDateFormat } from "../hooks/useDateFormat";
import { useFormatNumbers } from "../hooks/useFormatNumbers";
import { buildHistoryRange } from "../utils/historyRange.utils";
import { useToday } from "../hooks/useToday";
import { useAuthStore } from "../store/auth.store";
import { useGamificationStore } from "../store/gamification.store";
import type { SupportedLocale, TranslationKey } from "../locales/i18n";
import type { AppTabScreenProps, RootNavigationProp } from "../navigation/types";

import { AuroraBackground } from "../components/ui/AuroraBackground";
import { AuthButton } from "../components/ui";
import { StatCard } from "../components/history/StatCard";
import { BadgeCard } from "../components/me/BadgeCard";
import { BadgeDetailSheet } from "../components/me/BadgeDetailSheet";
import { SettingRow } from "../components/me/SettingRow";
import {
  EditSettingSheet,
  type EditSettingDetails,
  type EditSettingType,
  type EditSettingValue,
} from "../components/me/EditSettingSheet";
import {
  getBlenderOptionKey,
  getModelDisplay,
  isBlenderOptionKey,
  resolveBlenderOption,
} from "../utils/blenderOwnership.utils";
import { calculateUserBadges, type UserBadge } from "../utils/badges.utils";
import { useThemeStore } from "../store/theme.store";
import { isThemeMode } from "../theme/themeMode";
import { THEME_MODE_LABEL_KEYS } from "../theme/themeModeLabels";
import {
  useNotificationPreferences,
  type NotificationPrefKey,
} from "../hooks/useNotificationPreferences";
import { usePulseProPurchase } from "../hooks/usePulseProPurchase";
import { TimeWheelSheet } from "../components/ui/TimeWheelSheet";
import { DeleteAccountSheet } from "../components/me/DeleteAccountSheet";
import { formatUsdCurrency } from "../utils/pricing.utils";
import { countAllergens, readProfileAllergies } from "../utils/allergies.utils";
import {
  cacheProfilePhoto,
  clearProfilePhotoCache,
  ProfilePhoto,
} from "../components/profile/ProfilePhoto";
import {
  WeeklyShareCard,
  type WeeklyShareCardHandle,
} from "../components/shareCards/WeeklyShareCard";
import { getBlendHistory, type BlendHistoryData } from "../services/blendLog.service";
import { getSupplementHistory, type SupplementHistoryData } from "../services/supplementLog.service";
import { sendSourceMapTestError } from "../services/analytics.service";
import { generateAndShare } from "../utils/shareCard.utils";
import { showToast } from "../utils/toast.utils";
import { getAxiosErrorTranslationKey } from "../utils/error.utils";
import { resolveBlenderTextKey } from "../utils/blenderText.utils";
import axios from "axios";
import { TutorialAnchor } from "../features/tutorial/TutorialAnchor";
import { useTutorialScrollRef } from "../features/tutorial/useTutorialScrollRef";

// ─── Constants ────────────────────────────────────────────────────────────────

const SWITCH_TRACK_FALSE = colors.overlay.pulse[30];
const PLAN_BADGE_PRO_BG = colors.overlay.pulse[25];
const PLAN_BADGE_PRO_BORDER = colors.overlay.pulse[40];
const UPGRADE_CARD_BG = colors.overlay.pulse[12];
const UPGRADE_CARD_BORDER = colors.overlay.pulse[35];
const COMPLETE_PROFILE_CARD_BG = colors.overlay.warning[12];
const COMPLETE_PROFILE_CARD_BORDER = colors.overlay.warning[34];
const LONGEST_STREAK_COLOR = colors.overlay.warning[90];
const LEVEL_NEXT_COPY_OPACITY = 0.6;
const LABEL_OPACITY = 0.55;
const VERSION_OPACITY = 0.35;
const PRICE_OPACITY = 0.60;
const TERMS_OPACITY = 0.45;
const PROFILE_PHOTO_SIZE = 80;
const PROFILE_PHOTO_CAMERA_BADGE_SIZE = 28;
const PROFILE_PHOTO_CAMERA_ICON_SIZE = 14;
const PROFILE_PHOTO_MAX_DIMENSION = 400;
const PROFILE_PHOTO_COMPRESSION = 0.7;
const PROFILE_PHOTO_MAX_FILE_BYTES = 300 * 1024;
const PROFILE_PHOTO_FILE_TYPE = "jpeg" as const;
const PROFILE_PHOTO_MIME_TYPE = "image/jpeg";
const WEEKLY_SHARE_DELAY = 240;


// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDailyPulseTime(
  hour: number,
  minute: number,
  unitSystem: "metric" | "imperial",
): string {
  const mm = String(minute).padStart(2, "0");
  if (unitSystem === "metric") {
    return `${String(hour).padStart(2, "0")}:${mm}`;
  }
  const period = hour < 12 ? "AM" : "PM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${mm} ${period}`;
}

// ─── SwitchRow ────────────────────────────────────────────────────────────────

interface SwitchRowProps {
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}

function SwitchRow({ label, description, value, onValueChange }: SwitchRowProps) {
  const colors = useColors();

  const switchRowStyles = StyleSheet.create({
    row: {
      minHeight: ME_LAYOUT.switchRowMinHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingVertical: spacing.lg,
      paddingHorizontal: spacing.lg,
      gap: spacing.lg,
    },
    content: {
      flex: 1,
      gap: spacing.xs,
    },
    label: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: ME_LAYOUT.switchRowLabelFontSize,
      fontWeight: fontWeights.medium,
      lineHeight: ME_LAYOUT.switchRowLabelLineHeight,
    },
    description: {
      color: colors.overlay.plum[55],
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.regular,
      lineHeight: ME_LAYOUT.switchRowDescriptionLineHeight,
    },
  });

  return (
    <View style={switchRowStyles.row}>
      <View style={switchRowStyles.content}>
        <Text style={switchRowStyles.label}>{label}</Text>
        {description ? (
          <Text style={switchRowStyles.description}>{description}</Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: SWITCH_TRACK_FALSE, true: colors.brand.pulse }}
        thumbColor={colors.text.primary}
      />
    </View>
  );
}

// ─── Types ────────────────────────────────────────────────────────────────────

type BlendiModel = SharedBlendiModel;

interface UserProfileData {
  id: string;
  name: string;
  firstName?: string;
  lastName?: string;
  nameNeedsConfirmation?: boolean;
  email: string;
  blendiModel: BlendiModel;
  blendiOwnership?: BlendiOwnership;
  otherBlenderModel?: string | null;
  dietaryPreferences?: DietaryPreference[];
  /** CP-B6 */
  allergies?: UserAllergies;
  allergyInviteDismissed?: boolean;
  goal: UserGoal;
  preferredLanguage: string;
  timezone: string;
  unitSystem: "metric" | "imperial";
  dailyProteinTarget: number;
  dailyCarbTarget: number;
  dailyCalorieTarget: number;
  dailyFatTarget?: number;
  dailyHydrationTarget: number;
  profilePhoto?: string;
  hasProfilePhoto?: boolean;
  profilePhotoUpdatedAt?: string | null;
  currentStreak: number;
  longestStreak: number;
  blendCount: number;
  totalXP: number;
  isPro: boolean;
  createdAt: string;
  hasRealBodyProfile?: boolean;
}

/** Só as metas da resposta do PATCH /users/me (usadas ao trocar de objetivo). */
interface GoalPatchResponse {
  data?: {
    user?: ReturnedTargets;
  };
}

const RETURNED_TARGET_FIELDS = [
  "dailyProteinTarget",
  "dailyCalorieTarget",
  "dailyCarbTarget",
  "dailyFatTarget",
] as const;

type ReturnedTargets = Partial<Pick<UserProfileData, (typeof RETURNED_TARGET_FIELDS)[number]>>;

function pickReturnedTargets(user: ReturnedTargets | undefined): ReturnedTargets {
  const targets: ReturnedTargets = {};
  for (const field of RETURNED_TARGET_FIELDS) {
    const value = user?.[field];
    if (typeof value === "number" && Number.isFinite(value)) {
      targets[field] = value;
    }
  }
  return targets;
}

interface LocalImageSize {
  width: number;
  height: number;
}

interface ProfilePhotoMutationUser {
  id: string;
  email: string;
  name: string;
  hasProfilePhoto: boolean;
  profilePhotoUpdatedAt?: string | null;
}

interface ProfilePhotoMutationResponse {
  success: true;
  data: {
    user: ProfilePhotoMutationUser;
  };
}

interface ProfilePhotoActionCopy {
  title: string;
  takePhoto: string;
  chooseFromGallery: string;
  removePhoto: string;
  removePhotoConfirm: string;
  uploadingPhoto: string;
  photoUpdated: string;
  photoRemoved: string;
  photoTooLarge: string;
  photoError: string;
  cameraPermissionDenied: string;
}

interface UserProfileResponse {
  success: true;
  data: {
    user: UserProfileData;
  };
}

interface WeeklySharePayload {
  weekStart: string;
  weekEnd: string;
  totalBlends: number;
  averageDailyProtein: number;
  currentStreak: number;
  supplementAdherenceRate: number;
}

// ─── Translation key type ─────────────────────────────────────────────────────

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function fetchUserProfile(): Promise<UserProfileResponse> {
  const response = await api.get<UserProfileResponse>("/users/me");
  return response.data;
}

function getGoalKey(goal: UserGoal): TranslationKey {
  const keys: Record<UserGoal, TranslationKey> = {
    Muscle: "onboarding.goalMuscle",
    Wellness: "onboarding.goalWellness",
    Energy: "onboarding.goalEnergy",
    Recovery: "onboarding.goalRecovery",
    WeightLoss: "onboarding.goalWeightLoss",
  };
  return keys[goal];
}

function getLanguageKey(language: string): TranslationKey {
  return language === "pt-BR"
    ? "profile.language.pt_BR"
    : "profile.language.en";
}

function getLocalDateKey(value: Date | string, timezone: string): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  return formatter.format(new Date(value));
}

function getImageSize(uri: string): Promise<LocalImageSize> {
  return new Promise((resolve, reject) => {
    Image.getSize(
      uri,
      (width, height) => {
        resolve({ width, height });
      },
      (error) => {
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function getResizeDimensions({ width, height }: LocalImageSize): LocalImageSize {
  const largestDimension = Math.max(width, height);

  if (largestDimension <= PROFILE_PHOTO_MAX_DIMENSION) {
    return { width, height };
  }

  const scale = PROFILE_PHOTO_MAX_DIMENSION / largestDimension;

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

async function processProfilePhoto(uri: string): Promise<{
  previewUri: string;
  imageBase64: string;
}> {
  const imageSize = await getImageSize(uri);
  const targetSize = getResizeDimensions(imageSize);
  const manipulatedImage = await manipulateAsync(
    uri,
    [
      {
        resize: {
          width: targetSize.width,
          height: targetSize.height,
        },
      },
    ],
    {
      compress: PROFILE_PHOTO_COMPRESSION,
      format: SaveFormat.JPEG,
    },
  );

  const fileInfo = await FileSystem.getInfoAsync(manipulatedImage.uri);

  if (fileInfo.exists && typeof fileInfo.size === "number" && fileInfo.size > PROFILE_PHOTO_MAX_FILE_BYTES) {
    throw new Error("PROFILE_PHOTO_TOO_LARGE");
  }

  const imageBase64 = (
    await FileSystem.readAsStringAsync(manipulatedImage.uri, {
      encoding: FileSystem.EncodingType.Base64,
    })
  ).trim();

  if (!imageBase64) {
    throw new Error("PROFILE_PHOTO_EMPTY_BASE64");
  }

  return {
    previewUri: manipulatedImage.uri,
    imageBase64,
  };
}

function getProfilePhotoActionCopy(
  t: ReturnType<typeof useAppTranslation>["t"],
): ProfilePhotoActionCopy {
  return {
    title: t("me.profilePhotoTitle"),
    takePhoto: t("me.takePhoto"),
    chooseFromGallery: t("me.chooseFromGallery"),
    removePhoto: t("me.removePhoto"),
    removePhotoConfirm: t("me.removePhotoConfirm"),
    uploadingPhoto: t("me.uploadingPhoto"),
    photoUpdated: t("me.photoUpdated"),
    photoRemoved: t("me.photoRemoved"),
    photoTooLarge: t("me.photoTooLarge"),
    photoError: t("me.photoError"),
    cameraPermissionDenied: t("me.cameraPermissionDenied"),
  };
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export function MeScreen({ navigation }: AppTabScreenProps<"Me">) {
  // CP-C2: rolagem para o tutorial e "Ver tutorial de novo".
  const tutorialScrollRef = useTutorialScrollRef("Me");
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { t, locale, changeLocale } = useAppTranslation();

  // CP-N1.6 — gatilho escondido do erro de teste dos source maps: segurar o
  // texto da versão. Só existe fora da produção (isProductionBuild); em
  // produção o texto não tem onLongPress nenhum.
  const showSourceMapTest = !isProductionBuild();
  const handleSourceMapTestLongPress = () => {
    Alert.alert(t("me.sourceMapTest.title"), t("me.sourceMapTest.message"), [
      { text: t("me.sourceMapTest.cancel"), style: "cancel" },
      {
        text: t("me.sourceMapTest.confirm"),
        onPress: () => {
          showToast(
            sendSourceMapTestError()
              ? t("me.sourceMapTest.sent")
              : t("me.sourceMapTest.notConfigured"),
          );
        },
      },
    ]);
  };
  const { formatCount } = useFormatNumbers();
  const { formatMonthYear } = useDateFormat();
  const authUser = useAuthStore((state) => state.user);
  const [allergyInviteHidden, setAllergyInviteHidden] = useState(false);
  const logout = useAuthStore((state) => state.logout);
  const deleteAccount = useAuthStore((state) => state.deleteAccount);
  const updateUserProfile = useAuthStore((state) => state.updateUserProfile);
  const queryClient = useQueryClient();
  const {
    availablePlans,
    isBusy: isPurchaseBusy,
    loadPurchasePlans,
    restoreProAccess,
  } = usePulseProPurchase();
  const setGamificationTotalXP = useGamificationStore((state) => state.setTotalXP);
  const totalXP = useGamificationStore((state) => state.totalXP);
  const levelInfo = useMemo(() => calculateLevel(totalXP), [totalXP]);
  const nextLevelInfo = useMemo(
    () => calculateLevel(levelInfo.xpForNextLevel),
    [levelInfo.xpForNextLevel],
  );
  const levelProgressAnim = useRef(new Animated.Value(levelInfo.progress)).current;

  // ── Local state ──────────────────────────────────────────────────────────

  const themeMode = useThemeStore((state) => state.mode);
  const setThemeMode = useThemeStore((state) => state.setMode);

  const [editingType, setEditingType] = useState<EditSettingType | null>(null);
  const [isDeleteAccountSheetVisible, setIsDeleteAccountSheetVisible] = useState(false);
  const [selectedBadge, setSelectedBadge] = useState<UserBadge | null>(null);
  const [editingTime, setEditingTime] = useState(false);
  const [profilePhotoPreviewUri, setProfilePhotoPreviewUri] = useState<string | null>(null);
  const [isProfilePhotoLoading, setIsProfilePhotoLoading] = useState(false);
  const [isWeeklyShareLoading, setIsWeeklyShareLoading] = useState(false);
  const [pendingWeeklyShare, setPendingWeeklyShare] = useState<WeeklySharePayload | null>(null);
  const weeklyShareCardRef = useRef<WeeklyShareCardHandle | null>(null);

  const { preferences, dailyPulseTime, togglePreference, updateDailyPulseTime } =
    useNotificationPreferences();

  const notificationPreferenceRows = useMemo(
    (): Array<{
      key: NotificationPrefKey;
      label: string;
      description: string;
      value: boolean;
    }> => [
      {
        key: "dailyPulse",
        label: t("me.notifications.dailyPulse"),
        description: t("me.notifications.dailyPulseDesc"),
        value: preferences.dailyPulse,
      },
      {
        key: "streakReminder",
        label: t("me.notifications.streakReminder"),
        description: t("me.notifications.streakReminderDesc"),
        value: preferences.streakReminder,
      },
      {
        key: "supplementReminder",
        label: t("me.notifications.supplementReminder"),
        description: t("me.notifications.supplementReminderDesc"),
        value: preferences.supplementReminder,
      },
      {
        key: "hydrationReminder",
        label: t("me.notifications.hydrationReminder"),
        description: t("me.notifications.hydrationReminderDesc"),
        value: preferences.hydrationReminder,
      },
    ],
    [preferences.dailyPulse, preferences.hydrationReminder, preferences.streakReminder, preferences.supplementReminder, t],
  );

  // ── Profile query ────────────────────────────────────────────────────────

  const { data: profileResponse, isLoading: isMeProfileLoading } = useQuery<UserProfileResponse>({
    queryKey: QUERY_KEYS.userProfile,
    queryFn: fetchUserProfile,
    staleTime: CACHE_CONFIG.USER_PROFILE_TTL,
  });

  useEffect(() => {
    const fetchedTotalXP = profileResponse?.data.user.totalXP;

    if (typeof fetchedTotalXP !== 'number') {
      return;
    }

    setGamificationTotalXP(fetchedTotalXP);
  }, [profileResponse?.data.user.totalXP, setGamificationTotalXP]);

  useEffect(() => {
    void loadPurchasePlans();
  }, [loadPurchasePlans]);

  const profile = profileResponse?.data.user;

  // ── Derived data ─────────────────────────────────────────────────────────

  const profilePhotoActionCopy = useMemo(() => getProfilePhotoActionCopy(t), [t]);
  const displayUserId = authUser?.id ?? profile?.id ?? null;
  const displayName = profile?.name ?? authUser?.name ?? "";
  const nameNeedsConfirmation =
    profile?.nameNeedsConfirmation ?? authUser?.nameNeedsConfirmation ?? false;
  const displayEmail = profile?.email ?? authUser?.email ?? "";
  const displayModel: BlendiModel =
    (profile?.blendiModel ?? authUser?.blendiModel) ?? "Lite";
  const displayOwnership: BlendiOwnership =
    profile?.blendiOwnership ?? authUser?.blendiOwnership ?? "blendi";
  const displayOtherBlenderModel =
    profile?.otherBlenderModel ?? authUser?.otherBlenderModel ?? null;
  const displayGoal: UserGoal =
    (profile?.goal ?? authUser?.goal) ?? "Muscle";
  const displayUnitSystem =
    (profile?.unitSystem ?? authUser?.unitSystem) ?? "metric";
  const displayLanguage =
    profile?.preferredLanguage ?? authUser?.locale ?? "en";
  const historyTimezone = profile?.timezone ?? authUser?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

  // isPro: campo direto da API (Part 2) ou derivado do modelo local
  const isPro: boolean =
    profile?.isPro ?? authUser?.isPro ?? false;

  // CP-B.1 — flag sticky de perfil completo, só via getMe (sem reavaliar
  // nenhum campo individual). Nunca presente em authUser (AuthUser não
  // modela esse campo) — só profile (getMe).
  const hasRealBodyProfile = profile?.hasRealBodyProfile ?? false;

  const createdAt = profile?.createdAt ?? authUser?.createdAt ?? "";
  const displayHasProfilePhoto = authUser?.hasProfilePhoto ?? profile?.hasProfilePhoto ?? false;
  const displayProfilePhotoUpdatedAt =
    authUser?.profilePhotoUpdatedAt ?? profile?.profilePhotoUpdatedAt ?? null;

  const memberSinceStr = useMemo(() => {
    if (!createdAt) return "";
    return formatMonthYear(createdAt);
  }, [createdAt, formatMonthYear]);
  // CP-N2.1 — a janela de 7 dias sai de hoje (useToday) e vira na meia-noite
  // e na volta ao app.
  const today = useToday();
  const weeklyHistoryRange = useMemo(() => buildHistoryRange(7, today), [today]);
  const canShareWeekly = useMemo(() => {
    if (!createdAt) {
      return false;
    }

    // CP-N2.1: `from` já é o dia local (meia-noite UTC só no texto enviado à
    // API); convertê-lo de novo pelo fuso voltava um dia nos fusos negativos.
    return getLocalDateKey(createdAt, historyTimezone) <= weeklyHistoryRange.from.slice(0, 10);
  }, [createdAt, historyTimezone, weeklyHistoryRange.from]);
  const weeklyBlendQueryKey = useMemo(
    () => [...QUERY_KEYS.blendHistory, today, 7] as const,
    [today],
  );
  const weeklySupplementQueryKey = useMemo(
    () => [...QUERY_KEYS.supplementHistory, today, 7] as const,
    [today],
  );

  const upgradePriceSummary = useMemo(() => {
    const realMonthlyPlan = availablePlans.find((plan) => plan.id === "monthly");
    const realAnnualPlan = availablePlans.find((plan) => plan.id === "annual");

    if (realMonthlyPlan && realAnnualPlan) {
      return t("me.upgrade.price", {
        monthlyPrice: realMonthlyPlan.priceString,
        annualPrice: realAnnualPlan.priceString,
      });
    }

    // Fallback: preços reais da loja ainda não carregaram, ou RevenueCat
    // indisponível (ex: ambiente de desenvolvimento sem REVENUECAT_APP_ID).
    return t("me.upgrade.price", {
      monthlyPrice: formatUsdCurrency(locale, PRICING_CONFIG.PRO_MONTHLY_PRICE_USD),
      annualPrice: formatUsdCurrency(locale, PRICING_CONFIG.PRO_ANNUAL_PRICE_USD),
    });
  }, [availablePlans, locale, t]);

  const userBadges = useMemo(() => {
    return calculateUserBadges({
      blendCount: profile?.blendCount ?? 0,
      longestStreak: profile?.longestStreak ?? 0,
      blendiModel: displayModel,
      blendiOwnership: displayOwnership,
    });
  }, [profile?.blendCount, profile?.longestStreak, displayModel, displayOwnership]);

  useEffect(() => {
    const animation = Animated.timing(levelProgressAnim, {
      toValue: levelInfo.progress,
      duration: ME_LAYOUT.levelProgressDurationMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });

    animation.start();

    return () => {
      animation.stop();
    };
  }, [levelInfo.progress, levelProgressAnim]);

  useEffect(() => {
    if (!pendingWeeklyShare) {
      return;
    }

    const timeoutId = setTimeout(() => {
      void (async () => {
        await generateAndShare(weeklyShareCardRef);
        setPendingWeeklyShare(null);
        setIsWeeklyShareLoading(false);
      })();
    }, WEEKLY_SHARE_DELAY);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [pendingWeeklyShare]);

  // Resumo da linha "Minhas metas": proteína e calorias atuais. As metas em si
  // (inclusive carboidratos e hidratação) são editadas na NutritionGoalsScreen.
  const nutritionGoalsSummary =
    formatCount(profile?.dailyProteinTarget ?? authUser?.dailyProteinTarget ?? 0) +
    t("common.units.grams") +
    " · " +
    formatCount(profile?.dailyCalorieTarget ?? authUser?.dailyCalorieTarget ?? 0) +
    " " +
    t("common.units.kilocalories");

  // CP-B6: linha "Alergias" e o convite único para quem marcou nut_free e
  // não cadastrou alergia. Fechado: gravado no usuário (allergyInviteDismissed);
  // se o PATCH falhar, fica escondido nesta sessão (fallback seguro: o
  // convite é só um atalho, nunca bloqueia nada).
  const profileAllergies = readProfileAllergies(profile ?? authUser);
  const allergyCount = countAllergens(profileAllergies);
  const allergiesSummary = allergyCount > 0
    ? t("allergies.profile.rowCount", { count: allergyCount })
    : t("allergies.profile.rowNone");
  const showAllergyInvite =
    !allergyInviteHidden &&
    !(profile?.allergyInviteDismissed ?? authUser?.allergyInviteDismissed ?? false) &&
    !hasAllergies(profileAllergies) &&
    (profile?.dietaryPreferences ?? authUser?.dietaryPreferences ?? []).includes("nut_free");

  const openAllergies = () => {
    navigation.getParent<RootNavigationProp<"Allergies">>()?.navigate("Allergies");
  };

  const dismissAllergyInvite = () => {
    setAllergyInviteHidden(true);
    updateUserProfile({ allergyInviteDismissed: true });
    api
      .patch("/users/me", { allergyInviteDismissed: true })
      .then(() => queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile }))
      .catch(() => {
        // Fica escondido nesta sessão; volta a aparecer só se o PATCH nunca gravar.
      });
  };

  const languageDisplayName = t(getLanguageKey(displayLanguage));
  const modelDisplay = getModelDisplay(displayModel, displayOwnership, displayOtherBlenderModel);
  const modelDisplayName = t(modelDisplay.key, modelDisplay.options);

  // ── Settings current values ───────────────────────────────────────────────

  function getCurrentEditValue(type: EditSettingType): EditSettingValue {
    switch (type) {
      case "model":
        return getBlenderOptionKey(displayModel, displayOwnership);
      case "goal":
        return displayGoal;
      case "fat":
        // CP-N2.1: sem meta salva, a mesma meta derivada que o resto do app
        // usa (resolveDailyTargets), não mais um 67 fixo.
        return resolveDailyTargets({
          dailyCalorieTarget: profile?.dailyCalorieTarget ?? authUser?.dailyCalorieTarget ?? 0,
          dailyProteinTarget: profile?.dailyProteinTarget ?? authUser?.dailyProteinTarget ?? 0,
          dailyFatTarget: profile?.dailyFatTarget ?? authUser?.dailyFatTarget ?? null,
        }).fat;
      case "unitSystem":
        return displayUnitSystem;
      case "language":
        return displayLanguage;
      case "theme":
        return themeMode;
    }
  }

  // ── Handlers ─────────────────────────────────────────────────────────────

  const handleConfirmEdit = useCallback(
    async (nextValue: EditSettingValue, details?: EditSettingDetails) => {
      if (!editingType) return;

      // Tema é preferência 100% local — sem campo no backend (ver
      // updateUserSchema em packages/shared/src/schemas/user.ts) e sem
      // chamada de API, ao contrário de unitSystem/language.
      if (editingType === "theme") {
        if (isThemeMode(nextValue)) setThemeMode(nextValue);
        setEditingType(null);
        return;
      }

      // Opção de liquidificador escolhida — modelo e posse vão sempre juntos;
      // o texto de "outro modelo" só quando a posse é 'other' (vazio limpa).
      const nextValueKey = String(nextValue);
      const modelOption =
        editingType === "model" && isBlenderOptionKey(nextValueKey)
          ? resolveBlenderOption(nextValueKey)
          : null;
      const otherBlenderModelText = details?.otherBlenderModel.trim() ?? "";

      let body: Record<string, unknown>;
      switch (editingType) {
        case "model":
          if (!modelOption) return;
          body = {
            blendiModel: modelOption.blendiModel,
            blendiOwnership: modelOption.blendiOwnership,
            ...(modelOption.blendiOwnership === "other" && {
              otherBlenderModel: otherBlenderModelText,
            }),
          };
          break;
        case "goal":
          body = { goal: nextValue };
          break;
        case "fat":
          body = { dailyFatTarget: Number(nextValue) };
          break;
        case "unitSystem":
          body = { unitSystem: nextValue };
          break;
        case "language":
          body = { preferredLanguage: nextValue };
          break;
        default:
          return;
      }

      try {
        const response = await api.patch<GoalPatchResponse | undefined>("/users/me", body);
        if (editingType === "goal" || editingType === "fat") {
          // CP-N2.2: objetivo e gordura mudam a meta do dia (Home e Diário).
          await invalidateAfterGoalChange(queryClient);
        } else {
          await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
        }

        switch (editingType) {
          case "model":
            if (modelOption) {
              updateUserProfile({
                blendiModel: modelOption.blendiModel,
                blendiOwnership: modelOption.blendiOwnership,
                otherBlenderModel:
                  modelOption.blendiOwnership === "other" && otherBlenderModelText.length > 0
                    ? otherBlenderModelText
                    : null,
              });
            }
            break;
          case "goal": {
            // Trocar o goal recalcula as metas no backend (proteína sempre; com
            // Weight Loss, também as calorias, já que o weightGoal vira 'lose').
            // O usuário local recebe as metas devolvidas no PATCH, porque
            // WeeklyReport/History leem dele, e não da query. Só os campos
            // numéricos que vieram na resposta são aplicados.
            updateUserProfile({
              goal: nextValue as UserGoal,
              ...pickReturnedTargets(response?.data?.data?.user),
            });
            break;
          }
          case "fat":
            updateUserProfile({ dailyFatTarget: Number(nextValue) });
            break;
          case "unitSystem":
            updateUserProfile({ unitSystem: nextValue as "metric" | "imperial" });
            break;
          case "language":
            updateUserProfile({ locale: nextValue as SupportedLocale });
            await changeLocale(nextValue as SupportedLocale);
            break;
        }

        // Invalidate AI cache when model or goal change — old cached recipes
        // may no longer match the user hardware or nutritional target.
        if (editingType === "model" || editingType === "goal") {
          try {
            await api.delete("/pulse-ai/cache");
          } catch {
            // best effort
          }
        }
      } catch (error) {
        const translationKey = axios.isAxiosError(error)
          ? getAxiosErrorTranslationKey(error)
          : "errors.network_internal_server_error";
        showToast(t(translationKey));
      } finally {
        setEditingType(null);
      }
    },
    [editingType, queryClient, updateUserProfile, changeLocale, t, setThemeMode],
  );

  const handleUploadProcessedProfilePhoto = useCallback(
    async (sourceUri: string) => {
      if (!displayUserId) {
        showToast(profilePhotoActionCopy.photoError);
        return;
      }

      let processedPhoto: {
        previewUri: string;
        imageBase64: string;
      };

      try {
        processedPhoto = await processProfilePhoto(sourceUri);
      } catch (error) {
        if (error instanceof Error && error.message === "PROFILE_PHOTO_TOO_LARGE") {
          showToast(profilePhotoActionCopy.photoTooLarge);
          return;
        }

        showToast(profilePhotoActionCopy.photoError);
        return;
      }

      showToast(profilePhotoActionCopy.uploadingPhoto);
      setProfilePhotoPreviewUri(processedPhoto.previewUri);
      setIsProfilePhotoLoading(true);

      try {
        const response = await api.post<ProfilePhotoMutationResponse>("/users/profile-photo", {
          imageBase64: processedPhoto.imageBase64,
          fileType: PROFILE_PHOTO_FILE_TYPE,
        });

        const nextUpdatedAt = response.data.data.user.profilePhotoUpdatedAt ?? new Date().toISOString();

        cacheProfilePhoto(displayUserId, {
          imageBase64: processedPhoto.imageBase64,
          mimeType: PROFILE_PHOTO_MIME_TYPE,
          profilePhotoUpdatedAt: nextUpdatedAt,
        });

        updateUserProfile({
          hasProfilePhoto: response.data.data.user.hasProfilePhoto,
          profilePhotoUpdatedAt: nextUpdatedAt,
          profilePhoto: undefined,
        });

        setProfilePhotoPreviewUri(null);
        await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
        showToast(profilePhotoActionCopy.photoUpdated);
      } catch {
        setProfilePhotoPreviewUri(null);
        showToast(profilePhotoActionCopy.photoError);
      } finally {
        setIsProfilePhotoLoading(false);
      }
    },
    [displayUserId, profilePhotoActionCopy.photoError, profilePhotoActionCopy.photoTooLarge, profilePhotoActionCopy.photoUpdated, profilePhotoActionCopy.uploadingPhoto, queryClient, updateUserProfile],
  );

  const handleTakePhoto = useCallback(async () => {
    const permission = await ImagePicker.requestCameraPermissionsAsync();

    if (!permission.granted) {
      showToast(profilePhotoActionCopy.cameraPermissionDenied);
      return;
    }

    // CP-C3b: falha ao abrir a câmera (ex.: sem app de câmera) vira aviso,
    // não promessa rejeitada sem tratamento.
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 1,
        allowsEditing: false,
      });
    } catch {
      showToast(profilePhotoActionCopy.photoError);
      return;
    }

    if (!result.canceled && result.assets[0]?.uri) {
      await handleUploadProcessedProfilePhoto(result.assets[0].uri);
    }
  }, [handleUploadProcessedProfilePhoto, profilePhotoActionCopy.cameraPermissionDenied, profilePhotoActionCopy.photoError]);

  // CP-C3b: seletor do sistema (PHPicker no iOS, Photo Picker no Android) —
  // o usuário escolhe uma foto sem o app pedir acesso à galeria inteira.
  const handleChooseFromGallery = useCallback(async () => {
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 1,
        allowsEditing: false,
      });
    } catch {
      showToast(profilePhotoActionCopy.photoError);
      return;
    }

    if (!result.canceled && result.assets[0]?.uri) {
      await handleUploadProcessedProfilePhoto(result.assets[0].uri);
    }
  }, [handleUploadProcessedProfilePhoto, profilePhotoActionCopy.photoError]);

  const handleRemovePhoto = useCallback(() => {
    Alert.alert(
      profilePhotoActionCopy.removePhotoConfirm,
      undefined,
      [
        {
          text: t("common.actions.cancel"),
          style: "cancel",
        },
        {
          text: profilePhotoActionCopy.removePhoto,
          style: "destructive",
          onPress: () => {
            void (async () => {
              if (!displayUserId) {
                showToast(profilePhotoActionCopy.photoError);
                return;
              }

              setProfilePhotoPreviewUri(null);
              setIsProfilePhotoLoading(true);

              try {
                const response = await api.delete<ProfilePhotoMutationResponse>("/users/profile-photo");
                clearProfilePhotoCache(displayUserId);
                updateUserProfile({
                  hasProfilePhoto: false,
                  profilePhotoUpdatedAt: response.data.data.user.profilePhotoUpdatedAt ?? null,
                  profilePhoto: undefined,
                });
                await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.userProfile });
                showToast(profilePhotoActionCopy.photoRemoved);
              } catch {
                showToast(profilePhotoActionCopy.photoError);
              } finally {
                setIsProfilePhotoLoading(false);
              }
            })();
          },
        },
      ],
    );
  }, [displayUserId, profilePhotoActionCopy.photoError, profilePhotoActionCopy.photoRemoved, profilePhotoActionCopy.removePhoto, profilePhotoActionCopy.removePhotoConfirm, queryClient, t, updateUserProfile]);

  const openProfilePhotoOptions = useCallback(() => {
    const options = [
      profilePhotoActionCopy.takePhoto,
      profilePhotoActionCopy.chooseFromGallery,
    ];

    if (displayHasProfilePhoto) {
      options.push(profilePhotoActionCopy.removePhoto);
    }

    options.push(t("common.actions.cancel"));

    const cancelButtonIndex = options.length - 1;
    const destructiveButtonIndex = displayHasProfilePhoto ? options.indexOf(profilePhotoActionCopy.removePhoto) : undefined;

    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: profilePhotoActionCopy.title,
          options,
          cancelButtonIndex,
          destructiveButtonIndex,
        },
        (buttonIndex) => {
          if (buttonIndex === 0) {
            void handleTakePhoto();
            return;
          }

          if (buttonIndex === 1) {
            void handleChooseFromGallery();
            return;
          }

          if (displayHasProfilePhoto && buttonIndex === destructiveButtonIndex) {
            handleRemovePhoto();
          }
        },
      );

      return;
    }

    Alert.alert(profilePhotoActionCopy.title, undefined, [
      {
        text: profilePhotoActionCopy.takePhoto,
        onPress: () => {
          void handleTakePhoto();
        },
      },
      {
        text: profilePhotoActionCopy.chooseFromGallery,
        onPress: () => {
          void handleChooseFromGallery();
        },
      },
      ...(displayHasProfilePhoto
        ? [
            {
              text: profilePhotoActionCopy.removePhoto,
              style: "destructive" as const,
              onPress: handleRemovePhoto,
            },
          ]
        : []),
      {
        text: t("common.actions.cancel"),
        style: "cancel",
      },
    ]);
  }, [displayHasProfilePhoto, handleChooseFromGallery, handleRemovePhoto, handleTakePhoto, profilePhotoActionCopy, t]);

  const handleSignOut = useCallback(() => {
    Alert.alert(
      t("me.signOut.title"),
      t("me.signOut.message"),
      [
        {
          text: t("common.actions.cancel"),
          style: "cancel",
        },
        {
          text: t("me.signOut.confirm"),
          style: "destructive",
          onPress: () => {
            // CP-N0.3a: logout() limpa cache, marca de onboarding e os demais
            // dados da conta no aparelho (ponto único, também no forçado).
            void logout();
          },
        },
      ],
    );
  }, [t, logout]);

  const handleDeleteAccount = useCallback(async () => {
    // Erro aqui propaga pra DeleteAccountSheet (não é capturado) — o sheet
    // permanece aberto com a mensagem de erro, sem tocar em onboarding/
    // queryClient/sessão, exatamente como no backend: exclusão parcial
    // nunca pode acontecer nem no estado local.
    await deleteAccount();

    // CP-N0.3a: deleteAccount() já limpou cache e dados da conta no aparelho.
    showToast(t("me.deleteAccount.successMessage"));
  }, [deleteAccount, t]);

  const handleShareWeekly = useCallback(async () => {
    if (!canShareWeekly || isWeeklyShareLoading) {
      return;
    }

    setIsWeeklyShareLoading(true);

    try {
      const [blendHistory, supplementHistory] = await Promise.all([
        queryClient.ensureQueryData<BlendHistoryData>({
          queryKey: weeklyBlendQueryKey,
          queryFn: () => getBlendHistory(weeklyHistoryRange.from, weeklyHistoryRange.to, 1, 7),
          staleTime: CACHE_CONFIG.BLEND_HISTORY_TTL,
          retry: 1,
        }),
        queryClient.ensureQueryData<SupplementHistoryData>({
          queryKey: weeklySupplementQueryKey,
          queryFn: () => getSupplementHistory(weeklyHistoryRange.from, weeklyHistoryRange.to),
          staleTime: CACHE_CONFIG.BLEND_HISTORY_TTL,
          retry: 1,
        }),
      ]);

      setPendingWeeklyShare({
        weekStart: weeklyHistoryRange.from,
        weekEnd: weeklyHistoryRange.to,
        totalBlends: blendHistory.summary.blendCount,
        averageDailyProtein: blendHistory.summary.averageDailyProtein,
        currentStreak: profile?.currentStreak ?? 0,
        supplementAdherenceRate: supplementHistory.summary.averageAdherence * 100,
      });
    } catch {
      setIsWeeklyShareLoading(false);
      showToast(t("me.weeklyShare.error"));
    }
  }, [
    canShareWeekly,
    isWeeklyShareLoading,
    profile?.currentStreak,
    queryClient,
    t,
    weeklyBlendQueryKey,
    weeklyHistoryRange.from,
    weeklyHistoryRange.to,
    weeklySupplementQueryKey,
  ]);

  // ── Cores dependentes de tema ────────────────────────────────────────────
  const CARD_BACKGROUND = colors.overlay.plum[7];
  const CARD_BORDER = colors.overlay.plum[10];
  const DIVIDER_COLOR = colors.overlay.plum[6];
  const SWITCH_UNDERLAY = colors.overlay.plum[4];
  const VALUE_COLOR = colors.overlay.plum[55];
  const CHEVRON_COLOR = colors.overlay.plum[30];
  const PLAN_BADGE_FREE_BG = colors.overlay.plum[8];
  const PLAN_BADGE_FREE_BORDER = colors.overlay.plum[12];
  const LEVEL_PROGRESS_TRACK_COLOR = colors.overlay.plum[8];
  const HEADER_ACTION_BACKGROUND = colors.overlay.plum[6];
  const HEADER_ACTION_BORDER = colors.overlay.plum[12];
  const HEADER_ACTION_ICON_COLOR = colors.overlay.plum[92];
  const PROFILE_PHOTO_LOADING_OVERLAY = colors.overlay.plum[28];

  const styles = StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background.primary,
    },
    scrollContent: {
      paddingBottom: spacing['6xl'],
    },

    // ── Header
    header: {
      paddingHorizontal: spacing['3xl'],
      width: "100%",
      alignItems: "center",
    },
    headerActionsRow: {
      width: "100%",
      flexDirection: "row",
      justifyContent: "flex-start",
      marginBottom: spacing.lg,
    },
    headerActionsLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: ME_LAYOUT.headerActionsLeftGap,
    },
    headerActionButton: {
      width: ME_LAYOUT.headerActionButtonWidth,
      height: ME_LAYOUT.headerActionButtonHeight,
      borderRadius: ME_LAYOUT.headerActionButtonBorderRadius,
      backgroundColor: HEADER_ACTION_BACKGROUND,
      borderWidth: sizes.hairline,
      borderColor: HEADER_ACTION_BORDER,
      alignItems: "center",
      justifyContent: "center",
    },
    headerActionButtonPressed: {
      opacity: ME_LAYOUT.headerActionButtonPressedOpacity,
    },
    headerActionButtonDisabled: {
      opacity: ME_LAYOUT.headerActionButtonDisabledOpacity,
    },
    photoWrapper: {
      width: ME_LAYOUT.photoWrapperWidth,
      height: ME_LAYOUT.photoWrapperHeight,
      alignSelf: "center",
      alignItems: "center",
      justifyContent: "flex-start",
    },
    photoTouchable: {
      width: PROFILE_PHOTO_SIZE,
      height: PROFILE_PHOTO_SIZE,
    },
    photo: {
      width: PROFILE_PHOTO_SIZE,
      height: PROFILE_PHOTO_SIZE,
      borderRadius: PROFILE_PHOTO_SIZE / 2,
      borderWidth: ME_LAYOUT.photoBorderWidth,
      borderColor: colors.brand.pulse,
    },
    photoLoadingOverlay: {
      position: "absolute",
      top: 0,
      left: 0,
      width: PROFILE_PHOTO_SIZE,
      height: PROFILE_PHOTO_SIZE,
      borderRadius: PROFILE_PHOTO_SIZE / 2,
      backgroundColor: PROFILE_PHOTO_LOADING_OVERLAY,
      alignItems: "center",
      justifyContent: "center",
    },
    photoCameraBadge: {
      position: "absolute",
      right: 0,
      bottom: 0,
      width: PROFILE_PHOTO_CAMERA_BADGE_SIZE,
      height: PROFILE_PHOTO_CAMERA_BADGE_SIZE,
      borderRadius: PROFILE_PHOTO_CAMERA_BADGE_SIZE / 2,
      backgroundColor: colors.brand.pulse,
      alignItems: "center",
      justifyContent: "center",
    },
    planBadge: {
      position: "absolute",
      right: 0,
      bottom: 4,
      borderRadius: ME_LAYOUT.planBadgeBorderRadius,
      paddingHorizontal: spacing.md,
      paddingVertical: ME_LAYOUT.planBadgePaddingVertical,
      borderWidth: sizes.hairline,
    },
    planBadgeFree: {
      backgroundColor: PLAN_BADGE_FREE_BG,
      borderColor: PLAN_BADGE_FREE_BORDER,
    },
    planBadgePro: {
      backgroundColor: PLAN_BADGE_PRO_BG,
      borderColor: PLAN_BADGE_PRO_BORDER,
    },
    planBadgeText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: ME_LAYOUT.planBadgeTextFontSize,
      fontWeight: fontWeights.medium,
    },
    displayName: {
      marginTop: spacing.lg,
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.xl,
      fontWeight: fontWeights.bold,
      textAlign: "center",
    },
    displayEmail: {
      marginTop: spacing.sm,
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      textAlign: "center",
    },
    memberSince: {
      marginTop: spacing.sm,
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      textAlign: "center",
      opacity: LABEL_OPACITY,
    },

    // ── Stats
    statsSection: {
      marginTop: spacing['3xl'],
      paddingHorizontal: spacing.xl,
    },
    statsGrid: {
      gap: ME_LAYOUT.statsGridGap,
    },
    statsRow: {
      flexDirection: "row",
      gap: spacing.md,
    },

    // ── Level progress
    levelSection: {
      marginTop: spacing.xl,
      paddingHorizontal: spacing.xl,
    },
    levelCard: {
      backgroundColor: CARD_BACKGROUND,
      borderWidth: sizes.hairline,
      borderColor: CARD_BORDER,
      borderRadius: ME_LAYOUT.levelCardBorderRadius,
      padding: spacing.xl,
    },
    levelCardName: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: ME_LAYOUT.levelCardNameFontSize,
      fontWeight: fontWeights.bold,
    },
    levelProgressTrack: {
      marginTop: ME_LAYOUT.levelProgressTrackMarginTop,
      width: '100%',
      height: ME_LAYOUT.levelProgressTrackHeight,
      borderRadius: ME_LAYOUT.levelProgressTrackBorderRadius,
      backgroundColor: LEVEL_PROGRESS_TRACK_COLOR,
      overflow: 'hidden',
    },
    levelProgressFill: {
      height: ME_LAYOUT.levelProgressFillHeight,
      borderRadius: ME_LAYOUT.levelProgressFillBorderRadius,
      backgroundColor: colors.brand.pulse,
    },
    levelNextCopy: {
      marginTop: ME_LAYOUT.levelNextCopyMarginTop,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.regular,
      opacity: LEVEL_NEXT_COPY_OPACITY,
    },

    // ── Badges
    badgesSection: {
      marginTop: spacing['3xl'],
      paddingHorizontal: spacing.xl,
    },
    sectionTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.lg,
      fontWeight: fontWeights.bold,
    },
    badgesSubtitle: {
      marginTop: spacing.sm,
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      opacity: LABEL_OPACITY,
    },
    badgeList: {
      marginTop: spacing.lg,
    },
    badgeColumnWrapper: {
      gap: ME_LAYOUT.badgeColumnWrapperGap,
      marginBottom: ME_LAYOUT.badgeColumnWrapperMarginBottom,
    },

    // ── Notification preferences
    notificationsSection: {
      marginTop: spacing['3xl'],
      paddingHorizontal: spacing.xl,
    },
    notificationsSectionHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: ME_LAYOUT.notificationsSectionHeaderGap,
      marginBottom: spacing.md,
    },
    notificationsSectionTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: ME_LAYOUT.notificationsSectionTitleFontSize,
      fontWeight: fontWeights.bold,
    },
    timeRowTouchable: {
      borderRadius: borderRadius.md,
    },
    timeRow: {
      minHeight: ME_LAYOUT.timeRowMinHeight,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.lg,
      paddingHorizontal: spacing.lg,
    },
    timeRowLabel: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: ME_LAYOUT.timeRowLabelFontSize,
      fontWeight: fontWeights.medium,
      lineHeight: ME_LAYOUT.timeRowLabelLineHeight,
    },
    timeRowValue: {
      flexDirection: "row",
      alignItems: "center",
      gap: ME_LAYOUT.timeRowValueGap,
      maxWidth: "52%",
    },
    timeRowValueText: {
      color: VALUE_COLOR,
      fontFamily: fonts.body,
      fontSize: ME_LAYOUT.timeRowValueTextFontSize,
      fontWeight: fontWeights.regular,
      lineHeight: ME_LAYOUT.timeRowValueTextLineHeight,
      textAlign: "right",
    },

    // ── Settings
    settingsSection: {
      marginTop: spacing['3xl'],
      paddingHorizontal: spacing.xl,
    },
    allergyInvite: {
      marginBottom: spacing.xl,
      padding: spacing.xl,
      gap: spacing.md,
      borderRadius: borderRadius.lg,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.warning[42],
      backgroundColor: colors.overlay.warning[8],
    },
    allergyInviteHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
    },
    allergyInviteTitle: {
      flex: 1,
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
    allergyInviteClose: {
      width: sizes.touchTarget,
      height: sizes.touchTarget,
      alignItems: "center",
      justifyContent: "center",
    },
    allergyInviteBody: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      lineHeight: ME_LAYOUT.allergyInviteBodyLineHeight,
    },
    allergyInviteCta: {
      alignSelf: "flex-start",
      minHeight: sizes.touchTarget,
      justifyContent: "center",
      borderRadius: borderRadius.md,
      borderWidth: sizes.hairline,
      borderColor: colors.overlay.warning[42],
      paddingHorizontal: spacing.xl,
    },
    allergyInviteCtaLabel: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },
    settingsCard: {
      backgroundColor: CARD_BACKGROUND,
      borderWidth: sizes.hairline,
      borderColor: CARD_BORDER,
      borderRadius: borderRadius.lg,
      overflow: "hidden",
    },
    settingsTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes.lg,
      fontWeight: fontWeights.bold,
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.xl,
      paddingBottom: spacing.md,
    },
    divider: {
      height: ME_LAYOUT.dividerHeight,
      backgroundColor: DIVIDER_COLOR,
      marginHorizontal: spacing.xl,
    },

    // ── Complete profile (CP-B.1)
    completeProfileSection: {
      marginTop: spacing['2xl'],
      paddingHorizontal: spacing.xl,
    },
    completeProfileCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.lg,
      backgroundColor: COMPLETE_PROFILE_CARD_BG,
      borderWidth: sizes.hairline,
      borderColor: COMPLETE_PROFILE_CARD_BORDER,
      borderRadius: borderRadius.lg,
      padding: spacing.xl,
    },
    completeProfileTextBlock: {
      flex: 1,
      gap: spacing.xs,
    },
    completeProfileTitle: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontWeight: fontWeights.semibold,
      fontSize: fontSizes.sm,
    },
    completeProfileDescription: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
    },

    // ── Upgrade
    upgradeSection: {
      marginTop: spacing['3xl'],
      paddingHorizontal: spacing.xl,
    },
    upgradeCard: {
      backgroundColor: UPGRADE_CARD_BG,
      borderWidth: sizes.hairline,
      borderColor: UPGRADE_CARD_BORDER,
      borderRadius: borderRadius.lg,
      padding: spacing['2xl'],
      gap: spacing.lg,
    },
    upgradeTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: ME_LAYOUT.upgradeTitleFontSize,
      fontWeight: fontWeights.bold,
    },
    benefitRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
    },
    benefitText: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      flex: 1,
    },
    upgradePrice: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      opacity: PRICE_OPACITY,
    },
    restoreButton: {
      alignSelf: "center",
      paddingTop: spacing.xs,
      paddingBottom: spacing.sm,
      paddingHorizontal: spacing.md,
    },
    restoreButtonText: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },

    // ── Pro card
    proSection: {
      marginTop: spacing['3xl'],
      paddingHorizontal: spacing.xl,
    },
    proCard: {
      backgroundColor: CARD_BACKGROUND,
      borderWidth: sizes.hairline,
      borderColor: CARD_BORDER,
      borderRadius: borderRadius.lg,
      padding: spacing.xl,
    },
    proRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.lg,
    },
    proTextBlock: {
      flex: 1,
    },
    proTitle: {
      color: colors.text.primary,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
    proDescription: {
      marginTop: spacing.xs,
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      opacity: LABEL_OPACITY,
    },

    // ── Footer
    footer: {
      marginTop: spacing['4xl'],
      paddingHorizontal: spacing['3xl'],
      alignItems: "center",
    },
    signOutButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.md,
    },
    signOutText: {
      color: colors.brand.pulse,
      fontFamily: fonts.body,
      fontSize: fontSizes.md,
      fontWeight: fontWeights.medium,
    },
    deleteAccountButton: {
      marginTop: spacing['2xl'],
      paddingTop: spacing.xl,
      borderTopWidth: 1,
      borderTopColor: colors.overlay.plum[10],
      alignItems: "center",
      justifyContent: "center",
    },
    deleteAccountText: {
      color: colors.feedback.error,
      fontFamily: fonts.body,
      fontSize: fontSizes.sm,
      fontWeight: fontWeights.medium,
    },
    versionText: {
      marginTop: spacing['3xl'],
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: ME_LAYOUT.versionTextFontSize,
      opacity: VERSION_OPACITY,
    },
    legalRow: {
      marginTop: spacing.md,
      flexDirection: "row",
      alignItems: "center",
    },
    legalLink: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: ME_LAYOUT.legalLinkFontSize,
      opacity: TERMS_OPACITY,
      textDecorationLine: "underline",
    },
    legalSeparator: {
      color: colors.text.secondary,
      fontFamily: fonts.body,
      fontSize: ME_LAYOUT.legalSeparatorFontSize,
      opacity: TERMS_OPACITY,
    },
  });

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <View style={styles.root}>
      <AuroraBackground intensity="reduced" />

      <ScrollView
        ref={tutorialScrollRef}
        removeClippedSubviews={true}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + 20 },
        ]}
      >
        {/* ── Header ──────────────────────────────────────────────────────── */}
        <View style={styles.header}>
          <View style={styles.headerActionsRow}>
            <View style={styles.headerActionsLeft}>
              {navigation.canGoBack() ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    navigation.goBack();
                  }}
                  style={styles.headerActionButton}
                >
                  <Ionicons color={HEADER_ACTION_ICON_COLOR} name="chevron-back" size={sizes.iconMd} />
                </Pressable>
              ) : null}

              {canShareWeekly ? (
                <Pressable
                  accessibilityLabel={t("share.shareWeek")}
                  accessibilityRole="button"
                  disabled={isWeeklyShareLoading}
                  onPress={() => {
                    void handleShareWeekly();
                  }}
                  style={({ pressed }) => [
                    styles.headerActionButton,
                    pressed ? styles.headerActionButtonPressed : null,
                    isWeeklyShareLoading ? styles.headerActionButtonDisabled : null,
                  ]}
                >
                  {isWeeklyShareLoading ? (
                    <ActivityIndicator color={HEADER_ACTION_ICON_COLOR} size="small" />
                  ) : (
                    <Ionicons color={HEADER_ACTION_ICON_COLOR} name="share-social-outline" size={ME_LAYOUT.iconMedium} />
                  )}
                </Pressable>
              ) : null}

              <TutorialAnchor id="me.weeklyReport">
                <Pressable
                  accessibilityLabel={t("weeklyReport.title")}
                  accessibilityRole="button"
                  onPress={() => {
                    navigation.getParent<RootNavigationProp<"WeeklyReport">>()?.navigate("WeeklyReport");
                  }}
                  style={({ pressed }) => [
                    styles.headerActionButton,
                    pressed ? styles.headerActionButtonPressed : null,
                  ]}
                >
                  <Ionicons color={HEADER_ACTION_ICON_COLOR} name="bar-chart-outline" size={ME_LAYOUT.iconMedium} />
                </Pressable>
              </TutorialAnchor>
            </View>
          </View>

          <View style={styles.photoWrapper}>
            <TouchableOpacity
              accessibilityLabel={profilePhotoActionCopy.title}
              accessibilityRole="button"
              activeOpacity={0.9}
              onPress={openProfilePhotoOptions}
              style={styles.photoTouchable}
            >
              <ProfilePhoto
                userId={displayUserId ?? undefined}
                fullName={displayName}
                hasProfilePhoto={displayHasProfilePhoto}
                profilePhotoUpdatedAt={displayProfilePhotoUpdatedAt}
                size={PROFILE_PHOTO_SIZE}
                previewImageUri={profilePhotoPreviewUri}
                imageStyle={styles.photo}
              />

              {isProfilePhotoLoading ? (
                <View style={styles.photoLoadingOverlay}>
                  <ActivityIndicator color={colors.text.inverse} size="small" />
                </View>
              ) : null}

              <View style={styles.photoCameraBadge}>
                <Ionicons
                  color={colors.text.inverse}
                  name="camera"
                  size={PROFILE_PHOTO_CAMERA_ICON_SIZE}
                />
              </View>
            </TouchableOpacity>

            <View
              style={[
                styles.planBadge,
                isPro ? styles.planBadgePro : styles.planBadgeFree,
              ]}
            >
              <Text style={styles.planBadgeText}>
                {isPro
                  ? t("home.proPlan")
                  : t("home.freePlan")}
              </Text>
            </View>
          </View>

          <Text numberOfLines={2} style={styles.displayName}>{displayName}</Text>
          <Text style={styles.displayEmail}>{displayEmail}</Text>
          {memberSinceStr ? (
            <Text style={styles.memberSince}>
              {t("me.memberSince", { date: memberSinceStr })}
            </Text>
          ) : null}
        </View>

        {/* ── Complete profile (CP-B.1) ──────────────────────────────────── */}
        {!hasRealBodyProfile ? (
          <View style={styles.completeProfileSection}>
            <TouchableOpacity
              accessibilityRole="button"
              activeOpacity={0.85}
              onPress={() => {
                navigation.getParent<RootNavigationProp<"CompleteProfile">>()?.navigate("CompleteProfile");
              }}
              style={styles.completeProfileCard}
            >
              <Ionicons name="alert-circle-outline" size={ME_LAYOUT.iconLarge} color={colors.feedback.warning} />
              <View style={styles.completeProfileTextBlock}>
                <Text style={styles.completeProfileTitle}>{t("me.completeProfile.title")}</Text>
                <Text style={styles.completeProfileDescription}>{t("me.completeProfile.description")}</Text>
              </View>
              <Ionicons name="chevron-forward" size={ME_LAYOUT.iconMedium} color={colors.text.tertiary} />
            </TouchableOpacity>
          </View>
        ) : null}

        {/* ── Stats ───────────────────────────────────────────────────────── */}
        <TutorialAnchor id="me.level">
          <View style={styles.statsSection}>
            <View style={styles.statsGrid}>
              <View style={styles.statsRow}>
                <StatCard
                  icon="flash-outline"
                  iconColor={colors.brand.pulse}
                  value={String(profile?.currentStreak ?? 0)}
                  label={t("me.currentStreak")}
                  isLoading={isMeProfileLoading}
                />
                <StatCard
                  icon="cafe-outline"
                  iconColor={colors.text.primary}
                  value={String(profile?.blendCount ?? 0)}
                  label={t("me.totalBlends")}
                  isLoading={isMeProfileLoading}
                />
              </View>
              <View style={styles.statsRow}>
                <StatCard
                  icon="trophy-outline"
                  iconColor={LONGEST_STREAK_COLOR}
                  value={String(profile?.longestStreak ?? 0)}
                  label={t("me.longestStreak")}
                  isLoading={isMeProfileLoading}
                />
                <StatCard
                  icon="star"
                  iconColor={LONGEST_STREAK_COLOR}
                  value={String(levelInfo.level)}
                  label={t("me.level")}
                  isLoading={isMeProfileLoading}
                />
              </View>
            </View>
          </View>

          {/* ── Level progress ──────────────────────────────────────────────── */}
          <View style={styles.levelSection}>
            <View style={styles.levelCard}>
              <Text style={styles.levelCardName}>
                {t(levelInfo.levelNameKey as TranslationKey, { level: levelInfo.level })}
              </Text>

              <View style={styles.levelProgressTrack}>
                <Animated.View
                  style={[
                    styles.levelProgressFill,
                    {
                      width: levelProgressAnim.interpolate({
                        inputRange: [0, 1],
                        outputRange: ['0%', '100%'],
                      }),
                    },
                  ]}
                />
              </View>

              <Text style={styles.levelNextCopy}>
                {t('gamification.xpToNextLevel', {
                  xp: formatCount(levelInfo.xpToNextLevel),
                  levelName: t(nextLevelInfo.levelNameKey as TranslationKey, {
                    level: nextLevelInfo.level,
                  }),
                })}
              </Text>
            </View>
          </View>
        </TutorialAnchor>

        {/* ── Badges ──────────────────────────────────────────────────────── */}
        <TutorialAnchor id="me.badges" style={styles.badgesSection}>
          <Text style={styles.sectionTitle}>
            {t("me.badges.title")}
          </Text>
          <Text style={styles.badgesSubtitle}>
            {t("me.badges.subtitle")}
          </Text>
          <FlatList
            data={userBadges}
            keyExtractor={(item) => item.id}
            numColumns={4}
            horizontal={false}
            scrollEnabled={false}
            columnWrapperStyle={styles.badgeColumnWrapper}
            renderItem={({ item }) => (
              <BadgeCard
                badge={item}
                onPress={() => {
                  setSelectedBadge(item);
                }}
              />
            )}
            style={styles.badgeList}
          />
        </TutorialAnchor>

        {/* ── Settings ────────────────────────────────────────────────────── */}
        <View style={styles.settingsSection}>
          {showAllergyInvite ? (
            <View style={styles.allergyInvite} testID="allergy-invite">
              <View style={styles.allergyInviteHeader}>
                <Ionicons name="shield-checkmark-outline" size={ME_LAYOUT.iconMedium} color={colors.feedback.warning} />
                <Text style={styles.allergyInviteTitle} accessibilityRole="header">{t("allergies.invite.title")}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("allergies.invite.dismiss")}
                  hitSlop={spacing.md}
                  onPress={dismissAllergyInvite}
                  style={styles.allergyInviteClose}
                  testID="allergy-invite-dismiss"
                >
                  <Ionicons name="close" size={ME_LAYOUT.iconMedium} color={colors.text.secondary} />
                </Pressable>
              </View>
              <Text style={styles.allergyInviteBody}>{t("allergies.invite.body")}</Text>
              <Pressable
                accessibilityRole="button"
                onPress={openAllergies}
                style={styles.allergyInviteCta}
                testID="allergy-invite-cta"
              >
                <Text style={styles.allergyInviteCtaLabel}>{t("allergies.invite.cta")}</Text>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.settingsCard}>
            <Text style={styles.settingsTitle}>
              {t("me.settings")}
            </Text>

            {/* Nome e sobrenome (teste no build EAS 25-26/11). Conta "a
                confirmar" (nome do e-mail): a linha avisa e abre a edição. */}
            <SettingRow
              label={t("me.name.rowLabel")}
              value={nameNeedsConfirmation ? t("me.name.confirmShort") : displayName}
              onPress={() => {
                navigation.getParent<RootNavigationProp<"ProfileName">>()?.navigate("ProfileName");
              }}
            />
            <View style={styles.divider} />

            <TutorialAnchor id="me.modelGoal">
              <SettingRow
                label={t(resolveBlenderTextKey("profile.fields.model", displayOwnership))}
                value={modelDisplayName}
                onPress={() => { setEditingType("model"); }}
              />
              <View style={styles.divider} />

              <SettingRow
                label={t("profile.fields.goal")}
                value={t(getGoalKey(displayGoal))}
                onPress={() => { setEditingType("goal"); }}
              />
            </TutorialAnchor>
            <View style={styles.divider} />

            <TutorialAnchor id="me.nutritionGoals">
              <SettingRow
                label={t("nutritionGoals.rowLabel")}
                value={nutritionGoalsSummary}
                onPress={() => {
                  navigation.getParent<RootNavigationProp<"NutritionGoals">>()?.navigate("NutritionGoals");
                }}
              />
            </TutorialAnchor>
            <View style={styles.divider} />

            <TutorialAnchor id="me.allergies">
              <SettingRow
                label={t("allergies.profile.rowLabel")}
                value={allergiesSummary}
                onPress={openAllergies}
              />
            </TutorialAnchor>
            <View style={styles.divider} />

            {/* CP-N3.4 — Privacidade: consentimento de dados de saúde. */}
            <SettingRow
              label={t("consent.privacy.rowLabel")}
              value={t(
                authUser?.healthDataConsent?.status === "granted"
                  ? "consent.privacy.statusGranted"
                  : authUser?.healthDataConsent?.status === "declined"
                    ? "consent.privacy.statusDeclined"
                    : "consent.privacy.statusPending",
              )}
              onPress={() => {
                navigation.getParent<RootNavigationProp<"HealthDataPrivacy">>()?.navigate("HealthDataPrivacy");
              }}
            />
            <View style={styles.divider} />

            {/*
              Meta de gordura escondida até o consumo de gordura ser
              rastreado em algum lugar do app — hoje nenhum anel/card/gráfico
              mostra progresso contra essa meta, ao contrário de
              proteína/carboidrato/calorias (ver
              docs/fixes/cp-a.8-dailyfattarget-criacao-de-conta-e-campo-mobile.md).
              Backend (dailyFatTarget calculado/validado/editável via
              EditSettingSheet) continua intacto; só esta entrada de UI foi
              retirada. Descomentar quando o consumo existir.

              <SettingRow
                label={t("profile.fields.fat_target")}
                value={formatCount(profile?.dailyFatTarget ?? authUser?.dailyFatTarget ?? 0) + t("common.units.grams")}
                onPress={() => { setEditingType("fat"); }}
              />
              <View style={styles.divider} />
            */}

            <TutorialAnchor id="me.preferences">
              <SettingRow
                label={t("profile.unitSystem")}
                value={t(
                  displayUnitSystem === "metric"
                    ? "me.metric"
                    : "me.imperial",
                )}
                onPress={() => { setEditingType("unitSystem"); }}
              />
              <View style={styles.divider} />

              <SettingRow
                label={t("profile.language.label")}
                value={languageDisplayName}
                onPress={() => { setEditingType("language"); }}
              />
              <View style={styles.divider} />

              <SettingRow
                label={t("me.theme.label")}
                value={t(THEME_MODE_LABEL_KEYS[isThemeMode(themeMode) ? themeMode : "system"])}
                onPress={() => { setEditingType("theme"); }}
              />
            </TutorialAnchor>
            <View style={styles.divider} />

            {/* CP-N3.5: abre a página Tutoriais (tour completo e um por tema). */}
            <TutorialAnchor id="me.replay">
              <SettingRow
                label={t("tutorial.replayRow")}
                value=""
                onPress={() => {
                  navigation.getParent<RootNavigationProp<"Tutorials">>()?.navigate("Tutorials");
                }}
              />
            </TutorialAnchor>
          </View>
        </View>

        {/* ── Notification Preferences ────────────────────────────────────── */}
        <View style={styles.notificationsSection}>
          <View style={styles.notificationsSectionHeader}>
            <Ionicons
              name="notifications-outline"
              size={sizes.iconSm}
              color={colors.brand.pulse}
            />
            <Text style={styles.notificationsSectionTitle}>
              {t("me.notifications.title")}
            </Text>
          </View>

          <View style={styles.settingsCard}>
            {notificationPreferenceRows.map((row, index) => (
              <View key={row.key}>
                <SwitchRow
                  label={row.label}
                  description={row.description}
                  value={row.value}
                  onValueChange={(value) => { togglePreference(row.key, value); }}
                />
                {index < notificationPreferenceRows.length - 1 ? (
                  <View style={styles.divider} />
                ) : null}
              </View>
            ))}
            <View style={styles.divider} />

            <TouchableHighlight
              accessibilityRole="button"
              onPress={() => { setEditingTime(true); }}
              style={styles.timeRowTouchable}
              underlayColor={SWITCH_UNDERLAY}
            >
              <View style={styles.timeRow}>
                <Text style={styles.timeRowLabel}>
                  {t("me.notifications.dailyPulseTime")}
                </Text>
                <View style={styles.timeRowValue}>
                  <Text style={styles.timeRowValueText}>
                    {formatDailyPulseTime(
                      dailyPulseTime.hour,
                      dailyPulseTime.minute,
                      displayUnitSystem,
                    )}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={sizes.iconSm}
                    color={CHEVRON_COLOR}
                  />
                </View>
              </View>
            </TouchableHighlight>
          </View>
        </View>

        {/* ── Upgrade / Pro ───────────────────────────────────────────────── */}
        {isPro ? (
          <TutorialAnchor id="me.plan" style={styles.proSection}>
            <View style={styles.proCard}>
              <View style={styles.proRow}>
                <Ionicons
                  name="checkmark-circle"
                  size={sizes.iconMd}
                  color={colors.brand.pulse}
                />
                <View style={styles.proTextBlock}>
                  <Text style={styles.proTitle}>
                    {t("me.isPro")}
                  </Text>
                  <Text style={styles.proDescription}>
                    {t("me.isProDescription")}
                  </Text>
                </View>
              </View>
            </View>
          </TutorialAnchor>
        ) : (
          <TutorialAnchor id="me.plan" style={styles.upgradeSection}>
            <View style={styles.upgradeCard}>
              <Text style={styles.upgradeTitle}>
                {t("me.upgrade.title")}
              </Text>

              {(["benefit1", "benefit2", "benefit3"] as const).map((key) => (
                <View key={key} style={styles.benefitRow}>
                  <Ionicons
                    name="checkmark-circle"
                    size={sizes.iconSm}
                    color={colors.brand.pulse}
                  />
                  <Text style={styles.benefitText}>
                    {t(("me.upgrade." + key) as TranslationKey)}
                  </Text>
                </View>
              ))}

              <Text style={styles.upgradePrice}>
                {upgradePriceSummary}
              </Text>

              <AuthButton
                loading={false}
                onPress={() => {
                  navigation.getParent<RootNavigationProp<"Upgrade">>()?.navigate("Upgrade", { trigger: "settings" });
                }}
              >
                {t("me.upgrade.button")}
              </AuthButton>

              <TouchableOpacity
                accessibilityRole="button"
                disabled={isPurchaseBusy}
                onPress={() => {
                  void restoreProAccess();
                }}
                style={styles.restoreButton}
              >
                <Text style={styles.restoreButtonText}>{t("common.actions.restore")}</Text>
              </TouchableOpacity>
            </View>
          </TutorialAnchor>
        )}

        {/* ── Footer ──────────────────────────────────────────────────────── */}
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.signOutButton}
            onPress={handleSignOut}
            activeOpacity={0.7}
          >
            <Ionicons
              name="log-out-outline"
              size={ME_LAYOUT.iconMedium}
              color={colors.brand.pulse}
            />
            <Text style={styles.signOutText}>
              {t("me.signOut.title")}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.deleteAccountButton}
            onPress={() => { setIsDeleteAccountSheetVisible(true); }}
            activeOpacity={0.7}
          >
            <Text style={styles.deleteAccountText}>
              {t("me.deleteAccount.button")}
            </Text>
          </TouchableOpacity>

          <Text
            style={styles.versionText}
            testID="me-version-text"
            {...(showSourceMapTest && {
              onLongPress: handleSourceMapTestLongPress,
              delayLongPress: 1500,
            })}
          >
            {"v" + (Constants.expoConfig?.version ?? "1.0.0")}
          </Text>

          <View style={styles.legalRow}>
            <Text
              style={styles.legalLink}
              onPress={() => {
                void Linking.openURL("https://blendiblender.com/terms");
              }}
            >
              {t("auth.termsOfService")}
            </Text>
            <Text style={styles.legalSeparator}> · </Text>
            <Text
              style={styles.legalLink}
              onPress={() => {
                void Linking.openURL("https://blendiblender.com/privacy");
              }}
            >
              {t("auth.privacyPolicy")}
            </Text>
          </View>
        </View>
      </ScrollView>

      {/* ── Sheets (fora do ScrollView para overlay correto) ────────────── */}
      <BadgeDetailSheet
        badge={selectedBadge}
        onClose={() => {
          setSelectedBadge(null);
        }}
      />

      <TimeWheelSheet
        visible={editingTime}
        initialHour={dailyPulseTime.hour}
        initialMinute={dailyPulseTime.minute}
        onConfirm={updateDailyPulseTime}
        onClose={() => { setEditingTime(false); }}
      />

      {editingType !== null ? (
        <EditSettingSheet
          type={editingType}
          currentValue={getCurrentEditValue(editingType)}
          currentOtherBlenderModel={editingType === "model" ? displayOtherBlenderModel : null}
          blendiOwnership={displayOwnership}
          onConfirm={(val, details) => {
            void handleConfirmEdit(val, details);
          }}
          onClose={() => {
            setEditingType(null);
          }}
        />
      ) : null}

      {isDeleteAccountSheetVisible ? (
        <DeleteAccountSheet
          onConfirm={handleDeleteAccount}
          onClose={() => { setIsDeleteAccountSheetVisible(false); }}
        />
      ) : null}

      {pendingWeeklyShare ? (
        <WeeklyShareCard
          ref={weeklyShareCardRef}
          weekStart={pendingWeeklyShare.weekStart}
          weekEnd={pendingWeeklyShare.weekEnd}
          totalBlends={pendingWeeklyShare.totalBlends}
          averageDailyProtein={pendingWeeklyShare.averageDailyProtein}
          currentStreak={pendingWeeklyShare.currentStreak}
          supplementAdherenceRate={pendingWeeklyShare.supplementAdherenceRate}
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

