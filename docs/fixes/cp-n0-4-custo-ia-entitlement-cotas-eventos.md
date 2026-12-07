# CP-N0.4 — Custo da IA, teto diário, Pro num ponto único, contador de cotas e lista fechada de eventos

**Data:** 07/12/2026 · **Base:** 2c42ec5 (CP-N0.3 + N0.3a) · **Sem commit**, como pedido

**Entrega**
- **Custo da IA:** toda chamada real ao provedor grava uma linha `AiUsage` com tokens, custo estimado, latência e resultado, sem nenhum conteúdo. Vale para novas tentativas e para o modelo reserva. A gravação roda em segundo plano e nunca derruba a chamada.
- **Teto diário global:** `AI_DAILY_BUDGET_USD`. Vazio = sem teto, que é o estado atual: nenhum valor foi definido.
- **Pro:** decidido só por `getEntitlement`. Foram 25 leituras trocadas: as 23 do prompt e mais 2 em utils, explicadas na seção 4. Há também o `requirePro` para rotas novas e um teste-guarda.
- **Cotas:** `UsageCounter` + `usageQuota.service` (`consumeQuota` / `refundQuota` / `getQuotaStatus`), atômico e testado com concorrência. Ainda sem uso em rota.
- **Eventos:** catálogo fechado no shared. `trackEvent` (app) e `captureServerEvent` (API) aceitam só nomes do catálogo e descartam propriedades fora da lista, no tipo e em tempo de execução.

Para o usuário, nada mudou: os limites, as cotas atuais, as mensagens, os textos, a IA, os pagamentos e os nomes dos eventos são os mesmos. Nenhuma biblioteca nova.

> O plano mestre (`claude/contador-calorias-plano-mestre.md`) **não está no repositório**. Segui o que o prompt descreve. Por isso, alguns valores de propriedade dos eventos novos ficaram "a decidir" (seção 6.2). **Resolvido no CP-N0.4a:** as listas foram preenchidas (`docs/fixes/cp-n0-4a-filtro-plano-eventos.md`).

---

## 1. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | ✅ 3/3 |
| `pnpm lint` (shared, api, mobile) | ✅ 3/3, 0 avisos |
| Suíte do shared | ✅ 89/89 (era 74) |
| Suíte da API | ✅ 1774/1774 (era 1715) |
| Suíte do mobile | ✅ 99 suítes, 1405/1405 |

Testes novos deste CP:
- `shared/src/analytics/events.test.ts`: 15 casos.
- `api/src/config/aiPricing.config.test.ts`: 8 casos.
- `api/src/services/aiProvider.service.test.ts`: +16 casos (8 de custo, 8 de teto).
- `api/src/services/usageQuota.service.test.ts`: 14 casos.
- `api/src/utils/entitlement.utils.test.ts`: 7 casos, com o guarda.
- `api/src/services/aiUsage.guard.test.ts`: 4 casos.
- `api/src/services/aiUsageReport.service.test.ts`: 6 casos.
- `api/src/services/analytics.service.test.ts`: +3 casos.
- `api/src/controllers/pantryScanner.twoStep.test.ts`: +1 caso (retry de macros do Pantry, que não tinha nenhum teste).
- Mobile: `navigation/analyticsCatalog.test.ts` (2) e `services/analytics.service.test.ts` (+2).

Também conferi que as guardas reprovam quando deveriam:
- **Probe de feature** (fim de cada teste de controller de IA): troquei a feature esperada de um arquivo. O arquivo reprovou (`fail 1`, código de saída 1) e depois foi restaurado.
- **Cobertura das 9 chamadas:** instrumentei temporariamente a pilha de chamadas. Os testes passavam por 8 das 9 linhas de `callAi`/`callVisionAi`. A que faltava era o retry de consistência de macros do Pantry, e ganhou um cenário. Agora as 9 são exercitadas, todas com feature e `userId`.

---

## 2. Tarefa 1 — Registro de custo (`AiUsage`)

### 2.1 Onde e como

- **Ponto único:** `aiProvider.service.ts`, função `runProviderAttempt`. Cada tentativa ao provedor mede a latência, lê os tokens da resposta e chama `recordAiProviderCall` (`aiUsage.service.ts`). Isso vale para as 3 tentativas do Google, o modelo reserva, OpenAI, Anthropic e a visão.
- **Leitura do conteúdo dentro da tentativa:** uma resposta vazia ou bloqueada (SAFETY) também foi cobrada. A linha sai com `outcome: 'error'` **e os tokens**. Antes, essa leitura acontecia depois.
- **Tokens:**
  - Google: `usageMetadata.promptTokenCount` / `candidatesTokenCount` / `thoughtsTokenCount`.
  - OpenAI: `prompt_tokens`, e `completion_tokens − reasoning_tokens` como saída, porque o `completion_tokens` já inclui o raciocínio e senão seria contado duas vezes.
  - Anthropic: `input_tokens` / `output_tokens`.
