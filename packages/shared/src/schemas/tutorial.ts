// CP-C2 — Schema do roteiro do tutorial guiado (coach marks) e do progresso.
//
// O roteiro é DADO, não código: o backend serve (GET /tutorial) e o app tem
// uma cópia embutida (packages/shared/src/tutorial/tutorial.content.ts). Os
// dois passam por este mesmo schema. Regras de compatibilidade:
//   - Campo novo e opcional numa etapa: app antigo ignora (Zod tira chaves
//     desconhecidas por padrão), nada quebra.
//   - Mudança incompatível de formato: sobe TUTORIAL_SCHEMA_VERSION. App
//     antigo recusa o roteiro do servidor e usa a cópia embutida.
//   - `screen` e `anchor` são texto livre (com formato) e não enum: o app
//     decide em tempo de execução se conhece a tela/âncora. Etapa que aponta
//     para tela/âncora que a versão instalada não tem é pulada em silêncio.
//   - `condition` é uma lista FECHADA: condição desconhecida recusa o roteiro
//     inteiro (o app cai na cópia embutida). Condição nova = schemaVersion novo.
//   - Marcadores no texto ({{waterGlass}}...) também são lista FECHADA e
//     fazem parte da schemaVersion: marcador desconhecido recusa o roteiro
//     inteiro, então um app antigo nunca mostra "{{...}}" cru. Marcador novo
//     = subir TUTORIAL_SCHEMA_VERSION (app antigo usa a cópia embutida).
//     A schemaVersion 1 (CP-C2/CP-C2a, nunca publicada sem marcadores) já
//     inclui os quatro marcadores abaixo.
//   - CP-N3.5 — schemaVersion 2: `topic` em toda etapa, `fullTourOnly` e as
//     condições hasDiet/noDiet. O app novo manda o cabeçalho
//     TUTORIAL_SCHEMA_HEADER com a versão que entende; sem ele (builds
//     antigos), a API serve o mesmo roteiro convertido para a versão 1 por
//     toLegacyTutorialContent (sem topic/fullTourOnly e sem as etapas de
//     condição que o app antigo não conhece). Ver docs/tutorial/README.md.
import { z } from 'zod';

/** Versão do formato. O app só aceita roteiro com a versão que conhece. */
export const TUTORIAL_SCHEMA_VERSION = 2;
/** Versão dos builds antigos (até o CP-N3.4): a API ainda serve esta para eles. */
export const TUTORIAL_LEGACY_SCHEMA_VERSION = 1;
/**
 * Cabeçalho do GET /tutorial com a schemaVersion que o app entende. Ausente =
 * build antigo (versão 1). Minúsculo: o Express normaliza os nomes assim.
 */
export const TUTORIAL_SCHEMA_HEADER = 'x-tutorial-schema';

/**
 * CP-N3.5 — Temas do tutorial (lista fechada). Toda etapa tem um; a página
 * Tutoriais do Perfil tem um item por tema, nesta ordem.
 */
export const TUTORIAL_TOPICS = ['home', 'register', 'diary', 'diet', 'blend', 'pulseAi', 'profile'] as const;
export type TutorialTopic = (typeof TUTORIAL_TOPICS)[number];
const TOPIC_SET: ReadonlySet<string> = new Set(TUTORIAL_TOPICS);
export function isTutorialTopic(value: unknown): value is TutorialTopic {
  return typeof value === 'string' && TOPIC_SET.has(value);
}

/** Idiomas exigidos em toda etapa (os mesmos do app). */
export const TUTORIAL_LOCALES = ['en', 'pt-BR'] as const;
export type TutorialLocale = (typeof TUTORIAL_LOCALES)[number];

/**
 * Condições aceitas (lista fechada e tipada). Sem condição = vale para todos.
 *   isPro / notPro       → plano Pulse Pro ativo ou não
 *   hasBlendi / noBlendi → blendiOwnership 'blendi' (ausente conta como
 *                          'blendi', mesmo padrão do app) ou 'other'/'none'
 *   hasDiet / noDiet     → (CP-N3.5, schemaVersion 2) dieta ativa em Minha
 *                          dieta ou não; sem resposta do servidor = noDiet
 */
export const TUTORIAL_LEGACY_CONDITION_VALUES = ['isPro', 'notPro', 'hasBlendi', 'noBlendi'] as const;
export const TUTORIAL_CONDITION_VALUES = [...TUTORIAL_LEGACY_CONDITION_VALUES, 'hasDiet', 'noDiet'] as const;
export type TutorialCondition = (typeof TUTORIAL_CONDITION_VALUES)[number];
export type TutorialLegacyCondition = (typeof TUTORIAL_LEGACY_CONDITION_VALUES)[number];
const LEGACY_CONDITIONS: ReadonlySet<string> = new Set(TUTORIAL_LEGACY_CONDITION_VALUES);

