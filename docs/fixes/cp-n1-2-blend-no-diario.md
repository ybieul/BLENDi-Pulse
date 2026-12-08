# CP-N1.2 — Blend no diário: gravação dupla em transação, sem duplicar, apagar blend e teto por dia

**Data:** 08/12/2026 · **Base:** 15d8f47 (CP-N1.1) · **Sem commit**

## 1. Resumo

- **Todo blend novo grava dois documentos numa transação:** o `BlendLog` (com os macros cheios da receita) e um `FoodLog` com `source: 'blend'` (com a parte bebida). Se o `FoodLog` falha, o blend também não fica.
- **O reenvio não duplica.** O mesmo `clientRequestId` devolve `200` com o blend já gravado, no mesmo formato da criação. blendCount, streak, XP e missões não rodam de novo. Uma corrida entre dois envios iguais cai no mesmo caminho.
- **Dá para apagar um blend** por `DELETE /blend-logs/:id` ou por `DELETE /food-logs/:id`. Os dois documentos somem juntos, na mesma transação, e XP, streak e blendCount ficam como estão (decisão 2).
- **Teto de 100 registros por dia**, somando blends e manuais. Vale no POST do blend, no POST manual e no PATCH que muda a data.
- **Conciliação reutilizável** (`ensureFoodLogForBlend`), com um job diário às 07:17 UTC.
- **App:**
  - cada blend leva `clientRequestId` (UUID v4) e `localDate`, gerados quando o blend termina;
  - a fila offline usa o mesmo par em todo reenvio;
  - a fila é enviada logo depois do login da mesma conta.
- **Nada muda na tela.** A resposta de criação, os efeitos e o `/blend-logs/today` e `/history` continuam iguais. Nenhuma biblioteca foi adicionada.
- O plano mestre (`claude/contador-calorias-plano-mestre.md`) continua fora do disco desta máquina. O trabalho seguiu só o prompt.

## 2. Decisões tomadas aqui (para o Gabriel confirmar)

1. **`DAILY_FOOD_LOG_MAX` fica em `NUTRIENT_LIMITS.logsPerDayMax`, não em `DATE_RULES`.**
   - `DATE_RULES` reúne regras de calendário: mudar uma delas muda o que conta como "hoje" ou "ontem".
   - O teto é um limite de volume do diário, como o `itemsPerLogMax` que já está em `NUTRIENT_LIMITS`.
   - `DAILY_FOOD_LOG_MAX` é o atalho exportado, e há um teste do valor.
2. **`ensureDailyTarget` roda fora da transação, depois que ela dá certo, em melhor esforço** (`ensureDailyTargetSafely`). Três motivos:
   - o upsert é idempotente (`$setOnInsert`);
   - se a meta do dia faltar, a leitura já cai na meta anterior ou na atual;
   - dentro da transação, uma colisão com o primeiro registro manual do mesmo dia (chave única de `DailyTarget`) desfaria o blend.
3. **Teto de kcal e macros no `createBlendLogSchema`:** até 5000 kcal e 500 g por macro, os mesmos limites do item do FoodLog.
   - Antes o blend não tinha teto. Um blend acima disso faria a transação falhar com 500 em todo reenvio, para sempre.
   - Agora a resposta é `400 validation/invalid-input`, e o app tira esse item da fila.
   - Nenhum blend real chega perto desses valores.
4. **Nome do item no diário:** o nome da receita passa pelo saneamento de texto de uma linha e é cortado em 80 caracteres. O blend aceita até 100; o item do FoodLog, até 80, e sem o corte a transação falhava. Blend sem receita vira `"Blend"`.
5. **Blend com `localDate` diferente de hoje vai para a refeição `'other'`.** Isso vale para um dia passado e também para "amanhã" pela folga de fuso, como o prompt pede ("localDate ≠ hoje").
6. **Recusas definitivas saem da fila e avisam:** `409 foodLog/daily-limit`, `400 foodLog/date-out-of-window` e `400 validation/invalid-input`.
   - O prompt pedia isso só para o 409. Os outros dois também nunca dariam certo num reenvio.
   - Um item parado na fila por mais de 30 dias ficaria tentando para sempre.
