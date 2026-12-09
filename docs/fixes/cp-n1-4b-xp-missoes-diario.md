# CP-N1.4b — XP e missões a partir do diário

**Data:** 08/12/2026 · **Base:** 48bd216 (CP-N1.4a) · **Sem commit**

## 1. Resumo

- **Metas do dia num lugar só.** `services/dayGoals.service.ts` → `syncDayGoals({ user, localDate, now, eligible })`.
  - Chamado pelo `onDayChanged` para cada dia alterado, no ponto de extensão que o N1.4a deixou.
  - Confere proteína, calorias, água e suplementos pelo dia inteiro.
  - Dá XP quando a meta bate e tira quando deixa de bater.
- **XP derivado.** `revokeXP` novo no `xp.service`. O XP de meta e o do blend saem quando deixam de valer.
- **XP do blend ligado ao blend.** A chave é `YYYY-MM-DD_blend_<blendLogId>`. Apagar o blend tira o XP dele. Blend antigo mantém o XP.
- **Missões de meta pelo estado do dia.** Só hoje e só com registro elegível. Missão concluída não volta atrás.
- **Blend offline pela hora em que terminou.** O app manda `completedAt`. O servidor aceita essa hora só se ela estiver nas últimas 36 h (com até 5 min de folga no futuro).
- **Mesmos formatos de resposta.** Mesmos valores de XP (`XP_EVENTS`). Sem teto de XP, sem missão nova, sem biblioteca nova.

## 2. Decisões

### Decidida pelo Gabriel durante o CP (08/12)

**Contradição no prompt: registro atrasado e o XP que deixou de valer.**

- A decisão 3 diz que um registro atrasado "não dá nem tira XP".
- A Tarefa 2 diz para tirar o XP "sempre" que a meta deixa de bater.
- **Decisão:** para XP e missões, as metas somam **só registros elegíveis** (`nutrition.getEligibleDayTotals`).
  - Um registro atrasado não dá nem tira XP: nem quando é gravado, nem quando outro registro do dia é apagado depois.
  - O diário (`getDay`, `/nutrition/day`) continua mostrando e somando todos os registros.

### Decididas por mim (fora do texto do prompt, para evitar problemas futuros)

| # | O quê | Por quê |
|---|---|---|
| a | **`leveledUp`/`newLevel` na resposta só para nível novo** (acima de `lastLevelUp`). Voltar a um nível já alcançado responde `leveledUp: false`. | O prompt proíbe repetir a notificação. Sem esta mudança, o app repetiria a **celebração local** a cada "apagar e registrar de novo". Antes do N1.4b o XP só subia, então o comportamento antigo não muda. |
| b | **PATCH só dá XP se a edição é feita a tempo:** o registro precisa ser elegível e a edição precisa cair hoje, ou ontem até as 12:00. Ainda pode tirar XP. | O `streakEligible` de um registro antigo fica `true` para sempre. Sem esta regra, editar um registro de 20 dias atrás daria XP de meta àquele dia (até 30 dias para trás). |
| c | **Chave do XPLog aceita até dois sufixos** (regex do model e checagem no `awardXP`). Formato inválido → `RangeError`. | Sem isso, `YYYY-MM-DD_blend_<id>` falharia na validação do schema. |
| d | **Falha nas metas não derruba o streak.** O `syncDayGoals` tem um `try` próprio dentro do `onDayChanged`, que loga só `background/task-failed`. | O streak já gravado continua na resposta. O XP do blend é dado à parte e também continua. |
| e | **Missões de meta:** uma leitura do `DailyMission` de hoje. `updateMissionProgress` só é chamado para missões abertas. As chamadas são aguardadas. | Evita até 8 leituras por registro quando a missão já foi concluída. Também segue o motivo do `makeBlend` aguardado: o app recarrega as missões assim que recebe a resposta. |
| f | **Suplemento, 2ª dose (resposta 200):** agora pode dar XP e concluir a missão. A resposta continua `{ log, xpAwarded }`. | **Bug antigo corrigido.** Antes, quem tinha um suplemento de 2 doses nunca ganhava o XP de suplementos: completar o stack nessa rota sempre respondia `xpAwarded: 0`. |
| g | **Valores de 36 h e 5 min no shared** (`BLEND_COMPLETED_AT_MAX_*`, dentro de `DATE_RULES`) e a regra pura `resolveBlendEligibilityInstant`. | Uma fonte só, testada. O guarda de limites do shared cobre. |
| h | **Guarda novo** (`streak.guard.test.ts`): só o `dayGoals` chama `awardXP`/`revokeXP` com tipo de meta ou `blend`. Nenhum controller volta a usar `getMidnightUTC` ou `awardDailyBlendGoalXP`. | Impede que um controller volte a dar XP de meta fora das regras. |

