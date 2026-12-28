// apps/mobile/src/config/cache.config.ts
// Fonte única de verdade para TTLs e limites de cache do app mobile.
// Qualquer ajuste aqui impacta diretamente frescor dos dados, uso offline e
// quantidade de chamadas que o app faz para a API.

export const CACHE_CONFIG = {
  /**
   * 7 dias. Aumentar reduz chamadas à API, mas pode entregar receitas desatualizadas
   * se o prompt do sistema do Pulse AI for melhorado no backend.
   */
  PULSE_AI_RESPONSES_TTL: 7 * 24 * 60 * 60 * 1000,

  /**
   * 30 dias. Favoritos raramente mudam fora de ações explícitas do usuário,
   * então um TTL longo melhora a experiência offline sem custo relevante.
   */
  FAVORITES_TTL: 30 * 24 * 60 * 60 * 1000,

  /**
   * 7 dias. Aumentar preserva mais histórico local e reduz refetches,
   * enquanto reduzir o TTL força sincronizações mais frequentes.
   */
  BLEND_HISTORY_TTL: 7 * 24 * 60 * 60 * 1000,

  /**
   * 7 dias. Listas de compras precisam sobreviver a reinícios do app para uso
   * offline completo, mas não devem ficar persistidas por tempo indeterminado.
   */
  SHOPPING_LISTS_TTL: 7 * 24 * 60 * 60 * 1000,

  /**
   * 1 hora. Semana de água do Diário (GET /hydration-logs/history): quem
   * registra água invalida; o prazo só evita recargas durante o uso contínuo.
   */
  HYDRATION_HISTORY_TTL: 60 * 60 * 1000,

  /**
   * CP-N2.3a — 60 segundos, o mesmo do dia do Diário (NUTRITION_DAY_TTL).
   * A resposta de GET /supplement-stack não é só a lista: traz o check e as
   * doses DE HOJE (checkedToday, consumedTodayCount). Antes eram 24 h numa
   * chave sem data — na virada do dia o app mostrava o check de ontem até o
   * prazo vencer. Agora a chave leva o dia (['supplementStack', hoje]) e o
   * prazo é o de um dado "do dia": quem marca invalida, e 60 s cobrem o
   * check feito em outro aparelho ao reabrir a tela.
   */
  SUPPLEMENT_STACK_TTL: 60 * 1000,

  /**
   * 15 minutos. O perfil é lido com frequência, mas alterações de nome, foto
   * ou preferências devem aparecer com relativa agilidade no app.
   */
  USER_PROFILE_TTL: 15 * 60 * 1000,

  /**
   * 60 segundos. Missões diárias precisam refletir progresso recente sem causar
   * refetches desnecessários ao alternar entre abas ou voltar à Home.
   */
  DAILY_MISSIONS_TTL: 60 * 1000,

  /**
   * CP-N2.1 — 60 segundos. O dia do Diário (GET /nutrition/day) muda a cada
   * registro, inclusive feito em outra tela (Home, Blend, fila offline) —
   * quem grava invalida (utils/diaryInvalidation.utils.ts), e este prazo
   * curto cobre o que escapar ao abrir a tela (ex.: um registro feito em
   * outro aparelho). CP-N2.2: a Home lê a mesma query.
   */
  NUTRITION_DAY_TTL: 60 * 1000,

  /**
   * CP-N2.1 — 7 dias: por quanto tempo um dia do Diário guardado no aparelho
   * ainda é reidratado (prazo pelo dataUpdatedAt). Só os dias recentes são
   * guardados (NUTRITION_DAY_PERSISTED_DAYS): o uso offline é abrir o Diário
   * de hoje/ontem sem rede; um dia lido há mais de uma semana já está velho
   * demais para mostrar como "o que você comeu" e só ocuparia o MMKV (um dia
   * pode ter até 100 registros). Igual ao prazo do histórico de blends.
   */
  NUTRITION_DAY_PERSIST_MAX_AGE: 7 * 24 * 60 * 60 * 1000,

  /**
   * CP-N2.1 — Quantos dias para trás (além de hoje) o Diário guarda no
   * aparelho. Os outros dias da janela de 30 ficam só na memória da sessão.
   */
  NUTRITION_DAY_PERSISTED_DAYS: 7,

  /**
   * CP-N4.4 — 30 minutos. O relatório de uma semana passada quase não muda
   * (só quando o servidor regera: dia antigo editado, versão nova). Trocar de
   * semana e voltar não busca de novo dentro desse prazo; quem edita um dia
   * já invalida a raiz ['weeklyReport'].
   */
  WEEKLY_REPORT_TTL: 30 * 60 * 1000,

  /**
   * CP-N4.4 — Quantas semanas recentes do relatório vão para o aparelho
   * (abrir sem internet). As mais antigas ficam só na memória da sessão.
   */
  WEEKLY_REPORT_PERSISTED_WEEKS: 4,

  /** CP-N4.4 — Prazo do relatório guardado no aparelho (pelo dataUpdatedAt). */
  WEEKLY_REPORT_PERSIST_MAX_AGE: 14 * 24 * 60 * 60 * 1000,

  /**
   * CP-N3.2 — 5 minutos. Minha dieta, Meus alimentos e refeições salvas só
   * mudam por ação da própria pessoa (quem grava atualiza o cache: PUT faz
   * setQueryData, editar/arquivar invalida); o prazo cobre a edição feita em
   * outro aparelho ao reabrir a tela.
   */
  DIET_TTL: 5 * 60 * 1000,

  /**
   * CP-N3.2 — 24 horas. Alimento por id (GET /user-foods/:id): a Minha dieta
   * busca TODOS os alimentos usados nela (rótulo da porção — D10). Com o prazo
   * curto da dieta, cada abertura refaria dezenas de GETs (limite da API: 120
   * por minuto). Quem edita/arquiva no app atualiza o cache na hora; a edição
   * feita em outro aparelho aparece no dia seguinte (o total oficial vem do
   * servidor de qualquer jeito).
   */
  USER_FOOD_TTL: 24 * 60 * 60 * 1000,

  /**
   * CP-N3.2 — 30 dias: por quanto tempo a dieta ativa, os alimentos usados nela
   * e as contagens do índice de Listas guardados no aparelho ainda são
   * reidratados. A dieta é lida offline (decisão 5) e o N3.3 marca refeições
   * a partir dela; uma dieta muda pouco, então um mês cobre uma viagem sem
   * rede sem guardar dado de saúde por tempo indeterminado.
   */
  DIET_PERSIST_MAX_AGE: 30 * 24 * 60 * 60 * 1000,

  /**
   * CP-N3.4 — 60 segundos. Estado das metas (GET /users/me/targets): a prévia
   * de cada modo depende da dieta, do corpo e do dia. Quem grava (PUT das
   * metas, dieta, alimento, perfil) invalida; o prazo curto cobre a mudança
   * feita em outro aparelho ao reabrir a tela Metas.
   */
  TARGETS_TTL: 60 * 1000,

  /**
   * Limite de receitas persistidas localmente para modo offline.
   * Aumentar melhora cobertura offline, mas consome mais armazenamento no dispositivo.
   */
  MAX_CACHED_RECIPES: 20,
} as const;