- **`outcome`:**
  - `ok`;
  - `error`;
  - `timeout` (janela abortada);
  - `provider_quota` (429);
  - `budget_blocked` (teto, seção 3).
- **Feature e usuário:** vêm do mesmo AsyncLocalStorage do orçamento de tempo. `runWithAiRequestBudget(budgetMs, operação, { feature, userId })` agora **exige** a feature:

  | Controller | Feature |
  |---|---|
  | Pulse AI | `pulse_chat` |
  | Pantry, leitura | `pantry_read` |
  | Pantry, geração | `pantry_generate` |

  Sem orçamento aberto, a linha sai como `unknown`, com log `ai/usage-unattributed`.
- **Lista fechada de features:** `packages/shared/src/aiFeatures.ts`, já com as futuras: `food_estimate`, `label_read`, `diet_import`, `photo_meal`, `text_meal` e `close_day_shake`.
- **Gravação:** em segundo plano. A falha vira log `ai/usage-write-failed`, sem lançar erro. A soma do dia (`AiDailySpend`) recebe um `$inc` atômico a cada linha.
- **Modelo:** `models/AiUsage.ts`, coleção `ai_usage`.
  - Índice TTL de 13 meses (396 dias) em `createdAt`, que também serve à soma por dia.
  - Índices `{ userId, createdAt }` e `{ feature, createdAt }`.
  - Está na exclusão de conta, e o teste de exclusão cobra.

### 2.2 Garantia de que as 9 chamadas de hoje têm feature

1. **Em tempo de execução:** os 13 testes de controller de IA embrulham o `callAi`/`callVisionAi` simulado com `aiAttributionProbe`. No fim de cada arquivo, toda chamada feita (chat, leitura, geração e todas as novas tentativas) precisa ter a feature certa e um `userId`.
2. **Estático (`aiUsage.guard.test.ts`):** `callAi`/`callVisionAi` só aparecem nos dois controllers (8 + 1). Uma 10ª chamada reprova o teste, que pede o orçamento com feature e um teste com o probe. Todo `runWithAiRequestBudget(` precisa vir com `{ feature: ... }`.

### 2.3 Exemplo de linha (dados falsos)

```json
{
  "_id": "6756f1e2a9c4b3d2e1f00a11",
  "userId": "64b7f0c2a1b2c3d4e5f60718",
  "feature": "pulse_chat",
  "kind": "text",
  "provider": "google",
  "model": "gemini-3.5-flash-lite",
  "fromFallback": false,
  "attempt": 1,
  "inputTokens": 2400,
  "outputTokens": 600,
  "reasoningTokens": 0,
  "costUsd": 0.00222,
  "latencyMs": 1830,
  "outcome": "ok",
  "requestId": "9b1f0c7e-4c2a-4d8e-9a51-0f3e2b7c6d11",
  "createdAt": "2026-12-07T15:04:12.511Z"
}
```

Não há nenhum campo de prompt, resposta, imagem, texto ou alimento. O `aiUsage.guard.test.ts` trava a lista de campos: um campo novo reprova o teste, assim como um nome que o redator único consideraria sensível.

### 2.4 Tabela de preços (`config/aiPricing.config.ts`)

**Fonte:** https://ai.google.dev/gemini-api/docs/pricing, que hoje redireciona para https://aistudio.google.com/docs/pricing. Conferi em 07/12/2026, no trecho lido literalmente da página.

| Modelo | Entrada (US$/1M) | Saída + raciocínio (US$/1M) | Situação |
|---|---|---|---|
| `gemini-3.5-flash-lite` (AI_MODEL e VISION_MODEL) | 0,30 | 2,50 | ✅ conferido: "$0.30 (text / image / video / audio)" e "$2.50" |
| `gemini-3.6-flash` | 0,75 até 31/12/2026; 1,50 a partir de 01/01/2027 | 3,75; depois 7,50 | ✅ conferido (preço promocional) |
| `gemini-3.8-flash` | 0,75 até 31/12/2026; 1,50 a partir de 01/01/2027 | 3,75; depois 7,50 | ✅ conferido (preço promocional) |

