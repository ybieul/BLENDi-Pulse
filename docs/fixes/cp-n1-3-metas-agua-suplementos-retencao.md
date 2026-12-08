# CP-N1.3 — Metas numa função única, água no diário, fim dos prazos que apagam histórico e água/suplementos no /nutrition

**Data:** 08/12/2026 · **Base:** 2a63b19 (CP-N1.2a) · **Sem commit**

## 1. Resumo

- **Uma meta só.** Toda resposta que devolve meta passa por `resolveDailyTargets` (shared):
  - gordura ausente = 30% das kcal ÷ 9;
  - carbo ausente = o que sobra das kcal, nunca negativo;
  - água ausente = `DEFAULT_DAILY_HYDRATION_TARGET_ML` (2500).
  - Acabaram o carbo 200 inventado e o 2500 espalhado. O `/nutrition` não devolve mais `carbs: null`.
- **Água no diário.** `HydrationLog` ganha `localDate` e `clientRequestId`.
  - Reenvio com o mesmo id → `200` com o registro existente, sem XP nem missão de novo.
  - `/today` e `/history` somam pelo `localDate` gravado.
- **Fim dos prazos.** Água, suplementos e relatório semanal não expiram mais. XP, missões e conversas (90 d) e notificações (3 d) continuam como estavam.
- **`/nutrition`** traz água (total, meta, quanto falta, meta batida) e suplementos (tomados × planejados), no dia e no histórico.
- **3 scripts** corrigem os dados existentes: dry-run por padrão, idempotentes e testados.
- **Sem biblioteca nova, sem mudança de tela.** O único efeito visível é o carbo de quem não tinha meta salva deixar de ser 200.

## 2. Desvio do prompt: a 9ª fonte do carbo 200 (decisão do Gabriel, 08/12)

- **Achado:** além dos 8 `?? 200`, o schema do User tinha `dailyCarbTarget: { default: 200 }`.
  - Os 3 caminhos de criação de conta (e-mail, Google e Apple) não mandavam carbo, então **toda conta nova gravava 200 no banco**.
  - A meta do dia (DailyTarget) também nascia com 200.
  - Um backfill só de "contas sem carbo" quase não acharia ninguém.
- **Decisão (opção recomendada):**
  1. Tirar o default e gravar o carbo na criação pela função única (`getAccountCreationMacroTargets`).
  2. O script também corrige carbo = 200 em contas que **nunca fizeram o onboarding do corpo** (`hasRealBodyProfile ≠ true`). Isso só acontece com `--include-default-200` e é contado à parte.
  3. Contas que fizeram o onboarding não são tocadas: o 200 pode ter sido escolha da pessoa.

## 3. Tarefa 1 — Função única de metas

**Shared:** `utils/dailyTargets.utils.ts` (exportado)

- `DEFAULT_DAILY_HYDRATION_TARGET_ML`;
- `deriveFatTarget`;
- `deriveCarbTarget`, dentro de `DAILY_CARB_TARGET_MIN/MAX`, sem `-0`;
- `resolveDailyTargets`, que devolve as flags `derived`. A gordura é resolvida antes, e o carbo usa a gordura final, salva ou derivada.

### Pontos trocados para `resolveDailyTargets` / constante