7. **No envio online, uma recusa definitiva não entra na fila.** A tela mostra o erro, como sempre.
8. **Erro sem resposta (sem rede ou timeout) não gasta tentativa** e interrompe o envio do resto da fila nessa rodada (detalhes na seção 9.3).
9. **`localId` da fila passou a ser `<ms>-<8 primeiros caracteres do UUID>`.** Antes era `Date.now()`: dois itens criados no mesmo milissegundo teriam o mesmo id, e remover um removeria os dois.
10. **Busca do job pelo `_id`, não por `createdAt`.** O `BlendLog` só tem índice `(userId, createdAt)`, então filtrar só por `createdAt` varreria a coleção inteira todo dia. O ObjectId já guarda a hora de criação e tem índice.

## 3. Tarefa 1 — Shared

- **`calorieCounter.ts`:**
  - `BLEND_PORTION_FRACTIONS = [0.25, 0.5, 0.75, 1]` e `isBlendPortionFraction`;
  - `mealSlotForLocalHour(hour)`:
    - 05–09 → `breakfast`;
    - 10–11 → `morning_snack`;
    - 12–14 → `lunch`;
    - 15–17 → `afternoon_snack`;
    - 18–20 → `dinner`;
    - 21–04 → `supper`;
    - hora fora de 0–23 ou não inteira → `RangeError`.
- **`schemas/nutrition.ts`:** `NUTRIENT_LIMITS.logsPerDayMax = 100` e `DAILY_FOOD_LOG_MAX`.
- **`schemas/blendLog.ts`:**
  - campos novos, todos **opcionais**:
    - `clientRequestId` (UUID, convertido para minúsculas, o mesmo schema do FoodLog);
    - `localDate` (`localDateSchema`);
    - `portionFraction` (um valor da lista; sem valor padrão no schema, para não obrigar o app a mandar);
  - teto de kcal e macros (decisão 2.3).
- **Testes (`schemas/blendLog.test.ts`):**
  - as 24 horas, uma a uma;
  - nenhuma hora cai em `other`;
  - horas inválidas;
  - lista de porções;
  - valor do teto;
  - build antigo válido;
  - UUID em maiúsculas → minúsculas;
  - recusa de UUID, data ou porção inválidos;
  - teto de kcal e macros.

## 4. Tarefa 2 — Modelo `BlendLog`

- **Campos novos:**
  - `clientRequestId` (`lowercase`);
  - `localDate` (`YYYY-MM-DD`);
  - `portionFraction` (padrão 1, validado contra a lista).
- **Índice único parcial `(userId, clientRequestId)`** com `{ clientRequestId: { $type: 'string' } }`. Os blends antigos, sem o campo, não entram no índice nem colidem.
- Os blends antigos continuam sem esses campos. A migração é do CP-N1.5.

## 5. Tarefa 3 — `POST /blend-logs`

**Ordem:**

1. **Zod.**
2. **Usuário:**
   - lê fuso, metas, blendCount e streak;
   - antes essa leitura rodava em paralelo com a criação e, se o usuário tivesse sumido, sobrava um blend órfão para apagar;
   - um fuso corrompido continua dando `400 timezone/invalid`.
3. **Idempotência:**
   - se o `clientRequestId` já existe, responde `200` montado com o blend gravado e o estado atual da conta;
   - nesse caso `xpAwarded` é 0, `leveledUp` é `false`, `newLevel` é `null`, e `blendCount`, `currentStreak` e `longestStreak` vêm do perfil;
   - essa checagem vem **antes** da janela e do teto, pelo mesmo motivo da decisão 7 do N1.1: uma resposta perdida às 23:59 não pode virar erro no reenvio.