- **Preço com data:** cada modelo tem faixas com data de início, e vale a mais recente já iniciada. O Google já anunciou que dobra alguns preços em 01/01/2027. Para mudar um preço, **acrescente** uma faixa nova em vez de editar a antiga, e o relatório de dias passados continua certo.
- **Modelo sem preço:** `costUsd: null` e log `ai/price-missing`, uma vez por modelo por processo. Custo `null` não soma no teto. **Acrescente o preço antes de trocar `AI_MODEL`, `AI_FALLBACK_MODEL` ou `VISION_MODEL`.**
- **Dois modelos que não sei se estão na tabela:**
  - **Modelo reserva:** não li o valor de `AI_FALLBACK_MODEL` em produção (variável de ambiente). Se for um modelo fora da tabela, o log avisa.
  - **`gemini-3.5-flash`:** não aparece na página de preços. Se estiver configurado como reserva, fica sem preço até alguém confirmar o valor.

### 2.5 Custo estimado por chamada (teste local, sem IA)

Montei os prompts reais com os builders do código para um perfil fictício e estimei os tokens por caracteres ÷ 4. A imagem foi estimada em ~1.032 tokens, como em `docs/gemini-costs.md`. A saída é uma suposição típica. É uma estimativa: o custo real sai do `AiUsage` assim que a API rodar.

| Chamada | Entrada (estim.) | Saída (supos.) | Custo |
|---|---|---|---|
| Pulse AI (1 chamada) | ~3.800 | 500 | ~US$ 0,0024 |
| Pantry geração (1 chamada) | ~2.600 | 1.000 | ~US$ 0,0033 |
| Pantry leitura (visão) | ~1.800 | 300 | ~US$ 0,0013 |

Uma receita do Pulse AI com 2 novas tentativas fica em torno de US$ 0,007. 1.000 receitas por dia custam ~US$ 2 a 7.

### 2.6 Relatório (`scripts/aiUsageReport.ts`, somente leitura)

```bash
cd apps/api
npx tsx scripts/aiUsageReport.ts                                  # últimos 7 dias (UTC)
npx tsx scripts/aiUsageReport.ts --from 2026-12-01 --to 2026-12-07
npx tsx scripts/aiUsageReport.ts --from 2026-12-01 --json
```

- **Variáveis:** lê `MONGODB_URI` do `.env` (dotenv) e, se existir, `LOG_USER_HASH_SALT`. **Não imprime nenhum valor de variável**: só diz se o sal existe. Em caso de erro, a URI de conexão sai mascarada.
- **Usuário:** aparece só como `userHash`, no mesmo formato do log. Com o sal, cruza com `@userHash` no Railway; sem o sal, usa um sal aleatório daquela execução.
- **Sem escrita no banco:** conecta com `autoIndex: false`, então não cria índice nenhum.
- **Para o banco `test` do Atlas:** use uma `MONGODB_URI` que aponte para ele.

Exemplo de saída (dados falsos):

```
Custo da IA — 2026-12-01 a 2026-12-07 (dias UTC)
Total: 412 chamadas, US$ 0.9817 (média US$ 0.0024 por chamada)

Por dia
              chamadas  falhas  bloqueadas  sem preço  entrada  saída   raciocínio  custo
  2026-12-06  188       4       0           0          601600   122200  0           US$ 0.4471
  2026-12-07  224       5       0           0          716800   145600  0           US$ 0.5346

Por feature
                   chamadas  falhas  bloqueadas  sem preço  entrada  saída   raciocínio  custo
  pantry_generate  170       3       0           0          544000   110500  0           US$ 0.5104
  pulse_chat       152       5       0           0          486400   98800   0           US$ 0.3466
  pantry_read      90        1       0           0          288000   58500   0           US$ 0.1247

Por modelo
                         chamadas  falhas  bloqueadas  sem preço  entrada  saída   raciocínio  custo
  gemini-3.5-flash-lite  412       9       0           0          1318400  267800  0           US$ 0.9817

Usuários mais caros (userHash)
   1. 3f9c2a71b0d4e815  41 chamadas  US$ 0.1012
   2. a07be1c94d22f603  33 chamadas  US$ 0.0794
```

A lógica do relatório fica em `src/services/aiUsageReport.service.ts`, onde passa por typecheck e teste. O script é só a casca.

---

## 3. Tarefa 2 — Teto diário global

### 3.1 Como ligar (o valor fica com você)

- **Variável:** `AI_DAILY_BUDGET_USD`, número > 0, em US$ por **dia UTC**, somando todas as contas e todas as features.
- **Onde:** nas variáveis do serviço da API no Railway. Para teste local, no `apps/api/.env`. O `.env.example` já documenta a variável, vazia.
- **Vazio ou ausente:** sem teto, e nada consulta o banco. Valor inválido (texto, 0 ou negativo) impede o boot, com mensagem clara, como as outras variáveis.

