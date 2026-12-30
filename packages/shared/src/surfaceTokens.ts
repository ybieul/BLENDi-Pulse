// CP-R1 — Tokens de SUPERFÍCIE do redesign (rodadas 1 a 3): cards, hero,
// controles, pílulas, folha e barra de abas. Mora ao lado de tokens.ts e
// datavizTokens.ts e entra em `Colors` como `colors.surface`, resolvido pelo
// tema (useColors). Os dois temas saem do MESMO formato: o claro é derivado
// do escuro (mesma hierarquia, cores invertidas), como no bloco 4.
//
// O que já existe NÃO é repetido aqui:
// • texto: colors.text.* (primary/secondary);
// • card: colors.dataviz.card / cardBorder (o mesmo card do Progresso);
// • séries de macro e água sobre o card: colors.dataviz.protein/carbs/fat/
//   water e waterGradient/waterTrack;
// • brilho do topo da tela: colors.dataviz.screenGlow (ScreenGlow);
// • âmbar/laranja do selo PRO: colors.premium.amber/amberDeep.
//
// Regras que o teste (surfaceTokens.test.ts) garante nos dois temas:
// • texto ≥ 4,5:1 sobre o hero (em cada parada do degradê), sobre o botão
//   principal e nas pílulas/segmentos ativos;
// • ícone/marca ≥ 3:1 sobre o próprio fundo (tons de ícone, rádio, aba).

import type { RadialGlowToken } from './datavizTokens';

/** Degradê com as paradas (locations do expo-linear-gradient). */
export interface GradientToken {
  colors: readonly [string, string, ...string[]];
  locations?: readonly [number, number, ...number[]];
}

/** Fundo translúcido + cor do ícone/texto de um quadrado de ícone. */
export interface ToneToken {
  bg: string;
  fg: string;
}

export type SurfaceToneKey = 'blue' | 'water' | 'amber' | 'green' | 'pink' | 'plum' | 'red';

/** Faixas das conquistas (CP-R2): a medalha ganha a cor da faixa mais alta conquistada. */
export type SurfaceMedalTier = 'bronze' | 'silver' | 'gold';

export interface SurfacePalette {
  // ── Superfícies ──
  /** Bloco dentro de um card (missão, quadro de meta, item de suplemento). */
  inner: string;
  /** Linha entre itens de uma lista dentro do card. */
  divider: string;
  /** Trilho de barras, anéis e cápsulas fora do hero. */
  track: string;
  /** Campo de texto (Editor, formulários do "+"). */
  field: string;
  fieldBorder: string;
  /** Folha de baixo para cima (painel do "+", formulários). */
  sheet: string;
  sheetBorder: string;
  /** Opção em grade dentro da folha (painel do "+"). */
  sheetTile: string;
  sheetTileBorder: string;
  /** Véu atrás da folha. */
  dim: string;
  /** CP-R9 — véu do tutorial em volta do recorte (mais fechado que o da folha; mesmos valores de antes). */
  tutorialDim: string;
  /** CP-R9 — faixa "Sem conexão" / "Conectado de novo" no topo, e o texto dela. */
  bannerOffline: string;
  bannerOnline: string;
  bannerText: string;
  /** Contorno tracejado (Planejado, "Copiar o dia", "+ Adicionar refeição"). */
  dashed: string;
  /** Texto apagado (metadados, aba inativa) — ≥ 4,5:1 sobre o fundo e o card. */
  textMuted: string;
  // ── Hero (card principal: plum escuro nos DOIS temas) ──
  hero: GradientToken;
  heroBorder: string;
  heroGlow: RadialGlowToken;
  heroText: string;
  heroTextSecondary: string;
  heroTrack: string;
  heroDivider: string;
  /** Pílula translúcida dentro do hero ("faltam 640"). */
  heroChip: string;
  /** Séries sobre o hero (o hero é escuro também no tema claro). */
  heroProtein: string;
  heroCarbs: string;
  heroFat: string;
  heroWater: string;
  heroRing: GradientToken;
  /** Meta batida sobre o hero (anel e gota): verde claro, ≥ 3:1 no plum. */
  heroGoalReached: string;
  /** Passou da meta de calorias: âmbar (nunca vermelho). */
  heroOver: string;
  // ── Controles ──
  /** Pílula/segmento ativo e inativo. */
  pillOn: string;
  pillOnText: string;
  pillOffBorder: string;
  /** Fundo do controle segmentado. */
  segmentTrack: string;
  /** Acento rosa translúcido (botão "+" da refeição, selo "Da nutricionista", XP). */
  accentBg: string;
  accentText: string;
  /** Botão principal (degradê) e o texto dele. */
  primary: GradientToken;
  primaryText: string;
  /** CP-R2 — botão de ação destrutiva (Excluir conta), com o mesmo texto do principal. */
  danger: GradientToken;
  /** Quadrado de ícone sobre o botão principal / hero. */
  onPrimarySquare: string;
  onPrimaryTextSecondary: string;
  /** Destaque "Refeição da dieta" no painel do "+". */
  dietHighlight: GradientToken;
  // ── Rádio (cartão de opção) ──
  optionOnBorder: string;
  optionOn: GradientToken;
  optionOffBorder: string;
  radioOff: string;
  // ── Estados de refeição (Hoje na dieta, Diário) ──
  markedBg: string;
  markedText: string;
  partialFill: string;
  partialText: string;
  // ── Home ──
  levelBar: GradientToken;
  avatar: GradientToken;
  avatarRing: string;
  proBadge: GradientToken;
  proBadgeText: string;
  streakBg: string;
  streakDone: string;
  streakToday: GradientToken;
  streakTodayGlow: string;
  streakFlame: string;
  streakFlameCore: string;
  missionDone: string;
  /** Fundo do bloco da missão feita (o bloco anima de `inner` para esta cor). */
  missionDoneBg: string;
  missionDoneText: string;
  xpBg: string;
  xpText: string;
  fridge: GradientToken;
  /** Cartões do Quick Start (sempre coloridos, texto branco). */
  protocolCards: readonly [GradientToken, GradientToken, GradientToken, GradientToken];
  protocolDeco: string;
  protocolSquare: string;
  protocolText: string;
  protocolTextSecondary: string;
  /** Selo sobre a foto da receita. */
  photoChip: string;
  photoChipText: string;
  /** Faixa da receita do dia (sem foto): degradê quente e o copo desenhado. */
  recipeBand: GradientToken;
  recipeGlass: string;
  recipeGlassBorder: string;
  recipeDrink: string;
  carouselDotOn: string;
  // ── Aviso (piso de calorias) ──
  warningBg: string;
  warningBorder: string;
  warningIcon: string;
  // ── Quadrados de ícone por tom ──
  tones: Record<SurfaceToneKey, ToneToken>;
  // ── Barra de abas ──
  tabBar: string;
  tabBorder: string;
  tabActive: string;
  tabActiveFill: string;
  tabInactive: string;
  /** Anel em volta do "+" (a cor do fundo, para "recortar" a barra). */
  tabCenterRing: string;
  // ── CP-R2 · Perfil ──
  /** Quadro dos números do hero (dias seguidos, blends, XP). */
  heroStatBg: string;
  /** Anel do nível em volta da foto (sobre o hero). */
  levelRing: GradientToken;
  /** Medalha conquistada: degradê por faixa, ícone e brilho. */
  medal: Record<SurfaceMedalTier, GradientToken>;
  medalIcon: string;
  medalGlow: Record<SurfaceMedalTier, string>;
  /** Interruptor (Notificações): trilho ligado/desligado e o botão. */
  switchOn: string;
  switchOff: string;
  switchThumb: string;
  // ── CP-R2 · Pantry ──
  /** Etiqueta escura sobre a foto ("Foto da geladeira"); texto em photoChipText. */
  photoLabel: string;
  /** Etiqueta clara sobre a foto ("Tirar outra"). */
  photoAction: string;
  photoActionText: string;
  // ── CP-R2 · Blend ──
  /** Anel do timer (degradê) e o brilho atrás dele. */
  timerRing: GradientToken;
  timerGlow: RadialGlowToken;
  // ── CP-R3 · Campo, passos, login e paywall ──
  /** Erro do campo de texto (mensagem e borda): ≥ 4,5:1 na tela e no campo
   *  (o feedback.error, #ef4444, fica em 3,76:1 no branco). */
  fieldError: string;
  /** Barra de passos do onboarding e do cadastro: passo feito/atual e o resto. */
  stepOn: string;
  stepOff: string;
  /** Botão "Continuar com o Google" — tema do Google (Sign-In branding):
   *  light no tema claro, dark no escuro. Cores do próprio Google. */
  googleButton: { bg: string; border: string; text: string };
  /** O "G" oficial, colorido (o Google proíbe a versão de uma cor só). */
  googleLogo: { blue: string; green: string; yellow: string; red: string };
  /** Estilo do botão nativo da Apple (HIG): white no fundo escuro, black no claro. */
  appleButtonStyle: 'white' | 'black';
  /** Topo do paywall (plum escuro nos dois temas) e o brilho âmbar do canto. */
  paywallHero: GradientToken;
  paywallGlow: RadialGlowToken;
  /** Selo de economia no cartão do plano anual. */
  saveBadge: string;
  saveBadgeText: string;
}

