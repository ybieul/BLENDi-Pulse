# CP-N1.1 — FoodLog, meta do dia e serviço de nutrição

**Data:** 08/12/2026 · **Base:** e27cfdd (CP-N0.4a) · **Sem commit**

## 1. Resumo

- **FoodLog** (`food_logs`): registro de refeição com a cópia dos valores de cada item. Os totais são sempre calculados pelo servidor. A idempotência vem do `clientRequestId`. Não tem TTL.
- **DailyTarget** (`daily_targets`): a meta que valeu em cada dia. É gravada no primeiro registro do dia e sempre que as metas mudam. Também não tem TTL.
- **Serviço único de leitura** (`services/nutrition.service.ts`) e as rotas `GET /nutrition/day`, `/nutrition/history` e `/nutrition/targets`.
- **Registro manual (registro rápido):** `POST`, `PATCH` e `DELETE /food-logs`. Não dispara XP, missões, streak nem relatório.
- **Para o usuário, nada muda.** Nenhuma tela usa as rotas novas, e as rotas existentes (blend-logs, hydration, histórico, relatório, XP, missões) não mudaram de comportamento. Nenhuma biblioteca foi adicionada.
- O plano mestre (`claude/contador-calorias-plano-mestre.md`) **não existe no disco** desta máquina. O trabalho seguiu só o prompt.

## 2. Decisões tomadas aqui que vão além do prompt (para o Gabriel confirmar)

São todas pequenas e cobertas por teste. Cada uma fecha um problema que apareceria nos blocos seguintes.

1. **Registro retroativo congela a meta que valia no dia, não a atual** (`ensureDailyTarget`).
   - O prompt diz "grava o snapshot atual". Seguido à risca, gera este erro: a pessoa registra no dia 1 (meta 2000), muda a meta no dia 3 (1500) e, no dia 3, lança a refeição do dia 2. O dia 2 ficaria gravado com 1500, mas a meta que valia nele era 2000.
   - Agora, um dia passado sem meta gravada recebe a mesma meta que `getTargetsForDate` já mostrava: a última anterior, ou a atual se não houver nenhuma. Hoje e amanhã continuam recebendo a meta atual.
2. **Mudar a meta também atualiza os dias futuros já gravados.**
   - A folga de +1 dia permite registrar amanhã ainda hoje. Sem isso, a meta de amanhã ficaria com o valor de antes da mudança.
   - `recordTargetChange` faz um `updateMany` em `localDate > hoje`.
3. **Meta de partida na criação de conta.**
   - O cadastro (e-mail, Apple, Google) grava as metas, então entra na lista de "todos os pontos que gravam `daily*Target`".
   - Sem essa base, toda conta nova cairia em "sem nenhuma meta → atual" para os dias anteriores à primeira mudança.
4. **`DailyTarget.goal`** (campo a mais).
   - A regra de "meta batida" depende do goal: WeightLoss usa 90–100%.
   - Sem gravar o goal do dia, trocar de goal mudaria retroativamente os dias com meta batida do histórico.
   - Por isso a mudança de **goal** também chama `recordTargetChange`. Meta antiga sem o campo usa o goal atual.
5. **`status: 'skipped'` não soma** nos totais (dia e histórico), mas aparece na lista do dia.
   - Hoje só existe `eaten`. A regra está pronta para a dieta, em que uma refeição pulada não pode contar calorias.
6. **`macroMismatch` com piso de 10 kcal** (`MACRO_CALORIE_MISMATCH_MIN_KCAL`).
   - Em item pequeno, o arredondamento a 1 casa já passa de 15%: café com 2 kcal e 0,3 g de proteína teria aviso.
   - A tolerância de ±15% (`MACRO_CALORIE_TOLERANCE_PERCENT`) mudou para o shared, com o mesmo valor, e a API a reexporta.
   - O flag do registro é verdadeiro se **algum item** foge. Somar os itens antes da checagem esconderia erros que se compensam.
7. **Reenvio antes da janela:** o mesmo `clientRequestId` devolve o registro gravado (200) **mesmo que a data já tenha saído da janela**.
   - Caso real: a resposta se perde às 23:59 do dia hoje−30, e o reenvio chega às 00:01. Sem isso, o app receberia 400 para um registro que existe.