### 3.2 O que acontece com a variável definida

- **Antes de cada `callAi`/`callVisionAi`:** se o gasto do dia for ≥ teto, a chamada não vai ao provedor e lança o **mesmo** `AiProviderRequestError` com `ai/unavailable`. Os controllers seguem o caminho de sempre: 503, uso/scan devolvido e a mesma mensagem.
- **Registro:** grava `AiUsage` com `outcome: 'budget_blocked'` e `costUsd: 0`. O bloqueio não soma no gasto.
- **Logs:**
  - `ai/budget-warning` ao passar de 80% do teto;
  - `ai/budget-exceeded` (error) ao bloquear.

  Cada um sai uma vez por dia por processo. O bloqueio **não** gera `ai/provider-failure`.
- **Falha ao ler o gasto do banco:** a chamada é liberada, com log `ai/budget-read-failed`. O teto nunca derruba a IA por falha do banco.

### 3.3 Efeito do cache de 30 s (pode passar um pouco do teto)

- **Memória com releitura:** o gasto fica em memória e é relido do banco a cada 30 s, em segundo plano.
- **Primeira leitura do dia:** é a única que espera o banco, no máximo 1,5 s.
- **Gasto deste processo:** entra na memória na hora, sem esperar o banco.
- **Por que passa do teto:**
  1. as chamadas que já estavam em andamento terminam;
  2. com várias instâncias da API, o gasto das outras só aparece na próxima releitura.

  Na prática, a sobra é de alguns segundos de tráfego. Com ~US$ 5/dia, é muito menos de US$ 0,01.

### 3.4 Testes

Todos os pedidos pelo prompt estão cobertos:
- sem a variável, não bloqueia nem lê o banco;
- abaixo do teto, chama;
- no teto, bloqueia com o erro certo no Pulse AI e na visão do Pantry, grava `budget_blocked` e loga uma vez;
- o aviso de 80% sai uma vez.

Testes a mais:
- o gasto local conta na hora;
- o cache relê o banco depois de 30 s;
- a virada do dia UTC zera o gasto;
- falha de leitura libera a chamada.

**Devolução de cota:** os testes de controller já provam que um `AiProviderRequestError` faz o controller devolver uso/scan (`pulseAi.controller.test.ts` e `pantryScanner.twoStep.test.ts`, "falha da IA: 503, scan devolvido"). O bloqueio do teto lança exatamente esse erro.

---

## 4. Tarefa 3 — Pro num ponto único

- **`utils/entitlement.utils.ts`:**
  - `getEntitlement(user) → { isPro }`, com `isPro` verdadeiro só se o campo for `true`;
  - `ENTITLEMENT_PROJECTION` (`{ isPro: 1 }`);
  - `PRO_REQUIRED_CODE`;
  - espaço comentado para `source` e `expiresAt`.
- **`middlewares/requirePro.ts`:** lê o plano do banco. Responde 401 sem login, 404 com conta inexistente e **403 `plan/pro-required`** para conta grátis. Não está aplicado em nenhuma rota, e um teste confere isso. Ficou separado de `entitlement.utils` para os utils puros não passarem a importar o model `User`.
- **Projeção única:** as 8 consultas que buscavam `{ isPro: 1 }` agora usam `...ENTITLEMENT_PROJECTION`. Quando `expiresAt` entrar, basta mudar a projeção, a função e os dois filtros de consulta (CP-N0.4a).
- **Teste-guarda:** fora de `entitlement.utils.ts` e `models/User.ts`, nenhum arquivo lê `.isPro` nem escreve `isPro: 1` numa consulta. Ficou **mais estrito** que o prompt pedia: o webhook e a compra também não leem o campo direto. Eles só o escrevem, com `$set { isPro: true/false }`, o que continua igual.

### Os 25 pontos trocados

O prompt contou 23 leituras em 7 arquivos, e a contagem bate. Encontrei mais **2 em utils** que o prompt não listava. Sem trocá-las, o teste-guarda pedido reprovaria.

