// CP-N4.1 — Tokens de visualização: a base visual do redesign (Progresso
// primeiro, o app inteiro depois). Mora ao lado de tokens.ts e entra em
// `Colors` como `colors.dataviz`, resolvido pelo tema (useColors).
//
// Regras que o teste (datavizTokens.test.ts) garante nos dois temas:
// • texto ≥ 4,5:1 sobre fundo, card e card de destaque;
// • marca de status (na faixa / acima / abaixo) ≥ 3:1 sobre o card e
//   distinguível das outras pela CLARIDADE, não só pelo tom;
// • escala sequencial com claridade sempre na mesma direção: no escuro, do
//   quase-fundo ao quase-branco; no claro, a mesma ideia invertida.

/** Passos da escala do mapa de calor. */
export const SEQUENTIAL_STEPS = 7;

type SequentialScale = readonly [string, string, string, string, string, string, string];

/**
 * Brilho radial: cor no centro, some até a borda. Cor e opacidade SEPARADAS
 * porque o <Stop> do react-native-svg ignora o alfa de um rgba().
 */
export interface RadialGlowToken {
  color: string;
  opacity: number;
}

export interface DatavizPalette {
  /** Brilho no topo da tela. */
  screenGlow: RadialGlowToken;
  /** Card de destaque: degradê diagonal + brilho radial no canto. */
  heroGradient: readonly [string, string];
  heroGlow: RadialGlowToken;
  heroBorder: string;
  /** Bloco de número dentro do card de destaque ou de seção. */
  tile: string;
  tileBorder: string;
  /** Card de seção. */
  card: string;
  cardBorder: string;
  /** Mapa de calor: 0 = menos, 6 = mais. */
  sequential: SequentialScale;
  /** Halo atrás dos passos mais altos. */
  glow: string;
  /** Célula ou dia sem registro. */
  empty: string;
  emptyStroke: string;
  /** Status das calorias (marcas). */
  inBand: string;
  above: string;
  below: string;
  /** Faixa da meta atrás das barras. */
  band: string;
  bandStroke: string;
  /** Séries (também usadas como texto grande). */
  protein: string;
  carbs: string;
  fat: string;
  water: string;
  /** Texto de status. */
  textInBand: string;
  textAbove: string;
  /** Contorno do item selecionado. */
  selection: string;
  /** Balão do gráfico. */
  tooltip: string;
  tooltipText: string;
  tooltipHint: string;
  /** Pílula do período escolhido. */
  pillSelected: string;
  pillSelectedText: string;
  /** Véu sobre o desenho de exemplo bloqueado (Android não desfoca). */
  lockedVeil: string;
  // ── CP-N4.2 ──
  /** Rosca da dieta: uma cor por fatia; "Pulei" é LISTRADO (traço sobre o fundo). */
  dietEaten: string;
  dietPartial: string;
  dietDeviated: string;
  dietSkippedStripe: string;
  dietSkippedBase: string;
  dietUnmarked: string;
  /** Barra "Por refeição": trilho e degradê (plum → rosa claro). */
  progressTrack: string;
  progressGradient: readonly [string, string];
  /** Calorias dos blends: refeições sólidas, blends listrados. */
  shareMeals: string;
  shareBlendStripe: string;
  /** Água: fundo da cápsula, degradê de baixo (claro) para cima (forte) e a linha da meta. */
  waterTrack: string;
  waterGradient: readonly [string, string];
  waterGoalLine: string;
  /** Suplementos: tomou (cheio, com brilho), não tomou (anel) e fora do stack (pontinho). */
  doseTaken: string;
  doseGlow: string;
  doseMissed: string;
  doseOff: string;
  // ── CP-N4.4 — relatório semanal ──
  /** Capa: plum vivo na diagonal, brilho no canto de baixo à esquerda, texto claro nos dois temas. */
  reportHeroGradient: readonly [string, string];
  reportHeroGlow: RadialGlowToken;
  reportHeroText: string;
  reportHeroTextSecondary: string;
  reportHeroTile: string;
  reportHeroTileBorder: string;
  /**
   * CP-N4.5 — linha "vs semana passada" sob cada número da capa. Subida boa:
   * a seta ▲ no verde de sucesso clareado (marca, ≥ 3:1 sobre o plum) e o
   * texto num verde bem claro (≥ 4,5:1 — o feedback.success puro não passa
   * nem como marca). NEUTRO: descida, igual e kcal.
   */
  reportDeltaUpMark: string;
  reportDeltaUpText: string;
  reportDeltaNeutral: string;
  /** Anel de 7 partes: dia registrado e dia sem registro. */
  ringLogged: string;
  ringEmpty: string;
  /** Risco da meta de kcal do dia sobre a barra empilhada. */
  goalTick: string;
  /** Parte da barra empilhada com kcal registradas sem macros (registro rápido só com calorias). */
  noMacros: string;
  /** Mapa da dieta: comi (cheio), em parte (fundo translúcido, o rosa sobe de baixo) e o sinal do "≈". */
  mapEaten: string;
  mapPartialBase: string;
  mapDeviatedGlyph: string;
  /** Melhor dia: borda rosa translúcida. */
  bestDayBorder: string;
  /** Botão "Compartilhar minha semana". */
  ctaBackground: string;
  ctaText: string;
}

