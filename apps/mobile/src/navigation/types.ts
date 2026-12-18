import type { PaywallTrigger } from '@blendi/shared';
import type { CompositeNavigationProp, RouteProp } from '@react-navigation/native';
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import type {
  BottomTabNavigationProp,
  BottomTabScreenProps,
} from '@react-navigation/bottom-tabs';
import type { NavigatorScreenParams } from '@react-navigation/native';
import type {
  BlendiModel,
  BlendiOwnership,
  DietaryPreference,
  LocalDate,
  PlanFollowingAnswer,
  PulseAiRecipe,
  UserGoal,
} from '@blendi/shared';
import type { FoodPickerTarget } from '../features/diet/model/foodPickerResult';
import type { ConversationDetail } from '../services/conversation.service';
import type { PulseAITabsNavigationProp } from './PulseAITabNavigator';

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
  VerifyOtp: { email: string };
  ResetPassword: { resetToken: string };
};

export type RootStackParamList = {
  AuthFlow: undefined;
  OnboardingFlow: undefined;
  AppFlow: NavigatorScreenParams<AppTabParamList> | undefined;
  /** CP-N2.3 — trigger: de onde o paywall foi aberto (paywall_viewed). */
  // CP-N2.3: obrigatório — toda entrada diz o que abriu o paywall (paywall_viewed).
  Upgrade: { trigger: PaywallTrigger };
  WeeklyReport: undefined;
  CompleteProfile: undefined;
  NutritionGoals: undefined;
  /** CP-B6: alergias do perfil (linha do Me e convite único). */
  Allergies: undefined;
  ProfileName: undefined;
  /**
   * CP-N3.4 — consentimento de dados de saúde para conta existente que ainda
   * não respondeu (ou versão antiga). Ramo próprio do RootNavigator, ANTES da
   * Home e fora do AppFlow: notificação aberta não pula a tela (C10).
   */
  HealthDataConsentGate: undefined;
  /** CP-N3.4 — Perfil → Privacidade: ver e mudar o consentimento. */
  HealthDataPrivacy: undefined;
  /** CP-N3.5 — Perfil → Tutoriais: tour completo e um tour por tema. */
  Tutorials: undefined;
};

/**
 * CP-D2 — De onde a pessoa abriu o Pantry Scanner (propriedade `source` do
 * evento pantry_scanner_opened). Nunca dado pessoal.
 */
export type PantryScannerOpenSource = 'tab' | 'home_card' | 'daily_recipe' | 'deep_link';

/**
 * CP-D2 — Abas do topo do Pulse AI ("Pulse AI" | "Pantry Scanner"). As duas
 * telas ficam montadas ao alternar (estado preservado); o Pantry só monta na
 * primeira abertura.
 */
export type PulseAITabParamList = {
  PulseAIChat:
    | { prefilledMessage: string | null; conversation?: undefined }
    | { prefilledMessage?: undefined; conversation: ConversationDetail }
    | undefined;
  PantryScanner: { source?: PantryScannerOpenSource } | undefined;
};

export type PulseAIStackParamList = {
  /** CP-D2: as abas do topo (chat e Pantry); Favoritos e Histórico abrem por cima. */
  PulseAITabs: NavigatorScreenParams<PulseAITabParamList> | undefined;
  Favorites: undefined;
  ConversationHistory: undefined;
};

/** CP-N2.1 — Segmentos do Diário (aba Track). */
export type DiarySegment = 'day' | 'progress' | 'lists';

export type TrackStackParamList = {
  /**
   * CP-N2.1 — o Diário sempre abre em Dia; `segment` abre outro uma vez
   * (deep link do histórico, "criar lista", tutorial) e é limpo em seguida.
   * History e ShoppingLists deixaram de ser rotas (viraram segmentos).
   */
  TrackMain: { segment?: DiarySegment; date?: LocalDate } | undefined;
  ManageStack: undefined;
  ShoppingListDetail: {
    listId: string;
    listName: string;
  };
  // ─── CP-N3.2 — Dieta (abertas pelo segmento Listas; voltar mantém Listas) ──
  /** Minha dieta. Dona do rascunho (model/dietDraftStore.ts): sair dela descarta. */
  DietPlan: undefined;
  /**
   * Editor de uma refeição do rascunho; sem mealId = refeição nova.
   * showErrors: aberto pelo "Revisar" do salvar que falhou — já mostra os erros.
   */
  DietMealEditor: { mealId?: string; showErrors?: boolean } | undefined;
  /** Metas declaradas (kcal, P, C, G — os 4 ou nenhum, D12). */
  DietTargets: undefined;
  /** Tipos de dia (Pro). */
  DietDayTypes: undefined;
  /** Meus alimentos. */
  UserFoods: undefined;
  /**
   * Formulário de alimento; sem userFoodId = novo. returnTo 'FoodPicker':
   * criado pelo "Criar novo alimento" do FoodPicker — ao salvar, volta para
   * o FoodPicker que já está na pilha com
   * StackActions.popTo('FoodPicker', { createdUserFoodId }, { merge: true })
   * (no React Navigation 7, navigate EMPILHARIA outro FoodPicker).
   */
  UserFoodForm: { userFoodId?: string; returnTo?: 'FoodPicker' } | undefined;
  /** Refeições salvas. */
  SavedMeals: undefined;
  /** Editor de refeição salva; sem savedMealId = nova. */
  SavedMealEditor: { savedMealId?: string } | undefined;
  /**
   * Escolher alimento (busca em Meus alimentos + quantidade e unidade). O
   * resultado volta pelo canal de features/diet/model/foodPickerResult.ts
   * (target.requestId). createdUserFoodId: alimento recém-criado no
   * UserFoodForm (returnTo 'FoodPicker'), já selecionado ao voltar.
   */
  FoodPicker: { target: FoodPickerTarget; createdUserFoodId?: string };
  /**
   * CP-N3.3 — "Comi algo diferente" de uma refeição da dieta no dia (G4).
   * optionId: a opção de base (itens iniciais). returnTo 'Home': aberto pelo
   * card "Hoje" — ao sair, volta para a Home (não para o Diário embaixo).
   */
  DietDeviation: { localDate: LocalDate; mealId: string; optionId?: string | null; returnTo?: 'Home' };
  /**
   * CP-N3.5 — Prévia do editor de refeição, só para o tutorial: refeição de
   * exemplo, somente leitura, nada é gravado. O motor do tutorial abre e tira.
   */
  DietMealPreview: undefined;
};