| Arquivo | O que era | Agora |
|---|---|---|
| `utils/userProfile.utils.ts` (GET /users/me, Google exchange) | `?? 200`, fallback de gordura, `DEFAULT_DAILY_HYDRATION_TARGET` local | `resolveDailyTargets(user)` |
| `controllers/auth.controller.ts` (register e login) | `?? 200` ×2 | idem; register grava carbo e gordura |
| `controllers/purchase.controller.ts` | `?? 200`, `2500` local | idem |
| `controllers/user.controller.ts` (PATCH /users/me) | `?? 200`, constante de água | idem |
| `controllers/pantryScanner.controller.ts` | `?? 200` | idem; **select ganhou `dailyFatTarget`** |
| `controllers/apple.controller.ts` | `?? 200` | idem; criação grava carbo e gordura |
| `controllers/pulseAi.controller.ts` | `?? 200` | idem; **select ganhou `dailyFatTarget`** |
| `controllers/google.controller.ts` (criação) | só gordura | carbo e gordura (`getAccountCreationMacroTargets`) |
| `controllers/hydration.controller.ts` | `DEFAULT_HYDRATION_GOAL_ML = 2500` | constante do shared |
| `jobs/notifications.jobs.ts` | `2500` local | constante do shared |
| `models/User.ts` | carbo `default: 200`; água `default: 2500`, 500/8000 soltos | sem default de carbo; água com a constante e os limites do shared |
| `services/dailyTarget.service.ts` (`snapshotFromUser`) | carbo `null` | `resolveDailyTargets` |
| `utils/macroCalculation.utils.ts` (`calculateFatTargetFromCalories`) | fórmula própria | chama `deriveFatTarget` |
| App: Home, Track, NutritionGoals, History, WeeklyReport | `2500` | `DEFAULT_DAILY_HYDRATION_TARGET_ML` |

- **Respostas do shared:** `nutritionTargetsSchema.carbs` e `nutritionRemainingSchema.carbs` passam a `number`.
- **Dias gravados antes, com carbo `null`:** recebem o carbo derivado **das metas daquele dia** na leitura. O documento não é reescrito.
- **Home `?? 0` no anel de carbo: ficou.**
  - É o "ainda carregando" dos três anéis (proteína e calorias usam o mesmo).
  - Não é uma meta inventada: com o perfil carregado, o valor vem sempre do servidor.
  - Tirar exigiria mudar o componente, o que está fora do escopo de telas. O guarda proíbe qualquer padrão de carbo diferente de 0.
- **Teste-guarda:** `packages/shared/src/dailyTargets.guard.test.ts`.
  - Varre `apps/api/src`, `apps/api/scripts` e `apps/mobile/src`, sem comentários.
  - Proíbe padrão numérico de meta de carbo, default numérico de carbo ou água no schema, `?? 2500` e constante de água com 2500.
  - Exige a função única nos 12 arquivos da tabela.
- **Guarda antigo (CP-C2a, `planLimits.test.ts`):** o controller de água agora tem de usar `createHydrationLogSchema`, que tem o default `QUICK_WATER_GLASS_ML`.

## 4. Tarefa 2 — Água no diário

- **Shared:** `schemas/hydration.ts`, com `createHydrationLogSchema`:
  - `amountMl`: inteiro de 1 a 5000, a faixa de antes (`HYDRATION_LOG_AMOUNT_MAX_ML`, movida do controller). Ausente ou `null` = copo de 250. Erro sempre com `errors.validation.integer`;
  - `clientRequestId?`: UUID, sai em minúsculas;
  - `localDate?`: `localDateSchema`.
- **Modelo:** ganha `localDate` e `clientRequestId`, mais dois índices:
  - `(userId, localDate)`;
  - único **parcial** `(userId, clientRequestId)`, só quando o id é texto. O build antigo grava sem id.
- **POST** (lógica em `services/hydration.service.ts`):
  - **Mesmo id já gravado → `200` com o registro existente.** Vale mesmo que a janela tenha fechado (resposta perdida antes da meia-noite).
  - **Dois envios iguais ao mesmo tempo:** o índice único segura; quem perde responde `200` com o registro do outro.
  - **`localDate` enviado:** passa por `isWithinBackdateWindow` no fuso da conta. Ausente → hoje no fuso da conta.
  - **Código do erro: reaproveitei `foodLog/date-out-of-window`.** É a mesma regra do diário, e o app já tem a tradução (`errors.foodlog_date_out_of_window`, en e pt-BR). Um código novo apareceria como chave crua na tela até ganhar tradução.
  - **Efeitos (XP e missão de água):** só quando gravou agora **e** o registro é de hoje. Reenvio não repete. Água de um dia passado não mexe na meta de hoje (antes não havia data retroativa).
  - **Primeiro registro do dia grava a meta do dia** (`ensureDailyTargetSafely`), como o FoodLog. Assim, a meta de água do dia não muda depois.
  - **Resposta e formato:** os de antes. `totalMl` é o de hoje.