| # | Arquivo:linha | Antes |
|---|---|---|
| 1 | `controllers/purchase.controller.ts:85` | `isPro: user.isPro ?? false` |
| 2 | `controllers/user.controller.ts:1217` | `isPro: user.isPro ?? false` |
| 3 | `controllers/revenueCatWebhook.controller.ts:151` | `!currentUser.isPro` |
| 4 | `controllers/pantryScanner.controller.ts:828` | `isPro: user.isPro ?? false` |
| 5 | `controllers/pantryScanner.controller.ts:839` | `user.isPro \|\| …` |
| 6 | `controllers/pantryScanner.controller.ts:881` | `if (user.isPro)` |
| 7 | `controllers/pantryScanner.controller.ts:974` | `if (user.isPro)` |
| 8 | `controllers/pantryScanner.controller.ts:1657` | `user.isPro ? … : …` |
| 9 | `controllers/pantryScanner.controller.ts:1670` | `!user.isPro && …` |
| 10 | `controllers/pantryScanner.controller.ts:2471` | `user.isPro !== true` |
| 11 | `controllers/shoppingList.controller.ts:151` | `isPro: user.isPro ?? false` |
| 12 | `controllers/shoppingList.controller.ts:231` | `user.isPro \|\| …` |
| 13 | `controllers/shoppingList.controller.ts:339` | `!user.isPro` |
| 14 | `controllers/shoppingList.controller.ts:411` | `!user.isPro` |
| 15 | `controllers/pulseAi.controller.ts:267` | `if (user.isPro)` |
| 16 | `controllers/pulseAi.controller.ts:301` | `updatedUser.isPro ?? false` |
| 17 | `controllers/pulseAi.controller.ts:307` | `if (user.isPro)` |
| 18 | `controllers/pulseAi.controller.ts:329` | `if (user.isPro)` |
| 19 | `controllers/pulseAi.controller.ts:455` | `isPro: user.isPro ?? false` |
| 20 | `controllers/pulseAi.controller.ts:1411` | `!currentUser.isPro` |
| 21 | `controllers/pulseAi.controller.ts:1775` | `isPro: currentUser.isPro` |
| 22 | `controllers/pulseAi.controller.ts:2005` | `user.isPro !== true` |
| 23 | `services/missionProgress.service.ts:141` | `!user.isPro && …` |
| 24 | `utils/userProfile.utils.ts:110` (fora dos 23) | `isPro: user.isPro ?? false` |
| 25 | `utils/pantryScanCycle.utils.ts:41` (fora dos 23) | `if (user.isPro \|\| …)` |

Todas viraram `getEntitlement(x).isPro`, com o mesmo resultado, porque o campo é booleano no schema.

---

## 5. Tarefa 4 — Contador genérico de cotas

- **Shared (`usageQuota.ts`):** chaves `food_ai`, `text_ai`, `photo_ai`, `diet_import` e `close_day_shake`. **Cada chave tem o seu período** (`USAGE_QUOTAS`) e o limite grátis de `planLimits.ts`. Chamar com outro período lança `UsageQuotaPeriodMismatchError`: senão, a mesma chave contada por dia num lugar e por semana em outro viraria dois contadores, e o limite real dobraria.
- **Modelo `UsageCounter`:**
  - campos `userId`, `key`, `periodKey` (dia local, segunda-feira local ou `'lifetime'`), `count` e `expiresAt`;
  - índice único em `(userId, key, periodKey)`;
  - TTL: dia e semana expiram 60 dias depois do fim do período; lifetime não tem `expiresAt`, então não expira;
  - está na exclusão de conta.
- **`consumeQuota`:**
  - um `findOneAndUpdate` com filtro `count < limit` e upsert;
  - E11000 (corrida do primeiro registro, ou documento já no limite) leva a uma nova tentativa sem upsert;
  - devolve `{ allowed, used, remaining, limit, resetsAt, periodKey }`;
  - limite `Infinity` = sem limite, só conta (ex.: Pro sem teto, decidido por quem chama); limite 0 nunca passa nem grava.
- **`refundQuota`:** `$inc -1` com filtro `count > 0`, então nunca fica negativo.
- **`getQuotaStatus`:** para a tela mostrar "2 de 3" e a renovação (`resetsAt` = meia-noite local do dia seguinte ou da próxima segunda, com `startOfLocalDayUtc` do N0.3).
- **Testes:**
  - limite respeitado;
  - **20 simultâneos com limite 5 → exatamente 5**, com o model falso reproduzindo a corrida entre busca e inserção;
  - refund;
  - virada do dia em SP e Auckland;
  - semana nos dois fusos (o mesmo instante é domingo em SP e segunda em Auckland);
  - troca de horário de verão na Nova Zelândia;
  - lifetime;
  - período errado;
  - TTL.
- **Não migradas:** as cotas do Pulse AI e do Pantry continuam nos campos do `User`, como pedido.

