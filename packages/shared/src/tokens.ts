// =============================================================================
// BLENDi Pulse — Design Tokens
// Fonte única da verdade para cores, fontes, espaçamentos, raios e sombras.
// NENHUM outro arquivo do projeto pode declarar valores de cor, fonte ou
// espaçamento diretamente. Tudo deve ser importado daqui.
// =============================================================================

import { dataviz, darkDataviz, lightDataviz, type DatavizPalette } from './datavizTokens';
import { darkSurface, lightSurface, surface, surfaceShadows, type SurfacePalette } from './surfaceTokens';

// ─── Cores ───────────────────────────────────────────────────────────────────

/**
 * Cores da marca BLENDi Pulse. Fixas — não mudam entre tema claro/escuro.
 */
const brand = {
  pulse: '#9a4893',   // Roxo vibrante — CTA, acentos, Goal Rings
  plum: '#2b1429',    // Deep Plum — ícone/splash/share cards (sempre escuros)
  light: '#f4e9f3',   // Lilac Mist — backgrounds claros, chips, badges
} as const;

/** Cores semânticas de feedback ao usuário. Fixas nos dois temas. */
const feedback = {
  success: '#22c55e', // Verde — metas atingidas, confirmações
  warning: '#f59e0b', // Âmbar — alertas, atenção
  error: '#ef4444',   // Vermelho — erros, falhas de validação
  info: '#3b82f6',    // Azul — dicas, tooltips informativos
} as const;

/**
 * Escala de neutros seguindo convenção Tailwind (50–900). Fixa nos dois temas.
 * Use para borders, dividers, placeholders e backgrounds secundários.
 */
const neutral = {
  50: '#fafafa',
  100: '#f5f5f5',
  200: '#e5e5e5',
  300: '#d4d4d4',
  400: '#a3a3a3',
  500: '#737373',
  600: '#525252',
  700: '#404040',
  800: '#262626',
  900: '#171717',
} as const;

// ─── Famílias que variam por tema ──────────────────────────────────────────
// Tipadas como interface (não `as const`) de propósito: `as const` fixaria
// os valores literais e impediria light/dark de terem strings diferentes
// sob o mesmo formato.

interface TextPalette {
  primary: string;
  secondary: string;
  tertiary: string;
  inverse: string;
}

interface BackgroundPalette {
  primary: string;
  secondary: string;
  tertiary: string;
  /**
   * Ponta transparente dos degradês que "somem" no fundo (fade acima do
   * campo do chat e do rodapé da lista de compras). Precisa ser a MESMA cor
   * do `primary` com alpha 0: no iOS, `'transparent'` é preto com alpha 0 e
   * o degradê passa por cinza no meio — invisível no escuro, faixa suja
   * sobre o branco.
   */
  primaryTransparent: string;
}

type OverlayAlphaKey =
  | 3 | 4 | 5 | 6 | 7 | 8 | 10 | 12 | 14 | 15 | 16 | 18 | 20 | 22 | 24 | 25
  | 26 | 28 | 30 | 35 | 40 | 45 | 50 | 55 | 60 | 65 | 70 | 72 | 78 | 80 | 82
  | 90 | 92 | 95;
type OverlayScale = Record<OverlayAlphaKey, string>;

/**
 * Cores de texto.
 * light: otimizado pro fundo branco (#ffffff) e superfícies cinza claro —
 * primary escuro. Contraste (WCAG) sobre branco / secondary / tertiary:
 * primary 17.0 / 15.6 / 14.4, secondary 7.5 / 6.9 / 6.4,
 * tertiary 5.6 / 5.2 / 4.8 — todos AA (≥ 4.5).
 * Ver docs/fixes/cp-d1-tema-claro-branco.md.
 * dark: tema original (Deep Plum) — primary claro.
 * inverse é fixo nos dois: texto/ícone sobre superfícies sempre coloridas
 * sólidas (botão roxo, toast, badges) que não acompanham o tema do app.
 */