8. **`clientRequestId` em minúsculas.** O iOS gera UUID em maiúsculas. Sem a normalização, um reenvio com outra caixa duplicaria o registro.
9. **`resolution`** na resposta das metas (`'day' | 'previous' | 'current'`). Diz de onde veio a meta do dia, útil para a tela e para investigar problemas.
10. **Tipo `LocalDate`** (shared): a marca passou de `unique symbol` para uma propriedade com nome (`__localDateBrand`).
    - O motivo: o `.d.ts` dos schemas novos não compilava (TS4023).
    - A mudança é só de tipo; nada muda em runtime.
11. **Redator de logs** (shared): passa a tratar como sensíveis os campos `foodLog`, `foodItems`, `totals`, `quantity`, `resolvedGrams`, `resolvedMl`, `dailyTarget` e `daily*Target`.
    - O campo `items` ficou de fora de propósito, porque é genérico demais.

## 3. Tarefa 1 — Formatos no shared

- **`calorieCounter.ts`:** `MEAL_SLOTS`, `FOOD_LOG_STATUSES`, `FOOD_UNITS` e `DAILY_TARGET_SOURCES` (`'user_profile'`).
- **`schemas/nutrition.ts`:**
  - `NUTRIENT_LIMITS`:
    - por item: kcal de 0 a 5000; proteína, carboidrato e gordura de 0 a 500 g;
    - até 50 itens por registro;
    - nome de 1 a 80 caracteres;
    - quantidade maior que 0 e até 10 000;
    - gramas ou ml resolvidos maiores que 0 e até 100 000.
  - `roundNutrient`: 1 casa decimal, metade para longe do zero, sem `-0` e sem o erro de ponto flutuante (`1.45 → 1.5`, `0.1 + 0.2 → 0.3`). Valor não finito lança erro.
  - `sumNutrients`: soma os itens e arredonda cada total.
  - `hasMacroCalorieMismatch`: a checagem de calorias contra macros descrita na seção 2.
  - Schemas de entrada: `foodLogItemSchema`, `createFoodLogSchema` e `updateFoodLogSchema`.
    - O nome do item passa pelo mesmo saneamento de texto de uma linha do resto do app: controle e marcação viram espaço.
    - Totais, `source`, `status` e qualquer nota enviados pelo app são **descartados**.
    - O `PATCH` exige pelo menos um campo.
  - Schemas de resposta: `foodLogSchema`, `nutritionTargetsSchema`, `nutritionDaySchema` e `nutritionHistorySchema`. Os testes da API validam as respostas reais com eles.
- **`getCalorieGoalXpRange`** foi movida para `shared/utils/calorieGoal.utils.ts` junto com `isWithinCalorieGoalXpRange`, as razões 0,9/1 e o tipo, sem mudança de lógica.
  - `apps/api/src/utils/weightLossGoal.utils.ts` reexporta tudo, então nenhum chamador mudou.
  - Os testes antigos continuam passando, e há um teste novo no shared.

## 4. Tarefa 2 — Modelos

| Modelo | Coleção | Índices |
|---|---|---|
| `FoodLog` | `food_logs` | `(userId, localDate)`; `(userId, clientRequestId)` único; `(userId, blendLogId)` único parcial com `{ blendLogId: { $type: 'objectId' } }` |
| `DailyTarget` | `daily_targets` | `(userId, localDate)` único |

- **Índice parcial por tipo, não por `$exists`:** um `blendLogId: null` não entra no índice e não colide.
- **Validações do Mongoose espelham `NUTRIENT_LIMITS`** (defesa em profundidade). Isso foi conferido com `validateSync` nos modelos reais.
- **Exclusão de conta:** `FoodLog` e `DailyTarget` entraram na transação (`user.controller.ts:552-553`). O teste `user.deleteAccount.test.ts` lista os dois.

## 5. Tarefa 3 — Meta do dia (`services/dailyTarget.service.ts`)