**Cuidado para quem for usar:** o `refundQuota` precisa receber **o mesmo `now` do consumo**. Uma falha que só volta depois da meia-noite com `new Date()` devolveria no dia novo, e o dia de ontem ficaria cobrado. Está no comentário do serviço.

---

## 6. Tarefa 5 — Lista fechada de eventos

### 6.1 Como ficou

- **Catálogo:** `packages/shared/src/analytics/events.ts`. Cada propriedade tem um de 4 tipos simples:

  | Tipo | O que aceita |
  |---|---|
  | `enum` | texto de lista fechada |
  | `token` | id curto de formato fechado, sem espaço livre |
  | `number` | número finito |
  | `boolean` | verdadeiro ou falso |

  Não existe tipo "texto livre", então não há onde caber alimento, refeição ou mensagem.
- **No tipo:** `trackEvent<E extends AppAnalyticsEventName>` e `captureServerEvent<E extends ServerAnalyticsEventName>` só compilam com nome do catálogo e propriedades do evento.
- **Em tempo de execução:** `sanitizeAnalyticsEvent` descarta evento fora do catálogo, propriedade fora da lista e valor do tipo errado. Nunca lança. No app, avisa em `__DEV__`; na API, loga `analytics/event-dropped`, só com o **nome** da propriedade.
- **API:** o `captureServerEvent` não passava por **nenhum** filtro antes. Agora passa.
- **Guarda (`events.test.ts`):**
  - nenhuma propriedade com nome que o redator único do N0.1 considera sensível;
  - nenhum evento ou propriedade com valor nutricional (calor, kcal, protein, carb, fat, fiber, sugar, macro, nutri, gram, portion, weight…);
  - os 16 eventos de hoje com os mesmos nomes e propriedades;
  - toda etapa do roteiro do tutorial passa no filtro.
- **App:** `analyticsCatalog.test.ts` confere que `TRACKED_SCREEN_NAMES` do `App.tsx` é igual à lista de telas do catálogo. Sem isso, uma tela nova seria descartada em silêncio.
- **Redator único:** passou a mascarar também campos nutricionais (`calories`, `kcal`, `protein`, `carbs`, `fat`, `fiber`, `sugar`, `sodium`, `macros`, `portion`, `serving`…), para o contador de calorias já nascer protegido nos logs e no PostHog. Nenhum log atual usa esses nomes; conferi. `nutrient` ficou de fora de propósito: o log do `requestCheck` usa esse campo com o **nome** do nutriente.

### 6.2 Catálogo

| Evento | Origem | Propriedades |
|---|---|---|
| `sign_up` | app | `method`: email \| google \| apple |
| `blend_completed` | app | `blendiModel`: Lite \| ProPlus \| Steel · `durationSeconds`: número |
| `ai_message_sent` | app | `fromCache`: booleano |
| `pantry_scan_completed` | app | — |
| `paywall_preview_shown` / `paywall_preview_tapped` | app | `source`: pulse_ai \| pantry_scanner |
| `purchase_completed` | app | `planId`: monthly \| annual · `productIdentifier`: token · `priceString`: preço da loja ("R$ 19,90") · `currencyCode`: 3 letras |
| `screen_viewed` | app | `screen_name`: as 9 telas rastreadas · `source`: tab \| home_card \| daily_recipe \| deep_link |
| `tutorial_started` | app | `mode`: full \| whatsNew \| review · `steps`: número |
| `tutorial_step_viewed` | app | `step_id`: formato do roteiro · `index`, `total`: número |
| `tutorial_skipped` | app | `step_id` (ou `none`) · `mode` |
| `tutorial_completed` | app | `mode` |
| `tutorial_step_unavailable` | app | `step_id` · `reason`: condition \| route \| anchorUnknown \| anchorTimeout \| duplicate \| invalidText |
| `subscription_renewed` / `subscription_cancel_requested` / `subscription_expired` | API | `product_id`: token · `store`: APP_STORE, PLAY_STORE… |
| *Novos, só definição (sem uso):* | | |
| `onboarding_diet_answer` | app | — |
| `diet_created` | app | `format`: goals_only \| meal_totals \| foods \| mixed · `source`: manual \| import *(N0.4a)* |
| `diet_import_started` / `_succeeded` / `_failed` | app | — |
| `meal_marked` | app | `option`: a \| b \| c \| other *(N0.4a)* · `on_time`: booleano |
| `meal_skipped`, `log_undone` | app | — |
| `meal_logged` | app | `source`: diet_plan \| manual \| user_food \| photo_ai \| text_ai \| blend \| saved_meal \| copy *(N0.4a)* |
| `ai_quota_shown` / `ai_quota_exhausted` | app | `feature`: lista de features de IA |
| `ai_value_edited` | app | `delta_bucket`: lt_10 \| 10_25 \| 25_50 \| gt_50 |
| `paywall_viewed` | app | `trigger`: onboarding_info \| first_value \| quota_exhausted \| pro_feature \| history_locked \| settings \| trial_reminder *(N0.4a)* |
| `paywall_dismissed`, `trial_started`, `trial_converted`, `trial_cancelled`, `streak_freeze_used`, `history_locked_viewed` | app | — |
| `streak_broken` | app | `length_bucket`: 1 \| 2_6 \| 7_29 \| 30_99 \| 100_plus |
| `mission_completed` | app | `id`: token |
| `notification_sent` / `notification_suppressed_by_cap` | API | `type`: tipos do NotificationLog |
| `notification_opened` / `notifications_disabled` | app | `type` |
| `share_card_created` / `share_card_shared` | app | `type`: streak \| achievement \| level \| recipe \| week \| day_complete \| protein_goal *(N0.4a)* |
| `weekly_report_opened` | app | `tier`: free \| pro |

