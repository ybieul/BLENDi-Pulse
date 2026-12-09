# CP-N1.4a — Ponto único de efeitos e streak certo

**Data:** 08/12/2026 · **Base:** 8b1755b (CP-N1.3) · **Sem commit**

## 1. Resumo

- **Ponto único de efeitos.** `services/dayEffects.service.ts` → `onDayChanged({ userId, timeZone, localDates, now })`.
  - Todo registro chama essa função depois de ser criado, editado (dia antigo e dia novo) ou apagado.
  - Para cada dia: se existe registro elegível, garante o `ActivityDay`; se não existe, apaga o `ActivityDay`.
  - Depois recalcula o streak, grava no User e devolve `{ currentStreak, longestStreak }`.
- **Streak pelos dias com registro.** Contam comida em qualquer status (inclusive "Pulei"), blend, água e suplemento.
  - **Zera de verdade:** a leitura devolve 0 quando o último dia ativo é anteontem ou antes, mesmo sem registro novo.
  - **Tolerância:** um registro de ontem feito até as 11:59 (fuso da conta) ainda conta.
- **Leitura única.** Perfil, `/users/me`, troca do Google, reenvio do blend, lembrete e relatório semanal leem o streak por `resolveEffectiveStreak`.
  - Um teste-guarda impede ler `.currentStreak` direto fora dela.
- **Lembrete e `/blend-logs/today`** passam a usar o dia gravado.
- **Script** `backfill-activity-days`: dry-run por padrão, idempotente e testado.
- **Nada muda em** XP, missões, textos e formatos de resposta. Só o valor do streak passa a ser o certo.
- **Sem biblioteca nova.**

## 2. Decisões tomadas durante o CP

**Revisão do Gabriel (08/12):** todas as decisões desta seção foram **aceitas**: os itens 1 e 2 e os itens a até i.

### Decididas pelo Gabriel (08/12)

1. **Remover um suplemento do stack** (`DELETE /supplement-stack/:id`).
   - Continua apagando o histórico daquele suplemento, como antes.
   - Os dias dos **últimos 30** (`BACKDATE_MAX_DAYS`) que ele tocava passam pelo `onDayChanged`.
   - Se o suplemento era o único registro de um desses dias, o dia deixa de ser ativo e o streak pode cair.
2. **App: a aba Track** passa a recarregar o perfil depois de registrar água ou mudar um suplemento.
   - Arquivo: `TrackScreen.tsx`, só `invalidateQueries`, sem mudança visual.
   - Sem isso, o streak da Home ficava com o valor velho até o próximo refetch.

### Decididas por mim (fora do texto do prompt, para evitar problemas futuros) — aceitas pelo Gabriel (08/12)

| # | O quê | Por quê |
|---|---|---|
| a | **Proteção contra corrida** no recálculo: `User.streakRevision` (+1 antes de ler os dias; grava só se ninguém somou depois). `longestStreak` usa `$max` e sempre entra. | A fila offline manda ontem e hoje ao mesmo tempo. O recálculo mais velho podia gravar por cima do mais novo e mostrar um streak menor. Um teste prova o caso: sem a proteção, ele falha. |
| b | **Conciliação** (`ensureFoodLogForBlend`): a elegibilidade usa o `createdAt` do **blend**, não a hora em que o job rodou. | O job roda até 48 h depois. Um blend feito ontem e conciliado hoje à tarde perderia o streak por culpa do servidor. |
| c | **BlendLog antigo sem `localDate`** conta no recálculo pelo dia do `createdAt` (fuso da conta). | O script cria o dia a partir desses blends. Sem isso, editar ou apagar outro registro daquele dia apagaria o `ActivityDay` que o script criou. Vale só até a migração do CP-N1.5. |
| d | **Conta sem `lastStreakDate`** (antes do script) → a leitura devolve o valor gravado, como antes. | Entre o deploy e o script, todo streak apareceria como 0. |
| e | **Fuso inválido no banco** → a leitura do streak usa UTC (não dá 500). Na escrita, o erro continua o `400 timezone/invalid` de sempre. | O perfil não pode quebrar por um fuso corrompido. |
| f | **Relatório semanal** grava o streak efetivo (`resolveEffectiveStreak`). | É uma leitura do streak. A lógica do relatório (dias com blend, `streakBrokenOnDate`) não foi mexida: é do N1.4c. |
| g | **Índice novo** `supplement_logs (userId, logDate)`. | O `onDayChanged` pergunta "o dia tem suplemento?". O único índice com `logDate` começava por `supplementId`. |
| h | **Apagar teste antigo** `blendLog.streak.cpN03a.test.ts`. | Testava `updateCurrentStreak` e os helpers de "dia seguinte" do blend, que saíram. A virada de dia (SP, Auckland, 23 h/25 h) agora é coberta pelos testes do shared. |
| i | **`DELETE /blend-logs/:id`** agora lê o fuso da conta antes de apagar. | Precisa do fuso para o dia do blend antigo. Conta inexistente → o mesmo `404 blendLog/not-found`. |

