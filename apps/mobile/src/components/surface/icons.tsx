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
  // ── CP-R2 · Perfil ──
  share: 'share-social-outline',
  weeklyReport: 'bar-chart-outline',
  person: 'person-outline',
  goal: 'trophy-outline',
  allergy: 'shield-checkmark-outline',
  privacy: 'lock-closed-outline',
  theme: 'contrast-outline',
  language: 'language-outline',
  units: 'speedometer-outline',
  notifications: 'notifications-outline',
  tutorial: 'help-circle-outline',
  plan: 'diamond-outline',
  signOut: 'log-out-outline',
  checkCircle: 'checkmark-circle',
  circleOutline: 'ellipse-outline',
  cameraFilled: 'camera',
  badgeBlend: 'barbell-outline',
  badgeStreak: 'flash-outline',
  badgeEarly: 'star-outline',
  // CP-R2 (ajustes): cada modelo com o seu; o fallback é só para conquista
  // que o app ainda não conhece (badgeIconOf).
  badgeModelBurst: 'flame-outline',
  badgeModelProPlus: 'diamond-outline',
  badgeModelSteel: 'shield-outline',
  badgeModelLite: 'leaf-outline',
  badgeFallback: 'ribbon-outline',
  // ── CP-R2 · Pulse AI, Pantry e Blend ──
  pulseAi: 'sparkles',
  send: 'arrow-forward',
  heart: 'heart',
  heartOutline: 'heart-outline',
  history: 'time-outline',
  favorites: 'bookmark-outline',
  remove: 'remove',
  refresh: 'refresh',
  images: 'images-outline',
  flash: 'flash',
  flashOff: 'flash-off',
  cup: 'cafe-outline',
  chat: 'chatbubble-ellipses-outline',
  chatActive: 'chatbubble-ellipses',
  scan: 'scan-outline',
  scanActive: 'scan',
  mic: 'mic-outline',
  cart: 'cart-outline',
  alcohol: 'wine-outline',
  newChat: 'add-circle-outline',
  expand: 'chevron-down',
  collapse: 'chevron-up',
  archive: 'archive-outline',
  radioOn: 'radio-button-on',
  radioOff: 'radio-button-off',
  search: 'search',
  shield: 'shield-checkmark-outline',
  // ── CP-R3 · Login, onboarding e paywall ──
  eye: 'eye-outline',
  eyeOff: 'eye-off-outline',
  mail: 'mail-outline',
  password: 'lock-closed-outline',
  success: 'checkmark-circle',
  // Opções do onboarding (quadrado de ícone do OptionCard, como no mockup).
  goalMuscle: 'barbell-outline',
  goalWellness: 'heart-outline',
  goalEnergy: 'flash-outline',
  goalRecovery: 'moon-outline',
  goalWeightLoss: 'trending-down-outline',
  planNutritionist: 'medkit-outline',
  planSelf: 'create-outline',
  planNone: 'close-circle-outline',
  modelOther: 'help-circle-outline',
  modelNone: 'bag-handle-outline',
  // Perfil → Tutoriais (mesmos desenhos de antes do CP-R3).
  tutorialFull: 'play-circle-outline',
  topicRegister: 'add-circle-outline',
  topicDiet: 'nutrition-outline',
  topicBlend: 'timer-outline',
  topicPulseAi: 'sparkles-outline',
  // ── CP-R9 · Listas de compras (mesmos desenhos de antes) ──
  clearChecked: 'checkmark-done-outline',
  importFavorites: 'download-outline',
  // Fila de envio (PendingQueueNotice): os mesmos desenhos de antes.
  queueUpload: 'cloud-upload-outline',
  queueUserFood: 'basket-outline',
  // Relatório semanal (bloco 4): os mesmos desenhos de antes.
  shareOutline: 'share-outline',
  lockOutline: 'lock-closed-outline',
  // ── CP-R9 · Folhas da dieta ──
  skipped: 'remove-circle-outline',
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