export const TUTORIAL_PLACEMENT_VALUES = ['above', 'below', 'auto'] as const;
export type TutorialPlacement = (typeof TUTORIAL_PLACEMENT_VALUES)[number];

// Limites pensados para o balão caber num iPhone SE (375 x 667 pt) com fonte
// padrão: título em até 2 linhas, texto em até ~8 linhas. Textos maiores
// empurrariam o balão para cima do elemento destacado.
export const TUTORIAL_TITLE_MAX_LENGTH = 48;
export const TUTORIAL_BODY_MAX_LENGTH = 300;
export const TUTORIAL_STEP_ID_MAX_LENGTH = 64;
/** Teto de etapas num roteiro (e de ids numa requisição de progresso). */
export const TUTORIAL_MAX_STEPS = 100;

/** "home.rings", "pulseAi.pantry": segmentos camelCase separados por ponto. */
export const TUTORIAL_STEP_ID_PATTERN = /^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/;
/** Mesmo formato do id da etapa. */
export const TUTORIAL_ANCHOR_ID_PATTERN = TUTORIAL_STEP_ID_PATTERN;
/** Nome de rota do React Navigation: "Home", "PulseAIChat", "TrackMain". */
export const TUTORIAL_SCREEN_PATTERN = /^[A-Z][A-Za-z0-9]{1,40}$/;

/**
 * Marcadores aceitos no título e no texto. O app preenche na hora de mostrar:
 *   waterGlass        → copo da ação rápida na unidade da conta ("250 ml" / "8.5 fl oz")
 *   freeAiPerDay      → FREE_PULSE_AI_MESSAGES_PER_DAY
 *   freeScansPerMonth → FREE_PANTRY_SCANS_PER_MONTH
 *   missionsPerDay    → DAILY_MISSIONS_PER_DAY
 */
export const TUTORIAL_MARKERS = ['waterGlass', 'freeAiPerDay', 'freeScansPerMonth', 'missionsPerDay'] as const;
export type TutorialMarker = (typeof TUTORIAL_MARKERS)[number];
export type TutorialMarkerValues = Record<TutorialMarker, string>;

/**
 * Maior texto que cada marcador pode virar. O limite do balão vale para o
 * texto preenchido: o schema mede com estes tamanhos no lugar de cada marcador.
 */
export const TUTORIAL_MARKER_MAX_LENGTH: Record<TutorialMarker, number> = {
  waterGlass: 12,
  freeAiPerDay: 3,
  freeScansPerMonth: 3,
  missionsPerDay: 3,
};

/** Teto do texto cru (com marcadores ainda por preencher). */
const RAW_TEXT_MAX_LENGTH = 600;
const MARKER_PATTERN = /\{\{([^{}]*)\}\}/g;
const KNOWN_MARKERS: ReadonlySet<string> = new Set(TUTORIAL_MARKERS);

/** Marcadores do texto, na ordem em que aparecem (válidos ou não). */
export function findTutorialMarkers(text: string): string[] {
  return [...text.matchAll(MARKER_PATTERN)].map(match => match[1] ?? '');
}

/** true se todo marcador é conhecido e não sobra chave solta ("{{" ou "}}"). */
export function hasOnlyKnownTutorialMarkers(text: string): boolean {
  if (!findTutorialMarkers(text).every(name => KNOWN_MARKERS.has(name))) return false;
  const stripped = text.replace(MARKER_PATTERN, '');
  return !stripped.includes('{{') && !stripped.includes('}}');
}

/** Preenche os marcadores. Marcador desconhecido fica como está (quem chama checa). */
export function fillTutorialText(text: string, values: TutorialMarkerValues): string {
  return text.replace(MARKER_PATTERN, (whole, name: string) =>
    KNOWN_MARKERS.has(name) ? values[name as TutorialMarker] : whole
  );
}

/** Tamanho do texto com cada marcador no maior valor possível. */
export function measureFilledTutorialText(text: string): number {
  return text.replace(MARKER_PATTERN, (whole, name: string) =>
    KNOWN_MARKERS.has(name) ? 'x'.repeat(TUTORIAL_MARKER_MAX_LENGTH[name as TutorialMarker]) : whole
  ).length;
}