const PRIMARY: GradientToken = { colors: ['#ab55a3', '#8e4088'] };
const DANGER: GradientToken = { colors: ['#d92d20', '#b42318'] };
const HERO_RING: GradientToken = { colors: ['#f0a8e8', '#9a4893'] };
const LEVEL_BAR: GradientToken = { colors: ['#9a4893', '#f0a8e8'] };
const AVATAR: GradientToken = { colors: ['#c86bbf', '#6e2f69'] };
const PRO_BADGE: GradientToken = { colors: ['#f59e0b', '#f97316'] };
const STREAK_TODAY: GradientToken = { colors: ['#ffd08a', '#f59e0b'] };
const DIET_HIGHLIGHT: GradientToken = { colors: ['#9a4893', '#6e2f69'] };
const PROTOCOL_CARDS: SurfacePalette['protocolCards'] = [
  { colors: ['#c86bbf', '#7a3572'] },
  { colors: ['#c4651c', '#8f3612'] },
  { colors: ['#2f6fd8', '#1f3f99'] },
  { colors: ['#2f9e7a', '#1c5e4a'] },
];

/** Partes iguais nos dois temas (o hero e os cartões coloridos não mudam). */
const shared = {
  heroText: '#ffffff',
  heroProtein: '#ffe4fb',
  heroCarbs: '#ffe7b8',
  heroFat: '#d3e9ff',
  heroWater: '#d3e9ff',
  heroRing: HERO_RING,
  heroGoalReached: '#bbf7d0',
  heroOver: '#fde68a',
  primary: PRIMARY,
  danger: DANGER,
  primaryText: '#ffffff',
  onPrimarySquare: 'rgba(255,255,255,0.18)',
  onPrimaryTextSecondary: '#fbeef9',
  dietHighlight: DIET_HIGHLIGHT,
  optionOnBorder: '#c86bbf',
  optionOn: { colors: ['rgba(200,107,191,0.22)', 'rgba(154,72,147,0.10)'] },
  markedBg: '#fde7fa',
  markedText: '#2b1429',
  partialFill: '#c86bbf',
  partialText: '#ffffff',
  levelBar: LEVEL_BAR,
  avatar: AVATAR,
  avatarRing: 'rgba(240,168,232,0.5)',
  proBadge: PRO_BADGE,
  proBadgeText: '#2b1429',
  streakDone: '#f59e0b',
  streakToday: STREAK_TODAY,
  streakTodayGlow: 'rgba(245,158,11,0.55)',
  streakFlame: '#f59e0b',
  streakFlameCore: '#ffe3b8',
  missionDone: '#22c55e',
  protocolCards: PROTOCOL_CARDS,
  protocolDeco: 'rgba(255,255,255,0.16)',
  protocolSquare: 'rgba(255,255,255,0.22)',
  protocolText: '#ffffff',
  protocolTextSecondary: 'rgba(255,255,255,0.88)',
  photoChip: 'rgba(43,20,41,0.55)',
  photoChipText: '#ffffff',
  recipeBand: { colors: ['#f6c06a', '#e88f6a', '#b8578f'], locations: [0, 0.45, 1] },
  recipeGlass: 'rgba(255,255,255,0.28)',
  recipeGlassBorder: 'rgba(255,255,255,0.55)',
  recipeDrink: 'rgba(255,236,200,0.85)',
  carouselDotOn: '#c86bbf',
  warningIcon: '#f59e0b',
  // CP-R2
  heroStatBg: 'rgba(18,6,16,0.22)',
  levelRing: { colors: ['#fff0d6', '#ffe3b0'] },
  medal: {
    bronze: { colors: ['#f6c2ef', '#c86bbf'] },
    silver: { colors: ['#d3e9ff', '#7fb8f5'] },
    gold: { colors: ['#ffd08a', '#f59e0b'] },
  },
  medalIcon: '#2b1429',
  medalGlow: {
    bronze: 'rgba(240,168,232,0.35)',
    silver: 'rgba(127,184,245,0.35)',
    gold: 'rgba(245,158,11,0.4)',
  },
  switchThumb: '#ffffff',
  photoLabel: 'rgba(18,6,16,0.72)',
  photoAction: 'rgba(255,255,255,0.88)',
  photoActionText: '#2b1429',
  // CP-R3
  googleLogo: { blue: '#4285F4', green: '#34A853', yellow: '#FBBC05', red: '#EA4335' },
  // Mockup: #9a4893 → o subtítulo ficava em 4,18:1 no escuro; começa no fim do botão principal.
  paywallHero: { colors: ['#8e4088', '#5a2755'] },
  paywallGlow: { color: '#ffd08a', opacity: 0.35 },
  saveBadge: '#22c55e',
  saveBadgeText: '#06210f',
} as const;