## 3. Quando cada XP é dado e tirado

| XP | Valor | Dá quando | Tira quando | Chave do XPLog |
|---|---|---|---|---|
| `proteinGoal` | 8 | proteína elegível do dia ≥ meta do dia, **e** o registro que disparou é elegível | a meta do dia deixa de bater em qualquer reavaliação (inclusive ao apagar) | `YYYY-MM-DD` (dia da meta) |
| `calorieGoal` | 5 | calorias elegíveis na faixa do goal **do dia** (WeightLoss: 90–100%; outros: ≥ meta), e registro elegível | sai da faixa (ex.: WeightLoss passou de 100%) | `YYYY-MM-DD` |
| `hydrationGoal` | 5 | água elegível do dia ≥ meta de água do dia, e registro elegível | fica abaixo da meta (hoje só com mudança de meta ou apagar, quando existir) | `YYYY-MM-DD` |
| `supplementGoal` | 5 | **só hoje:** todos os suplementos ativos com a dose do dia (check, inclusive a 2ª dose) | uncheck, ou remoção do stack que desfaz o "completo" | `YYYY-MM-DD` |
| `blend` (novo) | 10 | blend **novo e elegível** (`POST /blend-logs` 201) | `DELETE /blend-logs/:id` ou `DELETE /food-logs/:id` do blend | `YYYY-MM-DD_blend_<blendLogId>` (dia do blend) |
| `blend` (antigo) | 10 | — (criado antes do N1.4b) | **nunca** (decisão 2) | `YYYY-MM-DD_<aleatório>` |
| missões, Pulse AI, Pantry, favorito | — | como antes | nunca | como antes |

- **Elegível** é o mesmo critério do streak (N1.4a): registro de hoje, ou de ontem gravado até as 12:00. O blend usa `completedAt` (seção 5).
- **Reenvio (200)** não passa pelo ponto único: não dá XP nem missão.
- **Metas de outro dia:** dá XP no dia do registro (ex.: ontem até as 12:00). Missão só para hoje.
- **Nível:** desce quando o XP sai, sem notificação. `lastLevelUp` não desce, então subir de novo a um nível já avisado não gera push nem celebração (item **a**).
- **`xpAwarded` nas respostas** é o XP ganho nesta ação: blend + metas no blend; meta de água; meta de suplementos. Sem o XP de missão, como antes.

### Quem dispara e com que `eligibleLocalDate`

| Rota / origem | Pode dar XP de meta? | Pode tirar? |
|---|---|---|
| `POST /food-logs` (novo) | se elegível | sim |
| `PATCH /food-logs/:id` | dia novo: se elegível **e** a tempo (item **b**) · dia antigo: não | sim, nos dois dias |
| `DELETE /food-logs/:id` | não | sim (+ XP do blend, se for blend) |
| `POST /blend-logs` (novo) | se elegível (por `completedAt`) | sim |
| `DELETE /blend-logs/:id` | não | sim (+ XP do blend) |
| `POST /hydration-logs` (novo) | se elegível | sim |
| check de suplemento (201 e 200) | sim (sempre hoje) | sim |
| uncheck / remover do stack | não | sim |
| conciliação `ensureFoodLogForBlend` | pela elegibilidade gravada no FoodLog conciliado | sim |