export const darkDataviz: DatavizPalette = {
  screenGlow: { color: '#9a4893', opacity: 0.42 },
  heroGradient: ['#5a2a56', '#2b1429'],
  heroGlow: { color: '#ebc0e6', opacity: 0.14 },
  heroBorder: 'rgba(255,255,255,0.14)',
  tile: 'rgba(255,255,255,0.07)',
  tileBorder: 'rgba(255,255,255,0.1)',
  card: '#3d1f3b',
  cardBorder: 'rgba(255,255,255,0.08)',
  sequential: ['#46213f', '#6b3264', '#9a4893', '#b768b0', '#d391cc', '#ebc0e6', '#fff0fc'],
  glow: 'rgba(255,240,252,0.28)',
  empty: 'rgba(255,255,255,0.04)',
  emptyStroke: 'rgba(255,255,255,0.34)',
  inBand: '#f6c6f0',
  above: '#f0a020',
  below: '#b061a9',
  band: 'rgba(255,255,255,0.1)',
  bandStroke: 'rgba(255,255,255,0.26)',
  protein: '#f5b8ec',
  carbs: '#fbbf5c',
  fat: '#9cc9ff',
  water: '#6db3ff',
  textInBand: '#4ade80',
  textAbove: '#fbbf24',
  selection: '#ffffff',
  tooltip: '#ffffff',
  tooltipText: '#2b1429',
  tooltipHint: '#6b4a67',
  pillSelected: '#f4e9f3',
  pillSelectedText: '#2b1429',
  lockedVeil: 'rgba(61,31,59,0.86)',
  dietEaten: '#fff0fc',
  dietPartial: '#c560b8',
  dietDeviated: '#f0a020',
  dietSkippedStripe: '#d391cc',
  dietSkippedBase: 'rgba(255,255,255,0.06)',
  dietUnmarked: 'rgba(255,255,255,0.16)',
  progressTrack: 'rgba(255,255,255,0.08)',
  progressGradient: ['#9a4893', '#f6c6f0'],
  shareMeals: '#b768b0',
  shareBlendStripe: '#f6c6f0',
  waterTrack: 'rgba(109,179,255,0.14)',
  waterGradient: ['#bfe0ff', '#4a9bff'],
  waterGoalLine: 'rgba(255,255,255,0.7)',
  doseTaken: '#f5b8ec',
  doseGlow: 'rgba(245,184,236,0.32)',
  doseMissed: 'rgba(255,255,255,0.5)',
  doseOff: 'rgba(255,255,255,0.18)',
  reportHeroGradient: ['#7a3274', '#3a1837'],
  reportHeroGlow: { color: '#f6c6f0', opacity: 0.14 },
  reportHeroText: '#ffffff',
  reportHeroTextSecondary: 'rgba(255,255,255,0.9)',
  reportHeroTile: 'rgba(255,255,255,0.1)',
  reportHeroTileBorder: 'rgba(255,255,255,0.16)',
  reportDeltaUpMark: '#86efac',
  reportDeltaUpText: '#ecfdf3',
  reportDeltaNeutral: '#ffffff',
  ringLogged: '#fff0fc',
  ringEmpty: 'rgba(255,255,255,0.2)',
  goalTick: '#ffffff',
  noMacros: '#8c7a8a',
  mapEaten: '#ebc0e6',
  mapPartialBase: 'rgba(235,192,230,0.16)',
  mapDeviatedGlyph: '#2b1429',
  bestDayBorder: 'rgba(245,184,236,0.5)',
  ctaBackground: '#ffffff',
  ctaText: '#2b1429',
};