4. **Sem `clientRequestId` (build antigo):**
   - o servidor gera um UUID;
   - grava um log debug `blend/missing-client-id`, só a linha, sem nenhum dado.
5. **`localDate`:**
   - o enviado, conferido na janela do fuso da conta (fora dela → `400 foodLog/date-out-of-window`);
   - sem `localDate`, hoje no fuso da conta.
6. **`mealSlot`:** pela hora local de agora no fuso da conta; se o dia não é hoje, `'other'`.
7. **Teto:** se o dia já tem 100 ou mais FoodLogs → `409 foodLog/daily-limit`.
8. **Transação** (`utils/transaction.utils.ts`, `session.withTransaction`):
   - confere de novo se o blend existe, para o caso de o `withTransaction` repetir por WriteConflict;
   - cria o `BlendLog`;
   - cria o `FoodLog` com:
     - `source: 'blend'`, `status: 'eaten'`;
     - o mesmo `clientRequestId` do blend;
     - um item: o nome da receita, `quantity` igual a `portionFraction`, `unit: 'serving'` e os valores × fração com `roundNutrient`;
     - totais por `buildItemsAndTotals`.
   - Uma chave duplicada (corrida) cai no caminho do `200`.
9. **Meta do dia**, fora da transação (decisão 2.2).
10. **Efeitos de sempre, uma vez só e sem mudança de regra:** `$inc blendCount`, streak, XP (blend e metas), missões e a resposta `201`.

### 5.1 Exemplos (dados falsos)

**Build novo**

```json
POST /blend-logs
{
  "recipeName": "Shake de morango",
  "protein": 31, "carbs": 45, "fat": 9, "calories": 387,
  "blendiModel": "ProPlus", "durationSeconds": 60,
  "clientRequestId": "3f1c2a4b-5d6e-4f70-8a9b-0c1d2e3f4a5b",
  "localDate": "2026-12-08",
  "portionFraction": 1
}
```

**Build antigo** (o mesmo corpo sem os três últimos campos): o servidor gera o id, usa hoje no fuso da conta e porção 1.

**Resposta `201`.** O formato é o de antes do N1.2 (há teste que confere as chaves).

```json
{
  "success": true,
  "data": {
    "log": {
      "id": "6756a1f0c2b3d4e5f6a7b8c9", "recipeName": "Shake de morango",
      "protein": 31, "carbs": 45, "fat": 9, "calories": 387,
      "blendiModel": "ProPlus", "durationSeconds": 60, "createdAt": "2026-12-08T15:02:11.000Z"
    },
    "currentStreak": 3, "longestStreak": 7, "blendCount": 5,
    "xpAwarded": 10, "leveledUp": false, "newLevel": null, "totalBlends": 5
  }
}
```

**Reenvio do mesmo `clientRequestId` → `200`**, com o mesmo `log.id` e o estado atual da conta:

```json
{
  "success": true,
  "data": {
    "log": { "id": "6756a1f0c2b3d4e5f6a7b8c9", "...": "o blend gravado" },
    "currentStreak": 3, "longestStreak": 7, "blendCount": 5,
    "xpAwarded": 0, "leveledUp": false, "newLevel": null, "totalBlends": 5
  }
}
```

**`FoodLog` gravado junto** (porção 0,5, como exemplo):

```json
{
  "localDate": "2026-12-08", "mealSlot": "lunch", "source": "blend", "status": "eaten",
  "clientRequestId": "3f1c2a4b-5d6e-4f70-8a9b-0c1d2e3f4a5b", "blendLogId": "6756a1f0c2b3d4e5f6a7b8c9",
  "items": [{ "name": "Shake de morango", "quantity": 0.5, "unit": "serving",
              "calories": 193.5, "protein": 15.5, "carbs": 22.5, "fat": 4.5 }],
  "totals": { "calories": 193.5, "protein": 15.5, "carbs": 22.5, "fat": 4.5 }
}
```

## 6. Tarefa 4 — Apagar blend