export const darkSurface: SurfacePalette = {
  ...shared,
  inner: 'rgba(255,255,255,0.05)',
  divider: 'rgba(255,255,255,0.08)',
  track: 'rgba(255,255,255,0.1)',
  field: 'rgba(255,255,255,0.06)',
  fieldBorder: 'rgba(255,255,255,0.07)',
  sheet: '#4f2a4d',
  sheetBorder: 'rgba(255,255,255,0.07)',
  sheetTile: 'rgba(18,6,16,0.22)',
  sheetTileBorder: 'rgba(255,255,255,0.05)',
  dim: 'rgba(18,6,16,0.62)',
  tutorialDim: 'rgba(0,0,0,0.82)',
  bannerOffline: '#b42318',
  bannerOnline: '#15803d',
  bannerText: '#ffffff',
  dashed: '#a888a5',
  textMuted: '#bfa3bc',
  hero: { colors: ['#6a2e64', '#46203f', '#3d1f3b'], locations: [0, 0.55, 1] },
  heroBorder: 'rgba(255,255,255,0.1)',
  heroGlow: { color: '#f0a8e8', opacity: 0.35 },
  heroTextSecondary: '#ecd8e9',
  heroTrack: 'rgba(255,255,255,0.12)',
  heroDivider: 'rgba(255,255,255,0.12)',
  heroChip: 'rgba(255,255,255,0.16)',
  pillOn: '#ffffff',
  pillOnText: '#2b1429',
  pillOffBorder: 'rgba(255,255,255,0.07)',
  segmentTrack: 'rgba(255,255,255,0.06)',
  accentBg: 'rgba(240,168,232,0.14)',
  accentText: '#f6c2ef',
  optionOffBorder: 'rgba(168,136,165,0.35)',
  radioOff: 'rgba(168,136,165,0.6)',
  streakBg: 'rgba(245,177,74,0.14)',
  missionDoneText: '#b496b1',
  missionDoneBg: 'rgba(34,197,94,0.10)',
  xpBg: 'rgba(240,168,232,0.14)',
  xpText: '#f6c2ef',
  fridge: { colors: ['#3d1f3b', '#4f2a4d'] },
  warningBg: 'rgba(245,177,74,0.12)',
  warningBorder: 'rgba(245,177,74,0.3)',
  tones: {
    blue: { bg: 'rgba(95,180,255,0.16)', fg: '#5fb4ff' },
    water: { bg: 'rgba(95,180,255,0.16)', fg: '#7fc4ff' },
    amber: { bg: 'rgba(255,196,110,0.18)', fg: '#f5b14a' },
    green: { bg: 'rgba(127,224,166,0.18)', fg: '#4cc483' },
    pink: { bg: 'rgba(240,168,232,0.18)', fg: '#f0a8e8' },
    plum: { bg: 'rgba(240,168,232,0.14)', fg: '#f6c2ef' },
    red: { bg: 'rgba(239,68,68,0.16)', fg: '#ff9b9b' },
  },
  tabBar: 'rgba(36,16,34,0.96)',
  tabBorder: 'rgba(255,255,255,0.07)',
  tabActive: '#d98ad0',
  tabActiveFill: 'rgba(200,107,191,0.25)',
  tabInactive: '#bfa3bc',
  tabCenterRing: '#2b1429',
  switchOn: '#ab55a3',
  switchOff: 'rgba(255,255,255,0.22)',
  timerRing: { colors: ['#f0a8e8', '#c86bbf'] },
  timerGlow: { color: '#f0a8e8', opacity: 0.3 },
  fieldError: '#ff9b9b',
  stepOn: '#c86bbf',
  stepOff: 'rgba(168,136,165,0.25)',
  googleButton: { bg: '#131314', border: '#8E918F', text: '#E3E3E3' },
  appleButtonStyle: 'white',
};