## 3. Regras (shared, `packages/shared/src/dates/streak.ts`)

- **`isStreakEligible(localDate, timeZone, now)`**
  - `true` se o dia é hoje;
  - `true` se o dia é ontem e `localHour(now) < STREAK_GRACE_HOUR` (12);
  - `false` para dia mais antigo, ontem depois das 12:00 e amanhã (folga de fuso).
- **`computeStreak(activeDates, today)` → `{ current, lastActiveDate }`**
  - Se o dia mais recente não é hoje nem ontem, `current` é 0.
  - Senão, conta os dias seguidos para trás.
  - Só calendário: imune a dias de 23 h e 25 h.
  - Reordena, tira repetidos e ignora dias depois de hoje, por segurança.
- **`effectiveStreak(stored, today)`:** o valor gravado se `lastStreakDate` é hoje ou ontem; senão 0. Item **d** acima para conta sem o campo.
- **`longestStreakRun(dates)`:** maior sequência do histórico. Só o script usa.

### Onde a elegibilidade é gravada (`streakEligible`)

- Sempre no servidor, no instante da gravação e no fuso da conta.
- **FoodLog:** manual (POST); PATCH que muda o dia (recalcula com o instante da edição); blend (na transação); conciliação (item **b**).
- **HydrationLog:** POST.
- **SupplementLog:** check, sempre `true` (o check é sempre de hoje).
- O reenvio idempotente não recalcula.
- Registro sem o campo conta como elegível (`streakEligible: { $ne: false }`). O script marca `true` nesses registros.

## 4. Pontos que chamam `onDayChanged`

Todos usam `onDayChangedSafely` (melhor esforço). Se falhar, loga só `background/task-failed`, sem dado nenhum.

| Rota / origem | Arquivo:linha | Dias |
|---|---|---|
| `POST /food-logs` (só criação nova, não no reenvio 200) | `apps/api/src/controllers/foodLog.controller.ts:54` | o do registro |
| `PATCH /food-logs/:id` | `apps/api/src/controllers/foodLog.controller.ts:77` | antigo e novo |
| `DELETE /food-logs/:id` (manual ou blend) | `apps/api/src/controllers/foodLog.controller.ts:96` | o do registro |
| `POST /blend-logs` (só criação nova) — **a resposta usa o resultado** | `apps/api/src/controllers/blendLog.controller.ts:451` | o do blend |
| `DELETE /blend-logs/:id` | `apps/api/src/controllers/blendLog.controller.ts:584` | o do FoodLog e o do blend |
| `POST /hydration-logs` (só criação nova) | `apps/api/src/controllers/hydration.controller.ts:185` | o do registro |
| Check de suplemento (registro novo) | `apps/api/src/controllers/supplementStack.controller.ts:371` | hoje |
| Check de suplemento (soma no registro de hoje) | `apps/api/src/controllers/supplementStack.controller.ts:453` | hoje |
| Uncheck de suplemento | `apps/api/src/controllers/supplementStack.controller.ts:514` | hoje |
| Remover suplemento do stack (decisão 1) | `apps/api/src/controllers/supplementStack.controller.ts:599` | dias dele nos últimos 30 |
| Conciliação `ensureFoodLogForBlend` (job diário) | `apps/api/src/services/blendFoodLog.service.ts:305` | o do blend |

- Os pontos de suplemento passam por `supplementDaysChanged` (`supplementStack.controller.ts:103`).
- **Blend:** se o recálculo falha, a resposta usa o streak efetivo que a conta já tinha. O formato não muda.
- **Lógica antiga removida:** `updateCurrentStreak`, `isPreviousDayInTimezone` e `isSameLocalDayInTimezone` saíram do `blendLog.controller`.

## 5. Leitura, lembrete e blends de hoje

- **`resolveEffectiveStreak`** (`apps/api/src/utils/streak.utils.ts`) é usada em:
  - `serializeUserProfile` (GET `/users/me` e troca do Google): `currentStreak` e `streakDays`;
  - reenvio do blend;
  - lembrete;
  - relatório semanal.
