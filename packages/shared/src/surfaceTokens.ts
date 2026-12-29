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

export type SurfaceToneKey = 'blue' | 'water' | 'amber' | 'green' | 'pink' | 'plum';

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
}

const PRIMARY: GradientToken = { colors: ['#ab55a3', '#8e4088'] };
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
  },
  tabBar: 'rgba(36,16,34,0.96)',
  tabBorder: 'rgba(255,255,255,0.07)',
  tabActive: '#d98ad0',
  tabActiveFill: 'rgba(200,107,191,0.25)',
  tabInactive: '#bfa3bc',
  tabCenterRing: '#2b1429',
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
  },
  tabBar: 'rgba(255,255,255,0.97)',
  tabBorder: 'rgba(43,20,41,0.06)',
  tabActive: '#9a4893',
  tabActiveFill: 'rgba(200,107,191,0.25)',
  tabInactive: '#7a5c76',
  tabCenterRing: '#ffffff',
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
  recipe: { photoHeight: 150, radius: 26, dot: 6, dotActive: 18, glassWidth: 86, glassHeight: 118, glassTop: 22, drinkTop: 60, glassRadius: 14, glassBottomRadius: 30, drinkRadius: 4 },
  capsule: { height: 34 },
  /** Copos da água no Diário (cada um = 1/drops da meta) e o gráfico de 7 dias. */
  water: { drops: 10, dropHeight: 36, dropRadius: 12, chartHeight: 44, chartBarWidth: 12, chartBarRadius: 4 },
  register: { optionMinHeight: 104, optionRadius: 20, optionPadding: 14, sheetRadius: 30, handleWidth: 40, handleHeight: 4 },
  editor: { timeWidth: 118, optionHeight: 52, optionAltWidth: 70 },
  tabBar: { center: 62, centerIcon: 26, centerLift: 30, centerRing: 5, icon: 24, labelGap: 4 },
  bottomBar: { paddingTop: 16, paddingBottom: 34 },
  motion: {
    fadeMs: 300,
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
  },
} as const;

/** Sombras com cor (iOS: shadow*; Android: elevation). */
export const surfaceShadows = {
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
  /** Folha de baixo para cima. */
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