const lightText: TextPalette = {
  primary: '#2b1429',   // Deep Plum — headings, valores em destaque
  secondary: '#6b4a67', // Plum suave — corpo de texto
  tertiary: '#9a4893',  // Pulse Purple — metadados, placeholders
  inverse: '#ffffff',
};

const darkText: TextPalette = {
  primary: '#ffffff',   // Branco — headings, valores em destaque
  secondary: '#e2d5e1', // Lavender Mist — corpo de texto
  tertiary: '#a888a5',  // Muted Plum — metadados, placeholders
  inverse: '#ffffff',
};

/**
 * Níveis de superfície do app.
 * light: fundo branco layered, cinzas neutros levemente frios — sem tom
 * bege/amarelado (CP-D1). primary → tela de fundo, secondary → cards,
 * tertiary → inputs/modais/sheets. Os degraus de contraste repetem os do
 * tema bege anterior (fundo→secondary ≈ 1.09, fundo→tertiary ≈ 1.18), então
 * a hierarquia visual das superfícies não muda.
 * dark: fundo Deep Plum layered — tema original do app, antes da migração
 * pro claro.
 */
const lightBackground: BackgroundPalette = {
  primary: '#ffffff',   // Branco — fundo base
  secondary: '#f5f5f7', // Cinza claro — cards, listas
  tertiary: '#ececef',  // Cinza médio claro — inputs, bottom sheets
  primaryTransparent: 'rgba(255,255,255,0)',
};

const darkBackground: BackgroundPalette = {
  primary: '#2b1429',   // Deep Plum — fundo base
  secondary: '#3d1f3b', // Plum Mid — cards, listas
  tertiary: '#4f2a4d',  // Plum Light — inputs, bottom sheets
  // Mantém o 'transparent' de antes: o tema escuro não muda (CP-D1).
  primaryTransparent: 'transparent',
};

/**
 * Overlays translúcidos — fundo/borda de cards, inputs, badges, pills e
 * backdrops. Chave = opacidade em porcentagem inteira (6 = 6%, 55 = 55%...).
 * NENHUM componente deve escrever rgba(...)/hex solto — sempre usar uma
 * chave daqui. Se faltar um nível, adicione a chave aqui, nunca como
 * literal solto no componente.
 *
 * `plum`/`white` trocam de direção por tema (ver lightColors/darkColors
 * abaixo): no tema claro, `.plum` é a escala escura sobre fundo claro; no
 * tema escuro, `.plum` passa a resolver pra escala branca sobre fundo
 * escuro — os componentes continuam escrevendo `colors.overlay.plum[N]`
 * sem saber qual tema está ativo. As demais famílias (pulse, warning,
 * success, error, info, black, neutralGray, pink) são cores semânticas ou
 * de marca — fixas, não trocam de direção.
 */
const overlayPlumBase: OverlayScale = {
  3: 'rgba(43,20,41,0.03)',
  4: 'rgba(43,20,41,0.04)',
  5: 'rgba(43,20,41,0.05)',
  6: 'rgba(43,20,41,0.06)',
  7: 'rgba(43,20,41,0.07)',
  8: 'rgba(43,20,41,0.08)',
  10: 'rgba(43,20,41,0.1)',
  12: 'rgba(43,20,41,0.12)',
  14: 'rgba(43,20,41,0.14)',
  15: 'rgba(43,20,41,0.15)',
  16: 'rgba(43,20,41,0.16)',
  18: 'rgba(43,20,41,0.18)',
  20: 'rgba(43,20,41,0.2)',
  22: 'rgba(43,20,41,0.22)',
  24: 'rgba(43,20,41,0.24)',
  25: 'rgba(43,20,41,0.25)',
  26: 'rgba(43,20,41,0.26)',
  28: 'rgba(43,20,41,0.28)',
  30: 'rgba(43,20,41,0.3)',
  35: 'rgba(43,20,41,0.35)',
  40: 'rgba(43,20,41,0.4)',
  45: 'rgba(43,20,41,0.45)',
  50: 'rgba(43,20,41,0.5)',
  55: 'rgba(43,20,41,0.55)',
  60: 'rgba(43,20,41,0.6)',
  65: 'rgba(43,20,41,0.65)',
  70: 'rgba(43,20,41,0.7)',
  72: 'rgba(43,20,41,0.72)',
  78: 'rgba(43,20,41,0.78)',
  80: 'rgba(43,20,41,0.8)',
  82: 'rgba(43,20,41,0.82)',
  90: 'rgba(43,20,41,0.9)',
  92: 'rgba(43,20,41,0.92)',
  95: 'rgba(43,20,41,0.95)',
};