- **Login, registro, Apple e compra:** devolvem só `longestStreak`, que nunca diminui e não precisa de ajuste.
- **Lembrete** (`runStreakReminderJob`):
  - continua buscando quem tem `currentStreak > 0`;
  - pula quem tem streak efetivo 0;
  - pula quem já tem `ActivityDay` de hoje (qualquer registro, não só blend);
  - o texto usa o streak efetivo.
- **`GET /blend-logs/today`:**
  - filtra por `localDate` = hoje no fuso da conta;
  - blend antigo sem `localDate` entra pelo `createdAt` dentro de hoje (até o CP-N1.5);
  - mesmo formato.
- **Exclusão de conta:** apaga `activity_days`. O teste da exclusão lista `ActivityDay`.

## 6. Script — comandos, ordem e o que conferir

Rodar na pasta `apps/api`.

- **Banco:** lê `MONGODB_URI` do `.env`, o mesmo banco da API.
- **Saída:** nunca imprime variável de ambiente, id, dia, fuso ou registro; só contagens.
- **Não rodei o script contra banco real.**

### Ordem

1. **Deploy da API.** A API cria no boot a coleção, os índices de `activity_days` e o índice novo de `supplement_logs`. Espere a instância antiga sair do ar.
2. **Rodar o script:**
   ```bash
   npx tsx scripts/backfill-activity-days.ts            # dry-run
   npx tsx scripts/backfill-activity-days.ts --apply
   npx tsx scripts/backfill-activity-days.ts            # conferência: tudo 0
   ```

### Relatório do script

| Campo | O que conta |
|---|---|
| `accountsRead` | contas lidas |
| `accountsWithoutValidTimezone` | contas que usaram UTC |
| `foodLogsMarked`, `hydrationLogsMarked`, `supplementLogsMarked` | registros sem `streakEligible` |
| `activityDaysCreated` | dias de atividade criados |
| `streaksRecalculated` | contas cujo streak mudou |
| `streaksSkippedConcurrent` | contas que a API recalculou durante o script (o valor da API fica) |
| `failures` | falhas |

### O que o script faz

- Cria os dias a partir de:
  - FoodLog e HydrationLog elegíveis, pelo `localDate` (água antiga sem o campo: pelo `createdAt`);
  - SupplementLog, pelo `logDate`;
  - BlendLog **sem** `localDate`, pelo `createdAt` no fuso da conta.
- Recalcula o streak pelos dias criados **mais** os `ActivityDay` que a API já criou desde o deploy.
- `longestStreak` = máximo entre o gravado, a maior sequência do histórico e o streak atual. Pode **subir** para quem tinha mais dias com qualquer registro do que dias com blend.

### O que conferir no Atlas depois

- **`activity_days`:**
  - aba Indexes com `userId_1_localDate_1` (unique);
  - nenhum índice TTL.
- **`supplement_logs`:** aba Indexes com `userId_1_logDate_1`.
- **`food_logs`, `hydration_logs` e `supplement_logs`:** `{ streakEligible: { $exists: false } }` → 0.
- **`users`:** `{ currentStreak: { $gt: 0 }, lastStreakDate: { $exists: false } }` → 0.
- **Segundo dry-run:** `foodLogsMarked`, `hydrationLogsMarked`, `supplementLogsMarked`, `activityDaysCreated` e `streaksRecalculated` todos em 0, se rodado no mesmo dia.

## 7. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, API, mobile) | limpo |
| `pnpm lint` (3 workspaces) | limpo |
| Suíte do shared | 202/202 |
| Suíte da API | 1928/1928 |
| Suíte do mobile (Jest) | 1437/1437 (102 suítes) |
| Script novo (`tsc` com `scripts/backfill-activity-days.ts`) | limpo (os scripts não entram no typecheck do workspace) |

### Testes novos

- **`packages/shared/src/dates/streak.test.ts`:**
  - `isStreakEligible` em SP e Auckland, perto da meia-noite e das 12:00, e no dia de 25 h de NY;
  - `computeStreak`: só hoje, hoje+ontem, só ontem, anteontem, buraco, fora de ordem, 23 h/25 h, 400 dias;
  - `longestStreakRun` e `effectiveStreak`.