~~**"A decidir"** é um enum com lista vazia…~~ **Resolvido no CP-N0.4a:** nenhum enum está mais vazio. As listas moram em `packages/shared/src/calorieCounter.ts` (`DIET_FORMATS`, `DIET_SOURCES`, `MEAL_OPTIONS`, `FOOD_LOG_SOURCES`, `PAYWALL_TRIGGERS`, `SHARE_CARD_TYPES`), e um teste-guarda falha se algum enum do catálogo ficar vazio. As faixas de `delta_bucket` e `length_bucket` foram aprovadas como estão.

---

## 7. Problemas relacionados encontrados (análise além do escopo)

### 7.1 Corrigidos neste CP

1. **OpenAI e Anthropic seguiam rodando (e cobrando) depois do timeout.** O `withTimeout` só desistia de esperar. Agora as duas recebem um `AbortSignal` na janela da chamada, como o Google já tinha. Isso não muda nada para o usuário, que já recebia 503. Hoje a produção usa o Google, então vale para uma troca futura de provedor.
2. **Resposta cobrada mas ilegível sumia da conta.** Uma resposta bloqueada ou vazia agora vira uma linha `error` com os tokens (seção 2.1).
3. **Retry de macros do Pantry sem nenhum teste.** Era a única das 9 chamadas de IA sem cenário. Ganhou um.
4. **O redator único não conhecia dado nutricional.** Corrigido antes de o contador de calorias existir (seção 6.1).
5. **Os eventos do servidor iam ao PostHog sem filtro nenhum.** Agora passam pelo catálogo.
6. **Mudança de preço com data:** o Google dobra alguns preços em 01/01/2027. A tabela tem faixas por data, então o custo histórico não muda quando alguém atualizar o preço.
7. **Mesma cota contada em dois períodos:** o período ficou preso à chave (seção 5).
8. **Telas rastreadas fora do catálogo** seriam descartadas em silêncio. Agora um teste do app confere a lista.
9. **Formato do id de etapa do tutorial:** o catálogo reaproveita o `TUTORIAL_STEP_ID_PATTERN` do schema em vez de ter uma cópia própria.
10. **Projeção do plano espalhada:** agora é a projeção única de `entitlement.utils` (seção 4).
11. **Tabela de eventos de log do N0.1:** atualizada com os 7 eventos novos, como o comentário do `LOG_EVENTS` pede.

### 7.2 Não corrigidos (registro para decidir)