- **GET `/today` e `/history`:** pelo `localDate` gravado, sem `$dateToString` nem conta de fuso.
  - O histórico usa a parte de data de `from`/`to`, os mesmos dias de antes.
  - Formato igual.
- **App:**
  - `logWater(amountMl, ids = createHydrationSubmissionIds())` manda `clientRequestId` (gerador do N1.2) e `localDate` (hoje no fuso do aparelho; fuso ilegível → UTC).
  - Um par novo por toque. O interceptor de 401 reenvia o mesmo corpo, logo o mesmo par.

## 5. Tarefa 3 — Fim dos prazos

- Saíram o índice TTL e a constante de `HydrationLog`, `SupplementLog` e `WeeklyReport`.
- `XPLog`, `DailyMission`, `Conversation` e `NotificationLog` não mudaram.
- **Teste-guarda:** `models/historyRetention.cpN13.test.ts`.
  - Os 3 modelos sem `expireAfterSeconds`.
  - XP, missões e conversas com 7 776 000 s; notificações com 259 200 s.
  - Os índices novos da água.

## 6. Tarefa 4 — Água e suplementos no /nutrition

- **`getDay`:**
  - `hydration: { totalMl, targetMl, remainingMl, goalHit }`, com a meta do dia;
  - `supplements: { taken, planned }`:
    - `taken` = soma de `consumedCount` pelo `logDate` (registro antigo sem o campo conta 1);
    - `planned` = soma das doses por dia do stack **ativo hoje**.
- **`getHistory`:** por dia, `hydrationTotalMl` e `supplementsTaken`. O resumo ganha `hydration: { loggedDays, totalMl, averageDailyMl }`.
  - A média é por dia com água; `null` sem nenhum.
  - **Uma** consulta agregada por coleção para o intervalo inteiro (o teste confere).

### Exemplo (dados falsos)

`GET /nutrition/day?date=2026-12-08`:

```json
{
  "success": true,
  "data": {
    "localDate": "2026-12-08",
    "logs": [],
    "totals": { "calories": 1240, "protein": 92.5, "carbs": 118, "fat": 41.2 },
    "targets": {
      "localDate": "2026-12-08",
      "calories": 2000, "protein": 150, "carbs": 199, "fat": 67,
      "hydrationMl": 2500, "goal": "Muscle",
      "source": "user_profile", "resolution": "day"
    },
    "remaining": { "calories": 760, "protein": 57.5, "carbs": 81, "fat": 25.8 },
    "calorieGoal": { "hit": false, "range": { "min": 2000 } },
    "hydration": { "totalMl": 1750, "targetMl": 2500, "remainingMl": 750, "goalHit": false },
    "supplements": { "taken": 3, "planned": 4 }
  }
}
```

(`logs` vazio aqui só para encurtar.)

## 7. Scripts — comandos, ordem e o que conferir

Rodar na pasta `apps/api`.

- **Banco:** lêem `MONGODB_URI` do `.env` dessa pasta, o mesmo banco da API, sem `dbName` fixo.
- **Saída:** nunca imprimem variável de ambiente, id, e-mail, meta nem quantidade de água; só contagens e nomes de índice.
- **Sem `--apply`:** nada é gravado.
- **Não rodei nenhum deles contra banco real.**

### Ordem

1. **Deploy da API.** Espere a instância antiga sair do ar.
2. **`backfill-macro-targets`**
   ```bash
   npx tsx scripts/backfill-macro-targets.ts --include-default-200             # dry-run
   npx tsx scripts/backfill-macro-targets.ts --apply --include-default-200
   ```
   - Sem `--include-default-200`, só preenche quem não tem carbo e/ou gordura.
   - Relatório: `accountsRead`, `missingCarbs`, `missingFat`, `legacyDefaultCarbs`, `toWrite`, `written`, `dailyTargetsRecorded` e `failures`.
