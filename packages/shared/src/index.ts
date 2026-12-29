// @blendi/shared — ponto de entrada
// Tipos de domínio, design tokens, schemas de validação e utilitários
// compartilhados entre apps/mobile e apps/api.

export type * from './types';
export * from './tokens';
export * from './blenderLimits';
export * from './aiRequestBudget';
export * from './planLimits';
// CP-N0.4 — features de IA (custo), cotas do contador e catálogo de eventos.
export * from './aiFeatures';
export * from './usageQuota';
// CP-N0.4a — listas do domínio do contador de calorias.
export * from './calorieCounter';
export * from './analytics/events';
export * from './recipeContent';

// Schemas Zod + tipos inferidos (backend e mobile)
export * from './schemas/allergies';
export * from './schemas/auth';
export * from './schemas/blendLog';
export * from './schemas/favorite';
export * from './schemas/shoppingList';
export * from './schemas/pantryScanner';
export * from './schemas/pulseAi';
export * from './schemas/supplementStack';
export * from './schemas/user';
export * from './schemas/weeklyReport';
export * from './schemas/tutorial';
// CP-N1.1 — FoodLog, meta do dia e respostas de /nutrition.
export * from './schemas/nutrition';
// CP-N1.3 — registro de água (dia local e id do envio).
export * from './schemas/hydration';
// CP-N2.3 — copiar registros (POST /food-logs/copy, só Pro).
export * from './schemas/foodLogCopy';
// CP-N3.1 — dieta: constantes, contas de unidade/macros, schemas de
// /user-foods, /saved-meals e /diet-plan, e a dieta máxima (teste do corpo).
export * from './diet/dietConstants';
export * from './diet/dietMath';
export * from './diet/dietFixtures';
export * from './schemas/diet';
// CP-N3.2 — códigos de erro e data.limit da dieta (movidos da API), unidades
// que resolvem por alimento, mapeadores resposta → entrada e lookup híbrido.
export * from './diet/dietErrorCodes';
export * from './diet/dietUnits';
export * from './diet/dietMappers';
// CP-N3.3 — marcar refeição da dieta (funções puras da API e do app) e os
// formatos de /diet-plan/meals/:mealId/log, /diet-plan/day, registro de
// Meus alimentos e de refeição salva.
export * from './diet/dietMarking';
export * from './schemas/dietMarking';
// CP-N3.4 — metas (modos, piso, menor, consentimento, onboarding) e aderência.
export * from './targets/targetConstants';
export * from './targets/targetRules';
export * from './schemas/targets';
export * from './diet/dietAdherence';
// CP-N2.2 — respostas de GET /users/me e GET /daily-missions.
export * from './schemas/userProfile';
export * from './schemas/dailyMission';
export * from './tutorial/tutorial.content';
export * from './utils/level.utils';
export * from './utils/homeRecipeCompatibility';
export * from './utils/textMatching';
export * from './utils/personName';
export * from './utils/logRedaction';
export * from './utils/timezone.utils';
// CP-N1.1 — regra de "meta de calorias batida" (movida da API).
export * from './utils/calorieGoal.utils';
// CP-N1.3 — função única das metas diárias (carbo/gordura/água ausentes).
export * from './utils/dailyTargets.utils';
// CP-N3.2 — diferença em % (total da dieta × meta declarada).
export * from './utils/percent.utils';
// CP-N0.3 — datas e "hoje" (dia local, janela de retroativo, semana).
export * from './dates';
// CP-N4.1 — Progresso: constantes, regras puras e tokens de visualização.
export * from './progress/progressConstants';
export * from './progress/progressRules';
// CP-N4.2 — Minha dieta, Água e Suplementos (regras puras).
export * from './progress/progressSeries';
export * from './datavizTokens';
export * from './surfaceTokens';
export type { HistoryQuery, SupplementCheckInput, SupplementItem, UpdateSupplementStackInput } from './schemas/supplementStack';
export type {
  CalculateMacrosInput,
  CalculateMacrosResponse,
  DailyPulseTimeInput,
  NotificationPreferencesInput,
  UpdateUserInput,
} from './schemas/user';
// CP-N4.4 — Relatório semanal: constantes, frases da capa e regras puras.
export * from './weeklyReport/weeklyReportConstants';
export * from './weeklyReport/weeklyHeadlines';
export * from './weeklyReport/weeklyReportRules';
