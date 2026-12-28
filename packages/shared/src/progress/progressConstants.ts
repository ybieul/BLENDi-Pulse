// CP-N4.1 — Números do Progresso: FONTE ÚNICA (API, app e textos do ⓘ leem
// daqui). Só constantes; as regras estão em progressRules.ts.

/** Períodos do Progresso, em dias. */
export const PROGRESS_PERIODS = [7, 30, 90] as const;
export type ProgressPeriod = (typeof PROGRESS_PERIODS)[number];

/** Período aberto por padrão: o maior que o grátis vê inteiro (o do mockup). */
export const PROGRESS_DEFAULT_PERIOD: ProgressPeriod = 30;

/** Constância: semanas (segunda a domingo) mostradas, contando a atual. */
export const CONSTANCY_WEEKS = 13;

/** Calorias por dia: a faixa da meta, como fração da meta DAQUELE dia. */
export const CALORIE_BAND_MIN_RATIO = 0.9;
export const CALORIE_BAND_MAX_RATIO = 1.1;

/** Dia completo (nível 4): proteína a partir desta fração da meta do dia. */
export const COMPLETE_DAY_PROTEIN_RATIO = 0.9;

/**
 * Constância: 0 sem registro; 1 só água ou suplemento; 2 comida registrada;
 * 3 meta de calorias batida; 4 dia completo.
 */
export const COMPLETENESS_LEVELS = [0, 1, 2, 3, 4] as const;
export type CompletenessLevel = (typeof COMPLETENESS_LEVELS)[number];
export const DAY_LEVEL = { empty: 0, extrasOnly: 1, food: 2, calorieGoal: 3, complete: 4 } as const satisfies Record<
  string,
  CompletenessLevel
>;

/** Ritmo das refeições: menos registros que isto não forma um padrão. */
export const MEAL_RHYTHM_MIN_SAMPLE = 5;

/** Datas escritas no eixo do gráfico de calorias. */
export const PROGRESS_AXIS_DATES = 5;
/** Marcas do relógio (0h, 6h, 12h, 18h). */
export const MEAL_RHYTHM_AXIS_HOURS = [0, 6, 12, 18] as const;

/** Dias (contando hoje) cujo Progresso fica guardado no aparelho para abrir sem internet. */
export const PROGRESS_CACHE_PERSISTED_DAYS = 2;

/**
 * Desenho de EXEMPLO atrás do bloqueio do grátis: ciclos fixos, inventados,
 * iguais para todo mundo. Nunca derivam de um registro de alguém.
 */
export const PROGRESS_EXAMPLE = {
  /** Consumo ÷ meta de cada dia (0 = sem registro). */
  calorieRatios: [0.94, 1.02, 0.82, 1.16, 0.98, 1.05, 0, 0.91, 1.08, 0.76, 1.01],
  /** Fração da meta de cada macro, dia a dia. */
  macroRatios: [0.96, 0.62, 0.84, 0.4, 0.9, 0.72, 1],
  /** Nível de cada dia da Constância. */
  levels: [2, 3, 4, 1, 3, 2, 0, 4, 3, 2, 4],
  /** Peso de cada hora do relógio (0h a 23h). */
  hours: [0, 0, 0, 0, 0, 0, 1, 4, 3, 0, 2, 1, 6, 4, 0, 1, 3, 1, 0, 4, 5, 2, 0, 0],
} as const;

// ─── CP-N4.2 — Minha dieta, Água e Suplementos ───────────────────────────────

/**
 * Fatias da rosca da dieta, na ordem do desenho e da legenda. "Seguida" =
 * comi + em parte (decisão 1); diferente e pulei não contam.
 */
export const DIET_ADHERENCE_SLICES = ['eaten', 'partial', 'deviated', 'skipped', 'unmarked'] as const;
export type DietAdherenceSlice = (typeof DIET_ADHERENCE_SLICES)[number];
export const DIET_FOLLOWED_SLICES = ['eaten', 'partial'] as const satisfies readonly DietAdherenceSlice[];

/**
 * Estado de um dia na linha de pontos de um suplemento:
 * • taken: tomou todas as doses do dia;
 * • partial: tomou parte das doses (meio ponto);
 * • missed: estava no stack e não tomou;
 * • pending: hoje, no stack, ainda sem marcar (não conta até marcar);
 * • notInStack: antes de entrar, depois de sair ou pausado (não conta).
 */
export const SUPPLEMENT_DAY_STATES = ['taken', 'partial', 'missed', 'pending', 'notInStack'] as const;
export type SupplementDayState = (typeof SUPPLEMENT_DAY_STATES)[number];

/** Sequência de um suplemento: olha até o maior período do Progresso para trás (o grátis, só o que o plano mostra). */
export const SUPPLEMENT_STREAK_LOOKBACK_DAYS = PROGRESS_PERIODS[PROGRESS_PERIODS.length - 1] as ProgressPeriod;

/** Períodos guardados de suplementos que saíram do stack (os mais antigos saem primeiro). */
export const SUPPLEMENT_STACK_HISTORY_MAX = 100;

/**
 * Ids de envio guardados no registro do dia de um suplemento (check e
 * desmarcar), para o reenvio da fila não contar duas vezes: o dobro do teto
 * de doses por dia (20), marcar e desmarcar todas.
 */
export const SUPPLEMENT_CHECK_REQUEST_IDS_MAX = 40;

/** Água no Progresso: ml num litro e casas decimais do número grande (2,3 L · 77,8 fl oz). */
export const ML_PER_LITER = 1000;
export const WATER_HERO_DECIMALS = 1;

/**
 * Exemplo atrás do bloqueio do grátis para Minha dieta, Água e Suplementos
 * (como PROGRESS_EXAMPLE: inventado, igual para todo mundo).
 */
export const PROGRESS_EXAMPLE_N42 = {
  /** Parte de cada fatia da rosca, na ordem de DIET_ADHERENCE_SLICES. */
  dietShares: [0.62, 0.12, 0.1, 0.08, 0.08],
  /** Água ÷ meta de cada dia. */
  waterRatios: [1.05, 0.8, 1.1, 0.6, 0.95, 1.2, 0.4, 1, 0.85, 1.15],
  /** Estado de cada dia nas linhas de suplemento (índice de SUPPLEMENT_DAY_STATES). */
  doseStates: [0, 0, 1, 0, 2, 0, 0, 0, 2, 0, 0],
  /** Linhas de suplemento do exemplo. */
  doseRows: 2,
} as const;