const overlayWhiteBase: OverlayScale = {
  3: 'rgba(255,255,255,0.03)',
  4: 'rgba(255,255,255,0.04)',
  5: 'rgba(255,255,255,0.05)',
  6: 'rgba(255,255,255,0.06)',
  7: 'rgba(255,255,255,0.07)',
  8: 'rgba(255,255,255,0.08)',
  10: 'rgba(255,255,255,0.1)',
  12: 'rgba(255,255,255,0.12)',
  14: 'rgba(255,255,255,0.14)',
  15: 'rgba(255,255,255,0.15)',
  16: 'rgba(255,255,255,0.16)',
  18: 'rgba(255,255,255,0.18)',
  20: 'rgba(255,255,255,0.2)',
  22: 'rgba(255,255,255,0.22)',
  24: 'rgba(255,255,255,0.24)',
  25: 'rgba(255,255,255,0.25)',
  26: 'rgba(255,255,255,0.26)',
  28: 'rgba(255,255,255,0.28)',
  30: 'rgba(255,255,255,0.3)',
  35: 'rgba(255,255,255,0.35)',
  40: 'rgba(255,255,255,0.4)',
  45: 'rgba(255,255,255,0.45)',
  50: 'rgba(255,255,255,0.5)',
  55: 'rgba(255,255,255,0.55)',
  60: 'rgba(255,255,255,0.6)',
  65: 'rgba(255,255,255,0.65)',
  70: 'rgba(255,255,255,0.7)',
  72: 'rgba(255,255,255,0.72)',
  78: 'rgba(255,255,255,0.78)',
  80: 'rgba(255,255,255,0.8)',
  82: 'rgba(255,255,255,0.82)',
  90: 'rgba(255,255,255,0.9)',
  92: 'rgba(255,255,255,0.92)',
  95: 'rgba(255,255,255,0.95)',
};

