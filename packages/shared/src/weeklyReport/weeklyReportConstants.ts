// CP-N4.4 — Números do relatório semanal: FONTE ÚNICA (API, app e textos do
// ⓘ leem daqui). Só constantes; as regras estão em weeklyReportRules.ts.

/**
 * Versão do gerador: 2 = pelo diário (CP-N1.4c); 3 = redesign (dias, mapa da
 * dieta, melhor dia, frase); 4 = frase própria do grátis (capa.freeHeadline).
 */
export const WEEKLY_REPORT_GENERATOR_VERSION = 4;

/**
 * Regeneração na leitura (decisão 3): relatório de uma das últimas N semanas
 * (contando a semana atual) com versão anterior é refeito na hora.
 */
export const WEEKLY_REPORT_REGENERATE_ON_READ_WEEKS = 13;

/** Notificação do grátis (decisão 5): só com pelo menos N dias registrados na semana. */
export const WEEKLY_REPORT_FREE_NOTIFY_MIN_LOGGED_DAYS = 1;

/**
 * O job só gera relatório (e notifica) para quem teve atividade (dia de
 * atividade ou qualquer registro) nos últimos N dias. Conta parada não ganha
 * relatório vazio toda segunda.
 */
export const WEEKLY_REPORT_ACTIVE_WITHIN_DAYS = 90;

/** As seções do relatório, na ordem da tela. */
export const WEEKLY_REPORT_SECTIONS = [
  'cover',
  'nutritionByDay',
  'dietMap',
  'bestDay',
  'water',
  'supplements',
  'gamification',
] as const;
export type WeeklyReportSection = (typeof WEEKLY_REPORT_SECTIONS)[number];

/** O que o grátis vê (decisão 4); as demais vão bloqueadas, sem os dados. */
export const WEEKLY_REPORT_FREE_SECTIONS = ['cover', 'nutritionByDay'] as const satisfies readonly WeeklyReportSection[];

/**
 * Estado de uma célula do Mapa da dieta (refeição × dia):
 * • eaten / partial / deviated / skipped: a marcação do dia (partial leva a fração);
 * • unmarked: planejada e sem marcação;
 * • notPlanned: havia dieta, mas a refeição não valia naquele dia (outra versão ou outro tipo de dia);
 * • noDiet: nenhuma versão da dieta valia no dia.
 */
export const DIET_MAP_CELL_STATUSES = ['eaten', 'partial', 'deviated', 'skipped', 'unmarked', 'notPlanned', 'noDiet'] as const;
export type DietMapCellStatus = (typeof DIET_MAP_CELL_STATUSES)[number];

/** Metas que contam para o Melhor dia (decisão 2), na ordem do texto. */
export const BEST_DAY_GOALS = ['diet', 'calories', 'protein', 'water'] as const;
export type BestDayGoal = (typeof BEST_DAY_GOALS)[number];

// ─── Frase da capa (decisão 1) ───────────────────────────────────────────────

/**
 * Regras da frase, na ORDEM DE PRIORIDADE: vale a primeira que casa. Cada uma
 * tem a frase pronta em weeklyHeadlines.ts (en e pt-BR), com a mesma chave.
 */
export const WEEKLY_HEADLINE_KEYS = [
  'noLogs',
  'roundWeek',
  'dietStrong',
  'steadyProteinClose',
  'steadyProteinHit',
  'waterWeekendMissing',
  'waterStrong',
  'weekendMissing',
  'steady',
  'supplementsStrong',
  'caloriesInRange',
  'started',
] as const;
export type WeeklyHeadlineKey = (typeof WEEKLY_HEADLINE_KEYS)[number];

/**
 * Regras puladas na frase do GRÁTIS: falam de seções bloqueadas (água e
 * suplementos), e a frase da capa não pode revelar o que está atrás do cadeado.
 */
export const WEEKLY_HEADLINE_FREE_SKIPPED = ['waterWeekendMissing', 'waterStrong', 'supplementsStrong'] as const satisfies readonly WeeklyHeadlineKey[];