## 4. Arquivos

- **`apps/api/src/services/xp.service.ts`**
  - `revokeXP` (`:237`): `findOneAndDelete` atômico e um pipeline que trava o total em 0.
  - `awardXP` aceita `{ logDate }` (`:94`).
  - `leveledUp` só para nível novo (`:216`).
- **`apps/api/src/services/dayGoals.service.ts`** (novo):
  - `syncDayGoals` (`:165`);
  - `isSupplementStackComplete` (`:116`), com a regra do stack que saiu do controller;
  - `awardBlendXP` (`:225`) e `revokeBlendXPSafely` (`:233`).
- **`apps/api/src/services/nutrition.service.ts`**
  - `getEligibleDayTotals` (`:140`): as mesmas metas e regras do `getDay`, só com registros elegíveis.
- **`apps/api/src/services/dayEffects.service.ts`**
  - `DayChange.eligibleLocalDate` é novo.
  - O resultado passa a ter `goals`.
  - As metas são conferidas em `syncGoalsSafely` (`:197`).
- **`apps/api/src/controllers/blendLog.controller.ts`**
  - Saíram `awardDailyBlendGoalXP`, `DAILY_BLEND_GOAL_XP_AMOUNTS` e `getMidnightUTC`.
  - A elegibilidade vem do `completedAt` (`:336`).
  - XP do blend (`:391`). O DELETE tira o XP (`:483`).
  - `makeBlend` e `makeBlendFromFavorite` só rodam para blend elegível.
- **`foodLog.controller.ts` / `foodLog.service.ts`**
  - `eligibleLocalDate` no POST e no PATCH.
  - O DELETE do blend tira o XP dele.
  - O PATCH devolve o `streakEligible` gravado.
- **`hydration.controller.ts` e `supplementStack.controller.ts`**
  - Saíram as conferências de meta próprias. A resposta usa o resultado das metas.
- **`blendFoodLog.service.ts`**
  - `deleteBlendLogForUser` devolve `{ localDates, blendLocalDate }`.
  - A conciliação passa a elegibilidade.
- **`models/XPLog.ts`:** regex da chave (item **c**).
- **Shared:**
  - `createBlendLogSchema.completedAt` (ISO 8601 com fuso);
  - `resolveBlendEligibilityInstant` (`dates/streak.ts`);
  - `BLEND_COMPLETED_AT_MAX_AGE_HOURS` e `BLEND_COMPLETED_AT_MAX_FUTURE_MINUTES` (`planLimits.ts`, dentro de `DATE_RULES`).
- **App:**
  - `createBlendSubmissionIds` gera `completedAt`.
  - `BlendScreen` manda o campo.
  - A fila guarda o campo. Item antigo recebe o `queuedAt` uma vez, na leitura.
  - `toCreateBlendLogInput` leva o campo no envio e no "Tentar de novo".

## 5. Hora do fim do blend (`completedAt`)

- O app gera o campo no `handleComplete`, junto com `clientRequestId`, `localDate` e `mealSlot`.
- O mesmo valor vai no envio online, na fila e no "Tentar de novo".
- **Item antigo da fila sem o campo** (ou com valor ilegível) recebe o `queuedAt`, uma vez, e o item é regravado.
- **Servidor** (só no `POST /blend-logs`):
  - `completedAt` entre agora − 36 h e agora + 5 min → elegibilidade calculada com ele;
  - fora disso, ou ausente → agora.
- O `streakEligible` gravado no BlendLog e no FoodLog do blend reflete isso. Streak, metas e missões usam esse valor.
- **Registro manual, água e suplemento** não aceitam o campo: o schema descarta e o teste confere.