- **`snapshotFromUser`** monta a meta a partir do perfil:
  - carboidrato ausente → `null`;
  - gordura ausente → `calculateFatTargetFromCalories`;
  - água ausente (conta antiga) → 2500, o padrão da API;
  - `goal` incluído.
- **`ensureDailyTarget`** faz upsert com `$setOnInsert`, que nunca sobrescreve. Um dia passado sem meta recebe a meta anterior (seção 2.1). Chave duplicada de dois registros simultâneos é ignorada.
- **`recordTargetChange`** faz `$set` na meta de hoje (fuso da conta) e atualiza os dias futuros já gravados.
- **`getTargetsForDate`** devolve a meta gravada do dia; senão a última anterior; senão a atual, sem gravar.
- **`getTargetsForDates`** resolve o intervalo do histórico com **2 consultas no total**: as metas do intervalo e a última anterior a ele. Há teste para isso.
- **Versões `*Safely`:** melhor esforço. Uma falha só loga `nutrition/target-write-failed` (sem id e sem valor) e nunca muda a resposta.

### 5.1 Pontos que chamam `recordTargetChange`

Todos chamam depois de a gravação dar certo, em melhor esforço.

| Arquivo:linha | Fluxo | Quando |
|---|---|---|
| `apps/api/src/controllers/user.controller.ts:1201` | `PATCH /users/me` (`updateMe`): edição manual de meta, recálculo por peso/altura/atividade/idade/sexo/weightGoal, regra do WeightLoss, onboarding de corpo | Quando o `$set` traz `daily*Target` ou `goal` (`touchesDailyTargets`) |
| `apps/api/src/controllers/auth.controller.ts:179` | `POST /auth/register` | Conta criada |
| `apps/api/src/controllers/apple.controller.ts:270` | Entrar com Apple, conta nova | Conta criada |
| `apps/api/src/controllers/google.controller.ts:354` | Entrar com Google, conta nova | Conta criada |

- **Como a lista foi conferida:** procurei todas as escritas no `UserModel` (`create`, `updateOne`, `findOneAndUpdate`, `findByIdAndUpdate` e atribuições `.daily*Target =`). Fora estes 4 pontos, nenhuma escrita mexe em meta ou goal.
- **`POST /users/calculate-macros`:** só calcula e não grava nada.
- **Testes de que cada ponto chama** (com o serviço simulado):
  - `user.controller.weightLoss.test.ts`: recálculo e água chamam; idioma e PATCH recusado não chamam;
  - `auth.controller.weightLoss.test.ts`;
  - `apple.controller.test.ts`;
  - `google.controller.test.ts`: conta nova chama, conta existente não.

## 6. Tarefa 4 e 5 — Serviço de nutrição e rotas

- **`getDay`:**
  - registros em ordem de `createdAt`;
  - `totals`;
  - `targets` do dia;
  - `remaining` (meta − total; negativo quando passou; `null` quando a meta é `null`);
  - `calorieGoal { hit, range }` pela regra do shared, com o goal do dia.
- **`getHistory`:**
  - `aggregate` com `$match { userId (ObjectId), localDate: { $gte, $lte }, status: { $nin: ['skipped'] } }` e `$group` por `$localDate`;
  - **nenhum `$dateToString`**;
  - um item por dia de `localDateRange` (dia sem registro fica com 0);
  - o resumo traz a soma do período, os dias registrados, os dias com meta batida e as médias por dia registrado (`null` se nenhum dia teve registro).
- **Rotas:**
  - `/nutrition` e `/food-logs` estão registradas em `index.ts`, depois do `authenticatedLimiter` (120/min por usuário, como as outras rotas autenticadas), e cada rota tem `authenticate`;
  - `id` que não é ObjectId → 404, não 500;
  - fuso da conta corrompido → 400 `timezone/invalid`, não 500;
  - o erro de validação devolve só o campo e a chave de i18n, nunca o valor enviado.

### 6.1 Códigos de erro