function markedTextSchema(maxFilledLength: number) {
  return z
    .string({ required_error: 'errors.validation.required' })
    .trim()
    .min(1, 'errors.validation.required')
    .max(RAW_TEXT_MAX_LENGTH, 'errors.validation.too_long')
    .superRefine((value, ctx) => {
      if (!hasOnlyKnownTutorialMarkers(value)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'tutorial/unknown-marker' });
        return;
      }
      if (measureFilledTutorialText(value) > maxFilledLength) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'errors.validation.too_long' });
      }
    });
}

const stepIdSchema = z
  .string({ required_error: 'errors.validation.required' })
  .max(TUTORIAL_STEP_ID_MAX_LENGTH, 'errors.validation.too_long')
  .regex(TUTORIAL_STEP_ID_PATTERN, 'errors.validation.invalid_format');

const localizedTextSchema = z.object({
  title: markedTextSchema(TUTORIAL_TITLE_MAX_LENGTH),
  body: markedTextSchema(TUTORIAL_BODY_MAX_LENGTH),
});

/** Texto nos dois idiomas, os dois obrigatórios. */
export const tutorialTextSchema = z.object({
  en: localizedTextSchema,
  'pt-BR': localizedTextSchema,
});

// Campos comuns às duas versões do formato.
const baseStepShape = {
  /** Estável e único. Nunca reaproveitar o id de uma etapa removida. */
  id: stepIdSchema,
  /** Posição no tour (crescente, única). Deixe folga (10, 20, 30...). */
  order: z.number().int().min(0).max(100_000),
  /** Nome da rota do app onde a etapa aparece. */
  screen: z.string().regex(TUTORIAL_SCREEN_PATTERN, 'errors.validation.invalid_format'),
  /** Id da âncora (<TutorialAnchor id>). Sem âncora = balão centralizado. */
  anchor: z
    .string()
    .max(TUTORIAL_STEP_ID_MAX_LENGTH, 'errors.validation.too_long')
    .regex(TUTORIAL_ANCHOR_ID_PATTERN, 'errors.validation.invalid_format')
    .optional(),
  placement: z.enum(TUTORIAL_PLACEMENT_VALUES).default('auto'),
  /** contentVersion em que a etapa entrou (documenta o "novidades"). */
  addedInVersion: z.number().int().min(1),
  text: tutorialTextSchema,
};

export const tutorialStepSchema = z.object({
  ...baseStepShape,
  condition: z.enum(TUTORIAL_CONDITION_VALUES).optional(),
  /** CP-N3.5 — tema da etapa (página Tutoriais, tour por tema). */
  topic: z.enum(TUTORIAL_TOPICS),
  /** CP-N3.5 — só no tour completo (boas-vindas e fechamento): fora do tour por tema. */
  fullTourOnly: z.boolean().optional(),
});

/** Etapa no formato 1 (builds até o CP-N3.4): sem tema e só as condições antigas. */
export const tutorialLegacyStepSchema = z.object({
  ...baseStepShape,
  condition: z.enum(TUTORIAL_LEGACY_CONDITION_VALUES).optional(),
});

function checkStepList(
  content: { contentVersion: number; steps: Array<{ id: string; order: number; addedInVersion: number }> },
  ctx: z.RefinementCtx
): void {
  const ids = new Set<string>();
  const orders = new Set<number>();

  content.steps.forEach((step, index) => {
    if (ids.has(step.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps', index, 'id'], message: 'tutorial/duplicate-step-id' });
    }
    ids.add(step.id);

    if (orders.has(step.order)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['steps', index, 'order'], message: 'tutorial/duplicate-step-order' });
    }
    orders.add(step.order);

    if (step.addedInVersion > content.contentVersion) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['steps', index, 'addedInVersion'],
        message: 'tutorial/added-after-content-version',
      });
    }
  });
}

export const tutorialContentSchema = z
  .object({
    schemaVersion: z.literal(TUTORIAL_SCHEMA_VERSION),
    /** Sobe a cada mudança no roteiro (etapa nova, texto novo). */
    contentVersion: z.number().int().min(1),
    /** Abertura do modo "novidades" (só etapas ainda não vistas). */
    whatsNewIntro: tutorialTextSchema,
    steps: z.array(tutorialStepSchema).min(1).max(TUTORIAL_MAX_STEPS),
  })
  .superRefine(checkStepList);

/**
 * Roteiro no formato 1, exatamente como um build antigo valida (o schema dele
 * era este). A API confere a conversão com ele antes de servir.
 */
export const tutorialLegacyContentSchema = z
  .object({
    schemaVersion: z.literal(TUTORIAL_LEGACY_SCHEMA_VERSION),
    contentVersion: z.number().int().min(1),
    whatsNewIntro: tutorialTextSchema,
    steps: z.array(tutorialLegacyStepSchema).min(1).max(TUTORIAL_MAX_STEPS),
  })
  .superRefine(checkStepList);