export const lightSurface: SurfacePalette = {
  ...shared,
  inner: '#ffffff',
  divider: 'rgba(43,20,41,0.08)',
  track: 'rgba(43,20,41,0.08)',
  field: '#ffffff',
  fieldBorder: 'rgba(43,20,41,0.1)',
  sheet: '#ffffff',
  sheetBorder: 'rgba(43,20,41,0.06)',
  sheetTile: '#f6f3f6',
  sheetTileBorder: 'rgba(43,20,41,0.08)',
  dim: 'rgba(43,20,41,0.38)',
  tutorialDim: 'rgba(0,0,0,0.55)',
  bannerOffline: '#b42318',
  bannerOnline: '#15803d',
  bannerText: '#ffffff',
  dashed: '#9b7d97',
  textMuted: '#7a5c76',
  hero: { colors: ['#9a4893', '#6e2f69', '#4f2a4d'], locations: [0, 0.6, 1] },
  heroBorder: 'rgba(43,20,41,0.05)',
  heroGlow: { color: '#ffdcfa', opacity: 0.35 },
  heroTextSecondary: '#f6e2f3',
  heroTrack: 'rgba(255,255,255,0.18)',
  heroDivider: 'rgba(255,255,255,0.18)',
  heroChip: 'rgba(255,255,255,0.1)',
  pillOn: '#2b1429',
  pillOnText: '#ffffff',
  pillOffBorder: 'rgba(43,20,41,0.1)',
  segmentTrack: 'rgba(43,20,41,0.05)',
  accentBg: 'rgba(154,72,147,0.1)',
  accentText: '#7d3577',
  optionOffBorder: 'rgba(168,136,165,0.35)',
  radioOff: '#9b7d97',
  streakBg: 'rgba(245,158,11,0.12)',
  missionDoneText: '#7a5c76',
  missionDoneBg: 'rgba(34,197,94,0.08)',
  xpBg: 'rgba(154,72,147,0.1)',
  xpText: '#7d3577',
  fridge: { colors: ['#f9eef8', '#f1e1ef'] },
  warningBg: 'rgba(245,177,74,0.12)',
  warningBorder: 'rgba(245,177,74,0.3)',
  tones: {
    blue: { bg: 'rgba(95,180,255,0.16)', fg: '#1d68c4' },
    water: { bg: 'rgba(59,130,246,0.14)', fg: '#1d4ed8' },
    amber: { bg: 'rgba(255,196,110,0.22)', fg: '#a35200' },
    green: { bg: 'rgba(127,224,166,0.22)', fg: '#16723c' },
    pink: { bg: 'rgba(240,168,232,0.22)', fg: '#9a4893' },
    plum: { bg: 'rgba(154,72,147,0.1)', fg: '#7d3577' },
    red: { bg: 'rgba(239,68,68,0.12)', fg: '#b42318' },
  },
  tabBar: 'rgba(255,255,255,0.97)',
  tabBorder: 'rgba(43,20,41,0.06)',
  tabActive: '#9a4893',
  tabActiveFill: 'rgba(200,107,191,0.25)',
  tabInactive: '#7a5c76',
  tabCenterRing: '#ffffff',
  switchOn: '#9a4893',
  switchOff: 'rgba(43,20,41,0.22)',
  timerRing: { colors: ['#c86bbf', '#8e4088'] },
  timerGlow: { color: '#f0a8e8', opacity: 0.22 },
  fieldError: '#b42318',
  stepOn: '#ab55a3',
  stepOff: 'rgba(168,136,165,0.25)',
  googleButton: { bg: '#FFFFFF', border: '#747775', text: '#1F1F1F' },
  appleButtonStyle: 'black',
};

/**
 * Medidas, tipografia e movimento das superfícies (iguais nos dois temas).
 * Tamanhos de letra do mockup com meio ponto (12,5 / 14,5 / 11,5) foram
 * arredondados para a escala do app (fontSizes) ou para os daqui.
 */