/** Famílias de overlay semânticas/de marca — fixas, não trocam por tema. */
const sharedOverlay = {
  /** Base Pulse Purple — badges, chips, bordas de destaque roxas. */
  pulse: {
    10: 'rgba(154,72,147,0.1)',
    12: 'rgba(154,72,147,0.12)',
    15: 'rgba(154,72,147,0.15)',
    18: 'rgba(154,72,147,0.18)',
    20: 'rgba(154,72,147,0.2)',
    22: 'rgba(154,72,147,0.22)',
    25: 'rgba(154,72,147,0.25)',
    30: 'rgba(154,72,147,0.3)',
    35: 'rgba(154,72,147,0.35)',
    40: 'rgba(154,72,147,0.4)',
    42: 'rgba(154,72,147,0.42)',
    50: 'rgba(154,72,147,0.5)',
    55: 'rgba(154,72,147,0.55)',
    65: 'rgba(154,72,147,0.65)',
    75: 'rgba(154,72,147,0.75)',
    92: 'rgba(154,72,147,0.92)',
  },
  /** Base feedback.warning (âmbar) — alertas e acentos de aviso translúcidos. */
  warning: {
    8: 'rgba(245,158,11,0.08)',
    10: 'rgba(245,158,11,0.1)',
    12: 'rgba(245,158,11,0.12)',
    14: 'rgba(245,158,11,0.14)',
    15: 'rgba(245,158,11,0.15)',
    16: 'rgba(245,158,11,0.16)',
    18: 'rgba(245,158,11,0.18)',
    25: 'rgba(245,158,11,0.25)',
    34: 'rgba(245,158,11,0.34)',
    42: 'rgba(245,158,11,0.42)',
    45: 'rgba(245,158,11,0.45)',
    60: 'rgba(245,158,11,0.6)',
    70: 'rgba(245,158,11,0.7)',
    85: 'rgba(245,158,11,0.85)',
    90: 'rgba(245,158,11,0.9)',
    95: 'rgba(245,158,11,0.95)',
  },
  /** Base feedback.success (verde) — confirmações e acentos de sucesso translúcidos. */
  success: {
    10: 'rgba(34,197,94,0.1)',
    25: 'rgba(34,197,94,0.25)',
    30: 'rgba(34,197,94,0.3)',
    70: 'rgba(34,197,94,0.7)',
    75: 'rgba(34,197,94,0.75)',
    80: 'rgba(34,197,94,0.8)',
    90: 'rgba(34,197,94,0.9)',
    92: 'rgba(34,197,94,0.92)',
    95: 'rgba(34,197,94,0.95)',
  },
  /** Base feedback.error (vermelho) — erros e acentos de erro translúcidos. */
  error: {
    6: 'rgba(239,68,68,0.06)',
    12: 'rgba(239,68,68,0.12)',
    18: 'rgba(239,68,68,0.18)',
    20: 'rgba(239,68,68,0.2)',
    25: 'rgba(239,68,68,0.25)',
    40: 'rgba(239,68,68,0.4)',
    65: 'rgba(239,68,68,0.65)',
    70: 'rgba(239,68,68,0.7)',
    95: 'rgba(239,68,68,0.95)',
  },
  /** Base feedback.info / hidratação (azul) — acentos informativos translúcidos. */
  info: {
    8: 'rgba(59,130,246,0.08)',
    15: 'rgba(59,130,246,0.15)',
    60: 'rgba(59,130,246,0.6)',
    70: 'rgba(59,130,246,0.7)',
    80: 'rgba(59,130,246,0.8)',
  },
  /** Preto — backdrops de modal, escurecimento de imagem/câmera, sombra sólida (100). */
  black: {
    30: 'rgba(0,0,0,0.3)',
    32: 'rgba(0,0,0,0.32)',
    45: 'rgba(0,0,0,0.45)',
    55: 'rgba(0,0,0,0.55)',
    82: 'rgba(0,0,0,0.82)',
    100: 'rgba(0,0,0,1)',
  },
  /** Cinza neutro — macro "gordura", badge BLENDi Lite. */
  neutralGray: {
    25: 'rgba(107,114,128,0.25)',
    35: 'rgba(107,114,128,0.35)',
    90: 'rgba(107,114,128,0.9)',
  },
  /** Rosa decorativo — brilho de hero nos cards de conquista/upgrade. */
  pink: {
    10: 'rgba(236,72,153,0.1)',
    12: 'rgba(236,72,153,0.12)',
    14: 'rgba(236,72,153,0.14)',
  },
} as const;

/** Brilho de borda por tier de conquista (bronze/prata/ouro) nos cards de badge. Fixo nos dois temas. */
const badgeTier = {
  bronzeGlow: 'rgba(205,127,50,0.40)',
  bronzeIcon: 'rgba(205,127,50,0.90)',
  silverGlow: 'rgba(192,192,192,0.40)',
  silverIcon: 'rgba(192,192,192,0.90)',
  goldGlow: 'rgba(255,215,0,0.40)',
  goldIcon: 'rgba(255,215,0,0.90)',
} as const;

/**
 * Paleta "premium" (tela de upgrade, paywall do relatório semanal) — é uma
 * identidade visual separada do tema principal do app, não acompanha a
 * troca de tema claro/escuro.
 */
const premium = {
  amber: '#F59E0B',       // mesmo valor de feedback.warning; mantido à parte por ser identidade premium, não semântica de alerta
  amberDeep: '#F97316',
  amberPale: '#FDE68A',
  gold: '#FACC15',
  goldPale: '#FFE7A6',
  textOnGold: '#2D1600',
} as const;