| Rota | Efeito |
|---|---|
| `DELETE /blend-logs/:id` | Apaga o `BlendLog` do próprio usuário e o `FoodLog` dele, na mesma transação. Responde `204`. Sem mexer em blendCount, streak, XP ou missões |
| `DELETE /food-logs/:id` (registro `blend`) | Apaga o `FoodLog` e o `BlendLog` ligado, na mesma transação. Responde `204` |
| `DELETE /food-logs/:id` (outras origens que não `manual`/`blend`) | Continua `409 foodLog/not-editable` |
| `PATCH /food-logs/:id` (registro `blend`) | Continua `409 foodLog/not-editable` |

- O blend apagado some de `/blend-logs/today` e de `/history`, que leem o `BlendLog`.
- `deleteManualFoodLog` virou `deleteFoodLog`. Só o controller usava.

### 6.1 Códigos de erro (novos e os que o blend passa a usar)

| Status | Código | Quando |
|---|---|---|
| 400 | `foodLog/date-out-of-window` | `localDate` do blend fora de [hoje−30, hoje+1] no fuso da conta |
| 400 | `validation/invalid-input` | Corpo fora do schema. Inclui UUID inválido, porção fora da lista e kcal/macros acima do teto |
| 404 | `blendLog/not-found` | `DELETE /blend-logs/:id` de outra pessoa, inexistente ou com id inválido |
| 404 | `foodLog/not-found` | `DELETE /food-logs/:id` de outra pessoa, inexistente ou com id inválido |
| 409 | `foodLog/daily-limit` | O dia já tem 100 registros (blend, manual, ou PATCH que muda a data) |
| 409 | `foodLog/not-editable` | PATCH de registro `blend`, ou DELETE de uma origem que não é `manual` nem `blend` |

## 7. Tarefa 5 — Conciliação

- **`ensureFoodLogForBlend(blendLog, user)`** (`services/blendFoodLog.service.ts`):
  - cria o FoodLog que falta e nunca duplica: confere antes de gravar, e o índice único `(userId, blendLogId)` segura a corrida;
  - **blend sem `localDate` (os antigos):** o dia é `toLocalDate(createdAt)` no fuso da conta, a refeição é `'other'` e o `clientRequestId` é fixo, `blend-<id do blend>` (o mesmo em toda execução);
  - **blend com `localDate`:** usa o dia gravado, e a refeição pela hora do `createdAt`;
  - grava a meta do dia em melhor esforço;
  - **o CP-N1.5 reutiliza esta função.**
- **Job `blend-foodlog-reconcile`:**
  - roda **1× por dia às 07:17 UTC (04:17 em São Paulo)**, com `timezone: 'UTC'` explícito, `noOverlap` e `runScheduledJob`;
  - está em `jobs/nutrition.jobs.ts`, registrado no `index.ts` (`initializeNutritionJobs`);
  - processa os blends das últimas 48 h sem registro;
  - grava `info` no evento `nutrition/blend-reconcile` com `checked`, `missing`, `created`, `failed` e `durationMs`;
  - uma falha num blend gera `job/item-failed` (só nome e código do erro) e não para os outros.

## 8. Tarefa 6 — App

### 8.1 Mudanças

- **`utils/clientRequestId.utils.ts`:** gerador UUID v4 com 16 bytes de `expo-crypto.getRandomBytes`. O `expo-crypto` já era dependência do app. O `generateRequestId` existente não serve: gera `app-<tempo>-<hex>`, que não é UUID.
- **Tela do blend:**
  - o `clientRequestId` e o `localDate` (fuso do aparelho) são gerados **quando o blend termina** (`handleComplete`);
  - o envio online, a fila e o "Tentar de novo" usam o mesmo par;
  - um blend novo (`handleStart`) zera o par.
- **`createBlendLog`** sempre manda `clientRequestId`, `localDate` e `portionFraction: 1`. Se um chamador antigo não mandar o id, o serviço completa.
- **Fila (`pendingBlends.utils.ts`):**
  - item novo já nasce com os dois campos;
  - item antigo (da fila ou guardado no logout) ganha os dois **uma vez** na leitura, com o dia a partir do `queuedAt` no fuso do aparelho, e é regravado;
  - `restorePendingBlendsForUser` agora devolve quantos itens voltaram.