export const lightDataviz: DatavizPalette = {
  screenGlow: { color: '#9a4893', opacity: 0.16 },
  heroGradient: ['#f4e9f3', '#ecd6e9'],
  heroGlow: { color: '#ffffff', opacity: 0.8 },
  heroBorder: 'rgba(43,20,41,0.1)',
  tile: 'rgba(255,255,255,0.6)',
  tileBorder: 'rgba(43,20,41,0.08)',
  card: '#f5f5f7',
  cardBorder: 'rgba(43,20,41,0.08)',
  sequential: ['#eedcec', '#dfbcdb', '#cb95c5', '#b36bac', '#9a4893', '#692f64', '#2b1429'],
  glow: 'rgba(154,72,147,0.24)',
  empty: 'rgba(43,20,41,0.03)',
  emptyStroke: 'rgba(43,20,41,0.4)',
  inBand: '#9a4893',
  above: '#c27803',
  below: '#4a2547',
  band: 'rgba(154,72,147,0.12)',
  bandStroke: 'rgba(154,72,147,0.34)',
  protein: '#9a4893',
  carbs: '#8a5300',
  fat: '#1f5fa8',
  water: '#1d4ed8',
  textInBand: '#166534',
  textAbove: '#8a4b00',
  selection: '#2b1429',
  tooltip: '#ffffff',
  tooltipText: '#2b1429',
  tooltipHint: '#6b4a67',
  pillSelected: '#2b1429',
  pillSelectedText: '#ffffff',
  lockedVeil: 'rgba(245,245,247,0.88)',
  dietEaten: '#2b1429',
  dietPartial: '#b5389f',
  dietDeviated: '#c27803',
  dietSkippedStripe: '#9a4893',
  dietSkippedBase: 'rgba(154,72,147,0.08)',
  dietUnmarked: 'rgba(43,20,41,0.12)',
  progressTrack: 'rgba(43,20,41,0.08)',
  progressGradient: ['#cb95c5', '#692f64'],
  shareMeals: '#9a4893',
  shareBlendStripe: '#2b1429',
  waterTrack: 'rgba(29,78,216,0.1)',
  waterGradient: ['#7fb0f5', '#1d4ed8'],
  waterGoalLine: 'rgba(43,20,41,0.6)',
  doseTaken: '#9a4893',
  doseGlow: 'rgba(154,72,147,0.24)',
  doseMissed: 'rgba(43,20,41,0.5)',
  doseOff: 'rgba(43,20,41,0.18)',
  reportHeroGradient: ['#7a3274', '#4a2046'],
  reportHeroGlow: { color: '#f6c6f0', opacity: 0.14 },
  reportHeroText: '#ffffff',
  reportHeroTextSecondary: 'rgba(255,255,255,0.9)',
  reportHeroTile: 'rgba(255,255,255,0.12)',
  reportHeroTileBorder: 'rgba(255,255,255,0.18)',
  reportDeltaUpMark: '#86efac',
  reportDeltaUpText: '#ecfdf3',
  reportDeltaNeutral: '#ffffff',
  ringLogged: '#ffffff',
  ringEmpty: 'rgba(255,255,255,0.24)',
  goalTick: '#2b1429',
  noMacros: '#857783',
  mapEaten: '#4a2547',
  mapPartialBase: 'rgba(154,72,147,0.14)',
  mapDeviatedGlyph: '#2b1429',
  bestDayBorder: 'rgba(154,72,147,0.45)',
  ctaBackground: '#2b1429',
  ctaText: '#ffffff',
};