export type AppTabParamList = {
  Home: undefined;
  PulseAI: NavigatorScreenParams<PulseAIStackParamList> | undefined;
  Blend: { recipe?: PulseAiRecipe; favoriteId?: string } | undefined;
  Track: NavigatorScreenParams<TrackStackParamList> | undefined;
  Me: undefined;
};

export type OnboardingStackParamList = {
  OnboardingModel: undefined;
  OnboardingGoal: undefined;
  /** CP-N3.4 — "Você segue um plano alimentar?". */
  OnboardingPlanFollowing: undefined;
  OnboardingDiet: undefined;
  /** CP-N3.4 — consentimento de dados de saúde (antes de pedir o corpo). */
  OnboardingHealthConsent: undefined;
  OnboardingBody: undefined;
  OnboardingMacros: undefined;
  OnboardingBuildingPlan: OnboardingBuildingPlanParams;
};

/**
 * O que a tela "Montando seu plano" mostra: o que acabou de ser salvo no
 * PATCH /users/me. Vai por parâmetro da rota (e não lido do onboarding
 * store) porque o resetOnboarding() no fim da tela limpa o store.
 */
export type OnboardingBuildingPlanParams = {
  blendiModel: BlendiModel;
  blendiOwnership: BlendiOwnership;
  goal: UserGoal;
  dailyProteinTarget: number;
  dailyCalorieTarget: number;
  dailyCarbTarget: number;
  dietaryPreferences: DietaryPreference[];
  /** CP-N3.4 — resposta do plano alimentar (decide o card "Cadastrar minha dieta"). */
  planFollowing?: PlanFollowingAnswer | null;
};

export type AuthNavigationProp<RouteName extends keyof AuthStackParamList> =
  NativeStackNavigationProp<AuthStackParamList, RouteName>;

export type RootNavigationProp<RouteName extends keyof RootStackParamList> =
  NativeStackNavigationProp<RootStackParamList, RouteName>;

export type AuthRouteProp<RouteName extends keyof AuthStackParamList> = RouteProp<
  AuthStackParamList,
  RouteName
>;

export type AuthScreenProps<RouteName extends keyof AuthStackParamList> =
  NativeStackScreenProps<AuthStackParamList, RouteName>;

export type AppTabNavigationProp<RouteName extends keyof AppTabParamList> =
  BottomTabNavigationProp<AppTabParamList, RouteName>;

export type AppTabRouteProp<RouteName extends keyof AppTabParamList> = RouteProp<
  AppTabParamList,
  RouteName
>;

export type AppTabScreenProps<RouteName extends keyof AppTabParamList> =
  BottomTabScreenProps<AppTabParamList, RouteName>;

export type OnboardingNavigationProp<RouteName extends keyof OnboardingStackParamList> =
  NativeStackNavigationProp<OnboardingStackParamList, RouteName>;

export type OnboardingRouteProp<RouteName extends keyof OnboardingStackParamList> = RouteProp<
  OnboardingStackParamList,
  RouteName
>;

export type OnboardingScreenProps<RouteName extends keyof OnboardingStackParamList> =
  NativeStackScreenProps<OnboardingStackParamList, RouteName>;

export type PulseAIStackNavigationProp<RouteName extends keyof PulseAIStackParamList> =
  NativeStackNavigationProp<PulseAIStackParamList, RouteName>;

export type PulseAIStackScreenProps<RouteName extends keyof PulseAIStackParamList> =
  NativeStackScreenProps<PulseAIStackParamList, RouteName>;

/** CP-D2: tela de uma aba do topo do Pulse AI; navega também na pilha (Favoritos, Histórico). */
export type PulseAITabNavigationProp<RouteName extends keyof PulseAITabParamList> =
  CompositeNavigationProp<
    PulseAITabsNavigationProp<PulseAITabParamList, RouteName>,
    NativeStackNavigationProp<PulseAIStackParamList>
  >;

export type PulseAITabScreenProps<RouteName extends keyof PulseAITabParamList> = {
  navigation: PulseAITabNavigationProp<RouteName>;
  route: RouteProp<PulseAITabParamList, RouteName>;
};

export type TrackStackNavigationProp<RouteName extends keyof TrackStackParamList> =
  NativeStackNavigationProp<TrackStackParamList, RouteName>;

export type TrackStackScreenProps<RouteName extends keyof TrackStackParamList> =
  NativeStackScreenProps<TrackStackParamList, RouteName>;