- **Envio após o login:**
  - o `useNetworkStatus` já checava a fila uma vez por conta;
  - **bug corrigido:** a marca "já checado" guardava o id da última conta, então a **mesma** conta saindo e entrando de novo no mesmo processo não reenviava a fila que voltou no login. Agora a marca zera no logout;
  - o teste prova o bug: sem a correção ele falha, com ela passa;
  - sem conta logada, nada é enviado.
- **Gatilho durante um envio:** antes era descartado. Agora o envio roda mais uma rodada no fim, e a fila restaurada no meio de um envio não fica parada.

### 8.2 Tratamento das respostas na fila

| Resposta | Antes | Agora |
|---|---|---|
| `201` / `200` (reenvio) | Sai da fila | Sai da fila (`200` também é sucesso) |
| `409 foodLog/daily-limit`, `400 foodLog/date-out-of-window`, `400 validation/invalid-input` | Tentava 3 vezes e mostrava "não foi possível sincronizar", com "Tentar de novo" (que falharia de novo) | Sai da fila na hora e mostra o toast com a mensagem do erro, sem "Tentar de novo" |
| Sem resposta (sem rede, timeout) | Gastava tentativa. Na 3ª, saía da fila | Não gasta tentativa e encerra a rodada |
| `5xx` e outros | 3 tentativas, depois toast com "Tentar de novo" | Igual, e o "Tentar de novo" mantém o mesmo id |

### 8.3 Mensagens usadas (chaves novas em `en.json` e `pt-BR.json`)

O toast tem o formato `<nome da receita> · <mensagem>`. Se o blend não tem receita, mostra só a mensagem.

| Chave | pt-BR | en |
|---|---|---|
| `errors.foodlog_daily_limit` | Este dia já tem 100 registros no diário. Apague um para registrar outro. | This day already has 100 entries in your diary. Delete one to add another. |
| `errors.foodlog_date_out_of_window` | Esta data está fora do período de registro (até 30 dias atrás). | This date is outside the logging window (up to 30 days back). |

O envio online já mostrava a chave do código (`getApiErrorTranslationKey`). Sem essas duas chaves, apareceria o texto cru da chave.

### 8.4 O que o app antigo (build sem o N1.2) continua fazendo

- **Envia o corpo de antes.** O servidor gera o id, usa hoje no fuso da conta e porção 1. O blend entra no diário normalmente.
- **Não tem proteção contra duplicar** (decisão 3): um timeout com o blend já gravado, seguido do reenvio pela fila, cria dois blends, como hoje.
- **A resposta é a mesma.** Ele nunca recebe `200` de reenvio, porque não manda id.
- Se receber `409 foodLog/daily-limit` (só acontece com 100 registros no dia), a fila antiga tenta 3 vezes e mostra o toast de falha de sempre.
- **App novo com API antiga** também funciona: o Zod da API antiga descarta os campos novos.

## 9. Problemas relacionados

### 9.1 Corrigidos neste CP (fora da lista do prompt, todos com teste)

1. **Valor nutricional e nome de alimento no log de erro.**
   - A mensagem do `ValidationError` e do `CastError` do Mongoose inclui o valor: ``Path `name` (`<receita>`) is longer…``, ``Path `calories` (-1) is less than…``.
   - O `errorHandler` grava a mensagem e a stack de todo 500. Isso valia desde o N1.1 para o FoodLog e para qualquer modelo.
   - Agora `describeErrorForLog` e o novo `safeStackForLog` trocam a mensagem pelos caminhos dos campos (`validation failed at: items.0.name`).
   - O teste usa um erro **real** do Mongoose e confere que o texto cru traz o valor e o log não.