/** Medidas, tipografia e movimento dos cards e gráficos (iguais nos dois temas). */
export const dataviz = {
  card: { radius: 24, padding: 18, gap: 14, tileRadius: 16, tileMinHeight: 72 },
  glow: { screenHeight: 420, heroOriginX: 0.9, heroOriginY: 0.05, heroRadius: 0.75, screenOriginX: 0.5, screenRadius: 0.8 },
  type: {
    heroSize: 48,
    heroLineHeight: 54,
    heroLetterSpacing: -1.2,
    statSize: 20,
    statLineHeight: 25,
    macroSize: 28,
    macroLineHeight: 34,
    macroLetterSpacing: -0.6,
    overlineLetterSpacing: 1.2,
    legendSize: 12,
    axisSize: 11,
    axisLineHeight: 14,
    /** Números dentro de medidas fixas não crescem além disto (Texto Maior). */
    maxFontScale: 1.4,
  },
  bars: {
    height: 170,
    /** Folga acima da maior barra (fração do eixo). */
    headroom: 0.12,
    gapRatio: 0.28,
    maxWidth: 26,
    minWidth: 1.5,
    radius: 5,
    emptyHeight: 10,
    dash: 3,
    bandRadius: 3,
  },
  strips: { height: 26, gapRatio: 0.22, maxCellWidth: 36, minCellWidth: 1.5, radius: 4, halo: 1.6 },
  dots: {
    /** Lado máximo da célula (telas largas). */
    maxCell: 30,
    weekdayColumn: 18,
    monthRow: 18,
    /** Diâmetro por nível, como fração da célula. */
    diameters: [0.26, 0.36, 0.52, 0.68, 0.84],
    /** Passo da escala sequencial por nível (o 0 é só o contorno). */
    steps: [0, 1, 2, 4, 6],
    haloRatio: 1.05,
  },
  radial: { maxSize: 320, labelMargin: 24, labelWidth: 40, haloWidth: 4, innerRatio: 0.3, ringGap: 2, sectorGapTurn: 0.004 },
  legend: { mark: 12, dash: 3, sizes: [5, 7, 9, 11, 13] },
  tooltip: { width: 188, radius: 12, minTouch: 44 },
  lock: { icon: 40, blurIntensity: 24, previewOpacity: 0.9 },
  stroke: { hairline: 1, selection: 2 },
  // ── CP-N4.2 ──
  donut: {
    /** Diâmetro máximo (a rosca divide a largura com a legenda). */
    maxSize: 168,
    /** Fração da largura útil que a rosca pode ocupar. */
    widthShare: 0.46,
    /** Espessura do anel, como fração do raio. */
    thicknessRatio: 0.3,
    /** Respiro entre as fatias (fração da volta). */
    gapTurn: 0.006,
    /** Fatia escolhida cresce para fora. */
    selectedGrow: 4,
    centerSize: 32,
    centerLineHeight: 38,
  },
  /** Listrado (Pulei, blends): largura do traço e do vão, inclinado. */
  stripes: { width: 3, gap: 3, angle: 45 },
  meter: { height: 10, radius: 5, shareHeight: 14 },
  capsules: {
    height: 150,
    gapRatio: 0.4,
    maxWidth: 18,
    minWidth: 1.5,
    /** Abaixo da meta, a cápsula fica um pouco apagada. */
    belowGoalOpacity: 0.55,
    goalDash: 4,
    /** Folga acima da maior cápsula ou da linha da meta. */
    headroom: 0.1,
  },
  doses: {
    /** Lado da célula de cada dia: o ponto se ajusta, e quebra a linha abaixo do mínimo. */
    maxCell: 14,
    minCell: 7,
    /** Diâmetro do ponto, como fração da célula. */
    dotRatio: 0.72,
    /** Fora do stack: pontinho bem pequeno. */
    offRatio: 0.28,
    ringWidth: 1.5,
    /** Halo do ponto cheio. */
    glowRatio: 1.7,
    rowGap: 4,
  },
  waterHero: { size: 40, lineHeight: 46 },
  // ── CP-N4.4 — relatório semanal ──
  report: {
    /** Frase da capa (Syne 800), até 4 linhas. */
    headlineSize: 26,
    headlineLineHeight: 31,
    headlineLines: 4,
    /** CP-N4.5 — linha "vs semana passada" sob cada número da capa (quebra em até 2 linhas com texto maior). */
    deltaLines: 2,
    /** Brilho da capa: canto de baixo à esquerda. */
    glowOriginX: 0.1,
    glowOriginY: 0.95,
    glowRadius: 0.8,
    /** Anel de 7 partes com pontas redondas. */
    ring: { size: 112, thickness: 10, gapTurn: 0.035, labelSize: 20, labelLineHeight: 24 },
    /** Barras empilhadas de kcal por macro. */
    stacked: {
      height: 160,
      headroom: 0.12,
      gapRatio: 0.34,
      maxWidth: 28,
      minWidth: 6,
      radius: 6,
      /** Respiro entre as partes da mesma barra. */
      segmentGap: 2,
      emptyHeight: 14,
      dash: 3,
      tickWidth: 2,
      tickOverhang: 4,
    },
    /** Mapa da dieta (refeições × 7 dias). */
    map: { maxCell: 34, minCell: 18, gap: 5, radius: 8, labelShare: 0.3, dotRatio: 0.2, glyphSize: 13, dash: 3 },
    /** Gotas de água: altura = largura × ratio. */
    drop: { maxWidth: 30, ratio: 1.3, gapRatio: 0.3, shoulder: 0.55, samples: 12 },
    /** Anel pequeno dos suplementos. */
    smallRing: { size: 52, thickness: 5, columns: 3 },
    bestDay: { block: 64, daySize: 26, dayLineHeight: 30 },
    cta: { height: 56 },
    /** Deslizar para trocar de semana: distância mínima e quanto o horizontal domina o vertical. */
    swipe: { distance: 56, dominance: 2 },
    /** Atraso antes de capturar o card de compartilhar (o card precisa desenhar). */
    shareDelayMs: 300,
  },
  motion: {
    /** Barras: grupos que sobem em sequência. */
    groups: 6,
    staggerMs: 60,
    riseMs: 420,
  },
} as const;

export type Dataviz = typeof dataviz;