- **`apps/api/src/services/dayEffects.cpN14a.test.ts`** (HTTP real, relógio simulado):
  - hoje → 1; ontem+hoje → 2; pular um dia → 1 no registro novo e 0 na leitura;
  - ontem às 11:59 conta; às 12:00 não conta mas entra no diário; 30 dias atrás não conta;
  - "Pulei", só água e só suplemento contam;
  - registro não elegível e registro antigo sem o campo; blend antigo;
  - corrida entre recálculos; streak longo lido em lotes;
  - apagar (único de hoje, dia do meio, dia com outro registro); PATCH de data antes e depois das 12:00;
  - reenvio de comida, água e blend sem recálculo; resposta do blend no mesmo formato;
  - blend da fila depois das 12:00; DELETE de blend; conciliação;
  - `/blend-logs/today` em SP e Auckland;
  - perfil com `lastStreakDate` de anteontem → 0;
  - falha no recálculo → 201 e log sem dado.
- **`apps/api/src/jobs/streakReminder.cpN14a.test.ts`:** lembra só com streak efetivo > 0 e sem atividade hoje; o texto usa o efetivo.
- **`apps/api/src/services/activityBackfill.cpN14a.test.ts`:**
  - dry-run não grava; apply grava; a segunda execução não muda nada;
  - contagens; fuso inválido; recorde;
  - `ActivityDay` já existente; API no meio do script.
- **`apps/api/src/utils/streak.guard.test.ts`:**
  - nenhum `.currentStreak` lido fora de `streak.utils`, `dayEffects`, `activityBackfill` e do model;
  - quem devolve o streak usa `resolveEffectiveStreak`;
  - os 5 arquivos que gravam registro chamam o ponto único;
  - só o `dayEffects` e o script gravam `currentStreak`/`lastStreakDate`.
- **Guarda de logs** (`logSafety.utils.test.ts`): cobre os arquivos novos e os de água e suplemento.

## 8. Pontos de atenção — decisões do Gabriel (08/12)

1. **Blend feito offline ontem e sincronizado hoje depois das 12:00 não conta para o streak.**
   - Segue a regra ("registro feito até as 12:00"), mas a pessoa fez o blend no dia certo.
   - **Decisão: corrigir no CP-N1.4b.** Não implementado neste CP.
     - O app passa a mandar a hora em que o blend terminou (`completedAt`).
     - O servidor usa essa hora para a elegibilidade do streak **só** se ela estiver nas últimas 36 h.
     - Vale **só** para blend e fila offline, **nunca** para registro manual retroativo.
2. **Registros do N1.1–N1.3 sem o campo** (inclusive retroativos) são marcados elegíveis pelo script, como pede o prompt.
   - Um registro retroativo feito nesse período pode fechar um buraco antigo.
   - O efeito é pequeno: só registros de antes deste deploy.
   - **Decisão: aceito como está.**
3. **Texto e link do lembrete** ainda falam de blend (`blendipulse://blend`). A regra do CP proíbe mexer em textos.
   - **Decisão: fica para o CP-N6.2 (notificações).** Não mudar agora.
4. **Água não tem DELETE.** Quando ganhar, a rota precisa chamar `onDayChanged`. O guarda confere os arquivos que já gravam registro; um arquivo novo tem de entrar na lista dele.
   - **Decisão: registrado para o bloco 2.** Quando a rota existir, ela chama `onDayChanged` e entra no guarda (`streak.guard.test.ts`).
5. **Diário manual no app:** quando a tela existir, invalidar o perfil depois de gravar, como foi feito na Track.
   - **Decisão: fica para o bloco 2**, quando a tela existir.
6. **Mudança de fuso da conta:** os dias já gravados não são recalculados (cada registro guarda o próprio dia). O streak segue o calendário do fuso atual a partir do próximo registro.
   - **Decisão: aceito como está.**

## 9. O que fica para as próximas partes

- **CP-N1.4b — XP e missões a partir do diário.** Ponto de extensão marcado em `onDayChanged`.
  - O XP de meta de proteína e calorias do blend ainda soma `BlendLog` por `createdAt` desde a meia-noite (`awardDailyBlendGoalXP`).
  - Missão concluída não volta atrás.
  - Só registros elegíveis contam.
- **CP-N1.4c — Relatório semanal.** Ponto de extensão marcado em `onDayChanged`.
  - `streakBrokenOnDate` e `blendDaysInWeek` ainda usam os dias com blend.
  - Trocar para `ActivityDay` e marcar a semana para refazer quando um dia muda.
- **CP-N1.5:**
  - `GET /blend-logs/history` ainda filtra por `createdAt`;
  - o filtro de blend antigo sem `localDate` (`/today`, `onDayChanged`, script) some com a migração.
- **CP-N6.1:** proteção semanal do streak (`FREE/PRO_STREAK_FREEZES_PER_WEEK` já existem no shared).
