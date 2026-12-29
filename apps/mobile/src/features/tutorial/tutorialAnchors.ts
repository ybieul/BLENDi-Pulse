// CP-C2 — Catálogo das âncoras que ESTA versão do app tem.
//
// O roteiro pode vir do servidor com etapas de uma versão mais nova do app.
// Etapa cuja âncora não está aqui é pulada sem esperar (e continua "não
// vista": aparece no modo novidades quando o usuário atualizar o app).
// Um teste (tutorialAnchors.test.ts) garante que toda âncora daqui é usada
// em alguma tela e que toda âncora do roteiro inicial está aqui.
export const TUTORIAL_ANCHOR_IDS = [
  // Home
  'home.header',
  'home.logWater',
  'home.quickBlend',
  // CP-R1: hero do dia (anéis viraram barras); home.rings se aposentou (CP-D2).
  'home.goals',
  'home.streak',
  'home.missions',
  'home.protocols',
  // CP-D2: carrossel das receitas do dia (âncora nova: o app antigo, com o
  // card de uma receita só, pula a etapa nova em vez de mostrá-la errada) e
  // card "O que tem na sua geladeira?".
  'home.dailyRecipes',
  'home.pantryCard',
  // Pulse AI
  'pulseAi.input',
  'pulseAi.howToUse',
  'pulseAi.usage',
  'pulseAi.history',
  'pulseAi.favorites',
  // CP-D2: aba "Pantry Scanner" do seletor do topo (o ícone do cabeçalho,
  // âncora pulseAi.pantry, saiu).
  'pulseAi.pantryTab',
  // Blend
  'blend.modeToggle',
  'blend.timer',
  'blend.controls',
  // Track
  'track.shoppingLists',
  'track.hydration',
  'track.stack',
  'track.history',
  // CP-N3.5 — Registrar (botão do meio da barra), Diário (segmentos, "+" da
  // refeição, Planejado), Minha dieta (card Hoje, Listas, tela Minha dieta) e
  // a prévia do editor de refeição (DietMealPreviewScreen).
  'register.button',
  'diary.segments',
  'diary.mealAdd',
  'diary.planned',
  'diet.todayCard',
  'diet.listsEntries',
  'diet.planEmpty',
  'diet.planOverview',
  'diet.planTotals',
  'dietPreview.banner',
  'dietPreview.nameTime',
  'dietPreview.dayTypes',
  'dietPreview.mode',
  'dietPreview.options',
  'dietPreview.foods',
  'dietPreview.total',
  // Me
  'me.level',
  'me.weeklyReport',
  'me.badges',
  'me.modelGoal',
  'me.nutritionGoals',
  'me.allergies',
  'me.preferences',
  'me.replay',
  'me.plan',
] as const;

export type TutorialAnchorId = (typeof TUTORIAL_ANCHOR_IDS)[number];

const KNOWN_ANCHORS: ReadonlySet<string> = new Set(TUTORIAL_ANCHOR_IDS);

export function isKnownTutorialAnchor(id: string): id is TutorialAnchorId {
  return KNOWN_ANCHORS.has(id);
}