## 6. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, API, mobile) | limpo |
| `pnpm lint` (3 workspaces) | limpo |
| Suíte do shared | 211/211 |
| Suíte da API | 1967/1967 |
| Suíte do mobile (Jest) | 1444/1444 (102 suítes) |

### Testes novos

- **`apps/api/src/services/xp.revoke.cpN14b.test.ts`** (9 testes):
  - tirar devolve o total certo; tirar duas vezes, ou ao mesmo tempo, não tira em dobro;
  - sem XPLog, não faz nada; o total nunca fica negativo;
  - o nível desce sem notificação; subir de novo não gera push nem `leveledUp`;
  - chave explícita idempotente; chave do blend aceita e formato inválido recusado; sem chave, como antes; o schema aceita as chaves novas.
- **`apps/api/src/services/dayGoals.cpN14b.test.ts`** (27 testes, HTTP real e XP de verdade):
  - proteína só com comida manual dá XP e missão, uma vez;
  - blend com porção 0,5 não bate a meta (o inteiro bate: 18 XP);
  - apagar faz o XP e o nível caírem; a missão continua concluída; sem nova notificação;
  - WeightLoss 90–100% com o goal **do dia**, e o XP sai ao passar de 100%; "Pulei" não soma;
  - registro atrasado não dá XP nem missão;
  - ontem até as 12:00 dá XP de ontem, sem missão;
  - registro atrasado não tira XP, mas apagar o registro elegível tira;
  - WeightLoss com registro atrasado não tira;
  - PATCH de registro antigo não dá XP; PATCH de hoje dá; PATCH que muda o dia tira o XP do dia antigo;
  - XP do blend: dado; sai pelo DELETE do blend e pelo DELETE do diário; o do blend antigo fica;
  - reenvio de blend e de água sem XP novo; formato da resposta do blend igual;
  - `completedAt`: ontem 23:00 enviado às 13:00 conta (streak e XP); sem o campo, não conta; 3 dias atrás é ignorado; futuro além de 5 min é ignorado; valor inválido dá 400; registro manual ignora o campo;
  - água: XP e missão uma vez, mesmo formato; água de ontem até as 12:00 dá XP de ontem;
  - suplementos: XP e missão uma vez; a 2ª dose (200) conta; o uncheck tira e a missão fica;
  - logs: falha nas metas → 201, streak e XP do blend na resposta, log sem dado; fluxo normal sem dado no log.
- **Shared:**
  - `resolveBlendEligibilityInstant`: limites de 36 h e 5 min, valores ilegíveis, SP e Auckland;
  - schema `completedAt`: aceita Z e ±hh:mm; recusa sem fuso, só data, texto e número;
  - `DATE_RULES`.
- **App** (`pendingBlends.cpN12.test.ts`, bloco CP-N1.4b, 7 testes):
  - fim do blend gera o campo; o envio online e o reenvio mandam o mesmo valor;
  - a fila guarda o valor do fim do blend, não a hora da fila;
  - item antigo e item guardado no logout recebem o `queuedAt`;
  - "Tentar de novo" mantém o valor; valor ilegível vira o `queuedAt`.
- **Guardas:**
  - `streak.guard.test.ts`: XP de meta e de blend só no `dayGoals`;
  - `logSafety.utils.test.ts`: cobre `dayGoals.service`, `xp.service` e `XPLog`.

### Testes antigos ajustados

- Os mocks de `xp.service` em `dayEffects.cpN14a`, `hydration.nutrition.cpN13` e `blendLog.diary.cpN12` ganharam `revokeXP`.
- `dayEffects.cpN14a` compara só os campos do streak (o resultado agora tem `goals`).
- O teto de 100 registros (`blendLog.diary.cpN12`) passou a contar só o XP do blend. Com 99 registros no dia as metas batem, e esse XP agora vem do diário.
- Os fakes em memória (`nutritionTestFakes.ts`) ganharam:
  - XPLog e DailyMission;
  - `find` do SupplementLog;
  - `findOneAndUpdate` do User, com pipeline;
  - caminho com ponto e `$exists` no filtro.