export type TutorialText = z.infer<typeof tutorialTextSchema>;
export type TutorialStep = z.infer<typeof tutorialStepSchema>;
/** Roteiro como escrito no arquivo de dados (placement pode faltar). */
export type TutorialContentInput = z.input<typeof tutorialContentSchema>;
/** Roteiro validado (placement sempre preenchido). */
export type TutorialContent = z.infer<typeof tutorialContentSchema>;
/** Roteiro no formato 1 (o que um build antigo recebe). */
export type TutorialLegacyContent = z.infer<typeof tutorialLegacyContentSchema>;

// ─── Progresso (1 documento por usuário) ─────────────────────────────────────

/** Progresso como a API devolve (GET/PATCH /tutorial/progress). */
export const tutorialProgressSchema = z.object({
  /** Etapas já tratadas: vistas, ou dispensadas por Pular/Concluir. */
  seenStepIds: z.array(z.string()).max(1000),
  lastStepId: z.string().nullable(),
  completedAt: z.string().nullable(),
  skippedAt: z.string().nullable(),
  /** Maior contentVersion que o usuário já viu. */
  contentVersion: z.number().int().min(0).nullable(),
});
export type TutorialProgress = z.infer<typeof tutorialProgressSchema>;

export const EMPTY_TUTORIAL_PROGRESS: TutorialProgress = {
  seenStepIds: [],
  lastStepId: null,
  completedAt: null,
  skippedAt: null,
  contentVersion: null,
};

/**
 * Corpo do PATCH /tutorial/progress. Tudo opcional; o servidor junta
 * (nunca apaga) os ids e ignora id que não está no roteiro atual.
 */
export const updateTutorialProgressSchema = z
  .object({
    seenStepIds: z
      .array(z.unknown(), { invalid_type_error: 'errors.validation.invalid_option' })
      .max(TUTORIAL_MAX_STEPS, 'errors.validation.too_long')
      .pipe(z.array(stepIdSchema))
      .optional(),
    lastStepId: stepIdSchema.nullable().optional(),
    status: z.enum(['completed', 'skipped']).optional(),
    contentVersion: z.number().int().min(1).max(1_000_000).optional(),
  })
  .strict();
export type UpdateTutorialProgressInput = z.infer<typeof updateTutorialProgressSchema>;

/**
 * Valida um roteiro vindo de fora (servidor, cache local). Nunca lança:
 * roteiro inválido, de outra schemaVersion ou malformado vira `null` e quem
 * chamou usa a cópia embutida.
 */
export function parseTutorialContent(raw: unknown): TutorialContent | null {
  const result = tutorialContentSchema.safeParse(raw);
  return result.success ? result.data : null;
}

/**
 * CP-N3.5 — Converte o roteiro atual para o formato 1, que os builds antigos
 * validam: tira `topic` e `fullTourOnly` (o schema antigo também os tiraria,
 * mas assim o que sai da API é exatamente o que eles leem) e deixa de fora as
 * etapas com condição que o app antigo não conhece (hasDiet/noDiet), que
 * fariam o app recusar o roteiro inteiro. Os ids continuam os mesmos: o
 * progresso no servidor é um só para as duas versões.
 */
export function toLegacyTutorialContent(content: TutorialContent): TutorialLegacyContent {
  return {
    schemaVersion: TUTORIAL_LEGACY_SCHEMA_VERSION,
    contentVersion: content.contentVersion,
    whatsNewIntro: content.whatsNewIntro,
    steps: content.steps
      .filter(step => step.condition === undefined || LEGACY_CONDITIONS.has(step.condition))
      .map(({ topic: _topic, fullTourOnly: _fullTourOnly, condition, ...rest }) => ({
        ...rest,
        ...(condition !== undefined && { condition: condition as TutorialLegacyCondition }),
      })),
  };
}

/**
 * Qual versão do formato servir para o valor do cabeçalho TUTORIAL_SCHEMA_HEADER.
 * Ausente ou inválido = build antigo (1). Maior que a do servidor = a do
 * servidor (o app recusa se não entender e usa a cópia embutida).
 */
export function resolveTutorialSchemaVersion(header: string | string[] | undefined): number {
  const raw = Array.isArray(header) ? header[0] : header;
  const parsed = raw === undefined ? NaN : Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < TUTORIAL_SCHEMA_VERSION) return TUTORIAL_LEGACY_SCHEMA_VERSION;
  return TUTORIAL_SCHEMA_VERSION;
}
