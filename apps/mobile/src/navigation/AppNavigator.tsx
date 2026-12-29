import { useCallback, useEffect, useRef } from 'react';
import { View, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BlendScreen } from '../screens/BlendScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { MeScreen } from '../screens/MeScreen';
import { RegisterProvider } from '../features/register/RegisterProvider';
import { BlendReturnTabContext, type ReturnTab } from '../features/register/registerContext';
import { PulseAINavigator } from './PulseAINavigator';
import { TrackNavigator } from './TrackNavigator';

import {
  fontSizes,
  fonts,
  fontWeights,
  sizes,
  surface,
  surfaceShadows,
} from '@blendi/shared';
import { AppIcon, type AppIconName } from '../components/surface/icons';
import { useAppTranslation } from '../hooks/useAppTranslation';
import { useColors } from '../hooks/useColors';
import { TutorialAnchor } from '../features/tutorial/TutorialAnchor';
import { RegisterTabButton } from './RegisterTabButton';
import type { AppTabParamList } from './types';
import { cancelPendingMissionRefetch } from '../utils/xp.utils';
import {
  BLEND_ICON_SIZE,
  BLEND_SHELL_SIZE,
  getTabBarMetrics,
  TAB_BAR_PADDING_TOP,
  TAB_ITEM_PADDING_VERTICAL,
} from './tabBarMetrics';

const Tab = createBottomTabNavigator<AppTabParamList>();

const TAB_ICONS: Record<keyof AppTabParamList, { active: AppIconName; inactive: AppIconName }> = {
  Home: { active: 'tabHomeActive', inactive: 'tabHome' },
  PulseAI: { active: 'tabPulseAiActive', inactive: 'tabPulseAi' },
  // CP-N2.2: a rota Blend não tem aba; o lugar dela é o botão "+ Registrar".
  Blend: { active: 'add', inactive: 'add' },
  // CP-N2.1: a aba virou Diário (rota segue "Track").
  Track: { active: 'tabDiaryActive', inactive: 'tabDiary' },
  Me: { active: 'tabMeActive', inactive: 'tabMe' },
};
const GRADIENT_START = { x: 0, y: 0 };
const GRADIENT_END = { x: 1, y: 1 };

const TAB_LABELS = {
  Home: 'navigation.home',
  PulseAI: 'navigation.pulseAI',
  Blend: 'register.button',
  Track: 'navigation.track',
  Me: 'navigation.me',
} as const;