2. **Teto de kcal/macros e corte do nome:** decisões 2.3 e 2.4. Sem eles, o blend podia cair num 500 permanente.
3. **Mesma conta entrando de novo não reenviava a fila:** seção 8.1.
4. **Abrir o app sem internet gastava as 3 tentativas da fila:** seção 8.2. O envio de arranque roda mesmo offline, então o blend saía da fila só com o toast.
5. **Gatilho de envio descartado** durante um envio em andamento: seção 8.1.
6. **`localId` repetido no mesmo milissegundo:** decisão 2.9.
7. **Guarda de logs:** o `logSafety.utils.test.ts` agora cobre `blendLog.controller.ts`, `blendFoodLog.service.ts`, `nutrition.jobs.ts`, `transaction.utils.ts` e `BlendLog.ts`, e recusa também `recipeName`, `blend`, `blendLogId`, `portionFraction` e `mealSlot` nos campos do log.

### 9.2 Encontrados e não resolvidos (decidir)

Em ordem de prioridade.

1. ✅ **Resolvido no CP-N1.2a** ([cp-n1-2a-refeicao-blend-favorito-fila.md](cp-n1-2a-refeicao-blend-favorito-fila.md)): o app manda `mealSlot` calculado na hora em que o blend terminou, online e pela fila. O texto abaixo é o registro original.
   **A refeição de um blend enviado pela fila sai da hora do envio, não da hora em que o blend foi feito.**
   - A decisão 1 diz "pela hora local em que foi feito". O prompt manda o servidor calcular por "agora".
   - Exemplo: um blend feito às 08:00 sem internet e enviado às 13:00 vai para `lunch`.
   - O dia (`localDate`) já sai certo, porque vem do fim do blend.
   - **Correção barata:** o app manda também a hora local do fim do blend (ou o próprio `mealSlot`) e o servidor usa esse valor quando vier. Não fiz porque muda o contrato do POST.
2. **XP, streak e o `/blend-logs/today` ainda usam o `createdAt` (hora do envio) e os macros cheios.**
   - Um blend feito às 23:50 e enviado às 00:10 aparece no diário de ontem (`localDate`), mas conta para a meta, o streak e a lista de hoje.
   - Com `portionFraction` diferente de 1 (bloco 2), o XP de meta vai somar a receita inteira.
   - **Fica para o CP-N1.4**, que passa os efeitos para o FoodLog.
3. ✅ **Resolvido no CP-N1.2a:** a fila guarda e envia o `fromFavoriteId`. A regra da missão de favorito **não mudou**; só o dado passou a chegar ao servidor. O texto abaixo é o registro original.
   **Blend que vem de favorito, enviado pela fila, perde o `fromFavoriteId`.**
   - O `toCreateBlendLogInput` da fila nunca mandou esse campo, então a missão `makeBlendFromFavorite` não conta para blends offline. Online conta.
   - Não mudei porque altera efeito de missão (N1.4). A correção é uma linha.
4. **Apagar × fila do aparelho:** é o caso 9.3 do N1.1, agora também para blend.
   - Se o app ganhar "apagar blend" (bloco 2), apagar um blend que ainda tem envio pendente na fila (resposta perdida) faz o reenvio recriá-lo: o id já não existe no servidor.
   - A tela de apagar precisa tirar o item da fila pelo `clientRequestId`.
5. **O teto é "macio".** A contagem não trava a coleção: dois envios ao mesmo tempo no 100º registro podem gravar os dois. Serve para segurar volume, não como cota exata.
6. **`clientRequestId` compartilhado entre manual e blend.**
   - O índice do FoodLog é por `(userId, clientRequestId)`.
   - Se um bug no app reusar o id de um registro manual num blend, a transação do blend falha com chave duplicada sem blend correspondente, e o resultado é 500.
   - Só acontece com bug do app (UUIDs independentes). Não tratei.