/** Estrela de avaliação (RatingBottomSheet). Fixa nos dois temas. */
const rating = {
  starFilled: '#facc15',
} as const;

/** Cores de marca de terceiros — fixas por exigência externa, não acompanham o tema do app. */
const thirdParty = {
  google: '#4285F4', // azul oficial do botão "Entrar com Google"
} as const;

/**
 * Acentos decorativos de uso único — efeitos visuais específicos de um
 * componente (aurora, confete de level-up, balão de erro do chat, toast).
 * Fixos nos dois temas.
 */
const decorative = {
  toastBorder: 'rgba(255,107,107,0.22)',   // ToastViewport (iOS) — mesmo estilo pra todo toast, não só erro
  toastBackground: 'rgba(60,24,24,0.94)',
  shareSheetBackground: 'rgba(21,10,20,0.98)', // ShareFormatSheet — sempre escuro, como os share cards
  auroraGlow2: 'rgba(120,40,120,0.12)',        // AuroraBackground — 2ª luz do efeito aurora
  auroraGlow3: 'rgba(80,20,90,0.15)',          // AuroraBackground — 3ª luz do efeito aurora
  auroraDeep: '#1a0d1a',                        // AuroraBackground — stop do meio do gradiente escuro fixo (share cards)
  errorBubbleBackground: 'rgba(220,60,60,0.12)',
  errorBubbleBorder: 'rgba(220,80,80,0.28)',
  errorBubbleIcon: 'rgba(255,100,100,0.9)',
  levelUpCardBorder: 'rgba(211,120,203,1)',
} as const;

export interface Colors {
  brand: typeof brand;
  feedback: typeof feedback;
  neutral: typeof neutral;
  text: TextPalette;
  background: BackgroundPalette;
  overlay: typeof sharedOverlay & { plum: OverlayScale; white: OverlayScale };
  badgeTier: typeof badgeTier;
  premium: typeof premium;
  rating: typeof rating;
  thirdParty: typeof thirdParty;
  decorative: typeof decorative;
  /** CP-N4.1 — superfícies, séries e escalas dos gráficos (datavizTokens.ts). */
  dataviz: DatavizPalette;
  /** CP-R1 — superfícies do redesign: hero, controles, folha, abas (surfaceTokens.ts). */
  surface: SurfacePalette;
}

/** Tema claro (fundo branco, superfícies cinza claro). */
export const lightColors: Colors = {
  brand,
  feedback,
  neutral,
  badgeTier,
  premium,
  rating,
  thirdParty,
  decorative,
  dataviz: lightDataviz,
  surface: lightSurface,
  text: lightText,
  background: lightBackground,
  overlay: { ...sharedOverlay, plum: overlayPlumBase, white: overlayWhiteBase },
};

/** Tema escuro (Deep Plum) — visual original do app, antes da migração pro claro. */
export const darkColors: Colors = {
  brand,
  feedback,
  neutral,
  badgeTier,
  premium,
  rating,
  thirdParty,
  decorative,
  dataviz: darkDataviz,
  surface: darkSurface,
  text: darkText,
  background: darkBackground,
  // Direção invertida: no escuro, `.plum` passa a resolver pra escala branca
  // (overlay claro sobre fundo escuro) e vice-versa.
  overlay: { ...sharedOverlay, plum: overlayWhiteBase, white: overlayPlumBase },
};

/**
 * Export estático — resolve sempre pro tema claro. Usado só pelos poucos
 * arquivos que ficam com visual fixo independente do tema ativo do app
 * (share cards, ShareFormatSheet, AuthButton, overlay de câmera do
 * PantryScannerScreen). Todo o resto do app deve usar o hook `useColors()`
 * (apps/mobile/src/hooks/useColors.ts), que escolhe entre `lightColors` e
 * `darkColors` conforme o tema efetivo do usuário (Claro, Escuro ou Automático, que
 * segue o aparelho). Nenhum desses arquivos fixos usa `background.*` —
 * os share cards têm base escura própria (DARK_AURORA_BASE_COLORS).
 */