## 7. Pontos de atenção (problemas futuros ligados a este contexto)

Nenhum destes foi mexido: todos estão fora do escopo ou pedem decisão.

1. **Trocar o stack de suplementos (`PUT /supplement-stack`) não reconfere a meta.**
   - Exemplo: o stack está completo, a pessoa adiciona um suplemento ativo e o XP de suplementos continua.
   - Sugestão: o PUT chamar `onDayChanged(hoje)` sem `eligibleLocalDate` (só tira).
   - **Decisão de produto.**
2. **Mudar a meta no perfil não reconfere o XP de hoje.**
   - Exemplo: a meta de proteína sobe de 150 para 200 depois do XP. O XP fica até o próximo registro do dia.
   - Mesma sugestão: chamar o ponto único depois de `recordTargetChange`.
3. **Corrida entre um registro e um apagar ao mesmo tempo no mesmo dia.**
   - Um pode ler o dia antes do outro gravar, e o resultado final pode ficar errado até o próximo registro do dia.
   - Raro (duas ações da mesma conta no mesmo instante). O índice único impede XP em dobro.
   - Resolver de vez pede uma "revisão" por dia, como o `streakRevision`.
4. **O XPLog expira em 90 dias (TTL).**
   - Apagar um blend novo com mais de 90 dias não tira o XP dele. Hoje o DELETE não tem limite de idade.
   - Metas não são afetadas: a janela de registro é de 30 dias.
5. **Relatório semanal (N1.4c):**
   - `xpEarned` soma o XPLog pelo `createdAt`. O XP tirado some da soma, mas um relatório já gerado não é refeito.
   - XP de meta de ontem dado hoje antes das 12:00 entra na semana de hoje (segunda-feira de manhã).
6. **Fila offline parada mais de 36 h:** o blend conta como atrasado (sem streak e XP), como decidido. Vale avisar no texto do app quando houver.
7. **Tela de apagar no app (bloco 2):**
   - Hoje o app não apaga blend nem comida.
   - Quando apagar, precisa recarregar o perfil (`userProfile`): o XP e o nível podem cair.
   - Também precisa recarregar as missões.
8. **`makeBlend` com blend de ontem:** um blend elegível de ontem (`completedAt` ou antes das 12:00) conclui a missão `makeBlend` de **hoje**, como pede o prompt ("blend novo e elegível"). Se a intenção é só o blend de hoje, a mudança é uma condição.
9. **Dia do deploy:**
   - O XP de meta dado antes do deploy usa a mesma chave (`YYYY-MM-DD`), então pode ser tirado depois.
   - Esse XP foi calculado pela receita inteira do blend. A primeira reavaliação desse dia pode tirá-lo se a parte bebida não bater a meta.
   - O efeito fica restrito a hoje e ontem.
10. **Resposta 200 do check de suplemento** não leva `leveledUp`/`newLevel` (formato mantido). Se a 2ª dose subir o nível, o app só mostra no próximo perfil.
    - Se quiser a celebração, é preciso acrescentar as duas chaves. Essa mudança é compatível com o app.

## 8. O que fica para o CP-N1.4c

- **Relatório semanal:**
  - `streakBrokenOnDate` e `blendDaysInWeek` ainda usam os dias com blend; trocar para `ActivityDay`;
  - marcar as semanas de `dates` para refazer no `onDayChanged` (ponto de extensão mantido em `dayEffects.service.ts`);
  - decidir se `xpEarned` usa o dia do XP (`logDate`) em vez do `createdAt` (item 5).
- **CP-N1.5:** migração dos blends antigos. Os antigos continuam sem chave de XP ligada e mantêm o XP ao serem apagados (decisão 2).