| Status | Código | Quando |
|---|---|---|
| 400 | `nutrition/invalid-date` | `date`/`from`/`to` mal formados, repetidos ou ausentes (`from`/`to` são obrigatórios) |
| 400 | `nutrition/invalid-range` | `from > to` ou mais de 400 dias |
| 400 | `foodLog/date-out-of-window` | `localDate` fora de [hoje−30, hoje+1] no fuso da conta (POST e mudança de data no PATCH) |
| 400 | `validation/invalid-input` | Corpo fora do schema (padrão da API) |
| 400 | `timezone/invalid` | Fuso da conta inválido (padrão da API) |
| 404 | `foodLog/not-found` | Registro de outra pessoa, inexistente ou id inválido |
| 409 | `foodLog/not-editable` | Registro com `source` diferente de `manual` |
| 401 / 404 | `auth/unauthorized` / `resource/not-found` | Sem token / usuário apagado (padrão da API) |

### 6.2 Exemplos (dados falsos)

**`POST /food-logs`**

```json
{
  "localDate": "2026-12-08",
  "mealSlot": "lunch",
  "clientRequestId": "3f1c2a4b-5d6e-4f70-8a9b-0c1d2e3f4a5b",
  "items": [
    { "name": "Arroz branco", "quantity": 100, "unit": "g", "calories": 130, "protein": 2.7, "carbs": 28, "fat": 0.3 },
    { "name": "Frango grelhado", "quantity": 120, "unit": "g", "calories": 198, "protein": 37.2, "carbs": 0, "fat": 4.3 }
  ]
}
```

Resposta `201` (`200` no reenvio, com o mesmo `id`):

```json
{
  "success": true,
  "data": {
    "foodLog": {
      "id": "6756a1f0c2b3d4e5f6a7b8c9",
      "localDate": "2026-12-08",
      "mealSlot": "lunch",
      "source": "manual",
      "status": "eaten",
      "items": [
        { "id": "6756a1f0c2b3d4e5f6a7b8ca", "name": "Arroz branco", "quantity": 100, "unit": "g", "calories": 130, "protein": 2.7, "carbs": 28, "fat": 0.3 },
        { "id": "6756a1f0c2b3d4e5f6a7b8cb", "name": "Frango grelhado", "quantity": 120, "unit": "g", "calories": 198, "protein": 37.2, "carbs": 0, "fat": 4.3 }
      ],
      "totals": { "calories": 328, "protein": 39.9, "carbs": 28, "fat": 4.6 },
      "clientRequestId": "3f1c2a4b-5d6e-4f70-8a9b-0c1d2e3f4a5b",
      "blendLogId": null,
      "macroMismatch": false,
      "createdAt": "2026-12-08T15:02:11.000Z",
      "updatedAt": "2026-12-08T15:02:11.000Z"
    }
  }
}
```

**`GET /nutrition/day?date=2026-12-08`** (conta WeightLoss, meta 1800 kcal, sem meta de carboidrato)

```json
{
  "success": true,
  "data": {
    "localDate": "2026-12-08",
    "logs": [ { "id": "6756a1f0c2b3d4e5f6a7b8c9", "mealSlot": "lunch", "totals": { "calories": 328, "protein": 39.9, "carbs": 28, "fat": 4.6 }, "...": "registro completo como acima" } ],
    "totals": { "calories": 328, "protein": 39.9, "carbs": 28, "fat": 4.6 },
    "targets": {
      "localDate": "2026-12-08", "calories": 1800, "protein": 144, "carbs": null, "fat": 60,
      "hydrationMl": 2500, "goal": "WeightLoss", "source": "user_profile", "resolution": "day"
    },
    "remaining": { "calories": 1472, "protein": 104.1, "carbs": null, "fat": 55.4 },
    "calorieGoal": { "hit": false, "range": { "min": 1620, "max": 1800 } }
  }
}
```

**`GET /nutrition/history?from=2026-12-06&to=2026-12-08`**