3. **`backfill-hydration-local-date`**
   ```bash
   npx tsx scripts/backfill-hydration-local-date.ts            # dry-run
   npx tsx scripts/backfill-hydration-local-date.ts --apply
   ```
   - Relatório: `logsWithoutLocalDate`, `toWrite`, `written`, `logsUsingUtc`, `accountsWithoutValidTimezone`, `logsWithoutAccount` e `failures`.
4. **`drop-history-ttl-indexes`**
   ```bash
   npx tsx scripts/drop-history-ttl-indexes.ts            # dry-run
   npx tsx scripts/drop-history-ttl-indexes.ts --apply
   ```
   - Relatório: coleção, nome do índice, `expireAfterSeconds` e `dropped`.

### Efeito no histórico (backfill de metas)

- **Contas sem carbo/gordura:**
  - não chama `recordTargetChange`, como pedido;
  - os dias já gravados continuam como estão: os de carbo `null` são derivados na leitura com as metas daquele dia;
  - o perfil, que agora tem os valores gravados, dá o mesmo número.
- **Contas do carbo 200 (`--include-default-200`): aqui chamo `recordTargetChange`.**
  - **É um desvio da regra do prompt.** Sem isso, a meta do dia gravada com 200 (criação da conta) seria levada para frente pelo `getTargetsForDate`. O `/nutrition` mostraria 200 para sempre, enquanto o perfil mostra o valor novo.
  - Só a meta de hoje e as futuras são regravadas. Os dias passados ficam com 200.
  - Essas contas são escritas uma a uma, para só regravar a meta se a escrita entrou.

### O que conferir no Atlas depois

- **`users`:**
  - `{ dailyCarbTarget: { $exists: false } }` → 0;
  - `{ dailyFatTarget: { $exists: false } }` → 0;
  - `{ dailyCarbTarget: 200, hasRealBodyProfile: { $ne: true } }` → perto de 0. Sobra só quem tem carbo derivado de exatamente 200.
- **`hydration_logs`:**
  - `{ localDate: { $exists: false } }` → 0;
  - aba Indexes com `userId_1_localDate_1` e `userId_1_clientRequestId_1` (unique, partial), criados pela API no boot.
- **Aba Indexes:**
  - `hydration_logs`, `supplement_logs` e `weekly_reports` sem nenhum índice com "TTL";
  - `xp_logs`, `daily_missions`, `conversations` e `notification_logs` **ainda com TTL**.
- **Rodar de novo os 3 em dry-run:**
  - `toWrite: 0` nos dois backfills;
  - `indexes: []` no de índices.

### Script antigo `backfill-daily-fat-target.ts`: ficou redundante

- O de metas grava a mesma gordura, com a mesma fórmula via `deriveFatTarget`, e com mais proteção:
  - só escreve se o campo continua ausente;
  - tem dry-run.
- Além disso, o antigo **força `dbName: 'test'`**: grava nesse banco mesmo que a `MONGODB_URI` aponte para outro.
- Recomendo apagar. **Não apaguei.**

## 8. Testes