/** Limiares das regras da frase. */
export const WEEKLY_HEADLINE_THRESHOLDS = {
  /** "Semana constante": dias registrados. */
  steadyLoggedDays: 6,
  /** "Semana redonda": dias completos (nível 4 da Constância). */
  roundWeekCompleteDays: 5,
  /** "Dieta seguida": % das refeições planejadas. */
  dietStrongPercent: 90,
  /** "Proteína quase lá": média da proteína ÷ média da meta, a partir de… (abaixo de 1). */
  proteinCloseRatio: 0.8,
  /** "Proteína em dia": dias com a meta de proteína batida. */
  proteinHitDays: 5,
  /** "Água em dia": dias com a meta de água batida. */
  waterGoalDays: 5,
  /** "Faltou o fim de semana": dias úteis registrados (segunda a sexta). */
  weekdaysLogged: 4,
  /** "Suplementos em dia": dias tomados ÷ dias que contavam. */
  supplementsRatio: 0.9,
  /** "Calorias na faixa": dias com a meta de calorias batida. */
  calorieGoalDays: 4,
} as const;

/** Tamanho máximo da frase (cabe em 2 linhas no balão da capa). */
export const WEEKLY_HEADLINE_MAX_CHARS = 64;

/** Os dias do fim de semana (localDateWeekday: segunda = 1 … domingo = 7). */
export const WEEKEND_WEEKDAYS = [6, 7] as const;

// ─── Exemplo atrás do bloqueio do grátis ─────────────────────────────────────

/**
 * Desenho de EXEMPLO das seções bloqueadas (como PROGRESS_EXAMPLE): ciclos
 * fixos, inventados, iguais para todo mundo. Nunca derivam de um registro.
 */
export const WEEKLY_REPORT_EXAMPLE = {
  /** Estado de cada célula do mapa (índice de DIET_MAP_CELL_STATUSES), linha a linha. */
  dietMap: [
    [0, 0, 1, 0, 0, 2, 0],
    [0, 3, 0, 0, 1, 0, 4],
    [0, 0, 0, 2, 0, 0, 0],
    [1, 0, 4, 0, 0, 3, 0],
  ],
  /** Fração das células "em parte". */
  partialFraction: 0.5,
  /** Água ÷ meta de cada dia. */
  waterRatios: [1, 0.8, 1, 0.55, 1, 0.9, 0.4],
  /** Suplementos: dias tomados de 7. */
  supplementsTaken: [7, 5, 6],
  /** Melhor dia: metas batidas. */
  bestDayGoals: 4,
  /** Streak e XP. */
  streak: 12,
  xp: 340,
  level: 4,
  missions: 9,
} as const;

/** Mapa da dieta: o sinal da célula "em parte" é o da fração mais perto. */
export const DIET_MAP_PARTIAL_GLYPHS = [
  { fraction: 0.25, glyph: '¼', name: 'quarter' },
  { fraction: 0.5, glyph: '½', name: 'half' },
  { fraction: 0.75, glyph: '¾', name: 'threeQuarters' },
] as const;
/** Mapa da dieta: sinal da célula "desviei". */
export const DIET_MAP_DEVIATED_GLYPH = '≈';

// ─── CP-N4.5 — Comparação com a semana anterior na capa (decisão 1) ─────────

/** Os 4 números da capa que se comparam com a semana anterior, na ordem da capa. */
export const WEEKLY_COMPARISON_METRICS = ['calories', 'diet', 'protein', 'xp'] as const;
export type WeeklyComparisonMetric = (typeof WEEKLY_COMPARISON_METRICS)[number];

/**
 * Tom de cada número: 'good' = subir é bom (▲ no verde de sucesso; descer é
 * ▼ NEUTRO, nunca vermelho); 'neutral' = nem subir nem descer é bom por si
 * só (kcal: sempre neutro).
 */
export const WEEKLY_COMPARISON_TONE = {
  calories: 'neutral',
  diet: 'good',
  protein: 'good',
  xp: 'good',
} as const satisfies Record<WeeklyComparisonMetric, 'good' | 'neutral'>;

/**
 * Unidade da diferença: 'percent' = % sobre a semana anterior; 'points' =
 * pontos percentuais (a % da dieta: de 80% para 86% é "▲ 6 p.p.", não % de %).
 */
export const WEEKLY_COMPARISON_UNIT = {
  calories: 'percent',
  diet: 'points',
  protein: 'percent',
  xp: 'percent',
} as const satisfies Record<WeeklyComparisonMetric, 'percent' | 'points'>;

/** Casas decimais da diferença GUARDADA (a tela arredonda para inteiro). */
export const WEEKLY_COMPARISON_STORED_DECIMALS = 2;