```json
{
  "success": true,
  "data": {
    "from": "2026-12-06",
    "to": "2026-12-08",
    "days": [
      { "localDate": "2026-12-06", "logCount": 0, "totals": { "calories": 0, "protein": 0, "carbs": 0, "fat": 0 },
        "targets": { "localDate": "2026-12-06", "calories": 2000, "protein": 144, "carbs": null, "fat": 67, "hydrationMl": 2500, "goal": "Muscle", "source": "user_profile", "resolution": "previous" },
        "calorieGoal": { "hit": false } },
      { "localDate": "2026-12-07", "logCount": 3, "totals": { "calories": 1710.5, "protein": 120.2, "carbs": 150, "fat": 60.1 },
        "targets": { "localDate": "2026-12-07", "calories": 1800, "protein": 144, "carbs": null, "fat": 60, "hydrationMl": 2500, "goal": "WeightLoss", "source": "user_profile", "resolution": "day" },
        "calorieGoal": { "hit": true } },
      { "localDate": "2026-12-08", "logCount": 1, "totals": { "calories": 328, "protein": 39.9, "carbs": 28, "fat": 4.6 },
        "targets": { "localDate": "2026-12-08", "calories": 1800, "protein": 144, "carbs": null, "fat": 60, "hydrationMl": 2500, "goal": "WeightLoss", "source": "user_profile", "resolution": "day" },
        "calorieGoal": { "hit": false } }
    ],
    "summary": {
      "loggedDays": 2,
      "goalHitDays": 1,
      "totals": { "calories": 2038.5, "protein": 160.1, "carbs": 178, "fat": 64.7 },
      "averages": { "calories": 1019.3, "protein": 80.1, "carbs": 89, "fat": 32.4 }
    }
  }
}
```

**`GET /nutrition/targets`** (sem `date`: hoje no fuso da conta)

```json
{
  "success": true,
  "data": {
    "localDate": "2026-12-08", "calories": 1800, "protein": 144, "carbs": null, "fat": 60,
    "hydrationMl": 2500, "goal": "WeightLoss", "source": "user_profile", "resolution": "day"
  }
}
```

## 7. Tarefa 6 — Testes novos

- **`packages/shared/src/schemas/nutrition.test.ts`:**
  - listas fechadas;
  - `roundNutrient` (0,1 + 0,2, 1,45, `-0`, negativos, não finito);
  - `sumNutrients`;
  - `hasMacroCalorieMismatch`;
  - limites de item, nome saneado, unidades, ids reservados;
  - datas inválidas, `clientRequestId` (UUID, minúsculas);
  - totais, source e status descartados;
  - PATCH vazio;
  - schemas de resposta.
- **`packages/shared/src/utils/calorieGoal.utils.test.ts`:** a regra movida dá os mesmos resultados.
- **`packages/shared/src/utils/logRedaction.test.ts`:** os campos novos saem como `[redacted]`; contagens e códigos continuam visíveis.
- **`apps/api/src/services/dailyTarget.service.test.ts`:**
  - snapshot (carboidrato `null`, gordura com fallback, água padrão);
  - o primeiro registro grava e o segundo não sobrescreve;
  - **mudar a meta hoje não muda ontem**;
  - dia sem meta usa a anterior; conta sem nenhuma usa a atual;
  - registro retroativo congela a anterior;
  - dia futuro acompanha a mudança;
  - chave duplicada é ignorada;
  - falha só loga;
  - intervalo igual ao cálculo dia a dia com 2 consultas.
- **`apps/api/src/controllers/foodLog.nutrition.cpN11.test.ts`** (Express real + `errorHandler`, banco em memória em `services/nutritionTestFakes.ts`):
  - as 6 rotas exigem token;
  - totais do servidor (0,1 + 0,2) e totais/source/status do app ignorados; 1 casa decimal nos itens;
  - **idempotência**: duas vezes → 1 registro e 200 com o mesmo id; maiúsculas; corrida com chave duplicada; reenvio fora da janela; outra pessoa com o mesmo id não colide;
  - **janela em SP e em Auckland**: hoje−30 e hoje+1 aceitos; hoje−31 e hoje+2 → 400;
  - fuso corrompido → 400;
  - meta gravada no primeiro registro do dia;
  - `macroMismatch` verdadeiro e falso;
  - PATCH recalcula e ignora source/status; PATCH vazio → 400; data na janela grava a meta do dia novo; data fora → 400;
  - PATCH/DELETE de outra pessoa → 404; id inválido → 404; não manual → 409; DELETE → 204 e depois 404;
  - `/day`:
    - totais, `remaining`, carboidrato `null`, gordura com fallback;
    - `calorieGoal` do WeightLoss (abaixo de 90%, dentro, acima de 100%) e de outro goal;
    - `skipped` não soma;
    - só os registros da pessoa e do dia;
    - datas inválidas;
  - `/history`:
    - dias sem registro com 0 e soma do período = soma dos dias;
    - médias;
    - **meta de cada dia**;
    - 400 dias ok, 401 → `invalid-range`, `from > to` → `invalid-range`, faltando → `invalid-date`;
    - 1 aggregate por chamada;
  - `/targets`;
  - **nenhum nome de item, quantidade ou valor nos logs**, nem em erro.
