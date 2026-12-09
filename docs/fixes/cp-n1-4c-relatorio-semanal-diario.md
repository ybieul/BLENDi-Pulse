# CP-N1.4c — Relatório semanal pelo diário, refeito quando a semana muda, e ajustes do N1.4b

Base: `c45db66` (CP-N1.4b). Sem commit. Sem biblioteca nova. Sem notificação a mais.

## 1. De onde vem cada campo

| Campo | Antes (até o N1.4b) | Agora (N1.4c) |
|---|---|---|
| `nutrition.blendCount` | BlendLog por `createdAt` no fuso | BlendLog por `localDate`; blend antigo sem `localDate` pelo `createdAt` no fuso da conta (até o CP-N1.5) |
| `nutrition.avgProteinPerDay` | proteína dos **blends** ÷ 7 | proteína do **diário** (FoodLog: comida + parte bebida do blend; `skipped` não soma) ÷ 7, **a mesma regra de média de antes** |
| `nutrition.proteinGoalHitDays` | blends do dia ≥ meta **atual** do perfil | diário do dia ≥ meta **daquele dia** (DailyTarget); meta 0 não conta |
| `nutrition.calorieGoalHitDays` | blends do dia ≥ meta atual (sem teto) | `calorieGoal.hit` do `getHistory`: goal do dia, WeightLoss só entre 90–100%; meta 0 não conta |
| `nutrition.bestDay` | dia com mais proteína de blend | dia com mais proteína no diário (empate: o primeiro, como antes) |
| `nutrition.highlightRecipe` | blend de maior nota (empate: o mais recente), valores da receita | igual, sobre os blends da semana por `localDate` |
| `nutrition.loggedDays` *(novo, opcional)* | — | dias com pelo menos um registro de comida que soma |
| `nutrition.avgCalories/avgCarbs/avgFat` *(novos, opcionais)* | — | média por **dia registrado** (a mesma do histórico do diário); 0 sem dia registrado |
| `hydration.*` | HydrationLog por `createdAt`; meta atual | por `localDate` gravado; `goalHitDays` com a meta de água **de cada dia**; `avgDailyMl` continua ÷ 7; `dailyBreakdown` com 7 posições |
| `supplements.*` | SupplementLog por `createdAt`; dose pelo snapshot, denominador = stack atual | por `logDate`; dose do dia pelo `snapshotDailyTargetCount`/`snapshotDosage` gravado (fallback: stack atual); mesma fórmula (média de 7 dias; dia perfeito = 1); só conta no numerador quem está no denominador (ver 4.2) |
| `gamification.xpEarned` | XPLog por `createdAt` | XPLog pelo **dia** do XP (10 primeiros caracteres do `logDate`) |
| `gamification.blendDaysInWeek` | dias com blend | dias com blend (por `localDate`/legado) — mesmo significado |
| `gamification.streakBrokenOnDate` | 1º dia sem **blend** entre dois dias com blend | 1º dia sem **ActivityDay** entre dois dias com ActivityDay (qualquer registro elegível) |
| `gamification.activeDaysInWeek` *(novo, opcional)* | — | ActivityDay da semana |
| `gamification.currentStreak` | `resolveEffectiveStreak` | igual na geração; na regeneração fica o gravado (ver 2) |
| `gamification.currentLevel`, `levelUpOccurred` | na geração | igual na geração; na regeneração fica o gravado |
| `gamification.missionsCompleted` | DailyMission por `missionDate` | igual |
| `previousWeekComparison` | sempre que havia relatório anterior | só entre relatórios da **mesma versão** (`generatorVersion` 2); ver 4.4 |

Uma consulta por coleção para a semana inteira (FoodLog, DailyTarget ×2, HydrationLog, SupplementLog, BlendLog, XPLog, DailyMission, ActivityDay, User). Nenhuma por dia.

O relatório conta **o diário** (todos os registros, inclusive o atrasado), enquanto o XP conta só registros elegíveis. Pode aparecer "meta batida" num dia que não deu XP — é intencional ("a mesma história do diário").

**Formato:** a resposta da API é a mesma; os campos novos aparecem quando existem. `staleAt`, `regeneratedAt` e `generatorVersion` não vão para o app.

## 2. Regra da regeneração