1. ✅ **Resolvido no CP-N0.4a** (`docs/fixes/cp-n0-4a-filtro-plano-eventos.md`): os 11 filtros (9 grátis + 2 Pro) usam `FREE_PLAN_QUERY_FILTER` / `PRO_PLAN_QUERY_FILTER`, e um guarda impede filtro de plano escrito à mão. Texto original: ~~**10 filtros de cota no banco ainda testam `isPro: false`.** Estão em `pulseAi.controller.ts` (4) e `pantryScanner.controller.ts` (6): reservas e devoluções atômicas. São o mesmo teste de plano escrito como consulta, então hoje são equivalentes. Se o `getEntitlement` passar a considerar `expiresAt` ou um teste grátis, esses filtros **divergem**: um Pro vencido passaria pelo Pro no código e seria recusado no filtro, ou o contrário. Antes de mudar a regra do plano, troque esses filtros por uma função de filtro em `entitlement.utils`. Está anotado no cabeçalho do arquivo.~~
2. **Exclusão de conta durante uma chamada de IA em andamento:** a linha `AiUsage` é gravada em segundo plano e pode chegar *depois* da transação de exclusão. Fica uma linha órfã com o `userId` antigo, sem conteúdo, que o TTL apaga em 13 meses. Se quiser fechar isso, existem duas saídas: um job de limpeza que apaga `AiUsage` cujo `userId` não existe mais, ou conferir a conta antes de gravar, ao custo de 1 leitura por chamada. O mesmo vale para o `UsageCounter` quando ele for usado.
3. **O teto é por dia UTC, e as cotas do usuário são por dia local.** O teto renova às 21:00 em São Paulo. É coerente para custo, mas atenção ao ler o gráfico do dia.
4. **O teto global bloqueia todo mundo junto.** Se o valor for baixo, um único usuário abusivo esgota a IA de todos até a virada UTC, e a mensagem é a mesma de "IA indisponível". O relatório já mostra os 10 mais caros. Com o custo real medido, avalie um teto **por usuário** (o `UsageCounter` serve para isso) como primeira barreira, deixando o global só como trava de segurança.
5. **Retentativas internas dos SDKs da OpenAI e da Anthropic** (até 2, por padrão) não aparecem como linhas separadas: a linha conta a chamada, não cada tentativa do SDK. O Google, que é o provedor de produção, não tem retentativa interna, e as nossas 3 tentativas aparecem todas.
6. **Cache implícito do Gemini:** o `promptTokenCount` inclui tokens servidos do cache, que o Google cobra mais barato. O custo estimado fica um pouco **acima** do real. Se o relatório divergir da fatura, esse é o primeiro suspeito.
7. **Volume de escrita:** cada chamada de IA faz 1 insert e 1 upsert. Até dezenas de milhares por dia, isso não é problema. Muito acima disso, vale agrupar as gravações.
8. **Mudar o TTL depois** (`AI_USAGE_RETENTION_DAYS`) exige `collMod` no índice existente: o Mongo não recria um índice TTL só porque o valor mudou. Está anotado no model.

---

## 8. Arquivos

**Shared**
- novos: `src/aiFeatures.ts`, `src/usageQuota.ts`, `src/analytics/events.ts`, `src/analytics/events.test.ts`
- alterados: `src/index.ts` (exports), `src/utils/logRedaction.ts` (campos nutricionais)

**API**
- novos:
  - `config/aiPricing.config.ts` (+ teste)
  - `models/AiUsage.ts`, `models/AiDailySpend.ts`, `models/UsageCounter.ts`
  - `services/aiUsage.service.ts`, `services/aiUsage.guard.test.ts`
  - `services/aiUsageReport.service.ts` (+ teste)
  - `services/usageQuota.service.ts` (+ teste)
  - `utils/entitlement.utils.ts` (+ teste)
  - `middlewares/requirePro.ts`
  - `controllers/aiAttributionProbe.ts` (apoio de teste)
  - `scripts/aiUsageReport.ts`
- alterados:
  - `services/aiProvider.service.ts`: registro por tentativa, abort em OpenAI/Anthropic e teto
  - `services/aiRequestBudget.service.ts`: feature e userId no contexto
  - `services/analytics.service.ts`: catálogo
  - `controllers/pulseAi.controller.ts` e `controllers/pantryScanner.controller.ts`: feature e entitlement
  - `controllers/purchase.controller.ts`, `controllers/user.controller.ts` (também a exclusão de conta), `controllers/shoppingList.controller.ts`, `controllers/revenueCatWebhook.controller.ts`, `services/missionProgress.service.ts`, `utils/userProfile.utils.ts`, `utils/pantryScanCycle.utils.ts`: entitlement
  - `config/env.ts` (`AI_DAILY_BUDGET_USD`), `utils/logger.ts` (7 eventos), `.env.example`
  - 13 testes de controller de IA (probe), `user.deleteAccount.test.ts`, `aiProvider.service.test.ts`, `analytics.service.test.ts`

**Mobile**
- novo: `src/navigation/analyticsCatalog.test.ts`
- alterados: `src/services/analytics.service.ts` (+ teste), `src/navigation/screenViewTracking.ts`, `App.tsx`, `src/features/tutorial/tutorialEnvironment.ts`

**Docs**
- novo: este relatório
- alterado: `docs/fixes/cp-n0-1-monitoramento-logs-posthog.md` (tabela de eventos de log)

Sem mudança em `eas.json` nem nas variáveis do EAS. Não rodei `eas build`, não chamei a IA de produção, não li nem imprimi nenhum valor do `.env`. Sem commit.