7. **Primeira execução do job depois do deploy:** cria o registro do diário para os blends das **48 h anteriores** ao deploy, gravados pelo código antigo, no dia do `createdAt` e com a refeição `'other'`. O "hoje" do `/nutrition/day` fica completo, mas é um pedaço da migração do N1.5 acontecendo antes.
8. **Índice em produção:**
   - o `(userId, clientRequestId)` do `blend_logs` é criado pelo `autoIndex` ao subir;
   - é parcial e nenhum blend antigo tem o campo, então nasce sem conflito;
   - vale conferir no Atlas depois do deploy, como os do N1.1;
   - sem ele, o reenvio protegido pela checagem prévia ainda funciona, mas a corrida não.
9. **Rate limit:** já registrado no N1.1 (9.2). A fila envia em sequência; uma fila muito grande depois do login pode chegar ao limite de 120 por minuto. Um 429 conta como tentativa (5xx/outros).

## 10. O que fica para N1.3–N1.5

- **N1.3:** água e suplementos no dia e um padrão único de água.
- **N1.4:**
  - XP, streak, missões e relatório derivados do FoodLog, por `localDate` e com a parte bebida;
  - apagar um blend passa a devolver XP, streak e blendCount (decisão 2);
  - item 9.2.2 (o 9.2.3 foi resolvido no CP-N1.2a).
- **N1.5:** migração dos blends antigos com `ensureFoodLogForBlend`, já idempotente e testada.
- **Bloco 2:**
  - tela "Quanto você bebeu?", que manda `portionFraction`; a API e o modelo já aceitam;
  - apagar blend no app (item 9.2.4).
  - A hora do blend no POST (item 9.2.1) foi resolvida no CP-N1.2a.

## 11. Testes novos

- **Shared (`schemas/blendLog.test.ts`):** seção 3.
- **API (`controllers/blendLog.diary.cpN12.test.ts`):** Express real e `errorHandler`; banco em memória com **transação que desfaz de verdade**; XP e missões simulados para contar chamadas.
  - **Gravação:**
    - cria os dois na transação, com as chaves da resposta iguais às de antes;
    - meta do dia gravada;
    - falha forçada no FoodLog → 500 e nenhum BlendLog;
    - `/nutrition/day` soma o blend com o manual;
    - corte do nome e `"Blend"`.
  - **Idempotência:**
    - 2× o mesmo id → 1 blend, 1 registro, `200` no mesmo formato, efeitos uma vez;
    - id em maiúsculas;
    - corrida com chave duplicada → `200` sem efeitos;
    - reenvio fora da janela e com o dia cheio → `200`;
    - outra pessoa com o mesmo id não colide.
  - **Porção, refeição e build antigo:**
    - 0,5 → metade com `roundNutrient` e BlendLog cheio;
    - build antigo: id do servidor, hoje, porção 1, log `blend/missing-client-id` e sem proteção contra duplicar;
    - janela → 400;
    - retroativo → `other`;
    - refeição pela hora em SP e Auckland;
    - conta em Auckland;
    - valores acima do teto → 400.
  - **Teto:**
    - blend: o 100º aceito, o 101º → 409;
    - manual: o 100º aceito, o 101º → 409, com o blend contando;
    - o teto é por dia e por pessoa;
    - PATCH para um dia cheio → 409.
  - **Apagar:**
    - pelos dois caminhos, com os efeitos intactos;
    - de outra pessoa → 404 e nada some;
    - id inválido → 404;
    - PATCH em blend → 409;
    - a rota exige token.
  - **Conciliação:**
    - cria o que falta (dia do `createdAt` em SP perto da meia-noite) e não duplica;
    - blend com dia e porção;
    - job: janela de 48 h, conta inexistente conta como falha, contagens no log e segunda execução sem criar nada;
    - horário do job.
  - **Logs:** nada de nome da receita, macros ou id do usuário em criação, reenvio, validação, teto, falha forçada **com o `ValidationError` real do Mongoose** e apagar.