1. **Marcação.** `dayEffects.onDayChanged`, depois do streak e das metas, pega as semanas (`weekStartLocalDate`) dos dias que mudaram. Só as semanas **já fechadas** entram (a semana atual ainda não tem relatório, então um registro de hoje não faz consulta nenhuma). `updateMany` com `staleAt = agora` nos relatórios que existem. Semana sem relatório: nada é criado. Melhor esforço: em falha, um log sem dado.
2. **Fila.** `runWeeklyReportJob` (de hora em hora), depois de gerar e enviar os relatórios novos, chama `regenerateStaleWeeklyReports`: até **200** por execução, o `staleAt` mais antigo primeiro (índice parcial em `staleAt`).
3. **Gravação.** O **mesmo** documento: `_id`, `weekStartDate`, `isProAtGeneration` e `createdAt` ficam. Atualiza `data`, `previousWeekComparison`, `generatorVersion` e `regeneratedAt`, e remove `staleAt`. **Nunca notifica.**
4. **Corrida.** A gravação só acontece se o `staleAt` ainda é o valor lido. Se um registro novo chegou no meio, a gravação é descartada, o `staleAt` novo fica e a próxima execução refaz com o dado mais novo.
5. **A foto da geração fica:** `currentLevel`, `currentStreak` e `levelUpOccurred` descrevem o momento da geração (como `isProAtGeneration`). Refazer semanas depois não troca pelo nível ou pelo streak de hoje.
6. **TTL de 90 dias** (XPLog e DailyMission): numa semana com mais de ~85 dias, `xpEarned` e `missionsCompleted` ficam com o valor gravado, em vez de virar um zero falso.
7. **Semana seguinte.** Refazer a semana W recalcula a comparação do relatório de W+1, que compara com W.
8. **Conta que deixou de ser Pro:** o relatório que já existe é refeito mesmo assim (foi gerado quando ela era Pro; refazer só corrige o que ela já tem). Nenhum relatório novo é criado para conta grátis.
9. **Conta apagada:** a marca sai. **Outra falha:** o relatório vai para o fim da fila (`staleAt = agora`), para um relatório com problema não travar os outros.

## 3. Ajustes do N1.4b

- **PUT /supplement-stack:** depois de gravar, reconfere as metas de hoje (`onTodayChangedSafely`, hoje como dia elegível). Acrescentar um suplemento pode tirar o XP de suplementos; completar o stack pode dar. A resposta continua igual.
- **Metas no perfil (PATCH /users/me):** só quando `touchesDailyTargets`, depois de `recordTargetChangeSafely`, faz a mesma reconferência. Subir a meta pode tirar XP; baixar pode dar. A criação de conta (auth/apple/google) **não** chama; um teste confere isso no código-fonte.
- **makeBlend / makeBlendFromFavorite:** só quando o `localDate` do blend é hoje no fuso da conta. O blend de ontem que ainda é elegível dá streak e o XP do blend, mas não conclui a missão de hoje.
- **GET /supplement-logs/history:** filtra pelo `logDate` (dias locais `from`..`to`, que o app já manda como dia local em UTC, como no histórico de água). A resposta continua igual.

## 4. Problemas relacionados encontrados (além do escopo)

### Corrigidos neste CP

**Decisão do Gabriel (09/12): itens 1 a 6 aceitos.**

1. **Conta Pro sem suplemento ativo nunca recebia relatório (bug em produção).** O gerador grava `topSupplement: ''`, mas o schema tinha `required`, e o Mongoose trata texto vazio como ausente. A criação falhava na validação toda segunda (só um log). Agora o campo aceita `''` (com default `''`). O formato não muda. *Essas contas não têm relatório das semanas passadas. Gerar as que faltam seria um script à parte (não feito).*
2. **Adesão acima de 1 também derrubava o relatório.** Um suplemento tomado na semana e depois tirado do stack pelo PUT entrava no numerador, mas não no denominador. A taxa passava de 1 e o schema recusava (`max: 1`). Agora só conta quem está no denominador.
3. **A geração só rodava às 9h em ponto.** Um deploy ou reinício na virada da hora perdia o relatório da semana inteira daquele fuso. Agora a geração tenta de segunda 9h até 21h local. Continua uma geração e uma notificação por semana (índice único e `reserveNotificationLog`).
4. **Um fuso inválido derrubava o job inteiro.** `toLocalDate` estava fora do `try` do laço, e os usuários seguintes ficavam sem relatório. Agora fica dentro do `try`.
5. **Comparação falsa entre a regra antiga e a nova.** O relatório antigo conta só blends; o novo, o diário inteiro. Sem cuidado, a primeira semana mostraria algo como "+300% de proteína". Agora `buildPreviousWeekComparison` só compara relatórios da mesma `generatorVersion`. Sem um comparável, não há comparação (o app já trata a ausência). *Consequência: a primeira semana depois do deploy não mostra comparação.*
6. **DELETE /supplement-stack/:id alinhado com o PUT.** Tirar o único suplemento que faltava completava o stack, mas não dava o XP (a remoção só podia tirar XP), enquanto tirar o mesmo item pelo PUT dava. Agora o DELETE também reconfere hoje como dia elegível. **Aceito pelo Gabriel (09/12): substitui a nota do N1.4b de que a remoção só tirava XP.**

### Não corrigidos (recomendação)

Decisões do Gabriel (09/12) na última coluna. Nada disso foi implementado neste CP.