export const colors: Colors = lightColors;

// ─── Fontes ──────────────────────────────────────────────────────────────────

// Pesos com arquivo de verdade em cada família. A lista dos arquivos fica no app
// (apps/mobile/src/config/fonts.js) e o teste-guarda de lá confere estes comentários:
// um peso fora desta lista em fontFamily + fontWeight faz o teste falhar.
export const fonts = {
  display: 'Syne',   // Pesos: 400 (Regular), 500 (Medium), 600 (SemiBold), 700 (Bold), 800 (ExtraBold)
  body: 'DM Sans',   // Pesos: 400 (Regular), 500 (Medium), 700 (Bold); sem 300 nem 600 — 300 pedido → 400
  mono: 'DM Mono',   // Pesos: 300 (Light), 400 (Regular), 500 (Medium) — macros, timers, dados numéricos
} as const;

export const fontSizes = {
  xs: 11,   // Labels minúsculos, badges de unidade
  sm: 13,   // Captions, metadados, timestamps
  md: 15,   // Corpo de texto padrão
  lg: 17,   // Subtítulos, botões, itens de lista
  xl: 20,   // Títulos de seção, títulos de card
  '2xl': 24, // Títulos de tela
  '3xl': 32, // Display — valores de macro grandes, hero
  '4xl': 40, // Super display — onboarding, splash
} as const;

export const fontWeights = {
  light: '300',
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
  extrabold: '800',
} as const;

export const lineHeights = {
  tight: 1.2,   // Títulos e displays
  snug: 1.35,   // Subtítulos
  normal: 1.5,  // Corpo de texto
  relaxed: 1.7, // Texto longo, descrições de receita
} as const;

// ─── Espaçamentos ────────────────────────────────────────────────────────────
// Base: 1 unidade = 4pt. Escala em múltiplos de 4.

export const spacing = {
  px: 1,    // 1pt  — borders pontilhadas, separadores finos
  xs: 2,    // 2pt  — micro ajustes internos
  sm: 4,    // 4pt  — padding interno de badges e chips
  md: 8,    // 8pt  — gaps entre elementos inline
  lg: 12,   // 12pt — padding de botões pequenos
  xl: 16,   // 16pt — padding padrão de cards e telas
  '2xl': 20, // 20pt — gap entre seções compactas
  '3xl': 24, // 24pt — padding de seções
  '4xl': 32, // 32pt — gap entre blocos maiores
  '5xl': 40, // 40pt — margens de telas grandes
  '6xl': 48, // 48pt — espaçamento de hero/onboarding
  '7xl': 64, // 64pt — espaçamento máximo de layout
} as const;

// ─── Border Radius ───────────────────────────────────────────────────────────

export const borderRadius = {
  sm: 6,      // Tags, badges, chips
  md: 12,     // Botões, inputs, selects
  lg: 14,     // Cards, painéis, bottom sheets — alinhado com auth components
  sheet: 28,  // Topo das folhas grandes (+ Registrar, edição do Diário): 2× lg
  full: 9999, // Pills, avatares, Goal Rings
} as const;

// ─── Tamanhos de layout (CP-N3.2) ────────────────────────────────────────────
// Alvos de toque, controles e ícones. Antes cada tela repetia 44/48/20 soltos;
// as telas da dieta (cobertas pelo teste-guarda de número solto) usam daqui.

export const sizes = {
  hairline: 1,      // borda fina
  touchTarget: 44,  // menor alvo de toque acessível (iOS HIG / Material)
  control: 48,      // botão/campo de altura confortável
  iconXs: 14,       // selo dentro de chip
  iconSm: 16,       // ícone inline em texto
  iconMd: 20,       // ícone de linha/lista
  iconLg: 24,       // ícone de cabeçalho/ação
  iconXl: 40,       // ícone de estado de erro
  iconHero: 64,     // ícone de estado vazio
} as const;

