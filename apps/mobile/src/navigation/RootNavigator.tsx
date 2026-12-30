import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { fontSizes, fonts, spacing } from '@blendi/shared';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { useAuthStore } from '../store/auth.store';
import { useNetworkStore } from '../store/network.store';
import {
  INITIAL_HEALTH_CONSENT_GATE_STATE,
  nextHealthConsentGateState,
} from '../features/consent/healthConsentGateDecision';
import { HealthDataConsentGateScreen } from '../features/consent/HealthDataConsentGateScreen';
import { TutorialProvider } from '../features/tutorial/TutorialProvider';
import { TutorialsScreen } from '../features/tutorial/TutorialsScreen';
import { HealthDataPrivacyScreen } from '../features/consent/HealthDataPrivacyScreen';
import { AppNavigator } from './AppNavigator';
import { AuthNavigator } from './AuthNavigator';
import { OnboardingNavigator } from './OnboardingNavigator';
import { CompleteProfileScreen } from '../screens/CompleteProfileScreen';
import { NutritionGoalsScreen } from '../screens/NutritionGoalsScreen';
import { AllergiesScreen } from '../screens/AllergiesScreen';
import { ProfileNameScreen } from '../screens/ProfileNameScreen';
import { UpgradeScreen } from '../screens/UpgradeScreen';
import { WeeklyReportScreen } from '../screens/WeeklyReportScreen';
import type { RootStackParamList } from './types';

const RootStack = createNativeStackNavigator<RootStackParamList>();

function NavigationSplashScreen() {
  const colors = useColors();
  const { t } = useAppTranslation();

  const splashStyles = StyleSheet.create({
    splashScreen: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing['2xl'],
      padding: spacing['4xl'],
      backgroundColor: colors.background.primary,
    },
    splashTitle: {
      color: colors.text.primary,
      fontFamily: fonts.display,
      fontSize: fontSizes['3xl'],
    },
  });

  return (
    <View style={splashStyles.splashScreen}>
      <Text style={splashStyles.splashTitle}>{t('common.appName')}</Text>
      <ActivityIndicator size="large" color={colors.surface.accentText} />
    </View>
  );
}

export function RootNavigator() {
  const colors = useColors();
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const isNewUser = useAuthStore((state) => state.isNewUser);
  const isRestoringSession = useAuthStore((state) => state.isRestoringSession);
  // CP-N3.4 (decisão 8; C3, C10): conta existente sem resposta ao
  // consentimento → UMA tela antes da Home, como ramo próprio (fora do
  // AppFlow: notificação aberta não pula). Só com rede CONFIRMADA e com a
  // sessão de pé (token) — offline o app abre normalmente; nunca prende.
  // Decidido uma vez por sessão (healthConsentGateDecision): a rede caindo
  // ou voltando nunca troca o ramo com o AppFlow montado.
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const needsHealthConsent = useAuthStore(
    (state) => state.user?.healthDataConsentRequired === true && state.accessToken !== null
  );
  const isOnline = useNetworkStore((state) => state.isConnected && state.isInternetReachable);
  const isNetworkKnown = useNetworkStore((state) => state.isNetworkKnown);
  const [gateState, setGateState] = useState(INITIAL_HEALTH_CONSENT_GATE_STATE);
  const nextGateState = nextHealthConsentGateState(gateState, {
    userId: isAuthenticated ? userId : null,
    isAppBranchReady: isAuthenticated && !isNewUser && !isRestoringSession,
    needsHealthConsent,
    isNetworkKnown,
    isOnline,
  });
  // Estado derivado guardado no próprio render (padrão do React para
  // "lembrar" a decisão): só muda quando a regra manda mudar.
  if (nextGateState !== gateState) setGateState(nextGateState);
  const showHealthConsentGate = nextGateState.branch === 'gate';
  // CP-N3.5: o tutorial liga só no ramo do app (AppFlow + rotas da raiz).
  const isAppBranch = isAuthenticated && !isNewUser && !showHealthConsentGate;

  if (isRestoringSession) {
    return <NavigationSplashScreen />;
  }

  const styles = StyleSheet.create({
    navigatorContent: {
      backgroundColor: colors.background.primary,
    },
  });

  // CP-N3.5: o TutorialProvider envolve o stack raiz inteiro (sempre o mesmo
  // nó, para trocar de ramo não remontar a navegação); `active` liga o motor
  // só no ramo do app. Assim a página Tutoriais (rota da raiz) lê o motor.
  return (
    <TutorialProvider active={isAppBranch}>
    <RootStack.Navigator
      screenOptions={{
        headerShown: false,
        animation: 'fade',
        contentStyle: styles.navigatorContent,
      }}
    >
      {isAuthenticated ? isNewUser ? (
        <RootStack.Screen name="OnboardingFlow" component={OnboardingNavigator} />
      ) : showHealthConsentGate ? (
        <RootStack.Screen name="HealthDataConsentGate" component={HealthDataConsentGateScreen} />
      ) : (
        <>
          <RootStack.Screen name="AppFlow" component={AppNavigator} />
          <RootStack.Screen name="Upgrade" component={UpgradeScreen} />
          <RootStack.Screen name="WeeklyReport" component={WeeklyReportScreen} />
          <RootStack.Screen name="CompleteProfile" component={CompleteProfileScreen} />
          <RootStack.Screen name="NutritionGoals" component={NutritionGoalsScreen} />
          <RootStack.Screen name="Allergies" component={AllergiesScreen} />
          <RootStack.Screen name="ProfileName" component={ProfileNameScreen} />
          <RootStack.Screen name="HealthDataPrivacy" component={HealthDataPrivacyScreen} />
          <RootStack.Screen name="Tutorials" component={TutorialsScreen} />
        </>
      ) : (
        <RootStack.Screen name="AuthFlow" component={AuthNavigator} />
      )}
    </RootStack.Navigator>
    </TutorialProvider>
  );
}