| Suíte | Arquivo | O que cobre |
|---|---|---|
| shared | `utils/dailyTargets.utils.test.ts` | carbo derivado (inclusive o que daria negativo → 0, sem `-0`), teto, gordura derivada, água padrão, valores salvos intactos (inclusive 0), `null` = ausente, flags |
| shared | `schemas/hydration.test.ts` | build antigo, id em minúsculas, faixa e chave de erro, id/data inválidos |
| shared | `schemas/nutrition.test.ts` | carbo `null` recusado; água e suplementos obrigatórios |
| shared | `dailyTargets.guard.test.ts` | guarda da Tarefa 1 (e prova que pega os padrões de antes) |
| API | `controllers/hydration.nutrition.cpN13.test.ts` (17) | mesma meta no perfil, `/nutrition/day`, `/targets` e `/hydration-logs/today`; meta antiga com carbo `null`; reenvio (até em maiúsculas) → 1 registro e 200 sem XP; corrida; build antigo → hoje; fora da janela → 400; água retroativa sem efeitos; meta do dia gravada; SP × Auckland no mesmo instante; validação; nenhuma quantidade nos logs; `/today` e `/history` pelo `localDate`; `/nutrition/day` e `/history` com água e suplementos (1 consulta por coleção) |
| API | `services/historyMaintenance.cpN13.test.ts` (12) | os 3 scripts com banco em memória: dry-run não grava; apply grava; 2ª execução não muda nada; contagens; só os TTL das 3 coleções (achados pelo `expireAfterSeconds`, inclusive com nome fora do padrão); coleção inexistente; argumentos |
| API | `models/historyRetention.cpN13.test.ts` | guarda da Tarefa 3 e índices da água |
| API | `auth.controller.weightLoss.test.ts` (+1) | o cadastro grava e devolve o carbo de `resolveDailyTargets` |
| API | `user.deleteAccount.test.ts` (sem mudança) | a exclusão de conta continua apagando `HydrationLog`, `SupplementLog` e `WeeklyReport` |
| app | `services/hydration.service.cpN13.test.ts` (4) | id novo por toque, dia do aparelho, mesmo par no reenvio, erro de janela traduzido, fuso ilegível → UTC |

- **"As 8 respostas":** são testadas pelo comportamento o perfil, o cadastro e o `/nutrition`.
- As outras 6 (login, Apple, compra, PATCH, Pantry, Pulse AI) não têm função exportada nem rota testável sem montar o fluxo inteiro.
- Elas ficam presas pelo guarda: chamam a mesma `resolveDailyTargets`, então o valor é o mesmo por construção.

## 9. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared + api + mobile) | limpo (saída 0) |
| `pnpm lint` (3 workspaces) | limpo (saída 0) |
| typecheck dos 3 scripts (fora do `include` do tsconfig da API) | limpo |
| `pnpm test` — shared | 168/168 (eram 151) |
| `pnpm test` — API | 1904/1904 (eram 1871) |
| `pnpm test` — mobile | 1437/1437 (102 suítes; eram 1433) |

## 10. Problemas relacionados (análise pedida além do escopo)

### Corrigidos aqui

1. **Default 200 do schema** (seção 2).
2. **Pantry e Pulse AI não liam a gordura salva.** O carbo derivado ali sairia diferente do perfil para quem tem gordura manual. Os dois `select` ganharam `dailyFatTarget`.
3. **Dias gravados com carbo `null`** (período N1.1–N1.3): derivados na leitura. Antes o schema novo quebraria ao ler esses dias.
4. **Lembrete de água (`notifications.jobs`) lia por `createdAt`.**
   - Agora lê pelo `localDate`, o mesmo dia do `/today`.
   - Sem isso, água lançada para ontem evitaria o lembrete de hoje.
5. **`GET /supplement-stack` (marcados de hoje) lia por `createdAt`.**
   - Agora lê pelo `logDate`, o mesmo que o check grava e o `/nutrition` soma.
   - Antes, os dois podiam divergir depois de troca de fuso.
6. **Água retroativa não dispara XP nem missão de hoje.**
7. **Meta do dia gravada no primeiro registro de água.** Sem isso, a meta de água de um dia só com água mudaria junto com o perfil.
8. **Scripts percorrem por `_id`**, para não reler documento alterado durante a varredura.

### Abertos (recomendação, não mexi)

1. **Relatório semanal soma água por `createdAt` + `$dateToString`** (`weeklyReportGenerator.service.ts`, `aggregateHydration`).
   - Com água retroativa, ela cai no dia errado do relatório.
   - O prompt proíbe mexer no relatório além do TTL → **CP-N1.4**.