export type CacheConfig = typeof CACHE_CONFIG;

export const QUERY_KEYS = {
  user: ['user'],
  userProfile: ['userProfile'],
  dailyMissions: ['dailyMissions'],
  blendHistory: ['blendHistory'],
  favorites: ['favorites'],
  hydrationHistory: ['hydrationHistory'],
  shoppingLists: ['shoppingLists'],
  shoppingListDetail: ['shoppingListDetail'],
  shoppingListsArchived: ['shoppingListsArchived'],
  supplementHistory: ['supplementHistory'],
  /** CP-N2.3a — ['supplementStack', localDate de hoje]: o check é do dia. */
  supplementStack: ['supplementStack'],
  pulseAiHistory: ['pulseAiHistory'],
  pantryScans: ['pantryScans'],
  conversations: ['conversations'],
  weeklyReportLatest: ['weeklyReportLatest'],
  weeklyReport: ['weeklyReport'],
  weeklyReportDates: ['weeklyReportDates'],
  /** CP-N2.1 — ['nutritionDay', localDate] (GET /nutrition/day). */
  nutritionDay: ['nutritionDay'],
  /**
   * GET /nutrition/history. CP-N2.1 — ['nutritionHistory', from, to];
   * CP-N4.1 — ['nutritionHistory', 'progress', período, plano, hoje].
   */
  nutritionHistory: ['nutritionHistory'],
  /**
   * CP-N3.2 — Dieta. ['dietPlan', 'active'] = GET /diet-plan (a ativa; null =
   * sem dieta), a ÚNICA persistida; ['dietPlan', 'date', localDate] = a de um
   * dia (só memória). Chaves montadas em features/diet/hooks/dietQueryKeys.ts.
   */
  dietPlan: ['dietPlan'],
  /** CP-N3.2 — ['userFood', id] (GET /user-foods/:id; também o arquivado). */
  userFood: ['userFood'],
  /** CP-N3.2 — ['userFoods', 'count'] (persistida) e ['userFoods', 'infinite', busca]. */
  userFoods: ['userFoods'],
  /** CP-N3.2 — ['savedMeal', id] (GET /saved-meals/:id). */
  savedMeal: ['savedMeal'],
  /** CP-N3.2 — ['savedMeals', 'count'] (persistida) e ['savedMeals', 'infinite']. */
  savedMeals: ['savedMeals'],
  /**
   * CP-N3.4 — ['targets'] = GET /users/me/targets (modo da meta, prévias e o
   * aviso único). Só memória (não vai para o disco): trocar o modo precisa de
   * internet, e a tela Metas sem rede mostra só o que já sabe.
   */
  targets: ['targets'],
} as const;