export const surface = {
  screen: { paddingX: 20, gap: 16, homeGap: 18, topGap: 16, bottomGap: 32 },
  type: {
    screenTitle: 30,
    screenTitleLineHeight: 36,
    screenTitleLetterSpacing: -0.5,
    editorTitle: 28,
    editorTitleLineHeight: 34,
    greetingName: 30,
    greetingNameLineHeight: 33,
    greetingNameLetterSpacing: -0.6,
    sheetTitle: 22,
    sheetTitleLineHeight: 28,
    sheetTitleLetterSpacing: -0.3,
    sectionTitle: 18,
    sectionTitleLineHeight: 23,
    heroNumber: 36,
    heroNumberLineHeight: 40,
    heroNumberLetterSpacing: -1,
    ringNumber: 32,
    ringNumberLineHeight: 36,
    streakNumber: 28,
    streakNumberLineHeight: 30,
    stat: 22,
    statLineHeight: 27,
    body: 14,
    bodyLineHeight: 19,
    caption: 12,
    captionLineHeight: 16,
    overline: 12,
    overlineLetterSpacing: 1.2,
    badgeLetterSpacing: 0.8,
    /** Números e rótulos em medida fixa não crescem além disto (Texto Maior). */
    maxFontScale: 1.4,
    /** Campo de número (quadro de meta): o mesmo teto dos campos de formulário de antes. */
    fieldMaxFontScale: 1.3,
    /** CP-R3 — título do passo (onboarding, login e cadastro) e do paywall. */
    stepTitle: 32,
    stepTitleLineHeight: 35,
    stepTitleLetterSpacing: -0.6,
    paywallTitle: 34,
    paywallTitleLineHeight: 36,
    paywallTitleLetterSpacing: -0.8,
    /** Nome da marca no topo do login e do cadastro (mesmo desenho de antes). */
    wordmark: 20,
    wordmarkLetterSpacing: 4,
    /** Dígito da caixa do código (mesmo tamanho de antes). */
    otpDigit: 24,
  },
  card: { radius: 24, radiusSm: 22, padding: 18, paddingSm: 16, gap: 14 },
  hero: { radius: 28, radiusSm: 24, radiusMd: 26, padding: 18, paddingX: 20, paddingY: 22, gap: 14 },
  glow: { originX: 0.95, originY: 0, radius: 0.6 },
  inner: { radius: 16, radiusSm: 14, padding: 12 },
  segmented: { padding: 4, radius: 14, itemRadius: 10, itemHeight: 36 },
  pill: { height: 38, heightSm: 36, paddingX: 16, paddingXSm: 14, chipPaddingX: 11, chipPaddingY: 6, tagHeight: 24, tagRadius: 8, tagPaddingX: 8 },
  button: {
    height: 54,
    radius: 18,
    secondaryHeight: 48,
    secondaryRadius: 16,
    compactHeight: 36,
    compactRadius: 12,
    compactPaddingX: 14,
    dashedHeight: 44,
    dashedRadius: 14,
    addHeight: 50,
    addRadius: 16,
    /** CP-R2 — botões grandes do Blend (Pulsar / Parar). */
    tallHeight: 58,
    tallRadius: 20,
  },
  /** Quadrado de ícone: lado, raio e tamanho do ícone. */
  square: {
    xs: { size: 26, radius: 8, icon: 14 },
    sm: { size: 32, radius: 10, icon: 16 },
    md: { size: 34, radius: 12, icon: 18 },
    lg: { size: 38, radius: 12, icon: 20 },
    xl: { size: 46, radius: 15, icon: 22 },
    fab: { size: 56, radius: 18, icon: 24 },
    hero: { size: 58, radius: 18, icon: 30 },
  },
  stroke: { hairline: 1, dashed: 1.5, radio: 2, selected: 2 },
  radio: { size: 22, dot: 10 },
  option: { radius: 22, padding: 16, gap: 14 },
  field: { height: 48, radius: 14, paddingX: 14 },
  list: { rowPaddingY: 12, timeColumn: 42, dietTimeColumn: 52, dietTimeLine: 22, dietTimeLineWidth: 2 },
  ring: { size: 150, stroke: 13, missionSize: 38, missionStroke: 4, missionIcon: 16, startRotation: -90 },
  bar: { macro: 7, macroSm: 5, level: 6, levelWidth: 84 },
  avatar: { size: 52, ring: 3, ringOuter: 5 },
  week: { dot: 24, gap: 6 },
  /** Streak: abaixo de 7 dias a chama fica mais apagada; 30+ gira (estágio lendário). */
  streak: { earlyOpacity: 0.5, steadyDays: 7, legendaryDays: 30 },
  protocol: { width: 148, height: 150, radius: 22, square: 36, squareRadius: 12, deco: 96, decoOffset: 26 },
  /** Card da receita do dia (Home). A faixa e o copo ficam em recipeArt.lg. */
  recipe: { radius: 26, dot: 6, dotActive: 18 },
  capsule: { height: 34 },
  /** Copos da água no Diário (cada um = 1/drops da meta) e o gráfico de 7 dias. */
  water: { drops: 10, dropHeight: 36, dropRadius: 12, chartHeight: 44, chartBarWidth: 12, chartBarRadius: 4 },
  register: { optionMinHeight: 104, optionRadius: 20, optionPadding: 14, sheetRadius: 30, handleWidth: 40, handleHeight: 4 },
  editor: { timeWidth: 118, optionHeight: 52, optionAltWidth: 70 },
  tabBar: { center: 62, centerIcon: 26, centerLift: 30, centerRing: 5, icon: 24, labelGap: 4 },
  bottomBar: { paddingTop: 16, paddingBottom: 34 },
  // ── CP-R2 ──
  /** Hero do Perfil: anel do nível em volta da foto e o nome. */
  profile: { ring: 86, ringStroke: 5, photo: 70, nameSize: 24, nameLineHeight: 29, nameLetterSpacing: -0.4, initialsScale: 0.35, initialsMinSize: 14, initialsLineHeight: 1.1, cameraBadge: 26 },
  /** Linha de ajuste (Perfil): altura e quadro do ícone. */
  setting: { minHeight: 56 },
  /** Medalha de conquista. */
  medal: { size: 52, radius: 18, width: 64 },
  /** Linha com check (lista do Pantry). */
  check: { size: 24, radius: 8, rowMinHeight: 50, confidenceDot: 6 },
  /** Chat do Pulse AI: balões, avatar da IA, card da receita e campo. */
  chat: {
    bubbleRadius: 20,
    bubbleTail: 6,
    bubbleMaxWidth: '82%',
    cardRadius: 22,
    gap: 10,
    inputHeight: 48,
    inputRadius: 16,
    inputMaxHeight: 120,
    /** Campo travado (carregando / limite) e sem internet (mesmos valores de antes). */
    inputDisabledOpacity: 0.72,
    inputOfflineOpacity: 0.5,
    /** Logo das boas-vindas e selo de contagem dos favoritos (mesmas medidas de antes). */
    welcomeLogo: 64,
    countBadge: 16,
    countBadgeInset: 4,
    countBadgeFont: 10,
    countBadgeFontOverflow: 8,
    /** Acima disto o selo mostra "9+". */
    countBadgeMax: 9,
  },
  /** Ilustração do copo (sem foto): faixa, copo e bebida, em três tamanhos. */
  recipeArt: {
    lg: { band: 150, glassWidth: 86, glassHeight: 118, glassTop: 22, drinkTop: 60, glassRadius: 14, bottomRadius: 30, drinkRadius: 4 },
    md: { band: 110, glassWidth: 64, glassHeight: 92, glassTop: 14, drinkTop: 44, glassRadius: 12, bottomRadius: 24, drinkRadius: 4 },
    sm: { band: 72, glassWidth: 40, glassHeight: 58, glassTop: 8, drinkTop: 28, glassRadius: 8, bottomRadius: 16, drinkRadius: 3 },
  },
  /** Moldura da foto (Pantry): altura, raio e recuo das etiquetas. */
  photoFrame: { height: 170, radius: 24, inset: 12, chipMaxWidth: '46%' },
  /** CP-R2 — Pantry Scanner: overlay da câmera (sempre escuro; mesmas medidas de
   *  antes), campo do pedido e logo da espera. */
  pantry: {
    captureButton: 72,
    captureBorder: 2,
    captureIcon: 32,
    galleryIcon: 28,
    scansPillPaddingY: 6,
    renewsShadowY: 1,
    renewsShadowRadius: 3,
    requestMinHeight: 72,
    waitLogo: 64,
    /** PantryCamera: anel do foco e aviso de câmera indisponível. */
    focusRing: 72,
    focusRingBorder: 1.5,
    noticeMaxWidth: '86%',
    noticeLineHeight: 20,
  },
  /** Anel do timer do Blend e os pontos de passo. */
  timer: { size: 260, stroke: 18, glowScale: 0.86, digits: 52, digitsLineHeight: 58, label: 15, dotWidth: 28, dotHeight: 6, doneIconRatio: 0.28 },
  /** CP-R2 — Blend: ingrediente da receita ativa (quadrinho) e os botões grandes. */
  blend: { ingredientCard: 80, ingredientRadius: 12, durationMinWidth: 88, pulseMinWidth: 160, star: 36, stars: 5, starGap: 12 },
  /** CP-R2 — seletor de alergias: valores do desenho de antes (onboarding),
   *  agora por token para o arquivo entrar na guarda sem mudar o visual. */
  allergyPicker: { chipGap: 6, icon: 18, lineHeight: 18, addDisabledOpacity: 0.5 },
  /** CP-R2 — card da receita (Pulse AI e Pantry): linhas falsas da prévia
   *  bloqueada, desfoque e o círculo do cadeado (mesmos valores de antes). */
  recipeCard: { placeholderLine: 10, blurIntensity: 18, lockCircle: 36, heartScale: 1.3 },
  /** CP-R2 — contador de mensagens grátis do Pulse AI e o skeleton da resposta. */
  usage: { dot: 8 },
  chatSkeleton: { cardMinHeight: 220, titleLine: 18, line: 13, pill: 28, pillWidth: 60, pillWidthWide: 72 },
  /** CP-R2 — esqueleto das linhas do Histórico do Pulse AI (mesmas medidas de antes). */
  historySkeleton: { titleWidth: '60%', metaWidth: '30%', countWidth: 18, titleLine: 15, metaLine: 11, rows: 3 },
  /** CP-R3 — barra de passos ("N de M"): segmentos finos com respiro. */
  stepper: { segmentHeight: 5, gap: 5 },
  /** CP-R3 — botões da Apple e do Google: mesma altura e o mesmo peso visual
   *  (as duas empresas pedem destaque igual); logo e respiro do Google (iOS). */
  socialButton: { height: 52, logo: 18, paddingX: 16, logoGap: 12 },
  /** CP-R3 — caixas do código de verificação (mesmas medidas de antes) e o
   *  tremor do erro, o pulso da caixa ativa e a borda de erro (durações de antes). */
  otp: {
    length: 6,
    boxWidth: 44,
    boxHeight: 52,
    resendSeconds: 60,
    pulseMs: 1000,
    pulseScale: 1.03,
    shakeDistance: 4,
    shakeMs: 300,
    /** Idas e voltas do tremor (7 trechos dentro de shakeMs, como antes). */
    shakeSteps: 7,
    errorBorderMs: 600,
    /** "Reenviar código" aparece com este esmaecer quando o tempo acaba. */
    resendFadeMs: 200,
    /** Área do contador + reenviar + erro, para a tela não pular. */
    timerMinHeight: 56,
  },
  /** CP-R3 — medidor de força da senha (cadastro e nova senha): traço fino. */
  passwordMeter: { height: 3, segments: 4, minLength: 8, idealLength: 12 },
  /** CP-R3 — sucesso da nova senha: onda e ✓ (mesmas medidas de antes) e a
   *  altura mínima do bloco (fração da janela, com piso). */
  resetSuccess: { wave: 80, icon: 72, minHeightRatio: 0.55, minHeight: 420 },
  /** CP-R3 — "Montando seu plano": anel (fração da janela com piso e teto),
   *  porcentagem proporcional ao anel, ícone dos passos e o card de fatos
   *  (mesmas medidas de antes). */
  buildingPlan: {
    ringMin: 120,
    ringMax: 180,
    ringStroke: 10,
    ringWidthRatio: 0.45,
    ringHeightRatio: 0.22,
    percentRatio: 0.2,
    stepIcon: 20,
    factMinHeight: 96,
  },
  /** CP-R3 — paywall: fim do degradê do topo, cartões dos planos e linhas dos benefícios. */
  paywall: {
    planRadius: 20,
    planPadding: 14,
    saveOffset: 10,
    perkMinHeight: 52,
    /** Topo em degradê (160°) atrás do bloco do título — sólido onde há texto,
     *  e só depois some no fundo da tela em `fadeHeight` (o texto branco nunca
     *  cai no fundo claro, nem com fonte grande nem rolando). */
    heroStart: { x: 0.2, y: 0 },
    heroEnd: { x: 0.8, y: 1 },
    fadeHeight: 72,
    /** Brilho âmbar no canto de cima à direita, metade para fora da tela. */
    glowSize: 280,
    glowOffsetX: 80,
    glowOffsetY: 60,
    /** Centro e raio do brilho dentro do quadrado (frações). */
    glowCenter: 0.5,
    glowRadius: 0.5,
    /** Quadradinho verde do ✓ de cada vantagem. */
    perkIcon: 28,
    perkIconRadius: 10,
  },
  /** CP-R2 — folhas com campo (editar ajuste, excluir conta): altura máxima
   *  como fração da janela, para o teclado (mesmo valor de antes). */
  formSheet: { maxHeightRatio: 0.86 },
  /** CP-R9 — camadas por cima do app (toast < faixa de conexão < tutorial; mesmos valores de antes). */
  layers: { toast: 200, banner: 999, missionToast: 999, tutorial: 1000 },
  /** CP-R9 — avisos: faixa de conexão, toast da missão (distância do topo) e
   *  o balão do tutorial (altura antes de medir, contorno do recorte). */
  notice: { bannerHeight: 36, missionToastTop: 60, balloonDefaultHeight: 200, balloonBodyLineHeight: 21, spotlightStroke: 2 },
  /** CP-R9 — detalhe da receita do dia (Home): número do passo (mesma medida de antes). */
  recipeDetail: { stepNumber: 24 },
  /** CP-R9 — listas de compras: esqueleto dos cartões e das linhas (mesmas
   *  medidas de antes), campo da quantidade no rodapé do detalhe, folha de
   *  escolher a lista e a lista arquivada esmaecida. */
  shoppingList: {
    skeletonCards: 3,
    cardSkeletonHeight: 96,
    rowSkeletonHeight: 60,
    quantityWidth: 96,
    sheetMaxHeightRatio: 0.82,
    archivedOpacity: 0.65,
  },
  /** CP-R9 — SkeletonLoader: os padrões das variantes, o pulso (ciclo e
   *  opacidade mínima) e as composições (receita, mensagem do chat, perfil).
   *  Os mesmos valores de antes. */
  skeleton: {
    cycleMs: 1200,
    minOpacity: 0.3,
    lineHeight: 14,
    circleSize: 40,
    cardHeight: 200,
    inputHeight: 48,
    recipeTitleHeight: 18,
    recipeLineHeight: 13,
    chatAvatar: 32,
    profileAvatar: 80,
    profileNameHeight: 20,
    widths: {
      recipeTitle: '65%',
      recipeLines: ['80%', '60%', '72%'],
      chatSecondLine: '70%',
      profileName: '50%',
      profileSubtitle: '38%',
    },
  },
  /** CP-R9 — MacroChips (receitas e favoritos): canto, espaços e o tipo do
   *  valor e do rótulo. Os mesmos valores de antes (desenho igual). */
  macroChips: { radius: 12, paddingY: 6, gap: 6, valueSize: 12, valueLineHeight: 16, labelSize: 10, labelLineHeight: 13 },
  /** CP-R9 — GoalRing (Home): separador "/", meta e rótulo embaixo. Os mesmos
   *  valores de antes (desenho igual). */
  goalRing: { separatorMarginX: 2, targetOpacity: 0.9, labelMarginTop: 2, labelSize: 11 },
  /** CP-R2 — folha do nível (Home e Perfil): número grande e a barra. */
  levelSheet: { number: 52, numberLineHeight: 58, numberLetterSpacing: -3, barHeight: 8 },
  /** CP-R2 — folha da conquista: medalha grande e a barra até a próxima faixa. */
  badgeSheet: { medal: 72, barHeight: 4, stageIcon: 18 },
  /** CP-R2 — comemoração de nível: cartão, número, partículas (mesmos valores de antes). */
  levelUp: {
    cardWidth: 280,
    padding: 32,
    radius: 24,
    border: 1.5,
    closeSize: 28,
    closeInset: 12,
    closeIcon: 20,
    closeHitSlop: 10,
    number: 64,
    numberLetterSpacing: -4,
    name: 20,
    title: 16,
    titleOpacity: 0.92,
    titleGap: 4,
    nameGap: 8,
    shareGap: 18,
    shareFont: 14,
    sharePaddingY: 6,
    sharePaddingX: 4,
    particle: 8,
    particleCount: 15,
    particleDistanceY: -120,
    particleDistanceX: 80,
    particleEndScale: 0.3,
    popScale: 1.05,
    layer: 1000,
  },
  motion: {
    fadeMs: 300,
    /** CP-R3 — medidor da senha: cada traço acende (mesma duração de antes). */
    passwordMeterMs: 300,
    /** CP-R3 — nova senha salva: o formulário some, o ✓ pula e assenta, a onda
     *  se abre, o texto sobe; depois volta para o login (mesmos valores de antes). */
    resetFadeMs: 300,
    resetTextMs: 200,
    resetTextDistance: 12,
    resetWaveMs: 500,
    resetCheckScale: 1.2,
    resetCheckSpring: { stiffness: 260, damping: 16, mass: 0.7 },
    resetCheckSettleMs: 150,
    resetReturnDelayMs: 2500,
    /** CP-R3 — esqueci a senha: espera mínima antes de abrir o código (mesmo valor de antes). */
    forgotMinLoadingMs: 800,
    /** CP-R3 — "Montando seu plano" (mesmos tempos de antes): total da tela,
     *  parada em 100%, passo do relógio, troca dos fatos e cada metade do fade. */
    buildingPlanMs: 6000,
    buildingPlanHoldMs: 600,
    buildingPlanTickMs: 100,
    factRotationMs: 2000,
    factFadeMs: 250,
    /** CP-R3 — passo do onboarding entra subindo (mesmos valores de antes). */
    stepEntryMs: 350,
    stepEntryDistance: 20,
    /** CP-R2 — vazio dos Favoritos: aparece crescendo (mesmos valores de antes). */
    emptyEntryMs: 400,
    emptyEntryScale: 0.95,
    levelBarMs: 400,
    pressScale: 0.97,
    /** "+ água": o "+250 ml" sobe e some; a gota pulsa. */
    waterConfirmMs: 600,
    waterConfirmDistance: 20,
    waterIconScale: 1.4,
    waterSpringUp: { stiffness: 320, damping: 16, mass: 0.45 },
    waterSpringDown: { stiffness: 260, damping: 18, mass: 0.4 },
    /** Missão: card e ícone trocam de estado; a barra anda. */
    missionMs: 300,
    /** Missão: o ícone do anel troca (alvo → ✓). */
    missionIconMs: 200,
    /** Streak: entrada e o redemoinho do estágio lendário (30+ dias). */
    streakEntryMs: 320,
    streakEntryScale: 0.92,
    streakSpinMs: 3000,
    /** Linha apagada deslizando para fora (Diário). */
    swipeOutMs: 160,
    swipeOutDistance: 600,
    /** CP-R2 — anel do timer anda até o segundo novo; o número pulsa a cada segundo. */
    timerRingMs: 220,
    timerPulseMs: 100,
    timerPulseScale: 1.05,
    /** Fim do timer: o ✓ cresce, passa um pouco e assenta (mesmos valores de antes). */
    timerDoneScale: 1.2,
    timerDoneSpringUp: { stiffness: 260, damping: 14, mass: 0.65 },
    timerDoneSpringDown: { stiffness: 320, damping: 18, mass: 0.6 },
    /** Cabeçalho da receita no Blend: entra subindo (mesmos valores de antes). */
    recipeHeaderEntryMs: 300,
    recipeHeaderEntryDistance: 16,
    /** Lembrete de limpeza: entra subindo, sai descendo e some sozinho (mesmos valores de antes). */
    reminderEntryMs: 400,
    reminderExitMs: 220,
    reminderFadeMs: 300,
    reminderDistance: 16,
    /** CP-R2 — mensagem do chat entra subindo. */
    chatEntryMs: 300,
    chatEntryDistance: 12,
    /** "Está demorando mais" no Pulse AI: espera e entrada (mesmos valores de antes). */
    takingLongerAfterSeconds: 8,
    takingLongerFadeMs: 300,
    countBadgeBounciness: 12,
    /** PantryCamera: o anel do foco aparece, encolhe e some (mesmos valores de antes). */
    cameraFocusScale: 1.2,
    cameraFocusShrinkMs: 200,
    cameraFocusInMs: 80,
    cameraFocusHoldMs: 700,
    cameraFocusOutMs: 250,
    /** Campo do chat: a seta de enviar cresce ao digitar; o exemplo do campo troca. */
    /** Card da receita: o coração pula ao favoritar; o cartão de compartilhar espera montar. */
    heartSpringUp: { stiffness: 360, damping: 18, mass: 0.35 },
    heartSpringDown: { stiffness: 320, damping: 20, mass: 0.4 },
    recipeShareDelayMs: 240,
    /** Contador do Pulse AI: o ponto gasto aparece e assenta. */
    usageDotMs: 220,
    usageDotFadeStart: 0.45,
    usageDotScaleStart: 0.84,
    usageDotSpring: { stiffness: 320, damping: 22, mass: 0.5 },
    sendIconMs: 150,
    sendIconScaleStart: 0.8,
    placeholderCycleMs: 4000,
    /** CP-R2 — folhas de baixo para cima com animação própria (Perfil e nível):
     *  véu entra/sai, folha sobe com mola e desce. Os mesmos valores de antes. */
    sheetInMs: 220,
    sheetOutMs: 180,
    sheetSlideOutMs: 220,
    sheetSpring: { stiffness: 220, damping: 26, mass: 0.9 },
    /** CP-R9 — toast do topo: entra e sai em fade + subida curta (mesmos valores de antes). */
    toastMs: 180,
    toastEntryOffset: -12,
    /** CP-R9 (ajustes) — tempo na tela do toast de notificação recebida com o app aberto (App.tsx; mesmo valor de antes). */
    notificationToastMs: 4000,
    /** CP-R9 — faixa de conexão: desce com mola e some 2,5 s depois de voltar (mesmos valores de antes). */
    bannerSpring: { tension: 80, friction: 10 },
    bannerFadeMs: 180,
    bannerHideMs: 300,
    bannerVisibleMs: 2500,
    /** CP-R9 — "Missão concluída · +XP": entra, fica 2 s e sai (mesmos valores de antes). */
    missionToastInMs: 250,
    missionToastVisibleMs: 2000,
    missionToastOutMs: 200,
    missionToastOffset: -20,
    /** CP-R9 — balão do tutorial: o recorte anda, o balão aparece e o leitor vai ao texto (mesmos valores de antes). */
    tutorialMoveMs: 260,
    tutorialFadeMs: 180,
    tutorialFocusDelayMs: 250,
    /** CP-R9 — esqueleto que pulsa enquanto carrega (lista de compras; mesmos valores de antes). */
    skeletonPulseMs: 700,
    skeletonPulseFrom: 0.55,
    /** Avaliação do blend: a estrela tocada pula (mesmos valores de antes). */
    starScale: 1.3,
    starSpringUp: { stiffness: 300, damping: 12, mass: 0.45 },
    starSpringDown: { stiffness: 320, damping: 18, mass: 0.5 },
    /** Barra do nível (folha do nível) e da próxima faixa (folha da conquista). */
    levelSheetBarMs: 600,
    badgeSheetBarMs: 320,
    /** Comemoração de nível: o cartão salta e assenta; as partículas se espalham. */
    levelUpPopSpring: { tension: 100, friction: 8 },
    levelUpSettleSpring: { tension: 120, friction: 12 },
    levelUpSettleDelayMs: 100,
    levelUpParticleDelayMs: 150,
    levelUpParticleMs: 1200,
    levelUpParticleStaggerMs: 30,
    levelUpShareDelayMs: 300,
  },
} as const;