- **Exclusão de conta:** `FoodLog` e `DailyTarget` foram incluídos na lista do teste.
- **`logSafety.utils.test.ts`:** um guarda novo varre os logs dos 7 arquivos do contador e recusa item, nome, quantidade, valor nutricional, meta, corpo, data e usuário.
  - Testei o guarda pondo um log proibido de propósito: ele falhou. Depois desfiz a alteração.
- **Testes existentes que passaram a simular o serviço novo:** `user.controller.weightLoss`, `auth.controller.weightLoss`, `apple.controller` e `google.controller`.
  - Sem banco, o Mongoose espera 10 s por operação. Sem a simulação, a suíte da API passou de 8 s para 85 s e encheu o log de avisos.

## 8. Tarefa 7 — Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared + api + mobile) | limpo |
| `pnpm lint` (3 workspaces) | limpo (saída 0) |
| `pnpm test` — shared | 118/118 |
| `pnpm test` — API | 1834/1834 (~8 s) |
| `pnpm test` — mobile | 1405/1405 (99 suítes) |

## 9. Problemas relacionados encontrados (não resolvidos aqui)

Estão em ordem de prioridade.

1. **Meta de carboidrato inventada em outras respostas.**
   - `getMe`, `updateMe`, `auth`, `apple`, `purchase`, `pulseAi` e `pantryScanner` devolvem `dailyCarbTarget ?? 200`. O `/nutrition` devolve `null` (decisão "não invente").
   - Quando o app usar os dois, vai mostrar duas metas de carboidrato diferentes.
   - **Decidir antes do M1:** gravar o carboidrato calculado nas contas sem ele, ou o app tratar `null` em todo lugar.
2. **Rate limit e fila offline.**
   - `/food-logs` está sob o limite global de 120 requisições por minuto por usuário.
   - A sincronização do app (fila offline, CP-N1.x) precisa espaçar ou agrupar os envios.
   - Despejar uma fila grande de uma vez gera 429. A idempotência garante que o reenvio é seguro.
3. **Exclusão × fila do app.**
   - Se a pessoa apaga um registro que ainda tem um POST pendente na fila do aparelho, o reenvio recria o registro: o `clientRequestId` já não existe no servidor.
   - O app precisa tirar o POST pendente da fila ao apagar.
4. **Edição concorrente (dois aparelhos):** no PATCH, a última escrita vence. Se for preciso, dá para adicionar depois uma pré-condição por `updatedAt` (409 de conflito).
5. **Contas antigas sem nenhuma meta gravada.**
   - Na primeira mudança de meta, os dias anteriores sem registro passam a mostrar a meta **nova** ("sem nenhuma, a atual").
   - **Correção barata possível (não feita):** em `updateMe`, ler as metas antigas junto com o `currentUser` e, se a conta ainda não tem nenhuma `DailyTarget`, gravar o valor antigo em ontem antes da mudança.
   - Não fiz porque a leitura do `currentUser` foi "auditada por grep" (CP-A.2.1) e ampliar essa leitura é decisão sua.
6. **Nenhum teto de registros por dia.**
   - Uma conta pode criar milhares de registros (só o rate limit segura), e o `/nutrition/day` devolve todos.
   - Sugestão: um teto (por exemplo, 100 por dia) num CP de limites.