// `pantryScans` e `conversations` ficam fora da persistência em MMKV: quota
// sensível e histórico de conversas devem sempre refletir o servidor, nunca
// ser reidratados de um snapshot em disco potencialmente desatualizado.
// `weeklyReportLatest` também fica de fora. CP-N4.4: `weeklyReport` (as
// semanas recentes) e `weeklyReportDates` passam a ir para o aparelho, para o
// relatório abrir sem internet (ver a versão 9 abaixo).
// ─── CP-N0.3 — Versão do formato do cache guardado no aparelho ──────────────
// Vai como `buster` no persistOptions (queryClient.ts): ao abrir o app, o
// cache salvo com outra versão é DESCARTADO inteiro (o app busca tudo de
// novo da API) em vez de ser reidratado num formato que o código não espera.
//
// SUBA ESTE NÚMERO (+1) sempre que:
//   • mudar o formato de uma resposta guardada no aparelho (uma query de
//     PERSISTABLE_QUERY_KEYS) — campo novo obrigatório, campo renomeado ou
//     removido, tipo trocado (ex.: campos novos de nutrição no bloco 1);
//   • mudar PERSISTABLE_QUERY_KEYS ou PERSISTED_QUERY_MAX_AGES (o teste
//     cacheSchemaVersion.test.ts falha até a versão subir).
// Custo: na primeira abertura depois da atualização, o app começa sem cache
// (offline, mostra vazio até a rede voltar). Por isso, só quando precisar.
// A versão 1 (primeiro build com buster) já descarta uma vez o cache antigo,
// que foi gravado sem versão.
// 2 (CP-N2.1): o formato muda — entra o dia do Diário (nutritionDay), e as
// chaves dos históricos (blend, água, suplementos) trocam o fuso pelo DIA de
// hoje (a janela vira junto com o dia). Desde a 2, cada query reidratada
// também é conferida pelo schema do shared (config/persistedQueryValidation.ts):
// dado de formato velho é descartado sozinho, só aquela query.
// 3 (CP-N2.2): saem `blendLogsToday` e `hydrationToday` (a Home passou a ler
// `nutritionDay`, a mesma query do Diário) e o que já estava guardado de
// `userProfile` e `dailyMissions` passa a ser conferido por schema. Sem subir,
// as duas chaves mortas continuariam gravadas no aparelho até vencer.
// 4 (CP-N2.2a): `blendiModel` ganhou 'Burst' (lista fechada no schema do
// perfil). Sem subir, um perfil já guardado continuaria valendo, mas o
// formato aceito mudou — a regra acima pede a versão nova.
// 5 (CP-N2.3a): o stack de suplementos (`supplementStack`) passa a ter o dia
// na chave, ganha prazo no aparelho e conferência de formato. Sem subir, a
// entrada antiga (sem data) seria restaurada e ficaria guardada sem nenhuma
// tela ler — e o teste desta lista falha.
// 6 (CP-N3.2): entram a dieta ativa (`dietPlan`, inclusive `null` = sem
// dieta, para o estado vazio abrir offline), os alimentos usados nela
// (`userFood`, para o rótulo da porção — D10) e as contagens do índice de
// Listas (`userFoods`/`savedMeals`, só a chave 'count'), todos conferidos
// pelo schema do shared e com prazo próprio (DIET_PERSIST_MAX_AGE).
// 7 (CP-N3.3): entra a dieta do dia de HOJE (['dietPlan', 'day', hoje] — GET
// /diet-plan/day, conferida pelo dietDaySchema do shared; null = sem dieta
// hoje): o card "Hoje" e o Diário marcam refeições sem internet (M8).
// 8 (CP-N4.1): entra o Progresso (['nutritionHistory', 'progress', período,
// plano, dia]) de hoje e de ontem, conferido pelo nutritionHistorySchema, para
// a tela abrir sem internet. As outras chaves de nutritionHistory (relatório
// semanal, por intervalo) continuam só na memória.
// 9 (CP-N4.4): entram o relatório semanal das semanas recentes
// (['weeklyReport', plano, semana] — WEEKLY_REPORT_PERSISTED_WEEKS) e a lista
// de semanas (['weeklyReportDates', plano]), conferidos pelo schema do shared
// e com prazo próprio (WEEKLY_REPORT_PERSIST_MAX_AGE). A chave do relatório
// ganhou o plano (antes era ['weeklyReport', semana]).
export const CACHE_SCHEMA_VERSION = 9;