/** Sombras com cor (iOS: shadow*; Android: elevation). */
export const surfaceShadows = {
  /** CP-R2 — cartão da comemoração de nível (mesma sombra de antes). */
  levelUp: {
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.4,
    shadowRadius: 24,
    elevation: 14,
  },
  /** Botão com degradê (câmera da geladeira). */
  glowButton: {
    shadowColor: '#9a4893',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 24,
    elevation: 8,
  },
  /** "+ Registrar" no centro da barra. */
  tabCenter: {
    shadowColor: '#9a4893',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.45,
    shadowRadius: 26,
    elevation: 10,
  },
  /** Brilho do ponto de hoje na semana do streak (a cor vem do tema: streakTodayGlow). */
  streakToday: {
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 12,
    elevation: 1,
  },
  /** CP-R2 — brilho da medalha conquistada (a cor vem do tema: medalGlow). */
  medal: {
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 1,
    shadowRadius: 14,
    elevation: 4,
  },
  /** Folha de baixo para cima. */
  /** CP-R9 — toast do topo: sombra para baixo (mesmos valores de antes; sem elevation, como antes). */
  toast: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
  },
  sheet: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: -20 },
    shadowOpacity: 0.25,
    shadowRadius: 50,
    elevation: 16,
  },
} as const;

export type Surface = typeof surface;
export type SurfaceShadows = typeof surfaceShadows;
