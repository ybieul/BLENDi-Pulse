// CP-R1 (decisão 3) — Mapa ÚNICO ação → ícone do redesign. As telas cobertas
// pela guarda (packages/shared/src/redesign/redesign.guard.test.ts) não
// importam @expo/vector-icons nem escrevem nome de ícone: usam <AppIcon
// name="…"> com uma chave daqui. Ícone novo entra NESTE arquivo.
import type { ComponentProps } from 'react';
import { Ionicons } from '@expo/vector-icons';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

export const APP_ICONS = {
  // ── Navegação ──
  back: 'chevron-back',
  forward: 'chevron-forward',
  close: 'close',
  more: 'ellipsis-horizontal',
  add: 'add',
  check: 'checkmark',
  lock: 'lock-closed',
  info: 'information-circle-outline',
  warning: 'warning-outline',
  copy: 'copy-outline',
  edit: 'create-outline',
  trash: 'trash-outline',
  offline: 'cloud-offline-outline',
  star: 'star',
  time: 'time-outline',
  // ── Abas ──
  tabHome: 'home-outline',
  tabHomeActive: 'home',
  tabDiary: 'book-outline',
  tabDiaryActive: 'book',
  tabPulseAi: 'chatbubble-ellipses-outline',
  tabPulseAiActive: 'chatbubble-ellipses',
  tabMe: 'person-outline',
  tabMeActive: 'person',
  // ── Registro ("+") ──
  dietMeal: 'restaurant-outline',
  quickLog: 'create-outline',
  userFood: 'nutrition-outline',
  savedMeal: 'bookmark-outline',
  water: 'water-outline',
  waterFilled: 'water',
  blend: 'flash-outline',
  camera: 'camera-outline',
  // ── Diário ──
  readOnly: 'eye-outline',
  settings: 'settings-outline',
  report: 'document-text-outline',
  // ── Dieta ──
  targets: 'flag-outline',
  dayTypes: 'calendar-outline',
  starOutline: 'star-outline',
  error: 'alert-circle',
  alert: 'alert-circle-outline',
  clear: 'close-circle-outline',
  // ── Home ──
  streak: 'flame',
  supplement: 'medkit-outline',
  // ── Quick Start ──
  protocolGym: 'barbell-outline',
  protocolMoms: 'heart-outline',
  protocolBeach: 'sunny-outline',
  protocolTravel: 'airplane-outline',
} as const satisfies Record<string, IoniconName>;

export type AppIconName = keyof typeof APP_ICONS;

export interface AppIconProps {
  name: AppIconName;
  size: number;
  color: string;
  testID?: string;
}

/** Ícone do mapa. Decorativo: quem dá sentido é o rótulo do botão em volta. */
export function AppIcon({ name, size, color, testID }: AppIconProps) {
  return (
    <Ionicons
      name={APP_ICONS[name]}
      size={size}
      color={color}
      testID={testID}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