// Opacidades de estado (desabilitado, pressionado).
export const opacities = {
  disabled: 0.45,
  pressed: 0.7,
} as const;

// Frações de layout em porcentagem (CP-N3.2 — correções da auditoria).
export const layoutFractions = {
  sheetMaxHeight: '90%', // folha (Modal) de baixo para cima: altura máxima, como as folhas do app
  halfColumn: '45%',     // campo numérico em duas colunas (sobra espaço para o gap entre elas)
  full: '100%',          // ocupa a largura toda do pai (botão de confirmar da folha)
} as const;

// ─── Movimento das folhas (CP-N3.5) ──────────────────────────────────────────
// Folha animada à mão (Animated, sem animationType do Modal): a roda de
// horário. Antes cada número vivia solto no arquivo.
export const sheetMotion = {
  openDelayMs: 20,     // espera o Modal ficar visível antes de animar
  backdropInMs: 200,   // fundo escurecendo ao abrir
  backdropOutMs: 160,  // fundo clareando ao fechar
  slideOutMs: 200,     // folha descendo ao fechar
  spring: { stiffness: 230, damping: 28, mass: 0.9 }, // folha subindo ao abrir
} as const;

// ─── Roda de horário (CP-N3.5) ───────────────────────────────────────────────
// Folha com duas rodas (horas : minutos). Usada pelo Daily Pulse (Perfil) e
// pelo horário da refeição (editor da dieta).
export const timeWheel = {
  itemHeight: 48,          // altura de cada número (= sizes.control)
  visibleItems: 5,         // números visíveis (o do meio é o escolhido)
  columnWidth: 80,         // largura de cada roda
  digitFontSize: 28,       // tamanho dos números
  digitLetterSpacing: -0.5,
  titleLetterSpacing: -0.3,
  dimOpacity: 0.3,         // números fora do centro
  separatorOpacity: 0.35,  // os dois pontos entre as rodas
  titleOpacity: 0.75,
  sheetRadius: 24,         // cantos de cima da folha
  handleWidth: 40,         // alça no topo da folha
  handleHeight: 4,
  scrollThrottleMs: 16,    // onScroll a cada quadro (60 fps): o centro acompanha o dedo
} as const;

// Linhas máximas de texto truncado (numberOfLines).
export const textLines = {
  single: 1, // título de cabeçalho, linha de detalhe
  double: 2, // nome de alimento/refeição em lista
} as const;

// ─── Sombras ─────────────────────────────────────────────────────────────────
// Compatível com React Native (iOS: shadow* props | Android: elevation).

export const shadows = {
  /** Sombra sutil para cards em repouso */
  low: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    elevation: 2,
  },
  /** Sombra média para modais e bottom sheets */
  medium: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 6,
  },
  /** Sombra forte para overlays e menus flutuantes */
  high: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.32,
    shadowRadius: 16,
    elevation: 12,
  },
} as const;

// ─── Objeto unificado ─────────────────────────────────────────────────────────
// Use quando for mais conveniente importar tudo de uma vez:
// import { tokens } from '@blendi/shared';

export const tokens = {
  colors,
  fonts,
  fontSizes,
  fontWeights,
  lineHeights,
  spacing,
  borderRadius,
  shadows,
  sizes,
  opacities,
  layoutFractions,
  textLines,
  sheetMotion,
  timeWheel,
  dataviz,
  surface,
  surfaceShadows,
} as const;

// ─── Tipos inferidos ──────────────────────────────────────────────────────────

export type Fonts = typeof fonts;
export type FontSizes = typeof fontSizes;
export type FontWeights = typeof fontWeights;
export type LineHeights = typeof lineHeights;
export type Spacing = typeof spacing;
export type BorderRadius = typeof borderRadius;
export type Shadows = typeof shadows;
export type Sizes = typeof sizes;
export type Opacities = typeof opacities;
export type LayoutFractions = typeof layoutFractions;
export type TextLines = typeof textLines;
export type SheetMotion = typeof sheetMotion;
export type TimeWheel = typeof timeWheel;
export type Tokens = typeof tokens;