7. **PATCH de registro antigo:** só a **mudança** de data é checada contra a janela. Editar os itens de um registro de 2 anos atrás é permitido, como o prompt pede. Revisitar junto com o limite de histórico do grátis (CP-N7.2).
8. **`macroMismatch` não conhece álcool, fibra nem poliol.** Vinho e cerveja vão dar aviso. Como é só aviso, o caso está registrado.
9. **Padrão de água 2500 repetido em 4 lugares:**
   - `userProfile.utils.ts`;
   - `notifications.jobs.ts`;
   - `purchase.controller.ts`;
   - `hydration.controller.ts`.

   O serviço novo usa o de `userProfile.utils.ts`. Unificar no CP-N1.3.
10. **Índices em produção.**
    - A idempotência depende do índice único `(userId, clientRequestId)`, criado pelo `autoIndex` do Mongoose ao subir. As coleções são novas, então o índice nasce na hora.
    - Mesmo assim, vale conferir no Atlas depois do deploy.
11. **Fuso de partida em contas Apple e Google.**
    - Essas contas nascem com `America/New_York` até o `PATCH /auth/timezone`.
    - A meta de partida pode ficar no dia de NY, um dia antes ou depois do dia real. É inofensivo pela regra "última anterior": os valores são os mesmos.

## 10. O que fica para N1.2–N1.4

- **N1.2:** blend gravado no FoodLog (`source: 'blend'`, `blendLogId`). Os campos e o índice único parcial já existem. A partir daí, `/nutrition/day` passa a somar os blends.
  - **Atenção:** até o N1.2, os totais de `/nutrition/day` e de `/blend-logs/today` são diferentes, de propósito (ninguém consome).
- **N1.3:** água e suplementos no dia, TTLs e um padrão de água só (item 9.9).
- **N1.4:** efeitos do registro: XP, missões, streak e relatório.
  - O XP de meta de calorias e o relatório semanal **ainda leem BlendLog e a meta atual do perfil**. No N1.4 eles devem passar a usar `nutrition.service` e a meta de cada dia (`getTargetsForDates`).
  - A regra de "meta batida" já é a mesma: `getCalorieGoalXpRange` do shared.
- **CP-N7.2:** limite do histórico do plano grátis (30 dias). O serviço não aplica nenhum limite.

## 11. Arquivos

**Novos**
- `packages/shared/src/schemas/nutrition.ts`
- `packages/shared/src/schemas/nutrition.test.ts`
- `packages/shared/src/utils/calorieGoal.utils.ts`
- `packages/shared/src/utils/calorieGoal.utils.test.ts`
- `apps/api/src/models/FoodLog.ts`
- `apps/api/src/models/DailyTarget.ts`
- `apps/api/src/services/dailyTarget.service.ts`
- `apps/api/src/services/dailyTarget.service.test.ts`
- `apps/api/src/services/foodLog.service.ts`
- `apps/api/src/services/nutrition.service.ts`
- `apps/api/src/services/nutritionTestFakes.ts`
- `apps/api/src/controllers/nutrition.controller.ts`
- `apps/api/src/controllers/foodLog.controller.ts`
- `apps/api/src/controllers/foodLog.nutrition.cpN11.test.ts`
- `apps/api/src/routes/nutrition.ts`
- `apps/api/src/routes/foodLogs.ts`

**Alterados**
- shared:
  - `calorieCounter.ts` (listas);
  - `index.ts` (exports);
  - `dates/localDate.ts` (marca do tipo);
  - `utils/logRedaction.ts` e o teste (campos novos).
- API:
  - `index.ts` (rotas);
  - `utils/logger.ts` (evento `nutrition/target-write-failed`);
  - `utils/weightLossGoal.utils.ts` (reexporta a regra);
  - `utils/macroValidation.utils.ts` (reexporta a tolerância);
  - `config/missionDefinitions.ts` (comentário);
  - `controllers/user.controller.ts` (exclusão de conta e `updateMe`);
  - `controllers/auth.controller.ts`, `apple.controller.ts` e `google.controller.ts` (meta de partida);
  - testes: `user.deleteAccount`, `user.controller.weightLoss`, `auth.controller.weightLoss`, `apple.controller`, `google.controller` e `logSafety.utils`.