| # | Problema | Risco | Sugestão | Decisão |
|---|---|---|---|---|
| a | **DELETE /supplement-stack/:id apaga o histórico inteiro do suplemento** (todos os dias), mas só os 30 dias da janela passam pelo ponto único. Uma semana antiga refeita por outro motivo perde esse suplemento. | médio | Decisão de produto: desativar (`isActive: false`) em vez de apagar os registros. | CP-N1.5: tirar do stack sem apagar o histórico |
| b | O **denominador de suplementos é o stack ATUAL** (o stack não tem histórico). Refazer uma semana passada depois de acrescentar um suplemento baixa a adesão daquela semana. | baixo (a regeneração cobre no máximo os 30 dias da janela) | Gravar a dose planejada do dia (como o DailyTarget), num CP futuro. | Bloco 4: gravar o planejado de cada dia |
| c | `bySupplementName` usa o **nome** como chave: dois suplementos com o mesmo nome colidem. | baixo | Usar o id como chave quando a tela for refeita (bloco 4). | Bloco 4 |
| d | `streakBrokenOnDate` só pega buraco **entre** dois dias ativos. Ativo de segunda a sexta, sem nada no sábado e no domingo → sem data de quebra (era assim antes). | produto | Decidir no bloco 4 se a quebra no fim da semana deve aparecer. | Bloco 4 |
| e | BlendLog **não tem índice (userId, localDate)**. A consulta usa o prefixo `userId` do índice `(userId, createdAt)`, o que basta hoje. | baixo | Criar junto com a migração do CP-N1.5. | CP-N1.5 |
| f | Com **mais de uma instância da API**, todos os crons rodam em todas. A gravação condicional e os índices únicos evitam duplicata, mas o trabalho repete. | baixo hoje | Lock distribuído ou um único worker de jobs quando escalar. | Antes de escalar |
| g | No `/nutrition/history`, `summary.goalHitDays` conta um dia com **meta de calorias 0** e 0 kcal como batido (faixa mínima 0). O relatório e o XP já se protegem disso. | baixo (a meta é validada > 0) | Mesma guarda no `getHistory`. | CP-N1.5 |
| h | Relatórios **anteriores** ao N1.4c continuam na regra antiga e só são refeitos se um registro tocar a semana (até 30 dias). | esperado | Depois do CP-N1.5 (blends antigos no diário), marcar todos com `staleAt` para refazer em lote pela fila. | CP-N1.5: depois da migração dos blends, marcar todos com `staleAt` |

Outras decisões (09/12):
- **Script para gerar os relatórios que faltaram às contas Pro sem suplemento** (item 1): CP-N1.5. Não escrito neste CP.
- **Relatório contando registros atrasados enquanto o XP não conta:** aceito como está.

## 5. Para o CP-N1.5 e o bloco 4

**CP-N1.5** (decidido em 09/12):
- Migração dos blends antigos para o diário. Até lá, blend sem `localDate` conta em `blendCount`/`highlightRecipe`/`blendDaysInWeek` pelo `createdAt`, mas **não** entra na nutrição do relatório (não tem FoodLog). Depois da migração: tirar o ramo legado de `findWeekBlends`.
- (a) DELETE de suplemento tira do stack **sem apagar o histórico**.
- (e) Índice `(userId, localDate)` no BlendLog.
- (g) Guarda de meta de calorias 0 no `/nutrition/history`.
- (h) Depois da migração dos blends, marcar todos os relatórios anteriores ao N1.4c com `staleAt` (a fila refaz).
- Script para gerar os relatórios que faltaram às contas Pro sem suplemento ativo (item 1 da seção 4).

**Bloco 4** (decidido em 09/12):
- Tela: usar `loggedDays`, `avgCalories/Carbs/Fat` e `activeDaysInWeek`.
- (b) Gravar o planejado de suplementos de cada dia (denominador da adesão).
- (c) `bySupplementName` com o id como chave.
- (d) Quebra de streak no fim de semana.

**Antes de escalar:** (f) crons em várias instâncias (lock distribuído ou um worker único).

Fora destes: a versão resumida do grátis é do bloco 7; "Refeições da dieta cumpridas" fica para quando a dieta existir.

## 6. Verificação

| Comando | Resultado |
|---|---|
| `pnpm typecheck` (shared, api, mobile) | limpo |
| `pnpm lint` | limpo |
| suíte do shared | 211/211 |
| suíte da API | 1997/1997 (30 novos em `services/weeklyReport.cpN14c.test.ts`) |
| suíte do mobile | 1444/1444 |

A guarda de logs (`logSafety`) passou a cobrir `weeklyReportGenerator.service.ts`, `WeeklyReport.ts`, `notifications.jobs.ts`, `supplementLog.controller.ts` e `user.controller.ts`. O teste novo confere que nenhum log da suíte leva alimento, dia ou id da conta.

**Arquivos:** shared `schemas/weeklyReport.ts`; API `weeklyReportGenerator.service.ts` (reescrito), `dayEffects.service.ts`, `notifications.jobs.ts`, `models/WeeklyReport.ts`, `models/XPLog.ts` e `models/DailyMission.ts` (TTL exportado), `supplementStack.controller.ts`, `supplementLog.controller.ts`, `user.controller.ts`, `blendLog.controller.ts`; testes `nutritionTestFakes.ts`, `logSafety.utils.test.ts` e o teste novo.

**Deploy:** a API cria sozinha o índice novo `{ staleAt: 1 }` (parcial, autoIndex). Nenhum script para rodar.