export const PERSISTABLE_QUERY_KEYS = [
  'user',
  'userProfile',
  'dailyMissions',
  'blendHistory',
  'favorites',
  'hydrationHistory',
  'shoppingLists',
  'shoppingListDetail',
  // CP-N2.3a — só a chave de HOJE (ver shouldPersistQuery em queryClient.ts).
  'supplementStack',
  'supplementHistory',
  'pulseAiHistory',
  // CP-N2.1 — só os dias recentes (NUTRITION_DAY_PERSISTED_DAYS): ver
  // shouldPersistQuery em queryClient.ts.
  'nutritionDay',
  // CP-N3.2 — só ['dietPlan', 'active'] e as chaves 'count' das listas (ver
  // shouldPersistQuery em queryClient.ts); listas paginadas e buscas, não.
  // CP-N3.3 — e ['dietPlan', 'day', hoje].
  'dietPlan',
  'userFood',
  'userFoods',
  'savedMeals',
  // CP-N4.1 — só ['nutritionHistory', 'progress', …] recente (shouldPersistQuery).
  'nutritionHistory',
  // CP-N4.4 — só as semanas recentes do relatório e a lista de semanas.
  'weeklyReport',
  'weeklyReportDates',
] as const satisfies ReadonlyArray<keyof typeof QUERY_KEYS>;

export const PERSISTED_QUERY_MAX_AGES: Partial<Record<keyof typeof QUERY_KEYS, number>> = {
  shoppingLists: CACHE_CONFIG.SHOPPING_LISTS_TTL,
  shoppingListDetail: CACHE_CONFIG.SHOPPING_LISTS_TTL,
  nutritionDay: CACHE_CONFIG.NUTRITION_DAY_PERSIST_MAX_AGE,
  // CP-N2.3a — o stack de hoje vence junto com os dias recentes do Diário.
  supplementStack: CACHE_CONFIG.NUTRITION_DAY_PERSIST_MAX_AGE,
  // CP-N3.2 — prazo explícito da dieta e do que o índice/rótulos leem offline.
  dietPlan: CACHE_CONFIG.DIET_PERSIST_MAX_AGE,
  userFood: CACHE_CONFIG.DIET_PERSIST_MAX_AGE,
  userFoods: CACHE_CONFIG.DIET_PERSIST_MAX_AGE,
  savedMeals: CACHE_CONFIG.DIET_PERSIST_MAX_AGE,
  // CP-N4.1 — o mesmo prazo dos dias do Diário.
  nutritionHistory: CACHE_CONFIG.NUTRITION_DAY_PERSIST_MAX_AGE,
  // CP-N4.4
  weeklyReport: CACHE_CONFIG.WEEKLY_REPORT_PERSIST_MAX_AGE,
  weeklyReportDates: CACHE_CONFIG.WEEKLY_REPORT_PERSIST_MAX_AGE,
};

export const HOME_INTERACTION_DELAY = 100;
export const GOAL_RING_ANIMATION_DURATION = 1200;

export type QueryKeys = typeof QUERY_KEYS;