export function AppNavigator() {
  // CP-N2.3 (achado #13): a árvore logada saiu — o 2º refetch das missões
  // agendado não dispara mais.
  useEffect(() => () => cancelPendingMissionRefetch(), []);
  const colors = useColors();
  const { t } = useAppTranslation();
  const insets = useSafeAreaInsets();
  const metrics = getTabBarMetrics(insets.bottom);

  const palette = colors.surface;
  const styles = StyleSheet.create({
    tabBar: {
      height: metrics.height,
      paddingTop: TAB_BAR_PADDING_TOP,
      paddingBottom: metrics.paddingBottom,
      borderTopWidth: sizes.hairline,
      borderTopColor: palette.tabBorder,
      backgroundColor: palette.tabBar,
    },
    tabItem: {
      paddingVertical: TAB_ITEM_PADDING_VERTICAL,
    },
    tabBarLabel: {
      fontFamily: fonts.body,
      fontSize: fontSizes.xs,
      fontWeight: fontWeights.medium,
    },
    blendIconBox: metrics.blendIconBox,
    // CP-R1: anel da cor do fundo em volta do círculo (recorta a barra) + sombra.
    blendIconShell: {
      width: BLEND_SHELL_SIZE,
      height: BLEND_SHELL_SIZE,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: BLEND_SHELL_SIZE / 2,
      backgroundColor: palette.tabCenterRing,
    },
    blendCircle: {
      width: surface.tabBar.center,
      height: surface.tabBar.center,
      borderRadius: surface.tabBar.center / 2,
      alignItems: 'center',
      justifyContent: 'center',
      ...surfaceShadows.tabCenter,
    },
  });

  // CP-N2.2: de que aba a pessoa foi para o Blend (o voltar dele leva a ela).
  const lastTabRef = useRef<ReturnTab>('Home');
  const getReturnTab = useCallback(() => lastTabRef.current, []);

  // CP-C2: o tutorial guiado fica por cima das abas. CP-N3.5: o
  // TutorialProvider subiu para o RootNavigator (envolve o stack raiz), para a
  // página Tutoriais (rota da raiz) enxergar o motor.
  return (
      <RegisterProvider>
        <BlendReturnTabContext.Provider value={getReturnTab}>
          <Tab.Navigator
            initialRouteName="Home"
            screenListeners={({ route }) => ({
              focus: () => {
                if (route.name !== 'Blend') lastTabRef.current = route.name;
              },
            })}
            screenOptions={({ route }) => {
              const isRegisterButton = route.name === 'Blend';
              const iconNames = TAB_ICONS[route.name];

              return {
                headerShown: false,
                tabBarActiveTintColor: palette.tabActive,
                tabBarInactiveTintColor: palette.tabInactive,
                tabBarStyle: styles.tabBar,
                tabBarItemStyle: styles.tabItem,
                tabBarLabelStyle: styles.tabBarLabel,
                tabBarHideOnKeyboard: true,
                tabBarLabel: t(TAB_LABELS[route.name]),
                tabBarAccessibilityLabel: t(TAB_LABELS[route.name]),
                // O item inteiro (ícone + rótulo, ≥ 44 pt) é a área de toque. Com a
                // tela do Blend aberta, NENHUM botão da barra fica marcado.
                ...(isRegisterButton && {
                  tabBarIconStyle: styles.blendIconBox,
                  tabBarActiveTintColor: palette.tabInactive,
                  tabBarButton: (props) => <RegisterTabButton style={props.style}>{props.children}</RegisterTabButton>,
                }),
                tabBarIcon: ({ color, focused, size }) => {
                  const iconName = focused ? iconNames.active : iconNames.inactive;

                  if (isRegisterButton) {
                    const shell = (
                      <View style={styles.blendIconShell} testID="tab-register-shell">
                        <LinearGradient
                          colors={palette.primary.colors}
                          start={GRADIENT_START}
                          end={GRADIENT_END}
                          style={styles.blendCircle}
                        >
                          <AppIcon name={iconName} size={BLEND_ICON_SIZE} color={palette.primaryText} />
                        </LinearGradient>
                      </View>
                    );
                    // CP-N3.5 — âncora do tutorial no círculo do "+": ele sobe
                    // para fora do item da barra (margem negativa), então a
                    // âncora no item inteiro deixava o destaque deslocado.
                    // A barra desenha o ícone duas vezes no mesmo lugar
                    // (focused true/false, troca por opacidade): a âncora vai
                    // só na cópia focused=false, que sempre existe.
                    return focused ? shell : <TutorialAnchor id="register.button">{shell}</TutorialAnchor>;
                  }

                  return <AppIcon name={iconName} size={size} color={color} />;
                },
              };
            }}
          >
            {/* CP-R1: ordem do mockup (Início, Diário, + Registrar, Pulse AI,
                Perfil). Só a posição dos botões mudou: rotas e destinos iguais. */}
            <Tab.Screen name="Home" component={HomeScreen} />
            <Tab.Screen name="Track" component={TrackNavigator} />
            <Tab.Screen name="Blend" component={BlendScreen} />
            <Tab.Screen name="PulseAI" component={PulseAINavigator} />
            <Tab.Screen name="Me" component={MeScreen} />
          </Tab.Navigator>
        </BlendReturnTabContext.Provider>
      </RegisterProvider>
  );
}