- **API (testes alterados):**
  - `foodLog.nutrition.cpN11.test.ts`: o caso "DELETE de registro blend → 409" virou "PATCH de blend → 409; DELETE de `photo_ai` → 409";
  - `logSafety.utils.test.ts`: erro real do Mongoose, a stack e os arquivos novos no guarda;
  - `nutritionTestFakes.ts`: BlendLog, transação, `countDocuments`, `exists`, `deleteMany`, índice de `blendLogId`, e comparação de data e número pelo valor.
  - Antes, um filtro `{ createdAt: Date }` casava com tudo no banco de mentira.
- **Exclusão de conta:** o `user.deleteAccount.test.ts` continua passando. `BlendLog` e `FoodLog` já estavam na transação de exclusão.
- **App:**
  - **`utils/pendingBlends.cpN12.test.ts` (17 testes):**
    - UUID v4 (formato, unicidade, bits);
    - item novo com os campos;
    - item antigo ganha os campos uma vez e é regravado, inclusive o guardado no logout;
    - restauração só da própria conta;
    - reenvio com o mesmo id e dia;
    - `200` sai da fila;
    - `409` e o 400 de janela saem e avisam com a mensagem;
    - sem rede não gasta tentativa;
    - `5xx` mantém as 3 tentativas e o "Tentar de novo" mantém o id;
    - sem conta não envia;
    - gatilho durante um envio;
    - envio online com os campos;
    - status HTTP no erro.
  - **`hooks/useNetworkStatus.cpN12.test.tsx` (3 testes):**
    - a mesma conta volta → envia, e outra conta não;
    - a mesma conta sai e entra direto → envia (falha sem a correção);
    - sem conta não envia.

## 12. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared + api + mobile) | limpo (saída 0) |
| `pnpm lint` (3 workspaces) | limpo (saída 0). Na 1ª rodada, 8 erros `require-await` no teste novo do hook; corrigidos, e o lint rodou de novo nos 3 |
| `pnpm test` — shared | 150/150 (eram 118) |
| `pnpm test` — API | 1866/1866 (~8,5 s) |
| `pnpm test` — mobile | 1425/1425 (101 suítes; eram 1405 em 99) |

- O teste do hook foi conferido contra o código antigo: com o `useNetworkStatus.ts` do commit base, o caso "mesma conta sai e entra direto" **falha**; com a correção, passa.

## 13. Arquivos

**Novos**
- `packages/shared/src/schemas/blendLog.test.ts`
- `apps/api/src/services/blendFoodLog.service.ts`
- `apps/api/src/jobs/nutrition.jobs.ts`
- `apps/api/src/utils/transaction.utils.ts`
- `apps/api/src/controllers/blendLog.diary.cpN12.test.ts`
- `apps/mobile/src/utils/clientRequestId.utils.ts`
- `apps/mobile/src/utils/pendingBlends.cpN12.test.ts`
- `apps/mobile/src/hooks/useNetworkStatus.cpN12.test.tsx`

**Alterados**
- **shared:**
  - `calorieCounter.ts`;
  - `schemas/nutrition.ts`;
  - `schemas/blendLog.ts`.
- **API:**
  - `models/BlendLog.ts`;
  - `controllers/blendLog.controller.ts`;
  - `routes/blendLogs.ts`;
  - `services/foodLog.service.ts`;
  - `controllers/foodLog.controller.ts`;
  - `routes/foodLogs.ts`;
  - `utils/logger.ts` (eventos `blend/missing-client-id` e `nutrition/blend-reconcile`);
  - `utils/logSafety.utils.ts`;
  - `middlewares/errorHandler.ts`;
  - `index.ts`;
  - testes: `foodLog.nutrition.cpN11`, `logSafety.utils` e `nutritionTestFakes`.
- **App:**
  - `utils/pendingBlends.utils.ts`;
  - `utils/reconnectSync.utils.ts`;
  - `services/blendLog.service.ts`;
  - `screens/BlendScreen.tsx`;
  - `hooks/useNetworkStatus.ts`;
  - `locales/en.json` e `locales/pt-BR.json`.