2. **Histórico de suplementos (`supplementLog.controller.ts`) filtra por `createdAt`**, não por `logDate`. É uma correção pequena para o próximo CP.
3. **Janela entre o deploy e o backfill de água.**
   - Água registrada antes do deploy, sem `localDate`, some do `/today` e do lembrete até o script rodar.
   - O XP não duplica (o índice do XPLog segura), mas a pessoa pode ver o total do dia zerado por alguns minutos.
   - Rode o backfill logo depois do deploy.
4. **O TTL continua apagando até o script de índices rodar.**
   - Pela ordem combinada, ele é o último; como não depende dos backfills, pode ir logo depois do deploy.
   - Relatórios semanais com mais de 90 dias **já foram apagados** e não voltam.
5. **Instância antiga reiniciando depois do drop recria o TTL** (autoIndex do Mongoose).
   - Só rode o drop com a API nova sozinha no ar.
   - Confira de novo com o dry-run.
6. **`calculateMacroTargets` × `deriveCarbTarget`: até 1 g de diferença.**
   - O cálculo do onboarding usa a gordura em kcal sem arredondar; a derivação usa a gordura em gramas.
   - Só importa para o carbo derivado: quem passou pelo cálculo tem o valor gravado e não é tocado.
7. **`planned` de dias passados usa o stack de hoje** (decisão do prompt). O `SupplementLog` já guarda `snapshotDailyTargetCount`, que serviria para o planejado histórico.
8. **App sem reenvio automático de água.**
   - Um toque que expira no tempo limite e um novo toque criam 2 registros, com 2 ids, como antes.
   - A proteção vale para o reenvio da mesma requisição (401) e para uma fila futura.
9. **MeScreen `?? 67`** (valor inicial do editor de gordura, entrada comentada): inofensivo, porque o servidor sempre manda a gordura. Pode sair numa limpeza.
10. **Pulse AI e Pantry:** o prompt da IA passa a receber o carbo derivado em vez de 200 para quem não tinha meta. É o mesmo efeito visível combinado, só que nas receitas.

## 11. Arquivos

**Novos**
- **shared:**
  - `packages/shared/src/utils/dailyTargets.utils.ts` (+ teste);
  - `packages/shared/src/schemas/hydration.ts` (+ teste);
  - `packages/shared/src/dailyTargets.guard.test.ts`.
- **API:**
  - `apps/api/src/services/hydration.service.ts`;
  - `apps/api/src/services/historyMaintenance.service.ts` (+ `historyMaintenance.cpN13.test.ts`);
  - `apps/api/src/controllers/hydration.nutrition.cpN13.test.ts`;
  - `apps/api/src/models/historyRetention.cpN13.test.ts`.
- **Scripts:**
  - `apps/api/scripts/backfill-macro-targets.ts`;
  - `apps/api/scripts/backfill-hydration-local-date.ts`;
  - `apps/api/scripts/drop-history-ttl-indexes.ts`;
  - `apps/api/scripts/scriptErrors.ts`.
- **App:**
  - `apps/mobile/src/utils/hydrationSubmission.utils.ts`;
  - `apps/mobile/src/services/hydration.service.cpN13.test.ts`.

**Alterados**
- **shared:** `index.ts`, `schemas/nutrition.ts`, `schemas/nutrition.test.ts`, `planLimits.test.ts`.
- **API:**
  - **modelos:** `User`, `HydrationLog`, `SupplementLog`, `WeeklyReport`, `DailyTarget` (comentário);
  - **serviços:** `dailyTarget.service`, `nutrition.service`, `nutritionTestFakes`;
  - **utils:** `userProfile.utils`, `accountDefaults.utils`, `macroCalculation.utils`;
  - **controllers:** `auth`, `apple`, `google`, `purchase`, `user`, `pantryScanner`, `pulseAi`, `hydration`, `supplementStack`;
  - **jobs:** `notifications.jobs`;
  - **testes:** `foodLog.nutrition.cpN11.test.ts`, `dailyTarget.service.test.ts`, `auth.controller.weightLoss.test.ts`.
- **App:**
  - `services/hydration.service.ts`;
  - telas Home, Track, NutritionGoals, History e WeeklyReport (só a constante de água).
